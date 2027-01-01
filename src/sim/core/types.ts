/**
 * Shared contracts for the whole game. Frozen after the foundation phase:
 * change them only with the lead's agreement, because every system depends on them.
 */

export type Cents = number; // always an integer
export type Mode = 'day' | 'week' | 'month';

export const NEED_IDS = ['food', 'sleep', 'health', 'hygiene', 'calm'] as const;
export type NeedId = (typeof NEED_IDS)[number];

export const SKILL_IDS = ['labor', 'service', 'technical', 'people'] as const;
export type SkillId = (typeof SKILL_IDS)[number];

export const DIFFICULTIES = ['easy', 'normal', 'hard'] as const;
export type Difficulty = (typeof DIFFICULTIES)[number];
/** What every loss of food, sleep, health, hygiene and calm is multiplied by. */
export const NEED_LOSS: Record<Difficulty, number> = { easy: 0.5, normal: 1, hard: 1.4 };

export const PLACE_IDS = [
  'shelter',
  'labor_office',
  'diner',
  'park',
  'library',
  'clinic',
  'bank',
  'loan_shop',
  'market',
  'motel',
  'apartments',
  'offices',
  'county',
  'bus_stop',
  'realty',
  'airport',
  'college',
  'hospital',
  'cafe',
  'gym',
  'mall',
  'warehouse',
  'hotel',
  'tower',
  'theater',
  'restaurant',
  'gun_shop',
  'police',
  'car_lot',
  'school',
  'courthouse',
  'fire_station',
  'pharmacy',
  'laundromat',
  'post_office',
  'gas_station',
  'garage',
  'barber',
  'museum',
  'stadium',
  'nightclub',
  'factory',
  'port',
  'radio',
  'farm',
  /** The player's own home, once they have bought one. */
  'home',
] as const;
export type PlaceId = (typeof PLACE_IDS)[number];

/** Buildings on the map that can be bought. Each home in the data files sits on one. */
/** How large a shared world is. A life alone is always lived in a `city`. */
export const WORLD_SIZES = ['town', 'city', 'metro', 'giant'] as const;
export type WorldSize = (typeof WORLD_SIZES)[number];

export const HOME_LOTS = [
  'lot_1',
  'lot_2',
  'lot_3',
  'lot_4',
  'lot_5',
  'lot_6',
  'lot_7',
  'lot_8',
  'lot_9',
  'lot_10',
  'lot_11',
  'lot_12',
  'lot_13',
  'lot_14',
  'lot_15',
  'lot_16',
  'lot_17',
  'lot_18',
  'lot_19',
  'lot_20',
  'lot_21',
  'lot_22',
  'lot_23',
  'lot_24',
] as const;
export type HomeLot = (typeof HOME_LOTS)[number];

/** Down payments a lender accepts, in percent. */
export const DOWN_PAYMENTS = [5, 10, 20] as const;
export type DownPayment = (typeof DOWN_PAYMENTS)[number];

/** Ordered from worst to best. */
export const HOUSING_IDS = [
  'street',
  'shelter',
  'couch',
  'motel',
  'shared_room',
  'studio',
  'one_bedroom',
  'owned',
] as const;
export type HousingId = (typeof HOUSING_IDS)[number];

export const ITEM_IDS = [
  'id_card',
  'phone',
  'bike',
  'work_clothes',
  'bus_pass',
  'pepper_spray',
  'handgun',
  'shotgun',
  'rifle',
  'bat',
] as const;
export type ItemId = (typeof ITEM_IDS)[number];
export const GUNS = ['handgun', 'shotgun', 'rifle'] as const;
export type Gun = (typeof GUNS)[number];
/** What the player hits or shoots with. */
export type Arm = 'fist' | 'bat' | Gun;

export const PHASES = ['boom', 'normal', 'slowdown', 'recession'] as const;
export type Phase = (typeof PHASES)[number];

export type MealId = 'free' | 'cheap' | 'home' | 'restaurant';
export type DebtKind =
  'payday' | 'credit_card' | 'personal' | 'medical' | 'bill' | 'mortgage' | 'store';
export type BusinessKind = 'food_cart' | 'cleaning' | 'repair_shop';
export type Weather = 'clear' | 'rain' | 'heat' | 'cold';
export type TalkTopic =
  | 'chat'
  | 'help'
  | 'gift'
  | 'borrow'
  | 'repay'
  | 'ask_couch'
  | 'ask_reference'
  | 'flirt'
  | 'date'
  | 'commit'
  | 'break_up'
  | 'ask_money'
  | 'steal'
  | 'threaten';

