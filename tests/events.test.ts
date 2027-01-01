import { describe, expect, it } from 'vitest';
import type { Condition, EventDef, GameData } from '../src/data/schemas/index.ts';
import { createContext } from '../src/sim/core/context.ts';
import { allHold } from '../src/sim/core/facts.ts';
import { HOUSING_IDS, type GameState, type ItemId, type SkillId } from '../src/sim/core/types.ts';
import { viewEvent } from '../src/sim/events/eventSystem.ts';
import { startRun } from '../src/sim/index.ts';
import { loadGameDataFromDisk } from '../tools/loadData.ts';

const data = loadGameDataFromDisk();
const CITY = Object.keys(data.cities).sort()[0]!;

/** A value that satisfies `fact op wanted`, or the fallback when any will do. */
function pick(op: Condition[1], wanted: Condition[2], options: unknown[] = []): unknown {
  const list = Array.isArray(wanted) ? wanted : [wanted];
  switch (op) {
    case '==':
    case '>=':
    case '<=':
      return wanted;
    case 'in':
      return list[0];
    case '>':
      return (wanted as number) + 1;
    case '<':
      return (wanted as number) - 1;
    case '!=':
    case 'not_in':
      return typeof wanted === 'number'
        ? wanted + 1
        : options.find((o) => !list.includes(o as string));
  }
}

