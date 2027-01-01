import type { Effect, GameData, Outcome } from '../src/data/schemas/index.ts';
import { dayOf, hourOfDay, hoursUntil, weekdayOf } from '../src/sim/core/clock.ts';
import { createContext, type Ctx } from '../src/sim/core/context.ts';
import { allHold } from '../src/sim/core/facts.ts';
import { createRng } from '../src/sim/core/rng.ts';
import { hasAddress, housingRank, modeBlocked, monthlyExpenses } from '../src/sim/core/status.ts';
import {
  PLACE_IDS,
  type Action,
  type Engine,
  type GameState,
  type PlaceId,
  type Rng,
  type Routine,
} from '../src/sim/core/types.ts';
import { stepTowards } from '../src/sim/checks.ts';
import { eventDef } from '../src/sim/events/eventSystem.ts';
import { viewScene } from '../src/sim/life/crimeSystem.ts';
import { startRun } from '../src/sim/index.ts';
import { npcPlace } from '../src/sim/npc/npcSystem.ts';

export const BOT_IDS = ['random', 'sensible', 'greedy'] as const;
export type BotId = (typeof BOT_IDS)[number];

/** Variations on a plan, so results do not hinge on one favourite strategy. */
export interface Plan {
  track: 'food' | 'trades' | 'office' | 'care';
  business: 'food_cart' | 'cleaning' | 'repair_shop' | null;
  invests: boolean;
}

export interface BotRun {
  bot: BotId;
  plan: Plan;
  state: Readonly<GameState>;
  /** Days spent in each mode. */
  modeDays: Record<GameState['mode'], number>;
  events: number;
}

// --------------------------------------------------------------------- choices

interface Values {
  money: number;
  self: number;
  people: number;
}
const VALUES: Record<'sensible' | 'greedy', Values> = {
  sensible: { money: 1, self: 1, people: 1 },
  greedy: { money: 3, self: 0.15, people: 0.05 },
};

function worth(effect: Effect, values: Values, funds: number): number {
  switch (effect.type) {
    case 'money':
      // A dollar matters more to someone with ten than to someone with ten thousand.
      return (effect.amount * values.money) / Math.max(12, Math.sqrt(Math.max(1, funds)) * 2);
    case 'debt':
      return (
        (-effect.amount * 0.7 * values.money) / Math.max(12, Math.sqrt(Math.max(1, funds)) * 2)
      );
    case 'need':
      return effect.amount * 0.25 * values.self;
    case 'skill':
      return effect.amount * 0.6 * values.money;
    case 'credit':
      return effect.amount * 0.08 * values.money;
    case 'performance':
      return effect.amount * 0.25 * values.money;
    case 'relationship':
      return (
        ((effect.trust ?? 0) + (effect.affection ?? 0) + (effect.respect ?? 0)) *
        0.22 *
        values.people
      );
    case 'remember':
      return effect.weight * 4 * values.people;
    case 'npc_loan':
      return effect.amount > 0 ? effect.amount * 0.02 * values.people : 0;
    case 'lose_job':
      return -25;
    case 'lose_housing':
      return -30;
    case 'couch':
      return 12;
    case 'item':
      return effect.gain ? 5 : -5;
    case 'time':
      return -effect.hours * 0.35;
    case 'npc_leaves':
      return -3 * values.people;
    default:
      return 0;
  }
}

const expected = (outcomes: Outcome[], values: Values, funds: number): number => {
  const total = outcomes.reduce((sum, o) => sum + o.weight, 0);
  return outcomes.reduce(
    (sum, o) =>
      sum + (o.weight / total) * o.effects.reduce((s, e) => s + worth(e, values, funds), 0),
    0,
  );
};

/** Hands over the money, runs from a fight, and takes the free lawyer unless it can pay. */
function faceScene(state: GameState, ctx: Ctx, rng: Rng): Action {
  const { moves } = viewScene(state, ctx)!;
  const wanted =
    state.scene!.kind === 'jail'
      ? ['work', 'people', 'rest']
      : state.scene!.kind === 'court'
        ? ['lawyer', rng.chance(0.5) ? 'plead' : 'defender', 'defender']
        : ['give', 'spray', 'stop', 'run'];
  for (const id of wanted) {
    const choice = moves.findIndex((m) => m.id === id && m.blocked === null);
    if (choice >= 0) return { type: 'choose', choice };
  }
  return { type: 'choose', choice: 0 };
}

