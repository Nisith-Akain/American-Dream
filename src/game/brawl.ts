/** Fists and guns on the street: what is swung at, who swings back, and who runs. */
import type Phaser from 'phaser';
import { PALETTE } from './palette.ts';
import type { Cell } from './map.ts';
import type { Arm } from '../sim/core/types.ts';

export interface Body {
  sprite: Phaser.GameObjects.Sprite;
  path: Cell[];
  speed: number;
  facing: number;
  flip: boolean;
  readonly cell: Cell;
  face(dx: number, dy: number): void;
  show(moving: boolean): void;
  follow(seconds: number): boolean;
}
export interface BrawlHost {
  scene: Phaser.Scene;
  player(): Body;
  crowd(): Body[];
  /** The number this passer-by is remembered by. */
  who(index: number): number;
  route(from: Cell, to: Cell): Cell[];
  awayFrom(from: Cell): Cell;
  /** The officers who are after the player, or about to be. */
  officers(): readonly { walker: Body; health: number }[];
  hurtOfficer(index: number, damage: number, dx: number, dy: number): void;
  free(x1: number, y1: number, x2: number, y2: number): boolean;
  onSwing(arm: Arm): void;
  onStrike(weapon: 'fist' | 'bat' | 'gun', hit: boolean, who?: number, officer?: boolean): void;
  onStruck(by: 'fist' | 'bullet'): void;
  /** Something happened that this passer-by would have words for. */
  onWords(index: number, about: Words): void;
}
export type Words = 'angry' | 'fight' | 'hurt' | 'flee' | 'lost';

interface Foe {
  health: number;
  mood: 'angry' | 'fleeing' | 'down';
  /** Seconds left of this mood. */
  left: number;
  /** Until the next swing, and how long the swing has been drawn back. */
  wait: number;
  drawn: number;
  speed: number;
  /** Robbed by the player: runs harder, and does not give up at the first corner. */
  grudge: boolean;
}

const color = (hex: string): number => Number.parseInt(hex.slice(1), 16);
interface Weapon {
  reach: number;
  damage: number;
  /** Seconds between two of them. */
  pause: number;
  /** How far off the middle still counts: the cosine of the angle. */
  cone: number;
  /** How many it can hit at once. */
  most: number;
  gun: boolean;
}
export const WEAPONS: Record<Arm, Weapon> = {
  fist: { reach: 24, damage: 1, pause: 0.32, cone: 0.5, most: 1, gun: false },
  bat: { reach: 30, damage: 2, pause: 0.5, cone: 0.2, most: 2, gun: false },
  handgun: { reach: 130, damage: 2, pause: 0.45, cone: 0.8, most: 1, gun: true },
  shotgun: { reach: 78, damage: 4, pause: 1, cone: 0.72, most: 4, gun: true },
  rifle: { reach: 210, damage: 4, pause: 0.95, cone: 0.93, most: 1, gun: true },
};
/** How long a blow shows before it lands: time to step away. */
const TELEGRAPH = 0.4;

export class Brawl {
  private foes = new Map<number, Foe>();
  private cooldown = 0;

  constructor(private readonly host: BrawlHost) {}

  /** True while this passer-by is doing something other than strolling. */
  holds(index: number): boolean {
    return this.foes.has(index);
  }

  private aim(): { x: number; y: number } {
    const { facing, flip } = this.host.player();
    if (facing === 2) return { x: flip ? -1 : 1, y: 0 };
    return { x: 0, y: facing === 1 ? -1 : 1 };
  }

  /** Whoever is ahead of the player and within reach, nearest first. */
  private targets({ reach, cone, most }: Weapon): { officer: boolean; index: number }[] {
    const from = this.host.player().sprite;
    const aim = this.aim();
    const found: { officer: boolean; index: number; gap: number }[] = [];
    const look = (body: Body, index: number, officer: boolean): void => {
      const dx = body.sprite.x - from.x;
      const dy = body.sprite.y - from.y;
      const gap = Math.hypot(dx, dy);
      if (gap > reach) return;
      // Anyone close enough to touch counts; farther off they have to be in front.
      if (gap > 12 && (dx * aim.x + dy * aim.y) / gap < cone) return;
      if (gap > 30 && !this.host.free(from.x, from.y, body.sprite.x, body.sprite.y)) return;
      found.push({ officer, index, gap });
    };
    for (const [i, body] of this.host.crowd().entries()) {
      if (body.sprite.visible && this.foes.get(i)?.mood !== 'down') look(body, i, false);
    }
    for (const [i, { walker, health }] of this.host.officers().entries()) {
      if (health > 0) look(walker, i, true);
    }
    return found.sort((a, b) => a.gap - b.gap).slice(0, most);
  }

