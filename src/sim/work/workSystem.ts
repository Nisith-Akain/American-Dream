import type { Gig, Job } from '../../data/schemas/index.ts';
import { fitShift, heldJobs, hourRate, MAX_JOBS, OVERTIME_PER_DAY, shiftStart } from './jobs.ts';
import { HOURS_PER_DAY, dayOf, hourOfDay, isWeekend, weekdayOf } from '../core/clock.ts';
import { clamp, type Ctx } from '../core/context.ts';
import type { GameSystem } from '../core/engine.ts';
import { allow, block, option, payable, type Check } from '../core/options.ts';
import { cityOf, formatMoney, priceOf, toCents } from '../core/prices.ts';
import { hasAddress } from '../core/status.ts';
import {
  SKILL_IDS,
  type Action,
  type ActionOption,
  type Activity,
  type Cents,
  type GameState,
  type JobState,
  type PlaceId,
  type PlayerState,
  type SkillId,
} from '../core/types.ts';
import { influenceOf } from '../economy/empireSystem.ts';
import { itemName } from '../needs/needsSystem.ts';
import { weeklyWithholding } from './taxes.ts';

export const jobDef = (ctx: Ctx, id: string | undefined): Job | undefined =>
  id === undefined ? undefined : ctx.data.jobs.find((job) => job.id === id);
const gigDef = (ctx: Ctx, id: string): Gig | undefined => ctx.data.gigs.find((g) => g.id === id);

// ------------------------------------------------------------------------ pay

export function startingWage(state: GameState, ctx: Ctx, job: Job): Cents {
  const city = cityOf(state, ctx.data);
  const typical =
    city.wages[job.wageKey].value *
    ctx.data.balance.work.wageShareOfMedian *
    state.economy.wageIndex;
  // Minimum wage is reviewed with prices, so it is never overtaken by them.
  const minimum = city.minimumWage.value * Math.max(1, state.economy.wageIndex);
  return toCents(Math.max(typical, minimum));
}

export function gigPay(state: GameState, ctx: Ctx, gig: Gig): Cents {
  const city = cityOf(state, ctx.data);
  const rate =
    gig.payKey === 'dishwasher'
      ? city.wages.dishwasher.value * ctx.data.balance.work.wageShareOfMedian
      : city.gigs[gig.payKey].value;
  const skill = 0.95 + state.player.skills[gig.mainSkill] / 500;
  const index = gig.payKey === 'canRedemption' ? 1 : state.economy.wageIndex;
  return toCents(rate * gig.unitsPerHour * gig.hours * skill * index);
}

/** How well the player is working right now, 0-100, and what is dragging it down. */
export function shiftQuality(state: GameState, skill: SkillId): { score: number; drags: string[] } {
  const { needs, skills } = state.player;
  const drags: string[] = [];
  let score = 48 + skills[skill] * 0.45;
  if (needs.sleep < 35) {
    score -= (35 - needs.sleep) * 0.8;
    drags.push('tired');
  }
  if (needs.food < 25) {
    score -= (25 - needs.food) * 0.6;
    drags.push('hungry');
  }
  if (needs.hygiene < 30) {
    score -= (30 - needs.hygiene) * 0.4;
    drags.push('needing a shower');
  }
  if (needs.calm < 25) {
    score -= (25 - needs.calm) * 0.8;
    drags.push('on edge');
  }
  return { score: clamp(score, 0, 100), drags };
}

// ----------------------------------------------------------------------- gigs

export function gigChance(state: GameState, ctx: Ctx, gig: Gig): number {
  const late = Math.max(0, hourOfDay(state.hour) - gig.from);
  let odds = gig.chance - late * gig.chanceLossPerHour;
  if (gig.id === 'day_labor') {
    odds *= ctx.data.balance.work.dayLaborByPhase[state.economy.phase];
    // Ray fills the van with people he trusts first.
    odds += ((state.npcs['ray']?.trust ?? 30) - 30) / 200;
  }
  // Nobody's first morning here should end with being sent away: the first paid work is certain.
  if (state.finance.incomeByDay.every((day) => day === 0)) return 1;
  return clamp(odds, 0.05, 1);
}

function gigCheck(state: GameState, ctx: Ctx, gig: Gig): Check {
  const { player } = state;
  const hour = hourOfDay(state.hour);
  if (player.place !== gig.place) return block('Not here', gig.hours);
  if (!gig.weekends && isWeekend(state.hour)) return block('Weekdays only', gig.hours);
  if (hour < gig.from || hour > gig.to) {
    const label = (h: number): string => `${h % 12 === 0 ? 12 : h % 12} ${h < 12 ? 'am' : 'pm'}`;
    return block(`Starts between ${label(gig.from)} and ${label(gig.to)}`, gig.hours);
  }
  for (const item of gig.items) {
    if (!player.items.includes(item)) return block(`Needs a ${itemName(item)}`, gig.hours);
  }
  if (gig.car && !player.car) return block('Needs a car', gig.hours);
  if (player.lastDone[`gig_refused_${gig.id}`] === dayOf(state.hour)) {
    return block('No more spots today', gig.hours);
  }
  if (runsIntoShift(state, ctx, gig.hours)) return block('It would run into your shift', gig.hours);
  if (player.needs.health < 12) return block('You can barely stand', gig.hours);
  return allow(gig.hours);
}

