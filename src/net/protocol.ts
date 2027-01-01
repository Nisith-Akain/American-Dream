/**
 * What the games on one network say to each other: one JSON object per line. Everything that comes
 * in is checked against these shapes first, on both sides. The other end may be anybody.
 */
import { z } from 'zod';
import { PLACE_IDS, WORLD_SIZES } from '../sim/core/types.ts';

/** Raised whenever two versions of the game could no longer understand each other. */
export const PROTOCOL = 2;
export const GAME_PORT = 47625;
export const SEARCH_PORT = 47624;
export const MOST_PLAYERS = 8;
/** Longer than anything the game sends. */
export const LONGEST_LINE = 4096;
export const LONGEST_CHAT = 240;
/** The mark in a page that was handed out by somebody's game. */
export const WORLD_TAG = 'american-dream-world';

const noControls = (text: string): string =>
  text.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ' ').trim();
export const playerName = z
  .string()
  .max(60)
  .transform((text) => [...noControls(text).replace(/\s+/g, ' ')].slice(0, 20).join('').trim())
  .pipe(z.string().min(1));
export const chatText = z
  .string()
  .max(LONGEST_CHAT * 4)
  .transform((text) => [...noControls(text)].slice(0, LONGEST_CHAT).join(''))
  .pipe(z.string().min(1));

const id = z.string().regex(/^[a-z0-9]{1,40}$/);
const secret = z.string().regex(/^[a-f0-9]{32}$/);
const cityId = z.string().regex(/^[a-z-]{1,30}$/);
const seed = z.string().regex(/^[\w -]{1,40}$/);
const look = z.number().int().min(0).max(63);

/** Where somebody is, in map pixels, and what that looks like. */
export const spotShape = z.object({
  x: z.number().min(-1000).max(100_000),
  y: z.number().min(-1000).max(100_000),
  /** 0 down, 1 up, 2 sideways. */
  face: z.number().int().min(0).max(2),
  flip: z.boolean(),
  /** The building they are in, or null in the street. */
  room: z.string().max(60).nullable(),
  /** The picture of the car they are driving. */
  car: z.string().max(60).nullable(),
  asleep: z.boolean(),
});
/** How somebody's life is going, for the list of players. */
export const lifeShape = z.object({
  day: z.number().int().min(0).max(100_000),
  hour: z.number().int().min(0).max(23),
  /** The kind of place they are at, or null in the street. */
  place: z.enum(PLACE_IDS).nullable(),
  /** Nobody has touched the game for a while, so nobody waits for them. */
  away: z.boolean(),
});
export const playerShape = z.object({
  id,
  name: playerName,
  look,
  host: z.boolean(),
  spot: spotShape.nullable(),
  life: lifeShape.nullable(),
});
export const chatShape = z.object({
  /** Null for news from the server itself. */
  from: id.nullable(),
  name: z.string().max(60),
  text: chatText,
});
/** What a new life in this world begins with, as the host wants it. */
export const startShape = z.object({
  /** In cents, up to a million dollars. */
  money: z.number().int().min(0).max(100_000_000),
  job: z.boolean(),
});
export const rulesShape = z.object({
  /** Nobody starts a new day while somebody is still a day behind. */
  together: z.boolean(),
  /** Older games know nothing of this, and begin with nothing. */
  start: startShape.optional(),
});
export const worldShape = z.object({
  ...{ id, name: z.string().max(60), cityId, seed },
  /** Worlds from before there was a choice are all of the usual size. */
  size: z.enum(WORLD_SIZES).default('city'),
});
/** A whole world in one file: the place itself, and the life of whoever saved it. */
export const worldFile = z.object({
  game: z.literal('american-dream-world'),
  v: z.literal(1),
  world: worldShape.omit({ id: true }),
  /** A saved game, checked again by the game when it is opened. */
  life: z.string().max(5_000_000),
});
export type WorldFile = z.infer<typeof worldFile>;

export const fromClient = z.discriminatedUnion('t', [
  z.object({
    t: z.literal('join'),
    v: z.number().int(),
    name: playerName,
    look,
    /** Given out the first time somebody is let in, so that they can come back. */
    pass: secret.nullable(),
    /** Only the game that started the server knows this. */
    host: secret.nullable(),
  }),
  z.object({ t: z.literal('ping') }),
  z.object({ t: z.literal('say'), text: chatText }),
  z.object({ t: z.literal('spot'), spot: spotShape }),
  z.object({ t: z.literal('life'), life: lifeShape }),
  // The rest is only for whoever started the server.
  z.object({ t: z.literal('answer'), id, yes: z.boolean() }),
  z.object({ t: z.literal('remove'), id }),
  z.object({ t: z.literal('rules'), rules: rulesShape }),
]);
export const fromServer = z.discriminatedUnion('t', [
  z.object({ t: z.literal('ping') }),
  /** Connected, and the host is being asked. */
  z.object({ t: z.literal('asking') }),
  z.object({
    t: z.literal('welcome'),
    you: id,
    host: z.boolean(),
    pass: secret,
    world: worldShape,
    rules: rulesShape,
    players: z.array(playerShape).max(MOST_PLAYERS),
    chat: z.array(chatShape).max(50),
  }),
  z.object({ t: z.literal('refused'), why: z.string().max(200) }),
  z.object({ t: z.literal('ask'), id, name: playerName, look, address: z.string().max(60) }),
  /** They gave up waiting. */
  z.object({ t: z.literal('unask'), id }),
  z.object({ t: z.literal('joined'), player: playerShape }),
  z.object({ t: z.literal('left'), id }),
  z.object({ t: z.literal('spot'), id, spot: spotShape }),
  z.object({ t: z.literal('life'), id, life: lifeShape }),
  z.object({ t: z.literal('chat'), chat: chatShape }),
  z.object({ t: z.literal('rules'), rules: rulesShape }),
]);
/** The answer to "is anybody there?" on the local network. */
export const foundShape = z.object({
  game: z.literal('american-dream'),
  v: z.number().int(),
  port: z.number().int().min(1).max(65_535),
  world: worldShape.omit({ seed: true }),
  players: z.number().int().min(0).max(99),
  most: z.number().int().min(1).max(99),
});

export type Spot = z.infer<typeof spotShape>;
export type Life = z.infer<typeof lifeShape>;
export type Player = z.infer<typeof playerShape>;
export type Chat = z.infer<typeof chatShape>;
export type Rules = z.infer<typeof rulesShape>;
export type World = z.infer<typeof worldShape>;
export type FromClient = z.infer<typeof fromClient>;
export type FromServer = z.infer<typeof fromServer>;
export type Found = z.infer<typeof foundShape> & { address: string };

/** Reads one line, or returns null for anything that is not a message. */
export function readLine<T>(shape: z.ZodType<T>, line: string): T | null {
  try {
    const result = shape.safeParse(JSON.parse(line));
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}