  flash(x: number, y: number, size: number, hex: string, ms = 140): void {
    const spark = this.host.scene.add.circle(x, y, size, color(hex), 0.9).setDepth(27);
    this.host.scene.time.delayedCall(ms, () => spark.destroy());
  }
  tracer(x1: number, y1: number, x2: number, y2: number): void {
    const line = this.host.scene.add
      .line(0, 0, x1, y1, x2, y2, color(PALETTE.canary))
      .setOrigin(0)
      .setDepth(27);
    this.host.scene.time.delayedCall(90, () => line.destroy());
    this.flash(x1, y1, 4, PALETTE.gold, 90);
  }

  attack(arm: Arm): void {
    if (this.cooldown > 0) return;
    const weapon = WEAPONS[arm];
    const { gun } = weapon;
    this.cooldown = weapon.pause;
    const found = this.targets(weapon);
    const { sprite } = this.host.player();
    const aim = this.aim();
    this.host.onSwing(arm);
    const bodyOf = ({ officer, index }: { officer: boolean; index: number }): Body =>
      officer ? this.host.officers()[index]!.walker : this.host.crowd()[index]!;
    if (gun) {
      const first = found[0] && arm !== 'shotgun' ? bodyOf(found[0]).sprite : null;
      const angle = Math.atan2(aim.y, aim.x);
      for (const off of arm === 'shotgun' ? [-0.3, -0.1, 0.1, 0.3] : [0]) {
        const end = first ?? {
          x: sprite.x + Math.cos(angle + off) * weapon.reach,
          y: sprite.y + Math.sin(angle + off) * weapon.reach,
        };
        this.tracer(sprite.x + aim.x * 8, sprite.y - 4 + aim.y * 8, end.x, end.y - 4);
      }
      this.host.scene.cameras.main.shake(90, arm === 'handgun' ? 0.004 : 0.008);
    } else {
      const wide = arm === 'bat' ? 5 : 3;
      this.flash(sprite.x + aim.x * 11, sprite.y - 4 + aim.y * 11, wide, PALETTE.paper);
    }
    const kind = arm === 'fist' || arm === 'bat' ? arm : 'gun';
    if (found.length === 0) {
      if (!gun) return;
      this.scatter(sprite, [], gun);
      this.host.onStrike(kind, false);
      return;
    }
    for (const target of found) {
      if (!target.officer) this.hurt(target.index, weapon.damage, gun);
      else {
        const { sprite: hit } = bodyOf(target);
        this.flash(hit.x, hit.y - 6, 6, PALETTE.rose);
        this.host.hurtOfficer(target.index, weapon.damage, aim.x, aim.y);
      }
    }
    const people = found.filter((t) => !t.officer).map((t) => t.index);
    this.scatter(sprite, people, gun);
    for (const { officer, index } of found) {
      this.host.onStrike(kind, true, officer ? undefined : this.host.who(index), officer);
    }
  }

  private foe(index: number): Foe {
    let foe = this.foes.get(index);
    if (!foe) {
      const { speed } = this.host.crowd()[index]!;
      foe = { health: 3, mood: 'angry', left: 12, wait: 0.6, drawn: 0, speed, grudge: false };
      this.foes.set(index, foe);
    }
    return foe;
  }

  /** This one was wronged, and comes after the player. */
  provoke(index: number): void {
    const body = this.host.crowd()[index];
    if (!body) return;
    const foe = this.foe(index);
    if (foe.mood === 'down') return;
    Object.assign(foe, { mood: 'angry', left: 26, health: 4, wait: 0.5, grudge: true });
    body.path = [];
  }
  /** How many are after the player now. */
  angry(): number {
    return [...this.foes.values()].filter((foe) => foe.mood === 'angry').length;
  }

