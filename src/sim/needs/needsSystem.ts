import { HOURS_PER_DAY, dayOf, hourOfDay, hoursUntil, weekdayOf } from '../core/clock.ts';
import type { Ctx } from '../core/context.ts';
import type { GameSystem } from '../core/engine.ts';
import { allow, block, option, payable, type Check } from '../core/options.ts';
import { cityOf, formatMoney, priceOf } from '../core/prices.ts';
import { bedPlace, debtLoad, hasKitchen, housingRank, monthlyIncome } from '../core/status.ts';
import type { Action, ActionOption, Activity, GameState, ItemId, MealId } from '../core/types.ts';

const SCREENS = ['tv', 'projector', 'console'];
/** At home, with something to sit on or look at. A couch or a motel room comes with both. */
function comfyHome(state: GameState): boolean {
  const { place, outside, housing, things } = state.player;
  if (outside || place !== bedPlace(state) || housingRank(housing.id) < 2) return false;
  if (housing.id === 'couch' || housing.id === 'motel') return true;
  return [...SCREENS, 'sofa', 'bookcase'].some((good) => things[good]);
}

const GROCERY_MEALS = 14;
const ITEM_NAMES: Record<ItemId, string> = {
  id_card: 'state ID',
  phone: 'phone',
  bike: 'used bike',
  work_clothes: 'work clothes',
  bus_pass: 'bus pass',
  pepper_spray: 'pepper spray',
  handgun: 'handgun',
  shotgun: 'shotgun',
  rifle: 'hunting rifle',
  bat: 'baseball bat',
};

// -------------------------------------------------------------------- sleeping

/** Nights left on a reserved cot. */
const hasLongStayBed = (state: GameState): boolean => (state.events.flags['held_bed'] ?? 0) > 0;
/** Dolores holds a bed for people with a late shift, once she trusts them. */
export const holdsBed = (state: GameState): boolean =>
  hasLongStayBed(state) || (state.player.job !== null && (state.npcs['dolores']?.trust ?? 0) >= 50);

export function shelterChance(state: GameState, ctx: Ctx): number {
  const { housing } = ctx.data.balance;
  const { shelter } = cityOf(state, ctx.data);
  if (hasLongStayBed(state)) return 1;
  const hour = hourOfDay(state.hour);
  // Crowding: how many people compete for each bed in this city.
  const crowding = shelter.unsheltered.value / Math.max(1, shelter.beds.value);
  if (hour > housing.shelterFirstHour && holdsBed(state)) return housing.shelterChance;
  const late = Math.max(0, hour - housing.shelterFirstHour);
  const odds = housing.shelterChance - late * housing.shelterChanceLossPerHour * (0.5 + crowding);
  return Math.max(0.05, Math.min(1, odds));
}

function sleepCheck(state: GameState, ctx: Ctx, where: 'rough' | 'home'): Check {
  const hour = hourOfDay(state.hour);
  const late = hour >= 19 || hour < 6;
  // A night runs until 6 am. In the daytime people sleep until rested, outside only briefly.
  const tired = Math.ceil((100 - state.player.needs.sleep) / 9);
  let hours = late
    ? Math.min(10, hoursUntil(state.hour, 6))
    : Math.max(2, Math.min(where === 'home' ? 8 : 4, tired));
  // Everyone sets an alarm for work.
  const { job } = state.player;
  const shift = job && ctx.data.jobs.find((j) => j.id === job.id);
  if (shift?.days.includes(weekdayOf(state.hour)) && job?.lastShiftDay !== dayOf(state.hour)) {
    const left = shift.startHour - hour;
    if (left > 0) hours = Math.min(hours, left);
  }
  if (where === 'home') {
    const { housing, hasShelterBed } = state.player;
    if (housing.id === 'street') return block('You have nowhere to go home to', hours);
    if (housing.id === 'shelter' && !hasShelterBed) {
      return block('You need to check in for a bed first', hours);
    }
    if (housing.id === 'shelter' && state.player.place !== 'shelter') {
      return block('Your bed is at the shelter', hours);
    }
    if (state.player.needs.sleep >= 95) return block("You aren't tired", hours);
  } else if (state.player.needs.sleep >= 95) {
    return block("You aren't tired", hours);
  }
  return allow(Math.max(1, hours));
}

