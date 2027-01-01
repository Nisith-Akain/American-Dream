import { HOURS_PER_DAY, dayOf, hourOfDay, weekdayOf } from '../core/clock.ts';
import { clamp, type Ctx } from '../core/context.ts';
import type { GameSystem } from '../core/engine.ts';
import { allow, block, option, payable, type Check } from '../core/options.ts';
import { cityOf, formatMoney, toCents } from '../core/prices.ts';
import type { Action, ActionOption, BusinessKind, Cents, GameState } from '../core/types.ts';
import { strainPerHour } from './workSystem.ts';

export const BUSINESS_NAMES: Record<BusinessKind, string> = {
  food_cart: 'food cart',
  cleaning: 'cleaning company',
  repair_shop: 'repair shop',
};
const KINDS = Object.keys(BUSINESS_NAMES) as BusinessKind[];
const STRAIN = { sleep: -1.1, food: -0.5, hygiene: -1.6, calm: -0.9, health: 0 };

/** Local spending power compared with a mid-priced city, so carts earn more where wages are high. */
const localScale = (state: GameState, ctx: Ctx): number =>
  cityOf(state, ctx.data).wages.dishwasher.value / 17.2;

/** Takings per hour before costs, at today's demand. */
export function revenuePerHour(
  state: GameState,
  ctx: Ctx,
  kind: BusinessKind,
  reputation: number,
): Cents {
  const tuning = ctx.data.balance.business[kind];
  const skill = 0.75 + state.player.skills[tuning.skill] / 200;
  return toCents(
    tuning.revenuePerHour *
      localScale(state, ctx) *
      state.economy.priceIndex *
      ctx.data.balance.businessDemand[state.economy.phase] *
      (0.5 + reputation / 110) *
      skill,
  );
}

function check(state: GameState, action: Action, ctx: Ctx): Check | null {
  const { player } = state;
  switch (action.type) {
    case 'start_business': {
      const tuning = ctx.data.balance.business[action.kind];
      const cost = toCents(tuning.startup * state.economy.priceIndex);
      if (player.business) return block('One business at a time', 4, cost);
      if (player.place !== 'bank') return block('Go to the bank to register', 4, cost);
      if (!player.items.includes('id_card') || !player.items.includes('phone')) {
        return block('Needs an ID and a phone', 4, cost);
      }
      if (player.skills[tuning.skill] < tuning.minSkill) {
        return block(`Needs ${tuning.minSkill} ${tuning.skill} skill`, 4, cost);
      }
      return payable(state, 4, cost);
    }
    case 'run_business': {
      if (!player.business) return block('You have no business', 8);
      const hour = hourOfDay(state.hour);
      if (player.lastDone['business'] === dayOf(state.hour)) return block('Closed for today', 8);
      if (hour < 7 || hour > 17) return block('Open up between 7 am and 5 pm', 4);
      return allow(hour > 13 ? 4 : 8);
    }
    case 'hire': {
      if (!player.business) return block('You have no business', 1);
      if (player.business.employeeNpc !== null) return block('You can afford one employee', 1);
      const npc = state.npcs[action.npc];
      if (!npc || npc.gone || !npc.met) return block('Not available', 1);
      if (!ctx.data.npcs.find((n) => n.id === action.npc)?.canHire) {
        return block('They have their own work', 1);
      }
      if (npc.trust < 45) return block('They would need to trust you more', 1);
      return allow(1);
    }
    case 'close_business':
      return player.business ? allow() : block('You have no business');
    default:
      return null;
  }
}
export const checkBusinessAction = check;

function close(state: GameState, ctx: Ctx, failed: boolean): void {
  const { business } = state.player;
  if (!business) return;
  const name = BUSINESS_NAMES[business.kind];
  const back = Math.round(business.invested * (failed ? 0.2 : 0.4));
  if (business.employeeNpc !== null) {
    ctx.remember(business.employeeNpc, { kind: 'fired', weight: -0.35 });
    const npc = state.npcs[business.employeeNpc];
    if (npc) npc.employed = false;
  }
  if (state.player.activity?.type === 'business') state.player.activity = null;
  state.player.business = null;
  ctx.changeMoney(back, `Sold off the ${name}`);
  ctx.notice(
    failed ? 'bad' : 'info',
    `The ${name} is closed. You got ${formatMoney(back)} for what was left.`,
  );
  if (failed) ctx.moment(`The ${name} went under.`, 62);
  if (!state.player.job) ctx.crisis('your business closed');
}

