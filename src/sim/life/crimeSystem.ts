/** Fights, robberies, guns, arrest and court. Violence is quick, and what follows it is not. */
import { clamp, type Ctx } from '../core/context.ts';
import { dayOf, HOURS_PER_DAY, hourOfDay, RUN_HOURS } from '../core/clock.ts';
import type { GameSystem } from '../core/engine.ts';
import { allow, block, option, payable, type Check } from '../core/options.ts';
import { formatMoney } from '../core/prices.ts';
import { isEndless } from '../events/endings.ts';
import {
  armOf,
  armsOf,
  changeReputation,
  gunsOf,
  hasAddress,
  housingRank,
} from '../core/status.ts';
import {
  GUNS,
  type Action,
  type CrimeId,
  type GameState,
  type Gun,
  type Scene,
} from '../core/types.ts';
import { ownsHere } from '../economy/empireSystem.ts';
import {
  afterStretch,
  answerPolice,
  arrest,
  backToCell,
  crimeName,
  dollars,
  end,
  getAway,
  jail,
  police,
  settleChase,
  stage,
  viewPolice,
  witnesses,
  type Move,
} from './law.ts';
import { personOf, remember, caughtBy } from './residents.ts';

type Fight = Extract<Scene, { kind: 'fight' }>;
const OUTDOORS = new Set(['park', 'bus_stop']);
const onStreet = ({ player }: GameState): boolean => player.outside || OUTDOORS.has(player.place);
const armed = ({ player }: GameState): boolean => player.law.carrying && gunsOf(player).length > 0;
export const GUN_NAMES: Record<Gun, string> = {
  handgun: 'handgun',
  shotgun: 'shotgun',
  rifle: 'hunting rifle',
};
const gunPrice = (state: GameState, ctx: Ctx, gun: Gun): number => {
  const { gunCost, shotgunCost, rifleCost } = ctx.data.balance.crime;
  return dollars(state, { handgun: gunCost, shotgun: shotgunCost, rifle: rifleCost }[gun]);
};

const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

// ------------------------------------------------------------------ the scenes

export function startFight(
  state: GameState,
  ctx: Ctx,
  options: Pick<Fight, 'started' | 'weapon' | 'robbery' | 'text'>,
): void {
  stage(state, ctx, {
    ...{ kind: 'fight', theirHealth: ctx.rng.int(45, 80), theirSkill: ctx.rng.int(10, 55) },
    drawn: false,
    ...options,
  });
}

function robbed(state: GameState, ctx: Ctx, where: string): void {
  const { rng } = ctx;
  const { knifeShare, gunShare } = ctx.data.balance.crime;
  const roll = rng.next();
  const weapon = roll < gunShare ? 'gun' : roll < gunShare + knifeShare ? 'knife' : 'none';
  const holding = { gun: 'They have a gun.', knife: 'They have a knife.', none: '' }[weapon];
  startFight(state, ctx, {
    ...{ started: false, weapon, robbery: true },
    text: `${where} {stranger} steps in front of you and asks for everything in your pockets. ${holding}`,
  });
}

function fightMoves(state: GameState, scene: Fight): Move[] {
  const { player, finance } = state;
  const move = (id: string, label: string, hint: string, blocked: string | null = null): Move => ({
    ...{ id, label, hint, blocked },
  });
  const phone = player.items.includes('phone');
  const moves: Move[] = [];
  if (scene.robbery && !scene.started) {
    moves.push(
      move(
        'give',
        'Hand it over',
        `You lose ${formatMoney(finance.cash)}${phone ? ', maybe your phone' : ''}. Almost always ends it.`,
      ),
    );
  }
  moves.push(
    move('talk', 'Talk them down', 'Depends on your People skill, and on what they are holding.'),
    move(
      'run',
      'Run',
      scene.weapon === 'gun' ? 'Risky with a gun out.' : 'Works more often than not.',
    ),
    move('hit', 'Fight back', 'Training at the gym helps. You will get hurt.'),
  );
  if (player.items.includes('bat')) {
    moves.push(move('bat', 'Swing the bat', 'Hits far harder than a fist. So does the charge.'));
  }
  if (player.items.includes('pepper_spray')) {
    moves.push(move('spray', 'Use pepper spray', 'Usually ends it. One use.'));
  }
  if (armed(state)) {
    moves.push(
      scene.drawn
        ? move('shoot', 'Shoot', 'Someone may die. The police will come either way.')
        : move('draw', 'Draw your gun', 'They may back off, or fire first.'),
    );
  }
  return moves;
}