/** Weighs the visible trade-offs of each open choice, with some human wobble. */
function chooseEvent(state: GameState, ctx: Ctx, values: Values, rng: Rng): Action {
  const { pending } = state.events;
  if (state.scene) return faceScene(state, ctx, rng);
  const def = eventDef(ctx.data, pending!.eventId)!;
  let best = 0;
  let bestScore = -Infinity;
  def.choices.forEach((choice, index) => {
    if (!allHold(state, ctx.data, choice.conditions, pending!.npc ?? undefined)) return;
    const score = expected(choice.outcomes, values, ctx.funds() / 100) + rng.range(-2, 2);
    if (score > bestScore) {
      best = index;
      bestScore = score;
    }
  });
  return { type: 'choose', choice: best };
}

// ------------------------------------------------------------------ random bot

function randomAction(engine: Engine, rng: Rng): Action {
  if (rng.chance(0.3) && !engine.getState().events.pending) {
    return { type: 'travel', place: rng.pick(PLACE_IDS) };
  }
  const open = engine.getActions().filter((o) => o.enabled && o.action.type !== 'end_run');
  return open.length === 0 ? { type: 'wait', hours: 1 } : rng.pick(open).action;
}

// ------------------------------------------------- sensible and greedy players

type Try = (place: PlaceId | null, action: Action) => Action | null;

/** Applies for the best job on offer that the player qualifies for. */
function seekJob(state: GameState, ctx: Ctx, plan: Plan, attempt: Try): Action | null {
  const current = ctx.data.jobs.find((j) => j.id === state.player.job?.id);
  const wages = ctx.data.cities[state.cityId]!.wages;
  const jobs = ctx.data.jobs
    .filter((job) => {
      if (!current) return true;
      if (job.track === current.track) return job.level > current.level;
      // Moves over to the career they wanted, unless it would mean a real pay cut.
      return (
        job.track === plan.track && wages[job.wageKey].value > wages[current.wageKey].value * 0.93
      );
    })
    .sort(
      (a, b) =>
        b.level - a.level || Number(b.track === plan.track) - Number(a.track === plan.track),
    );
  for (const job of jobs) {
    if (!current && job.track !== plan.track && dayOf(state.hour) < 5) continue;
    const step = attempt(job.place, { type: 'apply', job: job.id });
    if (step) return step;
  }
  return null;
}

function seekHousing(state: GameState, ctx: Ctx, bot: BotId, attempt: Try): Action | null {
  const { housing, job, business } = state.player;
  if (!job && !business) return null;
  const rank = housingRank(housing.id);
  if (housing.id === 'owned') return null;
  const ladder = ['shared_room', 'studio', 'one_bedroom', 'owned'] as const;
  // The greedy player stops at the cheapest door that locks.
  const top = bot === 'greedy' ? 1 : 4;
  for (let i = top - 1; i >= 0; i--) {
    const id = ladder[i]!;
    if (housingRank(id) <= rank) return null;
    const step =
      id === 'owned'
        ? attempt('realty', { type: 'buy_home', home: ctx.data.homes[0]!.id, down: 10 })
        : attempt('apartments', { type: 'rent', housing: id });
    if (!step) continue;
    if (id === 'shared_room') return step;
    const { housing: figures } = ctx.data.cities[state.cityId]!;
    const income = state.finance.incomeByDay.slice(-30).reduce((a, b) => a + b, 0);
    const rent = {
      studio: figures.studio.value,
      one_bedroom: figures.oneBedroom.value,
      owned: figures.homePrice.value * 0.0075,
    }[id];
    // Wants a place of their own, and takes it once rent is under 45% of gross pay. Many do.
    if (
      income > rent * state.economy.rentIndex * 100 * (id === 'studio' ? 2.2 : 3) &&
      ctx.funds() + state.finance.savings > rent * 100 * 4
    )
      return step;
  }
  return null;
}

function seekVoucher(state: GameState, ctx: Ctx, attempt: Try): Action | null {
  if ((state.events.flags['vouch'] ?? 0) > 0 || housingRank(state.player.housing.id) >= 4)
    return null;
  for (const def of ctx.data.npcs) {
    if (state.npcs[def.id]!.trust < 52) continue;
    const place = npcPlace(def, state.hour);
    if (!place) continue;
    const step = attempt(place, { type: 'talk', npc: def.id, topic: 'ask_reference' });
    if (step) return step;
  }
  return null;
}

