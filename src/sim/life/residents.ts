/**
 * The people of the city who are not characters of their own. There are thousands, so nobody is
 * stored until the player has met them: who someone is follows from their number.
 */
import type { Ctx } from '../core/context.ts';
import { dayOf, hourOfDay } from '../core/clock.ts';
import { block, allow, option, payable, type Check } from '../core/options.ts';
import { formatMoney } from '../core/prices.ts';
import { hashSeed } from '../core/rng.ts';
import { changeReputation } from '../core/status.ts';
import type { Action, ActionOption, GameState, Resident, Stranger } from '../core/types.ts';
import { dollars } from './law.ts';

const STYLES = ['short', 'long', 'bun', 'cap', 'curly', 'bald'] as const;
/** The faces people in the street can have. The map keeps one picture of each. */
export const FACES: readonly Stranger['look'][] = Array.from({ length: 24 }, (_, i) => ({
  skin: (i * 5 + Math.floor(i / 12)) % 6,
  hair: (i * 7 + 2 + Math.floor(i / 12) * 3) % 6,
  top: (i * 3 + 6 + Math.floor(i / 8)) % 8,
  style: STYLES[(i + Math.floor(i / 6)) % 6]!,
}));
export const faceOf = (who: number): number => (who * 7 + Math.floor(who / 24) * 5) % FACES.length;

export interface Person extends Stranger {
  work: string;
}
export function personOf(state: Readonly<GameState>, ctx: Ctx, who: number): Person {
  const { firstNames, lastNames, works } = ctx.data.residents;
  const roll = hashSeed(`${state.seed}:${who}`) >>> 0;
  return {
    name: `${firstNames[roll % firstNames.length]!} ${lastNames[Math.floor(roll / 97) % lastNames.length]!}`,
    look: FACES[faceOf(who)]!,
    work: works[Math.floor(roll / 9973) % works.length]!,
  };
}

const STRANGER: Resident = { trust: 50, met: 0, last: -99, talks: 0, note: null };
export const knownAs = (state: Readonly<GameState>, who: number): Resident =>
  state.known[who] ?? STRANGER;
/** Remembers someone, or changes what they think. Old nodding acquaintances are let go of. */
export function remember(
  state: GameState,
  who: number,
  trust: number,
  note: Resident['note'] = null,
): Resident {
  const old = knownAs(state, who);
  const now: Resident = {
    trust: Math.max(0, Math.min(100, old.trust + trust)),
    met: old === STRANGER ? state.hour : old.met,
    last: state.hour,
    talks: old.talks,
    note: note ?? old.note,
  };
  state.known[who] = now;
  const ids = Object.keys(state.known);
  if (ids.length > 250) {
    const weight = (id: string): number => {
      const { trust: t, last } = state.known[Number(id)]!;
      return Math.abs(t - 50) * 24 * 4 + last;
    };
    const least = ids.reduce((a, b) => (weight(b) < weight(a) ? b : a));
    state.known = Object.fromEntries(Object.entries(state.known).filter(([id]) => id !== least));
  }
  return now;
}

/** Somebody noticed, and is angry now. The street takes it from there. -1 is whoever runs the shop. */
export function caughtBy(state: GameState, who: number): void {
  const { lastDone } = state.player;
  lastDone['caught_by'] = who;
  lastDone['caught_count'] = (lastDone['caught_count'] ?? 0) + 1;
}

/** Someone who has been wronged wants nothing to do with the player. */
export const shuns = (state: Readonly<GameState>, who: number): boolean =>
  knownAs(state, who).trust < 20;

const TALKS_PER_DAY = 4;
const talksToday = (state: GameState): number =>
  state.player.lastDone['chat_day'] === dayOf(state.hour)
    ? (state.player.lastDone['chat_count'] ?? 0)
    : 0;

