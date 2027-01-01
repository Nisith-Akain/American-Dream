/** Joining from a web browser: what the desktop app does for its page, done by the page itself. */
import type { Desktop, DesktopEvent } from './desktop.ts';
import {
  foundShape,
  fromServer,
  PROTOCOL,
  readLine,
  WORLD_TAG,
  type FromClient,
} from './protocol.ts';

const CONNECT_MS = 6000;
const GONE_MS = 20_000;
const passKey = (worldId: string): string => `american-dream.pass.${worldId}`;

/** Null when this page did not come from somebody's game. */
export function browserDesktop(): Desktop | null {
  const tag = document.querySelector<HTMLMetaElement>(`meta[name="${WORLD_TAG}"]`);
  const about = tag && readLine(foundShape, tag.content);
  if (!about) return null;

  const listeners = new Set<(event: DesktopEvent) => void>();
  const tell = (event: DesktopEvent): void => [...listeners].forEach((listen) => listen(event));
  let line: { send(message: FromClient): void; close(): void } | null = null;
  let searching: ReturnType<typeof setInterval> | undefined;

  const read = (key: string): string | null => {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  };
  const keep = (key: string, pass: string): void => {
    try {
      localStorage.setItem(key, pass);
    } catch {
      // Without storage they have to be let in again next time.
    }
  };

  function connect(name: string, look: number): void {
    line?.close();
    const socket = new WebSocket(`ws://${location.host}/world`);
    let ready = false;
    let over = false;
    let heard = Date.now();
    const send = (message: FromClient): void => {
      if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
    };
    const stop = (): void => {
      over = true;
      clearTimeout(slow);
      clearInterval(watch);
      socket.close();
      if (line === mine) line = null;
    };
    const end = (why: string): void => {
      if (over) return;
      stop();
      tell({ t: 'ended', why });
    };
    const lost = (): void =>
      end(ready ? 'The connection was lost.' : 'Nobody answered there. Is their game still open?');
    const slow = setTimeout(() => !ready && lost(), CONNECT_MS);
    const watch = setInterval(() => Date.now() - heard > GONE_MS && lost(), 4000);
    const mine = { send, close: stop };
    line = mine;
    socket.onopen = () => {
      ready = true;
      heard = Date.now();
      const pass = read(passKey(about!.world.id));
      const known = pass !== null && /^[a-f0-9]{32}$/.test(pass) ? pass : null;
      send({ t: 'join', v: PROTOCOL, name, look, pass: known, host: null });
    };
    socket.onclose = lost;
    socket.onmessage = ({ data }: MessageEvent<unknown>) => {
      heard = Date.now();
      const message = typeof data === 'string' ? readLine(fromServer, data) : null;
      if (!message || over) return;
      // Answered here rather than by a timer: browsers slow those down in a tab out of sight.
      if (message.t === 'ping') send({ t: 'ping' });
      else if (message.t === 'refused') end(message.why);
      else if (message.t === 'welcome') {
        keep(passKey(message.world.id), message.pass);
        tell({ t: 'message', message: { ...message, pass: '' } });
      } else tell({ t: 'message', message });
    };
  }

  return {
    guestOf: about.world.name,
    worlds: () => Promise.resolve([]),
    adopt: () => Promise.resolve(null),
    search: (on) => {
      clearInterval(searching);
      if (!on) return;
      const here = (): void => tell({ t: 'found', found: { ...about, address: '' } });
      here();
      searching = setInterval(here, 2000);
    },
    host: () => undefined,
    join: ({ name, look }) => connect(name, look),
    send: (message) => line?.send(message),
    leave: () => line?.close(),
    listen: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

/** The way to other players: through the app, through the page's host, or not at all. */
export const findDesktop = (): Desktop | null => window.desktop ?? browserDesktop();
