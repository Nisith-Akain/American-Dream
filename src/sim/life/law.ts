/** The police: getting away, being chased, being arrested, and the days inside. */
import { clamp, type Ctx } from '../core/context.ts';
import { dayOf, HOURS_PER_DAY, hourOfDay } from '../core/clock.ts';
import { formatMoney } from '../core/prices.ts';
import { changeReputation, gunsOf } from '../core/status.ts';
import { CRIME_IDS, type CrimeId, type GameState, type Scene } from '../core/types.ts';
import { makeStranger } from '../events/strangers.ts';
import { npcsHere } from '../npc/npcSystem.ts';

export type Chase = Extract<Scene, { kind: 'chase' }>;
export interface Move {
  id: string;
  label: string;
  hint: string;
  blocked: string | null;
}
const move = (id: string, label: string, hint: string, blocked: string | null = null): Move => ({
  id,
  label,
  hint,
  blocked,
});

const NAMES: Record<CrimeId, string> = {
  shoplifting: 'shoplifting',
  theft: 'stealing from someone',
  weapon: 'carrying a gun without a permit',
  assault: 'assault',
  car_theft: 'stealing a car',
  robbery: 'robbery',
  escape: 'escaping from jail',
  shooting: 'shooting someone',
  killing: 'killing someone',
};
export const crimeName = (crime: CrimeId): string => NAMES[crime];
/** One star is an officer on foot. Five is everyone, and a helicopter. */
const STARS: Record<CrimeId, number> = {
  shoplifting: 1,
  theft: 1,
  weapon: 2,
  assault: 1,
  car_theft: 2,
  robbery: 3,
  escape: 3,
  shooting: 3,
  killing: 4,
};
export const MOST_STARS = 5;
/** Officers sent after something this serious are armed. */
const ARMED_FROM = 3;
export const starsOf = ({ crime, stars }: Pick<Chase, 'crime' | 'stars'>): number =>
  Math.max(STARS[crime], stars ?? 0);
export const policeArmed = (scene: Pick<Chase, 'crime' | 'stars'>): boolean =>
  starsOf(scene) >= ARMED_FROM;
/** It has become more serious while they were running. */
export function escalate(scene: Chase, stars: number, crime: CrimeId = scene.crime): void {
  scene.crime = worse(crime, scene.crime);
  scene.stars = Math.min(MOST_STARS, Math.max(starsOf(scene), stars));
}
export const worse = (a: CrimeId, b: CrimeId | null): CrimeId =>
  b !== null && CRIME_IDS.indexOf(b) > CRIME_IDS.indexOf(a) ? b : a;
export const dollars = (state: GameState, amount: number): number =>
  Math.round(amount * 100 * state.economy.priceIndex);

/** People who know the player and saw it happen. They tell others, like any other news. */
export function witnesses(state: GameState, ctx: Ctx, weight: number): void {
  for (const def of npcsHere(state, ctx, state.player.place)) {
    if (!state.npcs[def.id]!.met) continue;
    ctx.remember(def.id, { kind: 'violence', weight, floor: 0.4 });
    ctx.changeRelationship(def.id, { trust: weight * 25, respect: weight * 12 });
  }
}

// ---------------------------------------------------------------------- scenes

/** Puts a scene in front of the player. Time stops until it is settled. */
export function stage(state: GameState, ctx: Ctx, scene: Scene): void {
  state.scene = scene;
  state.events.lastOutcome = null;
  state.events.pending = { eventId: 'scene', hour: state.hour, npc: null };
  if (scene.kind === 'fight') state.events.pending.stranger = makeStranger(ctx);
}

/** Settles the scene. The text is what the player reads afterwards. */
export function end(state: GameState, label: string, text: string): string {
  const { pending } = state.events;
  const name = pending?.stranger?.name ?? 'Someone';
  state.scene = null;
  state.events.pending = null;
  const shown = text.replaceAll('{stranger}', name);
  state.events.lastOutcome = { eventId: 'scene', choice: label, text: shown };
  return shown;
}

// ----------------------------------------------------------------- the chase

/** A crime with nobody arrested on the spot. */
export function getAway(state: GameState, ctx: Ctx, crime: CrimeId): void {
  const { law } = state.player;
  law.wanted = clamp(law.wanted + ctx.data.balance.crime.rules[crime].heat, 0, 100);
  law.wantedFor = worse(crime, law.wantedFor);
}

