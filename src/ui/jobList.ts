/** Finding work: what the player can get now first, then what is one step away, then the rest. */
import { nearest, placeName, type Cell } from '../game/map.ts';
import { formatMoney } from '../sim/core/prices.ts';
import { hasAddress } from '../sim/core/status.ts';
import type { GameState, PlaceId } from '../sim/core/types.ts';
import { SKILL_IDS } from '../sim/core/types.ts';
import { itemName } from '../sim/needs/needsSystem.ts';
import {
  gigPay,
  jobProspects,
  startingWage,
  type Prospect,
  interviewWins,
} from '../sim/work/workSystem.ts';
import { h } from './dom.ts';
import { blocksAway, farWords } from './find.ts';
import { capital, SKILL_NAMES } from './parts.ts';
import type { Session } from './session.ts';

interface Need {
  text: string;
  met: boolean;
}
/** Everything a job asks for, and whether the player has it. */
export function needsOf(state: GameState, { requires, track }: Prospect['job']): Need[] {
  const { player } = state;
  const list: Need[] = requires.items.map((item) => ({
    text: capital(itemName(item)),
    met: player.items.includes(item),
  }));
  if (requires.address) list.push({ text: 'An address', met: hasAddress(state) });
  for (const skill of SKILL_IDS) {
    const wanted = requires.skills[skill];
    if (wanted === undefined) continue;
    const have = Math.floor(player.skills[skill]);
    const met = player.skills[skill] >= wanted;
    list.push({
      text: `${SKILL_NAMES[skill]} ${wanted}${met ? '' : ` (you have ${have})`}`,
      met,
    });
  }
  if (requires.trackDays > 0) {
    const done = player.experience[track] ?? 0;
    const met = done >= requires.trackDays;
    const have = met ? '' : ` (you have ${done})`;
    list.push({ text: `${requires.trackDays} days of ${track} work${have}`, met });
  }
  return list;
}
const clock = (hour: number): string => `${hour % 12 || 12} ${hour % 24 < 12 ? 'am' : 'pm'}`;
const needTag = (need: Need): HTMLElement =>
  h(
    'span',
    { class: `job-need ${need.met ? 'met' : 'missing'}` },
    h('span', { class: 'visually-hidden' }, need.met ? 'You have: ' : 'Missing: '),
    need.text,
  );
const FIRST = 6;

export function jobList(session: Session, from: Cell, go: (place: PlaceId) => void): HTMLElement {
  const state = session.state as GameState;
  const { ctx, data } = session;
  const far = (place: PlaceId): string => farWords(blocksAway(from, nearest(place, from).door));
  const all = jobProspects(state, ctx)
    .map((one) => {
      const needs = needsOf(state, one.job);
      const missing = needs.filter((need) => !need.met).length;
      return { ...one, needs, missing, wage: startingWage(state, ctx, one.job) };
    })
    .sort((a, b) => b.wage - a.wage);

  const card = ({ job, wage, needs, odds, blocked }: (typeof all)[number]): HTMLElement =>
    h(
      'button',
      { type: 'button', class: 'action job', onClick: () => go(job.place) },
      h('span', { class: 'action-label' }, job.title),
      h('span', { class: 'action-cost' }, `${formatMoney(wage)}/hr`),
      h(
        'span',
        { class: 'action-note' },
        `${job.employer}, ${placeName(job.place).toLowerCase()}, ${far(job.place)}. ${job.days.length} days a week, from ${clock(job.startHour)}, ${job.hours} hours.`,
      ),
      h(
        'span',
        { class: 'job-needs' },
        ...(needs.length === 0
          ? [h('span', { class: 'job-need met' }, 'Asks for nothing')]
          : needs.map(needTag)),
      ),
      blocked === null
        ? h('span', { class: 'job-odds' }, `Win ${interviewWins(odds)} of 3 in the interview`)
        : needs.every((need) => need.met) && h('span', { class: 'action-note blocked' }, blocked),
    );
  /** The best few, and a button for the others. */
  const section = (title: string, note: string, jobs: typeof all): HTMLElement | null => {
    if (jobs.length === 0) return null;
    const rest = jobs.slice(FIRST);
    const more = h(
      'button',
      {
        type: 'button',
        class: 'secondary',
        onClick: () => more.replaceWith(...rest.map(card)),
      },
      `Show ${rest.length} more`,
    );
    return h(
      'div',
      { class: 'action-group' },
      h('h3', null, title),
      note !== '' && h('p', { class: 'panel-note' }, note),
      ...jobs.slice(0, FIRST).map(card),
      rest.length > 0 && more,
    );
  };
  const ready = all.filter((one) => one.blocked === null);
  const others = all.filter((one) => one.blocked !== null);
  const almost = others.filter((one) => one.missing <= 1);
  const later = others.filter((one) => one.missing > 1);
  // The nearest first: it is work for today, and walking there is part of the day.
  const gigs = data.gigs
    .filter((gig) => !gig.car || state.player.car !== null)
    .map((gig) => ({ gig, away: blocksAway(from, nearest(gig.place, from).door) }))
    .sort((a, b) => a.away - b.away)
    .map(({ gig }) => gig);
  const gigCard = (gig: (typeof gigs)[number]): HTMLElement =>
    h(
      'button',
      { type: 'button', class: 'action', onClick: () => go(gig.place) },
      h('span', { class: 'action-label' }, gig.title),
      h('span', { class: 'action-cost' }, `about ${formatMoney(gigPay(state, ctx, gig))}`),
      h(
        'span',
        { class: 'action-note' },
        `${placeName(gig.place)}, ${far(gig.place)}. ${gig.hours} hours. ${gig.hint}`,
      ),
      h(
        'span',
        { class: 'job-needs' },
        h(
          'span',
          { class: 'job-need' },
          `Start between ${clock(gig.from)} and ${clock(gig.to)}${gig.weekends ? '' : ', weekdays'}`,
        ),
        ...gig.items.map((item) =>
          needTag({ text: capital(itemName(item)), met: state.player.items.includes(item) }),
        ),
      ),
    );
  const moreGigs = h(
    'button',
    {
      type: 'button',
      class: 'secondary',
      onClick: () => moreGigs.replaceWith(...gigs.slice(FIRST).map(gigCard)),
    },
    `Show ${gigs.length - FIRST} more`,
  );
  const gigList = h(
    'details',
    { class: 'listing', open: ready.length === 0 },
    h('summary', null, `Paid the same day (${gigs.length})`),
    h(
      'div',
      { class: 'action-group' },
      ...gigs.slice(0, FIRST).map(gigCard),
      gigs.length > FIRST && moreGigs,
    ),
  );
  return h(
    'div',
    { class: 'screen' },
    h('p', null, 'Pick one to go there. Then ask at the counter.'),
    section('Jobs you can apply for now', '', ready) ??
      h(
        'div',
        { class: 'action-group' },
        h('h3', null, 'Jobs you can apply for now'),
        h(
          'p',
          { class: 'panel-note' },
          'None yet. Work paid the same day asks for less, and pays for what is missing.',
        ),
      ),
    gigList,
    section('One step away', 'Only one thing is missing.', almost),
    later.length > 0 &&
      h(
        'details',
        { class: 'listing' },
        h('summary', null, `Jobs to work towards (${later.length})`),
        h(
          'p',
          { class: 'panel-note' },
          'Skills grow by working, and by studying at the library (9 am to 8 pm, once a day).',
        ),
        h('div', { class: 'action-group' }, ...later.map(card)),
      ),
  );
}
