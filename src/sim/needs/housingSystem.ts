import type { Home } from '../../data/schemas/index.ts';
import type { Figure } from '../../data/schemas/index.ts';
import { HOURS_PER_DAY, hourOfDay } from '../core/clock.ts';
import { housingName, type Ctx } from '../core/context.ts';
import type { GameSystem } from '../core/engine.ts';
import { giveUpHome } from '../core/home.ts';
import { allow, block, option, payable, type Check } from '../core/options.ts';
import { cityOf, formatMoney, priceOf, rentOf } from '../core/prices.ts';
import { housingRank, liquid, monthlyBills, partnerOf, provenIncome } from '../core/status.ts';
import { DOWN_PAYMENTS } from '../core/types.ts';
import type {
  Action,
  ActionOption,
  Cents,
  DownPayment,
  GameState,
  HousingId,
} from '../core/types.ts';
import { holdsBed, shelterChance } from './needsSystem.ts';

const RENTED = ['motel', 'shared_room', 'studio', 'one_bedroom'] as const;
type Rented = (typeof RENTED)[number];
const isRented = (id: HousingId): id is Rented => (RENTED as readonly string[]).includes(id);
const LEASE_DAYS: Record<Rented, number> = {
  motel: 7,
  shared_room: 90,
  studio: 360,
  one_bedroom: 360,
};

function rentFigure(state: GameState, ctx: Ctx, id: Rented): Figure {
  const { housing } = cityOf(state, ctx.data);
  return {
    motel: housing.motelWeekly,
    shared_room: housing.sharedRoom,
    studio: housing.studio,
    one_bedroom: housing.oneBedroom,
  }[id];
}
/** What a new lease would cost today. The motel follows prices, leases follow rents. */
export const askingRent = (state: GameState, ctx: Ctx, id: Rented): Cents =>
  id === 'motel'
    ? priceOf(state, rentFigure(state, ctx, id))
    : rentOf(state, rentFigure(state, ctx, id));
/** What a home sells for today. Without a listing, an ordinary starter home. */
export const homePrice = (state: GameState, ctx: Ctx, home?: Home): Cents =>
  Math.round(rentOf(state, cityOf(state, ctx.data).housing.homePrice) * (home?.priceShare ?? 1));
export const homeDef = (ctx: Ctx, id: string | null): Home | undefined =>
  ctx.data.homes.find((home) => home.id === id);

const CLOSING_SHARE = 0.03;
export interface HomeOffer {
  price: Cents;
  /** Down payment plus closing costs. */
  upFront: Cents;
  principal: Cents;
  /** Mortgage payment per month. */
  payment: Cents;
  upkeep: Cents;
}
export function homeOffer(state: GameState, ctx: Ctx, home: Home, down: DownPayment): HomeOffer {
  const price = homePrice(state, ctx, home);
  const principal = Math.round(price * (1 - down / 100));
  return {
    price,
    principal,
    upFront: Math.round(price * (down / 100 + CLOSING_SHARE)),
    payment: mortgagePayment(principal, ctx.data.national.credit.mortgageRate.value),
    upkeep: Math.round(price * ctx.data.balance.housing.homeUpkeepShare * home.upkeep),
  };
}
function buyCheck(state: GameState, ctx: Ctx, home: Home, down: DownPayment): Check {
  const { housing: tuning } = ctx.data.balance;
  const { player, finance } = state;
  const { upFront, payment, upkeep } = homeOffer(state, ctx, home, down);
  if (player.housing.id === 'owned') return block('Sell your home first', 2, upFront);
  if (player.place !== 'realty') return block('Go to Homes for sale', 2, upFront);
  const hour = hourOfDay(state.hour);
  if (hour < 9 || hour >= 18) return block('The agent is in 9 am to 6 pm', 2, upFront);
  if (!player.items.includes('id_card')) return block('The lender asks for ID', 2, upFront);
  // A smaller down payment is a bigger risk, so the lender wants better credit.
  const score = (tuning.minCredit.owned ?? 0) + (down === 5 ? 40 : down === 20 ? -20 : 0);
  if (finance.credit < score) {
    return block(`Needs credit of ${score}. Yours is ${Math.round(finance.credit)}`, 2, upFront);
  }
  const needed = Math.round((payment + upkeep) * tuning.incomeMultiple);
  const income = provenIncome(state, ctx.data);
  // A year of payments in the bank also convinces a lender.
  if (income < needed && liquid(state) - upFront < (payment + upkeep) * 12) {
    return block(
      `Needs proof of ${formatMoney(needed)} a month. You can show ${formatMoney(income)}`,
      2,
      upFront,
    );
  }
  return payable(state, 2, upFront);
}

