/**
 * The street behind the start screen, in every city at once, side by side: choosing a city moves the
 * camera there. All of it is drawn by code, small, and enlarged by whole numbers.
 */
type Ctx = CanvasRenderingContext2D;

/** What the player has set up so far, as far as it can be seen. */
export interface Setup {
  city: number;
  /** One of the people in balance.json, by id. */
  who: string;
  look: number;
  /** 0 is a clear sky, 1 is overcast and 2 is rain. */
  weather: number;
  dollars: number;
  job: boolean;
}
export interface Street {
  hop(): void;
  /** Day one: the player gets up from the bench and the sky clears. */
  setOff(): void;
}
/** The three ways a city can look. A city added later borrows one of them. */
const STYLES = ['detroit', 'phoenix', 'san-francisco'];
/** The order in which `hero` and `things` know the people. Others wear nothing special. */
const WARDROBE = ['nobody', 'cook', 'mover', 'student', 'talker', 'retiree'];

/** Skin, hair, shirt and the shade on the shirt, in the order of PLAYER_LOOKS. */
const LOOKS: readonly (readonly [string, string, string, string])[] = [
  ['#e8b48a', '#3b2a22', '#f2b632', '#c98a1c'],
  ['#7a4a30', '#17131a', '#2f8f83', '#1f6a62'],
  ['#f3c9a5', '#d9952f', '#d2453f', '#9e2d30'],
  ['#b97a50', '#17131a', '#3f74c9', '#2b5296'],
  ['#5d3825', '#8a5428', '#b5764a', '#8a5432'],
  ['#c98d63', '#5a3322', '#7b4272', '#5a2d55'],
];

const R = (c: Ctx, x: number, y: number, w: number, h: number, col: string): void => {
  c.fillStyle = col;
  c.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
};
const rng = (s: number) => (): number => (s = (s * 16807) % 2147483647) / 2147483647;
const layer = (w: number, h: number): Ctx => {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c.getContext('2d')!;
};
const mix = (a: string, b: string, t: number): string => {
  const p = (s: string) => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16)),
    A = p(a),
    B = p(b);
  return (
    '#' +
    A.map((v, i) =>
      Math.round(v + (B[i]! - v) * t)
        .toString(16)
        .padStart(2, '0'),
    ).join('')
  );
};
const SKY: readonly (readonly string[])[] = [
  ['#2a2c5e', '#454280', '#75558f', '#b56f8b', '#ee9a7c', '#fbc98a'],
  ['#5a2a63', '#8f3868', '#c94f5f', '#ee7850', '#fba354', '#fdd27a'],
  ['#4a6f96', '#6b91ad', '#90b0be', '#b3c9ca', '#d3ddd3', '#efe6cd'],
];
const GROUND = [
  {
    grass: '#3f7a4c',
    tuft: '#2f6340',
    lite: '#58955a',
    walk: '#a39aa3',
    line: '#857d8b',
    road: '#45425a',
  },
  {
    grass: '#d9a066',
    tuft: '#b87f4c',
    lite: '#e9ba80',
    walk: '#cdb6a2',
    line: '#ac9484',
    road: '#5a4a5c',
  },
  {
    grass: '#5c9a56',
    tuft: '#467f4a',
    lite: '#7cb566',
    walk: '#b7bcc0',
    line: '#959ca6',
    road: '#4d5468',
  },
];

