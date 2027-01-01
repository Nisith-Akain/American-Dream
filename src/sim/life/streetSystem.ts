/** What the street offers: other people's cars, other people's pockets, and a name in this town. */
import type { Car, GameData } from '../../data/schemas/index.ts';
import type { Ctx } from '../core/context.ts';
import { dayOf, hourOfDay } from '../core/clock.ts';
import type { GameSystem } from '../core/engine.ts';
import { allow, block, option, payable, type Check } from '../core/options.ts';
import { carValue, formatMoney } from '../core/prices.ts';
import { carUpkeep, changeReputation } from '../core/status.ts';
import type { Action, ActionOption, GameState } from '../core/types.ts';
import { startFight } from './crimeSystem.ts';
import { dollars, getAway, police } from './law.ts';
import {
  checkResident,
  doResident,
  endChat,
  knownAs,
  personOf,
  remember,
  shuns,
  caughtBy,
} from './residents.ts';

/** The ones seen on the street. Nobody leaves the others at a curb. */
export const ordinaryCars = (data: GameData): Car[] => data.cars.filter((c) => !c.prestige);
export const carOf = (state: GameState, ctx: Ctx): Car | null =>
  ctx.data.cars.find((c) => c.id === state.player.car?.id) ?? null;

/** For the middle of a sentence. Leaves names like SUV alone. */
const lower = (name: string): string => name.charAt(0).toLowerCase() + name.slice(1);

const VOLUNTEER = new Set(['shelter', 'library']);
const ASKS_PER_DAY = 4;
const PICKS_PER_DAY = 2;
/** Nobody buys stolen cars every day. */
const FENCE_DAYS = 14;
/** How often something was done today. */
const today = ({ player, hour }: GameState, key: string): number =>
  player.lastDone[`${key}_day`] === dayOf(hour) ? (player.lastDone[`${key}_count`] ?? 0) : 0;
function countToday(state: GameState, key: string): void {
  const { lastDone } = state.player;
  lastDone[`${key}_count`] = today(state, key) + 1;
  lastDone[`${key}_day`] = dayOf(state.hour);
}

function check(state: GameState, action: Action, ctx: Ctx): Check | null {
  const { player } = state;
  const { car, place, needs } = player;
  const hour = hourOfDay(state.hour);
  const awake = hour >= 7 && hour < 22;
  const resident = checkResident(state, action);
  if (resident) return resident;
  if ('who' in action && action.who !== undefined && action.type !== 'rob') {
    if (action.type !== 'pick_fight' && shuns(state, action.who)) {
      return block('They see you coming, and cross over', 1);
    }
  }
  switch (action.type) {
    case 'ask_money':
      if (place === 'home' && !player.outside) return block('Nobody here to ask', 1);
      if (!awake) return block('Nobody stops at this hour', 1);
      return today(state, 'ask') >= ASKS_PER_DAY
        ? block('You have heard enough no for one day', 1)
        : allow(1);
    case 'pickpocket':
      if (place === 'home' && !player.outside) return block('Nobody here', 1);
      if (!awake) return block('Too few people around', 1);
      return today(state, 'pick') >= PICKS_PER_DAY
        ? block('People here are holding their bags', 1)
        : allow(1);
    case 'steal_car':
      if (car) return block('You already have a car');
      if (needs.health < 25) return block('You can barely stand');
      return today(state, 'car') > 0 ? block('Too much attention for one day') : allow();
    case 'ditch_car':
      return car?.stolen ? allow() : null;
    case 'sell_car':
      if (!car) return null;
      if (car.stolen) {
        if (place !== 'warehouse') return block('Someone at the warehouse asks nothing', 1);
        return dayOf(state.hour) - (player.lastDone['fence'] ?? -99) < FENCE_DAYS
          ? block('The buyer is lying low for a while', 1)
          : allow(1);
      }
      if (place !== 'car_lot') return block('Sold at the car lot', 1);
      return hour >= 9 && hour < 19 ? allow(1) : block('Open 9 am to 7 pm', 1);
    case 'buy_car': {
      const wanted = ctx.data.cars.find((c) => c.id === action.car);
      if (!wanted) return null;
      const price = dollars(state, wanted.price);
      if (place !== 'car_lot') return block('Go to the car lot', 2, price);
      if (hour < 9 || hour >= 19) return block('Open 9 am to 7 pm', 2, price);
      if (car?.stolen) return block('Not while you drive a stolen one', 2, price);
      if (car && player.housing.id !== 'owned') {
        return block('A second car needs a home of your own', 2, price);
      }
      if (player.garage.length + 1 >= ctx.data.balance.empire.garage) {
        return block('Your garage is full', 2, price);
      }
      if (!player.items.includes('id_card')) return block('Needs a state ID', 2, price);
      return payable(state, 2, price);
    }
    case 'switch_car':
      if (car?.stolen) return block('Leave the stolen car first');
      return player.garage[action.index] ? allow() : null;
    case 'volunteer':
      if (!VOLUNTEER.has(place)) return block('Not here', 3);
      if (hour < 8 || hour >= 18) return block('They need hands from 8 am to 6 pm', 3);
      if (today(state, 'volunteer') > 0) return block('You helped today', 3);
      return needs.sleep < 15 ? block("You're too tired", 3) : allow(3);
    default:
      return null;
  }
}

