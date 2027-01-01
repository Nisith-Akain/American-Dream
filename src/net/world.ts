/** The shared world as the page sees it: who is here, what was said, and what the rules are. */
import type { Desktop, DesktopEvent } from './desktop.ts';
import type { Chat, FromServer, Life, Player, Rules, Spot, World } from './protocol.ts';
import { waitingFor } from './together.ts';

export type Asking = Extract<FromServer, { t: 'ask' }>;
type Welcome = Extract<FromServer, { t: 'welcome' }>;

const CHAT_KEPT = 200;
/** Nobody waits for a player who has not touched anything for this long. */
const AWAY_MS = 60_000;

export class SharedWorld {
  readonly you: string;
  readonly host: boolean;
  readonly world: World;
  rules: Rules;
  readonly players = new Map<string, Player>();
  readonly chat: Chat[];
  /** People at the door, in the order they knocked. Only the host has any. */
  readonly asking: Asking[] = [];
  /** Where others can find this world, when it is this player's own. */
  hosting: Extract<DesktopEvent, { t: 'hosting' }> | null = null;
  /** The people changed, or where they are in life. */
  onPlayers: () => void = () => undefined;
  onChat: (chat: Chat) => void = () => undefined;
  onAsking: () => void = () => undefined;
  onEnd: (why: string) => void = () => undefined;
  private readonly unlisten: () => void;
  private readonly noises = ['pointerdown', 'keydown', 'pointermove', 'wheel'] as const;
  private touched = Date.now();
  private sentLife = '';
  private sentSpot = '';
  private closed = false;

  constructor(
    private readonly desktop: Desktop,
    welcome: Welcome,
    hosting: SharedWorld['hosting'] = null,
  ) {
    this.you = welcome.you;
    this.host = welcome.host;
    this.world = welcome.world;
    this.rules = welcome.rules;
    this.chat = [...welcome.chat];
    this.hosting = hosting;
    for (const player of welcome.players) this.players.set(player.id, player);
    this.unlisten = desktop.listen((event) => {
      if (event.t === 'message') this.hear(event.message);
      else if (event.t === 'hosting') this.hosting = event;
      else if (event.t === 'ended') {
        this.stop();
        this.onEnd(event.why);
      }
    });
    for (const noise of this.noises) window.addEventListener(noise, this.touch, true);
  }
  private readonly touch = (): void => {
    this.touched = Date.now();
  };
  private stop(): void {
    this.closed = true;
    this.unlisten();
    for (const noise of this.noises) window.removeEventListener(noise, this.touch, true);
  }

  private hear(message: FromServer): void {
    switch (message.t) {
      case 'joined':
        this.players.set(message.player.id, message.player);
        this.onPlayers();
        return;
      case 'left':
        this.players.delete(message.id);
        this.onPlayers();
        return;
      case 'spot': {
        // Many times a second, and drawn on the next frame anyway.
        const player = this.players.get(message.id);
        if (player) player.spot = message.spot;
        return;
      }
      case 'life': {
        const player = this.players.get(message.id);
        if (player) player.life = message.life;
        this.onPlayers();
        return;
      }
      case 'chat':
        this.chat.push(message.chat);
        if (this.chat.length > CHAT_KEPT) this.chat.shift();
        this.onChat(message.chat);
        return;
      case 'rules':
        this.rules = message.rules;
        this.onPlayers();
        return;
      case 'ask':
        this.asking.push(message);
        this.onAsking();
        return;
      case 'unask': {
        const at = this.asking.findIndex(({ id }) => id === message.id);
        if (at >= 0) this.asking.splice(at, 1);
        this.onAsking();
        return;
      }
    }
  }

  say(text: string): void {
    this.desktop.send({ t: 'say', text });
  }
  /** Sent only when something about it is different. */
  tellSpot(spot: Spot): void {
    const text = JSON.stringify(spot);
    if (this.closed || text === this.sentSpot) return;
    this.sentSpot = text;
    this.desktop.send({ t: 'spot', spot });
  }
  tellLife(life: Omit<Life, 'away'>, busy: boolean): void {
    const away = !busy && Date.now() - this.touched > AWAY_MS;
    const text = JSON.stringify([life, away]);
    if (this.closed || text === this.sentLife) return;
    this.sentLife = text;
    this.desktop.send({ t: 'life', life: { ...life, away } });
  }
  answer(id: string, yes: boolean): void {
    const at = this.asking.findIndex((one) => one.id === id);
    if (at >= 0) this.asking.splice(at, 1);
    this.desktop.send({ t: 'answer', id, yes });
  }
  remove(id: string): void {
    this.desktop.send({ t: 'remove', id });
  }
  setRules(rules: Rules): void {
    this.desktop.send({ t: 'rules', rules });
  }
  /** Who has to catch up before a new day can begin. */
  behind(day: number): Player[] {
    return this.closed || !this.rules.together ? [] : waitingFor(day, [...this.players.values()]);
  }
  /** For the host this closes the world for everybody. */
  leave(): void {
    if (this.closed) return;
    this.stop();
    this.desktop.leave();
  }
}
