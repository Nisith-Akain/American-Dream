/**
 * Checks the drawings in src/game/packs and makes pictures of them, without a browser.
 *   node tools/packs.ts            checks all of them together
 *   node tools/packs.ts food out   checks food.json, and writes out/food-rooms-1.png and so on
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { crc32, deflateSync } from 'node:zlib';
import { THEMES, type Ctx2D } from '../src/game/art.ts';
import { drawFront, type Pack } from '../src/game/fronts.ts';
import { packProblems } from '../src/game/packCheck.ts';
import { PALETTE } from '../src/game/palette.ts';
import { drawRoom, insideOf } from '../src/game/rooms.ts';

const FOLDER = 'src/game/packs';
const [only, out] = process.argv.slice(2);
const names = readdirSync(FOLDER)
  .filter((file) => file.endsWith('.json'))
  .map((file) => file.slice(0, -5))
  .filter((name) => !only || name === only);
const packs = names.map(
  (name) => JSON.parse(readFileSync(`${FOLDER}/${name}.json`, 'utf8')) as Pack,
);

const problems = packProblems(packs);
for (const [i, name] of names.entries()) {
  const { rooms, fronts } = packs[i]!;
  console.log(`${name}: ${rooms.length} rooms, ${fronts.length} fronts`);
}
console.log(problems.length === 0 ? 'No problems.' : problems.slice(0, 60).join('\n'));
if (problems.length > 60) console.log(`and ${problems.length - 60} more`);
if (problems.length > 0) process.exitCode = 1;

/** The few things of a canvas that the drawings use. */
class Sheet {
  readonly pixels: Uint8Array;
  fillStyle = '#000000';
  globalAlpha = 1;
  imageSmoothingEnabled = false;
  private at = { x: 0, y: 0 };
  readonly w: number;
  readonly h: number;
  constructor(w: number, h: number) {
    this.w = w;
    this.h = h;
    this.pixels = new Uint8Array(w * h * 3);
  }
  move(x: number, y: number): void {
    this.at = { x, y };
  }
  fillRect(x0: number, y0: number, w: number, h: number): void {
    const n = Number.parseInt(this.fillStyle.slice(1), 16);
    const color = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    const [left, top] = [Math.round(x0 + this.at.x), Math.round(y0 + this.at.y)];
    for (let y = Math.max(0, top); y < Math.min(this.h, top + h); y++) {
      for (let x = Math.max(0, left); x < Math.min(this.w, left + w); x++) {
        const at = (y * this.w + x) * 3;
        for (let i = 0; i < 3; i++) {
          this.pixels[at + i] =
            this.pixels[at + i]! * (1 - this.globalAlpha) + color[i]! * this.globalAlpha;
        }
      }
    }
  }
  /** Twice as large, so that single pixels can be seen. */
  png(): Buffer {
    const [w, h] = [this.w * 2, this.h * 2];
    const raw = Buffer.alloc((w * 3 + 1) * h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const from = ((y >> 1) * this.w + (x >> 1)) * 3;
        raw.set(this.pixels.subarray(from, from + 3), y * (w * 3 + 1) + 1 + x * 3);
      }
    }
    const chunk = (type: string, data: Buffer): Buffer => {
      const body = Buffer.concat([Buffer.from(type), data]);
      const ends = Buffer.alloc(8);
      ends.writeUInt32BE(data.length, 0);
      ends.writeUInt32BE(crc32(body), 4);
      return Buffer.concat([ends.subarray(0, 4), body, ends.subarray(4)]);
    };
    const head = Buffer.alloc(13);
    head.writeUInt32BE(w, 0);
    head.writeUInt32BE(h, 4);
    head.set([8, 2, 0, 0, 0], 8);
    return Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      ...[chunk('IHDR', head), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))],
    ]);
  }
}

if (only && out && (problems.length === 0 || process.argv.includes('--anyway'))) {
  mkdirSync(out, { recursive: true });
  const { rooms, fronts } = packs[0]!;
  const themes = Object.values(THEMES);
  const signs = [PALETTE.red, PALETTE.teal, PALETTE.violet, PALETTE.gold, PALETTE.moss];
  const save = (kind: string, page: number, sheet: Sheet): void => {
    const file = `${out}/${only}-${kind}-${page}.png`;
    writeFileSync(file, sheet.png());
    console.log(file);
  };
  /** Nine rooms a picture, three to a row, in the order of the file. */
  for (let from = 0; from < rooms.length; from += 9) {
    const sheet = new Sheet(3 * 424, 3 * 248);
    rooms.slice(from, from + 9).forEach((one, i) => {
      sheet.move((i % 3) * 424 + 4, Math.floor(i / 3) * 248 + 4);
      drawRoom(sheet as unknown as Ctx2D, insideOf(one));
    });
    save('rooms', from / 9 + 1, sheet);
  }
  /** Twenty-four fronts a picture, eight to a row. */
  for (let from = 0; from < fronts.length; from += 24) {
    const sheet = new Sheet(8 * 108, 3 * 124);
    sheet.fillStyle = themes[0]!.grass;
    sheet.fillRect(0, 0, sheet.w, sheet.h);
    fronts.slice(from, from + 24).forEach((one, i) => {
      const wall = themes[i % themes.length]!.walls[i % 3]!;
      const sign = signs[i % signs.length]!;
      sheet.move((i % 8) * 108 + 6, Math.floor(i / 8) * 124 + 20);
      drawFront(sheet as unknown as Ctx2D, one, 0, 0, wall, sign);
      // Where the city puts the door and the sign over it.
      const door = Math.floor(one.w / 2) * 16 + 1;
      const lift = one.kind === 'house' ? 5 : 0;
      sheet.fillStyle = PALETTE.soil;
      sheet.fillRect(door - 1, 74 - lift, 16, 22);
      if (one.kind === 'house') return;
      sheet.fillStyle = sign;
      sheet.fillRect(door - 9, 60, 32, 13);
    });
    save('fronts', from / 24 + 1, sheet);
  }
}
