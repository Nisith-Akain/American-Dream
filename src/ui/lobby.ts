/** Playing with friends: finding a world on the network, or opening one. */
import type { GameData } from '../data/schemas/index.ts';
import type { Desktop, DesktopEvent } from '../net/desktop.ts';
import { GAME_PORT, playerName, PROTOCOL, worldFile, type Found } from '../net/protocol.ts';
import { SharedWorld } from '../net/world.ts';
import { openDialog } from './dialog.ts';
import { h, refill } from './dom.ts';
import { startFields } from './headStart.ts';
import { NO_START, type Start } from '../sim/work/headStart.ts';
import { randomSeed } from './link.ts';
import { SIZES } from '../game/map.ts';
import { readSaveFile } from './saveFile.ts';
import { WORLD_SIZES, type WorldSize } from '../sim/core/types.ts';
import { saveRun } from './storage.ts';
import type { NewRun } from './title.ts';

export interface LobbyOptions {
  desktop: Desktop;
  data: GameData;
  /** City and look come from the title screen. */
  run: NewRun;
  /** The name used last time. */
  name: string;
  onEnter(world: SharedWorld, name: string): void;
}
const SIZE_NAMES: Record<WorldSize, string> = {
  town: 'Small',
  city: 'Medium',
  metro: 'Large',
  giant: 'Huge',
};
/** How many blocks there are to walk around in. */
const sizeNote = (size: WorldSize): string =>
  `${SIZE_NAMES[size].toLowerCase()}, ${(SIZES[size].cols * SIZES[size].rows).toLocaleString('en-US')} blocks`;
/** An answer older than this comes from a world that has been closed. */
const STALE_MS = 7000;