// ----------------------------------------------------------------------- jobs

/** How many of the three rounds of an interview get the job. Suiting it makes that fewer. */
export const interviewWins = (odds: number): number => (odds >= 0.55 ? 1 : odds >= 0.25 ? 2 : 3);

export function applyChance(state: GameState, ctx: Ctx, job: Job): number {
  const { work } = ctx.data.balance;
  const { needs, skills, items } = state.player;
  let odds = job.openings * work.openingsByPhase[state.economy.phase];
  odds *= 1 + 0.4 * influenceOf(state, ctx.data).confidence;
  odds *= 0.55 + needs.hygiene / 160;
  const wanted = job.requires.skills[job.mainSkill] ?? 10;
  odds *= clamp(0.85 + (skills[job.mainSkill] - wanted) / 80, 0.5, 1.5);
  odds *= 0.85 + skills.people / 300;
  if (items.includes('phone')) odds += work.phoneBonus;
  if ((state.events.flags['reference'] ?? 0) > 0) odds += work.referenceBonus;
  // Most forms ask, and most managers read the answer.
  odds *= { none: 1, misdemeanor: 0.7, felony: 0.35 }[state.player.law.record];
  // Somebody always knows somebody who knows you.
  odds *= 1 + (state.player.reputation - 50) / 250;
  return clamp(odds, 0.03, 0.95);
}

/** A step up in the same line of work takes the old job's place. */
function replaces(state: GameState, ctx: Ctx, job: Job): JobState | undefined {
  return heldJobs(state.player).find((held) => {
    const def = jobDef(ctx, held.id)!;
    return def.track === job.track && def.level < job.level;
  });
}
function shiftFor(state: GameState, ctx: Ctx, job: Job): number | null {
  const old = replaces(state, ctx, job);
  const taken = heldJobs(state.player)
    .filter((held) => held !== old)
    .map((held) => {
      const def = jobDef(ctx, held.id)!;
      return { days: def.days, start: shiftStart(held, def), hours: def.hours };
    });
  return fitShift(taken, job);
}
const jobHere = (state: GameState, ctx: Ctx, place: PlaceId): JobState | undefined =>
  heldJobs(state.player).find((held) => jobDef(ctx, held.id)!.place === place);

/** Whether that many hours from now would cover the start of a shift still to be worked. */
function runsIntoShift(state: GameState, ctx: Ctx, hours: number): boolean {
  const hour = hourOfDay(state.hour);
  return heldJobs(state.player).some((job) => {
    const def = jobDef(ctx, job.id)!;
    const start = shiftStart(job, def);
    return (
      def.days.includes(weekdayOf(state.hour)) &&
      job.lastShiftDay !== dayOf(state.hour) &&
      hour < start + 1 &&
      hour + hours > start
    );
  });
}

function overtimeCheck(state: GameState, ctx: Ctx, hours: number): Check {
  const { player } = state;
  const job = jobHere(state, ctx, player.place);
  if (!job) return block('Only where you work', hours);
  const def = jobDef(ctx, job.id)!;
  const today = dayOf(state.hour);
  if (def.days.includes(weekdayOf(state.hour)) && job.lastShiftDay !== today) {
    return block('Work your shift first', hours);
  }
  const done = player.lastDone['overtime_day'] === today ? player.lastDone['overtime_hours']! : 0;
  if (done + hours > OVERTIME_PER_DAY) {
    return block(`No more than ${OVERTIME_PER_DAY} extra hours a day`, hours);
  }
  if (runsIntoShift(state, ctx, hours)) return block('It would run into your shift', hours);
  if (player.needs.health < 12 || player.needs.sleep < 10) {
    return block('You can barely stand', hours);
  }
  return allow(hours);
}

