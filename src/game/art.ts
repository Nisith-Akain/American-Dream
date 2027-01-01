/** All pixel art is drawn here in code, from the palette. No image files. */
import type { NpcDef } from '../data/schemas/index.ts';
import { HAIR_COLORS, PALETTE, SKIN_TONES, TOP_COLORS } from './palette.ts';
import { TILE } from './map.ts';

export type Ctx2D = CanvasRenderingContext2D;
export type Look = NpcDef['look'];

export interface CityTheme {
  ground: string;
  groundSpeck: string;
  grass: string;
  grassSpeck: string;
  sidewalk: string;
  walls: readonly string[];
  tree: 'cactus' | 'maple' | 'cypress';
  /** Tint laid over the day, so each city has its own light. */
  light: string;
}
const P = PALETTE;
export const THEMES: Record<string, CityTheme> = {
  phoenix: {
    ground: P.sand,
    groundSpeck: P.clay,
    grass: '#b9ad62',
    grassSpeck: P.green,
    sidewalk: '#d8cdb4',
    walls: [P.clay, P.paper, '#cf8f62', P.sand, '#a96b52'],
    tree: 'cactus',
    light: '#fff0d0',
  },
  detroit: {
    ground: '#6f8052',
    groundSpeck: P.moss,
    grass: P.green,
    grassSpeck: P.moss,
    sidewalk: '#a9aab0',
    walls: [P.brick, '#77503f', P.steel, '#9c5a45', '#6d6172'],
    tree: 'maple',
    light: '#eef2ff',
  },
  'san-francisco': {
    ground: '#7d9a6a',
    groundSpeck: P.green,
    grass: '#5fa267',
    grassSpeck: P.moss,
    sidewalk: P.mist,
    walls: [P.rose, P.sky, P.paper, P.mint, '#d9a86a'],
    tree: 'cypress',
    light: '#eaf4ff',
  },
};
export const themeFor = (cityId: string): CityTheme => THEMES[cityId] ?? THEMES['detroit']!;

export const box = (c: Ctx2D, color: string, x: number, y: number, w: number, h: number): void => {
  c.fillStyle = color;
  c.fillRect(x, y, w, h);
};
/** Repeatable scatter, so the same city always looks the same. */
export const speck = (x: number, y: number, salt: number): number => {
  const n = Math.imul(x * 374761393 + y * 668265263 + salt * 144665, 1274126177);
  return ((n ^ (n >>> 13)) >>> 0) / 4294967296;
};
export function shade(hex: string, amount: number): string {
  const n = Number.parseInt(hex.slice(1), 16);
  const part = (shift: number): string => {
    const value = (n >> shift) & 255;
    const next = amount < 0 ? value * (1 + amount) : value + (255 - value) * amount;
    return Math.round(next).toString(16).padStart(2, '0');
  };
  return `#${part(16)}${part(8)}${part(0)}`;
}

// ---------------------------------------------------------------------- people

/** One person: three frames each for facing down, up and right. */
export function drawPerson(c: Ctx2D, ox: number, oy: number, look: Look): void {
  const skin = SKIN_TONES[look.skin]!;
  const hair = HAIR_COLORS[look.hair]!;
  const top = TOP_COLORS[look.top]!;
  const dark = shade(top, -0.28);
  const pants = P.slate;
  for (let facing = 0; facing < 3; facing++) {
    for (let step = 0; step < 3; step++) {
      const x = ox + step * TILE;
      const y = oy + facing * TILE;
      const bob = step === 0 ? 0 : 1;
      c.globalAlpha = 0.25;
      box(c, P.ink, x + 4, y + 14, 8, 2);
      c.globalAlpha = 1;
      // Legs
      if (facing === 2) {
        const spread = step === 0 ? 0 : step === 1 ? 2 : -1;
        box(c, pants, x + 6 - (spread > 0 ? 1 : 0), y + 11, 2, 4);
        box(c, pants, x + 8 + (spread > 0 ? 1 : 0), y + 11, 2, step === 2 ? 3 : 4);
      } else {
        box(c, pants, x + 5, y + 11, 2, step === 1 ? 3 : 4);
        box(c, pants, x + 9, y + 11, 2, step === 2 ? 3 : 4);
      }
      // Body and arms
      const by = y + 6 + bob;
      if (facing === 2) {
        box(c, top, x + 5, by, 6, 6);
        box(c, dark, x + 7, by + 1, 2, 4);
        box(c, skin, x + 7, by + 5, 2, 1);
      } else {
        box(c, top, x + 4, by, 8, 6);
        box(c, dark, x + 3, by + 1, 1, 4);
        box(c, dark, x + 12, by + 1, 1, 4);
        box(c, skin, x + 3, by + 5, 1, 1);
        box(c, skin, x + 12, by + 5, 1, 1);
        if (facing === 0) box(c, dark, x + 7, by, 2, 2);
      }
      // Head
      const hy = y + bob;
      box(c, skin, x + 5, hy + 1, 6, 5);
      const { style } = look;
      if (style !== 'bald') {
        box(c, hair, x + 5, hy, 6, 2);
        if (facing === 1)
          box(c, hair, x + 5, hy + 1, 6, style === 'short' || style === 'cap' ? 3 : 5);
        else if (facing === 0) {
          box(c, hair, x + 4, hy + 1, 1, style === 'long' || style === 'curly' ? 5 : 2);
          box(c, hair, x + 11, hy + 1, 1, style === 'long' || style === 'curly' ? 5 : 2);
        } else box(c, hair, x + 4, hy + 1, 2, style === 'long' || style === 'curly' ? 5 : 3);
        if (style === 'bun') box(c, hair, x + 7, hy - 1, 3, 1);
        if (style === 'curly') {
          box(c, hair, x + 4, hy, 8, 1);
          box(c, hair, x + 6, hy - 1, 4, 1);
        }
        if (style === 'cap') {
          box(c, dark, x + 4, hy, 8, 2);
          if (facing === 2) box(c, dark, x + 11, hy + 1, 3, 1);
        }
      }
      if (facing === 0) {
        box(c, P.ink, x + 6, hy + 3, 1, 1);
        box(c, P.ink, x + 9, hy + 3, 1, 1);
      } else if (facing === 2) box(c, P.ink, x + 9, hy + 3, 1, 1);
    }
  }
}