export interface Activity {
  /** Things done well so far, in a shift. */
  hustled?: number;
  type:
    | 'sleep'
    | 'work'
    | 'gig'
    | 'business'
    | 'study'
    | 'errand'
    | 'eat'
    | 'wash'
    | 'social'
    | 'wait'
    | 'trip'
    | 'jail';
  label: string;
  hoursLeft: number;
  hoursTotal: number;
  /** What the activity is about: a gig, meal, skill, NPC or sleeping place id. */
  ref: string;
}

export interface EvictionState {
  stage: 'notice' | 'court';
  /** Hour at which the next stage happens. */
  nextHour: number;
  owed: Cents;
}

export interface HousingState {
  id: HousingId;
  sinceHour: number;
  /** Agreed rent per period, fixed until the lease renews. */
  rent: Cents;
  periodDays: 0 | 7 | 30;
  nextDueHour: number;
  leaseEndsHour: number;
  owed: Cents;
  deposit: Cents;
  eviction: EvictionState | null;
  /** NPC who lets the player stay, or who shares the home. */
  hostNpc: string | null;
  partnerShares: boolean;
  /** Purchase price for an owned home, indexed by the rent index when bought. */
  homeValue: Cents;
  /** Which home they own, if any. */
  homeId: string | null;
}

export interface JobState {
  id: string;
  startedHour: number;
  hourlyWage: Cents;
  performance: number; // 0-100
  warnings: number;
  daysWorked: number;
  lastShiftDay: number;
  unpaidGross: Cents;
  lastRaiseHour: number;
  /** Hours paid since the last payday, for overtime. */
  weekHours?: number;
  /** Set when the usual hours clashed with another job. */
  shiftStart?: number;
  /** Set once the player has been told the job is going: the hour it ends. */
  endsHour?: number;
  /** They have asked to be kept on. It can be asked once. */
  pleaded?: boolean;
}

export interface BusinessState {
  kind: BusinessKind;
  startedHour: number;
  reputation: number; // 0-100
  employeeNpc: string | null;
  invested: Cents;
  weekRevenue: Cents;
  weekHours: number;
  lastProfit: Cents;
  losingWeeks: number;
}

export const PRICE_LEVELS = ['low', 'fair', 'high'] as const;
export type PriceLevel = (typeof PRICE_LEVELS)[number];
export const PAY_LEVELS = ['low', 'fair', 'good'] as const;
export type PayLevel = (typeof PAY_LEVELS)[number];
/** A store the player owns and somebody else runs. */
export interface StoreState {
  sinceHour: number;
  paid: Cents;
  /** What it would sell for today. */
  value: Cents;
  price: PriceLevel;
  pay: PayLevel;
  /** 0-100: what customers and staff think of it. 50 is ordinary. */
  standing: number;
  renovated: number;
  lastProfit: Cents;
}

export interface Routine {
  meals: 'cheap' | 'home' | 'restaurant';
  freeTime: 'rest' | 'study' | 'friends' | 'extra_work';
  studySkill: SkillId;
  /** Percent of spare money sent to debts, savings and the index fund. */
  extraToDebt: number;
  extraToSavings: number;
  extraToFund: number;
  /** Months of costs kept at hand before anything is put away. */
  buffer?: number;
}

/** Ordered from least to most serious. */
export const CRIME_IDS = [
  'shoplifting',
  'theft',
  'weapon',
  'assault',
  'car_theft',
  'robbery',
  'escape',
  'shooting',
  'killing',
] as const;
export type CrimeId = (typeof CRIME_IDS)[number];
export type Weapon = 'none' | 'knife' | 'gun';

export interface LawState {
  record: 'none' | 'misdemeanor' | 'felony';
  arrests: number;
  jailDays: number;
  /** What the player is accused of, and the day they are due in court. */
  charge: { crime: CrimeId; day: number; selfDefense: boolean; ran: boolean } | null;
  /** The days being served right now. */
  term: { left: number; total: number } | null;
  /** Days left over from a term the player walked out of. */
  unserved: number;
  /** 0-100: how hard the police are looking, and for what. Fades with time. */
  wanted: number;
  wantedFor: CrimeId | null;
  /** A gun that is paid for, and the day the shop may hand it over. */
  gunReadyDay: number | null;
  /** Which one that is. A handgun if left out. */
  gunReady?: Gun;
  permitDay: number | null;
  /** The paper some states want before they let anyone buy a handgun. */
  buyerLicense: boolean;
  /** Day of the last assault conviction. */
  assaultDay: number | null;
  carrying: boolean;
}

