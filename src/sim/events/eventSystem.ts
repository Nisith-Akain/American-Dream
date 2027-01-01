import type { Effect, EventDef, GameData } from '../../data/schemas/index.ts';
import { HOURS_PER_DAY, RUN_HOURS } from '../core/clock.ts';
import type { Ctx } from '../core/context.ts';
import type { GameSystem } from '../core/engine.ts';
import { allHold } from '../core/facts.ts';
import { option } from '../core/options.ts';
import { toCents } from '../core/prices.ts';
import { changeReputation, housingRank } from '../core/status.ts';
import type { GameState, Stranger } from '../core/types.ts';
import { answerScene, startFight, viewScene } from '../life/crimeSystem.ts';
import { arrest } from '../life/law.ts';
import { fillIn } from '../npc/dialogue.ts';
import { endRun, isEndless } from './endings.ts';
import {
  greetCheck,
  makeStranger,
  noteGreeting,
  pickStrangerEvent,
  withStranger,
} from './strangers.ts';

/** Events by id and the random ones. A cache of the data files only. */
interface EventIndex {
  byId: Map<string, EventDef>;
  random: EventDef[];
}
const indexes = new WeakMap<GameData, EventIndex>();
function indexOf(data: GameData): EventIndex {
  let index = indexes.get(data);
  if (!index) {
    index = {
      byId: new Map(data.events.map((e) => [e.id, e])),
      random: data.events.filter((e) => e.trigger === 'random'),
    };
    indexes.set(data, index);
  }
  return index;
}
export const eventDef = (data: GameData, id: string): EventDef | undefined =>
  indexOf(data).byId.get(id);

export interface ChoiceView {
  label: string;
  hint: string;
  enabled: boolean;
  blockedReason: string | null;
}
export interface EventView {
  id: string;
  npc: string | null;
  stranger: Stranger | null;
  title: string;
  text: string;
  choices: ChoiceView[];
}

/** Event texts are written in day-one dollars. Shows amounts as they will actually be charged. */
function atTodaysPrices(state: GameState, text: string): string {
  return text.replace(/\$(\d[\d,]*)(\.\d\d)?/g, (_, whole: string, cents: string | undefined) => {
    const dollars = Number(whole.replace(/,/g, '') + (cents ?? ''));
    const now = dollars * state.economy.priceIndex;
    return `$${Math.round(now).toLocaleString('en-US')}`;
  });
}

/** The waiting event as the player should see it. */
export function viewEvent(state: GameState, ctx: Ctx): EventView | null {
  const { pending } = state.events;
  if (!pending) return null;
  const scene = viewScene(state, ctx);
  if (scene) {
    return {
      ...{ id: 'scene', npc: null, stranger: pending.stranger ?? null, title: scene.title },
      text: withStranger(scene.text, pending),
      choices: scene.moves.map((move) => ({
        ...{ label: move.label, hint: move.hint },
        ...{ enabled: move.blocked === null, blockedReason: move.blocked },
      })),
    };
  }
  const def = eventDef(ctx.data, pending.eventId);
  if (!def) return null;
  const fill = (text: string): string =>
    atTodaysPrices(state, fillIn(state, ctx, withStranger(text, pending), pending.npc));
  return {
    id: def.id,
    npc: pending.npc,
    stranger: pending.stranger ?? null,
    title: fill(def.title),
    text: fill(def.text),
    choices: def.choices.map((choice) => {
      const enabled = allHold(state, ctx.data, choice.conditions, pending.npc ?? undefined);
      return {
        label: fill(choice.label),
        hint: fill(choice.hint),
        enabled,
        blockedReason: enabled ? null : (choice.blocked ?? 'Not possible right now'),
      };
    }),
  };
}

