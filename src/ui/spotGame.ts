/** The one short game each shop is known for. Drawn by hand, played with Space, arrows or a tap. */
import type { Spot } from '../data/schemas/index.ts';
import { PALETTE as P } from '../game/palette.ts';
import { h } from './dom.ts';

export interface SpotGame {
  el: HTMLElement;
  stop(): void;
}
interface Hooks {
  /** For people who asked for less movement: everything at half the pace. */
  still: boolean;
  touch: boolean;
  sound(kind: 'hit' | 'miss' | 'tick'): void;
  done(score: number): void;
}
const W = 320;
const H = 170;
type Draw = CanvasRenderingContext2D;
interface Play {
  /** What to do, in one line. */
  how: string;
  /** Seconds since the last frame. Returns the score once it is over. */
  frame(c: Draw, seconds: number): number | null;
  press(): void;
  arrow?(way: number): void;
  tap?(x: number, y: number): void;
}
const box = (c: Draw, color: string, x: number, y: number, w: number, height: number): void => {
  c.fillStyle = color;
  c.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(height));
};
const words = (
  c: Draw,
  text: string,
  x: number,
  y: number,
  size = 12,
  color: string = P.paper,
): void => {
  c.fillStyle = color;
  c.font = `bold ${size}px Verdana, sans-serif`;
  c.textAlign = 'center';
  c.fillText(text, x, y);
};
/** Three lamps along the top: how it is going. */
function lamps(c: Draw, results: readonly boolean[], of: number): void {
  for (let i = 0; i < of; i++) {
    const at = W / 2 + (i - (of - 1) / 2) * 20;
    box(c, P.ink, at - 7, 8, 14, 14);
    box(c, results[i] === undefined ? P.slate : results[i] ? P.mint : P.rose, at - 5, 10, 10, 10);
  }
}

/** Stop the needle inside the green, three times. */
function timing(pace: number, hooks: Hooks): Play {
  let at = 0;
  let way = 1;
  let zone = 0.6;
  let pause = 0.5;
  const results: boolean[] = [];
  const wide = (): number => 0.2 - results.length * 0.045;
  return {
    how: 'Stop it in the green. Three tries.',
    press() {
      if (pause > 0 || results.length >= 3) return;
      const hit = Math.abs(at - zone) < wide() / 2 + 0.012;
      results.push(hit);
      hooks.sound(hit ? 'hit' : 'miss');
      pause = 0.7;
      if (results.length < 3) zone = 0.2 + Math.random() * 0.6;
    },
    frame(c, seconds) {
      if (pause > 0) pause -= seconds;
      else {
        at += way * seconds * pace * (0.75 + results.length * 0.3);
        if (at > 1 || at < 0) {
          way = -way;
          at = Math.max(0, Math.min(1, at));
        }
      }
      lamps(c, results, 3);
      box(c, P.ink, 24, 74, W - 48, 30);
      box(c, P.steel, 27, 77, W - 54, 24);
      if (results.length < 3) {
        const span = W - 54;
        box(c, P.green, 27 + (zone - wide() / 2) * span, 77, wide() * span, 24);
        box(c, P.mint, 27 + zone * span - 1, 77, 2, 24);
      }
      const needle = 27 + at * (W - 54);
      box(c, P.gold, needle - 2, 66, 4, 46);
      box(c, P.ink, needle - 5, 62, 10, 6);
      return results.length >= 3 && pause <= 0 ? results.filter(Boolean).length : null;
    },
  };
}