/** A confrontation or a day in court. It is shown and answered like an event. */
export type Scene =
  | {
      kind: 'fight';
      /** True if the player began it. */
      started: boolean;
      weapon: Weapon;
      /** They want money, and stop once they have it. */
      robbery: boolean;
      /** 0-100. At zero they are done. */
      theirHealth: number;
      theirSkill: number;
      drawn: boolean;
      text: string;
    }
  | {
      /** The police are after the player. */
      kind: 'chase';
      crime: CrimeId;
      selfDefense: boolean;
      /** How far ahead the player is: below 0 is caught, 3 is away. */
      gap: number;
      hid: boolean;
      ran: boolean;
      text: string;
      /** 1-5: how much they want the player. Worked out from the crime if left out. */
      stars?: number;
      /** Taken from a till, and only kept by getting away. */
      loot?: Cents;
    }
  /** Choosing how to spend the next days inside. */
  | { kind: 'jail'; text: string }
  | { kind: 'court'; crime: CrimeId; selfDefense: boolean; ran: boolean };

export interface CarState {
  id: string;
  stolen: boolean;
  sinceHour: number;
  paid: Cents;
}

export interface PlayerState {
  name: string;
  sprite: number;
  needs: Record<NeedId, number>;
  skills: Record<SkillId, number>;
  /** 0-100. Self-defense, from training and from experience. */
  fighting: number;
  law: LawState;
  /** 0-100: what people who have never met the player have heard. 50 is nothing at all. */
  reputation: number;
  car: CarState | null;
  /** Further cars, kept at the player's own home. */
  garage: CarState[];
  items: ItemId[];
  /** What they would rather fight with, if they have it on them. */
  weapon?: Arm;
  /** Set while the player lets the hours run to something, looking after themselves on the way. */
  skip?: { until: number; to: 'shift' | 'morning' } | null;
  /** Things bought and kept, by id in goods.json, and how many. */
  things: Record<string, number>;
  place: PlaceId;
  /** On the street, near `place` but not in it. */
  outside: boolean;
  housing: HousingState;
  job: JobState | null;
  /** Further jobs held at the same time. */
  otherJobs: JobState[];
  business: BusinessState | null;
  /** Stores owned, by id in stores.json. */
  stores: Record<string, StoreState>;
  routine: Routine;
  activity: Activity | null;
  /** Hours at which the player collapsed. */
  collapses: number[];
  /** Days worked per job track, used as experience. */
  experience: Record<string, number>;
  mealsAtHome: number;
  hasShelterBed: boolean;
  /** Days on which a daily thing was last done, keyed by name. */
  lastDone: Record<string, number>;
}

export interface Debt {
  id: number;
  kind: DebtKind;
  balance: Cents;
  apr: number; // percent
  minPayment: Cents;
  nextDueHour: number;
  missed: number;
  label: string;
  /** For a store loan: the store the bank takes if it is not paid. */
  store?: string;
}

/** One change to the money the player holds: cash, bank and savings together. */
export interface LedgerEntry {
  hour: number;
  amount: Cents;
  reason: string;
  balance: Cents;
}

export interface FinanceState {
  cash: Cents;
  bank: Cents;
  hasBank: boolean;
  savings: Cents;
  /** Shares of the index fund. Value is shares times the fund price. */
  fundShares: number;
  /** Shares of single companies, and what was paid for them. */
  stocks: Record<string, { shares: number; paid: Cents }>;
  debts: Debt[];
  nextDebtId: number;
  credit: number; // 300-850
  ledger: LedgerEntry[];
  /** Older ledger entries, totalled by month and reason so saves stay small. */
  ledgerArchive: Record<string, Record<string, Cents>>;
  /** Work income per day, last 60 days, newest last. */
  incomeByDay: Cents[];
  taxesPaid: Cents;
  netWorthHistory: { day: number; value: Cents }[];
}