function stealCar(state: GameState, ctx: Ctx, wanted: string | undefined): void {
  const { rng } = ctx;
  const { player } = state;
  countToday(state, 'car');
  const target = ctx.data.cars.find((c) => c.id === wanted) ?? rng.pick(ordinaryCars(ctx.data));
  ctx.changeNeed('calm', -8, 'Stealing a car');
  if (!rng.chance(1 - target.lock + player.skills.technical / 300)) {
    if (rng.chance(0.5)) {
      ctx.notice('info', `The ${lower(target.name)} will not start. You walk away, fast.`);
      return;
    }
    changeReputation(state, -3);
    police(state, ctx, 'car_theft', 'The alarm is louder than you are, and a patrol car hears it.');
    return;
  }
  player.car = { id: target.id, stolen: true, sinceHour: state.hour, paid: 0 };
  ctx.moment(`Stole a ${lower(target.name)}.`, 40);
  if (rng.chance(0.3)) {
    changeReputation(state, -3);
    police(
      state,
      ctx,
      'car_theft',
      'The engine catches. So does the eye of an officer at the light.',
    );
    return;
  }
  getAway(state, ctx, 'car_theft');
  ctx.notice('info', `The ${lower(target.name)} is yours until someone reads the plates.`);
}

function pickPocket(state: GameState, ctx: Ctx, who: number | undefined, live: boolean): void {
  const { rng } = ctx;
  countToday(state, 'pick');
  ctx.changeNeed('calm', -5, 'Picking pockets');
  if (rng.chance(0.42 + state.player.skills.people / 350)) {
    const taken = dollars(state, rng.int(8, 60));
    ctx.changeMoney(taken, 'Picked a pocket');
    changeReputation(state, -0.8);
    getAway(state, ctx, 'theft');
    ctx.notice('info', `${formatMoney(taken)}, and a photo of two children you put back.`);
    // Some people check their pockets a moment later.
    if (live && who !== undefined && rng.chance(0.3)) {
      remember(state, who, -45, 'stole');
      caughtBy(state, who);
    }
    return;
  }
  changeReputation(state, -4);
  if (who !== undefined) remember(state, who, -45, 'stole');
  if (rng.chance(0.5)) {
    police(state, ctx, 'theft', 'A hand closes on your wrist, and a voice shouts for the police.');
    return;
  }
  if (live && who !== undefined) {
    getAway(state, ctx, 'theft');
    caughtBy(state, who);
    return;
  }
  startFight(state, ctx, {
    ...{ started: true, robbery: false, weapon: 'none' },
    text: '{stranger} feels your hand in the pocket, and turns around.',
  });
  if (who !== undefined && state.events.pending) {
    state.events.pending.stranger = personOf(state, ctx, who);
  }
}

