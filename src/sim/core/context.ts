import type { GameData } from '../../data/schemas/index.ts';
import { NEED_LOSS } from './types.ts';
import { heldJobs } from '../work/jobs.ts';
import { HOURS_PER_DAY } from './clock.ts';
import { cityOf, priceOf, rentOf } from './prices.ts';
import { createRng } from './rng.ts';
import { housingRank } from './status.ts';
import type { GameState, NeedId, SimContext } from './types.ts';

export type Ctx = SimContext<GameData>;

const clamp = (value: number, min: number, max: number): number =>
  value < min ? min : value > max ? max : value;

const HOUSING_NAMES = {
  street: 'the street',
  shelter: 'the shelter',
  couch: "a friend's couch",
  motel: 'the motel',
  shared_room: 'a shared room',
  studio: 'your own studio',
  one_bedroom: 'a one-bedroom apartment',
  owned: 'a home you own',
} as const;
export const housingName = (id: keyof typeof HOUSING_NAMES): string => HOUSING_NAMES[id];

/** The only ways one system may change another system's part of the state. */
export function createContext(state: GameState, data: GameData): Ctx {
  const { player, finance, events } = state;

  const record = (amount: number, reason: string): void => {
    finance.ledger.push({
      hour: state.hour,
      amount,
      reason,
      balance: finance.cash + finance.bank + finance.savings,
    });
  };

  const ctx: Ctx = {
    rng: createRng(state),
    data,

    funds: () => finance.cash + finance.bank,

    changeMoney(amount, reason) {
      amount = Math.round(amount);
      if (amount === 0) return;
      if (amount > 0) {
        if (finance.hasBank) finance.bank += amount;
        else finance.cash += amount;
      } else {
        let due = -amount;
        const fromCash = Math.min(finance.cash, due);
        finance.cash -= fromCash;
        due -= fromCash;
        const fromBank = Math.min(finance.bank, due);
        finance.bank -= fromBank;
        due -= fromBank;
        const fromSavings = Math.min(finance.savings, due);
        finance.savings -= fromSavings;
        due -= fromSavings;
        if (due > 0) {
          amount += due;
          ctx.addDebt('bill', due, `Unpaid: ${reason}`);
        }
      }
      if (amount !== 0) record(amount, reason);
    },

    addDebt(kind, amount, label) {
      amount = Math.round(amount);
      if (amount <= 0) return;
      const { credit } = data.national;
      const apr =
        kind === 'credit_card'
          ? credit.creditCardApr.value
          : kind === 'personal'
            ? credit.personalLoanApr.value
            : kind === 'mortgage'
              ? credit.mortgageRate.value
              : kind === 'store'
                ? data.balance.empire.loanApr
                : 0;
      const minimum = (balance: number): number =>
        kind === 'payday' || kind === 'mortgage' || kind === 'store'
          ? balance
          : Math.min(balance, Math.max(2500, Math.round(balance * 0.04)));
      const same = finance.debts.find((d) => d.kind === kind);
      if (same && kind !== 'mortgage' && kind !== 'store') {
        same.balance += amount;
        same.minPayment = minimum(same.balance);
        return;
      }
      finance.debts.push({
        id: finance.nextDebtId++,
        kind,
        balance: amount,
        apr,
        minPayment: minimum(amount),
        nextDueHour: state.hour + (kind === 'payday' ? 14 : 30) * HOURS_PER_DAY,
        missed: 0,
        label,
      });
    },

    changeCredit(amount) {
      finance.credit = clamp(finance.credit + amount, 300, 850);
    },

    changeNeed(need, amount, reason) {
      const before = player.needs[need];
      // Only losses depend on the difficulty. Meals and rest give the same on every setting.
      const scaled = amount < 0 ? amount * NEED_LOSS[state.difficulty ?? 'normal'] : amount;
      const after = clamp(before + scaled, 0, 100);
      if (after === before) return;
      player.needs[need] = after;
      const reasons = state.reasons.today[need];
      reasons[reason] = (reasons[reason] ?? 0) + after - before;
    },

    changeSkill(skill, amount) {
      const now = player.skills[skill];
      // The better you are, the slower you improve.
      const step =
        amount > 0 ? amount * (1 - (now / 100) * data.balance.work.skillDiminish) : amount;
      player.skills[skill] = clamp(now + step, 0, 100);
    },

    changeRelationship(npcId, change) {
      const npc = state.npcs[npcId];
      if (!npc) return;
      if (change.trust) npc.trust = clamp(npc.trust + change.trust, 0, 100);
      if (change.affection) npc.affection = clamp(npc.affection + change.affection, 0, 100);
      if (change.respect) npc.respect = clamp(npc.respect + change.respect, 0, 100);
      if (change.mood) npc.mood = clamp(npc.mood + change.mood, 0, 100);
    },

    remember(npcId, memory) {
      const npc = state.npcs[npcId];
      if (!npc) return;
      npc.met = true;
      npc.memories.push({
        kind: memory.kind,
        hour: state.hour,
        weight: clamp(memory.weight, -1, 1),
        floor: memory.floor ?? (Math.abs(memory.weight) >= 0.6 ? 0.5 : 0),
        source: 'direct',
        fromNpc: null,
        detail: memory.detail ?? '',
      });
    },

    scheduleEvent(eventId, atHour, npc = null) {
      events.scheduled.push({ eventId, atHour, npc });
    },

    giveItem(item) {
      if (!player.items.includes(item)) player.items.push(item);
    },
    takeItem(item) {
      const index = player.items.indexOf(item);
      if (index >= 0) player.items.splice(index, 1);
    },

    setHousing(id, options = {}) {
      const old = player.housing;
      if (old.deposit > 0) {
        const kept = Math.min(old.deposit, old.owed);
        const refund = old.deposit - kept;
        old.owed -= kept;
        old.deposit = 0;
        if (refund > 0) ctx.changeMoney(refund, 'Deposit returned');
      }
      if (old.owed > 0) ctx.addDebt('bill', old.owed, 'Rent still owed');
      if (housingRank(id) < 4) player.mealsAtHome = 0;
      player.hasShelterBed = false;
      player.housing = {
        id,
        sinceHour: state.hour,
        rent: 0,
        periodDays: 0,
        nextDueHour: 0,
        leaseEndsHour: 0,
        owed: 0,
        deposit: 0,
        eviction: null,
        hostNpc: null,
        partnerShares: false,
        homeValue: 0,
        homeId: null,
        ...options,
      };
    },

    loseJob(reason, which) {
      const job = which ?? player.job;
      if (!job) return;
      const title = data.jobs.find((j) => j.id === job.id)?.title ?? 'job';
      if (job.unpaidGross > 0) {
        // The final check is paid out at once, with a flat share held back for tax.
        ctx.changeMoney(Math.round(job.unpaidGross * 0.88), 'Final paycheck');
      }
      const rest = heldJobs(player).filter((held) => held !== job);
      player.job = rest.shift() ?? null;
      player.otherJobs = rest;
      if (player.activity?.type === 'work' && player.activity.ref.endsWith(job.id)) {
        player.activity = null;
      }
      ctx.notice('bad', reason);
      ctx.moment(`Lost the ${title} job. ${reason}`, 45);
      ctx.crisis(reason);
    },

    hospitalize(reason) {
      const { hospital } = data.balance;
      const last = player.collapses[player.collapses.length - 1];
      const again =
        last !== undefined && state.hour - last <= hospital.secondCollapseDays * HOURS_PER_DAY;
      player.collapses.push(state.hour);
      player.place = 'clinic';
      player.activity = null;
      ctx.changeNeed('health', 45, 'Hospital care');
      ctx.addDebt(
        'medical',
        priceOf(state, cityOf(state, data).healthcare.hospitalVisit) * hospital.billShare,
        'Hospital bill',
      );
      ctx.moment(`Collapsed and woke up in the hospital. ${reason}`, 60);
      if (again) {
        events.flags['final_collapse'] = 1;
        return;
      }
      ctx.notice('bad', `You collapsed. ${reason} Three days in the hospital, and a bill.`);
      ctx.crisis('You collapsed');
      if (player.job && ctx.rng.chance(hospital.jobLossChance)) {
        ctx.loseJob('They replaced you while you were in the hospital.');
      }
      ctx.startActivity({
        type: 'sleep',
        ref: 'hospital',
        label: 'In the hospital',
        hoursLeft: hospital.hours,
      });
    },

    crisis(reason) {
      player.skip = null;
      if (state.mode === 'day') return;
      state.mode = 'day';
      ctx.notice('info', `Back to day by day: ${reason}`);
    },

    notice(tone, text) {
      events.notices.push({ hour: state.hour, tone, text });
      if (events.notices.length > 40) events.notices.shift();
    },

    moment(text, weight) {
      events.moments.push({ hour: state.hour, text, weight });
      if (events.moments.length > 60) {
        // Keep the ones that matter most, in the order they happened.
        const weakest = events.moments.reduce(
          (low, m, i, all) => (m.weight < all[low]!.weight ? i : low),
          0,
        );
        events.moments.splice(weakest, 1);
      }
    },

    startActivity(activity) {
      player.activity = { ...activity, hoursTotal: activity.hoursLeft };
      // Errands and talks can happen in the street. Everything else is done somewhere.
      if (!['errand', 'social', 'wait'].includes(activity.type)) player.outside = false;
    },
  };
  return ctx;
}

export const emptyReasons = (): Record<NeedId, Record<string, number>> => ({
  food: {},
  sleep: {},
  health: {},
  hygiene: {},
  calm: {},
});

export { clamp, rentOf };