/** Changes the state until one condition holds. */
function arrange(state: GameState, [fact, op, wanted]: Condition, self: string): void {
  const { player, finance, events } = state;
  const [kind, rest = '', field = ''] = fact.split('.');
  const set = (options: unknown[] = []) => pick(op, wanted, options);
  const flip = (): boolean => (op === '!=' ? !wanted : (set() as boolean));
  const job = (test: (j: GameData['jobs'][number]) => boolean) => {
    const def = data.jobs.find(test)!;
    player.job = {
      id: def.id,
      startedHour: 0,
      hourlyWage: 2000,
      performance: player.job?.performance ?? 60,
      warnings: 0,
      daysWorked: player.job?.daysWorked ?? 0,
      lastShiftDay: -1,
      unpaidGross: 0,
      lastRaiseHour: 0,
    };
  };
  const partner = (): void => {
    state.npcs[data.npcs.find((n) => n.romance)!.id]!.romance = 'partner';
  };
  switch (kind) {
    case 'need':
      player.needs[rest as keyof typeof player.needs] = set() as number;
      return;
    case 'skill':
      player.skills[rest as SkillId] = set() as number;
      return;
    case 'has':
      if (rest === 'bank') finance.hasBank = flip();
      else if (flip()) player.items.push(rest as ItemId);
      else player.items = player.items.filter((i) => i !== rest);
      return;
    case 'flag':
      events.flags[rest] = set() as number;
      return;
    case 'npc': {
      const npc = state.npcs[rest === 'self' ? self : rest]!;
      if (field === 'owes_you') npc.loan = flip() ? 100_00 : 0;
      else if (field === 'you_owe') npc.loan = flip() ? -100_00 : 0;
      else Object.assign(npc, { [field]: set(['none', 'dating', 'partner']) });
      return;
    }
    case 'money':
      finance.cash = Math.round((set() as number) * 100);
      return;
    case 'savings':
      finance.savings = Math.round((set() as number) * 100);
      return;
    case 'debt':
      if ((set() as number) > 0) {
        finance.debts.push({
          id: 1,
          kind: 'bill',
          balance: Math.round((set() as number) * 100),
          apr: 0,
          minPayment: 100,
          nextDueHour: 1e9,
          missed: 0,
          label: 'Test',
        });
      }
      return;
    case 'networth':
      finance.bank = Math.round((set() as number) * 100);
      return;
    case 'credit':
      finance.credit = set() as number;
      return;
    case 'day':
      state.hour = (set() as number) * 24 + 10;
      return;
    case 'year':
      state.hour = ((set() as number) - 1) * 365 * 24 + 10;
      return;
    case 'season': {
      const day = { winter: 320, summer: 136, mild: 45 };
      state.hour = day[set(['winter', 'summer', 'mild']) as keyof typeof day] * 24 + 10;
      return;
    }
    case 'weekend':
      state.hour = (flip() ? 5 : 2) * 24 + 10;
      return;
    case 'housing':
      player.housing.id = set(HOUSING_IDS as unknown as unknown[]) as never;
      return;
    case 'sleeping_rough':
      player.housing.id = flip() ? 'street' : 'studio';
      return;
    case 'housing_rank':
      player.housing.id = HOUSING_IDS[set() as number]!;
      return;
    case 'rent_owed':
      player.housing.owed = Math.round((set() as number) * 100);
      return;
    case 'eviction':
      player.housing.eviction = flip() ? { stage: 'notice', nextHour: 1e9, owed: 100 } : null;
      return;
    case 'job':
      if (set(data.jobs.map((j) => j.id)) === 'none') player.job = null;
      else job((j) => j.id === set(data.jobs.map((x) => x.id)));
      return;
    case 'employed':
      if (flip()) job((j) => j.id === (player.job?.id ?? data.jobs[0]!.id));
      else player.job = null;
      return;
    case 'track':
      if (set(['food', 'trades', 'office', 'care']) === 'none') player.job = null;
      else job((j) => j.track === set(['food', 'trades', 'office', 'care']));
      return;
    case 'job_level':
      job((j) => j.level === Math.min(3, Math.max(1, set() as number)));
      return;
    case 'performance':
      if (!player.job) job(() => true);
      player.job!.performance = set() as number;
      return;
    case 'days_on_job':
      if (!player.job) job(() => true);
      player.job!.daysWorked = set() as number;
      return;
    case 'business': {
      const value = set(['none', 'food_cart', 'cleaning']);
      player.business =
        value === 'none'
          ? null
          : {
              kind: value as 'cleaning',
              startedHour: 0,
              reputation: 50,
              employeeNpc: null,
              invested: 100_00,
              weekRevenue: 0,
              weekHours: 0,
              lastProfit: 0,
              losingWeeks: 0,
            };
      return;
    }
    case 'phase':
      state.economy.phase = set(['normal', 'boom']) as never;
      return;
    case 'weather':
      state.world.weather = set(['clear', 'rain']) as never;
      return;
    case 'friends':
      Object.values(state.npcs)
        .slice(0, set() as number)
        .forEach((n) => Object.assign(n, { met: true, affection: 70 }));
      return;
    case 'partner':
      if (flip()) partner();
      return;
    case 'collapses':
      player.collapses = Array.from({ length: set() as number }, () => 0);
      return;
    case 'city':
      return;
    case 'armed':
      player.law.carrying = flip();
      if (flip()) player.items.push('handgun');
      return;
    case 'record':
      player.law.record = set(['none', 'misdemeanor', 'felony']) as never;
      return;
    case 'charged':
      player.law.charge = flip()
        ? { crime: 'assault', day: 999, selfDefense: false, ran: false }
        : null;
      return;
    case 'reputation':
      player.reputation = set() as number;
      return;
    case 'car': {
      const wanted = set(['none', 'own', 'stolen']);
      player.car =
        wanted === 'none'
          ? null
          : { id: 'sedan', stolen: wanted === 'stolen', sinceHour: 0, paid: 0 };
      return;
    }
    case 'fighting':
      player.fighting = set() as number;
      return;
    case 'stocks':
      finance.stocks = { tamarack: { shares: (set() as number) / 30, paid: 0 } };
      return;
    case 'stores':
      player.stores = Object.fromEntries(
        data.stores.slice(0, set() as number).map(({ id }) => [
          id,
          {
            ...{ sinceHour: 0, paid: 5_000_000, value: 5_000_000, renovated: 0, lastProfit: 0 },
            ...{ price: 'fair' as const, pay: 'fair' as const, standing: 50 },
          },
        ]),
      );
      return;
    default:
      throw new Error(`The test cannot arrange "${fact}"`);
  }
}