/** Running from the police is held against people. */
const fullTerm = (ctx: Ctx, { crime, ran }: Extract<Scene, { kind: 'court' }>): number => {
  const { rules, ranShare } = ctx.data.balance.crime;
  return Math.ceil(rules[crime].jailDays * (ran ? 1 + ranShare : 1));
};

function courtMoves(state: GameState, ctx: Ctx, scene: Extract<Scene, { kind: 'court' }>): Move[] {
  const { crime } = ctx.data.balance;
  const fee = dollars(state, crime.lawyerCost);
  const odds = (hired: boolean): number => Math.round(acquittal(scene.selfDefense, hired) * 100);
  return [
    {
      ...{ id: 'plead', label: 'Plead guilty', blocked: null },
      hint: 'A conviction, and about half the sentence.',
    },
    {
      ...{ id: 'defender', label: 'Fight it with a public defender', blocked: null },
      hint: `Free. About ${odds(false)}% to walk out. Lose and it is the full sentence.`,
    },
    {
      ...{ id: 'lawyer', label: `Hire a lawyer for ${formatMoney(fee)}` },
      hint: `About ${odds(true)}% to walk out.`,
      blocked: payable(state, 0, fee).blocked,
    },
  ];
}
const acquittal = (selfDefense: boolean, hired: boolean): number =>
  (selfDefense ? 0.7 : 0.2) + (hired ? 0.22 : 0);

const movesOf = (state: GameState, ctx: Ctx, scene: Scene): Move[] =>
  scene.kind === 'fight'
    ? fightMoves(state, scene)
    : scene.kind === 'court'
      ? courtMoves(state, ctx, scene)
      : viewPolice(state, ctx, scene).moves;

/** The scene as the event window shows it. */
export function viewScene(
  state: GameState,
  ctx: Ctx,
): { title: string; text: string; moves: Move[] } | null {
  const { scene } = state;
  if (!scene) return null;
  if (scene.kind === 'chase' || scene.kind === 'jail') return viewPolice(state, ctx, scene);
  const moves = movesOf(state, ctx, scene);
  if (scene.kind === 'court') {
    const { fine } = ctx.data.balance.crime.rules[scene.crime];
    return {
      title: 'Your day in court',
      text: `The charge is ${crimeName(scene.crime)}. ${
        scene.selfDefense ? 'You say you were defending yourself. ' : ''
      }${scene.ran ? 'You ran, and the judge has read about it. ' : ''}The full sentence is ${fullTerm(ctx, scene)} days and a ${formatMoney(dollars(state, fine))} fine.`,
      moves,
    };
  }
  return {
    title: scene.started ? 'You started this' : scene.robbery ? 'Your money' : 'A fight',
    text: `${scene.text.trim()} Your health is ${Math.round(state.player.needs.health)}.`,
    moves,
  };
}

// ------------------------------------------------------------- a round of a fight

/** Their turn. Returns what happened, or null if the fight ended here. */
function theirTurn(state: GameState, ctx: Ctx, scene: Fight, label: string): string | null {
  const { rng } = ctx;
  const { player } = state;
  const guard = player.fighting / 250;
  const [reach, low, high, how] = {
    gun: [0.42, 35, 65, 'You are shot.'],
    knife: [0.55 - guard, 14, 30, 'The knife catches you.'],
    none: [0.65 - guard, 6, 15, 'You take a hit.'],
  }[scene.weapon] as [number, number, number, string];
  if (!rng.chance(reach + scene.theirSkill / 500)) return 'They miss.';
  const hurt = rng.int(low, high);
  const left = player.needs.health - hurt;
  if (left > 0) {
    ctx.changeNeed('health', -hurt, scene.weapon === 'gun' ? 'Shot' : 'Hurt in a fight');
    if (scene.weapon === 'gun') {
      // Nobody walks on with a bullet wound.
      end(state, label, `${how} {stranger} runs. Someone calls an ambulance.`);
      ctx.moment('Was shot and lived.', 75);
      ctx.hospitalize('You had been shot.');
      return null;
    }
    return how;
  }
  if (scene.weapon !== 'none' && rng.chance(ctx.data.balance.crime.shotDeathShare)) {
    state.events.flags['killed'] = 1;
    ctx.moment(`Killed in a ${scene.robbery ? 'robbery' : 'fight'}.`, 100);
    end(state, label, `${how} The street goes quiet.`);
    return null;
  }
  end(state, label, `${how} The next thing you see is a hospital ceiling.`);
  ctx.changeNeed('health', -hurt, 'Hurt in a fight');
  ctx.hospitalize('You had been badly hurt in a fight.');
  return null;
}