function apply(state: GameState, ctx: Ctx, effect: Effect, self: string | null): void {
  const { player, events } = state;
  const who = (id: string): string => (id === 'self' ? (self ?? '') : id);
  switch (effect.type) {
    case 'money':
      ctx.changeMoney(
        toCents(effect.amount * (effect.fixed ? 1 : state.economy.priceIndex)),
        fillIn(state, ctx, effect.reason, self),
      );
      break;
    case 'need':
      ctx.changeNeed(effect.need, effect.amount, 'Something that happened');
      break;
    case 'skill':
      ctx.changeSkill(effect.skill, effect.amount * ctx.data.balance.work.skillPace);
      break;
    case 'credit':
      ctx.changeCredit(effect.amount, 'Event');
      break;
    case 'debt':
      ctx.addDebt(effect.kind, toCents(effect.amount * state.economy.priceIndex), effect.label);
      break;
    case 'item':
      if (effect.gain) ctx.giveItem(effect.item);
      else ctx.takeItem(effect.item);
      break;
    case 'relationship':
      ctx.changeRelationship(who(effect.npc), {
        ...(effect.trust === undefined ? {} : { trust: effect.trust }),
        ...(effect.affection === undefined ? {} : { affection: effect.affection }),
        ...(effect.respect === undefined ? {} : { respect: effect.respect }),
        ...(effect.mood === undefined ? {} : { mood: effect.mood }),
      });
      break;
    case 'remember':
      ctx.remember(who(effect.npc), {
        kind: effect.kind,
        weight: effect.weight,
        ...(effect.floor === undefined ? {} : { floor: effect.floor }),
        ...(effect.detail === undefined ? {} : { detail: effect.detail }),
      });
      break;
    case 'schedule':
      ctx.scheduleEvent(
        effect.event,
        state.hour +
          ctx.rng.int(effect.minDays, Math.max(effect.minDays, effect.maxDays)) * HOURS_PER_DAY +
          ctx.rng.int(1, 12),
        self,
      );
      break;
    case 'flag':
      events.flags[effect.flag] = effect.value;
      break;
    case 'npc_loan': {
      const npc = state.npcs[who(effect.npc)];
      if (npc) {
        npc.loan += toCents(effect.amount * state.economy.priceIndex);
        npc.loanDueHour = state.hour + effect.dueDays * HOURS_PER_DAY;
        if (effect.amount > 0)
          ctx.remember(who(effect.npc), { kind: 'lent_money', weight: 0.55, floor: 0.35 });
      }
      break;
    }
    case 'npc_leaves': {
      const id = who(effect.npc);
      const npc = state.npcs[id];
      if (!npc) break;
      npc.gone = true;
      npc.romance = npc.romance === 'none' ? 'none' : 'ended';
      if (player.housing.hostNpc === id && player.housing.id === 'couch') ctx.setHousing('street');
      if (player.business?.employeeNpc === id) player.business.employeeNpc = null;
      break;
    }
    case 'npc_job': {
      const npc = state.npcs[who(effect.npc)];
      if (npc) npc.employed = effect.employed;
      break;
    }
    case 'performance':
      if (player.job) {
        player.job.performance = Math.max(0, Math.min(100, player.job.performance + effect.amount));
      }
      break;
    case 'lose_job':
      ctx.loseJob(fillIn(state, ctx, effect.reason, self));
      break;
    case 'couch':
      if (housingRank(player.housing.id) < 2) {
        player.lastDone['couch'] = Math.floor(state.hour / HOURS_PER_DAY);
        ctx.setHousing('couch', {
          hostNpc: who(effect.npc),
          leaseEndsHour: state.hour + ctx.data.balance.housing.couchDays * HOURS_PER_DAY,
        });
      }
      break;
    case 'lose_housing':
      if (player.housing.id !== 'street' && player.housing.id !== 'owned') {
        ctx.setHousing('street');
        ctx.crisis(fillIn(state, ctx, effect.reason, self));
      }
      break;
    case 'time':
      // In the middle of something, it all just takes longer.
      if (player.activity) player.activity.hoursLeft += effect.hours;
      else {
        ctx.startActivity({
          type: 'wait',
          ref: 'event',
          label: 'Dealing with it',
          hoursLeft: effect.hours,
        });
      }
      break;
    case 'fight':
      startFight(state, ctx, {
        ...{ started: false, weapon: effect.weapon, robbery: effect.robbery, text: effect.opener },
      });
      break;
    case 'arrest':
      arrest(state, ctx, effect.crime);
      break;
    case 'reputation':
      changeReputation(state, effect.amount);
      break;
    case 'fighting':
      player.fighting = Math.max(0, Math.min(100, player.fighting + effect.amount));
      break;
    case 'crisis':
      ctx.crisis(fillIn(state, ctx, effect.reason, self));
      break;
    case 'moment':
      ctx.moment(fillIn(state, ctx, effect.text, self), effect.weight);
      break;
  }
}

function present(state: GameState, eventId: string, npc: string | null): void {
  const { events } = state;
  const past = events.history[eventId];
  events.history[eventId] = { count: (past?.count ?? 0) + 1, lastHour: state.hour };
  events.lastOutcome = null;
  events.pending = { eventId, hour: state.hour, npc };
  if (npc !== null) {
    const who = state.npcs[npc];
    if (who) {
      who.met = true;
      who.lastContactHour = state.hour;
    }
  }
}