function socialize(
  state: GameState,
  ctx: Ctx,
  attempt: Try,
  topics: ('chat' | 'date' | 'flirt' | 'commit' | 'repay' | 'help')[],
): Action | null {
  const known = ctx.data.npcs
    .map((def) => ({ def, npc: state.npcs[def.id]!, place: npcPlace(def, state.hour) }))
    .filter(({ npc, place }) => !npc.gone && place !== null)
    .sort((a, b) => b.npc.affection - a.npc.affection);
  for (const topic of topics) {
    for (const { def, npc, place } of known) {
      if (topic !== 'chat' && !npc.met) continue;
      if (topic === 'help' && !['address', 'food'].includes(def.help)) continue;
      if (topic === 'flirt' && npc.affection < 52) continue;
      if (topic === 'commit' && npc.affection < 72) continue;
      const step = attempt(place, { type: 'talk', npc: def.id, topic });
      if (step) return step;
    }
  }
  return null;
}

/** One decision in Day mode. */
function liveDay(state: GameState, ctx: Ctx, bot: BotId, plan: Plan): Action {
  const { player, finance } = state;
  const { needs } = player;
  const hour = hourOfDay(state.hour);
  const greedy = bot === 'greedy';
  const rank = housingRank(player.housing.id);
  const funds = ctx.funds();
  const attempt: Try = (place, action) => stepTowards(state, ctx, place, action);
  const first = (...steps: (() => Action | null)[]): Action | null => {
    for (const step of steps) {
      const action = step();
      if (action) return action;
    }
    return null;
  };
  const eatBelow = greedy ? 24 : 55;
  const washBelow = greedy ? 20 : 45;

  const action = first(
    () => attempt(null, { type: 'work' }),
    () =>
      needs.sleep < 30 && !greedy && (rank >= 2 || player.hasShelterBed)
        ? attempt(rank >= 2 ? null : 'shelter', { type: 'sleep', where: 'home' })
        : null,
    () => (player.housing.owed > 0 ? attempt(null, { type: 'pay_rent' }) : null),
    () => (needs.health < (greedy ? 12 : 45) ? attempt('clinic', { type: 'see_doctor' }) : null),
    () => (needs.food < eatBelow ? attempt(null, { type: 'eat', meal: 'home' }) : null),
    () =>
      needs.food < Math.max(eatBelow, 60) && !greedy
        ? attempt('shelter', { type: 'eat', meal: 'free' })
        : null,
    () =>
      needs.food < eatBelow - (funds < 3000 ? 22 : 8)
        ? attempt('diner', { type: 'eat', meal: 'cheap' })
        : null,
    () => (needs.food < 20 ? socialize(state, ctx, attempt, ['help']) : null),
    // Evening: a bed, if there is one.
    () =>
      rank <= 1 && !player.hasShelterBed && hour >= 17
        ? attempt('shelter', { type: 'shelter_bed' })
        : null,
    () =>
      rank <= 1 && player.hasShelterBed && hour >= 20
        ? attempt('shelter', { type: 'sleep', where: 'home' })
        : null,
    () =>
      rank >= 2 && (hour >= (greedy ? 23 : 21) || hour < 5)
        ? attempt(null, { type: 'sleep', where: 'home' })
        : null,
    () =>
      rank <= 1 && (hour >= 21 || hour < 5) && !player.hasShelterBed
        ? attempt('park', { type: 'sleep', where: 'rough' })
        : null,
    () =>
      needs.sleep < 14
        ? attempt(null, { type: 'sleep', where: rank >= 2 ? 'home' : 'rough' })
        : null,
    () =>
      !player.job && !player.business
        ? attempt('labor_office', { type: 'gig', gig: 'day_labor' })
        : null,
    // Paperwork that opens doors.
    () => (funds > 1500 ? attempt('county', { type: 'buy_item', item: 'id_card' }) : null),
    () => attempt('bank', { type: 'open_bank' }),
    () =>
      needs.hygiene < washBelow
        ? first(
            () => attempt(null, { type: 'wash', where: 'home' }),
            () => attempt('shelter', { type: 'wash', where: 'shelter' }),
            () => (funds > 2500 ? attempt('market', { type: 'wash', where: 'motel' }) : null),
          )
        : null,
    () => (funds > 9500 ? attempt('market', { type: 'buy_item', item: 'work_clothes' }) : null),
    () =>
      funds > 7500 && player.items.includes('work_clothes')
        ? attempt('market', { type: 'buy_item', item: 'phone' })
        : null,
    () =>
      !hasAddress(state) && player.items.includes('phone')
        ? socialize(state, ctx, attempt, ['help'])
        : null,
    () => (needs.hygiene > 30 && hour >= 8 ? seekJob(state, ctx, plan, attempt) : null),
    () =>
      rank >= 2 && player.mealsAtHome < 4 ? attempt('market', { type: 'buy_groceries' }) : null,
    () => seekHousing(state, ctx, bot, attempt),
    () => (rank < 4 && player.job ? seekVoucher(state, ctx, attempt) : null),
    () =>
      rank < 2 &&
      player.job &&
      (needs.health < 45 || needs.sleep < 25) &&
      funds > ctx.data.cities[state.cityId]!.housing.motelWeekly.value * 250
        ? attempt('motel', { type: 'rent', housing: 'motel' })
        : null,
    () => socialize(state, ctx, attempt, ['repay']),
    () =>
      needs.sleep > 35 && funds < 40000
        ? first(
            () => (!player.job ? attempt('bus_stop', { type: 'gig', gig: 'moving_help' }) : null),
            () =>
              !player.job || greedy ? attempt('diner', { type: 'gig', gig: 'dish_shift' }) : null,
            () =>
              !player.job && funds < 2500
                ? attempt('park', { type: 'gig', gig: 'collect_cans' })
                : null,
          )
        : null,
    () =>
      greedy
        ? null
        : socialize(
            state,
            ctx,
            attempt,
            needs.calm < 45 ? ['chat'] : ['commit', 'date', 'flirt', 'chat'],
          ),
    () => (needs.calm < 35 ? attempt('park', { type: 'relax' }) : null),
    () =>
      greedy || needs.sleep < 40
        ? null
        : attempt('library', { type: 'study', skill: studySkill(state, ctx, plan), paid: false }),
  );
  if (action) return action;
  // Shelter residents wait for check-in; early risers wait for the day to start.
  const until = rank <= 1 && hour < 17 && hour > 12 ? hoursUntil(state.hour, 17) : 1;
  void finance;
  return { type: 'wait', hours: Math.max(1, Math.min(4, until)) };
}