const hasVoucher = (state: GameState): boolean => (state.events.flags['vouch'] ?? 0) > 0;

/** Moving-in cost: first payment plus deposit. */
export function moveInCost(state: GameState, ctx: Ctx, id: HousingId): Cents {
  if (!isRented(id)) return 0;
  const rent = askingRent(state, ctx, id);
  if (id === 'motel') return rent;
  // Roommates ask for half of what a landlord does.
  const months = ctx.data.balance.housing.depositMonths * (id === 'shared_room' ? 0.5 : 1);
  return Math.round(rent * (1 + months));
}

function mortgagePayment(principal: Cents, apr: number): Cents {
  const monthly = apr / 100 / 12;
  return Math.round((principal * monthly) / (1 - Math.pow(1 + monthly, -360)));
}

function rentCheck(state: GameState, ctx: Ctx, id: HousingId): Check {
  const { housing: tuning } = ctx.data.balance;
  const { player, finance } = state;
  const cost = moveInCost(state, ctx, id);
  if (player.housing.id === id) return block('You live here', 1, cost);
  if (player.housing.id === 'owned') return block('Sell your home first', 2, cost);
  if (id === 'motel') {
    if (player.place !== 'motel') return block('Go to the motel', 0, cost);
    return payable(state, 0, cost);
  }
  if (!isRented(id)) return block('Not for rent');
  if (player.place !== 'apartments') return block('Go to the apartments', 2, cost);
  const hour = hourOfDay(state.hour);
  if (hour < 9 || hour >= 18) return block('Viewings are 9 am to 6 pm', 2, cost);
  if (!player.items.includes('id_card')) return block('The application asks for ID', 2, cost);

  const vouched = hasVoucher(state);
  const score = tuning.minCredit[id] ?? 0;
  if (finance.credit < score && !vouched) {
    return block(`Needs credit of ${score}, or someone to vouch for you`, 2, cost);
  }
  const payment = askingRent(state, ctx, id);
  const multiple = id === 'shared_room' ? 1.3 : tuning.incomeMultiple;
  const income = provenIncome(state, ctx.data);
  const wellSaved = liquid(state) >= payment * 8;
  if (income < payment * multiple && !vouched && !wellSaved) {
    return block(
      `Needs proof of ${formatMoney(Math.round(payment * multiple))} a month. You can show ${formatMoney(income)}`,
      2,
      cost,
    );
  }
  return payable(state, 2, cost);
}

function negotiateCheck(state: GameState): Check {
  const { housing } = state.player;
  if (housing.owed <= 0) return block('You are not behind on rent', 1);
  if (state.player.lastDone['negotiated'] !== undefined) {
    const days = state.hour / HOURS_PER_DAY - state.player.lastDone['negotiated'];
    if (days < 60) return block('You already asked. Pay what you promised', 1);
  }
  if (state.player.place !== 'apartments') return block('Go to the apartments', 1);
  return allow(1);
}

