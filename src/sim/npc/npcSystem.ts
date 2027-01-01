import type { DialogueIntent, NpcDef } from '../../data/schemas/index.ts';
import { HOURS_PER_DAY, dayOf, hourOfDay, isWeekend } from '../core/clock.ts';
import { clamp, type Ctx } from '../core/context.ts';
import type { GameSystem } from '../core/engine.ts';
import { allHold } from '../core/facts.ts';
import { allow, block, option, payable, type Check } from '../core/options.ts';
import { cityOf, formatMoney, priceOf, toCents } from '../core/prices.ts';
import { getAway, police } from '../life/law.ts';
import { changeReputation, housingRank, partnerOf } from '../core/status.ts';
import type { ActionOption, GameState, PlaceId, TalkTopic } from '../core/types.ts';
import { daysSinceContact, decide, recentCouch } from './decisions.ts';
import { chooseLine, recall, say } from './dialogue.ts';
import { forgetWeakest, opinion, spreadGossip } from './memory.ts';

/** Where someone is at a given hour, or null when they are off the map. */
export function npcPlace(def: NpcDef, hour: number): PlaceId | null {
  const weekend = isWeekend(hour);
  const now = hourOfDay(hour);
  for (const slot of def.schedule) {
    if (slot.days !== 'all' && (slot.days === 'weekend') !== weekend) continue;
    if (now >= slot.from && now < slot.to) return slot.place;
  }
  return null;
}

export const npcsHere = (state: GameState, ctx: Ctx, place: PlaceId): NpcDef[] =>
  ctx.data.npcs.filter((def) => !state.npcs[def.id]!.gone && npcPlace(def, state.hour) === place);

const defOf = (ctx: Ctx, id: string): NpcDef | undefined => ctx.data.npcs.find((n) => n.id === id);
const firstName = (def: NpcDef): string => def.name.split(' ')[0]!;
const doneKey = (npcId: string, topic: string): string => `${topic}_${npcId}`;
const daysSince = (state: GameState, key: string): number =>
  dayOf(state.hour) - (state.player.lastDone[key] ?? -999);

const HELP_LABELS: Record<Exclude<NpcDef['help'], 'none'>, [string, string]> = {
  food: ['Ask for something to eat', 'Costs pride, not money.'],
  cash: ['Ask for a few dollars', 'A gift, not a loan. They will remember asking.'],
  work: ['Ask about work', 'A good word helps your next application.'],
  address: ['Ask for a mailing address', 'Some jobs need one on the form.'],
  vouch: ['Ask them to vouch for you', 'A landlord may accept it instead of credit.'],
  training: ['Ask them to teach you something', 'Two hours. Raises a skill.'],
};

const gave = (ctx: Ctx, odds: number): boolean => ctx.rng.chance(clamp(odds, 0.03, 0.97));