/** The police have seen the player. What happens next is up to the player. */
export function police(
  state: GameState,
  ctx: Ctx,
  crime: CrimeId,
  text: string,
  extra: Pick<Chase, 'stars' | 'loot'> = {},
): void {
  ctx.crisis('the police are here');
  stage(state, ctx, {
    ...{ kind: 'chase', crime, selfDefense: false, gap: 1, hid: false, ran: false },
    ...extra,
    text,
  });
}

const GAPS = [
  'They are close enough to touch.',
  'They are right behind you.',
  'You have a lead on them.',
] as const;

function chaseMoves({ player }: GameState, scene: Chase): Move[] {
  const moves = [
    player.car
      ? move('run', 'Drive', 'You steer. Get out of their sight, and stay there.')
      : move('run', 'Run', 'You steer. Get out of their sight, and stay there.'),
  ];
  if (!scene.hid && !player.car) {
    moves.push(move('hide', 'Hide', 'One chance. Better in the dark, or with a lead.'));
  }
  if (player.car) {
    moves.push(
      move('ditch', 'Leave the car and go on foot', 'You gain a little time and lose the car.'),
    );
  }
  moves.push(
    move(
      'stop',
      'Stop and put your hands up',
      scene.ran ? 'It ends here.' : 'Arrested. Courts go easier on people who did not run.',
    ),
  );
  return moves;
}

/** The end of a chase, whether it was settled by the dice or by the player's own feet. */
export function settleChase(state: GameState, ctx: Ctx, away: boolean): void {
  const { scene } = state;
  if (scene?.kind !== 'chase') return;
  if (away) {
    const { loot = 0 } = scene;
    end(
      state,
      'Run',
      `You turn a corner, then another. The sirens go somewhere else.${
        loot > 0 ? ` You still have the ${formatMoney(loot)}.` : ''
      }`,
    );
    if (loot > 0) ctx.changeMoney(loot, 'Taken from a till');
    ctx.changeNeed('calm', -10, 'Chased by the police');
    ctx.changeNeed('sleep', -6, 'Chased by the police');
    getAway(state, ctx, scene.crime);
    const stars = starsOf(scene);
    ctx.moment(
      stars >= 4 ? 'Got away when the whole city was looking.' : 'Got away from the police.',
      42 + stars * 3,
    );
    return;
  }
  arrest(state, ctx, scene.crime, {
    ...{ selfDefense: scene.selfDefense, ran: true },
    before: 'They have you face down on the ground, and somebody is reading you your rights.',
  });
}

function chaseMove(state: GameState, ctx: Ctx, scene: Chase, { id }: Move): void {
  const { player } = state;
  const { rng } = ctx;
  switch (id) {
    case 'run': {
      scene.ran = true;
      const speed = player.car
        ? 0.2
        : player.needs.health / 900 + (player.items.includes('bike') ? 0.1 : 0);
      const ahead = rng.chance(0.42 + speed - Math.max(0, starsOf(scene) - 2) * 0.04);
      scene.gap += ahead ? 1 : -1;
      if (scene.gap >= 3) settleChase(state, ctx, true);
      else if (scene.gap < 0) settleChase(state, ctx, false);
      else scene.text = ahead ? 'You take the next corner hard.' : 'You lose a few steps.';
      return;
    }
    case 'hide': {
      scene.hid = true;
      scene.ran = true;
      const hour = hourOfDay(state.hour);
      const dark = hour >= 20 || hour < 6 ? 0.15 : 0;
      if (rng.chance(0.3 + scene.gap * 0.12 + dark)) settleChase(state, ctx, true);
      else {
        scene.gap = 0;
        scene.text = 'A flashlight finds your shoes.';
      }
      return;
    }
    case 'ditch':
      player.car = null;
      scene.ran = true;
      scene.gap = Math.min(2, scene.gap + 1);
      scene.text = 'You leave the door open and the engine running.';
      return;
    case 'stop':
      arrest(state, ctx, scene.crime, {
        ...{ selfDefense: scene.selfDefense, ran: scene.ran },
        before: 'You stop, and you keep your hands where they can see them.',
      });
  }
}

// -------------------------------------------------------------- arrest and jail

