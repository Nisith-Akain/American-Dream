/** Choosing who to be, and how much of a start to have. */
import type { GameData, Person } from '../data/schemas/index.ts';
import { itemName } from '../sim/needs/needsSystem.ts';
import { MOST_START, type Start } from '../sim/work/headStart.ts';
import { formatMoney } from '../sim/core/prices.ts';
import { SKILL_IDS, type SkillId } from '../sim/core/types.ts';
import { readAmount } from './amount.ts';
import { h } from './dom.ts';
import { capital } from './parts.ts';

const GOOD_AT: Record<SkillId, string> = {
  labor: 'physical work',
  service: 'service work',
  technical: 'technical work',
  people: 'dealing with people',
};

/** What sets somebody apart, read from the numbers so that it is always true. */
export function traits(
  person: Person,
  usual: GameData['balance']['start'],
): { good: string; bad: string } {
  const good = SKILL_IDS.filter((id) => (person.skills[id] ?? 0) >= usual.skills[id]! + 15);
  const bad = SKILL_IDS.filter(
    (id) => (person.skills[id] ?? usual.skills[id]!) < usual.skills[id]!,
  );
  const list = (parts: (string | false)[]): string =>
    capital(parts.filter((part) => part !== false).join(', '));
  return {
    good: list([
      ...good.map((id) => GOOD_AT[id]),
      (person.fighting ?? 0) >= 25 && 'can fight',
      (person.reputation ?? 50) >= 60 && 'well liked',
      (person.credit ?? usual.credit) >= 660 && 'good credit',
      ...person.items.map(itemName),
    ]),
    bad: list([
      ...bad.map((id) => GOOD_AT[id]),
      (person.needs.health ?? usual.needs.health!) < usual.needs.health! && 'weaker health',
      (person.credit ?? usual.credit) < usual.credit && 'poor credit',
    ]),
  };
}

export function peopleField(
  data: GameData,
  chosen: string,
  onPick: (id: string) => void,
): HTMLElement {
  const { people, start } = data.balance;
  const line = (kind: string, text: string): HTMLElement | false =>
    text !== '' &&
    h('span', { class: kind }, h('i', { class: 'visually-hidden' }, `${capital(kind)}: `), text);
  return h(
    'fieldset',
    { class: 'setup-people' },
    h('legend', { class: 'visually-hidden' }, 'Who are you?'),
    h('p', { 'aria-hidden': 'true' }, 'Who are you?'),
    ...people.map((person) => {
      const { good, bad } = traits(person, start);
      return h(
        'label',
        null,
        h('input', {
          ...{ type: 'radio', name: 'who', value: person.id, checked: person.id === chosen },
          onChange: () => onPick(person.id),
        }),
        h('b', null, person.name),
        good === '' && bad === '' && h('span', null, 'No strengths, no debts.'),
        line('good', good),
        line('bad', bad),
      );
    }),
  );
}

export interface StartFields {
  el: HTMLElement;
  /** Shows what somebody else set, unless the player is typing here. */
  set(start: Start): void;
}
/** A sum of money and a first job. Reports only what makes sense. */
export function startFields(
  legend: string,
  note: string,
  first: Start,
  onChange: (start: Start) => void,
): StartFields {
  let now = { ...first };
  const shown = (money: number): string => (money > 0 ? formatMoney(money) : '');
  const money = h('input', {
    ...{ type: 'text', inputmode: 'decimal', autocomplete: 'off', placeholder: '$0' },
    ...{ value: shown(first.money), 'aria-label': `${legend}: money` },
    onInput: () => {
      const text = money.value.trim();
      const sum = /^\$?0*(\.0*)?$/.test(text) ? 0 : readAmount(text);
      const wrong = sum === null || sum > MOST_START;
      money.setCustomValidity(wrong ? 'A sum like $500, up to $1,000,000.' : '');
      money.setAttribute('aria-invalid', String(wrong));
      if (!wrong) onChange((now = { ...now, money: sum }));
    },
  });
  const job = h('input', {
    ...{ type: 'checkbox', checked: first.job },
    onChange: () => onChange((now = { ...now, job: job.checked })),
  });
  const el = h(
    'fieldset',
    { class: 'start-with' },
    h('legend', null, legend),
    h('label', { class: 'field' }, h('span', null, 'Money'), money),
    h('label', { class: 'field check' }, job, 'A first job'),
    h('p', { class: 'panel-note' }, note),
  );
  return {
    el,
    set(start) {
      now = { ...start };
      job.checked = start.job;
      if (document.activeElement !== money) money.value = shown(start.money);
    },
  };
}
