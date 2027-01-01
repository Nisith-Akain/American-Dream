/** The worlds started on this computer, and the passes to worlds on others. */
import { randomBytes } from 'node:crypto';
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { rulesShape, worldShape, type Rules, type World } from '../src/net/protocol.ts';

const ownWorld = worldShape.extend({
  rules: rulesShape,
  passes: z.array(z.string().max(64)).max(500),
  playedAt: z.number(),
});
export type OwnWorld = z.infer<typeof ownWorld>;
const fileShape = z.object({
  own: z.array(ownWorld),
  /** World id to the pass that opens it. */
  passes: z.record(z.string(), z.string()),
});
type Stored = z.infer<typeof fileShape>;
const MOST_OWN = 10;

export class Worlds {
  private readonly file: string;
  private readonly stored: Stored;

  constructor(folder: string) {
    this.file = join(folder, 'worlds.json');
    let raw: unknown = null;
    try {
      raw = JSON.parse(readFileSync(this.file, 'utf8'));
    } catch {
      // None yet, or not readable. Either way there is nothing to carry on with.
    }
    const read = fileShape.safeParse(raw);
    this.stored = read.success ? read.data : { own: [], passes: {} };
  }
  get own(): readonly OwnWorld[] {
    return [...this.stored.own].sort((a, b) => b.playedAt - a.playedAt);
  }
  open(id: string | null, fresh: Omit<World, 'id'>, start?: Rules['start']): OwnWorld {
    const known = id === null ? undefined : this.stored.own.find((world) => world.id === id);
    const world: OwnWorld = known ?? {
      ...{ ...fresh, id: randomBytes(8).toString('hex') },
      ...{ rules: { together: true, ...(start ? { start } : {}) }, passes: [], playedAt: 0 },
    };
    world.playedAt = Date.now();
    this.stored.own = [world, ...this.own.filter((one) => one !== world)].slice(0, MOST_OWN);
    this.save();
    return world;
  }
  passFor(worldId: string | null): string | null {
    return worldId === null ? null : (this.stored.passes[worldId] ?? null);
  }
  keepPass(worldId: string, pass: string): void {
    this.stored.passes[worldId] = pass;
    this.save();
  }
  save(): void {
    try {
      // Written next to the old one first, so that a crash halfway never loses it.
      writeFileSync(`${this.file}.new`, JSON.stringify(this.stored));
      renameSync(`${this.file}.new`, this.file);
    } catch (error) {
      console.error('Could not save the list of worlds', error);
    }
  }
}