function check(state: GameState, action: Action, ctx: Ctx): Check | null {
  const { housing } = state.player;
  switch (action.type) {
    case 'buy_home': {
      const home = homeDef(ctx, action.home);
      if (!home || !DOWN_PAYMENTS.includes(action.down)) return block('Not for sale');
      return buyCheck(state, ctx, home, action.down);
    }
    case 'shelter_bed': {
      const { shelterFirstHour, shelterLastHour } = ctx.data.balance.housing;
      const hour = hourOfDay(state.hour);
      if (housingRank(housing.id) > 1) return block('Beds are for people without one', 1);
      if (state.player.place !== 'shelter') return block('Go to the shelter', 1);
      if (state.player.hasShelterBed) return block('You have a bed tonight', 1);
      if (state.player.law.carrying) return block('No weapons inside. Sell the gun first', 1);
      if (state.player.lastDone['shelter_refused'] === Math.floor(state.hour / 24)) {
        return block('Full tonight. They already told you', 1);
      }
      if (holdsBed(state) && (hour > shelterLastHour || hour < 2)) return allow(1);
      if (hour < shelterFirstHour || hour > shelterLastHour) {
        const hours = `Check-in is ${shelterFirstHour - 12} to ${shelterLastHour - 12} pm`;
        return block(
          state.player.job && !holdsBed(state)
            ? `${hours}. Dolores holds a bed for workers she trusts`
            : hours,
          1,
        );
      }
      return allow(1);
    }
    case 'rent':
      return rentCheck(state, ctx, action.housing);
    case 'move_out':
      return housingRank(housing.id) >= 2 ? allow(1) : block('You have no home to leave');
    case 'pay_rent': {
      if (housing.owed <= 0) return block('Rent is paid up');
      return ctx.funds() > 0
        ? allow(0, Math.min(housing.owed, ctx.funds()))
        : block('Not enough money', 0, housing.owed);
    }
    case 'negotiate_rent':
      return negotiateCheck(state);
    default:
      return null;
  }
}
export const checkHousingAction = check;

/** Leaving with rent unpaid follows the player, whether or not the deputies came. */
function leaveOwing(state: GameState, ctx: Ctx): void {
  const { housing } = state.player;
  if (housing.owed <= housing.deposit || housing.id === 'owned') return;
  const { credit } = ctx.data.balance;
  const filed = housing.eviction?.stage === 'court';
  ctx.changeCredit(filed ? credit.eviction : credit.missed * 2, 'Left owing rent');
  ctx.remember('gus', { kind: filed ? 'evicted' : 'rent_late', weight: -0.55 });
  ctx.moment(`Left ${housingName(housing.id)} still owing ${formatMoney(housing.owed)}.`, 48);
}

function evict(state: GameState, ctx: Ctx, reason: string): void {
  state.events.flags['evictions'] = (state.events.flags['evictions'] ?? 0) + 1;
  const old = state.player.housing;
  ctx.changeCredit(ctx.data.balance.credit.eviction, 'Eviction');
  ctx.moment(`Evicted from ${housingName(old.id)}.`, 75);
  if (old.id === 'owned') giveUpHome(state, ctx, 0.8, 'Left over from the forced sale');
  else ctx.setHousing('street');
  if (state.player.activity?.type === 'sleep' && state.player.activity.ref === 'home') {
    state.player.activity = null;
  }
  ctx.changeNeed('calm', -25, 'Evicted');
  ctx.remember('gus', { kind: 'evicted', weight: -0.6 });
  ctx.notice('bad', reason);
  ctx.crisis('you were evicted');
}

