/** The whole city on one sheet: parts of town by name, and every door that opens, by its use. */
import {
  BLOCK_H,
  BLOCK_W,
  BLOCKS,
  DISTRICT_NAMES,
  branchesOf,
  districtAt,
  MAP_H,
  MAP_W,
  nearest,
  placeName,
  type Cell,
  type Place,
} from '../game/map.ts';
import { ICONS } from '../game/cityArt.ts';
import { PALETTE } from '../game/palette.ts';
import type { HomeLot, PlaceId } from '../sim/core/types.ts';
import { h } from './dom.ts';
import { blocksAway, farWords, type Hit } from './find.ts';
import { searchBox } from './searchBox.ts';

const P = PALETTE;
const KINDS = {
  Food: [P.orange, ['diner', 'cafe', 'restaurant', 'market', 'farm']],
  Shops: [P.gold, ['mall', 'pharmacy', 'gas_station', 'car_lot', 'gun_shop', 'loan_shop']],
  Beds: [P.blue, ['shelter', 'motel', 'hotel', 'apartments', 'realty', 'home']],
  Help: [P.red, ['clinic', 'hospital', 'county', 'police', 'bank', 'courthouse', 'post_office']],
  Work: [P.steel, ['labor_office', 'offices', 'tower', 'warehouse', 'factory', 'port', 'garage']],
  Learning: [P.violet, ['library', 'college', 'school', 'museum']],
  Fun: [P.teal, ['park', 'gym', 'theater', 'stadium', 'nightclub', 'barber', 'radio']],
} as const satisfies Record<string, readonly [string, readonly PlaceId[]]>;
type Kind = keyof typeof KINDS;
const KIND_NAMES = Object.keys(KINDS) as Kind[];
const kindOf = (id: PlaceId): Kind | null =>
  KIND_NAMES.find((name) => (KINDS[name][1] as readonly PlaceId[]).includes(id)) ?? null;

/** Soft, so that the doors and names stand out. Neighbors get different ones. */
const TINTS = ['#e9e2d0', '#dfe3da', '#e6dcdc', '#dcdfe8', '#ebe4c8', '#d9e4e2'] as const;
const OPEN_GROUND = { park: '#b9d6ae', field: '#e3d59a', water: '#9cc3e4', runway: '#c3c4cc' };

/** The middle of each part of town, for its name. The largest first. */
const labels = (): { name: string; x: number; y: number; size: number }[] =>
  DISTRICT_NAMES.map((name) => {
    const own = BLOCKS.filter((b) => b.district === name);
    const middle = (pick: (b: (typeof own)[number]) => number): number =>
      own.reduce((sum, b) => sum + pick(b), 0) / own.length;
    const x = (middle((b) => b.col) + 0.46) * BLOCK_W;
    return { name, x, y: Math.round(middle((b) => b.row) + 0.5) * BLOCK_H - 0.8, size: own.length };
  }).sort((a, b) => b.size - a.size);

export interface CityMapOptions {
  from: Cell;
  home: HomeLot | null;
  /** What the current goal points to, marked on the map. */
  goal: PlaceId | null;
  /** What the player owns stores in. */
  owned: readonly PlaceId[];
  answers(typed: string): Hit[];
  go(building: Place): void;
}

/** Pixels for each tile: closer than NAMED every door has its name, closer than ICON its picture. */
const NAMED = 7;
const ICON = 3.4;
const CLOSEST = 14;
const FACE = "'Franklin Gothic Medium', 'Helvetica Neue', Arial, sans-serif";

