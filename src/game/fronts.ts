/** Drawings of single buildings and rooms, kept as data in packs/, so that no two streets are alike. */
import { box, shade, type Ctx2D } from './art.ts';
import { PALETTE, type PaletteColor } from './palette.ts';

/** A colour of the palette, or the wall or sign colour the city gives this building. */
export type Paint = PaletteColor | 'wall' | 'sign';
/** Colour, x, y, width, height in pixels from the building's top left, and lighter or darker. */
export type Mark = readonly [
  paint: Paint,
  x: number,
  y: number,
  w: number,
  h: number,
  tone?: number,
];

export interface Front {
  id: string;
  /** A kind of place, or 'house'. */
  kind: string;
  name: string;
  /** In tiles. Buildings are six tiles high. */
  w: 5 | 6;
  /** Drawn in order, the first at the back. */
  marks: readonly Mark[];
  /** Glass, lit at night: x, y, width, height. */
  windows: readonly (readonly [number, number, number, number])[];
  /** Drawn over the windows: balconies, bars, plants. */
  over?: readonly Mark[];
}
export interface PackRoom {
  id: string;
  kind: string;
  name: string;
  /** Colours of the palette, or #rrggbb for floors that need a quieter one. */
  floor: string;
  wall: string;
  accent: string;
  tiled: boolean;
  plan: readonly string[];
}
export interface Pack {
  rooms: readonly PackRoom[];
  fronts: readonly Front[];
}

export const paintOf = (name: string): string =>
  name.startsWith('#') ? name : PALETTE[name as PaletteColor];

/** Everything but the door and its sign, which the city adds itself. */
export function drawFront(
  c: Ctx2D,
  front: Front,
  x: number,
  y: number,
  wall: string,
  sign: string,
): void {
  const mark = ([paint, mx, my, w, h, tone]: Mark): void => {
    const hex = paint === 'wall' ? wall : paint === 'sign' ? sign : PALETTE[paint];
    box(c, tone ? shade(hex, tone) : hex, x + mx, y + my, w, h);
  };
  front.marks.forEach(mark);
  for (const [wx, wy, w, h] of front.windows) {
    box(c, shade(wall, -0.35), x + wx - 1, y + wy - 1, w + 2, h + 2);
    box(c, PALETTE.steel, x + wx, y + wy, w, h);
    box(c, PALETTE.sky, x + wx, y + wy, w, Math.ceil(h / 3));
  }
  front.over?.forEach(mark);
}