/** They are down or gone. What it costs depends on who began it. */
function won(state: GameState, ctx: Ctx, scene: Fight, label: string): void {
  if (!scene.started) {
    end(state, label, '{stranger} has had enough and goes. Your hands shake for an hour.');
    ctx.changeNeed('calm', -8, 'A fight');
    ctx.moment('Fought off someone who came for them.', 40);
    return;
  }
  let text = '{stranger} is on the ground. Nobody around you is smiling.';
  if (scene.robbery) {
    const taken = dollars(state, ctx.rng.int(15, 110));
    ctx.changeMoney(taken, 'Taken in a robbery');
    text = `You take ${formatMoney(taken)}. {stranger} looks at you the whole time.`;
  }
  const told = end(state, label, text);
  changeReputation(state, scene.robbery ? -8 : -5);
  ctx.changeNeed('calm', -14, 'What you did');
  witnesses(state, ctx, -0.6);
  const crime = scene.robbery ? 'robbery' : 'assault';
  if (ctx.rng.chance(0.4)) police(state, ctx, crime, `${told} Someone has called the police.`);
  else getAway(state, ctx, crime);
}

function shoot(state: GameState, ctx: Ctx, scene: Fight, label: string): void {
  const { rng } = ctx;
  if (!rng.chance(0.45 + state.player.fighting / 300)) {
    // A shot that misses is still a shot fired in a city.
    if (rng.chance(0.6)) {
      const told = end(state, label, 'You miss. {stranger} runs, and so does everyone else.');
      ctx.changeNeed('calm', -20, 'Fired a gun');
      if (scene.started) police(state, ctx, 'shooting', `${told} The sirens are already close.`);
      else if (rng.chance(0.3)) arrest(state, ctx, 'weapon', { selfDefense: true, before: told });
      return;
    }
    const what = theirTurn(state, ctx, scene, label);
    if (what !== null) scene.text = `You miss. ${what}`;
    return;
  }
  const died = rng.chance(ctx.data.balance.crime.shotDeathShare);
  end(
    state,
    label,
    died
      ? '{stranger} does not get up. You will remember the sound for the rest of your life.'
      : '{stranger} goes down, alive. You wait for the sirens because there is nothing else to do.',
  );
  ctx.changeNeed('calm', died ? -60 : -40, died ? 'You killed someone' : 'You shot someone');
  ctx.moment(died ? 'Killed someone.' : 'Shot someone.', died ? 98 : 80);
  witnesses(state, ctx, scene.started ? -0.9 : -0.3);
  const crime: CrimeId = died ? 'killing' : 'shooting';
  // Armed robbers are the clearest case. Even then there are questions.
  const clear = !scene.started && scene.weapon !== 'none';
  if (clear && rng.chance(0.6)) {
    state.events.lastOutcome!.text +=
      ' After a long night of questions, the police call it self-defense.';
    return;
  }
  const { text } = state.events.lastOutcome!;
  changeReputation(state, scene.started ? -20 : -4);
  if (scene.started) police(state, ctx, crime, text);
  else arrest(state, ctx, crime, { selfDefense: true, before: text });
}