/** Things pop up. Take the gold ones, leave the red ones. */
function targets(pace: number, hooks: Hooks): Play {
  let time = 12;
  let points = 0;
  let next = 0.4;
  let sight = { x: W / 2, y: H / 2 };
  let things: { x: number; y: number; left: number; bad: boolean; drift: number }[] = [];
  const shoot = (x: number, y: number): void => {
    const hit = things.find((t) => Math.hypot(t.x - x, t.y - y) < 17);
    if (!hit) {
      hooks.sound('tick');
      return;
    }
    things = things.filter((t) => t !== hit);
    points = Math.max(0, points + (hit.bad ? -2 : 1));
    hooks.sound(hit.bad ? 'miss' : 'hit');
  };
  return {
    how: hooks.touch
      ? 'Tap the gold ones. Leave the red ones.'
      : 'Click the gold ones, or aim with the arrows and press Space. Leave the red ones.',
    press: () => shoot(sight.x, sight.y),
    tap(x, y) {
      sight = { x, y };
      shoot(x, y);
    },
    // Straight to the next one that way, so the keyboard is as quick as a hand.
    arrow(way) {
      const [dx, dy] = [
        [0, -1],
        [1, 0],
        [0, 1],
        [-1, 0],
      ][way] as [number, number];
      const ahead = things
        .map((t) => ({ t, along: (t.x - sight.x) * dx + (t.y - sight.y) * dy }))
        .filter(({ along }) => along > 6)
        .sort((a, b) => a.along - b.along)[0]?.t;
      if (ahead) sight = { x: ahead.x, y: ahead.y };
      else {
        sight.x = Math.max(12, Math.min(W - 12, sight.x + dx * 24));
        sight.y = Math.max(36, Math.min(H - 12, sight.y + dy * 24));
      }
    },
    frame(c, seconds) {
      time -= seconds;
      next -= seconds;
      if (next <= 0 && time > 0.8) {
        next = 0.85 / pace;
        things.push({
          x: 24 + Math.random() * (W - 48),
          y: 50 + Math.random() * (H - 80),
          left: 2.1 / pace,
          bad: Math.random() < 0.28,
          drift: (Math.random() - 0.5) * 34 * pace,
        });
      }
      things = things.filter((t) => (t.left -= seconds) > 0);
      for (const t of things) {
        t.x = Math.max(14, Math.min(W - 14, t.x + t.drift * seconds));
        const size = Math.min(1, t.left * 3) * 13;
        box(c, P.ink, t.x - size - 2, t.y - size - 2, size * 2 + 4, size * 2 + 4);
        box(c, t.bad ? P.red : P.gold, t.x - size, t.y - size, size * 2, size * 2);
        if (size > 8) words(c, t.bad ? '×' : '•', t.x, t.y + 5, 15, t.bad ? P.paper : P.ink);
      }
      box(c, P.paper, sight.x - 9, sight.y - 1, 18, 2);
      box(c, P.paper, sight.x - 1, sight.y - 9, 2, 18);
      box(c, P.slate, 24, 10, W - 48, 6);
      box(c, P.gold, 24, 10, ((W - 48) * Math.max(0, time)) / 12, 6);
      words(c, `${points}`, W / 2, 32, 13);
      if (time > 0) return null;
      const share = points / pace;
      return share >= 7.5 ? 3 : share >= 5 ? 2 : share >= 2.5 ? 1 : 0;
    },
  };
}

/** Four lamps play a tune. Play it back. */
function memory(pace: number, hooks: Hooks): Play {
  const make = (n: number): number[] => {
    const tune: number[] = [];
    while (tune.length < n) {
      const pick = Math.floor(Math.random() * 4);
      if (pick !== tune.at(-1)) tune.push(pick);
    }
    return tune;
  };
  let round = 0;
  let tune = make(3);
  let clock = -0.7;
  let given = 0;
  let lit = { pad: -1, left: 0 };
  let over = -1;
  const step = 0.62 / pace;
  const results: boolean[] = [];
  const spots = [
    [W / 2, 58],
    [W / 2 + 52, 95],
    [W / 2, 132],
    [W / 2 - 52, 95],
  ] as const;
  const colors = [P.sky, P.gold, P.mint, P.rose];
  const listening = (): boolean => clock > step * tune.length + 0.1 && over < 0;
  const give = (pad: number): void => {
    if (!listening()) return;
    lit = { pad, left: 0.18 };
    const right = tune[given] === pad;
    if (right && ++given < tune.length) {
      hooks.sound('tick');
      return;
    }
    results.push(right);
    hooks.sound(right ? 'hit' : 'miss');
    given = 0;
    if (!right || ++round >= 3) over = 0.7;
    else {
      tune = make(3 + round);
      clock = -0.8;
    }
  };
  return {
    how: hooks.touch ? 'Watch, then tap it back.' : 'Watch, then repeat it with the arrow keys.',
    press: () => undefined,
    arrow: give,
    tap(x, y) {
      const pad = spots.findIndex(([px, py]) => Math.hypot(px - x, py - y) < 24);
      if (pad >= 0) give(pad);
    },
    frame(c, seconds) {
      const before = clock;
      clock += seconds;
      lit.left -= seconds;
      if (over >= 0) over -= seconds;
      const beat = Math.floor(clock / step);
      const playing = clock >= 0 && beat < tune.length;
      if (playing && Math.floor(before / step) !== beat) hooks.sound('tick');
      const shown = playing && clock % step < step * 0.7 ? tune[beat] : -1;
      lamps(c, results, 3);
      for (const [i, [x, y]] of spots.entries()) {
        const on = shown === i || (lit.pad === i && lit.left > 0);
        box(c, P.ink, x - 20, y - 17, 40, 34);
        box(c, on ? colors[i]! : P.steel, x - 17, y - 14, 34, 28);
        words(c, '↑→↓←'[i]!, x, y + 5, 14, on ? P.ink : P.mist);
      }
      words(c, over >= 0 ? '' : listening() ? 'Your turn' : 'Watch', 48, 100, 12);
      return results.length > 0 && over < 0 && (round >= 3 || results.at(-1) === false)
        ? results.filter(Boolean).length
        : null;
    },
  };
}

