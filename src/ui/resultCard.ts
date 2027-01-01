import { PALETTE } from '../game/palette.ts';
import { formatMoney } from '../sim/core/prices.ts';
import { drawPixelText, pixelWidth } from './pixelText.ts';

export interface CardData {
  /** Ending title, e.g. "Paycheck to Paycheck". */
  title: string;
  dayCount: number;
  cityName: string;
  playerName: string;
  /** Cents. */
  netWorth: number;
  /** Values are cents. */
  history: { day: number; value: number }[];
  definingMoment: string;
  seed: string;
}

export const CARD_WIDTH = 1200;
export const CARD_HEIGHT = 630;

const FONT = '"Franklin Gothic Medium", "Libre Franklin", "Helvetica Neue", Arial, sans-serif';

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

const MARGIN = 64;
const INNER = CARD_WIDTH - MARGIN * 2;

/** Every region of the card. None of them overlap. */
export const LAYOUT = {
  header: { x: MARGIN, y: 32, width: INNER, height: 42 },
  title: { x: MARGIN, y: 100, width: 760, height: 176 },
  stamp: { x: 856, y: 100, width: 280, height: 160 },
  worthLabel: { x: MARGIN, y: 290, width: 500, height: 30 },
  worth: { x: MARGIN, y: 322, width: 500, height: 106 },
  chartLabel: { x: 620, y: 290, width: 516, height: 30 },
  chart: { x: 620, y: 326, width: 516, height: 102 },
  quote: { x: MARGIN, y: 440, width: INNER, height: 96 },
  footer: { x: MARGIN, y: 552, width: INNER, height: 34 },
} satisfies Record<string, Box>;

export function headline(data: CardData): string {
  return `Day ${data.dayCount}. ${data.title} in ${data.cityName}. Net worth: ${formatMoney(data.netWorth)}.`;
}

export function shareText(data: CardData, link: string): string {
  const moment = data.definingMoment.trim();
  return [headline(data), ...(moment ? [`"${moment}"`] : []), `Play the same seed: ${link}`].join(
    '\n',
  );
}

/** Width in pixels of `text` set at `size`. */
export type Measure = (text: string, size: number) => number;

export interface Fitted {
  size: number;
  lines: string[];
  lineHeight: number;
}

/** Greedy word wrap. Words wider than the line are split between characters. */
export function wrap(text: string, size: number, width: number, measure: Measure): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const joined = line ? `${line} ${word}` : word;
    if (measure(joined, size) <= width) {
      line = joined;
      continue;
    }
    if (line) lines.push(line);
    line = '';
    for (const char of word) {
      if (line && measure(line + char, size) > width) {
        lines.push(line);
        line = '';
      }
      line += char;
    }
  }
  if (line) lines.push(line);
  return lines;
}

/** The same number of lines, wrapped as evenly as possible, so no word is left on its own. */
function balance(text: string, size: number, width: number, measure: Measure): string[] {
  let lines = wrap(text, size, width, measure);
  for (let narrower = width - 10; narrower > width / 2; narrower -= 10) {
    const next = wrap(text, size, narrower, measure);
    if (next.length !== lines.length || next.join(' ') !== lines.join(' ')) break;
    lines = next;
  }
  return lines;
}

export interface FitOptions {
  maxLines: number;
  maxSize: number;
  minSize: number;
  /** Line height as a multiple of the size. */
  leading: number;
}

/** The largest size at which the text fits the box. At the smallest size it is cut with "…". */
export function fitText(text: string, box: Box, options: FitOptions, measure: Measure): Fitted {
  const { maxLines, maxSize, minSize, leading } = options;
  for (let size = maxSize; size >= minSize; size -= 2) {
    const lines = wrap(text, size, box.width, measure);
    // A word split in half reads badly, so keep shrinking while that is still possible.
    const split = lines.join(' ') !== text.split(/\s+/).filter(Boolean).join(' ');
    if (
      lines.length <= maxLines &&
      lines.length * size * leading <= box.height &&
      (!split || size - 2 < minSize)
    ) {
      return { size, lines: balance(text, size, box.width, measure), lineHeight: size * leading };
    }
  }
  const room = Math.max(1, Math.min(maxLines, Math.floor(box.height / (minSize * leading))));
  const all = wrap(text, minSize, box.width, measure);
  const lines = all.slice(0, room);
  if (all.length > room) {
    let last = lines[room - 1]!;
    while (last && measure(`${last}…`, minSize) > box.width) last = last.slice(0, -1);
    lines[room - 1] = `${last.trimEnd()}…`;
  }
  return { size: minSize, lines, lineHeight: minSize * leading };
}