  private hurt(index: number, damage: number, gun: boolean): void {
    const body = this.host.crowd()[index]!;
    const foe = this.foe(index);
    const aim = this.aim();
    this.flash(body.sprite.x, body.sprite.y - 6, 5, PALETTE.rose);
    body.sprite.x += aim.x * (3 + damage * 2);
    body.sprite.y += aim.y * (3 + damage * 2);
    body.path = [];
    foe.drawn = 0;
    foe.health -= gun ? Math.max(3, damage) : damage;
    if (foe.health <= 0) {
      foe.mood = 'down';
      foe.left = 9;
      body.sprite.setAngle(90).setTint(color(PALETTE.mist));
    } else if (gun || Math.random() < 0.3) this.flee(body, foe);
    else {
      foe.mood = 'angry';
      foe.left = 12;
      this.host.onWords(index, 'hurt');
    }
  }

  private flee(body: Body, foe: Foe): void {
    foe.mood = 'fleeing';
    foe.left = 6;
    body.sprite.clearTint();
    body.path = this.host.route(body.cell, this.host.awayFrom(body.cell)).slice(0, 30);
  }

  /** Those who saw it: a couple wade in, the rest get out of the way. */
  private scatter(at: { x: number; y: number }, hit: number[], gun: boolean): void {
    let joined = [...this.foes.values()].filter((f) => f.mood === 'angry').length;
    for (const [i, body] of this.host.crowd().entries()) {
      if (hit.includes(i) || !body.sprite.visible || this.foes.has(i)) continue;
      if (Math.hypot(body.sprite.x - at.x, body.sprite.y - at.y) > (gun ? 170 : 80)) continue;
      const foe = this.foe(i);
      if (!gun && joined < 3 && Math.random() < 0.45) {
        joined++;
        this.host.onWords(i, 'fight');
      } else {
        this.flee(body, foe);
        if (Math.random() < 0.4) this.host.onWords(i, 'flee');
      }
    }
  }

  update(seconds: number): void {
    this.cooldown -= seconds;
    const { sprite, cell } = this.host.player();
    const crowd = this.host.crowd();
    for (const [i, foe] of this.foes) {
      const body = crowd[i]!;
      foe.left -= seconds;
      const gap = Math.hypot(body.sprite.x - sprite.x, body.sprite.y - sprite.y);
      if (foe.left <= 0 || (foe.mood === 'angry' && gap > (foe.grudge ? 230 : 170))) {
        if (foe.mood === 'angry') this.host.onWords(i, 'lost');
        this.calm(i);
        continue;
      }
      if (foe.mood === 'down') continue;
      if (foe.mood === 'fleeing') {
        body.speed = foe.speed * 2.4;
        body.follow(seconds);
        continue;
      }
      foe.wait -= seconds;
      if (foe.drawn > 0) {
        foe.drawn -= seconds;
        if (foe.drawn > 0) continue;
        body.sprite.clearTint();
        foe.wait = 0.9;
        if (gap > 18) continue;
        this.flash(sprite.x, sprite.y - 6, 5, PALETTE.rose);
        this.host.onStruck('fist');
      } else if (gap <= 15) {
        body.path = [];
        body.face(sprite.x - body.sprite.x, sprite.y - body.sprite.y);
        body.show(false);
        if (foe.wait <= 0) {
          foe.drawn = TELEGRAPH;
          body.sprite.setTint(color(PALETTE.gold));
        }
      } else {
        body.speed = foe.grudge ? 72 : 62;
        body.path = this.host.route(body.cell, cell);
        // The last steps are straight at the player, not to the middle of their tile.
        if (body.path.length <= 1) {
          const step = Math.min(gap, body.speed * seconds);
          body.face(sprite.x - body.sprite.x, sprite.y - body.sprite.y);
          body.sprite.x += ((sprite.x - body.sprite.x) / gap) * step;
          body.sprite.y += ((sprite.y - body.sprite.y) / gap) * step;
          body.show(true);
        } else {
          // The first tile of a route is the one they stand on.
          body.path.shift();
          body.follow(seconds);
        }
      }
    }
  }

  private calm(index: number): void {
    const body = this.host.crowd()[index]!;
    body.sprite.setAngle(0).clearTint();
    body.path = [];
    body.speed = this.foes.get(index)!.speed;
    this.foes.delete(index);
  }
  /** Everyone goes back to their day. */
  reset(): void {
    for (const i of [...this.foes.keys()]) this.calm(i);
  }
}