/** Every push is worth more, and may be the one too many. */
function push(pace: number, hooks: Hooks): Play {
  const RISK = [0.12, 0.28, 0.45].map((risk) => Math.min(0.6, risk * pace));
  let level = 0;
  let spin = 0;
  let end = -1;
  let lost = false;
  let settled = false;
  const take = (): void => {
    if (spin > 0 || end >= 0 || level === 0) return;
    hooks.sound('hit');
    settled = true;
    end = 0.5;
  };
  return {
    how: hooks.touch
      ? 'Tap the right side to push your luck, the left side to take what you have.'
      : 'Space pushes your luck. The left arrow takes what you have.',
    press() {
      if (spin > 0 || end >= 0) return;
      spin = 0.8;
      hooks.sound('tick');
    },
    arrow(way) {
      if (way === 3) take();
      else this.press();
    },
    tap(x) {
      if (x < W / 2) take();
      else this.press();
    },
    frame(c, seconds) {
      if (end >= 0) end -= seconds;
      if (spin > 0) {
        spin -= seconds;
        if (spin <= 0) {
          lost = Math.random() < RISK[level]!;
          hooks.sound(lost ? 'miss' : 'hit');
          if (lost) end = 0.9;
          else if (++level === 3) end = 0.7;
        }
      }
      const shake = spin > 0 ? Math.sin(spin * 60) * 3 : 0;
      for (let i = 0; i < 3; i++) {
        const y = 118 - i * 34;
        box(c, P.ink, W / 2 - 62 + shake, y, 124, 28);
        box(c, i < level ? (lost ? P.rose : P.green) : P.steel, W / 2 - 59 + shake, y + 3, 118, 22);
        const text =
          i < level ? 'Yours' : i === level ? `${Math.round((1 - RISK[i]!) * 100)} in 100` : '';
        words(c, text, W / 2 + shake, y + 19, 12);
      }
      words(c, level > 0 && end < 0 ? '← Take it' : '', 50, 100, 12, P.gold);
      words(c, end < 0 ? 'Push' : lost ? 'Gone' : '', W - 50, 100, 12, P.gold);
      return end < 0 && (lost || level === 3 || settled) ? (lost ? 0 : level) : null;
    },
  };
}

export function spotGame(
  spot: Pick<Spot, 'title' | 'keeper' | 'kind' | 'pace'>,
  hooks: Hooks,
): SpotGame {
  const canvas = h('canvas', { class: 'arcade', width: W, height: H, tabIndex: 0 });
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', spot.title);
  const pace = spot.pace * (hooks.still ? 0.5 : 1);
  const kinds = { timing, targets, memory, push, luck: timing };
  const play = kinds[spot.kind](pace, hooks);
  const c = canvas.getContext('2d')!;
  c.imageSmoothingEnabled = false;
  let last = performance.now();
  let frame = 0;
  let stopped = false;
  const ARROWS = ['ArrowUp', 'ArrowRight', 'ArrowDown', 'ArrowLeft'];
  const LETTERS = ['w', 'd', 's', 'a'];
  const onKey = (event: KeyboardEvent): void => {
    const way = Math.max(ARROWS.indexOf(event.key), LETTERS.indexOf(event.key.toLowerCase()));
    if (way < 0 && event.key !== ' ' && event.key !== 'Enter') return;
    // Space on the Close button closes; anywhere else it plays.
    if (way < 0 && event.target instanceof Element && event.target.closest('button')) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.repeat) return;
    if (way >= 0) play.arrow?.(way);
    else play.press();
  };
  canvas.addEventListener('pointerdown', (event) => {
    const area = canvas.getBoundingClientRect();
    const x = ((event.clientX - area.left) / area.width) * W;
    const y = ((event.clientY - area.top) / area.height) * H;
    if (play.tap) play.tap(x, y);
    else play.press();
  });
  const el = h(
    'div',
    { class: 'spot-game' },
    h('p', { class: 'keeper' }, spot.keeper),
    canvas,
    h('p', { class: 'panel-note' }, play.how),
  );
  const stop = (): void => {
    stopped = true;
    cancelAnimationFrame(frame);
    document.removeEventListener('keydown', onKey, true);
  };
  const step = (now: number): void => {
    if (stopped) return;
    frame = requestAnimationFrame(step);
    const seconds = Math.min(0.05, (now - last) / 1000);
    last = now;
    box(c, P.night, 0, 0, W, H);
    for (let y = 0; y < H; y += 12) box(c, P.ink, 0, y, W, 1);
    const score = play.frame(c, seconds);
    if (score === null) return;
    stop();
    hooks.done(score);
  };
  document.addEventListener('keydown', onKey, true);
  frame = requestAnimationFrame(step);
  return { el, stop };
}