/** A state in which all the conditions hold, or a reason why none was found. */
function satisfying(conditions: Condition[], self: string) {
  const engine = startRun(data, { seed: 'events', cityId: CITY });
  const state = engine.getState() as GameState;
  state.hour = 10;
  state.player.needs = { food: 60, sleep: 60, health: 80, hygiene: 60, calm: 60 };
  for (const npc of Object.values(state.npcs)) npc.met = true;
  // Twice, because some facts move others (money changes net worth, a job changes the track).
  for (let pass = 0; pass < 2; pass++) {
    for (const c of conditions) {
      if (pass === 1 && allHold(state, data, [c], self)) continue;
      arrange(state, c, self);
    }
  }
  const failed = conditions.filter((c) => !allHold(state, data, [c], self));
  return { state, failed };
}

/** The game with one event, one of whose choices has only the given outcome. */
const only = (event: EventDef, choice: number, outcome: number): GameData => ({
  ...data,
  events: data.events.map((e) =>
    e.id === event.id
      ? {
          ...e,
          choices: e.choices.map((c, i) =>
            i === choice ? { ...c, outcomes: [c.outcomes[outcome]!] } : c,
          ),
        }
      : e,
  ),
});

const self = data.npcs.find((n) => n.canHost)!.id;

describe('every event', () => {
  it('always leaves at least one choice open', () => {
    const stuck = data.events.filter((e) => e.choices.every((c) => c.conditions.length > 0));
    expect(stuck.map((e) => e.id)).toEqual([]);
  });

  it('can apply every outcome of every choice in a state that meets its conditions', () => {
    const unmet: string[] = [];
    let applied = 0;
    for (const event of data.events) {
      const who = event.npc ?? (event.trigger === 'npc' ? self : '');
      event.choices.forEach((choice, c) => {
        const conditions = [...event.conditions, ...choice.conditions];
        choice.outcomes.forEach((_, o) => {
          const { state, failed } = satisfying(conditions, who);
          if (failed.length > 0) {
            unmet.push(`${event.id} choice ${c}: ${JSON.stringify(failed)}`);
            return;
          }
          state.events.pending = { eventId: event.id, hour: state.hour, npc: who || null };
          const engine = startRun(only(event, c, o), { seed: 'events', cityId: CITY });
          Object.assign(engine.getState(), state);
          engine.dispatch({ type: 'choose', choice: c });
          const after = engine.getState();
          if (after.scene) {
            const seen = viewEvent(after as GameState, createContext(after as GameState, data))!;
            expect(seen.id).toBe('scene');
            const said = choice.outcomes[o]!.text.split(/[{$]/)[0]!.trim();
            expect(seen.text, `${event.id} choice ${c}`).toContain(said);
            expect(seen.text).not.toMatch(/\{\w+\}/);
          } else {
            expect(after.events.lastOutcome?.eventId, `${event.id} choice ${c}`).toBe(event.id);
            expect(after.events.lastOutcome!.text).not.toMatch(/\{\w+\}/);
          }
          expect(JSON.stringify(after)).not.toContain('NaN');
          applied++;
        });
      });
    }
    expect(unmet).toEqual([]);
    expect(applied).toBeGreaterThan(data.events.length);
  });

  it('can be reached: each chained event is scheduled by one that can itself happen', () => {
    const reached = new Set(data.events.filter((e) => e.trigger !== 'chained').map((e) => e.id));
    for (let grew = true; grew;) {
      grew = false;
      for (const event of data.events.filter((e) => reached.has(e.id))) {
        for (const effect of event.choices.flatMap((c) => c.outcomes.flatMap((o) => o.effects))) {
          if (effect.type === 'schedule' && !reached.has(effect.event)) {
            reached.add(effect.event);
            grew = true;
          }
        }
      }
    }
    expect(data.events.filter((e) => !reached.has(e.id)).map((e) => e.id)).toEqual([]);
  });
});