function check(state: GameState, ctx: Ctx, def: NpcDef, topic: TalkTopic): Check {
  const npc = state.npcs[def.id]!;
  const { player } = state;
  const city = cityOf(state, ctx.data);
  if (npc.gone) return block(`${firstName(def)} has moved away`);
  const livesWith = npc.romance === 'partner' && housingRank(player.housing.id) >= 3;
  const near = npcPlace(def, state.hour) === player.place;
  // Partners can always reach each other. Everyone else has to be here.
  if (!near && !(livesWith && ['chat', 'date', 'break_up'].includes(topic))) {
    return block(`${firstName(def)} isn't here`);
  }
  const onEdge = player.needs.calm < 18;
  switch (topic) {
    case 'chat':
      return daysSince(state, doneKey(def.id, 'chat')) < 1
        ? block('You talked today', 1)
        : allow(1);
    case 'help':
      if (def.help === 'none') return block('Not that kind of person', 1);
      if (daysSince(state, doneKey(def.id, 'help')) < 12) return block('You asked not long ago', 1);
      return allow(def.help === 'training' ? 2 : 1);
    case 'gift':
      if (daysSince(state, doneKey(def.id, 'gift')) < 20)
        return block('You gave something recently', 1);
      return payable(state, 1, priceOf(state, city.food.restaurantMeal));
    case 'borrow':
      if (npc.loan !== 0) return block('There is money between you already', 1);
      if (onEdge) return block("You're too on edge to ask", 1);
      if (daysSince(state, doneKey(def.id, 'borrow')) < 30)
        return block('You asked not long ago', 1);
      return allow(1);
    case 'repay':
      if (npc.loan >= 0) return block('You owe them nothing');
      return payable(state, 0, -npc.loan);
    case 'ask_couch':
      if (!def.canHost) return block('They have no room', 1);
      if (housingRank(player.housing.id) >= 2) return block('You have a place', 1);
      if (recentCouch(state)) return block('You stayed there recently', 1);
      return allow(1);
    case 'ask_reference':
      if (!npc.employed) return block('Their word carries no weight right now', 1);
      if (onEdge) return block("You're too on edge to ask", 1);
      if (daysSince(state, doneKey(def.id, 'ask_reference')) < 60)
        return block('You asked not long ago', 1);
      return allow(1);
    case 'flirt':
      if (!def.romance) return block('Not interested', 1);
      if (npc.romance !== 'none') return block('You are past that', 1);
      if (onEdge) return block("You're too on edge", 1);
      if (
        Object.values(state.npcs).some((n) => n.romance === 'dating' || n.romance === 'partner')
      ) {
        return block('You are with someone', 1);
      }
      if (daysSince(state, doneKey(def.id, 'flirt')) < 10) return block('Give it some time', 1);
      return allow(1);
    case 'date':
      if (npc.romance === 'none' || npc.romance === 'ended')
        return block('You are not seeing each other', 3);
      if (daysSince(state, doneKey(def.id, 'date')) < 4) return block('You went out this week', 3);
      if (hourOfDay(state.hour) < 11 || hourOfDay(state.hour) > 21)
        return block('Not at this hour', 3);
      return payable(state, 3, priceOf(state, city.food.restaurantMeal) * 2);
    case 'commit':
      if (npc.romance !== 'dating') return block('You are not that close yet', 1);
      if (partnerOf(state) !== null) return block('You live with someone', 1);
      if (housingRank(player.housing.id) < 4) return block('You need a real place first', 1);
      if (daysSince(state, doneKey(def.id, 'commit')) < 30) return block('You asked recently', 1);
      return allow(1);
    case 'ask_money':
      if (onEdge) return block("You're too on edge to ask", 1);
      return daysSince(state, doneKey(def.id, 'ask_money')) < 10
        ? block('You asked not long ago', 1)
        : allow(1);
    case 'steal':
      return daysSince(state, doneKey(def.id, 'steal')) < 3
        ? block('They are keeping an eye on you')
        : allow();
    case 'threaten':
      if (player.needs.health < 25) return block('You can barely stand');
      return daysSince(state, doneKey(def.id, 'threaten')) < 60
        ? block('They will not let you near them')
        : allow();
    case 'break_up':
      return npc.romance === 'dating' || npc.romance === 'partner'
        ? allow(1)
        : block('You are not together', 1);
  }
}
export const checkTalk = (state: GameState, ctx: Ctx, npcId: string, topic: TalkTopic): Check => {
  const def = defOf(ctx, npcId);
  return def ? check(state, ctx, def, topic) : block('Nobody by that name');
};

function greet(state: GameState, ctx: Ctx, id: string): string | null {
  const npc = state.npcs[id]!;
  const warmth = npc.affection + npc.trust + opinion(state, npc, 120) * 15;
  const intent: DialogueIntent = warmth > 125 ? 'greet_warm' : warmth < 50 ? 'greet_cold' : 'greet';
  return chooseLine(state, ctx, id, intent);
}

/** Ends a romance and everything that came with it. */
export function breakUp(state: GameState, ctx: Ctx, id: string, theyLeft: boolean): void {
  const npc = state.npcs[id]!;
  const def = defOf(ctx, id)!;
  const wasPartner = npc.romance === 'partner';
  npc.romance = 'ended';
  ctx.changeRelationship(id, { affection: -30, trust: -12, mood: -20 });
  ctx.remember(id, { kind: 'broke_up', weight: theyLeft ? -0.4 : -0.6, floor: 0.4 });
  ctx.changeNeed('calm', theyLeft ? -28 : -14, 'Breakup');
  ctx.notice(
    'bad',
    theyLeft ? `${firstName(def)} ended it.` : `You ended it with ${firstName(def)}.`,
  );
  ctx.moment(
    theyLeft
      ? `${firstName(def)} left. There had not been much time for them.`
      : `Ended things with ${firstName(def)}.`,
    wasPartner ? 64 : 36,
  );
  if (wasPartner) {
    if (state.player.housing.partnerShares) {
      state.player.housing.partnerShares = false;
      ctx.notice('bad', 'The rent is all yours now.');
    }
    ctx.crisis('the breakup');
  }
}