export const PLAYER_LOOKS: readonly Look[] = [
  { skin: 1, hair: 1, top: 3, style: 'short' },
  { skin: 4, hair: 0, top: 2, style: 'curly' },
  { skin: 0, hair: 3, top: 1, style: 'long' },
  { skin: 3, hair: 0, top: 0, style: 'bun' },
  { skin: 5, hair: 0, top: 7, style: 'cap' },
  { skin: 2, hair: 4, top: 4, style: 'bald' },
];

export type CarShape = 'low' | 'long' | 'tall' | 'classic';

/** The ones for the rich, which nobody should mistake for a sedan. */
function drawFineCar(c: Ctx2D, color: string, shape: CarShape): void {
  const [light, dark] = [shade(color, 0.35), shade(color, -0.3)];
  const wheel = (x: number, y: number, size: number, hub: string): void => {
    box(c, P.ink, x, y, size, size);
    box(c, hub, x + 2, y + 2, size - 4, size - 4);
  };
  if (shape === 'low') {
    // A wedge with a wing at the back.
    box(c, color, 1, 9, 32, 5);
    box(c, color, 5, 7, 22, 3);
    box(c, light, 5, 7, 27, 1);
    box(c, dark, 10, 3, 12, 5);
    box(c, P.sky, 12, 4, 4, 3);
    box(c, P.sky, 17, 4, 6, 3);
    box(c, dark, 0, 4, 6, 2);
    box(c, dark, 2, 6, 2, 4);
    box(c, dark, 13, 11, 7, 2);
    wheel(4, 10, 7, P.mist);
    wheel(23, 10, 7, P.mist);
  } else if (shape === 'long') {
    box(c, color, 0, 6, 34, 8);
    box(c, light, 0, 6, 34, 1);
    box(c, dark, 3, 1, 25, 6);
    for (const x of [5, 11, 17, 22]) box(c, P.sky, x, 2, 4, 4);
    box(c, P.gold, 0, 10, 34, 1);
    wheel(3, 11, 6, P.mist);
    wheel(25, 11, 6, P.mist);
  } else if (shape === 'tall') {
    box(c, color, 1, 4, 32, 9);
    box(c, light, 1, 4, 32, 2);
    box(c, dark, 3, 0, 22, 6);
    box(c, P.sky, 5, 1, 8, 4);
    box(c, P.sky, 15, 1, 8, 4);
    box(c, P.steel, 0, 6, 3, 6);
    box(c, P.steel, 31, 10, 3, 3);
    wheel(4, 10, 8, P.steel);
    wheel(22, 10, 8, P.steel);
  } else {
    // Open roof, long hood, white wheels.
    box(c, color, 1, 8, 32, 5);
    box(c, color, 0, 10, 34, 3);
    box(c, light, 1, 8, 32, 1);
    box(c, P.clay, 8, 6, 9, 3);
    box(c, P.sky, 18, 3, 2, 6);
    box(c, P.paper, 1, 12, 32, 1);
    wheel(4, 10, 7, P.paper);
    wheel(24, 10, 7, P.paper);
  }
  box(c, P.gold, 32, shape === 'tall' ? 7 : 9, 2, 2);
}

/** A car seen from the side, facing right. */
export function drawCar(
  c: Ctx2D,
  color: string,
  x = 0,
  y = 0,
  siren = false,
  shape?: CarShape,
): void {
  c.globalAlpha = 0.25;
  box(c, P.ink, x + 2, y + 15, 30, 3);
  c.globalAlpha = 1;
  if (shape) {
    c.save();
    c.translate(x, y);
    drawFineCar(c, color, shape);
    c.restore();
    return;
  }
  box(c, color, x, y + 6, 34, 8);
  box(c, shade(color, 0.25), x, y + 6, 34, 2);
  box(c, shade(color, -0.25), x + 7, y, 19, 7);
  box(c, P.sky, x + 9, y + 2, 7, 4);
  box(c, P.sky, x + 18, y + 2, 6, 4);
  box(c, P.ink, x + 5, y + 12, 6, 5);
  box(c, P.ink, x + 23, y + 12, 6, 5);
  box(c, P.gold, x + 32, y + 8, 2, 2);
  if (!siren) return;
  box(c, P.blue, x + 12, y + 8, 10, 4);
  box(c, P.red, x + 13, y, 4, 2);
  box(c, P.sky, x + 17, y, 4, 2);
}