function askStranger(state: GameState, ctx: Ctx, who: number | null): void {
  const { rng } = ctx;
  const { player } = state;
  const trust = who === null ? 50 : knownAs(state, who).trust;
  const odds =
    0.24 +
    player.skills.people / 280 +
    (player.reputation - 50) / 250 +
    // A friend gives more often, and each time it costs some of the friendship.
    (trust - 50) / 110;
  const giver = who === null ? 'Someone' : personOf(state, ctx, who).name;
  if (who !== null) remember(state, who, trust > 55 ? -9 : -2, 'asked');
  changeReputation(state, -0.3);
  if (rng.chance(Math.max(0.05, odds))) {
    const given = dollars(state, rng.chance(0.08) ? 10 : rng.int(1, 5));
    ctx.changeMoney(given, 'Given by a stranger');
    ctx.notice('good', `${giver} gives you ${formatMoney(given)}, and looks you in the eye.`);
  } else {
    ctx.changeNeed('calm', -3, 'Asked and got a no');
    ctx.notice('info', 'Most people walk faster. One says sorry, and seems to mean it.');
  }
}

export const streetSystem: GameSystem = {
  id: 'street',

  onDay(state, ctx) {
    const { player } = state;
    // People forget, slowly, in both directions.
    player.reputation += (50 - player.reputation) * 0.003;
    const { car, activity } = player;
    const shine = car && !car.stolen ? (carOf(state, ctx)?.prestige ?? 0) : 0;
    if (shine > 0) {
      ctx.changeNeed('calm', shine * 0.6, 'A car worth looking at');
      if (player.reputation < 65) changeReputation(state, shine * 0.05);
    }
    if (!car?.stolen || state.events.pending) return;
    if (activity && (['jail', 'trip'].includes(activity.type) || activity.ref === 'hospital')) {
      return;
    }
    if (ctx.rng.chance(ctx.data.balance.crime.platesPerDay)) {
      police(
        state,
        ctx,
        'car_theft',
        'An officer reads your plates twice, and the lights come on.',
      );
    }
  },

  onMonth(state, ctx) {
    if (carUpkeep(state, ctx.data) === 0) return;
    const cost = carUpkeep(state, ctx.data);
    if (ctx.funds() >= cost) ctx.changeMoney(-cost, 'Car insurance and gas');
    else ctx.addDebt('bill', cost, 'Car insurance');
  },

  onActivityEnd(state, activity, ctx) {
    const [ref, number] = activity.ref.split(':');
    const who = number === undefined ? null : Number(number);
    if (ref === 'ask_money') askStranger(state, ctx, who);
    else if (ref === 'chat' && who !== null) endChat(state, ctx, who);
    else if (activity.ref === 'volunteer') {
      changeReputation(state, 3 * (1 - state.player.reputation / 120));
      ctx.changeSkill('people', 0.3);
      ctx.changeNeed('calm', 5, 'Helped out');
      ctx.notice('good', 'Someone learned your name today, for a good reason.');
    }
  },

  getActions(state, ctx) {
    const { player } = state;
    const options: ActionOption[] = [];
    const add = (
      action: Action,
      label: string,
      group: ActionOption['group'],
      hint: string,
    ): void => {
      const result = check(state, action, ctx);
      if (result) options.push(option(action, label, group, result, hint));
    };
    if (player.place === 'car_lot') {
      for (const car of ctx.data.cars) {
        add(
          { type: 'buy_car', car: car.id },
          `Buy a ${lower(car.name)}`,
          'place',
          `${car.blurb} About ${formatMoney(dollars(state, car.month ?? ctx.data.balance.street.carMonth))} a month to run.`,
        );
      }
    }
    if (VOLUNTEER.has(player.place)) {
      add({ type: 'volunteer' }, 'Help out for free', 'place', 'People talk about that, too.');
    }
    if (player.car) {
      const worth = player.car.stolen
        ? dollars(state, (carOf(state, ctx)?.price ?? 0) * ctx.data.balance.street.stolenShare)
        : carValue(state);
      if (player.place === 'car_lot' || player.place === 'warehouse') {
        add(
          { type: 'sell_car' },
          player.car.stolen ? 'Sell the stolen car' : 'Sell your car',
          player.car.stolen ? 'crime' : 'place',
          `About ${formatMoney(worth)}.`,
        );
      }
      add({ type: 'ditch_car' }, 'Leave the stolen car', 'crime', 'Wipe the wheel and walk away.');
    }
    player.garage.forEach(({ id }, index) => {
      const name = lower(ctx.data.cars.find((c) => c.id === id)?.name ?? 'other car');
      add({ type: 'switch_car', index }, `Drive the ${name}`, 'empire', 'It is in your garage.');
    });
    add(
      { type: 'ask_money' },
      'Ask people for money',
      'life',
      'About 1 in 4 gives $1 to $10. A no costs calm, and asking costs a little of your good name.',
    );
    add(
      { type: 'pickpocket' },
      'Pick a pocket',
      'crime',
      '$8 to $60, a bit under half the time. Caught means police or a fight.',
    );
    if (!player.car) {
      add(
        { type: 'steal_car' },
        'Steal a car',
        'crime',
        'A car to drive or sell. A felony: the plates give you away later.',
      );
    }
    return options;
  },

  handleAction(state, action, ctx) {
    const result = check(state, action, ctx);
    if (!result) return false;
    if (result.blocked !== null) return true;
    if (doResident(state, ctx, action)) return true;
    const { player } = state;
    const errand = (ref: string, label: string): void => {
      ctx.startActivity({ type: 'errand', ref, label, hoursLeft: result.hours });
    };
    switch (action.type) {
      case 'ask_money':
        countToday(state, 'ask');
        errand(
          action.who === undefined ? 'ask_money' : `ask_money:${action.who}`,
          'Asking for money',
        );
        break;
      case 'pickpocket':
        errand('errand', 'In the crowd');
        pickPocket(state, ctx, action.who, action.live === true);
        break;
      case 'steal_car':
        stealCar(state, ctx, action.car);
        break;
      case 'ditch_car':
        player.car = null;
        ctx.notice('info', 'You leave it three streets away with the keys on the seat.');
        break;
      case 'sell_car':
        if (player.car!.stolen) {
          player.lastDone['fence'] = dayOf(state.hour);
          const paid = dollars(
            state,
            (carOf(state, ctx)?.price ?? 0) * ctx.data.balance.street.stolenShare,
          );
          player.car = null;
          if (ctx.rng.chance(0.12)) {
            police(state, ctx, 'car_theft', 'The buyer shows you a badge.');
            break;
          }
          ctx.changeMoney(paid, 'Sold a stolen car');
        } else {
          ctx.changeMoney(carValue(state), 'Sold the car');
          player.car = player.garage.shift() ?? null;
        }
        errand('errand', 'Selling the car');
        break;
      case 'buy_car':
        ctx.changeMoney(-result.cost, 'Bought a car');
        if (player.car) player.garage.push(player.car);
        player.car = { id: action.car, stolen: false, sinceHour: state.hour, paid: result.cost };
        {
          const def = ctx.data.cars.find((c) => c.id === action.car)!;
          if (def.prestige) ctx.moment(`Bought a ${lower(def.name)}.`, 60 + def.prestige * 5);
          else ctx.moment('Bought a car.', 30);
        }
        errand('errand', 'Signing for the car');
        break;
      case 'switch_car': {
        const [next] = player.garage.splice(action.index, 1);
        if (player.car) player.garage.push(player.car);
        player.car = next!;
        break;
      }
      case 'volunteer':
        countToday(state, 'volunteer');
        errand('volunteer', 'Helping out');
        break;
      default:
        return false;
    }
    return true;
  },
};
