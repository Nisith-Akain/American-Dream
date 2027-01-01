/** The game's whole palette. Every colour on screen comes from here. */
export const PALETTE = {
  ink: '#14121f',
  night: '#1f1d33',
  slate: '#34344f',
  steel: '#565a75',
  stone: '#8a8c9e',
  mist: '#c3c4cc',
  paper: '#f4ecd8',
  sand: '#d9bf8c',
  clay: '#b5794f',
  brick: '#8c4a3c',
  soil: '#573a35',
  gold: '#f2b63d',
  orange: '#e07a3a',
  red: '#cf4a4a',
  rose: '#e58d8d',
  plum: '#7a4469',
  violet: '#8d78c9',
  blue: '#4a78c2',
  sky: '#86bde0',
  teal: '#3d8f8a',
  mint: '#8fd1a8',
  green: '#4f9a55',
  moss: '#35633f',
  // Carbonless form paper: white, canary and pink copies, and the blue the copies come out in.
  sheet: '#f8f8f4',
  canary: '#f7e08a',
  pink: '#f3bfc4',
  carbon: '#2b3c78',
} as const;
export type PaletteColor = keyof typeof PALETTE;

export const SKIN_TONES = [
  '#f3cfae',
  '#e0ac7e',
  '#c78a5c',
  '#a56a43',
  '#7d4a30',
  '#573222',
] as const;
export const HAIR_COLORS = [
  '#1c1820',
  '#4a3026',
  '#8a5a33',
  '#c98f45',
  '#9a9aa6',
  '#2f2430',
] as const;
export const TOP_COLORS = [
  PALETTE.blue,
  PALETTE.red,
  PALETTE.teal,
  PALETTE.gold,
  PALETTE.plum,
  PALETTE.green,
  PALETTE.steel,
  PALETTE.clay,
] as const;
