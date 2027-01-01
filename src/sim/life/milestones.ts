/**
 * Good moments worth marking. Each happens once, lifts the spirits a little and is kept in the run.
 * Nothing here expires and nothing is lost by taking longer: they reward, they never press.
 */
import type { GameSystem } from '../core/engine.ts';
import { netWorth } from '../core/prices.ts';
import { cushion, housingRank } from '../core/status.ts';
import type { GameState } from '../core/types.ts';

export interface MilestoneDef {
  id: string;
  title: string;
  /** Said when it is reached. */
  text: string;
  /** How far along: what there is, and what it takes. */
  progress: (state: Readonly<GameState>) => readonly [number, number];
  /** Looked at once a day instead of every hour, for what takes longer to add up. */
  daily?: true;
}

const has = (yes: boolean): readonly [number, number] => [yes ? 1 : 0, 1];
const item = (id: GameState['player']['items'][number]) => (state: Readonly<GameState>) =>
  has(state.player.items.includes(id));
const saved = (dollars: number) => (state: Readonly<GameState>) =>
  [Math.max(0, Math.floor(cushion(state) / 100)), dollars] as const;
const bestSkill = (level: number) => (state: Readonly<GameState>) =>
  [Math.floor(Math.max(...Object.values(state.player.skills))), level] as const;
const lasted = (days: number) => (state: Readonly<GameState>) =>
  [Math.floor(state.hour / 24), days] as const;

const stores = (count: number) => (state: Readonly<GameState>) =>
  [Object.keys(state.player.stores).length, count] as const;

/** In roughly the order a run reaches them. */
export const MILESTONES: readonly MilestoneDef[] = [
  {
    id: 'first_dollar',
    title: 'First dollar',
    text: 'It is yours, and you made it here.',
    progress: (state) => has(state.finance.incomeByDay.some((day) => day > 0)),
  },
  {
    id: 'papers',
    title: 'On paper',
    text: 'A card with your face on it. Doors that were shut are only closed now.',
    progress: item('id_card'),
  },
  {
    id: 'dressed',
    title: 'Dressed for it',
    text: 'Clean, pressed enough, and looking like someone who starts Monday.',
    progress: item('work_clothes'),
  },
  {
    id: 'hired',
    title: 'Hired',
    text: 'Somebody wants you there tomorrow.',
    progress: (state) => has(state.player.job !== null),
  },
  {
    id: 'week_one',
    title: 'One week in',
    text: 'Seven days. You know which streets to take now.',
    progress: lasted(7),
  },
  {
    id: 'saved_100',
    title: 'A hundred put by',
    text: 'The first money that is not already spoken for.',
    progress: saved(100),
  },
  {
    id: 'banked',
    title: 'Account holder',
    text: 'Your money has somewhere to sleep, even when you do not.',
    progress: (state) => has(state.finance.hasBank),
  },
  {
    id: 'friend',
    title: 'Someone to call',
    text: 'There is a person in this city who is glad when you turn up.',
    progress: (state) => {
      // Asked every hour, so it goes through people without making lists.
      let best = 0;
      for (const id in state.npcs) best = Math.max(best, state.npcs[id]!.trust);
      return [Math.min(60, Math.floor(best)), 60];
    },
  },
  {
    id: 'skilled',
    title: 'Getting good',
    text: 'People have started asking you how it is done.',
    progress: bestSkill(30),
  },
  {
    id: 'month_one',
    title: 'A month here',
    text: 'You are not new anymore.',
    progress: lasted(30),
  },
  {
    id: 'key',
    title: 'A door that locks',
    text: 'A room, a key, and nobody who can ask you to move along.',
    progress: (state) => has(housingRank(state.player.housing.id) >= 4),
  },
  {
    id: 'saved_1000',
    title: 'Four figures',
    text: 'A bad week could happen now, and only be a bad week.',
    progress: saved(1000),
  },
  {
    id: 'wheels',
    title: 'Wheels',
    text: 'The whole city just got smaller.',
    progress: (state) => has(state.player.car !== null && !state.player.car.stolen),
  },
  {
    id: 'own_place',
    title: 'Your own place',
    text: 'Your name on the lease, your things where you left them.',
    progress: (state) => has(housingRank(state.player.housing.id) >= 5),
  },
  {
    id: 'saved_5000',
    title: 'Solid ground',
    text: 'Five thousand dollars. Sit with that for a minute.',
    progress: saved(5000),
  },
  {
    id: 'master',
    title: 'Known for it',
    text: 'When it has to be done properly, your name comes up.',
    progress: bestSkill(60),
  },
  {
    id: 'a_year',
    title: 'One year',
    text: 'A whole year of mornings. Look how far the first one is from here.',
    progress: lasted(365),
  },
  {
    id: 'homeowner',
    title: 'Your own front door',
    text: 'Paint it any color you like. Nobody has to say yes.',
    progress: (state) => has(state.player.housing.id === 'owned'),
  },
  {
    id: 'owner',
    title: 'Owner',
    text: 'You used to ask these people for work. Now you sign for the deliveries.',
    progress: stores(1),
  },
  {
    id: 'influence',
    title: 'Making the news',
    text: 'The city moved a little, and it was you who pushed.',
    progress: (state) => has(Object.keys(state.economy.projects).length > 0),
  },
  {
    id: 'chain',
    title: 'Main Street',
    text: 'Five signs, one owner. People give directions by them.',
    progress: stores(5),
  },
  {
    id: 'millionaire',
    daily: true,
    title: 'Seven figures',
    text: 'You counted it twice. The first night cost you nothing, because you had nothing.',
    progress: (state) => [Math.max(0, Math.floor(netWorth(state as GameState) / 100)), 1_000_000],
  },
];

const CALM = 4;

export const milestoneSystem: GameSystem = {
  id: 'milestones',

  onHour(state, ctx) {
    // A run saved before milestones existed gets what it has already done, without a fanfare.
    const catchingUp = state.events.milestones === undefined && state.hour > 30;
    const reached = (state.events.milestones ??= []);
    if (reached.length === MILESTONES.length) return;
    for (const def of MILESTONES) {
      if (def.daily && state.hour % 24 !== 0) continue;
      if (reached.some((m) => m.id === def.id)) continue;
      const [have, need] = def.progress(state);
      if (have < need) continue;
      reached.push({ id: def.id, hour: state.hour, title: def.title, text: def.text });
      if (catchingUp) continue;
      ctx.changeNeed('calm', CALM, def.title);
      ctx.notice('good', `${def.title}. ${def.text}`);
    }
  },
};