function fightMove(state: GameState, ctx: Ctx, scene: Fight, move: Move): void {
  const { rng } = ctx;
  const { player, finance } = state;
  const { label } = move;
  const reply = (before: string): void => {
    const what = theirTurn(state, ctx, scene, label);
    if (what !== null) scene.text = `${before} ${what}`;
  };
  switch (move.id) {
    case 'give': {
      const taken = finance.cash;
      if (taken > 0) {
        finance.cash = 0;
        finance.ledger.push({
          ...{ hour: state.hour, amount: -taken, reason: 'Taken in a robbery' },
          balance: finance.bank + finance.savings,
        });
      }
      const phone = player.items.includes('phone') && rng.chance(0.35);
      if (phone) ctx.takeItem('phone');
      end(
        state,
        label,
        `{stranger} takes ${formatMoney(taken)}${phone ? ' and your phone' : ''}, and is gone. You are not hurt.`,
      );
      ctx.changeNeed('calm', -12, 'Robbed');
      if (taken > 0 || phone) {
        const weight = 14 + Math.min(26, taken / 1500) + (phone ? 8 : 0);
        ctx.moment(`Robbed of ${formatMoney(taken)} on the street.`, weight);
      }
      return;
    }
    case 'talk': {
      const hard = { gun: 0.12, knife: 0.05, none: 0 }[scene.weapon];
      if (rng.chance(0.22 + player.skills.people / 180 - hard)) {
        end(state, label, 'You keep your voice low. {stranger} looks at you, then walks away.');
        ctx.changeNeed('calm', -4, 'A close call');
      } else reply('They are not listening.');
      return;
    }
    case 'run': {
      const speed = player.needs.health / 500 + (player.items.includes('bike') ? 0.12 : 0);
      if (rng.chance(0.55 + speed - (scene.weapon === 'gun' ? 0.15 : 0))) {
        end(state, label, 'You run until your lungs burn. Nobody follows.');
        ctx.changeNeed('calm', -7, 'A close call');
        if (scene.started) getAway(state, ctx, 'assault');
      } else reply('You are not fast enough.');
      return;
    }
    case 'spray':
      ctx.takeItem('pepper_spray');
      if (rng.chance(0.78)) won(state, ctx, scene, label);
      else reply('The wind takes most of it.');
      return;
    case 'bat':
    case 'hit': {
      const bat = move.id === 'bat';
      const edge = (player.fighting - scene.theirSkill) / 200;
      player.fighting = clamp(player.fighting + 0.6, 0, 100);
      if (!rng.chance(0.55 + edge)) {
        reply('You swing and miss.');
        return;
      }
      scene.theirHealth -= rng.int(14, 26) + player.fighting / 5 + (bat ? 14 : 0);
      if (scene.theirHealth <= 0) won(state, ctx, scene, label);
      else reply('You land one.');
      return;
    }
    case 'draw':
      scene.drawn = true;
      if (rng.chance(scene.weapon === 'gun' ? 0.4 : 0.8)) {
        if (scene.started) won(state, ctx, scene, label);
        else {
          end(state, label, '{stranger} sees the gun, raises both hands, and backs away.');
          ctx.changeNeed('calm', -12, 'Drew a gun');
        }
      } else if (scene.weapon === 'gun') reply('You both have guns out now.');
      else scene.text = 'You have the gun out. {stranger} does not move.';
      return;
    case 'shoot':
      shoot(state, ctx, scene, label);
  }
}

function courtMove(
  state: GameState,
  ctx: Ctx,
  scene: Extract<Scene, { kind: 'court' }>,
  move: Move,
): void {
  const { law } = state.player;
  const { crime } = ctx.data.balance;
  const rule = crime.rules[scene.crime];
  const hired = move.id === 'lawyer';
  if (hired) ctx.changeMoney(-dollars(state, crime.lawyerCost), 'Lawyer');
  law.charge = null;
  if (move.id !== 'plead' && ctx.rng.chance(acquittal(scene.selfDefense, hired))) {
    end(state, move.label, 'Not guilty. It takes the judge four seconds to say it.');
    ctx.changeNeed('calm', 20, 'Cleared in court');
    changeReputation(state, 3);
    ctx.moment(`Cleared of ${crimeName(scene.crime)}.`, 45);
    return;
  }
  // A first offense that hurt nobody usually ends in a fine.
  const lenient = law.record === 'none' && !rule.felony && move.id === 'plead';
  const days = lenient
    ? 0
    : Math.max(1, Math.round(fullTerm(ctx, scene) * (move.id === 'plead' ? 0.5 : 1)));
  law.record = rule.felony || law.record === 'felony' ? 'felony' : 'misdemeanor';
  changeReputation(state, rule.felony ? -12 : -5);
  if (scene.crime === 'assault') law.assaultDay = dayOf(state.hour);
  ctx.addDebt('bill', dollars(state, rule.fine), 'Court fine');
  ctx.moment(`Convicted of ${crimeName(scene.crime)}.`, rule.felony ? 85 : 50);
  if (state.hour + days * HOURS_PER_DAY >= RUN_HOURS && !isEndless(state)) {
    end(
      state,
      move.label,
      `Guilty. ${days} days. You will not be out before the five years are up.`,
    );
    state.events.flags['prison'] = 1;
    return;
  }
  const what = days === 0 ? 'A fine, and a record that follows you.' : `${days} days in jail.`;
  const told = end(state, move.label, `Guilty. ${what}`);
  if (days > 0) jail(state, ctx, days, told);
}

