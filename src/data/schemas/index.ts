import { z } from 'zod';
import {
  CRIME_IDS,
  HOME_LOTS,
  HOUSING_IDS,
  ITEM_IDS,
  NEED_IDS,
  PAY_LEVELS,
  PHASES,
  PLACE_IDS,
  PRICE_LEVELS,
  SKILL_IDS,
} from '../../sim/core/types.ts';

const id = z.string().regex(/^[a-z][a-z0-9_]*$/, 'use lower_snake_case');
const cityId = z.string().regex(/^[a-z][a-z0-9-]*$/, 'use lower-kebab-case');
const text = z.string().trim().min(1);
const share = z.number().min(0).max(1);
const place = z.enum(PLACE_IDS);
const item = z.enum(ITEM_IDS);
const need = z.enum(NEED_IDS);
const skill = z.enum(SKILL_IDS);
const housing = z.enum(HOUSING_IDS);

// ---------------------------------------------------------------- real numbers

/** A real-world figure. It is either sourced, or openly marked as an estimate. */
export const figureSchema = z
  .strictObject({
    value: z.number().finite(),
    unit: text,
    sourceUrl: z.url({ protocol: /^https?$/ }).nullable(),
    sourceDate: z.iso.date().nullable(),
    isEstimate: z.boolean(),
    note: text.optional(),
  })
  .refine((f) => f.isEstimate || (f.sourceUrl !== null && f.sourceDate !== null), {
    message: 'a figure that is not an estimate needs sourceUrl and sourceDate',
  })
  .refine((f) => !f.isEstimate || (f.sourceUrl === null && f.note !== undefined), {
    message: 'an estimate needs a note, and sourceUrl must be null',
  });
export type Figure = z.infer<typeof figureSchema>;
const f = figureSchema;

export const WAGE_KEYS = [
  'dishwasher',
  'line_cook',
  'kitchen_manager',
  'laborer',
  'trades_apprentice',
  'electrician',
  'office_clerk',
  'bookkeeper',
  'operations_manager',
  'home_health_aide',
  'nursing_assistant',
  'licensed_practical_nurse',
  'retail_salesperson',
  'stock_clerk',
  'retail_supervisor',
  'warehouse_worker',
  'delivery_driver',
  'hotel_desk_clerk',
  'lodging_manager',
  'barista',
  'security_guard',
  'registered_nurse',
  'it_support',
  'software_developer',
  'real_estate_agent',
  'teaching_assistant',
] as const;
export type WageKey = (typeof WAGE_KEYS)[number];

export const citySchema = z.strictObject({
  id: cityId,
  name: text,
  state: z.string().length(2),
  blurb: text,
  minimumWage: f,
  wages: z.strictObject(
    Object.fromEntries(WAGE_KEYS.map((k) => [k, f])) as Record<WageKey, typeof f>,
  ),
  gigs: z.strictObject({ dayLabor: f, movingHelp: f, delivery: f, canRedemption: f }),
  housing: z.strictObject({
    motelWeekly: f,
    sharedRoom: f,
    studio: f,
    oneBedroom: f,
    homePrice: f,
  }),
  food: z.strictObject({ groceriesWeek: f, cheapMeal: f, restaurantMeal: f }),
  transport: z.strictObject({ busFare: f, monthlyPass: f, usedBike: f }),
  shelter: z.strictObject({ beds: f, unsheltered: f }),
  healthcare: z.strictObject({ hospitalVisit: f, clinicVisit: f }),
  tax: z.strictObject({ stateIncome: f, localIncome: f, sales: f }),
  climate: z.strictObject({ summerHigh: f, winterLow: f }),
  documents: z.strictObject({ stateId: f }),
});
export type City = z.infer<typeof citySchema>;

export const nationalSchema = z.strictObject({
  tax: z.strictObject({
    ficaEmployee: f,
    standardDeduction: f,
    bracket10Top: f,
    bracket12Top: f,
    bracket22Top: f,
  }),
  credit: z.strictObject({
    paydayFeePer100: f,
    creditCardApr: f,
    personalLoanApr: f,
    savingsApy: f,
    mortgageRate: f,
  }),
  market: z.strictObject({ indexFundReturn: f, inflation: f }),
  living: z.strictObject({
    prepaidPhoneMonth: f,
    basicPhone: f,
    laundryLoad: f,
    workClothes: f,
    communityClass: f,
  }),
});
export type National = z.infer<typeof nationalSchema>;

// ------------------------------------------------------------------------ work

const skillMap = z.partialRecord(skill, z.number());
const strain = z.strictObject({
  sleep: z.number(),
  food: z.number(),
  hygiene: z.number(),
  calm: z.number(),
  health: z.number(),
});