export function cityMap({ from, home, goal, owned, answers, go }: CityMapOptions): HTMLElement {
  const canvas = h('canvas', {
    class: 'city-map',
    role: 'img',
    tabIndex: 0,
    'aria-label': `Map of the city. You are in ${districtAt(from)}. Arrow keys move it, plus and minus zoom.`,
  });
  const c = canvas.getContext('2d')!;
  const LABELS = labels();
  const goalPlace = goal === null ? null : nearest(goal, from, home);
  let shown: Kind | null = null;
  let chosen: Place | null = goalPlace;
  /** The tile in the middle of the picture, and pixels for each tile. */
  const view = { x: from.x, y: from.y, scale: 8 };
  let width = 0;
  let height = 0;

  const middleOf = (b: Place | (typeof BLOCKS)[number]['buildings'][number]): Cell => ({
    x: b.x + b.w / 2,
    y: b.y + b.h / 2,
  });
  const onScreen = ({ x, y }: Cell): [number, number] => [
    (x - view.x) * view.scale + width / 2,
    (y - view.y) * view.scale + height / 2,
  ];
  const whole = (): number => Math.max(width / MAP_W, height / MAP_H);
  /** Keeps the picture filled with city. */
  function settle(): void {
    view.scale = Math.max(whole(), Math.min(CLOSEST, view.scale));
    const [halfW, halfH] = [width / view.scale / 2, height / view.scale / 2];
    view.x = Math.max(halfW, Math.min(MAP_W - halfW, view.x));
    view.y = Math.max(halfH, Math.min(MAP_H - halfH, view.y));
  }

  const word = (text: string, x: number, y: number, size: number, color: string = P.ink): void => {
    c.font = `600 ${size}px ${FACE}`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.lineJoin = 'round';
    c.lineWidth = 4;
    c.strokeStyle = P.sheet;
    c.strokeText(text, x, y);
    c.fillStyle = color;
    c.fillText(text, x, y);
  };
  const pin = (at: Cell, r: number, fill: string): void => {
    const [x, y] = onScreen(at);
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    c.fillStyle = fill;
    c.fill();
    c.lineWidth = 2;
    c.strokeStyle = P.ink;
    c.stroke();
  };
  const icon = (id: PlaceId, at: Cell, size: number): void => {
    const [x, y] = onScreen(at);
    const px = Math.max(1, Math.floor(size));
    c.fillStyle = P.sheet;
    ICONS[id]?.forEach((row, dy) =>
      [...row].forEach((ch, dx) => {
        if (ch === '#')
          c.fillRect(Math.round(x + (dx - 3.5) * px), Math.round(y + (dy - 2.5) * px), px, px);
      }),
    );
  };

  function draw(): void {
    if (width === 0) return;
    const { scale } = view;
    const sharp = devicePixelRatio || 1;
    c.setTransform(sharp, 0, 0, sharp, 0, 0);
    c.fillStyle = P.sheet;
    c.fillRect(0, 0, width, height);
    const rect = (color: string, x: number, y: number, w: number, high: number): void => {
      const [left, top] = onScreen({ x, y });
      c.fillStyle = color;
      c.fillRect(left, top, w * scale, high * scale);
    };
    const inView = BLOCKS.filter(({ col, row }) => {
      const [x, y] = onScreen({ x: col * BLOCK_W, y: row * BLOCK_H });
      return x < width && y < height && x > -BLOCK_W * scale && y > -BLOCK_H * scale;
    });
    for (const block of inView) {
      const [x, y] = [block.col * BLOCK_W, block.row * BLOCK_H];
      const ground =
        block.ground === 'built'
          ? TINTS[DISTRICT_NAMES.indexOf(block.district) % TINTS.length]!
          : OPEN_GROUND[block.ground];
      // Water has no streets across it. From far away nothing else needs one either.
      if (block.ground === 'water') rect(ground, x, y + 1, BLOCK_W + 0.1, BLOCK_H - 2);
      else rect(ground, x, y, 22, BLOCK_H - 1.5);
      if (scale < ICON) continue;
      for (const b of block.buildings) {
        const kind = b.id === null ? null : kindOf(b.id);
        if (b.shape === 'open') continue;
        const lit = kind !== null && (shown === null || kind === shown);
        rect(lit ? KINDS[kind][0] : '#1f1d331c', b.x, b.y + 1, b.w, b.h - 1);
        if (lit) icon(b.id!, { ...middleOf(b), y: middleOf(b).y + 0.5 }, (scale * b.w) / 10);
      }
    }
    if (shown !== null && scale < ICON) {
      const [color, ids] = KINDS[shown];
      for (const b of ids.flatMap((id) => placesOf(id))) pin(middleOf(b), 5, color);
    }
    if (chosen) {
      const [ax, ay] = onScreen(from);
      const [bx, by] = onScreen(chosen.door);
      c.setLineDash([8, 6]);
      c.lineWidth = 3;
      c.strokeStyle = P.ink;
      c.beginPath();
      c.moveTo(ax, ay);
      c.lineTo(bx, ay);
      c.lineTo(bx, by);
      c.stroke();
      c.setLineDash([]);
      pin(chosen.door, 9, P.gold);
    }
    // From far away a dot is all there is room for. Closer, the name says whose it is.
    if (scale < NAMED) {
      for (const b of owned.flatMap((id) => placesOf(id))) pin(middleOf(b), 6, P.gold);
    }
    pin(from, 9, P.red);

    // Names last, on top of everything, and never two on the same spot. The important ones first.
    const taken: { x: number; y: number; w: number; h: number }[] = [];
    const name = (text: string, x: number, y: number, size: number, color?: string): void => {
      c.font = `600 ${size}px ${FACE}`;
      const lines = text.length > 9 && size < 14 ? text.split(' ') : [text];
      const w = Math.max(...lines.map((line) => c.measureText(line).width)) + 6;
      const box = { x, y: y + ((lines.length - 1) * size) / 2, w, h: lines.length * size + 4 };
      if (
        taken.some(
          (other) =>
            Math.abs(other.x - box.x) < (other.w + box.w) / 2 &&
            Math.abs(other.y - box.y) < (other.h + box.h) / 2,
        )
      ) {
        return;
      }
      taken.push(box);
      lines.forEach((line, i) => word(line, x, y + i * size, size, color));
    };
    const [px, py] = onScreen(from);
    name('You', px, py + 20, 15, P.brick);
    if (chosen) {
      const [x, y] = onScreen(chosen.door);
      const below = Math.hypot(x - px, y - py) > 60 || y > py;
      name(placeName(chosen.id), x, y + (below ? 21 : -21), 16);
    }
    if (scale >= NAMED) {
      for (const block of inView) {
        for (const b of block.buildings) {
          const kind = b.id === null ? null : kindOf(b.id);
          if (kind === null || (shown !== null && kind !== shown)) continue;
          if (b.door === chosen?.door) continue;
          const [x, y] = onScreen({ x: middleOf(b).x, y: b.y + b.h });
          const mine = owned.includes(b.id!);
          name(
            mine ? `Your ${placeName(b.id!).toLowerCase()}` : placeName(b.id!),
            ...([x, y + 8, 12] as const),
            mine ? P.brick : undefined,
          );
        }
      }
    }
    for (const label of LABELS) {
      const [x, y] = onScreen(label);
      if (x > 0 && x < width && y > 0 && y < height) name(label.name, x, y, 15, P.carbon);
    }
  }
  const placesOf = (id: PlaceId): readonly Place[] =>
    id === 'home' ? (home ? [nearest('home', from, home)] : []) : branchesOf(id);

  const what = h('p', { class: 'map-what', role: 'status' });
  const goButton = h(
    'button',
    { type: 'button', class: 'primary', onClick: () => chosen && go(chosen) },
    'Go there',
  );
  function choose(place: Place | null): void {
    chosen = place;
    goButton.hidden = place === null;
    const far = place ? farWords(blocksAway(from, place.door)) : '';
    what.textContent = place
      ? `${placeName(place.id)}${place === goalPlace ? ' (your goal)' : ''}, ${districtAt(place.door)}, ${far}.`
      : `You are in ${districtAt(from)}. Tap a colored building, or type where to go.`;
  }
  /** Moves out until the player and the place are both in the picture. */
  function showBoth(to: Cell): void {
    const across = Math.abs(to.x - from.x) + 14;
    const down = Math.abs(to.y - from.y) + 12;
    view.scale = Math.min(view.scale, width / across, height / down);
    if (view.scale < whole()) Object.assign(view, { x: to.x, y: to.y });
    else Object.assign(view, { x: (to.x + from.x) / 2, y: (to.y + from.y) / 2 });
    settle();
  }

  /** Zooms while the tile under the finger or the mouse stays where it is. */
  function zoom(by: number, x = width / 2, y = height / 2): void {
    const before = view.scale;
    view.scale = Math.max(whole(), Math.min(CLOSEST, before * by));
    const keep = 1 / before - 1 / view.scale;
    view.x += (x - width / 2) * keep;
    view.y += (y - height / 2) * keep;
    settle();
    draw();
  }
  function tap(x: number, y: number): void {
    const at = {
      x: (x - width / 2) / view.scale + view.x,
      y: (y - height / 2) / view.scale + view.y,
    };
    let best: Place | null = null;
    // A finger is about 20 pixels wide. From far away that is several buildings: the closest.
    let least = Math.max(4, 26 / view.scale);
    for (const b of BLOCKS.flatMap((block) => block.buildings)) {
      if (b.id === null || (shown !== null && kindOf(b.id) !== shown)) continue;
      const middle = middleOf(b);
      const away = Math.hypot(middle.x - at.x, middle.y - at.y);
      if (away >= least) continue;
      least = away;
      best = b as Place;
    }
    if (!best) return;
    choose(best);
    draw();
  }

  const fingers = new Map<number, { x: number; y: number }>();
  let moved = 0;
  canvas.addEventListener('pointerdown', (event) => {
    canvas.setPointerCapture(event.pointerId);
    if (fingers.size === 0) moved = 0;
    fingers.set(event.pointerId, { x: event.offsetX, y: event.offsetY });
  });
  canvas.addEventListener('pointermove', (event) => {
    const last = fingers.get(event.pointerId);
    if (!last) return;
    const now = { x: event.offsetX, y: event.offsetY };
    const other = [...fingers].find(([id]) => id !== event.pointerId)?.[1];
    fingers.set(event.pointerId, now);
    moved += Math.hypot(now.x - last.x, now.y - last.y);
    if (other) {
      const spread = (p: { x: number; y: number }): number =>
        Math.hypot(p.x - other.x, p.y - other.y);
      zoom(spread(now) / Math.max(1, spread(last)), (now.x + other.x) / 2, (now.y + other.y) / 2);
      return;
    }
    if (moved < 6) return;
    view.x -= (now.x - last.x) / view.scale;
    view.y -= (now.y - last.y) / view.scale;
    settle();
    draw();
  });
  canvas.addEventListener('pointerup', (event) => {
    if (fingers.delete(event.pointerId) && fingers.size === 0 && moved < 6) {
      tap(event.offsetX, event.offsetY);
    }
  });
  canvas.addEventListener('pointercancel', (event) => void fingers.delete(event.pointerId));
  canvas.addEventListener(
    'wheel',
    (event) => {
      event.preventDefault();
      zoom(event.deltaY < 0 ? 1.25 : 0.8, event.offsetX, event.offsetY);
    },
    { passive: false },
  );
  canvas.addEventListener('keydown', (event) => {
    const step = 60 / view.scale;
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    };
    const move = moves[event.key];
    if (move) {
      event.preventDefault();
      view.x += move[0];
      view.y += move[1];
      settle();
      draw();
    } else if (event.key === '+' || event.key === '=') zoom(1.4);
    else if (event.key === '-') zoom(0.7);
  });

  const zoomButton = (text: string, label: string, by: number): HTMLElement =>
    h(
      'button',
      { type: 'button', class: 'place', 'aria-label': label, onClick: () => zoom(by) },
      text,
    );
  const chips = KIND_NAMES.map((name) => {
    const chip = h(
      'button',
      {
        type: 'button',
        class: 'place map-kind',
        'aria-pressed': 'false',
        onClick: () => only(shown === name ? null : name),
      },
      h('span', { class: 'map-dot', 'aria-hidden': 'true' }),
      name,
    );
    chip.style.setProperty('--dot', KINDS[name][0]);
    return chip;
  });
  function only(kind: Kind | null): void {
    shown = kind;
    chips.forEach((chip, i) => chip.setAttribute('aria-pressed', String(KIND_NAMES[i] === kind)));
    if (kind !== null) {
      // The closest one of the kind, so there is always something to see and somewhere to go.
      const near = (KINDS[kind][1] as readonly PlaceId[])
        .flatMap((id) => (placesOf(id).length > 0 ? [nearest(id, from, home)] : []))
        .sort((a, b) => blocksAway(from, a.door) - blocksAway(from, b.door))[0];
      if (near) {
        choose(near);
        showBoth(near.door);
      }
    }
    draw();
  }

  // The window decides how large the map is, and that can change while it is open.
  let first = true;
  new ResizeObserver(() => {
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    const sharp = devicePixelRatio || 1;
    canvas.width = Math.round(width * sharp);
    canvas.height = Math.round(height * sharp);
    if (first && width > 0) {
      first = false;
      if (chosen) showBoth(chosen.door);
    }
    settle();
    draw();
  }).observe(canvas);
  choose(goalPlace);
  return h(
    'div',
    { class: 'screen map-screen' },
    h(
      'div',
      { class: 'map-top' },
      searchBox({
        id: 'map-find',
        label: 'Find on the map',
        placeholder: 'Find: mall, food, doctor...',
        answers,
        pick: ({ place }) => {
          if (place === null) return;
          only(null);
          const found = nearest(place, from, home);
          choose(found);
          view.scale = Math.max(view.scale, 8);
          showBoth(found.door);
          draw();
          goButton.focus();
        },
      }),
      h('div', { class: 'map-go' }, what, goButton),
    ),
    h('div', { class: 'map-kinds', role: 'group', 'aria-label': 'Show only' }, ...chips),
    h(
      'div',
      { class: 'map-frame' },
      canvas,
      h(
        'div',
        { class: 'map-zoom' },
        zoomButton('+', 'Zoom in', 1.6),
        zoomButton('−', 'Zoom out', 0.6),
      ),
    ),
  );
}