export function arrest(
  state: GameState,
  ctx: Ctx,
  crime: CrimeId,
  { selfDefense = false, ran = false, before = '' } = {},
): void {
  const { player } = state;
  const { law } = player;
  const worst = player.car?.stolen ? worse('car_theft', crime) : crime;
  const rule = ctx.data.balance.crime.rules[worst];
  if (player.car?.stolen) player.car = null;
  law.arrests++;
  law.wanted = 0;
  law.wantedFor = null;
  law.charge = {
    crime: worse(worst, law.charge?.crime ?? null),
    day: dayOf(state.hour) + ctx.rng.int(25, 50),
    selfDefense: selfDefense && (law.charge?.selfDefense ?? true),
    ran: ran || (law.charge?.ran ?? false),
  };
  if (worst !== 'shoplifting' && worst !== 'theft') {
    for (const gun of gunsOf(player)) ctx.takeItem(gun);
    ctx.takeItem('bat');
    law.carrying = false;
  }
  changeReputation(state, rule.felony ? -6 : -3);
  ctx.changeNeed('calm', -15, 'Arrested');
  ctx.notice('bad', `Arrested for ${NAMES[worst]}. Your day in court is in a few weeks.`);
  ctx.moment(`Arrested for ${NAMES[worst]}.`, rule.felony ? 65 : 45);
  if (rule.bail > 0) ctx.addDebt('bill', dollars(state, rule.bail), 'Bail bond fee');
  // Whoever walked out early still owes the days.
  const days = (rule.felony ? 3 : 1) + law.unserved;
  law.unserved = 0;
  jail(state, ctx, days, before);
}

export function jail(state: GameState, ctx: Ctx, days: number, before = ''): void {
  const { player } = state;
  player.place = 'police';
  player.outside = false;
  player.activity = null;
  player.lastDone['leave_until'] = dayOf(state.hour) + Math.min(days, 2);
  ctx.crisis('You are in jail');
  if (days > 3) ctx.loseJob('You were in jail and could not come to work.');
  player.law.term = { left: days, total: days };
  inside(state, ctx, before);
}

/** Days until the player is asked again how to spend them. Six times at most in a normal term. */
const stretchOf = ({ left, total }: { left: number; total: number }): number =>
  Math.min(left, total <= 3 ? total : Math.ceil(total / 6));

const CELL = 'A bunk, a steel sink, and a light that never goes all the way out.';
function inside(state: GameState, ctx: Ctx, before: string): void {
  stage(state, ctx, { kind: 'jail', text: before === '' ? CELL : before });
}
/** Whoever is serving time and has nothing to do is asked what to do with it. */
export function backToCell(state: GameState, ctx: Ctx): boolean {
  const { player, events } = state;
  if (!player.law.term || player.activity || events.pending) return false;
  player.place = 'police';
  inside(state, ctx, '');
  return true;
}

const closest = (state: GameState, ctx: Ctx): { id: string; name: string } | null => {
  let best: { id: string; name: string } | null = null;
  let most = 40;
  for (const def of ctx.data.npcs) {
    const npc = state.npcs[def.id]!;
    if (!npc.met || npc.gone || npc.affection < most) continue;
    most = npc.affection;
    best = { id: def.id, name: def.name.split(' ')[0]! };
  }
  return best;
};

function jailMoves(state: GameState, ctx: Ctx): Move[] {
  const term = state.player.law.term!;
  const friend = closest(state, ctx);
  const moves = [move('rest', 'Keep your head down', 'Quiet, and long.')];
  if (friend) moves.push(move('call', `Call ${friend.name}`, 'Someone who will pick up.'));
  moves.push(move('people', 'Get to know people', 'Raises your People skill.'));
  if (term.total > 3) {
    moves.push(
      move('work', 'Work in the kitchen', 'A dollar or so a day, and time off for good behavior.'),
      move('study', 'Read everything they have', 'Raises your Technical skill.'),
      move('exercise', 'Train in the yard', 'Raises your self-defense.'),
    );
  }
  if (term.left >= 5) {
    moves.push(move('escape', 'Try to get out', 'Very few people make it. It is another felony.'));
  }
  return moves;
}