export const jobSchema = z.strictObject({
  id,
  track: z.enum(['food', 'trades', 'office', 'care', 'retail', 'logistics', 'hospitality', 'tech']),
  level: z.number().int().min(1).max(3),
  title: text,
  employer: text,
  wageKey: z.enum(WAGE_KEYS),
  place,
  /** 0 is Monday. */
  days: z.array(z.number().int().min(0).max(6)).min(1),
  startHour: z.number().int().min(0).max(23),
  hours: z.number().int().min(1).max(12),
  requires: z.strictObject({
    items: z.array(item),
    skills: skillMap,
    /** Days already worked in this track. */
    trackDays: z.number().int().min(0),
    address: z.boolean(),
  }),
  /** Needed to actually be good at it. */
  mainSkill: skill,
  skillGains: skillMap,
  /** Change per hour worked. Use negative numbers for strain. */
  strain,
  /** Chance per application in a normal economy, before the player's own odds. */
  openings: share,
  layoffRisk: share,
});
export type Job = z.infer<typeof jobSchema>;

export const gigSchema = z.strictObject({
  id,
  title: text,
  place,
  payKey: z.enum(['dayLabor', 'movingHelp', 'delivery', 'canRedemption', 'dishwasher']),
  /** First and last hour of the day at which it can be started. */
  from: z.number().int().min(0).max(23),
  to: z.number().int().min(0).max(23),
  hours: z.number().int().min(1).max(12),
  /** Units handled per hour, for gigs paid by the piece. 1 for hourly gigs. */
  unitsPerHour: z.number().positive(),
  weekends: z.boolean(),
  items: z.array(item),
  /** Set for work that needs a car, any car. */
  car: z.boolean().optional(),
  /** Chance of getting picked at the first hour, and how much is lost each hour after. */
  chance: share,
  chanceLossPerHour: share,
  mainSkill: skill,
  skillGains: skillMap,
  strain,
  hint: text,
});
export type Gig = z.infer<typeof gigSchema>;

// ------------------------------------------------------------------ conditions

export const FACT_PATTERN =
  /^(money|savings|debt|networth|credit|day|year|season|weekend|housing|housing_rank|rent_owed|eviction|job|employed|track|job_level|performance|days_on_job|business|stores|phase|weather|mode|friends|partner|armed|record|charged|reputation|car|fighting|stocks|collapses|city|sleeping_rough|need\.(food|sleep|health|hygiene|calm)|skill\.(labor|service|technical|people)|has\.(id_card|phone|bike|work_clothes|bus_pass|pepper_spray|handgun|bank)|flag\.[a-z][a-z0-9_]*|npc\.[a-z][a-z0-9_]*\.(met|gone|employed|trust|affection|respect|mood|romance|owes_you|you_owe))$/;

/** Example: ["money", ">=", 50] or ["housing", "in", ["motel", "couch"]]. All must hold. */
export const conditionSchema = z.tuple([
  z.string().regex(FACT_PATTERN, 'unknown fact'),
  z.enum(['==', '!=', '>=', '<=', '>', '<', 'in', 'not_in']),
  z.union([z.string(), z.number(), z.boolean(), z.array(z.union([z.string(), z.number()]))]),
]);
export type Condition = z.infer<typeof conditionSchema>;

// ---------------------------------------------------------------------- events

export const effectSchema = z.discriminatedUnion('type', [
  /** Dollars. Scaled by local prices unless `fixed` is true. */
  z.strictObject({
    type: z.literal('money'),
    amount: z.number(),
    reason: text,
    fixed: z.boolean().optional(),
  }),
  z.strictObject({ type: z.literal('need'), need, amount: z.number() }),
  z.strictObject({ type: z.literal('skill'), skill, amount: z.number() }),
  z.strictObject({ type: z.literal('credit'), amount: z.number() }),
  z.strictObject({
    type: z.literal('debt'),
    kind: z.enum(['medical', 'bill', 'personal']),
    amount: z.number().positive(),
    label: text,
  }),
  z.strictObject({ type: z.literal('item'), item, gain: z.boolean() }),
  z.strictObject({
    type: z.literal('relationship'),
    npc: id,
    trust: z.number().optional(),
    affection: z.number().optional(),
    respect: z.number().optional(),
    mood: z.number().optional(),
  }),
  z.strictObject({
    type: z.literal('remember'),
    npc: id,
    kind: id,
    weight: z.number().min(-1).max(1),
    floor: share.optional(),
    detail: text.optional(),
  }),
  /** Starts a consequence later. This is how chains are made. */
  z.strictObject({
    type: z.literal('schedule'),
    event: id,
    minDays: z.number().int().min(0),
    maxDays: z.number().int().min(0),
  }),
  z.strictObject({ type: z.literal('flag'), flag: id, value: z.number() }),
  /** Positive: the NPC now owes the player this many dollars. Negative: the player owes them. */
  z.strictObject({
    type: z.literal('npc_loan'),
    npc: id,
    amount: z.number(),
    dueDays: z.number().int().min(1),
  }),
  z.strictObject({ type: z.literal('npc_leaves'), npc: id }),
  z.strictObject({ type: z.literal('npc_job'), npc: id, employed: z.boolean() }),
  z.strictObject({ type: z.literal('performance'), amount: z.number() }),
  z.strictObject({ type: z.literal('lose_job'), reason: text }),
  z.strictObject({ type: z.literal('couch'), npc: id }),
  z.strictObject({ type: z.literal('lose_housing'), reason: text }),
  z.strictObject({ type: z.literal('time'), hours: z.number().int().min(1).max(24) }),
  /** Starts a confrontation. `opener` says what the player sees. */
  z.strictObject({
    type: z.literal('fight'),
    weapon: z.enum(['none', 'knife', 'gun']),
    robbery: z.boolean(),
    opener: text.max(260),
  }),
  /** The police arrest the player for this. */
  z.strictObject({ type: z.literal('arrest'), crime: z.enum(CRIME_IDS) }),
  z.strictObject({ type: z.literal('fighting'), amount: z.number() }),
  z.strictObject({ type: z.literal('reputation'), amount: z.number().min(-15).max(15) }),
  z.strictObject({ type: z.literal('crisis'), reason: text }),
  z.strictObject({ type: z.literal('moment'), text, weight: z.number().min(0).max(100) }),
]);
export type Effect = z.infer<typeof effectSchema>;