function applyCheck(state: GameState, ctx: Ctx, job: Job): Check {
  const { player } = state;
  const hours = ctx.data.balance.work.applyHours;
  if (heldJobs(player).some((held) => held.id === job.id)) return block('You work here', hours);
  if (!replaces(state, ctx, job)) {
    if (heldJobs(player).length >= MAX_JOBS) {
      return block('Three jobs is all anyone can hold. Quit one first', hours);
    }
    if (shiftFor(state, ctx, job) === null) {
      return block('No shift fits around the jobs you have', hours);
    }
  }
  if (player.place !== job.place) return block('Not here', hours);
  const hour = hourOfDay(state.hour);
  if (hour < 7 || hour >= 18) return block('The manager is in 7 am to 6 pm', hours);
  const { requires } = job;
  for (const item of requires.items) {
    if (!player.items.includes(item))
      return block(`Needs ${item === 'work_clothes' ? '' : 'a '}${itemName(item)}`, hours);
  }
  if (requires.address && !hasAddress(state)) {
    return block('The form needs an address. A caseworker might help', hours);
  }
  for (const skill of SKILL_IDS) {
    const wanted = requires.skills[skill];
    if (wanted !== undefined && player.skills[skill] < wanted) {
      return block(
        `Needs ${wanted} in ${SKILL_NAMES[skill]}. You have ${Math.floor(player.skills[skill])}`,
        hours,
      );
    }
  }
  const done = player.experience[job.track] ?? 0;
  if (done < requires.trackDays) {
    return block(`Needs ${requires.trackDays} days of ${job.track} work. You have ${done}`, hours);
  }
  const last = player.lastDone[`applied_${job.id}`];
  const wait = ctx.data.balance.work.reapplyDays[job.level - 1]!;
  const waited = last === undefined ? wait : dayOf(state.hour) - last;
  if (waited < wait) {
    const days = wait - waited;
    return block(
      `They have your application. Next opening in ${days} day${days === 1 ? '' : 's'}`,
      hours,
    );
  }
  return allow(hours);
}

export interface Prospect {
  job: Job;
  odds: number;
  /** What would stop an application on the next visit during office hours. */
  blocked: string | null;
}
/** Every job as it would look on the player's next visit, best odds first. */
export function jobProspects(state: GameState, ctx: Ctx): Prospect[] {
  const now = hourOfDay(state.hour);
  const hour = state.hour - now + (now >= 18 ? 24 + 7 : Math.max(now, 7));
  return ctx.data.jobs
    .map((job) => {
      const visit = { ...state, hour, player: { ...state.player, place: job.place } };
      const { blocked } = applyCheck(visit, ctx, job);
      return { job, blocked, odds: applyChance(state, ctx, job) };
    })
    .sort((a, b) => b.odds - a.odds);
}

function workCheck(state: GameState, ctx: Ctx, id?: string): Check {
  const job = heldJobs(state.player).find((held) => id === undefined || held.id === id);
  if (!job) return block('You have no job');
  const def = jobDef(ctx, job.id)!;
  const today = dayOf(state.hour);
  const hour = hourOfDay(state.hour);
  const start = shiftStart(job, def);
  if (!def.days.includes(weekdayOf(state.hour))) return block('You are off today', def.hours);
  if (job.lastShiftDay === today) return block('Shift done for today', def.hours);
  if (hour < start - 1) {
    return block(`Your shift starts at ${start % 12 || 12} ${start < 12 ? 'am' : 'pm'}`, def.hours);
  }
  if (hour > start + 2) return block('Too late. They covered your shift', def.hours);
  const early = Math.max(0, start - hour);
  return allow(def.hours + early);
}

function commute(state: GameState, ctx: Ctx): void {
  const { items } = state.player;
  if (state.player.car || items.includes('bike') || items.includes('bus_pass')) return;
  const fare = priceOf(state, cityOf(state, ctx.data).transport.busFare) * 2;
  if (ctx.funds() >= fare) ctx.changeMoney(-fare, 'Bus to work and back');
  else {
    ctx.changeNeed('sleep', -7, 'Walked to work');
    ctx.changeNeed('food', -4, 'Walked to work');
  }
}

export function strainPerHour(ctx: Ctx, strain: Job['strain'], reason: string): void {
  ctx.changeNeed('sleep', strain.sleep, reason);
  ctx.changeNeed('food', strain.food, reason);
  ctx.changeNeed('hygiene', strain.hygiene, reason);
  ctx.changeNeed('calm', strain.calm, reason);
  if (strain.health !== 0) ctx.changeNeed('health', strain.health, reason);
}

const halved = (strain: Job['strain']): Job['strain'] => ({
  sleep: strain.sleep / 2,
  food: strain.food / 2,
  hygiene: strain.hygiene / 2,
  calm: strain.calm / 2,
  health: strain.health / 2,
});