function endOfRoughNight(state: GameState, ctx: Ctx): void {
  const { housing } = ctx.data.balance;
  const { cash } = state.finance;
  if (cash >= 500 && ctx.rng.chance(housing.robberyChance)) {
    const taken = Math.round(cash * ctx.rng.range(housing.robberyShare, 1));
    state.finance.cash -= taken;
    state.finance.ledger.push({
      hour: state.hour,
      amount: -taken,
      reason: 'Stolen while you slept',
      balance: ctx.funds() + state.finance.savings,
    });
    ctx.changeNeed('calm', -12, 'Robbed in your sleep');
    ctx.notice(
      'bad',
      `Someone took ${formatMoney(taken)} while you slept. A bank can't be robbed that way.`,
    );
    ctx.moment(
      `Robbed of ${formatMoney(taken)} while sleeping outside.`,
      30 + Math.min(30, taken / 1000),
    );
  }
}

// ---------------------------------------------------------------------- eating

function mealCheck(state: GameState, ctx: Ctx, meal: MealId): Check {
  const { hours } = ctx.data.balance.meals[meal];
  const city = cityOf(state, ctx.data);
  const { player } = state;
  const hour = hourOfDay(state.hour);
  if (player.needs.food >= 92) return block("You aren't hungry", hours);
  switch (meal) {
    case 'free': {
      if (player.place !== 'shelter') return block('Served at the shelter', hours);
      const breakfast = hour >= 6 && hour <= 8;
      const supper = hour >= 17 && hour <= 19;
      if (!breakfast && !supper) return block('Served 6-8 am and 5-7 pm', hours);
      const key = breakfast ? 'free_breakfast' : 'free_supper';
      if (player.lastDone[key] === dayOf(state.hour)) return block('One plate per meal', hours);
      return allow(hours);
    }
    case 'cheap':
      if (player.place !== 'diner' && player.place !== 'market') {
        return block('Sold at the diner and the market', hours);
      }
      if (hour < 6 || hour >= 22) return block('Closed until 6 am', hours);
      return payable(state, hours, priceOf(state, city.food.cheapMeal));
    case 'home':
      if (!hasKitchen(state)) return block('You need a kitchen', hours);
      if (player.mealsAtHome < 1) return block('No groceries left', hours);
      return allow(hours);
    case 'restaurant':
      if (player.place !== 'diner') return block('Go to the diner', hours);
      if (hour < 11 || hour >= 21) return block('Full service is 11 am to 9 pm', hours);
      return payable(state, hours, priceOf(state, city.food.restaurantMeal));
  }
}

const MEAL_LABELS: Record<MealId, string> = {
  free: 'Line up for a free meal',
  cheap: 'Buy a cheap meal',
  home: 'Cook at home',
  restaurant: 'Sit down for a real dinner',
};

function groceryCheck(state: GameState, ctx: Ctx): Check {
  if (!hasKitchen(state)) return block('You need a kitchen to use groceries');
  if (state.player.place !== 'market') return block('Go to the market');
  if (state.player.mealsAtHome > GROCERY_MEALS) return block('The cupboard is full');
  return payable(state, 1, priceOf(state, cityOf(state, ctx.data).food.groceriesWeek));
}

// ----------------------------------------------------------- washing, medicine

function washCheck(state: GameState, ctx: Ctx, where: 'home' | 'shelter' | 'motel'): Check {
  const { player } = state;
  if (player.needs.hygiene >= 92) return block('You are clean already', 1);
  if (where === 'home') {
    return housingRank(player.housing.id) >= 2 ? allow(1) : block('You have no bathroom', 1);
  }
  const hour = hourOfDay(state.hour);
  if (where === 'shelter') {
    if (player.place !== 'shelter') return block('Go to the shelter', 1);
    if (hour < 6 || hour > 20) return block('Showers run 6 am to 8 pm', 1);
    if (player.lastDone['shelter_shower'] === dayOf(state.hour))
      return block('One shower a day', 1);
    return allow(2);
  }
  if (player.place !== 'market') return block('Go to the market', 1);
  return payable(state, 1, priceOf(state, ctx.data.national.living.laundryLoad));
}

function doctorCheck(state: GameState, ctx: Ctx): Check {
  const { player } = state;
  if (player.place !== 'clinic') return block('Go to the clinic', 2);
  const hour = hourOfDay(state.hour);
  if (hour < 8 || hour >= 17) return block('Open 8 am to 5 pm', 2);
  if (player.needs.health >= 85) return block('You are healthy', 2);
  if (dayOf(state.hour) - (player.lastDone['doctor'] ?? -99) < 7) {
    return block('You were seen this week. Rest.', 2);
  }
  return payable(state, 2, priceOf(state, cityOf(state, ctx.data).healthcare.clinicVisit));
}