export const outcomeSchema = z.strictObject({
  weight: z.number().positive(),
  text,
  effects: z.array(effectSchema),
});

export const eventSchema = z.strictObject({
  id,
  category: z.enum(['health', 'work', 'housing', 'family', 'luck', 'economy', 'npc']),
  /**
   * `random` events are drawn when conditions hold. `chained` ones only come from `schedule`.
   * `stranger` ones happen when the player stops someone; `{stranger}` is that person's name.
   * `npc` ones are started by a character's own decision; there, the NPC id `self` means them.
   */
  trigger: z.enum(['random', 'chained', 'npc', 'stranger']),
  /** For `stranger` events: where they can happen. Anywhere if left out. */
  places: z.array(place).min(1).optional(),
  /** For `npc` events: the decision that leads to it. */
  initiative: z
    .enum([
      'invite_out',
      'ask_loan',
      'offer_work',
      'offer_couch',
      'give_gift',
      'share_news',
      'ask_favor',
      'betray',
      'confess',
      'move_away',
    ])
    .optional(),
  weight: z.number().positive(),
  cooldownDays: z.number().int().min(0),
  once: z.boolean(),
  conditions: z.array(conditionSchema),
  npc: id.nullable(),
  title: text.max(48),
  text: text.max(420),
  choices: z
    .array(
      z.strictObject({
        label: text.max(60),
        /** What the player should know before choosing: cost, time, risk. */
        hint: text.max(90),
        /** If these fail the choice is shown but blocked, with `blocked` as the reason. */
        conditions: z.array(conditionSchema),
        blocked: text.max(70).optional(),
        outcomes: z.array(outcomeSchema).min(1),
      }),
    )
    .min(1)
    .max(4),
});
export type EventDef = z.infer<typeof eventSchema>;
export type Outcome = z.infer<typeof outcomeSchema>;

// -------------------------------------------------------------- homes and trips

export const homeSchema = z.strictObject({
  id,
  name: text.max(40),
  kind: z.enum(['condo', 'cottage', 'bungalow', 'townhouse', 'family', 'loft', 'villa']),
  blurb: text.max(160),
  /** The building on the map. One home per lot. */
  lot: z.enum(HOME_LOTS),
  bedrooms: z.number().int().min(1).max(6),
  /** Price as a share of the city's `housing.homePrice`. */
  priceShare: z.number().min(0.5).max(6),
  /** Upkeep compared with an ordinary home of that price. */
  upkeep: z.number().min(0.5).max(2),
  /** Extra calm per night at home. */
  comfort: z.number().min(0).max(4),
});
export type Home = z.infer<typeof homeSchema>;

export const tripSchema = z.strictObject({
  id,
  name: text.max(40),
  blurb: text.max(160),
  scene: z.enum(['beach', 'mountains', 'city', 'desert', 'lake', 'snow', 'island', 'road']),
  days: z.number().int().min(1).max(14),
  /** Dollars for everything, before inflation. An estimate, so say so in `note`. */
  cost: z.number().positive(),
  note: text,
  calm: z.number().min(0).max(60),
  /** What the player hears about it afterwards. One is chosen. */
  stories: z.array(text.max(220)).min(2),
  /** Finishes the sentence "The defining moment was" on the result card. */
  moment: text.max(90),
});
export type Trip = z.infer<typeof tripSchema>;

// ------------------------------------------------------------------------ NPCs

export const npcSchema = z.strictObject({
  id,
  name: text,
  age: z.number().int().min(18),
  pronouns: z.enum(['she', 'he', 'they']),
  role: text,
  blurb: text,
  traits: z.strictObject({ generosity: share, honesty: share, ambition: share, patience: share }),
  start: z.strictObject({
    met: z.boolean(),
    trust: z.number(),
    affection: z.number(),
    respect: z.number(),
    mood: z.number(),
  }),
  employed: z.boolean(),
  romance: z.boolean(),
  canHost: z.boolean(),
  canHire: z.boolean(),
  /** What this person can do for the player when asked for help. */
  help: z.enum(['none', 'food', 'cash', 'work', 'address', 'vouch', 'training']),
  goal: z.strictObject({
    text,
    /** Average progress per month, out of 100. */
    pace: z.number().positive(),
    /** Chance each month that it falls apart in a bad economy. */
    risk: share,
    achieved: text,
    failed: text,
  }),
  schedule: z
    .array(
      z.strictObject({
        days: z.enum(['weekday', 'weekend', 'all']),
        from: z.number().int().min(0).max(23),
        to: z.number().int().min(1).max(24),
        place,
      }),
    )
    .min(1),
  links: z.array(z.strictObject({ to: id, strength: share })),
  look: z.strictObject({
    skin: z.number().int().min(0).max(5),
    hair: z.number().int().min(0).max(5),
    top: z.number().int().min(0).max(7),
    style: z.enum(['short', 'long', 'bun', 'cap', 'bald', 'curly']),
  }),
});
export type NpcDef = z.infer<typeof npcSchema>;