export function openLobby({ desktop, data, run, name, onEnter }: LobbyOptions): void {
  const cityName = (id: string): string => data.cities[id]?.name ?? 'another city';
  const seen = new Map<string, { found: Found; at: number }>();
  let hosting: Extract<DesktopEvent, { t: 'hosting' }> | null = null;
  let entered = false;
  /** Whose door the player is at, while they are waiting. */
  let door: string | null = null;

  const status = h('p', { class: 'lobby-status', role: 'status' });
  const nameEl = h('input', {
    ...{ type: 'text', maxlength: '20', autocomplete: 'off', value: run.name.trim() || name },
    placeholder: 'What friends will see',
  });
  const readName = (): string | null => {
    const read = playerName.safeParse(nameEl.value);
    if (read.success) return read.data;
    status.textContent = 'Type your name first, so your friends know who you are.';
    nameEl.focus();
    return null;
  };
  const busy = (text: string): void => {
    door = text;
    status.textContent = text;
    show();
  };

  const join = (address: string, port: number, worldId: string | null, whose: string): void => {
    const mine = readName();
    if (mine === null || door !== null) return;
    busy(`Asking to join ${whose}. They have to let you in.`);
    desktop.join({ address, port, worldId, name: mine, look: run.sprite });
  };
  const guest = desktop.guestOf !== undefined;
  let size: WorldSize = 'city';
  let web = true;
  let begin: Start = run.start ?? NO_START;
  const start = (worldId: string | null): void => {
    const mine = readName();
    if (mine === null || door !== null) return;
    busy('Starting your server.');
    const seed = run.seed || randomSeed();
    desktop.host({
      worldId,
      name: mine,
      look: run.sprite,
      cityId: run.cityId,
      seed,
      size,
      web,
      start: begin,
    });
  };

  const list = h('div', { class: 'action-group lobby-found' });
  const action = (key: string, label: string, note: string, onClick: () => void): HTMLElement =>
    h(
      'button',
      { type: 'button', class: 'action', 'data-key': key, onClick },
      h('span', { class: 'action-label' }, label),
      h('span', { class: 'action-note' }, note),
    );
  let listed: string | null = null;
  function show(): void {
    const now = Date.now();
    for (const [id, { at }] of seen) if (now - at > STALE_MS) seen.delete(id);
    choices.hidden = door !== null;
    waiting.hidden = door === null;
    // Worlds answer every second. A button that is replaced under the pointer cannot be pressed.
    const next = JSON.stringify([...seen.values()].map(({ found }) => found));
    if (next === listed) return;
    listed = next;
    const worlds = [...seen.values()].map(({ found }) => {
      const { world, players, most, address, port, v } = found;
      const note =
        v !== PROTOCOL
          ? 'They have a different version of the game'
          : `${cityName(world.cityId)}, ${sizeNote(world.size)}, ${players} of ${most} players`;
      return action(`world-${world.id}`, `Join ${world.name}`, note, () => {
        if (v === PROTOCOL) join(address, port, world.id, world.name);
      });
    });
    refill(
      list,
      ...(worlds.length > 0
        ? worlds
        : [h('p', { class: 'panel-note' }, 'Looking for worlds on your network…')]),
    );
  }

  const address = h('input', {
    ...{ type: 'text', inputmode: 'decimal', autocomplete: 'off', placeholder: '192.168.1.20' },
    'aria-label': 'Address',
  });
  const byAddress = h(
    'form',
    {
      class: 'lobby-address',
      onSubmit: (event: Event) => {
        event.preventDefault();
        const match = /^(\d{1,3}(?:\.\d{1,3}){3})(?::(\d{1,5}))?$/.exec(address.value.trim());
        const port = Number(match?.[2] ?? GAME_PORT);
        if (!match || port < 1 || port > 65_535) {
          status.textContent = 'An address looks like 192.168.1.20.';
          return;
        }
        join(match[1]!, port, null, `the world at ${match[1]!}`);
      },
    },
    address,
    h('button', { type: 'submit', class: 'secondary' }, 'Join'),
  );
  const own = h('div', { class: 'action-group' });
  const choices = h(
    'div',
    { class: 'lobby' },
    h('section', { class: 'action-group' }, h('h3', null, 'Join a friend'), list),
    !guest &&
      h(
        'details',
        null,
        h('summary', null, 'Your friend is not in the list?'),
        h(
          'p',
          { class: 'panel-note' },
          'You both have to be on the same network. Their address is in their chat window, under People.',
        ),
        byAddress,
      ),
    !guest &&
      h(
        'section',
        { class: 'action-group' },
        h('h3', null, 'Start a server'),
        h(
          'fieldset',
          { class: 'world-sizes' },
          h('legend', null, 'How big is the world?'),
          ...WORLD_SIZES.map((one) =>
            h(
              'label',
              null,
              h('input', {
                ...{ type: 'radio', name: 'world-size', value: one, checked: one === size },
                onChange: () => (size = one),
              }),
              h('strong', null, SIZE_NAMES[one]),
              h(
                'span',
                null,
                `${(SIZES[one].cols * SIZES[one].rows).toLocaleString('en-US')} blocks`,
              ),
            ),
          ),
        ),
        h(
          'label',
          { class: 'field check' },
          h('input', {
            ...{ type: 'checkbox', checked: web },
            onChange: (event: Event) => (web = (event.target as HTMLInputElement).checked),
          }),
          'Let friends without the game join from a web browser',
        ),
        startFields(
          'Everybody starts with',
          'For a new world. You can change it later in the chat, under People.',
          begin,
          (next) => (begin = next),
        ).el,
        action(
          'new',
          `Open a new world in ${cityName(run.cityId)}`,
          'Friends on your network can ask to join, and you decide who comes in',
          () => start(null),
        ),
        own,
        h(
          'label',
          { class: 'secondary open-file' },
          'Open a world from a file',
          h('input', {
            ...{ type: 'file', accept: '.dream,application/json' },
            onChange: (event: Event) => {
              const input = event.target as HTMLInputElement;
              const file = input.files?.[0];
              input.value = '';
              if (file) void openFile(file);
            },
          }),
        ),
      ),
    !guest &&
      h(
        'p',
        { class: 'panel-note' },
        'The first time, Windows asks whether American Dream may use your network. Choose Allow, or friends cannot find you.',
      ),
  );
  const waiting = h(
    'div',
    { class: 'action-group', hidden: true },
    h(
      'button',
      {
        type: 'button',
        class: 'secondary',
        onClick: () => {
          desktop.leave();
          door = null;
          status.textContent = '';
          show();
        },
      },
      'Cancel',
    ),
  );

  const unlisten = desktop.listen((event) => {
    if (event.t === 'found') {
      seen.set(event.found.world.id, { found: event.found, at: Date.now() });
      show();
    } else if (event.t === 'hosting') hosting = event;
    else if (event.t === 'ended') {
      door = null;
      status.textContent = event.why;
      show();
    } else if (event.message.t === 'welcome' && door !== null) {
      entered = true;
      const { data: mine = 'Sam' } = playerName.safeParse(nameEl.value);
      onEnter(new SharedWorld(desktop, event.message, hosting), mine);
    }
  });
  const timer = setInterval(show, 2000);
  openDialog(
    h(
      'div',
      { class: 'lobby' },
      h('label', { class: 'field' }, h('span', null, 'Your name'), nameEl),
      status,
      choices,
      waiting,
    ),
    {
      title: guest ? `Join ${desktop.guestOf}` : 'Play with friends',
      onClose: () => {
        clearInterval(timer);
        unlisten();
        desktop.search(false);
        if (!entered) desktop.leave();
      },
    },
  );
  show();
  desktop.search(true);
  const showOwn = async (): Promise<void> => {
    const worlds = await desktop.worlds();
    refill(
      own,
      ...worlds.map(({ id, name, cityId, size: large }) =>
        action(
          `own-${id}`,
          `Open ${name} again`,
          `${cityName(cityId)}, ${sizeNote(large)}, where you left it`,
          () => start(id),
        ),
      ),
    );
  };
  void showOwn();
  /** Everything in the file is checked before any of it is kept. It may come from anybody. */
  async function openFile(file: File): Promise<void> {
    try {
      if (file.size > 6_000_000) throw new Error('too large');
      const { world, life } = worldFile.parse(JSON.parse(await file.text()));
      const state = readSaveFile(data, life);
      if (state.cityId !== world.cityId || state.seed !== world.seed) throw new Error('mixed up');
      const added = await desktop.adopt(world);
      if (!added || !saveRun(state, added.id)) throw new Error('not kept');
      status.textContent = `${added.name} is in your list now. Open it to go on playing.`;
      await showOwn();
    } catch {
      status.textContent = 'That file is not a world from this game, or it is damaged.';
    }
  }
}
