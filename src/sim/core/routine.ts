import { stepTowards } from '../checks.ts';
import { heldJobs, shiftStart } from '../work/jobs.ts';
import { npcPlace } from '../npc/npcSystem.ts';
import { dayOf, hourOfDay, weekdayOf } from './clock.ts';
import type { Ctx } from './context.ts';
import { hasKitchen, housingRank, monthlyExpenses } from './status.ts';
import type { Action, Cents, GameState, PlaceId } from './types.ts';

/** Splits spare money once a week. Returns one step at a time. */
function budget(state: GameState, ctx: Ctx): Action | null {
  const { player, finance } = state;
  const today = dayOf(state.hour);
  if (!finance.hasBank || weekdayOf(state.hour) !== 6 || player.lastDone['budget'] === today) {
    return null;
  }
  const step = (player.lastDone['budget_step'] ?? 0) + 1;
  player.lastDone['budget_step'] = step;
  if (step > 3) {
    player.lastDone['budget_step'] = 0;
    player.lastDone['budget'] = today;
    return null;
  }
  // Keep enough at hand for the next month's bills.
  const keep = Math.max(1.15, player.routine.buffer ?? 0);
  const spare = ctx.funds() - Math.round(monthlyExpenses(state, ctx.data) * keep);
  if (spare < 2000) return null;
  const { routine } = player;
  // Later steps see less spare money, so shares are taken from what is left.
  const later = routine.extraToSavings + routine.extraToFund;
  const portion = (share: number, rest: number): Cents =>
    share <= 0 ? 0 : Math.round((spare * share) / Math.max(1, share + rest) / 100) * 100;
  if (step === 1) {
    const debt = finance.debts
      .filter((d) => d.kind !== 'mortgage' && d.kind !== 'store')
      .sort((a, b) => b.apr - a.apr || a.balance - b.balance)[0];
    if (!debt) return null;
    const amount = Math.min(debt.balance, portion(routine.extraToDebt, later));
    return amount > 0 ? { type: 'repay', debtId: debt.id, amount } : null;
  }
  if (step === 2) {
    const amount = portion(routine.extraToSavings, routine.extraToFund);
    return amount > 0 ? { type: 'save', amount } : null;
  }
  const amount = portion(routine.extraToFund, 0);
  return amount > 0 ? { type: 'invest', amount } : null;
}

function visitFriend(state: GameState, ctx: Ctx): Action | null {
  let best: { id: string; place: PlaceId | null; need: number } | null = null;
  for (const def of ctx.data.npcs) {
    const npc = state.npcs[def.id]!;
    if (!npc.met || npc.gone) continue;
    const together = npc.romance === 'partner';
    const place = together ? null : npcPlace(def, state.hour);
    if (place === null && !together) continue;
    if (state.player.lastDone[`chat_${def.id}`] === dayOf(state.hour)) continue;
    const away = (state.hour - npc.lastContactHour) / 24;
    const need = away * (together || npc.romance === 'dating' ? 4 : 1) + npc.affection / 12;
    if (!best || need > best.need) best = { id: def.id, place, need };
  }
  if (!best) return null;
  const { id, place } = best;
  const romance = state.npcs[id]!.romance;
  if (romance === 'dating' || romance === 'partner') {
    const date = stepTowards(state, ctx, place, { type: 'talk', npc: id, topic: 'date' });
    if (date && ctx.funds() > monthlyExpenses(state, ctx.data) / 2) return date;
  }
  return stepTowards(state, ctx, place, { type: 'talk', npc: id, topic: 'chat' });
}