/** Seeing two people never stays a secret for long. */
function endOtherRomances(state: GameState, ctx: Ctx, chosen: string): void {
  for (const id in state.npcs) {
    const other = state.npcs[id]!;
    if (id === chosen) continue;
    if (other.romance === 'interest') {
      other.romance = 'none';
      ctx.changeRelationship(id, { affection: -8 });
    } else if (other.romance === 'dating' || other.romance === 'partner') {
      breakUp(state, ctx, id, true);
    }
  }
}

function talk(state: GameState, ctx: Ctx, def: NpcDef, topic: TalkTopic, cost: number): void {
  const { id, traits } = def;
  const npc = state.npcs[id]!;
  const { player } = state;
  const name = firstName(def);
  const view = opinion(state, npc, ctx.data.balance.npc.memoryHalfLifeDays);
  const people = player.skills.people;
  const line = (intent: DialogueIntent): string | null => chooseLine(state, ctx, id, intent);
  const goodwill = (npc.trust + npc.affection) / 200 + view * 0.15 + (npc.mood - 50) / 400;
  const heard = npc.met ? 0 : (player.reputation - 50) / 10;
  npc.met = true;
  npc.lastContactHour = state.hour;
  player.lastDone[doneKey(id, topic)] = dayOf(state.hour);

  switch (topic) {
    case 'chat': {
      // Someone new has already heard something, good or bad.
      if (heard !== 0) ctx.changeRelationship(id, { trust: heard, respect: heard });
      const clean = player.needs.hygiene < 25 ? -1 : 0;
      const warmth =
        (1.6 + people / 45 + view * 0.8 + (npc.mood - 50) / 60 + clean) *
        Math.max(0.08, 1 - npc.affection / 100);
      ctx.changeRelationship(id, { affection: warmth, trust: warmth * 0.55, mood: 1.5 });
      ctx.changeSkill('people', 0.05);
      // The first real conversation of the day does the most good.
      const talks =
        player.lastDone['talk_day'] === dayOf(state.hour) ? player.lastDone['talks']! : 0;
      player.lastDone['talk_day'] = dayOf(state.hour);
      player.lastDone['talks'] = talks + 1;
      ctx.changeNeed('calm', warmth > 0 ? 3 / (1 + talks * 1.5) : -1, `Talked with ${name}`);
      const memory = ctx.rng.chance(0.55) ? recall(state, ctx, id) : null;
      const other: DialogueIntent = ctx.rng.chance(0.2)
        ? 'economy'
        : npc.goalStatus === 'active' && ctx.rng.chance(0.3)
          ? 'goal'
          : 'chat';
      say(state, id, greet(state, ctx, id), memory ?? line(other) ?? line('chat'));
      break;
    }
    case 'help': {
      const odds = 0.15 + traits.generosity * 0.45 + goodwill * 0.6;
      if (!gave(ctx, def.help === 'address' ? odds + 0.4 : odds)) {
        say(state, id, line('help_no'));
        ctx.changeNeed('calm', -4, 'Asked and got a no');
        ctx.changeRelationship(id, { respect: -1.5 });
        break;
      }
      say(state, id, line('help_yes'));
      ctx.changeRelationship(id, { respect: -1, mood: 1 });
      switch (def.help) {
        case 'food':
          ctx.changeNeed('food', 38, `${name} fed you`);
          break;
        case 'cash': {
          const amount = toCents((15 + traits.generosity * 25) * state.economy.priceIndex);
          ctx.changeMoney(amount, `From ${name}`);
          break;
        }
        case 'work':
          state.events.flags['reference'] = 1;
          ctx.notice('good', `${name} will put in a word. Your next application has better odds.`);
          break;
        case 'address':
          state.events.flags['mail_address'] = 1;
          ctx.notice('good', 'You have a mailing address now. Jobs that need one are open to you.');
          ctx.moment(`${name} got you a mailing address, and forms started working.`, 30);
          break;
        case 'vouch':
          state.events.flags['vouch'] = 1;
          break;
        case 'training': {
          const skill = id === 'walt' ? 'technical' : 'people';
          ctx.changeSkill(skill, 4);
          ctx.notice('good', `${name} showed you a few things. Your ${skill} skill went up.`);
          break;
        }
      }
      break;
    }
    case 'gift':
      ctx.changeMoney(-cost, `Gift for ${name}`);
      ctx.changeRelationship(id, { affection: 5 + traits.generosity * 3, mood: 8 });
      ctx.remember(id, { kind: 'gift', weight: 0.35 });
      changeReputation(state, 0.4);
      say(state, id, line('gift'));
      break;
    case 'borrow': {
      const odds = -0.1 + traits.generosity * 0.4 + goodwill * 0.9 + (npc.employed ? 0 : -0.5);
      if (gave(ctx, odds)) {
        const amount = toCents(
          Math.round(((60 + npc.trust * 2.2) * state.economy.priceIndex) / 10) * 10,
        );
        npc.loan = -amount;
        npc.loanDueHour = state.hour + 45 * HOURS_PER_DAY;
        ctx.changeMoney(amount, `Loan from ${name}`);
        ctx.notice('info', `${name} lent you ${formatMoney(amount)}. You said 45 days.`);
        say(state, id, line('borrow_yes'));
      } else {
        ctx.changeRelationship(id, { trust: -2 });
        say(state, id, line('borrow_no'));
      }
      break;
    }
    case 'repay': {
      const early = state.hour < npc.loanDueHour;
      npc.loan = 0;
      ctx.changeMoney(-cost, `Repaid ${name}`);
      ctx.changeRelationship(id, { trust: early ? 14 : 8, respect: 8, affection: 3 });
      ctx.remember(id, {
        kind: 'repaid_loan',
        weight: early ? 0.7 : 0.45,
        floor: early ? 0.55 : 0.3,
        detail: formatMoney(cost),
      });
      changeReputation(state, 1.5);
      say(state, id, line('repaid'));
      break;
    }
    case 'ask_couch':
      if (gave(ctx, traits.generosity * 0.5 + (npc.affection - 35) / 70 + view * 0.25)) {
        player.lastDone['couch'] = dayOf(state.hour);
        ctx.setHousing('couch', {
          hostNpc: id,
          leaseEndsHour: state.hour + ctx.data.balance.housing.couchDays * HOURS_PER_DAY,
        });
        ctx.notice(
          'good',
          `You can stay with ${name} for about ${ctx.data.balance.housing.couchDays} days.`,
        );
        ctx.moment(`${name} gave you the couch when there was nowhere else.`, 40);
        say(state, id, line('couch_yes'));
      } else {
        ctx.changeRelationship(id, { affection: -2 });
        say(state, id, line('couch_no'));
      }
      break;
    case 'ask_reference':
      if (gave(ctx, (npc.trust - 42) / 40 + npc.respect / 300 + view * 0.25)) {
        state.events.flags['vouch'] = 1;
        state.events.flags['reference'] = 1;
        ctx.notice('good', `${name} will vouch for you, to a landlord or an employer.`);
        say(state, id, line('reference_yes'));
      } else {
        ctx.changeRelationship(id, { respect: -2 });
        say(state, id, line('reference_no'));
      }
      break;
    case 'flirt':
      if (
        partnerOf(state) === null &&
        gave(ctx, (npc.affection - 42) / 35 + people / 300 + view * 0.2)
      ) {
        npc.romance = 'interest';
        ctx.changeRelationship(id, { affection: 5, mood: 6 });
        ctx.changeNeed('calm', 8, `Something with ${name}`);
        say(state, id, line('flirt_yes'));
      } else {
        ctx.changeRelationship(id, { affection: -2 });
        ctx.changeNeed('calm', -3, 'An awkward moment');
        say(state, id, line('flirt_no'));
      }
      break;
    case 'date': {
      ctx.changeMoney(-cost, `Night out with ${name}`);
      const tired = player.needs.sleep < 25 || player.needs.calm < 25;
      const good = gave(ctx, 0.62 + people / 300 + view * 0.1 - (tired ? 0.3 : 0));
      const key = `dates_${id}`;
      state.events.flags[key] = (state.events.flags[key] ?? 0) + 1;
      if (good) {
        ctx.changeRelationship(id, { affection: 9, trust: 4, mood: 10 });
        ctx.changeNeed('calm', 14, `Time with ${name}`);
        ctx.remember(id, { kind: 'good_date', weight: 0.3 });
        say(state, id, line('date_good'));
        if (npc.romance === 'interest' && npc.affection >= 58 && state.events.flags[key] >= 3) {
          npc.romance = 'dating';
          endOtherRomances(state, ctx, id);
          ctx.notice('good', `You and ${name} are together now.`);
          ctx.moment(`Started seeing ${name}.`, 42);
        }
      } else {
        ctx.changeRelationship(id, { affection: 1 });
        ctx.changeNeed('calm', 3, `Time with ${name}`);
        say(state, id, line('date_flat'));
      }
      break;
    }
    case 'commit':
      if (gave(ctx, (npc.affection - 62) / 25 + npc.trust / 400)) {
        npc.romance = 'partner';
        if (player.housing.id !== 'shared_room') player.housing.partnerShares = true;
        ctx.changeRelationship(id, { affection: 8, trust: 8, mood: 15 });
        ctx.notice('good', `${name} is moving in, and splitting the rent.`);
        ctx.moment(`${name} moved in.`, 66);
        say(state, id, line('commit_yes'));
      } else {
        ctx.changeRelationship(id, { affection: -4 });
        say(state, id, line('commit_no'));
      }
      break;
    case 'ask_money': {
      changeReputation(state, -0.3);
      if (gave(ctx, 0.05 + traits.generosity * 0.4 + goodwill * 0.6 + (npc.employed ? 0 : -0.3))) {
        const amount = toCents(Math.round((5 + traits.generosity * 20) * state.economy.priceIndex));
        ctx.changeMoney(amount, `From ${name}`);
        ctx.changeRelationship(id, { respect: -1.5 });
        ctx.notice('good', `${name} gives you ${formatMoney(amount)}.`);
        say(state, id, line('money_yes'));
      } else {
        ctx.changeRelationship(id, { respect: -2, affection: -1 });
        ctx.changeNeed('calm', -3, 'Asked and got a no');
        say(state, id, line('money_no'));
      }
      break;
    }
    case 'steal': {
      const taken = toCents(ctx.rng.int(10, npc.employed ? 70 : 25) * state.economy.priceIndex);
      ctx.changeNeed('calm', -6, `Stole from ${name}`);
      const unseen = gave(ctx, 0.4 + people / 350 + npc.trust / 600);
      if (unseen) {
        ctx.changeMoney(taken, `Taken from ${name}`);
        // Some of them work it out later, and nobody else was that close.
        if (ctx.rng.chance(0.3)) {
          ctx.remember(id, {
            kind: 'stole_from',
            weight: -0.5,
            floor: 0.3,
            detail: formatMoney(taken),
          });
          ctx.changeRelationship(id, { trust: -15 });
        }
        ctx.notice('info', `${formatMoney(taken)} out of ${name}'s coat. They did not see.`);
        break;
      }
      ctx.remember(id, {
        kind: 'stole_from',
        weight: -0.8,
        floor: 0.55,
        detail: formatMoney(taken),
      });
      ctx.changeRelationship(id, { trust: -40, affection: -25, respect: -20, mood: -20 });
      changeReputation(state, -5);
      say(state, id, line('caught_you'));
      ctx.notice('bad', `${name} catches your hand in their coat.`);
      // Friends rarely call the police. Everyone else might.
      if (npc.affection < 40 && ctx.rng.chance(0.45)) {
        police(state, ctx, 'theft', `${name} catches your hand, and calls for the police.`);
      }
      break;
    }
    case 'threaten': {
      const taken = toCents(ctx.rng.int(15, npc.employed ? 90 : 30) * state.economy.priceIndex);
      ctx.changeMoney(taken, `Taken from ${name}`);
      ctx.changeNeed('calm', -14, 'What you did');
      ctx.remember(id, { kind: 'violence', weight: -0.95, floor: 0.7 });
      ctx.changeRelationship(id, { trust: -70, affection: -60, respect: -40, mood: -40 });
      changeReputation(state, -9);
      ctx.moment(`Robbed ${name}, who knew your name.`, 58);
      say(state, id, line('threatened'));
      ctx.notice('bad', `${name} gives you ${formatMoney(taken)}, and will not look at you.`);
      if (npc.romance === 'dating' || npc.romance === 'partner') breakUp(state, ctx, id, true);
      if (ctx.rng.chance(0.55)) {
        police(state, ctx, 'robbery', `${name} knows your name, and the police have it now.`);
      } else getAway(state, ctx, 'robbery');
      break;
    }
    case 'break_up':
      say(state, id, line('break_up'));
      breakUp(state, ctx, id, false);
      break;
  }
  forgetWeakest(state, npc, ctx.data.balance.npc.memoryHalfLifeDays);
}