function jailMove(state: GameState, ctx: Ctx, { id, label }: Move): void {
  const { player } = state;
  const { law } = player;
  const term = law.term!;
  if (id === 'escape') {
    if (ctx.rng.chance(ctx.data.balance.crime.escapeChance + player.fighting / 1200)) {
      end(state, label, 'The laundry truck stops at a light, and you are not in it any more.');
      law.unserved = term.left;
      law.term = null;
      law.wanted = 100;
      law.wantedFor = 'escape';
      player.place = 'bus_stop';
      player.outside = true;
      ctx.changeNeed('calm', -20, 'On the run');
      ctx.moment('Escaped from jail.', 88);
      return;
    }
    const more = 10 + Math.ceil(term.total * 0.2);
    term.left += more;
    term.total += more;
    ctx.changeNeed('calm', -12, 'Caught escaping');
    ctx.moment('Tried to escape from jail, and was caught.', 50);
    inside(state, ctx, `You get as far as the second door. They add ${more} days.`);
    return;
  }
  const days = stretchOf(term);
  end(state, label, 'The door closes. You learn what the building sounds like.');
  ctx.startActivity({
    type: 'jail',
    ref: id,
    label: days === 1 ? 'A night in jail' : `In jail, ${term.left} days to go`,
    hoursLeft: days * HOURS_PER_DAY,
  });
}

/** What a stretch inside did, and then the next one, or the way out. */
export function afterStretch(state: GameState, ctx: Ctx, how: string, hours: number): void {
  const { player } = state;
  const { term } = player.law;
  const days = Math.round(hours / HOURS_PER_DAY);
  player.law.jailDays += days;
  const said: string[] = [];
  switch (how) {
    case 'call': {
      const friend = closest(state, ctx);
      if (friend) {
        ctx.changeRelationship(friend.id, { affection: 3, trust: 1 });
        ctx.changeNeed('calm', 9, `Talked with ${friend.name}`);
        said.push(`${friend.name} stays on the line until it cuts off.`);
      }
      break;
    }
    case 'people':
      ctx.changeSkill('people', Math.min(3, days * 0.08));
      ctx.changeNeed('calm', 5, 'Company in jail');
      said.push('You know some names now, and what not to ask.');
      break;
    case 'work': {
      ctx.changeMoney(dollars(state, days * 1.2), 'Kitchen work in jail');
      const off = Math.floor(days * 0.2);
      if (term) term.left -= off;
      said.push(off > 0 ? `Good behavior takes ${off} days off.` : 'The soup is not your fault.');
      break;
    }
    case 'study':
      ctx.changeSkill('technical', Math.min(5, days * 0.12));
      said.push('You finish the shelf, including the plumbing manual.');
      break;
    case 'exercise':
      player.fighting = clamp(
        player.fighting + Math.min(6, days * 0.15) * (1 - player.fighting / 130),
        ...([0, 100] as const),
      );
      said.push('Push-ups are free.');
      break;
    default:
      ctx.changeNeed('calm', 3, 'Kept to yourself');
  }
  if (!term) {
    // A save from before terms were counted: the activity was the whole sentence.
    ctx.notice('info', 'Released. They give you your things in a paper bag.');
    return;
  }
  term.left -= days;
  if (term.left <= 0) {
    player.law.term = null;
    ctx.notice('info', 'Released. They give you your things in a paper bag.');
    return;
  }
  if (ctx.rng.chance(Math.min(0.35, days * 0.02))) {
    if (ctx.rng.chance(0.35 + player.fighting / 150)) {
      said.push('Somebody tests you in the lunch line. They do not do it twice.');
    } else {
      const hurt = Math.min(ctx.rng.int(6, 16), Math.max(0, player.needs.health - 15));
      ctx.changeNeed('health', -hurt, 'Hurt in jail');
      said.push('Somebody tests you in the lunch line. You lose, and you lose your lunch.');
    }
  }
  inside(state, ctx, said.join(' '));
}

// ---------------------------------------------------------------- for the window

export function viewPolice(
  state: GameState,
  ctx: Ctx,
  scene: Exclude<Scene, { kind: 'fight' | 'court' }>,
): { title: string; text: string; moves: Move[] } {
  if (scene.kind === 'chase') {
    return {
      title: scene.ran ? 'Still running' : 'Police',
      text: `${scene.text} ${GAPS[clamp(scene.gap, 0, 2)]!}`,
      moves: chaseMoves(state, scene),
    };
  }
  const { left } = state.player.law.term!;
  return {
    title: 'In jail',
    text: `${scene.text} ${left === 1 ? 'You are out tomorrow.' : `You have ${left} days left.`} How do you spend the time?`,
    moves: jailMoves(state, ctx),
  };
}
export function answerPolice(state: GameState, ctx: Ctx, choice: Move): void {
  if (state.scene?.kind === 'chase') chaseMove(state, ctx, state.scene, choice);
  else if (state.scene?.kind === 'jail') jailMove(state, ctx, choice);
}