export interface EconomyState {
  phase: Phase;
  monthsInPhase: number;
  nextPhase: { phase: Phase; inMonths: number } | null;
  priceIndex: number;
  wageIndex: number;
  rentIndex: number;
  fundPrice: number;
  lastFundReturn: number;
  /** Share prices in cents, newest last. A price of zero means the company failed. */
  stocks: Record<string, { price: number; history: number[] }>;
  headlines: { hour: number; text: string }[];
  /** What the player is paying to change about the city, and the months it still runs. */
  projects: Record<string, number>;
}

export interface Memory {
  kind: string;
  hour: number;
  /** -1 (terrible) to 1 (wonderful). */
  weight: number;
  /** Share of the weight that never fades, 0-1. */
  floor: number;
  source: 'direct' | 'gossip';
  fromNpc: string | null;
  detail: string;
}

export interface NewMemory {
  kind: string;
  weight: number;
  floor?: number;
  detail?: string;
}

export type RomanceStage = 'none' | 'interest' | 'dating' | 'partner' | 'ended';

export interface NpcState {
  met: boolean;
  mood: number; // 0-100
  trust: number; // 0-100
  affection: number; // 0-100
  respect: number; // 0-100
  memories: Memory[];
  goalProgress: number; // 0-100
  goalStatus: 'active' | 'achieved' | 'failed';
  employed: boolean;
  gone: boolean;
  romance: RomanceStage;
  lastContactHour: number;
  /** Positive: the NPC owes the player. Negative: the player owes the NPC. */
  loan: Cents;
  loanDueHour: number;
  /** Ids of dialogue lines already said, to avoid repeats. */
  said: string[];
  lastDecisionHour: number;
}

/** Someone on the street. They have a face and a name, and are gone when the talk is over. */
export interface Stranger {
  name: string;
  look: {
    skin: number;
    hair: number;
    top: number;
    style: 'short' | 'long' | 'bun' | 'cap' | 'bald' | 'curly';
  };
}

/** What someone from the street thinks of the player. Only kept once they have met. */
export interface Resident {
  /** 0-100. 50 is a stranger. */
  trust: number;
  met: number;
  last: number;
  talks: number;
  /** What they would bring up first. */
  note: 'helped' | 'asked' | 'stole' | 'robbed' | 'fought' | null;
}

export interface PendingEvent {
  eventId: string;
  hour: number;
  /** The character it is about, if any. */
  npc: string | null;
  stranger?: Stranger;
}

export interface NoticeEntry {
  hour: number;
  tone: 'good' | 'bad' | 'info';
  text: string;
}

export interface Moment {
  hour: number;
  weight: number;
  text: string;
}

export interface EventState {
  pending: PendingEvent | null;
  /** Result text of the last choice, shown until the next action. */
  lastOutcome: { eventId: string; choice: string; text: string } | null;
  /** The last thing an NPC said to the player. */
  speech: { npc: string; text: string; hour: number } | null;
  scheduled: { eventId: string; atHour: number; npc: string | null }[];
  history: Record<string, { count: number; lastHour: number }>;
  flags: Record<string, number>;
  notices: NoticeEntry[];
  moments: Moment[];
  lastRandomHour: number;
  /** Good moments reached, oldest first. Absent in a run saved before they existed. */
  milestones?: { id: string; hour: number; title: string; text: string }[];
}

export interface WorldState {
  weather: Weather;
  temperature: number; // degrees F
}

/** Why each need changed, today and yesterday, so the interface can explain it. */
export type NeedReasons = Record<NeedId, Record<string, number>>;

export type EndingId =
  | 'rich'
  | 'rich_alone'
  | 'comfortable'
  | 'stable'
  | 'paycheck'
  | 'broke_loved'
  | 'back_to_start'
  | 'collapsed'
  | 'killed'
  | 'prison'
  | 'walked_away';

export interface EndingResult {
  id: EndingId;
  title: string;
  text: string;
  hour: number;
  netWorth: Cents;
  definingMoment: string;
  causes: string[];
}

export interface GameState {
  version: number;
  seed: string;
  rngState: number;
  hour: number;
  mode: Mode;
  cityId: string;
  /** How fast needs run down. Absent means normal. */
  difficulty?: Difficulty;
  /** Set when this life is lived in a world with other players. */
  shared?: boolean;
  player: PlayerState;
  finance: FinanceState;
  economy: EconomyState;
  npcs: Record<string, NpcState>;
  events: EventState;
  scene: Scene | null;
  /** People met in the street, by their number. */
  known: Record<number, Resident>;
  world: WorldState;
  reasons: { today: NeedReasons; yesterday: NeedReasons };
  ending: EndingResult | null;
}