/** Loans fall due in both directions. */
function settleLoans(state: GameState, ctx: Ctx, def: NpcDef): void {
  const npc = state.npcs[def.id]!;
  if (npc.loan === 0 || state.hour < npc.loanDueHour) return;
  const name = firstName(def);
  if (npc.loan > 0) {
    const view = opinion(state, npc, ctx.data.balance.npc.memoryHalfLifeDays);
    const odds =
      def.traits.honesty * 0.75 +
      view * 0.12 +
      (npc.employed ? 0.15 : -0.2) +
      (npc.affection - 40) / 250;
    if (gave(ctx, odds)) {
      const amount = npc.loan;
      npc.loan = 0;
      ctx.changeMoney(amount, `${name} paid you back`);
      ctx.notice('good', `${name} paid back the ${formatMoney(amount)}.`);
      ctx.changeRelationship(def.id, { trust: 5, affection: 3 });
      return;
    }
    const key = `loan_late_${def.id}`;
    const late = (state.events.flags[key] ?? 0) + 1;
    state.events.flags[key] = late;
    if (late >= 3) {
      ctx.notice(
        'bad',
        `${name} is never paying back that ${formatMoney(npc.loan)}. You both know it.`,
      );
      ctx.moment(`Lent ${name} ${formatMoney(npc.loan)} and never saw it again.`, 36);
      npc.loan = 0;
      state.events.flags[key] = 0;
      ctx.changeRelationship(def.id, { affection: -6 });
    } else {
      npc.loanDueHour += 20 * HOURS_PER_DAY;
      ctx.notice('info', `${name} needs a little more time with the money.`);
    }
    return;
  }
  const overdue = (state.hour - npc.loanDueHour) / HOURS_PER_DAY;
  const key = doneKey(def.id, 'loan_reminder');
  if (overdue < 14) {
    if (daysSince(state, key) >= 20) {
      state.player.lastDone[key] = dayOf(state.hour);
      ctx.notice(
        'bad',
        `${name} is waiting on the ${formatMoney(-npc.loan)} you borrowed. Two weeks, then word gets around.`,
      );
    }
    return;
  }
  ctx.remember(def.id, {
    kind: 'stiffed_loan',
    weight: -0.85,
    floor: 0.6,
    detail: formatMoney(-npc.loan),
  });
  ctx.changeRelationship(def.id, { trust: -30, affection: -18, respect: -20 });
  changeReputation(state, -6);
  ctx.notice('bad', `${name} has given up on the ${formatMoney(-npc.loan)}. And on you, a bit.`);
  ctx.moment(`Never paid ${name} back, and people heard.`, 44);
  npc.loan = 0;
}