function finishShift(state: GameState, ctx: Ctx, activity: Activity): void {
  const { player } = state;
  const overtime = activity.ref.startsWith('overtime:');
  const id = overtime ? activity.ref.slice(9) : activity.ref;
  const job = heldJobs(player).find((held) => held.id === id);
  if (!job) return;
  const def = jobDef(ctx, job.id)!;
  if (overtime) {
    const extra = activity.hoursTotal - activity.hoursLeft;
    // Hours already on the clock today: today's shift, then any extra hours before these.
    const today = dayOf(state.hour - extra);
    const shift = job.lastShiftDay === today ? def.hours : 0;
    const booked = player.lastDone['overtime_hours'] ?? activity.hoursTotal;
    const before = shift + booked - activity.hoursTotal;
    for (let hour = 1; hour <= extra; hour++) {
      const week = (job.weekHours ?? 0) + 1;
      job.weekHours = week;
      job.unpaidGross += Math.round(job.hourlyWage * hourRate(state.cityId, before + hour, week));
    }
    payWages(state, ctx, job);
    return;
  }
  // Hours missed at the end of a shift are not paid. Arriving early was never paid either.
  const worked = Math.max(0, def.hours - activity.hoursLeft);
  const { work } = ctx.data.balance;
  const { score, drags } = shiftQuality(state, def.mainSkill);
  job.performance += (score - job.performance) * work.performanceDrift;
  const share = worked / def.hours;
  for (let hour = 1; hour <= worked; hour++) {
    const week = (job.weekHours ?? 0) + 1;
    job.weekHours = week;
    job.unpaidGross += Math.round(job.hourlyWage * hourRate(state.cityId, hour, week));
  }
  payWages(state, ctx, job);
  if (share >= 0.5) {
    job.daysWorked++;
    player.experience[def.track] = (player.experience[def.track] ?? 0) + 1;
  }
  for (const skill of SKILL_IDS) {
    const gain = def.skillGains[skill];
    if (gain !== undefined) ctx.changeSkill(skill, gain * work.skillPace * share);
  }
  if (share < 1) {
    job.performance = Math.max(0, job.performance - Math.round(12 * (1 - share)));
    ctx.notice('bad', `You left early. Paid for ${worked} of ${def.hours} hours.`);
  }
  if (job.performance < work.fireBelow) {
    const why = drags.length > 0 ? ` You had been showing up ${drags.join(' and ')}.` : '';
    ctx.loseJob(`You were let go for poor performance.${why}`, job);
  } else if (score < work.fireBelow + 6 && drags.length > 0) {
    ctx.notice('bad', `A bad shift. You were ${drags.join(' and ')}, and it showed.`);
  }
}

function payWages(state: GameState, ctx: Ctx, job: JobState): void {
  if (job.unpaidGross <= 0) return;
  const gross = job.unpaidGross;
  // Withheld as one of the week's shifts, so a week of them is taxed as a week's pay.
  const shifts = jobDef(ctx, job.id)!.days.length;
  const tax = Math.round(
    weeklyWithholding(gross * shifts, cityOf(state, ctx.data), ctx.data.national) / shifts,
  );
  job.unpaidGross = 0;
  state.finance.taxesPaid += tax;
  ctx.changeMoney(gross - tax, `Paycheck (${formatMoney(gross)} before ${formatMoney(tax)} tax)`);
  state.finance.incomeByDay[state.finance.incomeByDay.length - 1]! += gross;
  if (state.events.flags['first_paycheck'] === undefined) {
    state.events.flags['first_paycheck'] = 1;
    ctx.moment('Cashed a first real paycheck.', 38);
  }
}

function checkMissedShift(state: GameState, ctx: Ctx, job: JobState): void {
  const def = jobDef(ctx, job.id)!;
  const yesterday = dayOf(state.hour) - 1;
  if (yesterday < dayOf(job.startedHour) + 1) return;
  if (yesterday <= (state.player.lastDone['leave_until'] ?? -1)) return;
  if (!def.days.includes(yesterday % 7) || job.lastShiftDay === yesterday) return;
  const collapsed = state.player.collapses.at(-1);
  if (collapsed !== undefined && state.hour - collapsed < 5 * HOURS_PER_DAY) return;
  job.warnings++;
  job.performance = Math.max(0, job.performance - 12);
  if (job.warnings >= ctx.data.balance.work.maxWarnings) {
    ctx.loseJob(`Fired after ${job.warnings} missed shifts.`, job);
  } else {
    ctx.notice(
      'bad',
      `You missed a shift. Warning ${job.warnings} of ${ctx.data.balance.work.maxWarnings}.`,
    );
  }
}

function raiseCheck(state: GameState, ctx: Ctx): Check {
  const { place } = state.player;
  if (!state.player.job) return block('You have no job');
  const job = jobHere(state, ctx, place);
  if (!job) return block('Ask at work', 1);
  const since = (state.hour - job.lastRaiseHour) / HOURS_PER_DAY;
  const wait = ctx.data.balance.work.raiseEveryDays;
  if (since < wait)
    return block(`They review pay every ${wait} days. ${Math.ceil(wait - since)} to go`, 1);
  return allow(1);
}
/** Pay catches up with the market; good work earns more on top. */
function giveRaise(state: GameState, ctx: Ctx, job: JobState, asked: boolean): void {
  const def = jobDef(ctx, job.id)!;
  const { raiseShare } = ctx.data.balance.work;
  job.lastRaiseHour = state.hour;
  const share = raiseShare * clamp((job.performance - 40) / 35, 0, 1.6) * (asked ? 1.25 : 0.7);
  const ceiling = toCents(
    cityOf(state, ctx.data).wages[def.wageKey].value *
      state.economy.wageIndex *
      ctx.data.balance.work.wageCeiling,
  );
  const next = Math.min(ceiling, Math.round(job.hourlyWage * (1 + share)));
  if (next > job.hourlyWage + 5) {
    ctx.notice('good', `A raise: ${formatMoney(job.hourlyWage)} to ${formatMoney(next)} an hour.`);
    job.hourlyWage = next;
  } else if (asked) {
    ctx.notice('info', 'No raise this time. "There\'s a freeze," they say, from a new chair.');
  }
}