// ----------------------------------------------------------------------- items

function itemCheck(state: GameState, ctx: Ctx, item: ItemId): Check {
  const { player } = state;
  const city = cityOf(state, ctx.data);
  const { living } = ctx.data.national;
  if (player.items.includes(item)) return block('You have one');
  const hour = hourOfDay(state.hour);
  switch (item) {
    case 'id_card':
      if (player.place !== 'county') return block('Go to county services', 3);
      if (hour < 8 || hour >= 15) return block('The window takes numbers 8 am to 3 pm', 3);
      return payable(state, 3, priceOf(state, city.documents.stateId));
    case 'phone':
      if (player.place !== 'market') return block('Go to the market', 1);
      return payable(state, 1, priceOf(state, living.basicPhone));
    case 'bike':
      if (player.place !== 'market') return block('Go to the market', 1);
      return payable(state, 1, priceOf(state, city.transport.usedBike));
    case 'work_clothes':
      if (player.place !== 'market') return block('Go to the market', 1);
      return payable(state, 1, priceOf(state, living.workClothes));
    case 'bus_pass':
      if (player.place !== 'bus_stop') return block('Go to the bus stop');
      return payable(state, 0, priceOf(state, city.transport.monthlyPass));
    case 'pepper_spray':
    case 'handgun':
    case 'shotgun':
    case 'rifle':
    case 'bat':
      return block('Sold at the gun shop');
  }
}

const ITEM_HINTS: Record<ItemId, string> = {
  id_card: 'Needed for a payroll job, a bank account and any lease.',
  phone: 'Employers call back. Monthly plan after the first month.',
  bike: 'Free commutes, and delivery work.',
  work_clothes: 'Many jobs turn you away without them.',
  bus_pass: 'Unlimited rides. Renews monthly.',
  pepper_spray: 'One use. Usually enough.',
  handgun: 'Changes what happens in a fight, and afterwards.',
  shotgun: 'Stops whoever is close. Useless from afar.',
  rifle: 'Reaches across the street. Slow.',
  bat: 'Hits harder than a fist.',
};
export const itemName = (item: ItemId): string => ITEM_NAMES[item];

// ---------------------------------------------------------------------- system

function check(state: GameState, action: Action, ctx: Ctx): Check | null {
  switch (action.type) {
    case 'sleep':
      return sleepCheck(state, ctx, action.where);
    case 'eat':
      return mealCheck(state, ctx, action.meal);
    case 'buy_groceries':
      return groceryCheck(state, ctx);
    case 'wash':
      return washCheck(state, ctx, action.where);
    case 'see_doctor':
      return doctorCheck(state, ctx);
    case 'buy_item':
      return itemCheck(state, ctx, action.item);
    case 'relax':
      if (state.player.place !== 'park' && state.player.place !== 'library' && !comfyHome(state)) {
        return block('Go to the park or library', 2);
      }
      return allow(2);
    default:
      return null;
  }
}

/** Public so the routine planner and bots can ask without listing every option. */
export const checkNeedsAction = check;

const performance = (activity: Activity | null): boolean =>
  activity !== null && ['work', 'gig', 'business'].includes(activity.type);

