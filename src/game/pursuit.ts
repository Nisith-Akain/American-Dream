/** The police on the player's heels: who sees them, who shoots, and when they have been lost. */
import type Phaser from 'phaser';
import type { Body } from './brawl.ts';
import { findPath, isWalkable, TILE, type Cell } from './map.ts';
import { PALETTE } from './palette.ts';

export interface Officer {
  walker: Body;
  car: Phaser.GameObjects.Image | null;
  health: number;
  /** Seconds until they are steady again, and until they may shoot again. */
  dazed: number;
  wait: number;
  /** Drawing a bead: the seconds left, and the point the shot will go to. */
  aim: { left: number; x: number; y: number } | null;
}
export interface ChaseView {
  stars: number;
  seen: boolean;
  /** How far they are towards losing the player, 0 to 1, in steps of a tenth. */
  lost: number;
  /** What is left of the car, 0 to 1, or null on foot. */
  car: number | null;
}
export interface PursuitHost {
  scene: Phaser.Scene;
  player(): Body;
  driving(): boolean;
  /** Walking speed and driving speed of the player just now. */
  pace(): number;
  stars(): number;
  dark(): boolean;
  tracer(x1: number, y1: number, x2: number, y2: number): void;
  newOfficer(least: number, most: number): Officer;
  /** A place on the pavement to search next. */
  around(cell: Cell): Cell;
  onChase(view: ChaseView): void;
  onShot(): void;
  onStruck(): void;
  /** The car gives out. The player is on foot when this returns. */
  onWreck(): void;
  onEnd(away: boolean): void;
}

const color = (hex: string): number => Number.parseInt(hex.slice(1), 16);
/** How far an officer sees, in tiles, on foot and from a car. */
const SIGHT = 13;
const SIGHT_DRIVING = 19;
/** After this many seconds they tire of it, and look less and less far. */
const PATIENCE = 40;
const FIRE_RANGE = 130;
/** The line that shows where a bullet is about to go stays this long: time to step aside. */
const AIM_SECONDS = 0.45;
const BACKUP = [7, 14, 22, 31] as const;
/** Seconds out of sight that it takes, by stars. */
export const hidingTime = (stars: number): number => 2.6 + stars * 0.9;
/** How fast they are next to a healthy player. Tried with a runner who sees everything. */
const paceOf = (stars: number): number => 0.81 + stars * 0.03;
const CAR_LIFE = 6;
export const officerHealth = (stars: number): number => (stars >= 4 ? 6 : 4);

/** Whether a straight line between two points on the map is free of buildings. */
export function clearLine(x1: number, y1: number, x2: number, y2: number): boolean {
  const steps = Math.ceil(Math.hypot(x2 - x1, y2 - y1) / 8);
  for (let i = 1; i < steps; i++) {
    const x = Math.floor((x1 + ((x2 - x1) * i) / steps) / TILE);
    const y = Math.floor((y1 + ((y2 - y1) * i) / steps) / TILE);
    if (!isWalkable(x, y)) return false;
  }
  return true;
}
/** How far a point lies from the line a bullet takes. */
export function missBy(
  from: { x: number; y: number },
  to: { x: number; y: number },
  point: { x: number; y: number },
): number {
  const [dx, dy] = [to.x - from.x, to.y - from.y];
  const length = Math.hypot(dx, dy) || 1;
  const along = ((point.x - from.x) * dx + (point.y - from.y) * dy) / length;
  if (along < 0) return Infinity;
  return Math.abs((point.x - from.x) * dy - (point.y - from.y) * dx) / length;
}

export class Pursuit {
  readonly officers: Officer[];
  private time = 0;
  private unseen = 0;
  private seen = true;
  private replan = 0;
  private joined = 0;
  private gate = 1.2;
  private damage = 0;
  private bumped = 0;
  /** A breath after a crash or a stagger in which nobody can grab the player. */
  private grace = 0;
  private drove: boolean;
  private last: Cell;
  private light: { x: number; y: number } | null = null;
  private told = '';
  private readonly lines: Phaser.GameObjects.Graphics;

  constructor(
    private readonly host: PursuitHost,
    waiting: Officer[],
  ) {
    this.officers = waiting;
    if (waiting.length === 0) waiting.push(host.newOfficer(10, 14), host.newOfficer(12, 17));
    this.last = host.player().cell;
    this.drove = host.driving();
    this.lines = host.scene.add.graphics().setDepth(26);
    for (const officer of waiting) officer.health = officerHealth(host.stars());
    this.tell();
  }