export interface Chart {
  points: { x: number; y: number }[];
  zeroY: number;
}

/** Places the net-worth history in a box. Zero is always inside the box. */
export function chartGeometry(history: CardData['history'], box: Box): Chart {
  const values = history.map((point) => point.value);
  let low = Math.min(0, ...values);
  let high = Math.max(0, ...values);
  if (high === low) {
    high = 1;
    low = -1;
  }
  const yOf = (value: number): number => box.y + ((high - value) / (high - low)) * box.height;
  const first = history[0]?.day ?? 0;
  const span = (history[history.length - 1]?.day ?? 0) - first;
  const points = history.map((point) => ({
    x: span > 0 ? box.x + ((point.day - first) / span) * box.width : box.x + box.width / 2,
    y: yOf(point.value),
  }));
  return { points, zeroY: yOf(0) };
}

function canvasMeasure(
  context: CanvasRenderingContext2D,
  weight: number,
  style = 'normal',
): Measure {
  return (text, size) => {
    context.font = `${style} ${weight} ${size}px ${FONT}`;
    return context.measureText(text).width;
  };
}

interface TextStyle extends FitOptions {
  weight: number;
  color: string;
  style?: string;
}

/** Fits text to a box and draws it, vertically centred. */
function drawText(
  context: CanvasRenderingContext2D,
  text: string,
  box: Box,
  look: TextStyle,
): void {
  const fitted = fitText(text, box, look, canvasMeasure(context, look.weight, look.style));
  context.font = `${look.style ?? 'normal'} ${look.weight} ${fitted.size}px ${FONT}`;
  context.fillStyle = look.color;
  context.textAlign = 'left';
  context.textBaseline = 'middle';
  const top = box.y + (box.height - fitted.lines.length * fitted.lineHeight) / 2;
  fitted.lines.forEach((line, index) => {
    context.fillText(line, box.x, top + (index + 0.5) * fitted.lineHeight);
  });
}

/** A three-part form: the white copy on top, the canary and pink copies showing beneath it. */
function drawForm(context: CanvasRenderingContext2D): void {
  const copies = [PALETTE.pink, PALETTE.canary, PALETTE.sheet];
  context.fillStyle = PALETTE.ink;
  context.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);
  copies.forEach((color, index) => {
    const edge = index * 14;
    context.fillStyle = PALETTE.ink;
    context.fillRect(0, 0, CARD_WIDTH - edge, CARD_HEIGHT - edge);
    context.fillStyle = color;
    context.fillRect(0, 0, CARD_WIDTH - edge - 3, CARD_HEIGHT - edge - 3);
  });
  const right = CARD_WIDTH - 31;
  context.fillStyle = PALETTE.canary;
  context.fillRect(0, 0, right, 84);
  context.fillStyle = PALETTE.carbon;
  context.fillRect(0, 84, right, 5);
  const { x, y } = LAYOUT.header;
  drawPixelText(context, 'AMERICAN DREAM', x, y - 9, 6, PALETTE.ink);
  const label = 'DAY ONE';
  drawPixelText(context, label, x + INNER - pixelWidth(label) * 4, y + 5, 4, PALETTE.carbon);
}

/** The office stamp: where, and how far they got. */
function drawStamp(context: CanvasRenderingContext2D, data: CardData): void {
  const { x, y, width, height } = LAYOUT.stamp;
  context.save();
  context.translate(x + width / 2, y + height / 2);
  context.rotate(-0.07);
  context.strokeStyle = PALETTE.red;
  context.lineWidth = 6;
  context.strokeRect(-width / 2 + 14, -height / 2 + 16, width - 28, height - 32);
  context.lineWidth = 2;
  context.strokeRect(-width / 2 + 23, -height / 2 + 25, width - 46, height - 50);
  const measure = canvasMeasure(context, 700);
  const lines = [`DAY ${data.dayCount}`, data.cityName.toLocaleUpperCase('en-US')];
  context.fillStyle = PALETTE.red;
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  lines.forEach((line, index) => {
    const room = { x: 0, y: 0, width: width - 64, height: 50 };
    const fitted = fitText(
      line,
      room,
      { maxLines: 1, maxSize: index === 0 ? 50 : 32, minSize: 14, leading: 1 },
      measure,
    );
    context.font = `normal 700 ${fitted.size}px ${FONT}`;
    context.fillText(fitted.lines[0] ?? '', 0, index === 0 ? -18 : 28);
  });
  context.restore();
}