export const DIALOGUE_INTENTS = [
  'greet',
  'greet_warm',
  'greet_cold',
  'chat',
  'economy',
  'goal',
  'help_yes',
  'help_no',
  'gift',
  'borrow_yes',
  'borrow_no',
  'repaid',
  'lend_thanks',
  'couch_yes',
  'couch_no',
  'reference_yes',
  'reference_no',
  'flirt_yes',
  'flirt_no',
  'date_good',
  'date_flat',
  'commit_yes',
  'commit_no',
  'break_up',
  'memory',
  'money_yes',
  'money_no',
  'caught_you',
  'threatened',
] as const;
export type DialogueIntent = (typeof DIALOGUE_INTENTS)[number];

export const dialogueSchema = z.strictObject({
  id,
  /** An NPC id, or "any". */
  npc: id,
  intent: z.enum(DIALOGUE_INTENTS),
  /** For `memory` lines: the kind of memory being quoted. */
  memory: id.optional(),
  conditions: z.array(conditionSchema),
  /** May use {player}, {city}, {month}, {detail}, {from} and {goal}. */
  text: text.max(240),
});
export type DialogueLine = z.infer<typeof dialogueSchema>;

// --------------------------------------------------------------------- balance

const perHousing = z.record(housing, z.number());
const perPhase = z.record(z.enum(PHASES), z.number());

/** An invented company whose shares can be bought. */
export const stockSchema = z.strictObject({
  id,
  name: text.max(40),
  sector: text.max(30),
  blurb: text.max(140),
  /** Day-one price in dollars. */
  price: z.number().positive(),
  /** How strongly it follows the market: 1 moves with it. */
  beta: z.number().min(0).max(3),
  /** Typical yearly swing of its own, as a share of the price. */
  volatility: z.number().min(0.05).max(1.2),
  /** Yearly dividend, as a share of the price. */
  dividend: z.number().min(0).max(0.08),
  /** Headlines for a good and a bad quarter. */
  good: z.array(text.max(90)).min(1),
  bad: z.array(text.max(90)).min(1),
});
export type Stock = z.infer<typeof stockSchema>;

/** A car that can be bought, or taken. Prices are for a used one, in day-one dollars. */
export const carSchema = z.strictObject({
  id,
  name: text.max(30),
  blurb: text.max(80),
  price: z.number().positive(),
  /** 1 is ordinary. */
  speed: z.number().min(0.8).max(2),
  /** How hard it is to steal, 0-1. */
  lock: z.number().min(0).max(1),
  color: z.enum([
    ...['steel', 'teal', 'red', 'moss', 'gold', 'mist', 'ink', 'violet', 'rose', 'orange'],
  ] as const),
  shape: z.enum(['low', 'long', 'tall', 'classic']).optional(),
  /** Dollars a month to run, if not the usual. */
  month: z.number().positive().optional(),
  /** Set for cars that turn heads, 1-3. They are only ever seen in the showroom, or driven. */
  prestige: z.number().int().min(1).max(3).optional(),
});
export type Car = z.infer<typeof carSchema>;

/** A store that can be bought. Weekly figures are day-one dollars in a mid-priced city. */
export const storeSchema = z.strictObject({
  id,
  name: text.max(40),
  place,
  blurb: text.max(120),
  price: z.number().positive(),
  sales: z.number().positive(),
  /** Share of sales that goes to what is sold. */
  goods: share,
  staffHours: z.number().positive(),
  /** Rent, power and insurance. */
  fixed: z.number().positive(),
  /** How much it feels a boom or a slump: 0 not at all, below 0 the other way round. */
  cyclical: z.number().min(-1).max(1.5),
  /** Its share of the city's shopping, which is how far its prices and pay reach. */
  weight: share,
  /** What owning it does to the player's name each month. */
  reputation: z.number().min(-2).max(2).optional(),
});
export type Store = z.infer<typeof storeSchema>;

/** Something a rich player can pay for that changes the whole city. Effects are per month. */
export const projectSchema = z.strictObject({
  id,
  name: text.max(40),
  blurb: text.max(140),
  cost: z.number().positive(),
  months: z.number().int().min(1).max(24),
  reputation: z.number().min(-15).max(15),
  effects: z.strictObject({
    /** -1 to 1: pulls the economy towards a slump or a boom, and moves job openings. */
    confidence: z.number().min(-1).max(1).optional(),
    prices: z.number().min(-0.03).max(0.03).optional(),
    wages: z.number().min(-0.03).max(0.03).optional(),
    rents: z.number().min(-0.03).max(0.03).optional(),
  }),
  /** `{name}` is the player. */
  headline: text.max(110),
});
export type Project = z.infer<typeof projectSchema>;

