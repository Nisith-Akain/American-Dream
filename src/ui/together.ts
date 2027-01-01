/** The chat room, the people in it, and the knock on the door. */
import type { Spot } from '../net/protocol.ts';
import type { SharedWorld } from '../net/world.ts';
import { BLOCKS, districtAt, placeInfo, placeName, TILE, type Place } from '../game/map.ts';
import { timeLabel } from '../sim/core/clock.ts';
import { startFields } from './headStart.ts';
import { NO_START } from '../sim/work/headStart.ts';
import { openDialog } from './dialog.ts';
import { copyText } from './copy.ts';
import { h, refill } from './dom.ts';
import { keyHint, playerLook, portrait } from './parts.ts';

export interface TogetherOptions {
  /** Keeps the whole world, with this player's life in it, as a file. */
  download(): void;
  world: SharedWorld;
  touch: boolean;
  walkTo(building: Place): void;
  /** Words to show over a head, and to hear. */
  onSay(id: string, name: string, text: string, open: boolean): void;
  onKnock(): void;
  /** A question for the host would be in the way just now. */
  busy(): boolean;
  /** The player opened the chat. */
  onOpen: () => void;
}
export interface Together {
  button: HTMLElement;
  el: HTMLElement;
  waitEl: HTMLElement;
  open(): void;
  /** The names of the people the clock is waiting for. */
  waiting(names: readonly string[]): void;
  destroy(): void;
}

/** The building somebody is in, or the closest one to where they stand. */
export function buildingNear(spot: Spot): Place {
  const [id, x, y] = (spot.room ?? '').split(' ');
  const cell = { x: Math.floor(spot.x / TILE), y: Math.floor(spot.y / TILE) };
  let best = placeInfo('park');
  let least = Infinity;
  for (const block of BLOCKS) {
    for (const b of block.buildings) {
      if (id && b.x === Number(x) && b.y === Number(y)) {
        // Somebody's home is not a place to walk into, but the door next to it is close enough.
        if (b.id === id) return b as Place;
        cell.x = b.door.x;
        cell.y = b.door.y;
      }
    }
  }
  for (const block of BLOCKS) {
    for (const b of block.buildings) {
      if (!b.id) continue;
      const gap = Math.abs(b.door.x - cell.x) + Math.abs(b.door.y - cell.y);
      if (gap >= least) continue;
      least = gap;
      best = b as Place;
    }
  }
  return best;
}

/** What to type in a browser to come in. Null when the host did not want that. */
export function webLink({ hosting }: SharedWorld): string | null {
  const address = hosting?.addresses[0];
  return hosting?.web && address ? `http://${address}:${hosting.port}` : null;
}

