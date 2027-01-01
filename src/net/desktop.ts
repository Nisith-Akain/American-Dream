/** What the desktop app offers the page. In a browser there is none of it. */
import { z } from 'zod';
import { WORLD_SIZES, type WorldSize } from '../sim/core/types.ts';
import {
  foundShape,
  fromClient,
  playerName,
  startShape,
  type Found,
  type FromClient,
  type FromServer,
  type World,
} from './protocol.ts';

const look = z.number().int().min(0).max(63);
const id = z.string().regex(/^[a-z0-9]{1,40}$/);
export const hostRequest = z.object({
  /** One of the worlds started here before, or null for a new one. */
  worldId: id.nullable(),
  name: playerName,
  look,
  cityId: z.string().regex(/^[a-z-]{1,30}$/),
  seed: z.string().regex(/^[\w -]{1,40}$/),
  /** Only for a new world. An old one keeps the size it has. */
  size: z.enum(WORLD_SIZES),
  /** Whether people may also come in with a web browser. */
  web: z.boolean(),
  /** Only for a new world. In an old one the host changes it from inside. */
  start: startShape,
});
export const joinRequest = z.object({
  address: z.string().regex(/^\d{1,3}(\.\d{1,3}){3}$/),
  port: foundShape.shape.port,
  /** Known when the search found it. Picks the pass from last time. */
  worldId: id.nullable(),
  name: playerName,
  look,
});
export const clientMessage = fromClient.refine((message) => message.t !== 'join');

export type HostRequest = z.infer<typeof hostRequest>;
export type JoinRequest = z.infer<typeof joinRequest>;
export interface SavedWorld {
  id: string;
  name: string;
  cityId: string;
  size: WorldSize;
}
export type DesktopEvent =
  | { t: 'found'; found: Found }
  | { t: 'hosting'; addresses: string[]; port: number; findable: boolean; web: boolean }
  | { t: 'message'; message: FromServer }
  | { t: 'ended'; why: string };

export interface Desktop {
  /** In a browser: the world this page came from, which is the only one it can reach. */
  guestOf?: string;
  worlds(): Promise<SavedWorld[]>;
  /** Adds a world from a file to the ones started here, under an id of its own. */
  adopt(world: Omit<World, 'id'>): Promise<SavedWorld | null>;
  search(on: boolean): void;
  host(request: HostRequest): void;
  join(request: JoinRequest): void;
  send(message: FromClient): void;
  leave(): void;
  /** Returns a way to stop listening. */
  listen(listener: (event: DesktopEvent) => void): () => void;
}
declare global {
  interface Window {
    desktop?: Desktop;
  }
}
