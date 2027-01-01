/** Small pieces shared by several screens. */
import type { NpcDef } from '../data/schemas/index.ts';
import { drawPerson, PLAYER_LOOKS, type Look } from '../game/art.ts';
import { dateLabel, timeLabel } from '../sim/core/clock.ts';
import { formatMoney } from '../sim/core/prices.ts';
import type { ActionOption, NeedId, Resident, SkillId } from '../sim/core/types.ts';
import { h } from './dom.ts';

export const NEED_NAMES: Record<NeedId, string> = {
  food: 'Food',
  sleep: 'Sleep',
  health: 'Health',
  hygiene: 'Clean',
  calm: 'Calm',
};
export const NEED_EFFECTS: Record<NeedId, string> = {
  food: 'Below 20, your health starts to fall.',
  sleep: 'Low sleep makes you worse at work. Below 20, your health falls.',
  health: 'At 0 you wake up in the hospital with a bill. Twice in 30 days ends the run.',
  hygiene: 'Looking rough lowers your odds in interviews.',
  calm: 'Low calm means more mistakes and fewer ways to answer.',
};
export const SKILL_NAMES: Record<SkillId, string> = {
  labor: 'Physical work',
  service: 'Service',
  technical: 'Technical',
  people: 'People',
};
export const when = (hour: number): string => `${dateLabel(hour)}, ${timeLabel(hour)}`;
export const first = (def: NpcDef): string => def.name.split(' ')[0]!;

/** The key that does the same. Left out on touch screens, which have no keys. */
export const keyHint = (key: string): HTMLElement => h('span', { class: 'key-hint' }, ` (${key})`);

export const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/** Where the player stands with someone from the street. */
export function trustWords({ trust, note }: Resident): string {
  const why = {
    helped: 'They remember your kindness.',
    asked: 'They remember you asking for money.',
    stole: 'They remember your hand in their pocket.',
    robbed: 'They remember being robbed by you.',
    fought: 'They remember the fight.',
  };
  const now =
    trust >= 75
      ? 'A friend.'
      : trust >= 60
        ? 'Glad to see you.'
        : trust >= 40
          ? 'You have talked.'
          : trust >= 20
            ? 'Careful around you.'
            : 'Wants nothing to do with you.';
  return note === null ? now : `${now} ${why[note]}`;
}

/** The front-facing sprite, enlarged. Decoration: the name is always written next to it. */
export function portrait(look: Look, scale = 4): HTMLCanvasElement {
  const canvas = h('canvas', { class: 'portrait', width: 16, height: 16, 'aria-hidden': 'true' });
  canvas.style.width = `${16 * scale}px`;
  canvas.style.height = `${16 * scale}px`;
  const sheet = document.createElement('canvas');
  sheet.width = 48;
  sheet.height = 48;
  drawPerson(sheet.getContext('2d')!, 0, 0, look);
  canvas.getContext('2d')!.drawImage(sheet, 0, 0, 16, 16, 0, 0, 16, 16);
  return canvas;
}
export const playerLook = (sprite: number): Look => PLAYER_LOOKS[sprite % PLAYER_LOOKS.length]!;

/** One thing the player can do. Says what it costs, and why not when it is not possible. */
export function actionButton(
  option: ActionOption,
  onPick: (option: ActionOption) => void,
  number: number | null = null,
): HTMLButtonElement {
  const costs: string[] = [];
  if (option.hours >= 48) costs.push(`${Math.round(option.hours / 24)} days`);
  else if (option.hours > 0) costs.push(`${option.hours} hr`);
  if (option.cost > 0) costs.push(formatMoney(option.cost));
  return h(
    'button',
    {
      type: 'button',
      class: 'action',
      // Still focusable when blocked, so keyboard players can read the reason too.
      'aria-disabled': option.enabled ? undefined : 'true',
      'data-key': JSON.stringify(option.action),
      onClick: () => {
        if (option.enabled) onPick(option);
      },
    },
    number === null ? null : h('kbd', { 'aria-hidden': 'true' }, String(number)),
    h('span', { class: 'action-label' }, option.label),
    costs.length > 0 && h('span', { class: 'action-cost' }, costs.join(', ')),
    option.blockedReason
      ? h('span', { class: 'action-note blocked' }, option.blockedReason)
      : option.hint && h('span', { class: 'action-note' }, option.hint),
  );
}

/** A labelled 0-100 bar. The number is always there, so nothing depends on colour. */
export function meter(label: string, value: number, max = 100): HTMLElement {
  const shown = Math.round(value);
  return h(
    'div',
    { class: 'meter' },
    h('span', { class: 'meter-label' }, label),
    h('span', { class: 'meter-track', 'aria-hidden': 'true' }, bar(value / max)),
    h('span', { class: 'meter-value' }, String(shown)),
  );
}
export function bar(share: number): HTMLElement {
  const fill = h('span', { class: 'meter-fill' });
  fill.style.width = `${Math.max(0, Math.min(100, share * 100))}%`;
  return fill;
}