export type Action =
  | { type: 'travel'; place: PlaceId }
  | { type: 'step_out' }
  /** Eat, wash and sleep as needed until the next shift, or until morning. */
  | { type: 'skip'; to: 'shift' | 'morning' }
  | { type: 'wait'; hours: number }
  | { type: 'sleep'; where: 'rough' | 'home' }
  | { type: 'shelter_bed' }
  | { type: 'eat'; meal: MealId }
  | { type: 'buy_groceries' }
  | { type: 'wash'; where: 'home' | 'shelter' | 'motel' }
  | { type: 'relax' }
  | { type: 'see_doctor' }
  | { type: 'rent'; housing: HousingId }
  | { type: 'buy_home'; home: string; down: DownPayment }
  | { type: 'vacation'; trip: string }
  | { type: 'greet' }
  | { type: 'move_out' }
  | { type: 'pay_rent' }
  | { type: 'negotiate_rent' }
  | { type: 'buy_item'; item: ItemId }
  | { type: 'gig'; gig: string }
  /** With the rounds of the interview that were won, 0 to 3, when the player has played it. */
  | { type: 'apply'; job: string; score?: number }
  | { type: 'work'; job?: string }
  | { type: 'overtime'; hours: number }
  | { type: 'stop_activity' }
  | { type: 'quit_job'; job?: string }
  | { type: 'ask_raise' }
  /** One thing done well during a shift. A few of them show. */
  | { type: 'hustle' }
  /** Asks to be kept on after being told the job is going. */
  | { type: 'keep_job' }
  | { type: 'study'; skill: SkillId; paid: boolean }
  | { type: 'start_business'; kind: BusinessKind }
  | { type: 'run_business' }
  | { type: 'hire'; npc: string }
  | { type: 'close_business' }
  | { type: 'open_bank' }
  | { type: 'deposit'; amount: Cents }
  | { type: 'withdraw'; amount: Cents }
  | { type: 'save'; amount: Cents }
  | { type: 'invest'; amount: Cents }
  | { type: 'divest'; amount: Cents }
  | { type: 'borrow'; kind: 'payday' | 'credit_card' | 'personal'; amount: Cents }
  | { type: 'repay'; debtId: number; amount: Cents }
  | { type: 'talk'; npc: string; topic: TalkTopic }
  | { type: 'choose'; choice: number }
  | { type: 'set_mode'; mode: Mode }
  | { type: 'set_routine'; routine: Routine }
  | { type: 'set_difficulty'; difficulty: Difficulty }
  | { type: 'buy_stock'; stock: string; amount: Cents }
  | { type: 'sell_stock'; stock: string; amount: Cents }
  | { type: 'train' }
  | { type: 'buy_spray' }
  | { type: 'buy_gun'; gun?: Gun }
  | { type: 'buy_bat' }
  | { type: 'collect_gun' }
  | { type: 'sell_gun'; gun?: Gun }
  | { type: 'gun_permit' }
  | { type: 'gun_license' }
  | { type: 'carry'; on: boolean }
  | { type: 'wield'; arm: Arm }
  /** The till of the shop the player stands in, with something in their hand. */
  | { type: 'rob_store' }
  /** `who` is someone in particular, by number. Without it, whoever is around. */
  | { type: 'pick_fight'; who?: number }
  | { type: 'rob'; who?: number }
  | { type: 'chat'; who: number }
  | { type: 'give'; who: number }
  | { type: 'shoplift'; live?: boolean }
  | { type: 'ask_money'; who?: number }
  /** `live`: whoever notices comes after the player on the street itself, instead of in a menu. */
  | { type: 'pickpocket'; who?: number; live?: boolean }
  | { type: 'volunteer' }
  /** Something on the shelves here, by its id in goods.json. */
  | { type: 'buy'; good: string }
  /** The one thing a shop is known for, and how well it went: 0 to 3. */
  | { type: 'play_spot'; spot: string; score: number }
  | { type: 'sell_thing'; good: string }
  | { type: 'steal_car'; car?: string }
  | { type: 'ditch_car' }
  | { type: 'buy_car'; car: string }
  | { type: 'sell_car' }
  /** Takes another car out of the garage, by its place in it. */
  | { type: 'switch_car'; index: number }
  /** `down` is the share paid at once, in percent. The bank lends the rest. */
  | { type: 'buy_store'; store: string; down: 30 | 100 }
  | { type: 'sell_store'; store: string }
  | { type: 'set_store'; store: string; price: PriceLevel; pay: PayLevel }
  | { type: 'renovate_store'; store: string }
  | { type: 'fund_project'; project: string }
  /** How a chase that was played out on the map ended. */
  | { type: 'chase_over'; away: boolean }
  /** A punch or a shot on the map, and whether it found someone. */
  | {
      type: 'strike';
      weapon: 'fist' | 'bat' | 'gun';
      hit: boolean;
      who?: number;
      officer?: boolean;
    }
  /** A blow or a bullet that found the player. */
  | { type: 'struck'; by: 'fist' | 'bullet' }
  /** Jumped into somebody's car with the police behind. */
  | { type: 'grab_car'; car: string }
  /** The car has taken all it can. */
  | { type: 'wreck_car' }
  | { type: 'end_run' };

