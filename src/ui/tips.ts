/** Teaching by playing: one sentence, once, at the moment it is useful. */
import { hourOfDay } from '../sim/core/clock.ts';
import { housingRank, liquid, modeBlocked } from '../sim/core/status.ts';
import { canOwn } from '../sim/economy/empireSystem.ts';
import type { GameData } from '../data/schemas/index.ts';
import type { GameState } from '../sim/core/types.ts';

export interface Tip {
  id: string;
  text: string;
}
/** The first tip that fits the moment and has not been seen, or null. */
export function nextTip(
  state: Readonly<GameState>,
  data: GameData,
  seen: readonly string[],
  touch: boolean,
): Tip | null {
  const { player, hour, mode } = state;
  const steady = state as GameState;
  const tips: (Tip & { fits: boolean })[] = [
    {
      id: 'walk',
      fits: hour < 24,
      text: touch
        ? 'Tap a building to walk there. Your goal is at the top: tap it to go straight to it.'
        : 'Walk with the arrow keys or WASD. Go up to a door to go in. Your goal is at the top: click it to go straight there.',
    },
    {
      id: 'time',
      fits: hour > 6 && player.activity === null,
      text: 'Walking is free. Everything you do costs hours, and the day only has so many.',
    },
    {
      id: 'broke',
      fits: state.finance.incomeByDay.some((day) => day > 0) && liquid(steady) < 500,
      text: 'Out of money is not the end. Cans and day labor pay the same day, and the shelter feeds you free.',
    },
    {
      id: 'why',
      fits: Object.values(player.needs).some((value) => value < 30),
      text: `Something is running low. ${touch ? 'Tap' : 'Point at'} any number at the top to see what is changing it.`,
    },
    {
      id: 'bed',
      fits: housingRank(player.housing.id) < 2 && hourOfDay(hour) >= 15 && hourOfDay(hour) < 20,
      text: 'It will be dark soon. Shelter beds go to whoever checks in first, from 5 pm.',
    },
    {
      id: 'blocked',
      fits: hour > 24 && player.job === null,
      text: 'A dashed box shows what is in your way. Most doors open with an ID, clean clothes or a phone.',
    },
    {
      id: 'inside',
      fits: hour > 7 && player.place !== 'park' && player.place !== 'bus_stop',
      text: touch
        ? 'Most things in a room can be used: tap a bed, a shelf, a counter or a person. The mat at the bottom leads back out.'
        : 'Most things in a room can be used. Walk up to a bed, a shelf or a counter and press Space, or E to talk to people. The mat at the bottom leads back out.',
    },
    {
      id: 'shift',
      fits: player.activity?.type === 'work' || player.activity?.type === 'gig',
      text: `${touch ? 'Tap what the green arrow points at' : 'Walk to the green arrow and press Space'} to lend a hand. They notice, and day work pays a little more for it.`,
    },
    {
      id: 'fight',
      fits: player.outside && hour > 30,
      text: touch
        ? 'The round button swings at whoever is in front of you. The police do not like it.'
        : 'Space throws a punch at whoever is in front of you, or uses what you carry. The police do not like it.',
    },
    {
      id: 'street',
      fits: player.outside && hour > 9 && !player.car,
      text: `${touch ? 'Tap anyone on the street, or a car,' : 'Walk up to anyone on the street, or a car, and press E'} to see what you could do. Some of it is a crime.`,
    },
    {
      id: 'car',
      fits: player.outside && player.car !== null,
      text: touch
        ? 'You have a car. Tap the road to drive, and tap the car to get in or out.'
        : 'You have a car. Drive with the arrow keys, and press E to get in or out.',
    },
    {
      id: 'night',
      fits: hourOfDay(hour) >= 21 && housingRank(player.housing.id) >= 2 && player.job !== null,
      text: 'The streets are riskier late at night. Cash can be taken from you, money in a bank cannot.',
    },
    {
      id: 'stocks',
      fits: state.finance.hasBank && liquid(steady) > 200_000,
      text: 'You have savings now. The Money window lists companies you can buy shares in, and an index fund.',
    },
    {
      id: 'buy',
      fits: player.housing.id !== 'owned' && liquid(steady) > 800_000,
      text: 'You may have enough for a down payment. "Homes for sale" shows what a mortgage would cost.',
    },
    {
      id: 'stores',
      fits: canOwn(state, data),
      text: 'You are rich enough to own things now. "Stores" in the menu has stores for sale, and ways to change the whole city.',
    },
    {
      id: 'week',
      fits: mode === 'day' && modeBlocked(steady, data, 'week') === null,
      text: 'Your life is steady enough to run on a routine. "Live week by week" speeds things up.',
    },
  ];
  return tips.find((tip) => tip.fits && !seen.includes(tip.id)) ?? null;
}