function disc(c: Ctx, x: number, y: number, r: number, col: string): void {
  for (let i = -r; i <= r; i++) {
    const w = Math.round(Math.sqrt(r * r - i * i));
    R(c, x - w, y + i, w * 2, 1, col);
  }
}
function tree(c: Ctx, x: number, y: number, city: number, k: number): void {
  R(c, x - 9, y - 1, 18, 3, '#00000033');
  if (city === 1) {
    if (k % 2) {
      // palm
      R(c, x - 1, y - 40, 3, 40, '#8a5c3c');
      for (let i = 0; i < 40; i += 4) R(c, x - 1, y - i, 3, 1, '#6d452f');
      for (const [a, b, w] of <[number, number, number][]>[
        [-14, -40, 13],
        [2, -40, 13],
        [-11, -44, 11],
        [1, -44, 11],
        [-17, -37, 6],
        [12, -37, 6],
        [-5, -47, 11],
      ])
        R(c, x + a, y + b, w, 3, b < -41 ? '#5b9455' : '#3d7347');
    } else {
      // saguaro
      const s = '#3f7f58',
        d = '#2d6248';
      R(c, x - 3, y - 30, 7, 30, s);
      R(c, x - 2, y - 32, 5, 2, s);
      R(c, x + 2, y - 30, 2, 30, d);
      R(c, x - 1, y - 29, 1, 27, d);
      R(c, x - 11, y - 23, 4, 11, s);
      R(c, x - 11, y - 14, 9, 4, s);
      R(c, x + 8, y - 27, 4, 11, s);
      R(c, x + 3, y - 19, 9, 4, d);
    }
    return;
  }
  const a: [string, string, string] = city
    ? ['#2f6b4f', '#3f8259', '#5b9d66']
    : k % 3
      ? ['#2f5f43', '#3d7a4f', '#5b9b5c']
      : ['#a34a2c', '#cf6c33', '#efa044'];
  R(c, x - 2, y - 14, 5, 14, '#5b3b33');
  R(c, x + 1, y - 14, 2, 14, '#432a2a');
  if (city === 2 && k % 2) {
    for (let i = 0; i < 7; i++) R(c, x - 4 - i, y - 38 + i * 4, 9 + i * 2, 4, a[i % 2]!);
    return;
  }
  disc(c, x, y - 24, 13, a[0]);
  disc(c, x - 2, y - 26, 11, a[1]);
  disc(c, x - 4, y - 29, 6, a[2]);
}
function windows(
  c: Ctx,
  x: number,
  y: number,
  w: number,
  h: number,
  r: () => number,
  lit: string,
  dark: string,
  gx = 6,
  gy = 8,
  ww = 3,
  wh = 4,
): void {
  for (let j = y; j + wh <= y + h; j += gy)
    for (let i = x; i + ww <= x + w; i += gx) R(c, i, j, ww, wh, r() < 0.35 ? lit : dark);
}
/** Draws one and returns how wide it is. */
function house(c: Ctx, x: number, b: number, city: number, k: number, r: () => number): number {
  if (city === 0) {
    const w = 44 + ((k * 13) % 22),
      h = 34 + ((k * 17) % 22),
      col = ['#8f4438', '#a85a42', '#6f4450', '#7c5a4c'][k % 4]!,
      sh = mix(col, '#1c1830', 0.3);
    R(c, x, b - h, w, h, col);
    for (let j = b - h + 6; j < b - 14; j += 4)
      R(c, x + (j % 8 ? 2 : 6), j, w - 8, 1, mix(col, '#1c1830', 0.1));
    R(c, x - 1, b - h - 3, w + 2, 4, sh);
    windows(c, x + 6, b - h + 6, w - 8, h - 24, r, '#ffd97a', '#39334f', 10, 11, 5, 7);
    R(c, x, b - 16, w, 16, sh);
    R(c, x + 3, b - 12, w - 18, 10, r() < 0.7 ? '#ffd97a' : '#57647e');
    R(c, x + w - 12, b - 13, 8, 13, '#2a2438');
    for (let i = 0; i < w; i += 6)
      R(
        c,
        x + i,
        b - 18,
        Math.min(6, w - i),
        4,
        (i / 6) % 2 ? '#f4ead0' : ['#c5403d', '#2f7d73', '#2b5296'][k % 3]!,
      );
    if (k % 3 === 1) {
      const t = x + w - 16;
      R(c, t - 5, b - h - 21, 13, 10, '#6b4a3c');
      R(c, t - 3, b - h - 24, 9, 3, '#4b3432');
      R(c, t - 4, b - h - 11, 2, 8, '#2a2438');
      R(c, t + 5, b - h - 11, 2, 8, '#2a2438');
    }
    return w + (k % 4 === 2 ? 12 : 1);
  }
  if (city === 1) {
    const w = 54 + ((k * 11) % 24),
      h = 22 + ((k * 7) % 10),
      col = ['#eec39a', '#e59a72', '#f3dcb8', '#d77f62'][k % 4]!;
    R(c, x, b - h, w, h, col);
    R(c, x, b - h, w, 3, mix(col, '#7a3a3a', 0.35));
    R(c, x + w * 0.3, b - h - 5, w * 0.36, 6, col);
    R(c, x + w * 0.3, b - h - 5, w * 0.36, 2, mix(col, '#7a3a3a', 0.35));
    R(c, x + 6, b - h + 8, 12, 8, '#4f8f97');
    R(c, x + w - 18, b - h + 8, 12, 8, '#ffe49a');
    R(c, x + w / 2 - 4, b - 13, 9, 13, '#6a3f45');
    for (let i = 6; i < w - 6; i += 9) R(c, x + i, b - h + 5, 4, 2, '#7a4a3c');
    if (k % 3 === 0) {
      const t = x + w + 5;
      R(c, t, b - 46, 3, 46, '#6a4a52');
      R(c, t - 9, b - 52, 21, 13, '#2f8f98');
      R(c, t - 7, b - 50, 17, 9, '#fbe9c0');
      R(c, t - 5, b - 47, 13, 3, '#d2453f');
      R(c, t - 4, b - 38, 11, 5, '#f2b632');
      return w + 24;
    }
    return w + 14;
  }
  const w = 28,
    h = 42 + (k % 3) * 4,
    col = ['#e8a9a0', '#8fbccb', '#f1d98f', '#b7a3cf', '#a9cfa4', '#f0ece0'][k % 6]!,
    sh = mix(col, '#3a3560', 0.28),
    tr = '#fffaf0';
  R(c, x, b - h, w, h, col);
  for (let i = 0; i < 14; i++)
    R(c, x + 13 - i, b - h - 14 + i, 2 + i * 2, 1, i < 2 ? '#5b5570' : i > 11 ? tr : sh);
  R(c, x + 11, b - h - 6, 6, 5, '#ffe49a');
  R(c, x, b - h, w, 2, tr);
  R(c, x + 2, b - h + 5, 15, h - 18, sh);
  for (const j of [7, 21]) {
    R(c, x + 4, b - h + j, 4, 9, j === 7 ? '#ffe49a' : '#4b5a78');
    R(c, x + 10, b - h + j, 5, 9, '#4b5a78');
  }
  R(c, x + 2, b - h + 18, 15, 2, tr);
  R(c, x + 20, b - h + 8, 5, 9, '#4b5a78');
  R(c, x + 19, b - 15, 7, 13, '#5a3550');
  R(c, x + 18, b - 17, 9, 2, tr);
  R(c, x + 18, b - 2, 9, 2, tr);
  R(c, x + 3, b - 11, 12, 11, mix(sh, '#3a3560', 0.3));
  R(c, x + w - 1, b - h, 1, h, '#3a356055');
  return w;
}