function freeTime(state: GameState, ctx: Ctx): Action | null {
  const { player } = state;
  const { needs, routine } = player;
  if (needs.calm < 40 && player.lastDone['routine_rest'] !== dayOf(state.hour)) {
    player.lastDone['routine_rest'] = dayOf(state.hour);
    const rest = stepTowards(state, ctx, 'park', { type: 'relax' });
    // People who work every spare hour stop calling.
    return routine.freeTime === 'extra_work' ? rest : (visitFriend(state, ctx) ?? rest);
  }
  // Studying still leaves some time for people. Working every spare hour does not.
  const social = { friends: 1, rest: 3, study: 6, extra_work: 60 }[routine.freeTime];
  if (
    dayOf(state.hour) - (player.lastDone['routine_social'] ?? -99) >= social &&
    needs.sleep > 30
  ) {
    const visit = visitFriend(state, ctx);
    if (visit) {
      if (visit.type !== 'travel') player.lastDone['routine_social'] = dayOf(state.hour);
      return visit;
    }
  }
  if (routine.freeTime === 'study' && needs.sleep > 35 && needs.calm > 30) {
    const skill = routine.studySkill;
    const rich = ctx.funds() > monthlyExpenses(state, ctx.data) * 1.3;
    return (
      (rich ? stepTowards(state, ctx, 'library', { type: 'study', skill, paid: true }) : null) ??
      stepTowards(state, ctx, 'library', { type: 'study', skill, paid: false })
    );
  }
  if (routine.freeTime === 'extra_work' && needs.sleep > 45 && needs.health > 45) {
    if (player.business) {
      const run = stepTowards(state, ctx, null, { type: 'run_business' });
      if (run) return run;
    }
    for (const gig of ctx.data.gigs) {
      if (gig.id === 'collect_cans' || gig.id === 'day_labor') continue;
      const step = stepTowards(state, ctx, gig.place, { type: 'gig', gig: gig.id });
      if (step) return step;
    }
  }
  return null;
}

/**
 * Plays the player's routine in Week and Month mode, through exactly the same actions a person
 * would pick in Day mode.
 */
export function planRoutine(state: GameState, ctx: Ctx): Action | null {
  const { player } = state;
  const { needs, routine } = player;
  const hour = hourOfDay(state.hour);

  // Two jobs can leave no hours to sleep in. Someone about to drop misses a shift, and is marked
  // down for it, before they end up in the hospital.
  if (heldJobs(player).length > 1 && (needs.sleep < 14 || needs.health < 20)) {
    const rest = stepTowards(state, ctx, null, { type: 'sleep', where: 'home' });
    if (rest) return rest;
  }
  // The shift that comes first is the one to get to.
  let work: Action | null = null;
  for (const job of heldJobs(player)) {
    const step = stepTowards(state, ctx, null, { type: 'work', job: job.id });
    if (!step) continue;
    work = step;
    const def = ctx.data.jobs.find((j) => j.id === job.id)!;
    if (hour >= shiftStart(job, def)) return step;
  }
  if (hour >= 22 || hour < 5 || needs.sleep < 18) {
    const sleep = stepTowards(state, ctx, null, { type: 'sleep', where: 'home' });
    if (sleep) return sleep;
  }
  if (needs.health < 45) {
    const doctor = stepTowards(state, ctx, 'clinic', { type: 'see_doctor' });
    if (doctor) return doctor;
  }
  if (needs.food < 52) {
    const home = stepTowards(state, ctx, null, { type: 'eat', meal: 'home' });
    const out = stepTowards(state, ctx, 'diner', { type: 'eat', meal: 'restaurant' }) ?? undefined;
    if (routine.meals === 'restaurant' && out) return out;
    if (routine.meals !== 'cheap' && home) return home;
    const cheap = stepTowards(state, ctx, 'diner', { type: 'eat', meal: 'cheap' });
    if (cheap) return cheap;
    if (home) return home;
    const free = stepTowards(state, ctx, 'shelter', { type: 'eat', meal: 'free' });
    if (free) return free;
  }
  if (hasKitchen(state) && routine.meals === 'home' && player.mealsAtHome < 4) {
    const shop = stepTowards(state, ctx, 'market', { type: 'buy_groceries' });
    if (shop) return shop;
  }
  if (needs.hygiene < 55) {
    const wash =
      stepTowards(state, ctx, null, { type: 'wash', where: 'home' }) ??
      stepTowards(state, ctx, 'market', { type: 'wash', where: 'motel' });
    if (wash) return wash;
  }
  // Leave the hour before a shift alone.
  if (work) return null;
  if (player.business && !player.job && weekdayOf(state.hour) < 6) {
    const run = stepTowards(state, ctx, null, { type: 'run_business' });
    if (run) return run;
  }
  if (hour >= 9 && hour < 21 && housingRank(player.housing.id) >= 2) {
    const money = budget(state, ctx);
    if (money) return money;
    const job = player.job && ctx.data.jobs.find((j) => j.id === player.job!.id);
    const shiftSoon =
      job &&
      job.days.includes(weekdayOf(state.hour)) &&
      player.job!.lastShiftDay !== dayOf(state.hour) &&
      hour < job.startHour &&
      job.startHour - hour < 5;
    if (!shiftSoon) return freeTime(state, ctx);
  }
  return null;
}