export const AISLES = [
  'snacks',
  'care',
  'clothes',
  'electronics',
  'home',
  'gifts',
  'hobby',
  'sport',
  'jewelry',
  'travel',
  'tickets',
] as const;
/** Something on a shelf. */
export const goodSchema = z.strictObject({
  id,
  name: text.max(32),
  blurb: text.max(80),
  price: z.number().positive(),
  aisle: z.enum(AISLES),
  places: z.array(z.enum(PLACE_IDS)).min(1),
  /** What it does once, on the day it is bought. */
  use: z.strictObject({
    food: z.number().optional(),
    sleep: z.number().optional(),
    health: z.number().optional(),
    hygiene: z.number().optional(),
    calm: z.number().optional(),
  }),
  /** Set for things that are kept: the calm they bring each day. */
  comfort: z.number().min(0).max(1).optional(),
  /** Furniture and the like, which needs a home of one's own. */
  needsRoom: z.boolean().optional(),
});
export type Good = z.infer<typeof goodSchema>;

/** The one thing each shop is known for: a short game, once a day, with a prize for doing well. */
export const spotSchema = z.strictObject({
  id,
  place: z.enum(PLACE_IDS),
  title: text.max(32),
  blurb: text.max(110),
  /** How whoever is behind the counter greets people. */
  keeper: text.max(110),
  kind: z.enum(['timing', 'targets', 'memory', 'push', 'luck']),
  /** 1 is ordinary. Higher is harder. */
  pace: z.number().min(0.5).max(2),
  cost: z.number().min(0),
  hours: z.number().int().min(0).max(2),
  /** First hour open, and the hour it shuts. Past 24 is after midnight. */
  open: z.tuple([z.number().int(), z.number().int()]),
  /** From worst to best. */
  prizes: z
    .array(
      z.strictObject({
        text: text.max(120),
        money: z.number().min(0).optional(),
        food: z.number().optional(),
        calm: z.number().optional(),
        hygiene: z.number().optional(),
        skill: z.enum(SKILL_IDS).optional(),
        gain: z.number().min(0).max(1).optional(),
        fighting: z.number().min(0).max(2).optional(),
        name: z.number().min(0).max(1).optional(),
      }),
    )
    .length(4),
});
export type Spot = z.infer<typeof spotSchema>;

/** What the people in the street are made of. */
const residentsSchema = z.strictObject({
  firstNames: z.array(text).min(20),
  lastNames: z.array(text).min(20),
  works: z.array(text).min(10),
  lines: z.strictObject({
    first: z.array(text).min(3),
    again: z.array(text).min(3),
    warm: z.array(text).min(3),
    cold: z.array(text).min(3),
    /** Said out loud in the street, over their heads. */
    street: z.strictObject({
      chat: z.array(text.max(60)).min(3),
      angry: z.array(text.max(60)).min(3),
      clerk: z.array(text.max(60)).min(3),
      wronged: z.array(text.max(60)).min(3),
      fight: z.array(text.max(60)).min(3),
      hurt: z.array(text.max(60)).min(3),
      flee: z.array(text.max(60)).min(3),
      lost: z.array(text.max(60)).min(3),
      hello: z.array(text.max(60)).min(3),
      sorry: z.array(text.max(60)).min(3),
      question: z.array(text.max(60)).min(3),
      reply: z.array(text.max(60)).min(3),
      home: z.array(text.max(60)).min(3),
      trespass: z.array(text.max(60)).min(3),
    }),
  }),
});