/** Charges a due payment. The partner's share comes off before the player pays. */
function collectRent(state: GameState, ctx: Ctx): void {
  const { housing } = state.player;
  const { housing: tuning } = ctx.data.balance;
  if (state.hour >= housing.leaseEndsHour && isRented(housing.id)) {
    const next = askingRent(state, ctx, housing.id);
    if (next !== housing.rent && housing.id !== 'motel') {
      const change = next - housing.rent;
      if (Math.abs(change) >= 500) {
        ctx.notice(
          change > 0 ? 'bad' : 'good',
          `Lease renewed. Rent went ${change > 0 ? 'up' : 'down'} ${formatMoney(Math.abs(change))} to ${formatMoney(next)}.`,
        );
      }
    }
    housing.rent = next;
    housing.leaseEndsHour = state.hour + LEASE_DAYS[housing.id] * HOURS_PER_DAY;
  }
  housing.nextDueHour += housing.periodDays * HOURS_PER_DAY;
  const share =
    housing.partnerShares && partnerOf(state) !== null
      ? Math.round(housing.rent * tuning.partnerRentShare)
      : 0;
  const due = housing.rent - share;
  const label =
    housing.id === 'motel' ? 'Motel week' : housing.id === 'owned' ? 'Mortgage and upkeep' : 'Rent';
  if (ctx.funds() + (housing.id === 'motel' ? 0 : state.finance.savings) >= due + housing.owed) {
    ctx.changeMoney(-(due + housing.owed), share > 0 ? `${label} (your share)` : label);
    housing.owed = 0;
    if (housing.eviction) {
      housing.eviction = null;
      ctx.notice('good', 'Rent caught up. The eviction is off.');
    }
    if (housing.id !== 'motel') ctx.changeCredit(ctx.data.balance.credit.onTime, 'Rent on time');
    return;
  }
  if (housing.id === 'motel') {
    ctx.moment('Locked out of the motel over one unpaid week.', 40);
    ctx.setHousing('street');
    ctx.notice('bad', "You couldn't pay for another week. The motel changed the key code.");
    ctx.crisis('the motel locked you out');
    return;
  }
  const lateFee = Math.round(due * tuning.lateFeeShare);
  housing.owed += due + lateFee;
  ctx.changeCredit(ctx.data.balance.credit.missed, 'Missed rent');
  ctx.remember('gus', { kind: 'rent_late', weight: -0.3 });
  ctx.notice('bad', `Rent is late. You owe ${formatMoney(housing.owed)}, late fee included.`);
  ctx.crisis('you missed rent');
  if (!housing.eviction) {
    housing.eviction = {
      stage: 'notice',
      nextHour: state.hour + (tuning.lateGraceDays + tuning.noticeDays) * HOURS_PER_DAY,
      owed: housing.owed,
    };
  }
}