  private tell(): void {
    const view: ChaseView = {
      stars: this.host.stars(),
      seen: this.seen,
      lost: Math.min(1, Math.floor((this.unseen / hidingTime(this.host.stars())) * 10) / 10),
      car: this.host.driving() ? Math.max(0, 1 - this.damage / CAR_LIFE) : null,
    };
    const key = JSON.stringify(view);
    if (key === this.told) return;
    this.told = key;
    this.host.onChase(view);
  }

  private look(): boolean {
    const { sprite } = this.host.player();
    const far = this.host.driving() ? SIGHT_DRIVING : SIGHT;
    const night = this.host.dark() ? 0.75 : 1;
    const range = Math.max(4, far * night - Math.max(0, this.time - PATIENCE) * 0.25) * TILE;
    if (this.light && Math.hypot(this.light.x - sprite.x, this.light.y - sprite.y) < 30)
      return true;
    return this.officers.some(({ walker, health }) => {
      if (health <= 0) return false;
      const { x, y } = walker.sprite;
      return Math.hypot(sprite.x - x, sprite.y - y) < range && clearLine(x, y, sprite.x, sprite.y);
    });
  }

  /** Hit by the player. */
  hurt(index: number, damage: number, dx: number, dy: number): void {
    const officer = this.officers[index];
    if (!officer || officer.health <= 0) return;
    const { sprite } = officer.walker;
    officer.health -= damage;
    officer.dazed = 0.5 + damage * 0.25;
    officer.aim = null;
    officer.walker.path = [];
    const push = 6 + damage * 3;
    if (
      isWalkable(
        Math.floor((sprite.x + dx * push) / TILE),
        Math.floor((sprite.y + dy * push) / TILE),
      )
    ) {
      sprite.x += dx * push;
      sprite.y += dy * push;
    }
    if (officer.health > 0) return;
    officer.car?.destroy();
    officer.car = null;
    sprite.setVisible(true).setAngle(90).setTint(color(PALETTE.mist));
  }

  update(seconds: number): void {
    const { host } = this;
    const player = host.player();
    const { sprite } = player;
    const stars = host.stars();
    const driving = host.driving();
    this.time += seconds;
    this.replan -= seconds;
    this.gate -= seconds;
    this.grace -= seconds;
    this.bumped -= seconds;
    if (driving !== this.drove) this.swap(driving);

    const standing = this.officers.filter((o) => o.health > 0).length;
    const next = BACKUP[this.joined];
    if (standing < stars + 1 && next !== undefined && this.time > next) {
      this.joined++;
      const fresh = host.newOfficer(16, 24);
      fresh.health = officerHealth(stars);
      this.officers.push(fresh);
    }
    this.fly(seconds, stars);
    this.seen = this.look();
    if (this.seen) {
      this.last = player.cell;
      this.unseen = Math.max(0, this.unseen - seconds * 3);
    } else this.unseen += seconds;

    const replan = this.replan <= 0;
    if (replan) this.replan = 0.3;
    // Slower than a healthy player, so it takes being cut off, cornered or shot.
    const speed = host.pace() * paceOf(stars);
    for (const officer of this.officers) {
      const { walker, car } = officer;
      if (officer.health <= 0) continue;
      officer.wait -= seconds;
      officer.dazed -= seconds;
      if (officer.dazed > 0) continue;
      const { x, y } = walker.sprite;
      if (officer.aim) {
        // Feet still, both hands on the gun.
        this.shoot(officer, seconds);
        // Shot down: there is no chase any more.
        if (this.over) return;
        if (!car) {
          walker.face(sprite.x - x, sprite.y - y);
          walker.show(false);
          continue;
        }
      }
      walker.speed = speed;
      if (replan) {
        if (this.seen) walker.path = findPath(walker.cell, player.cell);
        else if (walker.path.length === 0) {
          const near =
            Math.abs(walker.cell.x - this.last.x) + Math.abs(walker.cell.y - this.last.y);
          walker.path = findPath(walker.cell, near > 3 ? this.last : host.around(this.last));
        }
      }
      walker.follow(seconds);
      if (car) {
        const [dx, dy] = [walker.sprite.x - x, walker.sprite.y - y];
        if (Math.abs(dx) + Math.abs(dy) > 0.01) {
          if (Math.abs(dx) >= Math.abs(dy)) car.setAngle(0).setFlipX(dx < 0);
          else car.setFlipX(false).setAngle(dy > 0 ? 90 : -90);
        }
        car.setPosition(walker.sprite.x, walker.sprite.y).setDepth(10 + walker.sprite.y / 1000);
      }
      const gap = Math.hypot(walker.sprite.x - sprite.x, walker.sprite.y - sprite.y);
      this.takeAim(officer, gap, stars);
      if (driving && gap < 20) this.ram(officer, x, y);
      else if (!driving && gap < 11 && this.grace <= 0) {
        host.onEnd(false);
        return;
      }
      if (this.over) return;
    }
    this.tell();
    if (this.unseen >= hidingTime(stars)) host.onEnd(true);
  }
  private over = false;

