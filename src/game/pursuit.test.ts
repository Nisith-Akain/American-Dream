import { describe, expect, it } from 'vitest';
import type { Body } from './brawl.ts';
import { BLOCK_H, findPath, isWalkable, placeInfo, TILE, type Cell } from './map.ts';
import { clearLine, hidingTime, missBy, Pursuit, type Officer } from './pursuit.ts';

const centre = (c: Cell): [number, number] => [c.x * TILE + 8, c.y * TILE + 8];
const nothing = new Proxy({}, { get: () => () => nothing }) as never;

class Dummy {
  path: Cell[] = [];
  speed = 0;
  facing = 0;
  flip = false;
  sprite: Record<string, unknown> & { x: number; y: number };
  constructor(cell: Cell) {
    const [x, y] = centre(cell);
    const chain = (): unknown => this.sprite;
    this.sprite = { x, y, setVisible: chain, setAngle: chain, setTint: chain, destroy: chain };
  }
  get cell(): Cell {
    return { x: Math.floor(this.sprite.x / TILE), y: Math.floor(this.sprite.y / TILE) };
  }
  face(): void {}
  show(): void {}
  follow(seconds: number): boolean {
    let left = this.speed * seconds;
    while (left > 0 && this.path[0]) {
      const [x, y] = centre(this.path[0]);
      const gap = Math.hypot(x - this.sprite.x, y - this.sprite.y);
      const step = Math.min(gap, left);
      if (gap > 0) {
        this.sprite.x += ((x - this.sprite.x) / gap) * step;
        this.sprite.y += ((y - this.sprite.y) / gap) * step;
      }
      left -= step;
      if (step === gap) this.path.shift();
    }
    return this.path.length === 0;
  }
}
const near = (from: Cell, least: number, most: number): Cell => {
  for (let i = 0; i < 60; i++) {
    const row = Math.floor(from.y / BLOCK_H) + Math.floor(Math.random() * 3) - 1;
    const x =
      from.x +
      Math.round((least + Math.random() * (most - least)) * (Math.random() < 0.5 ? -1 : 1));
    const cell = { x, y: row * BLOCK_H + (Math.random() < 0.5 ? 8 : 1) };
    if (cell.y > 1 && isWalkable(cell.x, cell.y)) return cell;
  }
  return from;
};

/** Runs one chase to its end. A smart runner makes for corners, away from whoever is close. */
export function chase(
  stars: number,
  runs: boolean,
  care = 14,
): { away: boolean; seconds: number; shot: number } {
  const player = new Dummy(placeInfo('park').door);
  player.speed = 110;
  let end: boolean | null = null;
  let shot = 0;
  const officer = (least: number, most: number): Officer => ({
    walker: new Dummy(near(player.cell, least, most)) as unknown as Body,
    ...{ car: null, health: 4, dazed: 0, wait: 1, aim: null },
  });
  const pursuit = new Pursuit(
    {
      scene: { add: { graphics: () => nothing } } as never,
      player: () => player as unknown as Body,
      ...{ driving: () => false, pace: () => 110, stars: () => stars, dark: () => false },
      ...{ tracer: () => undefined, onChase: () => undefined, onShot: () => undefined },
      newOfficer: officer,
      around: (cell) => near(cell, 2, 12),
      onStruck: () => shot++,
      onWreck: () => undefined,
      onEnd: (away) => (end = away),
    },
    [],
  );
  let seconds = 0;
  let think = 0;
  while (end === null && seconds < 180) {
    seconds += 1 / 30;
    think -= 1 / 30;
    if (runs && think <= 0) {
      think = care > 5 ? 0.5 : 1;
      const others = pursuit.officers.map((o) => o.walker.sprite);
      let best = -Infinity;
      for (let i = 0; i < care; i++) {
        const path = findPath(player.cell, near(player.cell, 4, 22)).slice(0, 16);
        if (path.length < 3) continue;
        const [ex, ey] = centre(path.at(-1)!);
        let score = 0;
        for (const { x, y } of others) {
          const early = path.slice(0, 7).map(centre);
          const closest = Math.min(...early.map(([cx, cy]) => Math.hypot(cx - x, cy - y)));
          score += Math.min(closest, 90) * 2 + Math.min(200, Math.hypot(ex - x, ey - y)) * 0.5;
          if (closest < 34) score -= 400;
          if (!clearLine(x, y, ex, ey)) score += 60;
        }
        if (score > best) {
          best = score;
          player.path = path;
        }
      }
    }
    player.follow(1 / 30);
    pursuit.update(1 / 30);
  }
  return { away: end === true, seconds, shot };
}

describe('the chase', () => {
  it('catches whoever stands still, and soon', () => {
    for (let i = 0; i < 5; i++) {
      const { away, seconds } = chase(1, false);
      expect(away).toBe(false);
      expect(seconds).toBeLessThan(20);
    }
  });
  it('can be escaped by breaking the line of sight, and takes longer with more stars', () => {
    const wins = Array.from({ length: 30 }, () => chase(2, true)).filter((one) => one.away).length;
    expect(wins).toBeGreaterThan(5);
    expect(hidingTime(5)).toBeGreaterThan(hidingTime(1));
  });
  it('misses a player who steps aside', () => {
    const from = { x: 0, y: 0 };
    expect(missBy(from, { x: 100, y: 0 }, { x: 60, y: 2 })).toBeCloseTo(2);
    expect(missBy(from, { x: 100, y: 0 }, { x: 60, y: 20 })).toBeCloseTo(20);
    expect(missBy(from, { x: 100, y: 0 }, { x: -30, y: 0 })).toBe(Infinity);
  });
  it('sees along a street and not through a building', () => {
    const { door, x, y, w } = placeInfo('library');
    const [dx, dy] = centre(door);
    expect(clearLine(dx, dy, dx + 60, dy)).toBe(true);
    expect(clearLine((x - 1) * TILE, (y + 2) * TILE, (x + w + 1) * TILE, (y + 2) * TILE)).toBe(
      false,
    );
  });
});

if (process.env['TUNE']) {
  it('tuning', () => {
    for (const stars of [1, 2, 3, 4, 5]) {
      const all = Array.from({ length: 50 }, () => chase(stars, true, 3));
      const mean = (f: (r: (typeof all)[number]) => number): string =>
        (all.reduce((sum, r) => sum + f(r), 0) / all.length).toFixed(1);
      console.log(
        stars,
        'away',
        mean((r) => (r.away ? 100 : 0)),
        's',
        mean((r) => r.seconds),
        'shot',
        mean((r) => r.shot),
      );
    }
  }, 60_000);
}
