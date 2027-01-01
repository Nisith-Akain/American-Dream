import type { GameData, NpcDef } from '../../data/schemas/index.ts';
import { emptyReasons } from './context.ts';
import { hashSeed } from './rng.ts';
import type { GameState, LawState, NpcState } from './types.ts';

export const SAVE_VERSION = 7;

export interface NewGameOptions {
  seed: string;
  cityId: string;
  name?: string;
  sprite?: number;
  /** In a world with other players. */
  shared?: boolean;
}

export const newNpc = (def: NpcDef): NpcState => ({
  ...def.start,
  memories: [],
  goalProgress: 10,
  goalStatus: 'active',
  employed: def.employed,
  gone: false,
  romance: 'none',
  lastContactHour: 0,
  loan: 0,
  loanDueHour: 0,
  said: [],
  lastDecisionHour: 0,
});

export const newLaw = (): LawState => ({
  record: 'none',
  arrests: 0,
  jailDays: 0,
  charge: null,
  term: null,
  unserved: 0,
  wanted: 0,
  wantedFor: null,
  gunReadyDay: null,
  permitDay: null,
  buyerLicense: false,
  assaultDay: null,
  carrying: false,
});

export function createGame(data: GameData, options: NewGameOptions): GameState {
  const { start } = data.balance;
  if (!data.cities[options.cityId]) throw new Error(`Unknown city "${options.cityId}"`);
  const npcs: Record<string, NpcState> = {};
  for (const def of data.npcs) {
    npcs[def.id] = newNpc(def);
  }
  return {
    version: SAVE_VERSION,
    seed: options.seed,
    // The city is part of the seed, so the same seed plays out differently in each one.
    rngState: hashSeed(`${options.cityId}:${options.seed}`),
    hour: 6,
    mode: 'day',
    cityId: options.cityId,
    ...(options.shared ? { shared: true } : {}),
    player: {
      name: options.name?.trim().slice(0, 20) || 'Sam',
      sprite: options.sprite ?? 0,
      needs: { ...start.needs },
      skills: { ...start.skills },
      fighting: 10,
      law: newLaw(),
      reputation: 50,
      car: null,
      garage: [],
      items: [],
      things: {},
      place: 'park',
      outside: false,
      housing: {
        id: 'street',
        sinceHour: 0,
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
      },
      job: null,
      otherJobs: [],
      business: null,
      stores: {},
      routine: {
        meals: 'home',
        freeTime: 'rest',
        studySkill: 'people',
        extraToDebt: 50,
        extraToSavings: 50,
        extraToFund: 0,
      },
      activity: null,
      collapses: [],
      experience: {},
      mealsAtHome: 0,
      hasShelterBed: false,
      lastDone: {},
    },
    finance: {
      cash: 0,
      bank: 0,
      hasBank: false,
      savings: 0,
      fundShares: 0,
      stocks: {},
      debts: [],
      nextDebtId: 1,
      credit: start.credit,
      ledger: [],
      ledgerArchive: {},
      incomeByDay: [0],
      taxesPaid: 0,
      netWorthHistory: [{ day: 0, value: 0 }],
    },
    economy: {
      phase: 'normal',
      monthsInPhase: 0,
      nextPhase: null,
      priceIndex: 1,
      wageIndex: 1,
      rentIndex: 1,
      fundPrice: 10000,
      lastFundReturn: 0,
      stocks: {},
      headlines: [{ hour: 0, text: 'Economy "fine," say people with houses' }],
      projects: {},
    },
    npcs,
    events: {
      pending: null,
      lastOutcome: null,
      speech: null,
      scheduled: [],
      history: {},
      flags: {},
      notices: [],
      moments: [],
      lastRandomHour: 0,
    },
    scene: null,
    known: {},
    world: { weather: 'clear', temperature: 60 },
    reasons: { today: emptyReasons(), yesterday: emptyReasons() },
    ending: null,
  };
}