function drawRandomEvent(state: GameState, ctx: Ctx): void {
  const { events, player } = state;
  const tuning = ctx.data.balance.events;
  if (state.hour - events.lastRandomHour < tuning.minGapHours) return;
  // Unstable lives get interrupted more often. This holds in every mode.
  if (!ctx.rng.chance(tuning.chanceByHousing[player.housing.id])) return;
  const fits = indexOf(ctx.data).random.filter((event) => {
    const past = events.history[event.id];
    if (past && (event.once || state.hour - past.lastHour < event.cooldownDays * HOURS_PER_DAY))
      return false;
    if (event.npc !== null && state.npcs[event.npc]!.gone) return false;
    return allHold(state, ctx.data, event.conditions);
  });
  if (fits.length === 0) return;
  // Things already seen this run are less likely, so runs keep surprising.
  const event = ctx.rng.weighted(
    fits,
    (e) => e.weight / (1 + (events.history[e.id]?.count ?? 0) * 2),
  );
  events.lastRandomHour = state.hour;
  ctx.scheduleEvent(event.id, state.hour + ctx.rng.int(7, 20), event.npc);
}

const takesTime = (def: EventDef | undefined): boolean =>
  def?.choices.some((c) => c.outcomes.some((o) => o.effects.some((e) => e.type === 'time'))) ??
  false;

export const eventSystem: GameSystem = {
  id: 'events',

  onHour(state, ctx) {
    const { events } = state;
    const over = ['final_collapse', 'killed', 'prison'].some((f) => (events.flags[f] ?? 0) > 0);
    if (over || (state.hour >= RUN_HOURS && !isEndless(state))) {
      endRun(state, ctx);
      return;
    }
    if (events.scheduled.length === 0 || events.pending) return;
    const { activity } = state.player;
    if (activity && ['sleep', 'trip', 'jail'].includes(activity.type)) return;
    // Anything that takes hours waits for the end of a shift instead of making it longer.
    const busy = activity !== null && ['work', 'gig', 'business'].includes(activity.type);
    const next = events.scheduled.findIndex(
      (item) => item.atHour <= state.hour && !(busy && takesTime(eventDef(ctx.data, item.eventId))),
    );
    if (next < 0) return;
    const [due] = events.scheduled.splice(next, 1);
    const def = eventDef(ctx.data, due!.eventId);
    const npc = due!.npc ?? def?.npc ?? null;
    if (!def || (npc !== null && state.npcs[npc]?.gone)) return;
    // Circumstances may have changed since it was drawn.
    if (!allHold(state, ctx.data, def.conditions, due!.npc ?? undefined)) return;
    present(state, def.id, npc);
  },

  onDay(state, ctx) {
    drawRandomEvent(state, ctx);
  },

  onActivityEnd(state, activity, ctx) {
    if (activity.ref !== 'stranger' || state.events.pending) return;
    const def = pickStrangerEvent(state, ctx);
    if (!def) return;
    present(state, def.id, null);
    state.events.pending!.stranger = makeStranger(ctx);
  },

  getActions(state, ctx) {
    const view = viewEvent(state, ctx);
    if (!view) {
      const greet = greetCheck(state, ctx);
      return [
        option(
          { type: 'greet' },
          'Talk to a stranger',
          'life',
          greet,
          'You never know who you will get.',
        ),
        option(
          { type: 'end_run' },
          'End this run',
          'meta',
          { hours: 0, cost: 0, blocked: null },
          'See how it turned out.',
        ),
      ];
    }
    return view.choices.map((choice, index) =>
      option(
        { type: 'choose', choice: index },
        choice.label,
        'meta',
        { hours: 0, cost: 0, blocked: choice.blockedReason },
        choice.hint,
      ),
    );
  },

  handleAction(state, action, ctx) {
    if (action.type === 'end_run') {
      endRun(state, ctx);
      return true;
    }
    if (action.type === 'greet') {
      if (greetCheck(state, ctx).blocked !== null) return true;
      noteGreeting(state);
      ctx.startActivity({
        type: 'social',
        ref: 'stranger',
        label: 'Talking to someone new',
        hoursLeft: 1,
      });
      return true;
    }
    if (action.type !== 'choose') return false;
    if (state.scene) {
      answerScene(state, ctx, action.choice);
      return true;
    }
    const { pending } = state.events;
    const def = pending ? eventDef(ctx.data, pending.eventId) : undefined;
    const choice = def?.choices[action.choice];
    if (!pending || !def || !choice) return true;
    if (!allHold(state, ctx.data, choice.conditions, pending.npc ?? undefined)) return true;
    const outcome = ctx.rng.weighted(choice.outcomes, (o) => o.weight);
    state.events.pending = null;
    const text = atTodaysPrices(
      state,
      fillIn(state, ctx, withStranger(outcome.text, pending), pending.npc),
    );
    state.events.lastOutcome = { eventId: def.id, choice: choice.label, text };
    for (const effect of outcome.effects) apply(state, ctx, effect, pending.npc);
    // It turned into a fight, or an arrest: say first what the choice led to, with the same person.
    const now = state.scene as GameState['scene'];
    if (now && now.kind !== 'court') {
      now.text = `${text} ${now.text}`;
      const waiting = state.events.pending as GameState['events']['pending'];
      if (waiting && pending.stranger) waiting.stranger = pending.stranger;
    }
    return true;
  },
};
