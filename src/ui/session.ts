/** One run being played: the engine, the clock that drives it, and saving. */
import type { GameData } from '../data/schemas/index.ts';
import { dayOf, HOURS_PER_DAY, hourOfDay } from '../sim/core/clock.ts';
import { createContext, type Ctx } from '../sim/core/context.ts';
import type { Action, Engine, GameState, Mode } from '../sim/core/types.ts';
import { resumeRun } from '../sim/index.ts';
import type { SharedWorld } from '../net/world.ts';
import { saveRun } from './storage.ts';

/** Real milliseconds per game hour at normal speed: 10 s a week, 7 s a month. */
const HOUR_MS: Record<Mode, number> = { day: 350, week: 60, month: 9.6 };
/** No single activity makes the player watch for longer than this. */
const LONGEST_MS = 2400;
/** A shift takes a little longer, so there is time to lend a hand on the floor. */
const SHIFT_MS = 5000;
/** Choices that must survive a closed tab, whatever the pace of the game. */
const KEEP: ReadonlySet<Action['type']> = new Set<Action['type']>([
  'set_routine',
  'set_mode',
  'set_difficulty',
  'rent',
  'buy_home',
  'buy_store',
  'set_store',
  'buy_stock',
  'sell_stock',
  'invest',
  'divest',
  'save',
]);

export type Speed = 0 | 1 | 2 | 4;

export class Session {
  readonly engine: Engine;
  /** For reading only: turning events and prices into text. */
  readonly ctx: Ctx;
  speed: Speed = 1;
  /** Set while a window is open. */
  held = false;
  /** For people who asked for less movement there is no work to do on the map. */
  still = false;
  /** Who has to finish their day before this player's next one can begin. */
  waiting: readonly string[] = [];
  private last = 0;
  private owed = 0;
  private frame = 0;
  private savedDay = -1;
  private stopped = false;

  constructor(
    readonly data: GameData,
    state: GameState,
    private readonly changed: () => void,
    private readonly world: SharedWorld | null = null,
  ) {
    this.engine = resumeRun(data, state);
    this.ctx = createContext(state, data);
    this.engine.subscribe(() => {
      this.autosave();
      this.changed();
    });
  }

  get state(): Readonly<GameState> {
    return this.engine.getState();
  }
  /** Whether the clock would move if nothing were in the way. */
  get running(): boolean {
    const { state } = this;
    return (
      !state.ending &&
      !state.events.pending &&
      (state.mode !== 'day' || state.player.activity !== null || state.player.skip != null)
    );
  }

  dispatch(action: Action): void {
    this.engine.dispatch(action);
    if (KEEP.has(action.type)) this.save();
  }
  /** Conversations happen at once: the hour passes, then you hear the answer. */
  finishActivity(): void {
    this.engine.advance(this.state.player.activity?.hoursLeft ?? 0);
  }

  start(): void {
    const step = (time: number): void => {
      if (this.stopped) return;
      this.frame = requestAnimationFrame(step);
      const elapsed = Math.min(time - this.last, 250);
      this.last = time;
      if (this.held || this.speed === 0 || !this.running) {
        this.owed = 0;
        this.waiting = [];
        return;
      }
      const { mode, player } = this.state;
      const activity = mode === 'day' ? player.activity : null;
      const longest =
        (activity?.type === 'work' || activity?.type === 'gig') && !this.still
          ? SHIFT_MS
          : LONGEST_MS;
      const perHour = activity
        ? Math.min(HOUR_MS.day * (longest / LONGEST_MS), longest / activity.hoursTotal)
        : HOUR_MS[mode];
      this.owed += (elapsed * this.speed) / perHour;
      // Never run past the end of what the player is doing: the next hours are theirs to choose.
      const due = Math.min(Math.floor(this.owed), activity?.hoursLeft ?? Infinity);
      const hours = this.untilMidnight(due);
      if (hours < due) this.owed = 0;
      if (hours > 0) {
        this.owed = hours === activity?.hoursLeft ? 0 : this.owed - hours;
        this.engine.advance(hours);
      }
    };
    this.last = performance.now();
    this.frame = requestAnimationFrame(step);
  }
  /** Others in the same world are waited for at midnight. */
  private untilMidnight(hours: number): number {
    if (!this.world || hours === 0) return hours;
    const { hour } = this.state;
    const left = HOURS_PER_DAY - hourOfDay(hour);
    const behind = hours < left ? [] : this.world.behind(dayOf(hour));
    this.waiting = behind.map(({ name }) => name);
    return behind.length > 0 ? left - 1 : hours;
  }
  stop(): void {
    this.stopped = true;
    cancelAnimationFrame(this.frame);
  }

  private autosave(): void {
    const { state } = this;
    // Faster modes save weekly, so a year does not write the disk 365 times.
    const day = state.mode === 'day' ? dayOf(state.hour) : Math.floor(dayOf(state.hour) / 7) * 7;
    if (day === this.savedDay) return;
    this.savedDay = day;
    this.save();
  }
  save(): boolean {
    return this.state.ending === null && saveRun(this.state, this.world?.world.id ?? null);
  }
}