export const needsSystem: GameSystem = {
  id: 'needs',

  onHour(state, ctx) {
    const { needs: tuning, housing: housingTuning } = ctx.data.balance;
    const { player } = state;
    const { activity, needs } = player;
    const asleep = activity?.type === 'sleep';

    if (asleep && activity.ref === 'hospital') {
      ctx.changeNeed('food', 3, 'Hospital meals');
      ctx.changeNeed('sleep', 3, 'Hospital bed');
      return;
    }
    if (activity?.type === 'trip') {
      // Someone else cooks and the bed is made. Gently towards rested and fed.
      for (const need of ['food', 'sleep', 'hygiene'] as const) {
        if (needs[need] < 85) ctx.changeNeed(need, 2, 'Vacation');
      }
      ctx.changeNeed('health', tuning.healthGainPerHour, 'Vacation');
      return;
    }
    if (activity?.type === 'jail') {
      for (const need of ['food', 'sleep'] as const) {
        if (needs[need] < 60) ctx.changeNeed(need, 2, 'Jail');
      }
      if (needs.health < 60) ctx.changeNeed('health', 0.2, 'Jail');
      if (needs.calm > 15) ctx.changeNeed('calm', -0.1, 'Jail');
      return;
    }
    if (asleep) {
      ctx.changeNeed('food', -tuning.foodPerHourAsleep, 'Time passing');
      const where = activity.ref === 'rough' ? 'street' : player.housing.id;
      let rest = housingTuning.sleepPerHour[where];
      if (where === 'street') {
        if (state.world.weather === 'rain') rest -= 1.5;
        if (state.world.weather === 'cold' || state.world.weather === 'heat') {
          rest -= 1.5;
          ctx.changeNeed(
            'health',
            -0.7,
            state.world.weather === 'cold'
              ? 'Sleeping out in the cold'
              : 'Sleeping out in the heat',
          );
        }
      }
      ctx.changeNeed('sleep', rest, 'Sleep');
    } else {
      ctx.changeNeed('food', -tuning.foodPerHour, 'Time passing');
      ctx.changeNeed('sleep', -tuning.sleepPerHour, 'Being awake');
    }

    if (needs.food < tuning.lowNeed) ctx.changeNeed('health', -tuning.healthLossPerHour, 'Hunger');
    if (needs.sleep < tuning.lowNeed) {
      ctx.changeNeed('health', -tuning.healthLossPerHour, 'Exhaustion');
    }
    if (needs.food > 60 && needs.sleep > 60) {
      ctx.changeNeed('health', tuning.healthGainPerHour * (asleep ? 2 : 1), 'Fed and rested');
    } else if (needs.food > 35 && needs.sleep > 35) {
      ctx.changeNeed('health', tuning.healthGainPerHour * (asleep ? 1 : 0.4), 'Getting by');
    }

    if (needs.health <= 0 && state.ending === null) {
      const cause =
        needs.food < tuning.lowNeed && needs.sleep < tuning.lowNeed
          ? 'You had been hungry and exhausted for too long.'
          : needs.food < tuning.lowNeed
            ? 'You had been hungry for too long.'
            : needs.sleep < tuning.lowNeed
              ? 'You had gone too long without real sleep.'
              : 'Your health had been running down for weeks.';
      ctx.hospitalize(cause);
      return;
    }
    if (state.mode !== 'day' && needs.food < 8) ctx.crisis('there is nothing left to eat');
    if (needs.health < 25 && (player.lastDone['health_warning'] ?? -99) < dayOf(state.hour) - 3) {
      player.lastDone['health_warning'] = dayOf(state.hour);
      ctx.notice(
        'bad',
        'You feel faint. At zero health you will collapse. Eat, sleep, or see the clinic.',
      );
      if (!performance(activity)) ctx.crisis('your health is failing');
    }
  },

  onActivityEnd(state, activity, ctx) {
    const { player } = state;
    switch (activity.type) {
      case 'sleep': {
        if (activity.ref === 'hospital') {
          ctx.changeNeed('hygiene', 60, 'Hospital shower');
          ctx.notice('info', 'Discharged. The bill comes with you.');
          return;
        }
        const slept = activity.hoursTotal - activity.hoursLeft;
        // Getting up early does not make the street any safer.
        if (activity.ref === 'rough' && activity.hoursTotal >= 5) endOfRoughNight(state, ctx);
        if (slept < 5) return;
        const where = activity.ref === 'rough' ? 'street' : player.housing.id;
        const home = ctx.data.homes.find((h) => h.id === player.housing.homeId);
        const calm = ctx.data.balance.housing.calmPerNight[where] + (home?.comfort ?? 0);
        ctx.changeNeed(
          'calm',
          calm > 0 ? (calm * slept) / activity.hoursTotal : calm,
          where === 'street'
            ? 'A night outside'
            : calm < 0
              ? 'A rough night indoors'
              : 'A good night at home',
        );
        if (where === 'street' && activity.ref !== 'rough') endOfRoughNight(state, ctx);
        player.hasShelterBed = false;
        return;
      }
      case 'eat': {
        const meal = ctx.data.balance.meals[activity.ref as MealId];
        ctx.changeNeed('food', meal.food, MEAL_LABELS[activity.ref as MealId]);
        ctx.changeNeed('calm', meal.calm, 'A good meal');
        ctx.changeNeed('health', meal.health, meal.health < 0 ? 'Cheap food' : 'Home cooking');
        return;
      }
      case 'wash':
        ctx.changeNeed('hygiene', activity.ref === 'home' ? 70 : 58, 'Washed up');
        ctx.changeNeed('calm', 2, 'Feeling clean');
        return;
      case 'wait':
        if (activity.ref === 'relax') ctx.changeNeed('calm', 5, 'Took a breather');
        return;
      case 'errand':
        if (activity.ref === 'doctor') {
          ctx.changeNeed('health', 28, 'Clinic visit');
          ctx.changeNeed('calm', 3, 'Clinic visit');
        } else if (activity.ref.startsWith('item:')) {
          const item = activity.ref.slice(5) as ItemId;
          ctx.giveItem(item);
          ctx.notice(
            'good',
            `You have ${item === 'work_clothes' ? '' : 'a '}${ITEM_NAMES[item]} now.`,
          );
          if (item === 'id_card')
            ctx.moment('Got an ID, and with it a name the system would accept.', 28);
        }
        return;
    }
  },

  onDay(state, ctx) {
    const { needs: tuning } = ctx.data.balance;
    const { needs } = state.player;
    ctx.changeNeed('hygiene', -tuning.hygienePerDay, 'Another day');
    ctx.changeNeed(
      'calm',
      (tuning.calmBase - needs.calm) * tuning.calmRecoverPerDay,
      'Settling down',
    );
    const owed = debtLoad(state);
    if (owed > 0) {
      const months = owed / Math.max(50000, monthlyIncome(state));
      ctx.changeNeed('calm', -Math.min(3, months) * tuning.calmDebtPerDay * 0.5, 'Money you owe');
    }
    let lastContact = 0;
    for (const id in state.npcs) {
      const npc = state.npcs[id]!;
      if (npc.met && !npc.gone && npc.lastContactHour > lastContact)
        lastContact = npc.lastContactHour;
    }
    if (state.hour - lastContact > 7 * HOURS_PER_DAY) {
      ctx.changeNeed('calm', -tuning.calmIsolationPerDay, 'No one to talk to');
    }
  },

  onMonth(state, ctx) {
    const { items } = state.player;
    const plans: [ItemId, number, string][] = [
      ['phone', priceOf(state, ctx.data.national.living.prepaidPhoneMonth), 'Phone plan'],
      ['bus_pass', priceOf(state, cityOf(state, ctx.data).transport.monthlyPass), 'Bus pass'],
    ];
    for (const [item, cost, label] of plans) {
      if (!items.includes(item)) continue;
      if (ctx.funds() >= cost) ctx.changeMoney(-cost, label);
      else {
        ctx.takeItem(item);
        ctx.notice(
          'bad',
          `Your ${ITEM_NAMES[item]} was cut off. The ${label.toLowerCase()} went unpaid.`,
        );
      }
    }
  },

  getActions(state, ctx) {
    const options: ActionOption[] = [];
    const { player } = state;
    const add = (
      action: Action,
      label: string,
      group: ActionOption['group'],
      hint?: string,
    ): void => {
      options.push(option(action, label, group, check(state, action, ctx)!, hint));
    };
    const rank = housingRank(player.housing.id);
    // The length of a sleep depends on the clock, so say when it ends and why.
    const wakes = (where: 'rough' | 'home'): string => {
      const at = (hourOfDay(state.hour) + sleepCheck(state, ctx, where).hours) % 24;
      const now = hourOfDay(state.hour);
      const why = now >= 19 || now < 6 ? 'a night runs to 6 am' : 'by day it is only a nap';
      return `Up at ${at % 12 || 12} ${at < 12 ? 'am' : 'pm'}: ${why}.`;
    };
    if (rank >= 2 || player.hasShelterBed) {
      add(
        { type: 'sleep', where: 'home' },
        rank >= 2 ? 'Go home and sleep' : 'Sleep in your shelter bed',
        'life',
        wakes('home'),
      );
    }
    if (rank <= 1) {
      add(
        { type: 'sleep', where: 'rough' },
        'Sleep outside',
        'life',
        `${wakes('rough')} Poor rest. Cash can be stolen, and bad weather costs health.`,
      );
    }
    if (hasKitchen(state))
      add(
        { type: 'eat', meal: 'home' },
        `${MEAL_LABELS.home} (${player.mealsAtHome} left)`,
        'life',
      );
    if (rank >= 2) add({ type: 'wash', where: 'home' }, 'Shower at home', 'life');

    switch (player.place) {
      case 'shelter':
        add({ type: 'eat', meal: 'free' }, MEAL_LABELS.free, 'place', 'Costs an hour, not money.');
        add(
          { type: 'wash', where: 'shelter' },
          'Wait for a shower',
          'place',
          'Two hours with the queue.',
        );
        break;
      case 'diner':
        add({ type: 'eat', meal: 'cheap' }, MEAL_LABELS.cheap, 'place');
        add(
          { type: 'eat', meal: 'restaurant' },
          MEAL_LABELS.restaurant,
          'place',
          'Good for your nerves.',
        );
        break;
      case 'market':
        add({ type: 'eat', meal: 'cheap' }, 'Buy something to eat', 'place');
        add({ type: 'buy_groceries' }, `Buy a week of groceries (${GROCERY_MEALS} meals)`, 'place');
        add({ type: 'wash', where: 'motel' }, 'Wash up at the laundromat', 'place');
        for (const item of ['phone', 'work_clothes', 'bike'] as const) {
          add(
            { type: 'buy_item', item },
            `Buy a ${ITEM_NAMES[item]}`.replace('a work', 'work'),
            'place',
            ITEM_HINTS[item],
          );
        }
        break;
      case 'county':
        add(
          { type: 'buy_item', item: 'id_card' },
          'Apply for a state ID',
          'place',
          ITEM_HINTS.id_card,
        );
        break;
      case 'bus_stop':
        add(
          { type: 'buy_item', item: 'bus_pass' },
          'Buy a monthly bus pass',
          'place',
          ITEM_HINTS.bus_pass,
        );
        break;
      case 'clinic':
        add(
          { type: 'see_doctor' },
          'See someone at the clinic',
          'place',
          'Sliding scale. Restores health.',
        );
        break;
      case 'park':
      case 'library':
        add(
          { type: 'relax' },
          'Sit down for a while',
          'place',
          'Calm +5. Free, but food and sleep keep running down.',
        );
        break;
    }
    if (comfyHome(state)) {
      const screen = SCREENS.some((good) => player.things[good]);
      add(
        { type: 'relax' },
        screen ? 'Watch something' : 'Put your feet up',
        'place',
        'Calm +5, at home, with nobody looking.',
      );
    }
    return options;
  },

  handleAction(state, action, ctx) {
    const result = check(state, action, ctx);
    if (!result) return false;
    if (result.blocked !== null) return true;
    const { player } = state;
    const today = dayOf(state.hour);
    const { hours: hoursLeft, cost } = result;
    switch (action.type) {
      case 'sleep':
        if (action.where === 'home' && player.housing.id !== 'shelter') {
          player.place = player.housing.id === 'motel' ? 'motel' : 'apartments';
        }
        ctx.startActivity({
          type: 'sleep',
          ref: action.where === 'rough' ? 'rough' : 'home',
          label: action.where === 'rough' ? 'Sleeping outside' : 'Sleeping',
          hoursLeft,
        });
        break;
      case 'eat':
        ctx.changeMoney(-cost, action.meal === 'restaurant' ? 'Dinner out' : 'Cheap meal');
        if (action.meal === 'home') player.mealsAtHome--;
        if (action.meal === 'free') {
          player.lastDone[hourOfDay(state.hour) <= 8 ? 'free_breakfast' : 'free_supper'] = today;
        }
        ctx.startActivity({ type: 'eat', ref: action.meal, label: 'Eating', hoursLeft });
        break;
      case 'buy_groceries':
        ctx.changeMoney(-cost, 'Groceries');
        player.mealsAtHome += GROCERY_MEALS;
        ctx.startActivity({ type: 'errand', ref: 'groceries', label: 'Shopping', hoursLeft });
        break;
      case 'wash':
        ctx.changeMoney(-cost, 'Laundromat');
        if (action.where === 'shelter') player.lastDone['shelter_shower'] = today;
        ctx.startActivity({ type: 'wash', ref: action.where, label: 'Washing up', hoursLeft });
        break;
      case 'relax':
        ctx.startActivity({ type: 'wait', ref: 'relax', label: 'Resting', hoursLeft });
        break;
      case 'see_doctor':
        ctx.changeMoney(-cost, 'Clinic visit');
        player.lastDone['doctor'] = today;
        ctx.startActivity({ type: 'errand', ref: 'doctor', label: 'At the clinic', hoursLeft });
        break;
      case 'buy_item':
        ctx.changeMoney(-cost, `Bought ${ITEM_NAMES[action.item]}`);
        if (hoursLeft === 0) ctx.giveItem(action.item);
        else {
          ctx.startActivity({
            type: 'errand',
            ref: `item:${action.item}`,
            label: action.item === 'id_card' ? 'Waiting for your number' : 'Shopping',
            hoursLeft,
          });
        }
        break;
    }
    return true;
  },
};