const crimeRule = z.strictObject({
  felony: z.boolean(),
  jailDays: z.number().int(),
  fine: z.number(),
  bail: z.number(),
  /** Added to how hard the police look when the player gets away. */
  heat: z.number(),
});
/** Somebody to be on day one. Whatever is left out is as usual. */
const personSchema = z.strictObject({
  id: z.string(),
  name: z.string(),
  skills: z.partialRecord(skill, z.number()),
  needs: z.partialRecord(need, z.number()),
  fighting: z.number().optional(),
  reputation: z.number().optional(),
  credit: z.number().optional(),
  items: z.array(item),
  /** Days worked before, by kind of work. */
  experience: z.record(z.string(), z.number().int()),
  /** The first job, for those who begin with one. */
  job: z.string(),
});
export type Person = z.infer<typeof personSchema>;
export const balanceSchema = z.strictObject({
  stocks: z.strictObject({
    earningsJump: z.number(),
    failBelow: z.number(),
  }),
  crime: z.strictObject({
    robberyChance: share,
    robberyChanceOutside: share,
    knifeShare: share,
    gunShare: share,
    trainCost: z.number(),
    trainGain: z.number(),
    sprayCost: z.number(),
    gunCost: z.number(),
    shotgunCost: z.number(),
    rifleCost: z.number(),
    batCost: z.number(),
    /** Fixing a car of one's own after the police have run it off the road. */
    wreckCost: z.number(),
    /** What is in a till, from and to, and how many stars taking it brings. */
    tills: z.partialRecord(
      z.enum(PLACE_IDS),
      z.strictObject({ from: z.number(), to: z.number(), stars: z.number().int().min(1).max(5) }),
    ),
    permitCost: z.number(),
    permitDays: z.number().int(),
    lawyerCost: z.number(),
    unlicensedStopPerDay: share,
    shotDeathShare: share,
    /** Chance per day that someone checks the plates of a stolen car. */
    platesPerDay: share,
    escapeChance: share,
    /** Added to a full sentence for having run. */
    ranShare: share,
    rules: z.record(z.enum(CRIME_IDS), crimeRule),
    /** Days between paying for a handgun and taking it home, and whether carrying needs a permit. */
    gunLaw: z.record(
      z.string(),
      z.strictObject({
        waitDays: z.number().int(),
        permit: z.boolean(),
        /** A license from the police before buying. */
        license: z.boolean(),
        /** Years an assault conviction bars someone from buying, felony or not. */
        assaultBarYears: z.number().int(),
      }),
    ),
  }),
  /** Owning stores, and what money can do to a city. */
  empire: z.strictObject({
    /** Net worth in day-one dollars from which the interface brings it up. */
    unlock: z.number(),
    loanShare: share,
    loanApr: z.number(),
    loanMonths: z.number().int(),
    minCredit: z.number(),
    /** Net worth a lender wants to see, as a share of the price. */
    netWorthShare: share,
    prices: z.record(
      z.enum(PRICE_LEVELS),
      z.strictObject({ price: z.number(), traffic: z.number(), standing: z.number() }),
    ),
    pay: z.record(z.enum(PAY_LEVELS), z.strictObject({ cost: z.number(), standing: z.number() })),
    /** Wages plus what an employer pays on top. */
    payrollShare: z.number(),
    /** Share of the way to where it is heading that a store's standing moves each week. */
    standingPace: share,
    luck: z.tuple([z.number(), z.number()]),
    tax: share,
    renovateCost: share,
    renovateGain: share,
    renovateMost: z.number().int(),
    saleFee: share,
    valueByPhase: perPhase,
    /** Per week, in a store that pays badly and is known for it. */
    strikeChance: share,
    /** The most all stores together can move the city's prices and wages in a month. */
    pricePush: z.number(),
    wagePush: z.number(),
    mostProjects: z.number().int(),
    radioDiscount: share,
    /** Cars one home has room for. */
    garage: z.number().int(),
  }),
  street: z.strictObject({
    /** Insurance, gas and repairs for a car. */
    carMonth: z.number(),
    /** What a buyer of stolen cars pays, as a share of the price. */
    stolenShare: share,
  }),
  needs: z.strictObject({
    foodPerHour: z.number(),
    foodPerHourAsleep: z.number(),
    sleepPerHour: z.number(),
    hygienePerDay: z.number(),
    lowNeed: z.number(),
    healthLossPerHour: z.number(),
    healthGainPerHour: z.number(),
    calmBase: z.number(),
    calmRoughPerNight: z.number(),
    calmDebtPerDay: z.number(),
    calmIsolationPerDay: z.number(),
    calmRecoverPerDay: z.number(),
  }),
  start: z.strictObject({
    needs: z.record(need, z.number()),
    skills: z.record(skill, z.number()),
    credit: z.number(),
  }),
  /** Who a player can be on day one. The first is everybody's usual start. Estimates, all of them. */
  people: z.array(personSchema).min(1),
  meals: z.record(
    z.enum(['free', 'cheap', 'home', 'restaurant']),
    z.strictObject({
      food: z.number(),
      calm: z.number(),
      health: z.number(),
      hours: z.number().int().min(1),
    }),
  ),
  housing: z.strictObject({
    sleepPerHour: perHousing,
    calmPerNight: perHousing,
    robberyChance: z.number(),
    robberyShare: z.number(),
    shelterFirstHour: z.number().int(),
    shelterLastHour: z.number().int(),
    shelterChance: z.number(),
    shelterChanceLossPerHour: z.number(),
    depositMonths: z.number(),
    minCredit: z.record(z.string(), z.number()),
    incomeMultiple: z.number(),
    lateGraceDays: z.number().int(),
    noticeDays: z.number().int(),
    courtDays: z.number().int(),
    lateFeeShare: z.number(),
    couchDays: z.number().int(),
    downPaymentShare: z.number(),
    homeUpkeepShare: z.number(),
    partnerRentShare: z.number(),
  }),
  /** Utilities, insurance, clothes and the rest. Dollars a month, plus a share of income. */
  living: z.strictObject({
    billsByHousing: perHousing,
    incomeShare: z.number(),
    incomeFloor: z.number(),
  }),
  hospital: z.strictObject({
    hours: z.number().int(),
    billShare: z.number(),
    jobLossChance: z.number(),
    secondCollapseDays: z.number().int(),
  }),
  work: z.strictObject({
    wageShareOfMedian: z.number(),
    performanceStart: z.number(),
    performanceDrift: z.number(),
    raiseShare: z.number(),
    /** The most a raise can reach, as a share of the local median. */
    wageCeiling: z.number(),
    raiseEveryDays: z.number().int(),
    hustlePay: z.number().min(0).max(0.1),
    /** From being told a job is going to its last day, and the pay handed over then. */
    noticeDays: z.number().int(),
    severanceWeeks: z.number(),
    fireBelow: z.number(),
    maxWarnings: z.number().int(),
    applyHours: z.number().int(),
    /** How much a shift teaches, compared with the job files. */
    skillPace: z.number(),
    /** Days before the same employer will look at you again, by job level. */
    reapplyDays: z.tuple([z.number(), z.number(), z.number()]),
    skillDiminish: z.number(),
    phoneBonus: z.number(),
    referenceBonus: z.number(),
    referenceFrom: z.number().min(0).max(100),
    openingsByPhase: perPhase,
    layoffsByPhase: perPhase,
    dayLaborByPhase: perPhase,
  }),
  study: z.strictObject({
    libraryPerHour: z.number(),
    classPerHour: z.number(),
    hours: z.number().int(),
  }),
  business: z.record(
    z.enum(['food_cart', 'cleaning', 'repair_shop']),
    z.strictObject({
      startup: z.number(),
      skill,
      minSkill: z.number(),
      revenuePerHour: z.number(),
      costShare: z.number(),
      fixedPerWeek: z.number(),
      place,
    }),
  ),
  businessDemand: perPhase,
  businessFailWeeks: z.number().int(),
  /** Lowest and highest share of the usual takings in a random week. */
  businessLuck: z.tuple([z.number(), z.number()]),
  employeeHours: z.number(),
  employeeWageShare: z.number(),
  economy: z.strictObject({
    leave: perPhase,
    toWorse: perPhase,
    warningMonths: z.tuple([z.number().int(), z.number().int()]),
    inflation: perPhase,
    fundReturn: perPhase,
    fundVolatility: z.number(),
    rentLag: z.number(),
    wageLag: z.number(),
  }),
  credit: z.strictObject({
    paydayMax: z.number(),
    cardLimit: z.number(),
    cardMinScore: z.number(),
    personalMax: z.number(),
    personalMinScore: z.number(),
    onTime: z.number(),
    missed: z.number(),
    eviction: z.number(),
  }),
  npc: z.strictObject({
    memoryHalfLifeDays: z.number(),
    gossipShare: z.number(),
    gossipChancePerDay: z.number(),
    neglectPerDay: z.number(),
    initiativePerDay: z.number(),
    decisionNoise: z.number(),
  }),
  events: z.strictObject({
    chanceByHousing: perHousing,
    minGapHours: z.number().int(),
  }),
  modes: z.strictObject({
    weekStableDays: z.number().int(),
    monthExpenseMonths: z.number(),
  }),
  endings: z.strictObject({
    rich: z.number(),
    comfortable: z.number(),
    stable: z.number(),
    lovedAffection: z.number(),
    lovedCount: z.number().int(),
  }),
});
export type Balance = z.infer<typeof balanceSchema>;

