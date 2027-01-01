/** People on the street who are not one of the named characters. */
import type { EventDef } from '../../data/schemas/index.ts';
import { dayOf, HOURS_PER_DAY, hourOfDay } from '../core/clock.ts';
import type { Ctx } from '../core/context.ts';
import { allHold } from '../core/facts.ts';
import { allow, block, type Check } from '../core/options.ts';
import type { GameState, PendingEvent, Stranger } from '../core/types.ts';

const PER_DAY = 3;
const NAMES = (
  'Abel Aisha Amara Andre Anton Bea Bianca Boyd Camila Cedric Celia Chidi Clara Dana Deepa Desmond ' +
  'Dov Edith Eli Elena Esther Farid Fatima Felix Frankie Greta Hana Hector Hugo Imani Ines Ivan ' +
  'Jada Joon Kai Kofi Lars Leila Lena Lionel Lupe Malik Mina Moses Nadia Nils Noor Omar Opal Otis ' +
  'Paz Pearl Quinn Rafa Rosa Ruth Sanjay Selma Silas Sofia Tariq Teo Uma Vera Wes Yara Yusuf Zoe'
).split(' ');
const STYLES = ['short', 'long', 'bun', 'cap', 'bald', 'curly'] as const;

export const makeStranger = ({ rng }: Ctx): Stranger => ({
  name: rng.pick(NAMES),
  look: {
    skin: rng.int(0, 5),
    hair: rng.int(0, 5),
    top: rng.int(0, 7),
    style: rng.pick(STYLES),
  },
});

export const withStranger = (text: string, pending: PendingEvent): string =>
  text.replaceAll('{stranger}', pending.stranger?.name ?? 'Someone');

const strangerEvents = new WeakMap<object, EventDef[]>();
function fitting(state: GameState, ctx: Ctx): EventDef[] {
  let all = strangerEvents.get(ctx.data);
  if (!all) {
    all = ctx.data.events.filter((e) => e.trigger === 'stranger');
    strangerEvents.set(ctx.data, all);
  }
  return all.filter((event) => {
    if (event.places && !event.places.includes(state.player.place)) return false;
    const past = state.events.history[event.id];
    if (past && (event.once || state.hour - past.lastHour < event.cooldownDays * HOURS_PER_DAY))
      return false;
    return allHold(state, ctx.data, event.conditions);
  });
}

export function greetCheck(state: GameState, ctx: Ctx): Check {
  const hour = hourOfDay(state.hour);
  if (hour < 7 || hour >= 22) return block('Nobody wants to be stopped at this hour', 1);
  const { lastDone } = state.player;
  if (lastDone['greet_day'] === dayOf(state.hour) && (lastDone['greet_count'] ?? 0) >= PER_DAY) {
    return block('You have talked to enough new people today', 1);
  }
  if (fitting(state, ctx).length === 0) return block('Nobody new around here right now', 1);
  return allow(1);
}
export function noteGreeting(state: GameState): void {
  const { lastDone } = state.player;
  const today = dayOf(state.hour);
  lastDone['greet_count'] =
    lastDone['greet_day'] === today ? (lastDone['greet_count'] ?? 0) + 1 : 1;
  lastDone['greet_day'] = today;
}

export const pickStrangerEvent = (state: GameState, ctx: Ctx): EventDef | null => {
  const fits = fitting(state, ctx);
  return fits.length === 0
    ? null
    : ctx.rng.weighted(fits, (e) => e.weight / (1 + (state.events.history[e.id]?.count ?? 0) * 2));
};