/** Someone who knows the player may start something. */
function takeInitiative(state: GameState, ctx: Ctx): void {
  const { player, events } = state;
  const { npc: tuning, events: eventTuning } = ctx.data.balance;
  const rate = eventTuning.chanceByHousing[player.housing.id] * tuning.initiativePerDay * 15;
  if (!ctx.rng.chance(rate)) return;
  const known = ctx.data.npcs.filter((def) => state.npcs[def.id]!.met && !state.npcs[def.id]!.gone);
  if (known.length === 0) return;
  const def = ctx.rng.weighted(known, (d) => {
    const npc = state.npcs[d.id]!;
    // Strong feelings of any kind make people act. So does having seen the player lately.
    const recent = daysSinceContact(state, d.id) < 30 ? 1 : 0.35;
    return (10 + Math.abs(npc.affection - 40) + Math.abs(npc.trust - 40)) * recent;
  });
  for (const { action, score } of decide(state, ctx, def)) {
    if (action === 'nothing' || score < 0.05) return;
    const fits = ctx.data.events.filter((event) => {
      if (event.initiative !== action) return false;
      const past = events.history[event.id];
      if (past && (event.once || state.hour - past.lastHour < event.cooldownDays * HOURS_PER_DAY))
        return false;
      return allHold(state, ctx.data, event.conditions, def.id);
    });
    if (fits.length === 0) continue;
    const event = ctx.rng.weighted(fits, (e) => e.weight);
    ctx.scheduleEvent(event.id, state.hour + ctx.rng.int(8, 18), def.id);
    state.npcs[def.id]!.lastDecisionHour = state.hour;
    return;
  }
}