export function checkResident(state: GameState, action: Action): Check | null {
  if (action.type !== 'chat' && action.type !== 'give') return null;
  if (!Number.isInteger(action.who) || action.who < 0) return block('Nobody there');
  const { last, talks } = knownAs(state, action.who);
  if (action.type === 'give') return payable(state, 0, dollars(state, 5));
  const hour = hourOfDay(state.hour);
  if (hour >= 23 || hour < 6) return block('They are on their way home', 1);
  if (shuns(state, action.who)) return block('They remember what you did', 1);
  if (talks > 0 && dayOf(last) === dayOf(state.hour)) return block('You talked today', 1);
  return talksToday(state) >= TALKS_PER_DAY ? block('Enough talk for one day', 1) : allow(1);
}

export function doResident(state: GameState, ctx: Ctx, action: Action): boolean {
  if (action.type !== 'chat' && action.type !== 'give') return false;
  if (checkResident(state, action)!.blocked !== null) return true;
  const { who } = action;
  if (action.type === 'give') {
    const { last, note } = knownAs(state, who);
    // Money buys a smile once a day, not a friend.
    const again = note === 'helped' && dayOf(last) === dayOf(state.hour);
    ctx.changeMoney(-dollars(state, 5), 'Given to someone');
    remember(state, who, again ? 0 : 6, 'helped');
    if (!again) changeReputation(state, 0.3);
    ctx.notice('good', `${personOf(state, ctx, who).name} did not expect that.`);
    return true;
  }
  const { lastDone } = state.player;
  lastDone['chat_count'] = talksToday(state) + 1;
  lastDone['chat_day'] = dayOf(state.hour);
  ctx.startActivity({
    type: 'social',
    ref: `chat:${who}`,
    label: `Talking to ${personOf(state, ctx, who).name}`,
    hoursLeft: 1,
  });
  return true;
}

/** The end of a talk: what was said, and now and then something more. */
export function endChat(state: GameState, ctx: Ctx, who: number): void {
  const { rng } = ctx;
  const before = knownAs(state, who);
  const gain = rng.int(3, 7) + state.player.skills.people / 25;
  const now = remember(state, who, before.trust < 80 ? gain : 1);
  now.talks++;
  ctx.changeNeed('calm', 3, 'Talking to someone');
  ctx.changeSkill('people', 0.15);
  const { lines } = ctx.data.residents;
  const mood =
    before.trust < 40
      ? 'cold'
      : before.talks === 0
        ? 'first'
        : before.trust >= 68
          ? 'warm'
          : 'again';
  const { name } = personOf(state, ctx, who);
  let more = '';
  if (before.trust >= 68 && rng.chance(0.2)) {
    if (state.player.needs.food < 70) {
      ctx.changeNeed('food', 25, `Lunch with ${name}`);
      more = ' Lunch is on them.';
    } else {
      changeReputation(state, 0.5);
      more = ' They have been telling people you are all right.';
    }
  }
  ctx.notice('good', `${name}: ${rng.pick(lines[mood])}${more}`);
}

/** Everything that can be done with one person met in the street. */
export function residentOptions(
  state: GameState,
  who: number,
  all: readonly ActionOption[],
): ActionOption[] {
  const chat: Action = { type: 'chat', who };
  const give: Action = { type: 'give', who };
  const list = [
    option(chat, 'Talk', 'life', checkResident(state, chat)!, 'They will know you next time.'),
    option(
      give,
      `Give them ${formatMoney(dollars(state, 5))}`,
      'life',
      checkResident(state, give)!,
      'People remember that, too.',
    ),
  ];
  for (const type of ['ask_money', 'pickpocket', 'rob', 'pick_fight'] as const) {
    const found = all.find((o) => o.action.type === type);
    if (!found) continue;
    const away = shuns(state, who) && (type === 'ask_money' || type === 'pickpocket');
    list.push({
      ...found,
      action: { type, who },
      ...(away ? { enabled: false, blockedReason: 'They see you coming, and cross over' } : {}),
    });
  }
  return list;
}