export function createTogether(options: TogetherOptions): Together {
  const { world, touch } = options;
  let shown = false;
  let unread = 0;

  // ------------------------------------------------------------------ the chat
  const lines = h('ol', { class: 'chat-lines', role: 'log', 'aria-label': 'Chat', tabIndex: 0 });
  const write = ({ from, name, text }: SharedWorld['chat'][number]): void => {
    const atEnd = lines.scrollHeight - lines.scrollTop - lines.clientHeight < 40;
    lines.append(
      h(
        'li',
        { class: from === null ? 'chat-news' : from === world.you ? 'chat-own' : '' },
        from !== null && h('strong', null, `${name}: `),
        text,
      ),
    );
    while (lines.children.length > 200) lines.firstElementChild!.remove();
    if (atEnd) lines.scrollTop = lines.scrollHeight;
  };
  const input = h('input', {
    ...{ type: 'text', maxlength: '240', autocomplete: 'off' },
    ...{ placeholder: 'Say something', 'aria-label': 'Say something' },
    onKeydown: (event: KeyboardEvent) => {
      // Back to walking, with the chat still there to read.
      if (event.key === 'Escape') input.blur();
    },
  });
  const form = h(
    'form',
    {
      class: 'chat-form',
      onSubmit: (event: Event) => {
        event.preventDefault();
        const text = input.value.trim();
        input.value = '';
        if (text !== '') world.say(text);
        // An empty line is how a player goes back to the street without the mouse.
        else input.blur();
      },
    },
    input,
    h('button', { type: 'submit', class: 'primary' }, 'Send'),
  );

  // ---------------------------------------------------------------- the people
  const people = h('ul', { class: 'chat-people' });
  const count = h('summary', null);
  const wait = h('input', {
    type: 'checkbox',
    onChange: () => world.setRules({ ...world.rules, together: wait.checked }),
  });
  const begin = startFields(
    'New people start with',
    'For whoever begins a life here from now on.',
    world.rules.start ?? NO_START,
    (start) => world.setRules({ ...world.rules, start }),
  );
  const where = h('p', { class: 'panel-note' });
  const link = h('div', { class: 'web-link', hidden: true });
  function showLink(): void {
    const url = webLink(world);
    link.hidden = url === null;
    if (url === null || link.dataset['url'] === url) return;
    link.dataset['url'] = url;
    const copy = h(
      'button',
      {
        ...{ type: 'button', class: 'secondary' },
        onClick: () =>
          void copyText(url).then(
            (done) => (copy.textContent = done ? 'Copied' : 'Copy it by hand'),
          ),
      },
      'Copy link',
    );
    refill(
      link,
      h('span', null, 'Friends without the game open this in a browser:'),
      h('strong', null, url),
      copy,
    );
  }
  function showPeople(): void {
    const all = [...world.players.values()];
    count.textContent = `People (${all.length + 1})`;
    refill(
      people,
      ...all.map((player) => {
        const { id, name, life, spot } = player;
        const at = !spot
          ? 'on the way'
          : life?.place
            ? placeName(life.place)
            : districtAt({ x: Math.floor(spot.x / TILE), y: Math.floor(spot.y / TILE) });
        return h(
          'li',
          null,
          portrait(playerLook(player.look), 2),
          h(
            'span',
            { class: 'chat-who' },
            h('strong', null, name),
            h(
              'span',
              null,
              life
                ? `Day ${life.day + 1}, ${timeLabel(life.hour)}. ${at}${life.away ? '. Away' : ''}`
                : 'Just arrived',
            ),
          ),
          spot &&
            h(
              'button',
              {
                ...{ type: 'button', class: 'plain', 'data-key': `go-${id}` },
                'aria-label': `Go to ${name}`,
                onClick: () => options.walkTo(buildingNear(world.players.get(id)?.spot ?? spot)),
              },
              'Go there',
            ),
          world.host &&
            h(
              'button',
              {
                ...{ type: 'button', class: 'plain', 'data-key': `remove-${id}` },
                'aria-label': `Remove ${name}`,
                onClick: () => askRemove(id, name),
              },
              'Remove',
            ),
        );
      }),
    );
    if (all.length === 0) {
      people.append(h('li', null, world.host ? 'Nobody has joined yet.' : 'Only you.'));
    }
    wait.checked = world.rules.together;
    begin.set(world.rules.start ?? NO_START);
    showLink();
    const { hosting } = world;
    where.textContent = !hosting
      ? ''
      : `${hosting.findable ? 'Friends on your network see this world under Play with friends.' : 'Friends have to type your address.'} Your address: ${hosting.addresses.map((a) => (hosting.port === 47625 ? a : `${a}:${hosting.port}`)).join(' or ') || 'none, you are not on a network'}`;
    where.hidden = !hosting;
  }
  function askRemove(id: string, name: string): void {
    const close = openDialog(
      h(
        'div',
        { class: 'action-group' },
        h('p', null, `${name} leaves now, and has to ask again to come back.`),
        h(
          'button',
          {
            ...{ type: 'button', class: 'primary' },
            onClick: () => {
              close();
              world.remove(id);
            },
          },
          `Remove ${name}`,
        ),
        h(
          'button',
          { type: 'button', class: 'secondary', onClick: () => close() },
          'Let them stay',
        ),
      ),
      { title: `Remove ${name}?`, look: 'pinkslip' },
    );
  }

  const list = h(
    'details',
    // A host on their own needs the address. After that the room is for talking.
    { open: world.host && world.players.size === 0 },
    count,
    link,
    people,
    world.host && h('label', { class: 'field check' }, wait, 'Keep everybody on the same day'),
    world.host && begin.el,
    where,
    h(
      'button',
      { type: 'button', class: 'secondary', 'data-key': 'download', onClick: options.download },
      'Download this world',
    ),
  );
  const el = h(
    'section',
    { class: 'chat', 'aria-label': world.world.name, hidden: true },
    h(
      'div',
      { class: 'chat-head' },
      h('h2', null, world.world.name),
      h('button', { type: 'button', class: 'close', onClick: () => show(false) }, 'Close'),
    ),
    list,
    lines,
    form,
  );
  const button = h('button', {
    ...{ type: 'button', class: 'fold', 'aria-keyshortcuts': 'T' },
    onClick: () => show(!shown),
  });
  function label(): void {
    button.replaceChildren(unread > 0 ? `Chat: ${unread} new` : 'Chat', ...(touch ? [] : [hint]));
    button.setAttribute('aria-expanded', String(shown));
  }
  const hint = keyHint('T');
  function show(open: boolean): void {
    shown = open;
    el.hidden = !open;
    if (open) {
      unread = 0;
      lines.scrollTop = lines.scrollHeight;
      if (!touch) input.focus({ preventScroll: true });
      options.onOpen();
    }
    label();
  }

  // ------------------------------------------------------------------ the door
  let asked: { id: string; close: () => void } | null = null;
  function knock(): void {
    // They may have given up in the meantime.
    if (asked && !world.asking.some(({ id }) => id === asked!.id)) asked.close();
    const next = world.asking[0];
    if (asked || !next || options.busy()) return;
    const answer = (yes: boolean): void => {
      world.answer(next.id, yes);
      close();
    };
    const close = openDialog(
      h(
        'div',
        { class: 'event' },
        h(
          'div',
          { class: 'event-ask' },
          portrait(playerLook(next.look), 4),
          h('p', { class: 'event-text' }, `${next.name} wants to join your world.`),
        ),
        h(
          'div',
          { class: 'action-group' },
          h(
            'button',
            { type: 'button', class: 'primary', onClick: () => answer(true) },
            `Let ${next.name} in`,
          ),
          h('button', { type: 'button', class: 'secondary', onClick: () => answer(false) }, 'No'),
        ),
        h('p', { class: 'panel-note' }, `Asking from ${next.address}`),
      ),
      // Another window may sweep this one away. The question then comes back.
      { title: 'Somebody is at the door', closable: false, onClose: () => (asked = null) },
    );
    asked = { id: next.id, close };
    options.onKnock();
  }
  const timer = setInterval(knock, 400);

  // --------------------------------------------------------------- the waiting
  const waitText = h('span', { role: 'status' });
  const waitEl = h(
    'div',
    { class: 'waiting-for', hidden: true },
    waitText,
    world.host &&
      h(
        'button',
        {
          ...{ type: 'button', class: 'plain' },
          onClick: () => world.setRules({ together: false }),
        },
        'Stop waiting for each other',
      ),
  );

  world.chat.forEach(write);
  world.onChat = (chat) => {
    write(chat);
    if (chat.from === null) return;
    if (!shown && chat.from !== world.you) {
      unread++;
      label();
    }
    options.onSay(chat.from, chat.name, chat.text, shown);
  };
  let alone = world.players.size === 0;
  world.onPlayers = () => {
    if (alone && world.players.size > 0) list.open = false;
    alone = world.players.size === 0;
    showPeople();
  };
  world.onAsking = knock;
  label();
  showPeople();
  return {
    ...{ button, el, waitEl },
    open: () => show(true),
    waiting: (names) => {
      waitEl.hidden = names.length === 0;
      if (names.length === 0) return;
      waitText.textContent = `Waiting for ${names.join(' and ')} to finish the day.`;
    },
    destroy: () => {
      clearInterval(timer);
      world.onChat = () => undefined;
      world.onPlayers = () => undefined;
      world.onAsking = () => undefined;
    },
  };
}
