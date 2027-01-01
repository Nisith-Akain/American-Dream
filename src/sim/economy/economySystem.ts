import { HOURS_PER_DAY, dayOf, isFirstOfMonth } from '../core/clock.ts';
import type { Ctx } from '../core/context.ts';
import type { GameSystem } from '../core/engine.ts';
import { netWorth } from '../core/prices.ts';
import { worldRng } from '../core/rng.ts';
import type { GameState, Phase, Rng } from '../core/types.ts';
import { influenceOf } from './empireSystem.ts';

const WORSE: Record<Phase, Phase> = {
  boom: 'normal',
  normal: 'slowdown',
  slowdown: 'recession',
  recession: 'recession',
};
const BETTER: Record<Phase, Phase> = {
  boom: 'boom',
  normal: 'boom',
  slowdown: 'normal',
  recession: 'slowdown',
};

const WARNINGS: Record<Phase, string[]> = {
  boom: [
    'Employers offering signing bonuses, some of them real',
    'Help wanted signs now outnumber windows downtown',
    'Economists surprised by good news, apologize',
  ],
  normal: [
    'Hiring steadies as economy "finds its feet"',
    'Layoffs slow; analysts take cautious credit',
    'Consumer confidence returns, brings friends',
  ],
  slowdown: [
    'Retailers report "softness," ask staff to go home early',
    'Hiring freezes spread; one firm freezes the freezer',
    'Factories trim overtime as orders thin out',
  ],
  recession: [
    'Three large employers announce "restructuring" in one week',
    'Banks tighten lending, loosen ties',
    'Food pantry lines grow; officials call it "engagement"',
  ],
};
const ARRIVALS: Record<Phase, string> = {
  boom: 'It is official: the economy is booming. Rents noticed first.',
  normal: 'Economy back to normal, whatever that was',
  slowdown: 'Growth stalls. Job openings fall.',
  recession: 'Recession confirmed. It started a while ago for most people.',
};
const FILLER: Record<Phase, string[]> = {
  boom: [
    'Rents climb for the third straight month',
    'Landlords report "strong feelings of optimism"',
  ],
  normal: [
    'Prices up slightly; paychecks to follow, eventually',
    'City council tables bench proposal again',
  ],
  slowdown: [
    'Job listings shrink; job requirements do not',
    'More people sharing apartments, survey finds',
  ],
  recession: ['Unemployment climbs again', 'Index funds fall; experts advise not looking'],
};

function headline(state: GameState, text: string): void {
  state.economy.headlines.push({ hour: state.hour, text });
  if (state.economy.headlines.length > 12) state.economy.headlines.shift();
}

function movePhase(state: GameState, ctx: Ctx, rng: Rng): void {
  const { economy } = state;
  const { economy: tuning } = ctx.data.balance;
  // Somebody with enough money can lean on this, one way or the other.
  const { confidence } = influenceOf(state, ctx.data);
  const slump = economy.phase === 'slowdown' || economy.phase === 'recession';
  // Pushing towards change makes it likelier, pushing against it less likely.
  const push = slump ? confidence : -confidence;
  const leave = tuning.leave[economy.phase] * (push < 0 ? 1 + push : 1) + Math.max(0, push) * 0.5;
  economy.monthsInPhase++;
  if (economy.nextPhase) {
    economy.nextPhase.inMonths--;
    if (economy.nextPhase.inMonths > 0) {
      headline(state, rng.pick(WARNINGS[economy.nextPhase.phase]));
      return;
    }
    economy.phase = economy.nextPhase.phase;
    economy.nextPhase = null;
    economy.monthsInPhase = 0;
    headline(state, ARRIVALS[economy.phase]);
    const bad = economy.phase === 'recession' || economy.phase === 'slowdown';
    ctx.notice(bad ? 'bad' : 'info', ARRIVALS[economy.phase]);
    if (economy.phase === 'recession') ctx.moment('A recession hit.', 34);
    return;
  }
  if (economy.monthsInPhase >= (push > 0 ? 1 : 3) && rng.chance(leave)) {
    const worse = rng.chance(tuning.toWorse[economy.phase] - confidence);
    const phase = worse ? WORSE[economy.phase] : BETTER[economy.phase];
    const [min, max] = tuning.warningMonths;
    economy.nextPhase = { phase, inMonths: rng.int(min, max) };
    const text = rng.pick(WARNINGS[phase]);
    headline(state, text);
    // Always show the warning, so a downturn is never a surprise.
    ctx.notice('info', `News: ${text}`);
  } else headline(state, rng.pick(FILLER[economy.phase]));
}

function movePrices(state: GameState, ctx: Ctx, rng: Rng): void {
  const { economy } = state;
  const { economy: tuning } = ctx.data.balance;
  economy.priceIndex *= 1 + tuning.inflation[economy.phase] / 1200 + rng.range(-0.0008, 0.0008);
  // Rent chases prices with a lag and overshoots in a boom. Wages trail further behind.
  const heat = { boom: 1.05, normal: 1.01, slowdown: 0.995, recession: 0.965 }[economy.phase];
  economy.rentIndex += (economy.priceIndex * heat - economy.rentIndex) * tuning.rentLag;
  const pull = { boom: 1.01, normal: 0.995, slowdown: 0.985, recession: 0.965 }[economy.phase];
  economy.wageIndex += (economy.priceIndex * pull - economy.wageIndex) * tuning.wageLag;

  const owner = influenceOf(state, ctx.data);
  economy.priceIndex *= 1 + owner.prices;
  economy.rentIndex *= 1 + owner.rents;
  economy.wageIndex *= 1 + owner.wages;

  const typical = tuning.fundReturn[economy.phase] / 1200;
  // Two uniform rolls give a rough bell curve.
  const noise = (rng.next() + rng.next() - 1) * tuning.fundVolatility * 1.7;
  economy.lastFundReturn = typical + noise;
  economy.fundPrice = Math.max(100, economy.fundPrice * (1 + economy.lastFundReturn));
}

/** Boom and bust, and everything they do to prices. */
export const economySystem: GameSystem = {
  id: 'economy',
  onMonth(state, ctx) {
    movePhase(state, ctx, worldRng(state, ctx.rng, 'phase'));
    movePrices(state, ctx, worldRng(state, ctx.rng, 'prices'));
  },
  onDay(state) {
    const day = dayOf(state.hour);
    const { netWorthHistory } = state.finance;
    // Enough points for a line, without bloating the save file.
    if (day <= 60 ? day % 2 === 0 : isFirstOfMonth(state.hour)) {
      netWorthHistory.push({ day, value: netWorth(state) });
    }
    if (isFirstOfMonth(state.hour)) archiveLedger(state);
  },
};

/** Folds entries older than 60 days into monthly totals. */
function archiveLedger(state: GameState): void {
  const { finance } = state;
  const cutoff = state.hour - 60 * HOURS_PER_DAY;
  const keepFrom = finance.ledger.findIndex((entry) => entry.hour >= cutoff);
  const old = finance.ledger.splice(0, keepFrom < 0 ? finance.ledger.length : keepFrom);
  for (const entry of old) {
    const month = String(Math.floor(entry.hour / (30 * HOURS_PER_DAY)));
    const totals = (finance.ledgerArchive[month] ??= {});
    const reason = entry.reason.replace(/ \(.*\)$/, '');
    totals[reason] = (totals[reason] ?? 0) + entry.amount;
  }
}