  private takeAim(officer: Officer, gap: number, stars: number): void {
    const { sprite } = this.host.player();
    const { x, y } = officer.walker.sprite;
    if (stars < 3 || officer.aim || officer.wait > 0 || this.gate > 0) return;
    if (gap > FIRE_RANGE || gap < 26 || !clearLine(x, y, sprite.x, sprite.y)) return;
    const off = (Math.random() - 0.5) * 0.34;
    const angle = Math.atan2(sprite.y - y, sprite.x - x) + off;
    officer.aim = {
      left: AIM_SECONDS,
      x: x + Math.cos(angle) * FIRE_RANGE * 1.25,
      y: y + Math.sin(angle) * FIRE_RANGE * 1.25,
    };
    this.gate = Math.max(0.55, 1.5 - stars * 0.18);
    officer.wait = 2.2;
  }
  private shoot(officer: Officer, seconds: number): void {
    const aim = officer.aim!;
    aim.left -= seconds;
    if (aim.left > 0) return;
    officer.aim = null;
    const { sprite } = this.host.player();
    const from = { x: officer.walker.sprite.x, y: officer.walker.sprite.y };
    this.host.tracer(from.x, from.y - 4, aim.x, aim.y - 4);
    this.host.onShot();
    if (missBy(from, aim, sprite) > (this.host.driving() ? 13 : 7)) return;
    if (!clearLine(from.x, from.y, sprite.x, sprite.y)) return;
    if (this.host.driving()) this.dent();
    else this.host.onStruck();
  }
  private ram(officer: Officer, x: number, y: number): void {
    if (this.bumped > 0) return;
    this.bumped = 0.7;
    // They bounce off, and need a moment.
    officer.walker.sprite.setPosition(x, y);
    officer.dazed = 0.9;
    this.host.scene.cameras.main.shake(120, 0.006);
    this.dent();
  }
  private dent(): void {
    this.damage++;
    if (this.damage < CAR_LIFE) return;
    this.damage = 0;
    this.host.onWreck();
    this.grace = 1.6;
  }

  /** Everyone gets in, or out, as the player does. */
  private swap(driving: boolean): void {
    this.drove = driving;
    this.damage = 0;
    this.grace = Math.max(this.grace, 0.8);
    for (const officer of this.officers) {
      if (officer.health <= 0) continue;
      const { sprite } = officer.walker;
      officer.car?.destroy();
      officer.car = driving ? this.host.scene.add.image(sprite.x, sprite.y, 'car_police') : null;
      officer.aim = null;
      sprite.setVisible(!driving);
    }
  }

  /** At five stars a helicopter joins. Its light is slower than a runner who turns corners. */
  private fly(seconds: number, stars: number): void {
    if (stars < 5) return;
    const { sprite } = this.host.player();
    this.light ??= { x: sprite.x - 300, y: sprite.y - 160 };
    const [dx, dy] = [sprite.x - this.light.x, sprite.y - this.light.y];
    const gap = Math.hypot(dx, dy) || 1;
    const step = Math.min(gap, (gap > 240 ? 260 : 66) * seconds);
    this.light.x += (dx / gap) * step;
    this.light.y += (dy / gap) * step;
  }

  /** Bullets on their way, and the light from above. */
  draw(): void {
    this.lines.clear();
    if (this.light) {
      const { x, y } = this.light;
      this.lines.fillStyle(color(PALETTE.canary), 0.3).fillCircle(x, y, 30);
      this.lines.fillStyle(color(PALETTE.ink), 0.35).fillEllipse(x + 26, y - 44, 26, 8);
      this.lines.fillStyle(color(PALETTE.ink), 0.35).fillRect(x + 6, y - 45, 40, 2);
    }
    for (const { aim, walker, health } of this.officers) {
      if (!aim || health <= 0) continue;
      const strong = 1 - aim.left / AIM_SECONDS;
      this.lines.lineStyle(1 + strong, color(PALETTE.rose), 0.35 + strong * 0.5);
      this.lines.lineBetween(walker.sprite.x, walker.sprite.y - 4, aim.x, aim.y - 4);
    }
  }
  destroy(): void {
    this.over = true;
    this.lines.destroy();
    for (const { walker, car } of this.officers) {
      walker.sprite.destroy();
      car?.destroy();
    }
  }
}