export const businessSystem: GameSystem = {
  id: 'business',

  onHour(state, ctx) {
    const { activity, business } = state.player;
    if (activity?.type !== 'business' || !business) return;
    strainPerHour(ctx, STRAIN, 'Running the business');
    const tuning = ctx.data.balance.business[business.kind];
    const takings = revenuePerHour(state, ctx, business.kind, business.reputation);
    business.weekRevenue += Math.round(takings * (1 - tuning.costShare));
    business.weekHours++;
  },

  onActivityEnd(state, activity, ctx) {
    const { business } = state.player;
    if (activity.type !== 'business' || !business) return;
    const { skill } = ctx.data.balance.business[business.kind];
    const { needs, skills } = state.player;
    const quality = 40 + skills[skill] * 0.5 + (needs.calm < 25 || needs.sleep < 20 ? -25 : 0);
    business.reputation = clamp(
      business.reputation + (quality - business.reputation) * 0.025,
      0,
      100,
    );
    ctx.changeSkill(skill, 0.2);
    ctx.changeSkill('people', 0.15);
  },

  /** Weekly books: takings and the employee's work, minus wages and fixed costs. */
  onDay(state, ctx) {
    const { business } = state.player;
    if (!business || weekdayOf(state.hour) !== 0) return;
    const tuning = ctx.data.balance.business[business.kind];
    const { employeeHours, employeeWageShare, businessFailWeeks } = ctx.data.balance;
    // Some weeks the phone rings, some weeks it doesn't.
    const [low, high] = ctx.data.balance.businessLuck;
    let profit = Math.round(business.weekRevenue * ctx.rng.range(low, high));
    if (business.employeeNpc !== null) {
      const net =
        revenuePerHour(state, ctx, business.kind, business.reputation) * (1 - tuning.costShare);
      const wage =
        cityOf(state, ctx.data).wages.dishwasher.value *
        state.economy.wageIndex *
        employeeWageShare;
      profit += Math.round((net - toCents(wage)) * employeeHours);
      ctx.changeRelationship(business.employeeNpc, { respect: 0.3, trust: 0.2 });
      const npc = state.npcs[business.employeeNpc];
      if (npc) npc.lastContactHour = state.hour;
    }
    profit -= toCents(tuning.fixedPerWeek * state.economy.priceIndex);
    // Self-employment tax and income tax, as a flat share of any profit.
    const tax = profit > 0 ? Math.round(profit * 0.2) : 0;
    state.finance.taxesPaid += tax;
    ctx.changeMoney(
      profit - tax,
      `${BUSINESS_NAMES[business.kind]} week`.replace(/^./, (c) => c.toUpperCase()),
    );
    if (profit > 0) state.finance.incomeByDay[state.finance.incomeByDay.length - 1]! += profit;
    business.lastProfit = profit - tax;
    business.weekRevenue = 0;
    business.weekHours = 0;
    business.losingWeeks = profit < 0 ? business.losingWeeks + 1 : 0;
    if (business.losingWeeks >= businessFailWeeks) close(state, ctx, true);
    else if (business.losingWeeks === businessFailWeeks - 4) {
      ctx.notice(
        'bad',
        `The ${BUSINESS_NAMES[business.kind]} has lost money ${business.losingWeeks} weeks running. Four more and it folds.`,
      );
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
    if (player.business) {
      const name = BUSINESS_NAMES[player.business.kind];
      add(
        { type: 'run_business' },
        `Run your ${name}`,
        'life',
        `Last week: ${formatMoney(player.business.lastProfit)}.`,
      );
      if (player.business.employeeNpc === null) {
        for (const def of ctx.data.npcs) {
          if (def.canHire && state.npcs[def.id]!.met) {
            add(
              { type: 'hire', npc: def.id },
              `Hire ${def.name}`,
              'npc',
              'Works 25 hours a week for a fair wage.',
            );
          }
        }
      }
      add(
        { type: 'close_business' },
        `Close the ${name}`,
        'meta',
        'You get back 40% of what you put in.',
      );
    } else if (player.place === 'bank') {
      for (const kind of KINDS) {
        const tuning = ctx.data.balance.business[kind];
        const week = revenuePerHour(state, ctx, kind, 45) * 40 * (1 - tuning.costShare);
        const profit = Math.round(week - tuning.fixedPerWeek * 100 * state.economy.priceIndex);
        add(
          { type: 'start_business', kind },
          `Start a ${BUSINESS_NAMES[kind]}`,
          'place',
          `Maybe ${formatMoney(Math.round(profit / 1000) * 1000)} a week at 40 hours. Can fail.`,
        );
      }
    }
    return options;
  },

  handleAction(state, action, ctx) {
    const result = check(state, action, ctx);
    if (!result) return false;
    if (result.blocked !== null) return true;
    const { player } = state;
    switch (action.type) {
      case 'start_business':
        ctx.changeMoney(-result.cost, `Started a ${BUSINESS_NAMES[action.kind]}`);
        player.business = {
          kind: action.kind,
          startedHour: state.hour,
          reputation: 40 + ((state.npcs['walt']?.trust ?? 30) > 55 ? 8 : 0),
          employeeNpc: null,
          invested: result.cost,
          weekRevenue: 0,
          weekHours: 0,
          lastProfit: 0,
          losingWeeks: 0,
        };
        ctx.moment(`Opened a ${BUSINESS_NAMES[action.kind]}.`, 60);
        ctx.startActivity({
          type: 'errand',
          ref: 'permits',
          label: 'Filing permits',
          hoursLeft: result.hours,
        });
        break;
      case 'run_business':
        player.lastDone['business'] = dayOf(state.hour);
        player.place = ctx.data.balance.business[player.business!.kind].place;
        ctx.startActivity({
          type: 'business',
          ref: player.business!.kind,
          label: `Running the ${BUSINESS_NAMES[player.business!.kind]}`,
          hoursLeft: result.hours,
        });
        break;
      case 'hire':
        player.business!.employeeNpc = action.npc;
        state.npcs[action.npc]!.employed = true;
        // Being let go and taken back is not worth as much as the first offer.
        if (!state.npcs[action.npc]!.memories.some((m) => m.kind === 'hired')) {
          ctx.changeRelationship(action.npc, { trust: 8, respect: 8, mood: 15 });
        }
        ctx.remember(action.npc, { kind: 'hired', weight: 0.7, floor: 0.5 });
        ctx.notice('good', 'You have an employee now. Payroll is your problem.');
        break;
      case 'close_business':
        close(state, ctx, false);
        break;
    }
    return true;
  },
};

export const businessAgeDays = (state: GameState): number =>
  state.player.business ? (state.hour - state.player.business.startedHour) / HOURS_PER_DAY : 0;