export type ActionType = Action['type'];

export interface ActionOption {
  action: Action;
  label: string;
  hours: number;
  cost: Cents;
  enabled: boolean;
  /** Always shown to the player when the action is not available. */
  blockedReason?: string;
  /** One line on what it does, for tooltips. */
  hint?: string;
  /** Where in the interface it belongs. */
  group:
    'place' | 'npc' | 'money' | 'stock' | 'life' | 'crime' | 'shop' | 'spot' | 'empire' | 'meta';
}

export interface Rng {
  /** 0 (inclusive) to 1 (exclusive). */
  next(): number;
  /** Integer from min to max, both inclusive. */
  int(min: number, max: number): number;
  range(min: number, max: number): number;
  chance(probability: number): boolean;
  pick<T>(items: readonly T[]): T;
  weighted<T>(items: readonly T[], weight: (item: T) => number): T;
}

export interface SimContext<Data = unknown> {
  rng: Rng;
  data: Data;
  /** Income goes to the bank if there is one. Spending uses cash, the bank, then savings. */
  changeMoney(amount: Cents, reason: string): void;
  /** Cash plus bank. */
  funds(): Cents;
  addDebt(kind: DebtKind, amount: Cents, label: string): void;
  changeCredit(amount: number, reason: string): void;
  changeNeed(need: NeedId, amount: number, reason: string): void;
  changeSkill(skill: SkillId, amount: number): void;
  changeRelationship(
    npcId: string,
    change: { trust?: number; affection?: number; respect?: number; mood?: number },
  ): void;
  remember(npcId: string, memory: NewMemory): void;
  scheduleEvent(eventId: string, atHour: number, npc?: string | null): void;
  giveItem(item: ItemId): void;
  takeItem(item: ItemId): void;
  /** Puts the player in a new home. Handles leaving the old one. */
  setHousing(id: HousingId, options?: Partial<HousingState>): void;
  /** Without a job named, the one last worked goes. */
  loseJob(reason: string, job?: JobState): void;
  hospitalize(reason: string): void;
  /** Drops the game to Day mode because something needs attention. */
  crisis(reason: string): void;
  notice(tone: NoticeEntry['tone'], text: string): void;
  /** Records something that could be the defining moment of the run. */
  moment(text: string, weight: number): void;
  startActivity(activity: Omit<Activity, 'hoursTotal'>): void;
}

export interface System<Data = unknown> {
  id: string;
  onHour?(state: GameState, ctx: SimContext<Data>): void;
  onActivityEnd?(state: GameState, activity: Activity, ctx: SimContext<Data>): void;
  onDay?(state: GameState, ctx: SimContext<Data>): void;
  onMonth?(state: GameState, ctx: SimContext<Data>): void;
  getActions?(state: GameState, ctx: SimContext<Data>): ActionOption[];
  /** Returns true if this system recognised the action, even if it refused it. */
  handleAction?(state: GameState, action: Action, ctx: SimContext<Data>): boolean;
}

export interface Engine {
  getState(): Readonly<GameState>;
  getActions(): ActionOption[];
  dispatch(action: Action): void;
  /** Runs up to `hours` hours. Stops early when a choice is needed or the run ends. */
  advance(hours: number): void;
  subscribe(listener: (state: Readonly<GameState>) => void): () => void;
}