// ------------------------------------------------------------------- game data

export interface RawGameData {
  cities: unknown[];
  national: unknown;
  jobs: unknown[];
  gigs: unknown[];
  npcs: unknown[];
  dialogue: unknown[];
  events: unknown[];
  homes: unknown[];
  trips: unknown[];
  stocks: unknown[];
  cars: unknown[];
  goods: unknown[];
  spots: unknown[];
  stores: unknown[];
  projects: unknown[];
  residents: unknown;
  balance: unknown;
}

export interface GameData {
  cities: Record<string, City>;
  national: National;
  jobs: Job[];
  gigs: Gig[];
  npcs: NpcDef[];
  dialogue: DialogueLine[];
  events: EventDef[];
  /** Cheapest first. */
  homes: Home[];
  trips: Trip[];
  stocks: Stock[];
  /** Cheapest first. */
  cars: Car[];
  goods: Good[];
  spots: Spot[];
  /** Cheapest first. */
  stores: Store[];
  projects: Project[];
  residents: z.infer<typeof residentsSchema>;
  balance: Balance;
}

function check<T>(schema: z.ZodType<T>, value: unknown, where: string): T {
  const result = schema.safeParse(value);
  if (!result.success) throw new Error(`Bad data in ${where}:\n${z.prettifyError(result.error)}`);
  return result.data;
}

function checkAll<T extends { id: string }>(
  schema: z.ZodType<T>,
  values: unknown[],
  kind: string,
): T[] {
  const seen = new Set<string>();
  return values.map((value, index) => {
    const name = (value as { id?: unknown } | null)?.id;
    const parsed = check(schema, value, `${kind} "${typeof name === 'string' ? name : index}"`);
    if (seen.has(parsed.id))
      throw new Error(`Bad data: two ${kind} entries share id "${parsed.id}"`);
    seen.add(parsed.id);
    return parsed;
  });
}