export const housingSystem: GameSystem = {
  id: 'housing',

  onHour(state, ctx) {
    const { housing } = state.player;
    if (housing.periodDays > 0 && state.hour >= housing.nextDueHour) {
      collectRent(state, ctx);
      return;
    }
    const { eviction } = housing;
    if (eviction && state.hour >= eviction.nextHour) {
      if (eviction.stage === 'notice') {
        eviction.stage = 'court';
        eviction.nextHour = state.hour + ctx.data.balance.housing.courtDays * HOURS_PER_DAY;
        ctx.notice(
          'bad',
          `The eviction is filed. You have ${ctx.data.balance.housing.courtDays} days until removal unless you pay ${formatMoney(housing.owed)}.`,
        );
        ctx.crisis('eviction filed');
      } else {
        evict(state, ctx, 'The deputies were polite about it. Your things are on the curb.');
      }
    }
  },

  onDay(state, ctx) {
    const { housing } = state.player;
    const { flags } = state.events;
    if ((flags['held_bed'] ?? 0) > 0) flags['held_bed']!--;
    if (housing.id !== 'couch') return;
    const host = housing.hostNpc === null ? null : (state.npcs[housing.hostNpc] ?? null);
    const name =
      ctx.data.npcs.find((n) => n.id === housing.hostNpc)?.name.split(' ')[0] ?? 'Your host';
    if (host) ctx.changeRelationship(housing.hostNpc!, { affection: -0.25, mood: -0.3 });
    const left = Math.ceil((housing.leaseEndsHour - state.hour) / HOURS_PER_DAY);
    if (left === 5) {
      ctx.notice('info', `${name} mentions, kindly, that the couch is needed back in five days.`);
    }
    if (left <= 0 || !host || host.gone || host.affection < 12) {
      ctx.setHousing('street');
      ctx.notice('bad', `${name} needs the couch back. You pack in four minutes.`);
      ctx.crisis('you lost the couch');
    }
  },

  onMonth(state, ctx) {
    const { housing } = state.player;
    if (housing.id === 'owned') {
      housing.homeValue = homePrice(state, ctx, homeDef(ctx, housing.homeId));
    }
    if (housingRank(housing.id) >= 2) {
      ctx.changeMoney(-monthlyBills(state, ctx.data), 'Utilities, insurance and basics');
    }
  },

  onActivityEnd(state, activity, ctx) {
    if (activity.type !== 'errand') return;
    if (activity.ref === 'shelter_bed') {
      const odds = Number(state.player.lastDone['shelter_odds'] ?? 0);
      if (ctx.rng.chance(odds)) {
        if (state.player.housing.id === 'street') ctx.setHousing('shelter');
        state.player.hasShelterBed = true;
        ctx.notice('good', 'You got a bed for tonight.');
        const dolores = state.npcs['dolores'];
        if (dolores) dolores.met = true;
      } else {
        state.player.lastDone['shelter_refused'] = Math.floor((state.hour - 1) / 24);
        if (state.player.housing.id === 'shelter') ctx.setHousing('street');
        ctx.notice('bad', 'No beds left tonight. Earlier is better.');
      }
    }
  },

  getActions(state, ctx) {
    const options: ActionOption[] = [];
    const { housing, place } = state.player;
    const add = (
      action: Action,
      label: string,
      group: ActionOption['group'],
      hint?: string,
    ): void => {
      options.push(option(action, label, group, check(state, action, ctx)!, hint));
    };
    if (place === 'shelter' && housingRank(housing.id) <= 1) {
      const odds = Math.round(shelterChance(state, ctx) * 100);
      add(
        { type: 'shelter_bed' },
        'Check in for a bed',
        'place',
        `About ${odds}% chance right now. Falls every hour.`,
      );
    }
    if (place === 'motel') {
      add(
        { type: 'rent', housing: 'motel' },
        'Rent a motel room by the week',
        'place',
        'No questions, no kitchen, no refunds.',
      );
    }
    if (place === 'apartments') {
      for (const [id, label, hint] of [
        [
          'shared_room',
          'Rent a room in a shared apartment',
          'Kitchen, bathroom, three opinions about dishes.',
        ],
        ['studio', 'Rent a studio', 'Your own door. One-year lease.'],
        ['one_bedroom', 'Rent a one-bedroom', 'Room to breathe. One-year lease.'],
      ] as const) {
        const cost = askingRent(state, ctx, id);
        const bills = monthlyBills(state, ctx.data, id);
        add(
          { type: 'rent', housing: id },
          `${label} (${formatMoney(cost)} a month)`,
          'place',
          `${hint} Utilities and basics add about ${formatMoney(bills)} a month.`,
        );
      }
      if (housing.owed > 0)
        add(
          { type: 'negotiate_rent' },
          'Ask Gus for more time',
          'place',
          'Works better if he trusts you.',
        );
    }
    if (place === 'realty') {
      for (const home of ctx.data.homes) {
        for (const down of DOWN_PAYMENTS) {
          const { price, payment, upkeep } = homeOffer(state, ctx, home, down);
          add(
            { type: 'buy_home', home: home.id, down },
            `${home.name} (${formatMoney(price)}), ${down}% down`,
            'place',
            `${home.blurb} Then ${formatMoney(payment)} a month for 30 years, and ${formatMoney(upkeep)} upkeep.`,
          );
        }
      }
    }
    if (housing.owed > 0) add({ type: 'pay_rent' }, 'Pay the rent you owe', 'money');
    if (housingRank(housing.id) >= 2)
      add({ type: 'move_out' }, 'Move out', 'meta', 'Ends your housing right away.');
    return options;
  },

  handleAction(state, action, ctx) {
    const result = check(state, action, ctx);
    if (!result) return false;
    if (result.blocked !== null) return true;
    const { player } = state;
    switch (action.type) {
      case 'shelter_bed':
        player.lastDone['shelter_odds'] = shelterChance(state, ctx);
        ctx.startActivity({
          type: 'errand',
          ref: 'shelter_bed',
          label: 'In the check-in line',
          hoursLeft: 1,
        });
        break;
      case 'buy_home': {
        const home = homeDef(ctx, action.home)!;
        const { price, principal, payment, upkeep } = homeOffer(state, ctx, home, action.down);
        leaveOwing(state, ctx);
        ctx.changeMoney(-result.cost, 'Down payment and closing costs');
        ctx.setHousing('owned', {
          rent: upkeep,
          periodDays: 30,
          nextDueHour: state.hour + 30 * HOURS_PER_DAY,
          leaseEndsHour: Number.MAX_SAFE_INTEGER,
          homeValue: price,
          homeId: home.id,
          partnerShares: partnerOf(state) !== null,
        });
        ctx.addDebt('mortgage', principal, 'Mortgage');
        const mortgage = state.finance.debts.find((d) => d.kind === 'mortgage');
        if (mortgage) mortgage.minPayment = payment;
        ctx.moment(`Bought the ${home.name}. The bank owns most of it, but still.`, 80);
        ctx.notice('good', `The ${home.name} is yours, and the bank's.`);
        ctx.startActivity({
          type: 'errand',
          ref: 'moving',
          label: 'Moving in',
          hoursLeft: result.hours,
        });
        break;
      }
      case 'rent': {
        const id = action.housing;
        const wasLow = housingRank(player.housing.id) < 3;
        leaveOwing(state, ctx);
        if (isRented(id)) {
          const rent = askingRent(state, ctx, id);
          ctx.changeMoney(-rent, id === 'motel' ? 'Motel week' : 'First month of rent');
          const deposit = result.cost - rent;
          ctx.changeMoney(-deposit, 'Security deposit');
          const periodDays = id === 'motel' ? 7 : 30;
          ctx.setHousing(id, {
            rent,
            deposit,
            periodDays,
            nextDueHour: state.hour + periodDays * HOURS_PER_DAY,
            leaseEndsHour: state.hour + LEASE_DAYS[id] * HOURS_PER_DAY,
            partnerShares: id !== 'shared_room' && partnerOf(state) !== null,
          });
          if (id !== 'motel') {
            state.events.flags['vouch'] = 0;
            const gus = state.npcs['gus'];
            if (gus) gus.met = true;
            ctx.moment(
              wasLow
                ? `Got the keys to ${housingName(id)}, off the street.`
                : `Moved into ${housingName(id)}.`,
              id === 'shared_room' ? 48 : 58,
            );
          }
          ctx.notice('good', `You live in ${housingName(id)} now.`);
        }
        if (result.hours > 0) {
          ctx.startActivity({
            type: 'errand',
            ref: 'moving',
            label: 'Moving in',
            hoursLeft: result.hours,
          });
        }
        break;
      }
      case 'move_out':
        leaveOwing(state, ctx);
        if (player.housing.id === 'owned') {
          // Selling costs six percent.
          giveUpHome(state, ctx, 0.94, 'Sold the home');
        } else ctx.setHousing('street');
        ctx.crisis('you moved out');
        break;
      case 'pay_rent': {
        const { housing } = player;
        ctx.changeMoney(-result.cost, 'Back rent');
        housing.owed -= result.cost;
        if (housing.owed <= 0 && housing.eviction) {
          housing.eviction = null;
          ctx.notice('good', 'Rent caught up. The eviction is off.');
          ctx.moment('Paid the back rent just before the eviction went through.', 50);
        }
        break;
      }
      case 'negotiate_rent': {
        const gus = state.npcs['gus'];
        player.lastDone['negotiated'] = Math.floor(state.hour / HOURS_PER_DAY);
        const odds = 0.35 + ((gus?.trust ?? 30) - 30) / 100 + player.skills.people / 250;
        if (ctx.rng.chance(odds)) {
          if (player.housing.eviction) player.housing.eviction.nextHour += 21 * HOURS_PER_DAY;
          ctx.notice('good', 'Gus sighs for a long time and gives you three more weeks.');
        } else {
          ctx.notice('bad', 'Gus says he has heard this one. The date stands.');
        }
        ctx.startActivity({
          type: 'errand',
          ref: 'negotiate',
          label: 'Talking to Gus',
          hoursLeft: 1,
        });
        break;
      }
    }
    return true;
  },
};