/** Answers the scene with one of its moves. */
export function answerScene(state: GameState, ctx: Ctx, choice: number): void {
  const { scene } = state;
  const move = scene && movesOf(state, ctx, scene)[choice];
  if (!scene || !move || move.blocked !== null) return;
  if (scene.kind === 'fight') fightMove(state, ctx, scene, move);
  else if (scene.kind === 'court') courtMove(state, ctx, scene, move);
  else answerPolice(state, ctx, move);
}

// ---------------------------------------------------------------- things to do

/** Why the background check fails, or null if it comes back clean. */
function refused(state: GameState, ctx: Ctx): string | null {
  const { law } = state.player;
  const { rules, gunLaw } = ctx.data.balance.crime;
  if (law.record === 'felony') return 'Background check: felony conviction';
  // Only a charge that could mean more than a year inside stops a sale.
  if (law.charge && rules[law.charge.crime].felony) return 'Background check: open felony charge';
  const { assaultBarYears } = gunLaw[state.cityId]!;
  if (law.assaultDay !== null && dayOf(state.hour) - law.assaultDay < assaultBarYears * 365) {
    return 'Background check: assault conviction';
  }
  return null;
}

function check(state: GameState, action: Action, ctx: Ctx): Check | null {
  const { player } = state;
  const { law, items, place } = player;
  const { crime } = ctx.data.balance;
  const rules = crime.gunLaw[state.cityId]!;
  const today = dayOf(state.hour);
  const hour = hourOfDay(state.hour);
  const open = hour >= 9 && hour < 19;
  switch (action.type) {
    case 'train':
      if (place !== 'gym') return block('Go to the gym', 2);
      if (hour < 6 || hour >= 22) return block('Open 6 am to 10 pm', 2);
      if (player.lastDone['train'] === today) return block('You trained today', 2);
      if (player.needs.health < 35 || player.needs.sleep < 20)
        return block('You are too worn out', 2);
      return payable(state, 2, dollars(state, crime.trainCost));
    case 'buy_spray':
      if (place !== 'gun_shop') return block('Sold at the gun shop');
      if (!open) return block('Open 9 am to 7 pm', 1);
      if (items.includes('pepper_spray')) return block('You have one');
      return payable(state, 1, dollars(state, crime.sprayCost));
    case 'buy_gun':
      if (place !== 'gun_shop') return block('Go to the gun shop', 1);
      if (!open) return block('Open 9 am to 7 pm', 1);
      if (items.includes(action.gun ?? 'handgun')) return block('You own one');
      if (law.gunReadyDay !== null) return block('Already paid for');
      if (!items.includes('id_card')) return block('Needs a state ID', 1);
      if (housingRank(player.housing.id) < 2) {
        return block('The federal form asks where you live', 1);
      }
      if (rules.license && !law.buyerLicense) {
        return block('Needs a purchase license from the police', 1);
      }
      if (refused(state, ctx) !== null) return block(refused(state, ctx)!, 1);
      return payable(state, 1, gunPrice(state, ctx, action.gun ?? 'handgun'));
    case 'buy_bat':
      if (place !== 'gun_shop') return block('Sold at the gun shop');
      if (!open) return block('Open 9 am to 7 pm', 1);
      if (items.includes('bat')) return block('You have one');
      return payable(state, 1, dollars(state, crime.batCost));
    case 'collect_gun':
      if (law.gunReadyDay === null) return null;
      if (place !== 'gun_shop') return block('It is at the gun shop', 1);
      if (law.gunReadyDay > today)
        return block(`Waiting period: ${law.gunReadyDay - today} days`, 1);
      if (refused(state, ctx) !== null) return block('You no longer pass the check', 1);
      return open ? allow(1) : block('Open 9 am to 7 pm', 1);
    case 'sell_gun':
      if (!items.includes(action.gun ?? 'handgun')) return null;
      return place === 'gun_shop' && open ? allow(1) : block('The gun shop buys, 9 am to 7 pm', 1);
    case 'gun_license':
      if (!rules.license || law.buyerLicense || gunsOf(player).length > 0) return null;
      if (place !== 'police') return block('Apply at the police station', 2);
      if (!open) return block('The desk is open 9 am to 7 pm', 2);
      if (!items.includes('id_card')) return block('Needs a state ID', 2);
      return refused(state, ctx) === null ? allow(2) : block(refused(state, ctx)!, 2);
    case 'gun_permit':
      if (!rules.permit || gunsOf(player).length === 0) return null;
      if (law.permitDay !== null) {
        return block(
          law.permitDay > today ? `Ready in ${law.permitDay - today} days` : 'You have one',
          2,
        );
      }
      if (place !== 'police') return block('Apply at the police station', 2);
      if (law.record !== 'none' || law.charge) return block('Needs a clean record', 2);
      return payable(state, 2, dollars(state, crime.permitCost));
    case 'carry':
      if (gunsOf(player).length === 0 || action.on === law.carrying) return null;
      if (!action.on && !hasAddress(state)) return block('You have nowhere to leave it');
      return allow();
    case 'wield':
      return armsOf(player).includes(action.arm) ? allow() : block('You do not have it on you');
    case 'rob_store': {
      if (!crime.tills[place]) return null;
      if (player.outside) return block('Go inside first');
      if (ownsHere(state, ctx)) return block('It is your own till');
      if (hour < 7 || hour >= 22) return block('Closed, and the till is empty');
      if (armOf(player) === 'fist') {
        return block('Nobody hands over a till to empty hands. It takes a bat, or a gun on you');
      }
      if (player.needs.health < 25) return block('You can barely stand');
      const since = today - (player.lastDone[`robbed_${place}`] ?? -99);
      return since < 14 ? block('There is a guard at the door now, and your picture') : allow();
    }
    case 'pick_fight':
    case 'rob':
      if (!onStreet(state)) return block('Not here');
      if (player.needs.health < 25) return block('You can barely stand');
      return allow();
    case 'shoplift':
      if (place !== 'market' && place !== 'mall') return block('Not here');
      if (hour < 8 || hour >= 21) return block('Closed', 1);
      if (player.lastDone['shoplift'] === today) return block('They are watching you today', 1);
      return allow(1);
    default:
      return null;
  }
}