/** Validates everything, including references between files. Throws a readable error. */
export function buildGameData(raw: RawGameData): GameData {
  const byId = <T extends { id: string }>(items: T[]): T[] =>
    items.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  // Sorting makes runs independent of the order in which files are discovered.
  const cities = byId(checkAll(citySchema, raw.cities, 'city'));
  const jobs = byId(checkAll(jobSchema, raw.jobs, 'job'));
  const gigs = byId(checkAll(gigSchema, raw.gigs, 'gig'));
  const npcs = byId(checkAll(npcSchema, raw.npcs, 'npc'));
  const dialogue = byId(checkAll(dialogueSchema, raw.dialogue, 'dialogue'));
  const events = byId(checkAll(eventSchema, raw.events, 'event'));
  const homes = byId(checkAll(homeSchema, raw.homes, 'home')).sort(
    (a, b) => a.priceShare - b.priceShare,
  );
  const balance = check(balanceSchema, raw.balance, 'balance.json');
  for (const { id: city } of cities) {
    if (!balance.crime.gunLaw[city]) {
      throw new Error(`Bad data: balance.json has no crime.gunLaw for "${city}"`);
    }
  }
  const stocks = byId(checkAll(stockSchema, raw.stocks, 'stock'));
  const cars = byId(checkAll(carSchema, raw.cars, 'car')).sort((a, b) => a.price - b.price);
  const goods = byId(checkAll(goodSchema, raw.goods, 'good')).sort((a, b) => a.price - b.price);
  const spots = byId(checkAll(spotSchema, raw.spots, 'spot'));
  const stores = byId(checkAll(storeSchema, raw.stores, 'store')).sort((a, b) => a.price - b.price);
  const projects = byId(checkAll(projectSchema, raw.projects, 'project')).sort(
    (a, b) => a.cost - b.cost,
  );
  const trips = byId(checkAll(tripSchema, raw.trips, 'trip')).sort((a, b) => a.cost - b.cost);

  // An empty list means files were not found, not that the author wanted none.
  for (const [kind, list] of Object.entries({
    ...{
      cities,
      jobs,
      gigs,
      npcs,
      dialogue,
      events,
      homes,
      trips,
      stocks,
      cars,
      goods,
      spots,
      stores,
      projects,
    },
  })) {
    if (list.length === 0) throw new Error(`Bad data: no ${kind} were found`);
  }

  if (new Set(spots.map((s) => s.place)).size !== spots.length) {
    throw new Error('Bad data: two spots share a place');
  }
  if (new Set(homes.map((h) => h.lot)).size !== homes.length) {
    throw new Error('Bad data: two homes share a lot');
  }

  const npcIds = new Set(npcs.map((n) => n.id));
  const eventIds = new Set(events.map((e) => e.id));
  let selfAllowed = false;
  const needNpc = (npc: string, where: string): void => {
    if (selfAllowed && npc === 'self') return;
    if (!npcIds.has(npc)) throw new Error(`Bad data: ${where} names unknown NPC "${npc}"`);
  };
  const checkConditions = (conditions: Condition[], where: string): void => {
    for (const [fact] of conditions) {
      if (fact.startsWith('npc.')) needNpc(fact.split('.')[1]!, where);
    }
  };
  for (const npc of npcs) for (const link of npc.links) needNpc(link.to, `npc "${npc.id}"`);
  for (const line of dialogue) {
    if (line.npc !== 'any') needNpc(line.npc, `dialogue "${line.id}"`);
    checkConditions(line.conditions, `dialogue "${line.id}"`);
  }
  // A follow-up scheduled by an NPC's event is about that same NPC.
  const inheritsSelf = new Set(
    events
      .filter((e) => e.trigger === 'npc')
      .flatMap((e) => e.choices.flatMap((c) => c.outcomes.flatMap((o) => o.effects)))
      .flatMap((effect) => (effect.type === 'schedule' ? [effect.event] : [])),
  );
  for (const event of events) {
    const where = `event "${event.id}"`;
    if ((event.trigger === 'npc') !== (event.initiative !== undefined)) {
      throw new Error(`Bad data: ${where} needs "initiative" exactly when its trigger is "npc"`);
    }
    if (event.places && event.trigger !== 'stranger') {
      throw new Error(`Bad data: ${where} has "places", which only strangers use`);
    }
    selfAllowed = event.trigger === 'npc' || inheritsSelf.has(event.id);
    if (event.npc !== null) needNpc(event.npc, where);
    checkConditions(event.conditions, where);
    for (const choice of event.choices) {
      checkConditions(choice.conditions, where);
      for (const outcome of choice.outcomes) {
        for (const effect of outcome.effects) {
          if ('npc' in effect) needNpc(effect.npc, where);
          if (effect.type === 'schedule' && !eventIds.has(effect.event)) {
            throw new Error(`Bad data: ${where} schedules unknown event "${effect.event}"`);
          }
        }
      }
    }
  }
  return {
    cities: Object.fromEntries(cities.map((c) => [c.id, c])),
    national: check(nationalSchema, raw.national, 'national.json'),
    jobs,
    gigs,
    npcs,
    dialogue,
    events,
    homes,
    trips,
    stocks,
    cars,
    goods,
    spots,
    stores,
    projects,
    residents: check(residentsSchema, raw.residents, 'residents.json'),
    balance,
  };
}