function liveTheirLives(state: GameState, ctx: Ctx, def: NpcDef): void {
  const npc = state.npcs[def.id]!;
  const { phase } = state.economy;
  const name = firstName(def);
  const swing = { boom: 1.25, normal: 1, slowdown: 0.7, recession: 0.4 }[phase];
  if (
    npc.employed &&
    ctx.rng.chance({ boom: 0.001, normal: 0.004, slowdown: 0.012, recession: 0.03 }[phase])
  ) {
    npc.employed = false;
    ctx.changeRelationship(def.id, { mood: -30 });
    if (npc.met) ctx.notice('info', `${name} lost their job.`);
  } else if (!npc.employed && def.employed && ctx.rng.chance(0.18 * swing)) {
    npc.employed = true;
    ctx.changeRelationship(def.id, { mood: 20 });
    if (npc.met) ctx.notice('info', `${name} is working again.`);
  }
  if (npc.goalStatus !== 'active') return;
  npc.goalProgress +=
    def.goal.pace *
    swing *
    ctx.rng.range(0.4, 1.6) *
    (0.6 + npc.mood / 125) *
    (npc.employed || !def.employed ? 1 : 0.3);
  const bad = phase === 'recession' || phase === 'slowdown';
  if (npc.goalProgress >= 100) {
    npc.goalProgress = 100;
    npc.goalStatus = 'achieved';
    if (!def.employed) npc.employed = true;
    ctx.changeRelationship(def.id, { mood: 30 });
    if (npc.met) ctx.notice('good', `${name} ${def.goal.achieved}.`);
  } else if (bad && npc.goalProgress > 25 && ctx.rng.chance(def.goal.risk)) {
    npc.goalStatus = 'failed';
    ctx.changeRelationship(def.id, { mood: -35 });
    if (npc.met) ctx.notice('info', `${name} ${def.goal.failed}.`);
  }
}