// ---------------------------------------------------------------------- study

function studyCheck(state: GameState, ctx: Ctx, paid: boolean): Check {
  const { hours } = ctx.data.balance.study;
  if (state.player.place !== 'library') return block('Go to the library', hours);
  const hour = hourOfDay(state.hour);
  if (hour < 9 || hour >= 20) return block('Open 9 am to 8 pm', hours);
  if (state.player.needs.sleep < 15) return block('You keep reading the same line', hours);
  if (state.player.lastDone['study'] === dayOf(state.hour))
    return block('Enough for one day', hours);
  // One class session is a tenth of a credit hour's price.
  return paid
    ? payable(state, hours, Math.round(priceOf(state, ctx.data.national.living.communityClass) / 5))
    : allow(hours);
}

function check(state: GameState, action: Action, ctx: Ctx): Check | null {
  switch (action.type) {
    case 'gig': {
      const gig = gigDef(ctx, action.gig);
      return gig ? gigCheck(state, ctx, gig) : block('Unknown gig');
    }
    case 'apply': {
      const job = jobDef(ctx, action.job);
      return job ? applyCheck(state, ctx, job) : block('Unknown job');
    }
    case 'work':
      return workCheck(state, ctx, action.job);
    case 'overtime':
      return overtimeCheck(state, ctx, action.hours);
    case 'quit_job':
      return state.player.job ? allow() : block('You have no job');
    case 'ask_raise':
      return raiseCheck(state, ctx);
    case 'keep_job':
      return keepCheck(state, ctx);
    case 'hustle':
      return state.player.activity?.type === 'work' || state.player.activity?.type === 'gig'
        ? allow()
        : block('You are not at work');
    case 'study':
      return studyCheck(state, ctx, action.paid);
    default:
      return null;
  }
}
export const checkWorkAction = check;

function workedLast(player: PlayerState, job: JobState): void {
  player.otherJobs = heldJobs(player).filter((held) => held !== job);
  player.job = job;
}

const SKILL_NAMES: Record<SkillId, string> = {
  labor: 'physical work',
  service: 'service work',
  technical: 'technical skills',
  people: 'people skills',
};

function layoff(state: GameState, ctx: Ctx, job: JobState): void {
  const def = jobDef(ctx, job.id)!;
  const { phase } = state.economy;
  // Strong performers are the last to go.
  const odds =
    def.layoffRisk *
    ctx.data.balance.work.layoffsByPhase[phase] *
    clamp(1.5 - job.performance / 70, 0.25, 1.5);
  if (job.endsHour !== undefined) return;
  if (phase !== 'boom' && ctx.rng.chance(odds)) {
    const days = ctx.data.balance.work.noticeDays;
    job.endsHour = state.hour + days * HOURS_PER_DAY;
    const why = phase === 'normal' ? 'is cutting positions' : `blames the ${phase}`;
    ctx.notice(
      'bad',
      `Layoff notice: ${def.employer} ${why}. Your last day is in ${days} days, with ${formatMoney(severance(ctx, job))} severance. You can ask to be kept on, at work.`,
    );
    ctx.crisis('a layoff notice');
  }
}
/** What is paid on the way out. Only for people who are let go through no fault of their own. */
const severance = (ctx: Ctx, job: JobState): Cents => {
  const def = jobDef(ctx, job.id)!;
  const week = job.hourlyWage * def.hours * def.days.length;
  return Math.round(week * ctx.data.balance.work.severanceWeeks);
};
/** The last day. Whoever did well there takes a good word along to the next application. */
function lastDay(state: GameState, ctx: Ctx, job: JobState): void {
  const def = jobDef(ctx, job.id)!;
  ctx.changeMoney(severance(ctx, job), 'Severance pay');
  const praised = job.performance >= ctx.data.balance.work.referenceFrom;
  if (praised) state.events.flags['reference'] = 1;
  ctx.loseJob(
    `Laid off from ${def.employer}, as announced. They gave you severance${praised ? ' and a good reference' : ''}.`,
    job,
  );
}
/** More than this in one shift is not noticed by anybody. */
export const HUSTLES = 3;
const keepOdds = (state: GameState, job: JobState): number =>
  clamp(0.1 + job.performance / 160 + state.player.skills.people / 400, 0.1, 0.75);