/** The skill the next job on the ladder is waiting for. */
function studySkill(state: GameState, ctx: Ctx, plan: Plan): Routine['studySkill'] {
  const current = ctx.data.jobs.find((j) => j.id === state.player.job?.id);
  const track = current?.track ?? plan.track;
  const next = ctx.data.jobs
    .filter((j) => j.track === track && j.level > (current?.level ?? 0))
    .sort((a, b) => a.level - b.level);
  for (const job of next) {
    for (const [skill, wanted] of Object.entries(job.requires.skills)) {
      if (state.player.skills[skill as Routine['studySkill']] < wanted!)
        return skill as Routine['studySkill'];
    }
  }
  if (plan.business) return ctx.data.balance.business[plan.business]!.skill;
  return 'people';
}

function routineFor(state: GameState, ctx: Ctx, bot: BotId, plan: Plan): Routine {
  const topLevel = ctx.data.jobs.find((j) => j.id === state.player.job?.id)?.level === 3;
  const cushion = state.finance.savings > monthlyExpenses(state, ctx.data) * 3;
  if (bot === 'greedy') {
    return {
      meals: 'cheap',
      freeTime: 'extra_work',
      studySkill: studySkill(state, ctx, plan),
      extraToDebt: 30,
      extraToSavings: 0,
      extraToFund: 70,
    };
  }
  return {
    meals: 'home',
    freeTime:
      state.player.business && state.player.job ? 'extra_work' : topLevel ? 'friends' : 'study',
    studySkill: studySkill(state, ctx, plan),
    extraToDebt: 60,
    extraToSavings: cushion && plan.invests ? 0 : 40,
    extraToFund: cushion && plan.invests ? 40 : 0,
  };
}