const TOPIC_LABELS: Record<Exclude<TalkTopic, 'help'>, [string, string]> = {
  chat: ['Talk', 'An hour. Builds the friendship.'],
  gift: ['Bring a small gift', 'People remember.'],
  borrow: ['Ask to borrow money', 'Pay it back late and word gets around.'],
  repay: ['Pay back what you owe', 'Early is remembered longest.'],
  ask_couch: ['Ask to stay a while', 'About three weeks on the couch.'],
  ask_reference: ['Ask them to vouch for you', 'Helps with one job or one lease.'],
  flirt: ['Flirt', 'Better if they like you already.'],
  date: ['Go out together', 'Dinner for two, three hours.'],
  commit: ['Ask them to move in', 'Splits the rent. Needs time to last.'],
  ask_money: ['Ask for a little money', 'A gift, not a loan. They think less of you for it.'],
  steal: ['Take something from their coat', 'Theft. If they notice, everyone hears.'],
  threaten: ['Threaten them for money', 'Robbery, from someone who knows your name.'],
  break_up: ['End it', 'It will hurt you both.'],
};

export const npcSystem: GameSystem = {
  id: 'npc',

  onDay(state, ctx) {
    const { neglectPerDay, memoryHalfLifeDays } = ctx.data.balance.npc;
    for (const def of ctx.data.npcs) {
      const npc = state.npcs[def.id]!;
      if (npc.gone) continue;
      npc.mood += ((npc.employed ? 54 : 42) - npc.mood) * 0.06;
      const away = daysSinceContact(state, def.id);
      const close = npc.romance === 'partner' || npc.romance === 'dating';
      if (npc.met && away > (close ? 5 : 12)) {
        ctx.changeRelationship(def.id, {
          affection: -neglectPerDay * (close ? 1.6 : npc.affection > 45 ? 1 : 0.15),
        });
      }
      if (close && npc.affection < 34) breakUp(state, ctx, def.id, true);
      settleLoans(state, ctx, def);
      if (npc.memories.length > 24) forgetWeakest(state, npc, memoryHalfLifeDays);
    }
    spreadGossip(state, ctx);
    takeInitiative(state, ctx);
  },

  onMonth(state, ctx) {
    for (const def of ctx.data.npcs) {
      if (!state.npcs[def.id]!.gone) liveTheirLives(state, ctx, def);
    }
    const { housing, job } = state.player;
    const gus = state.npcs['gus'];
    const leased = housingRank(housing.id) >= 4 && housing.id !== 'owned';
    if (
      gus &&
      leased &&
      housing.owed === 0 &&
      state.hour - housing.sinceHour > 150 * HOURS_PER_DAY
    ) {
      ctx.changeRelationship('gus', { trust: 1.5, respect: 1 });
      if (daysSince(state, 'good_tenant') > 300) {
        state.player.lastDone['good_tenant'] = dayOf(state.hour);
        ctx.remember('gus', { kind: 'good_tenant', weight: 0.4, floor: 0.3 });
      }
    }
    // Outperforming the rival is noticed by the rival.
    if (job && job.performance > 70) ctx.changeRelationship('derek', { respect: 1, mood: -3 });
  },

  getActions(state, ctx) {
    const options: ActionOption[] = [];
    const { player } = state;
    const here = npcsHere(state, ctx, player.place);
    const partner = partnerOf(state);
    const partnerDef = partner === null ? undefined : defOf(ctx, partner);
    if (partnerDef && !here.includes(partnerDef)) here.push(partnerDef);
    for (const def of here) {
      const npc = state.npcs[def.id]!;
      const topics: TalkTopic[] = ['chat'];
      if (npc.met) {
        if (def.help !== 'none') topics.push('help');
        topics.push('gift');
        if (npc.loan < 0) topics.push('repay');
        else topics.push('borrow');
        if (def.canHost && housingRank(player.housing.id) < 2) topics.push('ask_couch');
        if (npc.trust >= 42) topics.push('ask_reference');
        if (def.romance && npc.romance === 'none') topics.push('flirt');
        if (['interest', 'dating', 'partner'].includes(npc.romance)) topics.push('date');
        if (npc.romance === 'dating') topics.push('commit');
        if (npc.romance === 'dating' || npc.romance === 'partner') topics.push('break_up');
        if (def.help !== 'cash') topics.push('ask_money');
      }
      if (npcPlace(def, state.hour) === player.place) topics.push('steal', 'threaten');
      for (const topic of topics) {
        const [label, hint] =
          topic === 'help'
            ? HELP_LABELS[def.help as keyof typeof HELP_LABELS]
            : TOPIC_LABELS[topic];
        options.push(
          option(
            { type: 'talk', npc: def.id, topic },
            label,
            'npc',
            check(state, ctx, def, topic),
            hint,
          ),
        );
      }
    }
    return options;
  },

  handleAction(state, action, ctx) {
    if (action.type !== 'talk') return false;
    const def = defOf(ctx, action.npc);
    if (!def) return true;
    const result = check(state, ctx, def, action.topic);
    if (result.blocked !== null) return true;
    talk(state, ctx, def, action.topic, result.cost);
    if (result.hours > 0) {
      ctx.startActivity({
        type: 'social',
        ref: def.id,
        label: `With ${firstName(def)}`,
        hoursLeft: result.hours,
      });
    }
    return true;
  },
};
