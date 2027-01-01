/** Blows struck and taken as they happen on the street. The map decides who was hit. */
import type { GameSystem } from '../core/engine.ts';
import { formatMoney } from '../core/prices.ts';
import { changeReputation, gunsOf } from '../core/status.ts';
import type { CrimeId, GameState } from '../core/types.ts';
import { arrest, dollars, escalate, police, starsOf, witnesses, worse } from './law.ts';
import { remember } from './residents.ts';

export const canShoot = ({ player }: Readonly<GameState>): boolean =>
  player.law.carrying && gunsOf(player).length > 0;

export const brawlSystem: GameSystem = {
  id: 'brawl',

  handleAction(state, action, ctx) {
    const { player } = state;
    const { scene, events } = state;
    if (action.type === 'grab_car') {
      // Only with the police behind: any other time, taking a car has its own risks.
      if (scene?.kind !== 'chase' || player.car) return true;
      if (!ctx.data.cars.some((car) => car.id === action.car)) return true;
      player.car = { id: action.car, stolen: true, sinceHour: state.hour, paid: 0 };
      changeReputation(state, -4);
      escalate(scene, 2, 'car_theft');
      return true;
    }
    if (action.type === 'wreck_car') {
      if (scene?.kind !== 'chase' || !player.car) return true;
      if (!player.car.stolen) {
        // Towed home. A car that was paid for is not lost, but the garage sends a bill.
        const bill = dollars(state, ctx.data.balance.crime.wreckCost);
        ctx.addDebt('bill', bill, 'Car repair');
        ctx.notice('bad', `Your car is towed home. The repair costs ${formatMoney(bill)}.`);
        player.garage.push(player.car);
      }
      player.car = null;
      ctx.changeNeed('health', -6, 'Crashed a car');
      return true;
    }
    if (action.type !== 'strike' && action.type !== 'struck') return false;
    // A blow can land while the police are on their way, but not across any other window.
    if (events.pending && scene?.kind !== 'chase') return true;

    if (action.type === 'strike') {
      const gun = action.weapon === 'gun';
      if (gun && !canShoot(state)) return true;
      if (action.weapon === 'bat' && !player.items.includes('bat')) return true;
      let crime: CrimeId = 'assault';
      if (gun) {
        crime = 'shooting';
        const deadly = ctx.data.balance.crime.shotDeathShare;
        if (action.hit && ctx.rng.chance(deadly)) crime = 'killing';
      }
      if (action.who !== undefined) remember(state, action.who, -45, 'fought');
      // One bad minute can only cost so much of a name, however many shots were in it.
      changeReputation(state, scene?.kind === 'chase' ? -2 : gun ? -12 : -3);
      witnesses(state, ctx, gun ? -0.9 : -0.3);
      ctx.changeNeed('calm', scene?.kind === 'chase' ? -2 : gun ? -12 : -2, 'Violence');
      player.fighting = Math.min(100, player.fighting + 0.2);
      if (scene?.kind === 'chase') {
        const hurt = action.officer === true && action.hit;
        escalate(scene, hurt ? (gun ? 4 : 3) + Number(crime === 'killing') : starsOf(scene), crime);
        if (hurt) scene.selfDefense = false;
      } else if (ctx.rng.chance(gun ? 1 : 0.3)) {
        police(state, ctx, crime, gun ? 'A shot, then screaming, then sirens.' : 'Someone called.');
      } else {
        // Nobody rang this time. A scuffle of many blows is still only one thing to be wanted for.
        const { law } = player;
        law.wanted = Math.max(law.wanted, ctx.data.balance.crime.rules[crime].heat);
        law.wantedFor = worse(crime, law.wantedFor);
      }
      return true;
    }

    const shot = action.by === 'bullet';
    const toughness = 1 - player.fighting / 250;
    const hurt = Math.round((shot ? ctx.rng.int(12, 22) : ctx.rng.int(3, 7)) * toughness);
    ctx.changeNeed('health', -hurt, shot ? 'Shot' : 'Hit in a fight');
    ctx.changeNeed('calm', -3, 'Violence');
    if (player.needs.health > 10) return true;
    if (scene?.kind === 'chase') {
      arrest(state, ctx, scene.crime, {
        ...{ selfDefense: scene.selfDefense, ran: true },
        before: 'You go down, and they are on you before you can get up.',
      });
    } else ctx.hospitalize(shot ? 'You were shot.' : 'You were beaten in the street.');
    return true;
  },
};