/** Big decisions, looked at once a week when life is stable. */
function manage(state: GameState, ctx: Ctx, bot: BotId, plan: Plan): Action | null {
  const attempt: Try = (place, action) => stepTowards(state, ctx, place, action);
  const { player } = state;
  // One serious try at a business. If it fails, back to a job.
  if (
    plan.business &&
    !player.business &&
    !state.events.moments.some((m) => m.text.startsWith('Opened a'))
  ) {
    const { startup } = ctx.data.balance.business[plan.business]!;
    // A business only makes sense with money left over after the opening costs.
    const enough = startup * 100 * state.economy.priceIndex + monthlyExpenses(state, ctx.data) * 3;
    const calm = state.economy.phase === 'normal' || state.economy.phase === 'boom';
    const { savings } = state.finance;
    if (calm && ctx.funds() + savings > enough) {
      const start = attempt('bank', { type: 'start_business', kind: plan.business });
      if (start) return start;
    }
  }
  if (
    player.business &&
    player.business.employeeNpc === null &&
    player.business.lastProfit > 30000
  ) {
    for (const def of ctx.data.npcs) {
      if (!def.canHire) continue;
      const hire = attempt(null, { type: 'hire', npc: def.id });
      if (hire) return hire;
    }
  }
  // A business needs someone there. They leave the job for it, unless the job is a very good one.
  const level = ctx.data.jobs.find((j) => j.id === player.job?.id)?.level ?? 0;
  if (player.business && player.job && level < 3) {
    return { type: 'quit_job' };
  }
  const raise = ctx.data.jobs.find((j) => j.id === player.job?.id);
  return (
    seekJob(state, ctx, plan, attempt) ??
    (raise ? attempt(raise.place, { type: 'ask_raise' }) : null) ??
    seekHousing(state, ctx, bot, attempt) ??
    (bot === 'greedy'
      ? null
      : socialize(state, ctx, attempt, ['repay', 'commit', 'date', 'flirt'])) ??
    socialize(state, ctx, attempt, ['repay'])
  );
}

// --------------------------------------------------------------------- running

const TRACKS = ['food', 'trades', 'office', 'care'] as const;

export function planFor(rng: Rng, bot: BotId): Plan {
  const business = rng.chance(bot === 'greedy' ? 0.5 : 0.3)
    ? rng.pick(['food_cart', 'cleaning', 'repair_shop'] as const)
    : null;
  return { track: rng.pick(TRACKS), business, invests: rng.chance(bot === 'greedy' ? 1 : 0.6) };
}

export function playBot(
  data: GameData,
  bot: BotId,
  cityId: string,
  seed: string,
  onStep?: (engine: Engine) => void,
): BotRun {
  const engine = startRun(data, { seed, cityId, name: 'Bot' });
  const state = engine.getState() as GameState;
  // Used only to read: funds, data and checks. The bot rolls its own dice.
  const ctx = createContext(state, data);
  const rng = createRng({ rngState: (state.rngState ^ 0x5bd1e995) >>> 0 });
  const plan = planFor(rng, bot);
  const modeDays = { day: 0, week: 0, month: 0 };
  const values = VALUES[bot === 'greedy' ? 'greedy' : 'sensible'];
  let events = 0;
  let managedWeek = -1;
  let steps = 0;

  while (!state.ending) {
    if (++steps > 400_000) throw new Error(`Stuck: ${bot} ${cityId} ${seed} at hour ${state.hour}`);
    onStep?.(engine);
    const before = state.hour;
    const { mode } = state;
    if (state.events.pending) {
      events++;
      engine.dispatch(
        bot === 'random' ? randomAction(engine, rng) : chooseEvent(state, ctx, values, rng),
      );
    } else if (state.player.activity || state.player.skip) {
      engine.advance(state.player.activity?.hoursLeft ?? 1);
    } else if (bot === 'random') {
      engine.dispatch(randomAction(engine, rng));
      if (state.mode !== 'day' && !state.player.activity) engine.advance(4);
    } else if (state.mode === 'day') {
      const faster = (['month', 'week'] as const).find((m) => modeBlocked(state, data, m) === null);
      if (faster) {
        engine.dispatch({ type: 'set_mode', mode: faster });
        engine.dispatch({ type: 'set_routine', routine: routineFor(state, ctx, bot, plan) });
      } else engine.dispatch(liveDay(state, ctx, bot, plan));
    } else {
      const week = Math.floor(dayOf(state.hour) / 7);
      const hour = hourOfDay(state.hour);
      const dayOff = weekdayOf(state.hour) >= 5 || weekdayOf(state.hour) === 0;
      if (managedWeek !== week && dayOff && hour >= 9 && hour <= 16) {
        const action = manage(state, ctx, bot, plan);
        if (action) {
          engine.dispatch(action);
          if (action.type !== 'travel') managedWeek = week;
        } else managedWeek = week;
        if (managedWeek === week) {
          engine.dispatch({ type: 'set_routine', routine: routineFor(state, ctx, bot, plan) });
          if (state.mode === 'week' && modeBlocked(state, data, 'month') === null) {
            engine.dispatch({ type: 'set_mode', mode: 'month' });
          }
        }
      } else engine.advance(1);
    }
    modeDays[mode] += (state.hour - before) / 24;
  }
  return { bot, plan, state, modeDays, events };
}