function keepCheck(state: GameState, ctx: Ctx): Check | null {
  const job = heldJobs(state.player).find((held) => held.endsHour !== undefined);
  if (!job) return null;
  if (state.player.place !== jobDef(ctx, job.id)!.place) return block('Ask at work', 1);
  if (job.pleaded) return block('You have asked. The answer stands', 1);
  const hour = hourOfDay(state.hour);
  return hour < 7 || hour >= 18 ? block('The manager is in 7 am to 6 pm', 1) : allow(1);
}

export const workSystem: GameSystem = {
  id: 'work',

  onHour(state, ctx) {
    const { activity } = state.player;
    if (!activity) return;
    if (activity.type === 'work' && state.player.job) {
      const id = activity.ref.replace('overtime:', '');
      const { strain } = jobDef(ctx, id)!;
      strainPerHour(ctx, strain, 'Work');
      if (activity.ref.startsWith('overtime:')) {
        strainPerHour(ctx, halved(strain), 'Long hours');
      }
    } else if (activity.type === 'gig') {
      strainPerHour(ctx, gigDef(ctx, activity.ref)!.strain, 'Hard work');
    }
  },

  onActivityEnd(state, activity, ctx) {
    const { player } = state;
    if (activity.type === 'work') finishShift(state, ctx, activity);
    else if (activity.type === 'gig') {
      const gig = gigDef(ctx, activity.ref)!;
      const { score } = shiftQuality(state, gig.mainSkill);
      const slow = score < 30;
      const share = (activity.hoursTotal - activity.hoursLeft) / activity.hoursTotal;
      const pay = Math.round(
        gigPay(state, ctx, gig) *
          share *
          (slow ? 0.85 : 1) *
          (1 + ctx.data.balance.work.hustlePay * (activity.hustled ?? 0)),
      );
      if (slow) {
        ctx.notice('bad', 'Docked 15%. You were too worn out or hungry to keep up.');
      }
      if (pay > 0) {
        // Gigs pay cash in hand, even if the player has a bank account.
        state.finance.cash += pay;
        state.finance.ledger.push({
          hour: state.hour,
          amount: pay,
          reason: gig.title,
          balance: ctx.funds() + state.finance.savings,
        });
        state.finance.incomeByDay[state.finance.incomeByDay.length - 1]! += pay;
      }
      for (const skill of SKILL_IDS) {
        const gain = gig.skillGains[skill];
        if (gain !== undefined) ctx.changeSkill(skill, gain * share);
      }
      if (share < 1) return;
      if (gig.id === 'dish_shift') ctx.changeNeed('food', 30, 'Staff meal');
      if (gig.id === 'day_labor' && score > 45) {
        ctx.changeRelationship('ray', { trust: 0.8, respect: 0.8 });
        const days = (state.events.flags['ray_days'] ?? 0) + 1;
        state.events.flags['ray_days'] = days;
        if (days === 8) ctx.remember('ray', { kind: 'hard_worker', weight: 0.5, floor: 0.4 });
      }
    } else if (activity.type === 'study') {
      const [mode, skill] = activity.ref.split(':') as ['paid' | 'free', SkillId];
      const { study } = ctx.data.balance;
      const perHour = mode === 'paid' ? study.classPerHour : study.libraryPerHour;
      ctx.changeSkill(skill, perHour * (activity.hoursTotal - activity.hoursLeft));
      ctx.changeNeed('calm', 1, 'Learning something');
    } else if (activity.type === 'errand' && activity.ref.startsWith('apply:')) {
      const job = jobDef(ctx, activity.ref.slice(6))!;
      const odds = player.lastDone['apply_odds'] ?? 0;
      const played = player.lastDone['apply_score'] ?? 0;
      player.lastDone['apply_score'] = 0;
      // Whoever played the interview has earned the answer. Routines and bots roll for it.
      if (played > 0 ? played > interviewWins(odds) : ctx.rng.chance(odds)) {
        const old = replaces(state, ctx, job);
        const start = shiftFor(state, ctx, job) ?? job.startHour;
        if (old) payWages(state, ctx, old);
        const rest = heldJobs(player).filter((held) => held !== old);
        player.otherJobs = rest;
        player.job = {
          id: job.id,
          startedHour: state.hour,
          hourlyWage: startingWage(state, ctx, job),
          performance: ctx.data.balance.work.performanceStart,
          warnings: 0,
          daysWorked: 0,
          lastShiftDay: dayOf(state.hour),
          unpaidGross: 0,
          lastRaiseHour: state.hour,
          ...(start === job.startHour ? {} : { shiftStart: start }),
        };
        state.events.flags['reference'] = 0;
        ctx.notice(
          'good',
          `Hired: ${job.title} at ${job.employer}, ${formatMoney(player.job.hourlyWage)} an hour. ${start === job.startHour ? 'You start next shift.' : `Your shifts start at ${start % 12 || 12} ${start < 12 ? 'am' : 'pm'}.`}`,
        );
        ctx.changeNeed('calm', 8, 'Got the job');
        ctx.moment(
          old ? `Moved up to ${job.title}.` : `Hired as ${job.title} at ${job.employer}.`,
          28 + job.level * 10,
        );
      } else {
        ctx.notice('bad', `No luck with the ${job.title} job. They said they'd "keep it on file."`);
        ctx.changeNeed('calm', -3, 'Turned down');
      }
    } else if (activity.type === 'errand' && activity.ref === 'raise') {
      const job = jobHere(state, ctx, player.place);
      if (job) giveRaise(state, ctx, job, true);
    } else if (activity.type === 'errand' && activity.ref === 'keep_job') {
      const job = heldJobs(player).find((held) => held.endsHour !== undefined);
      if (!job) return;
      job.pleaded = true;
      if (ctx.rng.chance(keepOdds(state, job))) {
        delete job.endsHour;
        ctx.notice('good', 'They found the money. You keep your job, and nobody says why.');
        ctx.moment('Talked them out of a layoff.', 40);
      } else ctx.notice('bad', 'They are sorry, and they mean it. The date stands.');
    }
  },

  onDay(state, ctx) {
    for (const job of heldJobs(state.player)) {
      checkMissedShift(state, ctx, job);
      if (!heldJobs(state.player).includes(job)) continue;
      if (job.endsHour !== undefined && state.hour >= job.endsHour) {
        lastDay(state, ctx, job);
        continue;
      }
      if (weekdayOf(state.hour) === 5) {
        // A new week for overtime. Anything an older save was still owed is paid now.
        payWages(state, ctx, job);
        job.weekHours = 0;
      }
      if (state.hour - job.lastRaiseHour > 300 * HOURS_PER_DAY) giveRaise(state, ctx, job, false);
      if (job.warnings > 0 && dayOf(state.hour) % 60 === 0) job.warnings--;
    }
    const days = state.finance.incomeByDay;
    days.push(0);
    if (days.length > 60) days.shift();
  },

  onMonth(state, ctx) {
    for (const job of heldJobs(state.player)) layoff(state, ctx, job);
  },
  getActions(state, ctx) {
    const options: ActionOption[] = [];
    const { player } = state;
    const add = (
      action: Action,
      label: string,
      group: ActionOption['group'],
      hint?: string,
    ): void => {
      options.push(option(action, label, group, check(state, action, ctx)!, hint));
    };
    for (const job of heldJobs(player)) {
      const def = jobDef(ctx, job.id)!;
      // The first job needs no name: actions without one mean it.
      const named = job === player.job ? {} : { job: job.id };
      if (def.days.includes(weekdayOf(state.hour)) && job.lastShiftDay !== dayOf(state.hour)) {
        add(
          { type: 'work', ...named },
          `Work your shift (${def.title})`,
          'life',
          `${formatMoney(job.hourlyWage)} an hour before tax, paid when the shift ends.`,
        );
      }
      add({ type: 'quit_job', ...named }, `Quit (${def.title})`, 'meta');
    }
    const leaving = heldJobs(player).find((job) => job.endsHour !== undefined);
    if (leaving && jobHere(state, ctx, player.place) === leaving) {
      add(
        { type: 'keep_job' },
        'Ask to be kept on',
        'place',
        `About ${Math.round(keepOdds(state, leaving) * 100)}% with your record here. You can ask once.`,
      );
    }
    if (jobHere(state, ctx, player.place)) {
      add({ type: 'ask_raise' }, 'Ask for a raise', 'place');
      for (const hours of [2, 4, 8]) {
        add(
          { type: 'overtime', hours },
          `Work ${hours} extra hours`,
          'place',
          'Overtime pay past 40 hours a week, paid when you finish.',
        );
      }
    }
    for (const gig of ctx.data.gigs) {
      if (gig.place !== player.place) continue;
      const odds = Math.round(gigChance(state, ctx, gig) * 100);
      add(
        { type: 'gig', gig: gig.id },
        `${gig.title} (est. ${formatMoney(gigPay(state, ctx, gig))})`,
        'place',
        `${odds < 100 ? `${odds}% chance of a spot. ` : ''}Paid when you finish. ${gig.hint}`,
      );
    }
    for (const job of ctx.data.jobs) {
      if (job.place !== player.place || job.id === player.job?.id) continue;
      add(
        { type: 'apply', job: job.id },
        `Apply: ${job.title} (${formatMoney(startingWage(state, ctx, job))}/hr)`,
        'place',
        `${job.employer}. Win ${interviewWins(applyChance(state, ctx, job))} of 3 rounds in the interview.`,
      );
    }
    if (player.place === 'library') {
      for (const skill of SKILL_IDS) {
        add(
          { type: 'study', skill, paid: false },
          `Read up on ${SKILL_NAMES[skill]}`,
          'place',
          'Free and slow.',
        );
      }
      for (const skill of SKILL_IDS) {
        add(
          { type: 'study', skill, paid: true },
          `Take a class in ${SKILL_NAMES[skill]}`,
          'place',
          'Costs money, works faster.',
        );
      }
    }
    return options;
  },

  handleAction(state, action, ctx) {
    const result = check(state, action, ctx);
    if (!result) return false;
    if (result.blocked !== null) return true;
    const { player } = state;
    const today = dayOf(state.hour);
    switch (action.type) {
      case 'gig': {
        const gig = gigDef(ctx, action.gig)!;
        if (gig.id === 'day_labor') state.npcs['ray']!.met = true;
        if (!ctx.rng.chance(gigChance(state, ctx, gig))) {
          player.lastDone[`gig_refused_${gig.id}`] = today;
          ctx.notice(
            'bad',
            `No spot for you: ${gig.title.toLowerCase()} filled up before your turn.`,
          );
          ctx.startActivity({ type: 'wait', ref: 'wait', label: 'Waiting in line', hoursLeft: 1 });
          break;
        }
        ctx.startActivity({ type: 'gig', ref: gig.id, label: gig.title, hoursLeft: gig.hours });
        break;
      }
      case 'apply': {
        const job = jobDef(ctx, action.job)!;
        player.lastDone[`applied_${job.id}`] = today;
        player.lastDone['apply_odds'] = applyChance(state, ctx, job);
        // One more than the rounds won, so that zero means it was not played.
        player.lastDone['apply_score'] =
          action.score === undefined ? 0 : clamp(Math.floor(action.score) || 0, 0, 3) + 1;
        ctx.startActivity({
          type: 'errand',
          ref: `apply:${job.id}`,
          label: 'Interview',
          hoursLeft: result.hours,
        });
        break;
      }
      case 'hustle': {
        const { activity } = player;
        const job = player.job;
        if (activity?.type !== 'work' && activity?.type !== 'gig') break;
        const done = activity.hustled ?? 0;
        if (done >= HUSTLES) break;
        activity.hustled = done + 1;
        // Day work has no boss who remembers. It is paid for when it is done.
        if (activity.type === 'gig' || !job) break;
        job.performance = Math.min(100, job.performance + 0.4);
        break;
      }
      case 'work': {
        const job = heldJobs(player).find((held) => !action.job || held.id === action.job)!;
        workedLast(player, job);
        const def = jobDef(ctx, job.id)!;
        const late = hourOfDay(state.hour) - shiftStart(job, def);
        if (late > 0) {
          job.performance = Math.max(0, job.performance - late * 4);
          ctx.notice('bad', `${late} hour${late > 1 ? 's' : ''} late. They noticed.`);
        }
        job.lastShiftDay = today;
        player.place = def.place;
        commute(state, ctx);
        ctx.startActivity({ type: 'work', ref: job.id, label: def.title, hoursLeft: result.hours });
        break;
      }
      case 'overtime': {
        const job = jobHere(state, ctx, player.place)!;
        workedLast(player, job);
        const same = player.lastDone['overtime_day'] === today;
        player.lastDone['overtime_hours'] =
          (same ? player.lastDone['overtime_hours']! : 0) + action.hours;
        player.lastDone['overtime_day'] = today;
        ctx.startActivity({
          type: 'work',
          ref: `overtime:${job.id}`,
          label: 'Overtime',
          hoursLeft: action.hours,
        });
        break;
      }
      case 'quit_job': {
        const job = heldJobs(player).find((held) => !action.job || held.id === action.job);
        if (!job) break;
        payWages(state, ctx, job);
        const rest = heldJobs(player).filter((held) => held !== job);
        player.job = rest.shift() ?? null;
        player.otherJobs = rest;
        ctx.notice('info', 'You quit.');
        if (!player.job && !player.business) ctx.crisis('you quit your job');
        break;
      }
      case 'keep_job':
        ctx.startActivity({
          type: 'errand',
          ref: 'keep_job',
          label: 'Asking to stay',
          hoursLeft: 1,
        });
        break;
      case 'ask_raise':
        ctx.startActivity({
          type: 'errand',
          ref: 'raise',
          label: 'Asking for a raise',
          hoursLeft: 1,
        });
        break;
      case 'study':
        ctx.changeMoney(-result.cost, 'Class fee');
        player.lastDone['study'] = today;
        ctx.startActivity({
          type: 'study',
          ref: `${action.paid ? 'paid' : 'free'}:${action.skill}`,
          label: action.paid ? 'In class' : 'Studying',
          hoursLeft: result.hours,
        });
        break;
    }
    return true;
  },
};