/**
 * Draws until the canvas leaves the page. `stage` is where the bench goes, and `rider` is moved along
 * with the player's head. `calm` is asked every frame: true stops everything that moves by itself.
 */
export function drawStreet(options: {
  cv: HTMLCanvasElement;
  stage: HTMLElement;
  rider: HTMLElement;
  cities: readonly string[];
  setup: Readonly<Setup>;
  calm(): boolean;
  onCity(city: number): void;
}): Street {
  const { cv, stage, rider, cities, setup: S, calm, onCity } = options;
  const g = cv.getContext('2d')!;
  const end = cities.length - 1;
  const within = (n: number, most: number): number => Math.max(0, Math.min(most, n));
  /** The look of the city at a place in the row. The ends of the row repeat. */
  const styleOf = (n: number): number => {
    const at = within(n, end),
      known = STYLES.indexOf(cities[at]!);
    return known < 0 ? at % STYLES.length : known;
  };
  let Z = 4,
    W = 0,
    H = 0,
    BW = 0,
    sx = 0,
    hop = 0,
    playing = false,
    playT = 0;
  let street: Ctx,
    skies: HTMLCanvasElement[] = [];
  /** Rows of the street picture above and below the feet of the bench. */
  const UP = 130,
    DOWN = 520;
  function buildStreet(): void {
    const w = BW * (cities.length + 2);
    street = layer(w, UP + DOWN);
    for (let n = 0; n < cities.length + 2; n++) {
      const city = styleOf(n - 1),
        G = GROUND[city]!,
        X = n * BW,
        c = street,
        r = rng(91 + n * 37),
        y = UP;
      c.save();
      c.beginPath();
      c.rect(X, 0, BW, UP + DOWN);
      c.clip();
      let x = X - 8,
        k = n * 2;
      const mid = X + BW / 2,
        gap = Math.min(76, W * 0.3);
      while (x < X + BW) {
        // leave the middle open so the city's landmark shows
        if (x > mid - gap - 50 && x < mid + gap) {
          x = mid + gap;
          continue;
        }
        x += house(c, x, y - 70, city, k++, r);
      }
      for (let i = mid - gap - 60; i < mid + gap; i += 9) {
        R(c, i, y - 77, 2, 7, '#2a2438');
        R(c, i, y - 76, 9, 1, '#2a2438');
        R(c, i, y - 73, 9, 1, '#2a2438');
      }
      c.restore();
      R(c, X, y - 70, BW, 8, G.walk);
      for (let i = 0; i < BW; i += 12) R(c, X + i, y - 70, 1, 8, G.line);
      R(c, X, y - 63, BW, 2, G.line);
      R(c, X, y - 61, BW, 29, G.road);
      for (let i = 4; i < BW; i += 22) R(c, X + i, y - 47, 11, 2, '#f0c65a');
      if (city === 2) {
        R(c, X, y - 54, BW, 1, '#8a91a3');
        R(c, X, y - 51, BW, 1, '#8a91a3');
      }
      for (const e of [BW * 0.24, BW * 0.76])
        for (let i = 0; i < 26; i += 7) R(c, X + e - 9, y - 59 + i, 18, 3, '#e9e4ef');
      R(c, X, y - 32, BW, 10, G.walk);
      R(c, X, y - 32, BW, 2, G.line);
      for (let i = 0; i < BW; i += 14) R(c, X + i, y - 30, 1, 8, G.line);
      R(c, X, y - 22, BW, DOWN + 22, G.grass);
      for (let i = 0; i < BW * 2.4; i++) {
        const a = X + r() * (BW - 3),
          b = y - 20 + r() * (DOWN + 16);
        R(c, a, b, 1 + r() * 2, 1, r() < 0.6 ? G.tuft : G.lite);
        if (r() < 0.06)
          R(c, a, b, 2, 2, city === 0 ? '#e08a3a' : city === 1 ? '#8c5f45' : '#fbf3d4');
      }
      const m = X + BW / 2; // clearing in front of the bench
      R(c, m - 62, y - 4, 124, 13, G.walk);
      R(c, m - 58, y + 9, 116, 2, G.line);
      R(c, m - 66, y - 1, 132, 7, G.walk);
      const spots: [number, number, number][] = [];
      for (let j = 0; j < 12; j++)
        for (let i = 0; i < BW / 85; i++)
          spots.push([X + 20 + i * 85 + r() * 40, y + 2 + j * 44 + r() * 20, Math.floor(r() * 9)]);
      for (const [a, b, q] of spots.sort((p, q) => p[1] - q[1]))
        if ((Math.abs(a - m) > 86 || b > y + 56) && a < X + BW - 14) tree(c, a, b, city, q);
      for (const s of [-1, 1]) {
        const a = m + s * 72;
        R(c, a - 1, y - 48, 3, 47, '#25233a');
        R(c, a - 4, y - 2, 9, 3, '#25233a');
        R(c, a - 4, y - 55, 9, 8, '#ffe9a6');
        R(c, a - 5, y - 57, 11, 2, '#25233a');
        R(c, a - 4, y - 48, 9, 1, '#25233a');
      }
    }
  }
  function buildSkies(): void {
    // far skylines; baseline at 100
    skies = cities.map((_, at) => {
      const city = styleOf(at);
      const w = W + 80,
        c = layer(w, 110),
        r = rng(7 + city),
        m = w / 2,
        b = 110;
      if (city === 0) {
        for (let x = 0; x < w; x += 16) {
          const h = 34 + r() * 26;
          R(c, x, b - h, 15, h, '#6b5284');
          windows(c, x + 3, b - h + 4, 11, h, r, '#f7c27e', '#5d4778', 5, 6, 2, 2);
        }
        const C = '#3a3468';
        c.clearRect(m - 150, 0, 300, 110);
        R(c, m - 150, b - 16, 300, 16, '#5b6aa0');
        for (let i = 0; i < 44; i++) R(c, m - 148 + r() * 290, b - 15 + r() * 13, 8, 1, '#8f8fc0');
        const t = m - 22; // Towers on the river
        R(c, t - 34, b - 21, 80, 6, '#2f2a57');
        for (const [d, h, q] of <[number, number, number][]>[
          [-28, 48, 13],
          [28, 48, 13],
          [-13, 50, 12],
          [14, 50, 12],
          [-3, 64, 18],
        ]) {
          R(c, t + d, b - h, q, h - 15, C);
          R(c, t + d + q - 4, b - h, 4, h - 15, '#2f2a57');
          R(c, t + d + 1, b - h - 2, q - 2, 2, C);
          for (let j = b - h + 4; j < b - 18; j += 4)
            R(c, t + d + 1, j, q - 5, 1, r() < 0.5 ? '#ffd48a' : '#776a9c');
        }
        for (let i = 0; i < 80; i++) {
          const q = (i - 40) / 28;
          if (i < 70) R(c, t + 48 + i, b - 24 - 14 * Math.abs(q % 1.4), 1, 1, '#4a4379');
        }
        R(c, t + 46, b - 24, 80, 2, '#4a4379');
        for (const j of [62, 100]) R(c, t + j, b - 42, 3, 28, '#4a4379');
        const u = m + Math.min(W * 0.3, 140);
        R(c, u - 9, b - 82, 22, 82, C);
        R(c, u - 5, b - 90, 14, 8, C);
        R(c, u, b - 98, 4, 8, '#e98f6d');
        windows(c, u - 6, b - 78, 18, 60, r, '#ffd48a', '#5a5186', 5, 6, 2, 3);
      } else if (city === 1) {
        disc(c, m + 26, b - 46, 21, '#ffe9a0');
        for (let x = 0; x < w; x++) {
          const p = (x - m) / 46,
            h = 38 + 13 * Math.sin(p * 0.8) + 7 * Math.sin(p * 2.1 + 1);
          R(c, x, b - Math.floor(h / 3) * 3, 1, h + 3, '#b4506a');
        }
        for (const [d, h, q] of <[number, number, number][]>[
          [-170, 66, 60],
          [-96, 62, 40],
          [84, 44, 80],
        ]) {
          R(c, m + d, b - h, q, h, '#8a3a62');
          R(c, m + d - 6, b - h + 12, q + 12, h, '#8a3a62');
          R(c, m + d - 11, b - h + 26, q + 22, h, '#8a3a62');
          R(c, m + d, b - h + 5, q, 2, '#a64a68');
          R(c, m + d - 6, b - h + 17, q + 12, 2, '#a64a68');
        }
      } else {
        for (let x = 0; x < w; x++) {
          const p = (x - m) / 60,
            h = 34 + 12 * Math.sin(p + 2) + 5 * Math.sin(p * 2.3);
          R(c, x, b - Math.floor(h / 2) * 2, 1, h + 2, '#7f9fa6');
        }
        R(c, m - 170, b - 20, 340, 20, '#5f93a8');
        for (let i = 0; i < 56; i++) R(c, m - 168 + r() * 325, b - 19 + r() * 17, 8, 1, '#9cc3cb');
        const L = m - 46,
          O = '#c8492f'; // The bridge
        for (const x of [L, L + 92]) {
          R(c, x - 4, b - 64, 3, 58, O);
          R(c, x + 3, b - 64, 3, 58, O);
          for (const j of [63, 52, 41]) R(c, x - 4, b - j, 10, 2, '#a63a2a');
          R(c, x - 6, b - 8, 14, 3, '#7a4a45');
        }
        R(c, L - 80, b - 29, 260, 3, O);
        for (let i = -46; i <= 138; i++) {
          const q = i < 0 ? i / 46 : i > 92 ? (i - 92) / 46 : 0,
            y = i < 0 || i > 92 ? 62 - Math.abs(q) * 33 : 33 + 29 * ((i - 46) / 46) ** 2;
          R(c, L + i, b - y, 1, 2, O);
          if (i % 6 === 0) R(c, L + i, b - y, 1, y - 28, '#d9745c');
        }
        const t = m + Math.min(W * 0.27, 130);
        for (const [d, h, q] of <[number, number, number][]>[
          [-34, 48, 14],
          [-16, 60, 12],
          [16, 54, 16],
          [36, 66, 13],
          [54, 46, 18],
        ]) {
          R(c, t + d, b - h, q, h, '#6f8ba0');
          windows(c, t + d + 2, b - h + 4, q - 2, h, r, '#fff0b8', '#5f7a91', 4, 6, 2, 3);
        }
        for (let i = 0; i < 96; i++) {
          const q = Math.ceil(i / 9) + 1;
          R(c, t + 5 - q, b - 100 + i, q * 2, 1, i % 4 ? '#e9ecea' : '#b9c4ca');
        }
      }
      return c.canvas;
    });
  }

  /* small people, cars */
  function walker(x: number, y: number, look: number, dir: number, t: number): void {
    const [sk, ha, sh] = LOOKS[look % LOOKS.length]!,
      s = Math.floor(t * 6) % 2;
    R(g, x - 4, y - 1, 9, 2, '#00000033');
    R(g, x - 3, y - 5, 3, 5 - s, '#2b2a48');
    R(g, x + 1, y - 5, 3, 4 + s, '#2b2a48');
    R(g, x - 4, y - 12, 9, 8, sh);
    R(g, x - 5 + (s ? 1 : 0), y - 11, 2, 6, sk);
    R(g, x + 4 - (s ? 1 : 0), y - 11, 2, 6, sk);
    R(g, x - 3, y - 19, 7, 7, sk);
    R(g, x - 4, y - 21, 9, 4, ha);
    R(g, dir > 0 ? x - 4 : x + 3, y - 18, 2, 4, ha);
    R(g, dir > 0 ? x + 2 : x - 2, y - 16, 1, 2, '#1c1830');
  }
  function car(x: number, y: number, col: string, dir: number, kind: number): void {
    R(g, x + 1, y - 1, 38, 3, '#00000040');
    if (kind === 2) {
      // cable car
      R(g, x, y - 24, 44, 21, '#8c2f32');
      R(g, x - 2, y - 27, 48, 4, '#f4e6c0');
      R(g, x + 6, y - 30, 32, 3, '#6d2329');
      for (let i = 0; i < 5; i++) R(g, x + 3 + i * 8, y - 21, 6, 8, i % 2 ? '#ffe49a' : '#3a3f63');
      R(g, x, y - 10, 44, 2, '#f0c65a');
      R(g, x + 6, y - 4, 7, 5, '#1c1830');
      R(g, x + 30, y - 4, 7, 5, '#1c1830');
      return;
    }
    R(g, x, y - 11, 38, 9, col);
    R(g, x + (kind ? 5 : 8), y - 18, kind ? 28 : 21, 8, col);
    R(g, x + (kind ? 7 : 10), y - 16, 8, 6, '#bfe0e6');
    R(g, x + 20, y - 16, 8, 6, '#bfe0e6');
    R(g, x, y - 5, 38, 3, mix(col, '#1c1830', 0.3));
    R(g, dir > 0 ? x + 36 : x, y - 9, 2, 3, '#fff1b0');
    R(g, dir > 0 ? x : x + 36, y - 9, 2, 3, '#e2453c');
    for (const a of [6, 26]) {
      R(g, x + a, y - 5, 7, 6, '#1c1830');
      R(g, x + a + 2, y - 3, 3, 2, '#a8a4b8');
    }
  }

  /* the player, their bench, and what they own */
  function bench(x: number, y: number): void {
    R(g, x - 40, y - 1, 80, 3, '#00000033');
    for (const a of [-34, 30]) R(g, x + a, y - 28, 4, 28, '#2a2438');
    for (const j of [27, 21]) {
      R(g, x - 38, y - j, 76, 5, '#a8643c');
      R(g, x - 38, y - j + 3, 76, 2, '#7d452e');
    }
    R(g, x - 38, y - 13, 76, 5, '#c07a48');
    R(g, x - 38, y - 9, 76, 2, '#7d452e');
  }
  function hero(x: number, y: number, t: number, up: boolean): void {
    const [sk, ha0, sh, sd] = LOOKS[S.look % LOOKS.length]!,
      P = WARDROBE.indexOf(S.who),
      ha = P === 5 ? '#d9d6dc' : ha0,
      dk = mix(sk, '#5a2230', 0.3),
      pants = '#34335a',
      shoe = '#1c1830';
    const br = !calm() && Math.sin(t * 2) > 0.3 ? 1 : 0,
      T = up ? y - 15 : y - 11; // T: bottom of torso
    if (up) {
      R(g, x - 8, y - 1, 17, 3, '#00000033');
      R(g, x - 6, T, 5, 13, pants);
      R(g, x + 2, T, 5, 13, pants);
      R(g, x - 7, y - 3, 6, 3, shoe);
      R(g, x + 2, y - 3, 6, 3, shoe);
    } else {
      R(g, x - 8, T - 2, 17, 6, pants);
      R(g, x - 7, T + 3, 5, 7, mix(pants, '#14121f', 0.25));
      R(g, x + 3, T + 3, 5, 7, mix(pants, '#14121f', 0.25));
      R(g, x - 9, y - 2, 7, 3, shoe);
      R(g, x + 3, y - 2, 7, 3, shoe);
    }
    const y0 = T - 15 + br;
    R(g, x - 8, y0, 17, 15 - br, sh);
    R(g, x + 5, y0, 4, 15 - br, sd);
    R(g, x - 3, y0, 7, 2, sk);
    R(g, x - 11, y0 + 1, 4, 9, sh);
    R(g, x + 8, y0 + 1, 4, 9, sd);
    R(g, x - 11, y0 + 10, 4, 4, sk);
    R(g, x + 8, y0 + 10, 4, 4, dk);
    if (P === 1) {
      R(g, x - 5, y0 + 4, 11, 13, '#f6f1e4');
      R(g, x - 3, y0, 1, 4, '#f6f1e4');
      R(g, x + 3, y0, 1, 4, '#f6f1e4');
      R(g, x - 2, y0 + 10, 5, 1, '#c9c2b4');
    }
    if (P === 4) {
      R(g, x - 8, y0, 5, 15 - br, '#3a3a5e');
      R(g, x + 4, y0, 5, 15 - br, '#2c2c4c');
      R(g, x - 3, y0, 7, 13, '#f6f1e4');
      R(g, x, y0 + 1, 2, 10, '#c5403d');
    }
    const h = y0 - 14;
    R(g, x - 7, h + 1, 15, 13, sk);
    R(g, x + 5, h + 3, 3, 11, dk);
    R(g, x - 8, h + 6, 1, 4, sk);
    R(g, x + 8, h + 6, 1, 4, dk);
    R(g, x - 8, h - 2, 17, 5, ha);
    R(g, x - 6, h - 4, 13, 2, ha);
    R(g, x - 8, h + 3, 2, 4, ha);
    R(g, x + 7, h + 3, 2, 4, ha);
    R(g, x - 4, h + 3, 6, 1, ha);
    const blink = !calm() && t % 3.4 < 0.14;
    R(g, x - 4, h + (blink ? 8 : 6), 2, blink ? 1 : 3, '#1c1830');
    R(g, x + 3, h + (blink ? 8 : 6), 2, blink ? 1 : 3, '#1c1830');
    R(g, x - 1, h + 11, up ? 5 : 3, 1, '#8a3a3a');
    if (up) R(g, x - 2, h + 10, 1, 1, '#8a3a3a');
    if (P === 1) {
      R(g, x - 7, h - 5, 15, 5, '#fff');
      R(g, x - 9, h - 12, 19, 8, '#fff');
      R(g, x - 7, h - 1, 15, 1, '#cfc8bd');
      R(g, x - 3, h - 11, 1, 6, '#ddd6ca');
      R(g, x + 4, h - 11, 1, 6, '#ddd6ca');
    }
    if (P === 2) {
      R(g, x - 8, h - 1, 17, 3, '#c5403d');
      R(g, x + 9, h, 3, 2, '#c5403d');
    }
    if (P === 3 || P === 5)
      for (const a of [-6, 1]) {
        R(g, x + a, h + 5, 6, 1, '#1c1830');
        R(g, x + a, h + 9, 6, 1, '#1c1830');
        R(g, x + a, h + 5, 1, 5, '#1c1830');
        R(g, x + a + 5, h + 5, 1, 5, '#1c1830');
      }
    if (P >= 3) {
      R(g, x + 8, y0 + 7, 4, 7, '#14121f');
      R(g, x + 9, y0 + 8, 2, 4, '#9fe6ef');
    }
    if (P === 5) {
      R(g, x - 14, y - 19, 2, 19, '#6b3f2c');
      R(g, x - 14, y - 20, 6, 2, '#6b3f2c');
    }
  }
  function ring(x: number, y: number, r: number): void {
    for (let a = 0; a < 40; a++)
      R(g, x + Math.cos(a * 0.157) * r, y + Math.sin(a * 0.157) * r, 1.6, 1.6, '#1c1830');
  }
  function things(x: number, y: number): void {
    const P = WARDROBE.indexOf(S.who);
    if (P === 2) {
      // used bike, moving box
      const a = x - 78;
      ring(a, y - 8, 8);
      ring(a + 25, y - 8, 8);
      for (let i = 0; i < 12; i++) {
        R(g, a + i * 0.7, y - 8 - i, 2, 2, '#2f9b8c');
        R(g, a + 8 + i * 0.25, y - 19 + i, 2, 2, '#2f9b8c');
        R(g, a + 11 + i * 0.8, y - 8 - i, 2, 2, '#2f9b8c');
        R(g, a + 20 + i * 0.4, y - 20 + i, 2, 2, '#2f9b8c');
      }
      R(g, a + 8, y - 19, 13, 2, '#2f9b8c');
      R(g, a, y - 8, 12, 2, '#2f9b8c');
      R(g, a + 4, y - 22, 9, 2, '#5a3322');
      R(g, a + 17, y - 24, 8, 2, '#1c1830');
      R(g, x + 14, y - 26, 18, 13, '#d3a066');
      R(g, x + 14, y - 26, 18, 3, '#b98650');
      R(g, x + 21, y - 26, 4, 13, '#eed6a4');
    }
    if (P === 3)
      for (const [i, col] of ['#c5403d', '#3f74c9', '#f2b632'].entries()) {
        R(g, x + 15 + (i % 2), y - 17 - i * 4, 17, 4, col);
        R(g, x + 30 + (i % 2), y - 16 - i * 4, 2, 2, '#fbf3d4');
      }
    if (P === 1 || P === 4) {
      R(g, x - 33, y - 18, 16, 5, P === 1 ? '#f6f1e4' : '#3a3a5e');
      R(g, x - 32, y - 22, 14, 4, P === 1 ? '#5b7ba8' : '#f6f1e4');
    }
    if (S.job) {
      // lunchbox and hard hat
      const a = P === 2 || P === 3 ? x + 44 : x + 17,
        b = P === 2 || P === 3 ? y + 1 : y - 13;
      R(g, a, b - 11, 16, 11, '#c5403d');
      R(g, a, b - 7, 16, 1, '#f4ead0');
      R(g, a + 5, b - 14, 6, 1, '#f4ead0');
      R(g, a + 5, b - 14, 1, 3, '#f4ead0');
      R(g, a + 10, b - 14, 1, 3, '#f4ead0');
      R(g, a + 7, b - 8, 2, 3, '#f0c65a');
    }
    const n = S.dollars ? Math.min(8, Math.floor(Math.log10(S.dollars) * 1.6) + 1) : 0,
      a = x - 40; // money at your feet
    for (let i = 0; i < n; i++) {
      const q = a + (i % 2 ? 11 : 0) + ((i % 3) % 2),
        b = y + 5 - (i >> 1) * 4;
      R(g, q, b - 3, 12, 4, '#3d8a55');
      R(g, q, b - 3, 12, 1, '#9ad6a0');
      R(g, q + 4, b - 3, 4, 4, '#f4ead0');
    }
  }

  interface Mover {
    x: number;
    v: number;
  }
  const life = {
    span: 0,
    cars: [] as (Mover & { col: string; kind: number })[],
    folk: [] as (Mover & { look: number; near: boolean })[],
    drops: [] as { x: number; y: number; s: number }[],
    birds: [] as [number, number][],
  };
  function seedLife(): void {
    const r = rng(77),
      span = W + 160;
    life.span = span;
    life.cars = Array.from({ length: Math.max(2, Math.round(W / 130)) }, (_, i) => ({
      x: r() * span,
      v: i % 2 ? 26 + r() * 14 : -(22 + r() * 14),
      col: ['#d2453f', '#f4ead0', '#3f74c9', '#2f9b8c', '#f2b632'][i % 5]!,
      kind: i % 3 ? 0 : 1,
    }));
    life.folk = Array.from({ length: Math.max(3, Math.round(W / 75)) }, (_, i) => ({
      x: r() * span,
      v: (i % 2 ? 1 : -1) * (6 + r() * 5),
      look: (i * 5 + 1) % 6,
      near: i % 3 === 0,
    }));
    life.drops = Array.from({ length: Math.round((W * H) / 900) }, () => ({
      x: r(),
      y: r(),
      s: 0.7 + r() * 0.6,
    }));
    life.birds = [
      [-58, 5],
      [-49, 7],
      [52, 6],
      [61, 4],
    ];
  }
  function resize(): void {
    const shown = { w: document.documentElement.clientWidth, h: innerHeight };
    Z = shown.w < 641 ? 2 : Math.max(2, Math.round(shown.h / 250));
    W = Math.ceil(shown.w / Z);
    H = Math.ceil(shown.h / Z);
    cv.width = W;
    cv.height = H;
    cv.style.width = W * Z + 'px';
    cv.style.height = H * Z + 'px';
    BW = Math.max(360, Math.ceil((W * 1.15) / 2) * 2);
    buildStreet();
    buildSkies();
    seedLife();
  }

  let stale = true,
    cam = S.city,
    drag = 0,
    px = 0,
    wet = S.weather,
    rise = 0,
    last = 0,
    clock = 0;
  function frame(now: number): void {
    // The start screen has been left: nothing more to draw.
    if (!cv.isConnected) {
      removeEventListener('resize', resized);
      return;
    }
    if (stale) {
      resize();
      stale = false;
    }
    const dt = Math.min(0.05, (now - last) / 1000 || 0);
    last = now;
    const still = calm();
    if (!still) clock += dt;
    const ease = (k: number): number => (still ? 1 : 1 - Math.exp(-dt * k));
    cam += (S.city - drag - cam) * ease(3.2);
    wet += (S.weather - wet) * ease(3);
    rise += ((playing ? 1 : 0) - rise) * ease(1.4);
    sx += (px - sx) * ease(3);
    hop = Math.max(0, still ? 0 : hop - dt * 4);
    if (playing) playT += dt;
    const camX = cam * BW + (still ? 0 : Math.sin(clock * 0.25) * 7 + sx * 8);
    const st = stage.getBoundingClientRect(),
      by = Math.round(
        (playing
          ? innerHeight * 0.72
          : st.bottom - Math.min(34, st.height * 0.1) - Math.max(0, st.height - 420) * 0.1) / Z,
      );
    const lo = within(Math.floor(cam), end),
      f = within(cam - lo, 1);
    // sky
    const hz = by - 70,
      bands = 12;
    for (let i = 0; i < bands; i++) {
      const p = (i / (bands - 1)) * 5,
        a = Math.min(4, Math.floor(p)),
        tone = (c: number): string => {
          const sky = SKY[styleOf(c)]!;
          return mix(sky[a]!, sky[a + 1]!, p - a);
        };
      let col = mix(tone(lo), tone(lo + 1), f);
      col = mix(col, '#5a6178', wet * 0.3 * (1 - rise * 0.6));
      col = mix(col, '#ffe9b0', rise * 0.22);
      const y = Math.floor((hz * i) / bands),
        y2 = Math.floor((hz * (i + 1)) / bands);
      R(g, 0, y, W, y2 - y + 1, col);
    }
    // clouds
    for (let i = 0; i < 7; i++) {
      const w = 46 + i * 9,
        x =
          ((((i * 97 + clock * (2 + (i % 3)) - camX * 0.15) % (W + 120)) + W + 120) % (W + 120)) -
          90,
        y = 6 + ((i * 29) % Math.max(20, hz - 50));
      g.globalAlpha = 0.28 + wet * 0.2;
      const c = wet > 1.2 ? '#8088a0' : '#fff0e0';
      R(g, x, y, w, 5, c);
      R(g, x + 9, y - 4, w * 0.5, 4, c);
      R(g, x - 8, y + 5, w * 0.8, 3, c);
      g.globalAlpha = 1;
    }
    // skylines fade as the camera travels
    skies.forEach((s, i) => {
      const d = i - camX / BW,
        a = 1 - Math.abs(i - cam) * 1.5;
      if (a > 0) {
        g.globalAlpha = Math.min(1, a);
        g.drawImage(s, Math.round(-40 + d * BW * 0.35), hz - 108);
        g.globalAlpha = 1;
      }
    });
    // Fog in the city on the bay.
    const fogIn = (c: number): number => (styleOf(c) === 2 ? 1 : 0),
      fog = fogIn(lo) + (fogIn(lo + 1) - fogIn(lo)) * f;
    if (fog > 0.02)
      for (let i = 0; i < 5; i++) {
        g.globalAlpha = fog * 0.42;
        const x = ((i * 131 + clock * 5) % (W + 220)) - 200;
        R(g, x, hz - 66 + i * 8, 190, 6, '#f3f3ea');
        R(g, x + 24, hz - 70 + i * 8, 110, 4, '#f3f3ea');
      }
    g.globalAlpha = 1;
    const ox = Math.round(W / 2 - (camX + BW * 1.5)),
      at = (c: number): number => Math.round(W / 2 + (c * BW - camX));
    g.drawImage(street.canvas, ox, by - UP);
    const wrap = (o: Mover): number =>
      ((((o.x + o.v * clock - camX) % life.span) + life.span) % life.span) - 80;
    for (const o of life.folk)
      if (!o.near) walker(Math.round(wrap(o)), by - 63, o.look, o.v, clock + o.x);
    for (const lane of [-1, 1])
      life.cars.forEach((o, i) => {
        if (Math.sign(o.v) === lane)
          car(
            Math.round(wrap(o)),
            by + (lane < 0 ? -49 : -34),
            o.col,
            o.v,
            styleOf(Math.round(cam)) === 2 && i === 0 ? 2 : o.kind,
          );
      });
    for (const o of life.folk)
      if (o.near) walker(Math.round(wrap(o)), by - 23, o.look, o.v, clock + o.x);
    // bench: one in every city, you wherever the camera is
    for (let c = -1; c <= cities.length; c++) bench(at(c), by);
    const hx = at(within(Math.round(cam), end)),
      up = playing && (playT > 0.7 || still),
      jump = Math.round(Math.sin(hop * Math.PI) * 4);
    things(hx, by);
    hero(hx, (up ? by + 5 : by) - jump, clock, up);
    for (const [a, b] of life.birds) {
      const peck = !still && Math.sin(clock * 3 + a) > 0.6 ? 1 : 0,
        fly = playing && !still ? Math.min(playT, 3) * 55 : 0,
        X = hx + a + fly * Math.sign(a),
        Y = by + b - fly * 0.9;
      R(g, X, Y - 4, 5, 3, '#8f93ad');
      R(g, X + (a < 0 ? 4 : -1), Y - 6 + peck * 2, 2, 3, '#5f6a8c');
      if (fly) R(g, X, Y - 6 - (Math.floor(clock * 10) % 2) * 2, 4, 2, '#c3c6d6');
      else R(g, X + 1, Y - 1, 1, 2, '#d9745c');
    }
    // weather follows difficulty
    const gloom = wet * 0.13 * (1 - rise * 0.6);
    if (gloom > 0.01) {
      g.globalAlpha = gloom;
      R(g, 0, 0, W, H, '#1c2348');
      g.globalAlpha = 1;
    }
    const rain = Math.max(0, wet - 1);
    if (rain > 0.02) {
      g.globalAlpha = rain * 0.6;
      for (const d of life.drops) {
        const y = (d.y * H + clock * 210 * d.s) % H,
          x = (((d.x * W - clock * 50 * d.s) % W) + W) % W;
        R(g, x, y, 1, 5, '#cfe0f5');
      }
      g.globalAlpha = 1;
    }
    // controls ride along with the character
    const L = st.left,
      T = st.top,
      headY = (by - (S.who === 'cook' ? 57 : 49)) * Z - T - 8;
    rider.style.transform = `translate(${hx * Z - L}px,${headY}px)`;
    requestAnimationFrame(frame);
  }

  // Dragging or swiping the street travels to the next city.
  let from: number | null = null;
  stage.addEventListener('pointerdown', (e) => {
    if ((e.target as Element).closest('input, button')) return;
    from = e.clientX;
    stage.setPointerCapture(e.pointerId);
  });
  stage.addEventListener('pointermove', (e) => {
    if (from === null) return;
    // A little further than the last city, so that the end can be felt.
    drag = S.city - Math.max(-0.12, Math.min(end + 0.12, S.city - (e.clientX - from) / (BW * Z)));
  });
  const drop = (): void => {
    if (from === null) return;
    from = null;
    const to = within(S.city - Math.sign(drag), end);
    if (Math.abs(drag) > 0.08 && to !== S.city) onCity(to);
    drag = 0;
  };
  stage.addEventListener('pointerup', drop);
  stage.addEventListener('pointercancel', drop);
  cv.parentElement?.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'mouse') px = (e.clientX / innerWidth) * 2 - 1;
  });
  const resized = (): void => void (stale = true);
  addEventListener('resize', resized);
  requestAnimationFrame(frame);
  return {
    hop: () => void (hop = 1),
    setOff: () => void (playing = true),
  };
}
