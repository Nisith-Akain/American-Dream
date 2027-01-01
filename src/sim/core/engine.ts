import type { GameData } from '../../data/schemas/index.ts';
import { LONGEST_WAIT } from './moments.ts';
import { HOURS_PER_DAY, hourOfDay, isFirstOfMonth } from './clock.ts';
import { createContext, emptyReasons, type Ctx } from './context.ts';
import { planSkip } from './skip.ts';
import type { Action, ActionOption, Activity, Engine, GameState, System } from './types.ts';

export type GameSystem = System<GameData>;

/** Chooses the next action of the player's routine, or null to let the hour pass. */
export type Planner = (state: GameState, ctx: Ctx) => Action | null;

const MAX_PLANNED_PER_HOUR = 8;

/** Things done on a phone or on paper: they take no time, so being busy does not prevent them. */
const ANYTIME: ReadonlySet<Action['type']> = new Set<Action['type']>([
  'set_routine',
  'set_difficulty',
  'set_mode',
  'save',
  'invest',
  'divest',
  'buy_stock',
  'sell_stock',
  'carry',
  'wield',
  'repay',
  'buy_store',
  'sell_store',
  'set_store',
  'renovate_store',
  'fund_project',
]);

/** A hospital stay, jail and a trip have to run their course; anything else can be dropped. */
export const canStop = (activity: Readonly<Activity>): boolean =>
  !['jail', 'trip'].includes(activity.type) && activity.ref !== 'hospital';
/** These give something for the hours already put in. The rest is simply lost. */
const PARTLY_DONE: ReadonlySet<Activity['type']> = new Set(['work', 'gig', 'study', 'sleep']);

/** Amounts are whole cents and times are whole hours. Anything else is ignored, not rounded. */
const isWellFormed = (action: Action): boolean =>
  (!('amount' in action) || Number.isSafeInteger(action.amount)) &&
  (!('hours' in action) || Number.isSafeInteger(action.hours));

export function createEngine(
  data: GameData,
  state: GameState,
  systems: readonly GameSystem[],
  planner: Planner,
): Engine {
  const ctx = createContext(state, data);
  const hourly = systems.filter((s) => s.onHour);
  const daily = systems.filter((s) => s.onDay);
  const monthly = systems.filter((s) => s.onMonth);
  const finishing = systems.filter((s) => s.onActivityEnd);
  const listeners = new Set<(state: Readonly<GameState>) => void>();
  const blocked = (): boolean => state.events.pending !== null || state.ending !== null;
  const emit = (): void => {
    for (const listener of listeners) listener(state);
  };

  function perform(action: Action): boolean {
    for (const system of systems) {
      if (system.handleAction?.(state, action, ctx)) return true;
    }
    return false;
  }

  function followRoutine(): void {
    for (let i = 0; i < MAX_PLANNED_PER_HOUR; i++) {
      if (state.player.activity || blocked()) return;
      if (state.mode === 'day' && !state.player.skip) return;
      const action = state.mode === 'day' ? planSkip(state, ctx) : planner(state, ctx);
      if (!action) return;
      perform(action);
      setAlarm();
    }
  }
  /** While skipping ahead, sleep ends when the alarm goes and not at six as usual. */
  function setAlarm(): void {
    const { activity, skip } = state.player;
    if (!skip || activity?.type !== 'sleep') return;
    if (state.hour + activity.hoursLeft <= skip.until) return;
    activity.hoursLeft = Math.max(1, skip.until - state.hour);
    activity.hoursTotal = activity.hoursLeft;
  }

  /** One hour. Every mode goes through here, so every mode has the same rules. */
  function tick(): void {
    if ((state.mode !== 'day' || state.player.skip) && !state.player.activity) followRoutine();
    if (blocked()) return;
    state.hour++;
    const { activity } = state.player;
    const before = { ...state.player.needs };
    for (const system of hourly) system.onHour!(state, ctx);
    if (activity && state.player.activity === activity) {
      activity.hoursLeft--;
      if (activity.hoursLeft <= 0) {
        state.player.activity = null;
        for (const system of finishing) system.onActivityEnd!(state, activity, ctx);
      }
    }
    if (activity && state.player.activity === activity && isWaiting(activity)) cutShort(before);
    if (state.ending === null && hourOfDay(state.hour) === 0) {
      state.reasons.yesterday = state.reasons.today;
      state.reasons.today = emptyReasons();
      for (const system of daily) system.onDay!(state, ctx);
      if (isFirstOfMonth(state.hour)) {
        for (const system of monthly) system.onMonth!(state, ctx);
      }
    }
  }

  /** A long wait ends when something wants an answer, or a need turns dangerous. */
  function cutShort(before: GameState['player']['needs']): void {
    const low = data.balance.needs.lowNeed;
    const worse = (['food', 'sleep', 'health'] as const).find(
      (need) => before[need] >= low && state.player.needs[need] < low,
    );
    if (!worse && !state.events.pending) return;
    state.player.activity = null;
    if (worse) {
      const now = { food: 'very hungry', sleep: 'exhausted', health: 'unwell' }[worse];
      ctx.notice('bad', `You stopped waiting. You are getting ${now}.`);
    }
  }

  function stopActivity(): void {
    const { activity } = state.player;
    state.player.skip = null;
    if (!activity || !canStop(activity)) return;
    state.player.activity = null;
    if (!PARTLY_DONE.has(activity.type)) return;
    // hoursLeft above zero tells the systems that it was cut short.
    for (const system of finishing) system.onActivityEnd!(state, activity, ctx);
  }

  return {
    getState: () => state,
    getActions() {
      if (state.ending) return [];
      const options: ActionOption[] = [];
      for (const system of systems) {
        const more = system.getActions?.(state, ctx);
        if (more) options.push(...more);
      }
      return options;
    },
    dispatch(action) {
      if (state.ending || !isWellFormed(action)) return;
      const meta = [
        'choose',
        'end_run',
        'chase_over',
        'strike',
        'struck',
        'grab_car',
        'wreck_car',
        'hustle',
      ].includes(action.type);
      if (!meta && state.events.pending) return;
      if (action.type === 'stop_activity') {
        stopActivity();
        emit();
        return;
      }
      const free = meta || ANYTIME.has(action.type);
      const { activity } = state.player;
      // Pressing "wait" again while waiting adds to the wait instead of being dropped.
      if (action.type === 'wait' && activity && isWaiting(activity) && !state.events.pending) {
        const more = Math.min(Math.floor(action.hours), LONGEST_WAIT - activity.hoursLeft);
        if (more > 0) {
          activity.hoursLeft += more;
          activity.hoursTotal += more;
          emit();
        }
        return;
      }
      if (!free && (activity || state.player.skip)) return;
      perform(action);
      emit();
    },
    advance(hours) {
      for (let i = 0; i < hours && !blocked(); i++) tick();
      emit();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

/** Plain waiting, as opposed to resting or standing in a line, which also pass the time. */
function isWaiting(activity: Activity): boolean {
  return activity.type === 'wait' && activity.ref === 'wait' && activity.label === 'Waiting';
}

export const hoursInDays = (days: number): number => days * HOURS_PER_DAY;