export const crimeSystem: GameSystem = {
  id: 'crime',

  onHour(state, ctx) {
    const { law, activity } = state.player;
    if (backToCell(state, ctx)) return;
    if (state.events.pending || !law.charge) return;
    if (dayOf(state.hour) < law.charge.day || hourOfDay(state.hour) !== 10) return;
    if (activity && ['jail', 'trip', 'sleep'].includes(activity.type)) {
      // The court moves the date for people who cannot be there.
      law.charge.day = dayOf(state.hour) + 1;
      return;
    }
    ctx.crisis('you are due in court');
    stage(state, ctx, {
      ...{ kind: 'court', crime: law.charge.crime, selfDefense: law.charge.selfDefense },
      ran: law.charge.ran,
    });
  },

  onDay(state, ctx) {
    const { law } = state.player;
    const { crime } = ctx.data.balance;
    // Nobody is picked up while out of town, in a hospital bed or already in jail.
    const { activity } = state.player;
    if (activity && (['jail', 'trip'].includes(activity.type) || activity.ref === 'hospital'))
      return;
    if (state.events.pending) return;
    if (law.wanted > 0 && law.wantedFor !== null) {
      if (ctx.rng.chance(law.wanted / 700)) {
        const asleep = activity?.type === 'sleep' && housingRank(state.player.housing.id) >= 2;
        const how = asleep
          ? 'Three hard knocks, and flashlights through the blinds.'
          : 'A patrol car stops next to you. They have your picture.';
        police(state, ctx, law.wantedFor, how);
        return;
      }
      law.wanted = Math.max(0, law.wanted - 1.2);
      if (law.wanted === 0) law.wantedFor = null;
    }
    const permitted = law.permitDay !== null && law.permitDay <= dayOf(state.hour);
    if (
      law.carrying &&
      gunsOf(state.player).length > 0 &&
      crime.gunLaw[state.cityId]!.permit &&
      !permitted &&
      ctx.rng.chance(crime.unlicensedStopPerDay)
    ) {
      police(state, ctx, 'weapon', 'An officer has seen the shape under your jacket.');
    }
  },

  onActivityEnd(state, activity, ctx) {
    const { player } = state;
    if (activity.type === 'jail') {
      afterStretch(state, ctx, activity.ref, activity.hoursTotal);
      return;
    }
    if (activity.ref === 'gym') {
      const { trainGain } = ctx.data.balance.crime;
      player.fighting = clamp(player.fighting + trainGain * (1 - player.fighting / 130), 0, 100);
      ctx.changeNeed('calm', 5, 'Training');
      ctx.changeNeed('health', 1, 'Training');
      ctx.changeNeed('hygiene', -8, 'Training');
      return;
    }
    if (activity.type === 'sleep' || activity.type === 'trip' || state.events.pending) return;
    const hour = hourOfDay(state.hour);
    if (hour >= 5 && hour < 21) return;
    const outside = OUTDOORS.has(player.place);
    const { robberyChance, robberyChanceOutside } = ctx.data.balance.crime;
    if (ctx.rng.chance(outside ? robberyChanceOutside : robberyChance)) {
      ctx.crisis('someone is blocking your way');
      robbed(state, ctx, outside ? 'It is late.' : 'On the way back, it is late.');
    }
  },

  getActions(state, ctx) {
    const { player } = state;
    const { law, items, place } = player;
    const { crime } = ctx.data.balance;
    const rules = crime.gunLaw[state.cityId]!;
    const options: ReturnType<typeof option>[] = [];
    const add = (
      action: Action,
      label: string,
      group: 'place' | 'life' | 'crime',
      hint: string,
    ): void => {
      const result = check(state, action, ctx);
      if (result) options.push(option(action, label, group, result, hint));
    };
    if (place === 'gym') {
      const level = Math.round(player.fighting);
      add(
        { type: 'train' },
        'Self-defense class',
        'place',
        `Your self-defense is ${level} of 100.`,
      );
    }
    if (place === 'gun_shop') {
      const wait = rules.waitDays > 0 ? ` ${rules.waitDays}-day waiting period.` : '';
      add({ type: 'buy_spray' }, 'Buy pepper spray', 'place', 'One use. Usually enough.');
      if (!items.includes('bat')) {
        add(
          { type: 'buy_bat' },
          'Buy a baseball bat',
          'place',
          'No paperwork. Hits hard, up close.',
        );
      }
      if (law.gunReadyDay === null) {
        const permit = rules.permit ? ' Carrying it needs a permit.' : '';
        const about: Record<Gun, string> = {
          handgun: 'Quick, and good at most distances.',
          shotgun: 'Stops everyone close in front of you.',
          rifle: 'Reaches right across the street. Slow.',
        };
        for (const gun of GUNS) {
          if (items.includes(gun)) continue;
          // The first one needs no name: an action without one means a handgun.
          add(
            gun === 'handgun' ? { type: 'buy_gun' } : { type: 'buy_gun', gun },
            `Buy a ${GUN_NAMES[gun]}`,
            'place',
            `${about[gun]} Background check.${wait}${permit}`,
          );
        }
      }
      add(
        { type: 'collect_gun' },
        `Collect your ${GUN_NAMES[law.gunReady ?? 'handgun']}`,
        'place',
        'Paid for.',
      );
      for (const gun of gunsOf(player)) {
        add(
          { type: 'sell_gun', gun },
          `Sell your ${GUN_NAMES[gun]}`,
          'place',
          'About half what it cost.',
        );
      }
    }
    if (place === 'police') {
      const about = `Takes ${crime.permitDays} days. Without one, carrying is a crime here.`;
      add(
        { type: 'gun_license' },
        'Get a license to buy a gun',
        'place',
        'This state wants one before any sale.',
      );
      add({ type: 'gun_permit' }, 'Apply for a carry permit', 'place', about);
    }
    if (gunsOf(player).length > 0) {
      const permitted = law.permitDay !== null && law.permitDay <= dayOf(state.hour);
      const legal = !rules.permit || permitted;
      add(
        { type: 'carry', on: !law.carrying },
        law.carrying ? 'Leave your gun at home' : 'Carry your gun',
        'life',
        legal || law.carrying
          ? 'It changes what happens in a fight.'
          : 'Illegal here without a permit.',
      );
    }
    if (onStreet(state)) {
      add(
        { type: 'pick_fight' },
        'Pick a fight',
        'crime',
        'Assault. People get hurt, and it may be you.',
      );
      add({ type: 'rob' }, 'Rob someone', 'crime', 'Robbery. A felony, for very little money.');
    }
    const till = crime.tills[place];
    if (till) {
      const [from, to] = [till.from, till.to].map((sum) => formatMoney(dollars(state, sum)));
      add(
        { type: 'rob_store' },
        'Rob the till',
        'crime',
        `${from} to ${to}, only yours if you outrun ${till.stars} stars of armed police. A felony.`,
      );
    }
    if (place === 'market' || place === 'mall') {
      add({ type: 'shoplift' }, 'Shoplift', 'crime', 'Worth about $30. One in four gets caught.');
    }
    return options;
  },

  handleAction(state, action, ctx) {
    if (action.type === 'chase_over') {
      settleChase(state, ctx, action.away);
      return true;
    }
    const result = check(state, action, ctx);
    if (!result) return false;
    if (result.blocked !== null) return true;
    const { player } = state;
    const { law } = player;
    const { crime } = ctx.data.balance;
    const today = dayOf(state.hour);
    const errand = (label: string, ref = 'errand'): void => {
      ctx.startActivity({ type: 'errand', ref, label, hoursLeft: result.hours });
    };
    switch (action.type) {
      case 'train':
        ctx.changeMoney(-result.cost, 'Self-defense class');
        player.lastDone['train'] = today;
        errand('Self-defense class', 'gym');
        break;
      case 'buy_spray':
        ctx.changeMoney(-result.cost, 'Pepper spray');
        ctx.giveItem('pepper_spray');
        errand('Buying pepper spray');
        break;
      case 'buy_gun': {
        const gun = action.gun ?? 'handgun';
        ctx.changeMoney(-result.cost, capital(GUN_NAMES[gun]));
        const { waitDays } = crime.gunLaw[state.cityId]!;
        if (waitDays > 0) {
          law.gunReadyDay = today + waitDays;
          law.gunReady = gun;
          ctx.notice('info', `The check came back clean. Collect it in ${waitDays} days.`);
        } else ctx.giveItem(gun);
        errand('Background check');
        break;
      }
      case 'collect_gun':
        law.gunReadyDay = null;
        ctx.giveItem(law.gunReady ?? 'handgun');
        delete law.gunReady;
        errand('Signing for the gun');
        break;
      case 'sell_gun':
        ctx.takeItem(action.gun ?? 'handgun');
        if (gunsOf(player).length === 0) law.carrying = false;
        ctx.changeMoney(
          Math.round(gunPrice(state, ctx, action.gun ?? 'handgun') * 0.45),
          `Sold a ${GUN_NAMES[action.gun ?? 'handgun']}`,
        );
        errand('Selling the gun');
        break;
      case 'gun_license':
        law.buyerLicense = true;
        errand('Paperwork for a license');
        break;
      case 'gun_permit':
        ctx.changeMoney(-result.cost, 'Carry permit');
        law.permitDay = today + crime.permitDays;
        errand('Fingerprints and forms');
        break;
      case 'carry':
        law.carrying = action.on;
        break;
      case 'wield':
        player.weapon = action.arm;
        break;
      case 'buy_bat':
        ctx.changeMoney(-result.cost, 'Baseball bat');
        ctx.giveItem('bat');
        errand('Picking one that feels right');
        break;
      case 'rob_store': {
        const till = crime.tills[player.place]!;
        player.lastDone[`robbed_${player.place}`] = today;
        ctx.changeNeed('calm', -12, 'Robbing a till');
        changeReputation(state, -10);
        witnesses(state, ctx, -0.9);
        ctx.moment(`Robbed a ${player.place.replace('_', ' ')}.`, 62);
        police(
          state,
          ctx,
          'robbery',
          'The drawer comes open, and somewhere under the counter a foot finds a button.',
          { stars: till.stars, loot: dollars(state, ctx.rng.int(till.from, till.to)) },
        );
        break;
      }
      case 'pick_fight':
      case 'rob':
        startFight(state, ctx, {
          started: true,
          robbery: action.type === 'rob',
          weapon: ctx.rng.chance(0.12) ? 'gun' : ctx.rng.chance(0.15) ? 'knife' : 'none',
          text:
            action.type === 'rob'
              ? 'You stand in front of {stranger} and ask for the money. The answer is no.'
              : 'You say the one thing that cannot be taken back. {stranger} steps closer.',
        });
        if (action.who !== undefined) {
          remember(state, action.who, -50, action.type === 'rob' ? 'robbed' : 'fought');
          if (state.events.pending)
            state.events.pending.stranger = personOf(state, ctx, action.who);
        }
        break;
      case 'shoplift': {
        player.lastDone['shoplift'] = today;
        errand('Taking the long way out');
        ctx.changeNeed('calm', -5, 'Shoplifting');
        if (ctx.rng.chance(0.25)) {
          witnesses(state, ctx, -0.35);
          changeReputation(state, -3);
          if (action.live && ctx.rng.chance(0.5)) {
            getAway(state, ctx, 'shoplifting');
            caughtBy(state, -1);
            break;
          }
          police(
            state,
            ctx,
            'shoplifting',
            'A guard has seen you, and there is an officer at the door.',
          );
        } else {
          ctx.changeMoney(dollars(state, ctx.rng.int(15, 45)), 'Sold something stolen');
          getAway(state, ctx, 'shoplifting');
        }
        break;
      }
      default:
        return false;
    }
    return true;
  },
};