function drawChart(context: CanvasRenderingContext2D, data: CardData): void {
  // One value (or none) is drawn as a level line, not a lone dot.
  const only = data.history[0] ?? { day: data.dayCount, value: data.netWorth };
  const history =
    data.history.length > 1 ? data.history : [only, { day: only.day + 1, value: only.value }];
  const box = LAYOUT.chart;
  // Room on the left for the "$0" label.
  const plot = { x: box.x + 36, y: box.y + 6, width: box.width - 44, height: box.height - 12 };
  const { points, zeroY } = chartGeometry(history, plot);

  context.strokeStyle = PALETTE.steel;
  context.lineWidth = 2;
  context.setLineDash([6, 6]);
  context.beginPath();
  context.moveTo(plot.x, zeroY);
  context.lineTo(plot.x + plot.width, zeroY);
  context.stroke();
  context.setLineDash([]);
  context.fillStyle = PALETTE.steel;
  context.font = `normal 600 20px ${FONT}`;
  context.textAlign = 'left';
  context.textBaseline = 'middle';
  context.fillText('$0', box.x, zeroY);

  const end = points[points.length - 1]!;
  context.strokeStyle = PALETTE.carbon;
  context.lineWidth = 5;
  context.lineJoin = 'round';
  context.lineCap = 'round';
  context.beginPath();
  points.forEach((point, index) => {
    if (index === 0) context.moveTo(point.x, point.y);
    else context.lineTo(point.x, point.y);
  });
  context.stroke();
  context.fillStyle = data.netWorth < 0 ? PALETTE.red : PALETTE.moss;
  context.beginPath();
  context.arc(end.x, end.y, 8, 0, Math.PI * 2);
  context.fill();
}

/** Sizes the canvas to 1200×630 and draws the card. */
export function drawCard(canvas: HTMLCanvasElement, data: CardData): void {
  canvas.width = CARD_WIDTH;
  canvas.height = CARD_HEIGHT;
  const context = canvas.getContext('2d');
  if (!context) return;

  drawForm(context);
  drawStamp(context, data);
  const small = { maxLines: 1, maxSize: 24, minSize: 14, leading: 1.2, weight: 600 };

  drawText(context, data.title, LAYOUT.title, {
    maxLines: 2,
    maxSize: 128,
    minSize: 40,
    leading: 1.02,
    weight: 700,
    color: PALETTE.ink,
  });

  drawText(context, 'Net worth', LAYOUT.worthLabel, { ...small, color: PALETTE.carbon });
  drawText(context, formatMoney(data.netWorth), LAYOUT.worth, {
    maxLines: 1,
    maxSize: 100,
    minSize: 36,
    leading: 1.1,
    weight: 700,
    color: data.netWorth < 0 ? PALETTE.brick : PALETTE.moss,
  });

  drawText(
    context,
    `Over ${data.dayCount} ${data.dayCount === 1 ? 'day' : 'days'}`,
    LAYOUT.chartLabel,
    {
      ...small,
      color: PALETTE.carbon,
    },
  );
  drawChart(context, data);

  const moment = data.definingMoment.trim();
  if (moment) {
    const quote = LAYOUT.quote;
    context.fillStyle = PALETTE.canary;
    context.fillRect(quote.x, quote.y, quote.width, quote.height);
    drawText(
      context,
      `“${moment}”`,
      { x: quote.x + 24, y: quote.y + 8, width: quote.width - 48, height: quote.height - 16 },
      {
        maxLines: 3,
        maxSize: 40,
        minSize: 22,
        leading: 1.2,
        weight: 500,
        color: PALETTE.ink,
      },
    );
  }

  const who = data.playerName.trim() ? `Issued to ${data.playerName.trim()}` : '';
  const footer = LAYOUT.footer;
  drawText(context, who, { ...footer, width: 660 }, { ...small, color: PALETTE.steel });
  // The seed sits against the right edge.
  const seedBox = { ...footer, x: footer.x + 700, width: footer.width - 700 };
  const seed = fitText(`Seed ${data.seed}`, seedBox, small, canvasMeasure(context, 600));
  context.font = `normal 600 ${seed.size}px ${FONT}`;
  context.fillStyle = PALETTE.steel;
  context.textAlign = 'right';
  context.textBaseline = 'middle';
  context.fillText(seed.lines[0] ?? '', footer.x + footer.width, footer.y + footer.height / 2);
}

/** The card as a PNG, drawn on a canvas that is never attached to the page. */
export function cardBlob(data: CardData): Promise<Blob> {
  const canvas = document.createElement('canvas');
  drawCard(canvas, data);
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Could not make the card image.'));
    }, 'image/png');
  });
}
