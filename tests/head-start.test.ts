import { describe, expect, it } from 'vitest';
import { liquid } from '../src/sim/core/status.ts';
import { createGame } from '../src/sim/core/newGame.ts';
import { deserialize, serialize } from '../src/sim/core/save.ts';
import { startRun, resumeRun } from '../src/sim/index.ts';
import { giveHeadStart, MOST_START, NO_START, type Start } from '../src/sim/work/headStart.ts';
import { traits } from '../src/ui/headStart.ts';
import { rulesShape } from '../src/net/protocol.ts';
import { loadGameDataFromDisk } from '../tools/loadData.ts';

const data = loadGameDataFromDisk();
const { people, start: usual } = data.balance;
const life = (who?: string, start: Start = NO_START) => {
  const state = createGame(data, { cityId: 'detroit', seed: 'start' });
  giveHeadStart(state, data, who, start);
  return state;
};

describe('who the player is on day one', () => {
  it('changes nothing for whoever asks for nothing', () => {
    const plain = createGame(data, { cityId: 'detroit', seed: 'start' });
    expect(life()).toEqual(plain);
    expect(life('nobody')).toEqual(plain);
    expect(life('somebody who does not exist')).toEqual(plain);
  });
  it.each(people.slice(1).map((one) => [one.id, one] as const))(
    '%s is different, and has a job that exists',
    (id, person) => {
      const state = life(id);
      expect(state.player.skills).toMatchObject(person.skills);
      expect(state.player.items).toEqual(person.items);
      expect(liquid(state)).toBe(0);
      expect(state.player.job).toBeNull();
      const { good, bad } = traits(person, usual);
      expect(good).toContain('state ID');
      expect(good).toMatch(/work|people/);
      // Everybody who is better at something is worse at something else.
      expect(bad).toMatch(/work|people/);
    },
  );
  it('gives everybody a first job they are good enough for, with what it asks', () => {
    for (const person of people) {
      const def = data.jobs.find(({ id }) => id === person.job)!;
      expect(def, person.id).toBeDefined();
      const { player } = life(person.id, { money: 0, job: true });
      expect(player.job).toMatchObject({ id: person.job });
      expect(player.job!.hourlyWage).toBeGreaterThan(0);
      expect(player.items).toEqual(expect.arrayContaining(def.requires.items));
      for (const [skill, least] of Object.entries(def.requires.skills))
        expect(player.skills[skill as 'labor'], `${person.id} ${skill}`).toBeGreaterThanOrEqual(
          least,
        );
    }
  });
  it('puts the money in a bank account, and never more than the most', () => {
    const state = life('cook', { money: 500_000, job: false });
    expect(state.finance).toMatchObject({ hasBank: true, bank: 500_000, cash: 0 });
    expect(state.finance.netWorthHistory).toEqual([{ day: 0, value: 500_000 }]);
    expect(life('cook', { money: 1e15, job: false }).finance.bank).toBe(MOST_START);
    expect(life('cook', { money: -5, job: false }).finance.bank).toBe(0);
  });
  it('can be played and saved, and the first shift worked', () => {
    const state = life('nobody', { money: 100_000, job: true });
    const engine = resumeRun(data, state);
    const now = engine.getState() as typeof state;
    // The day after: Mondays are off.
    now.hour = 24 + 14;
    engine.dispatch({ type: 'work' });
    expect(now.player.activity).toMatchObject({ type: 'work', ref: 'dishwasher' });
    for (let i = 0; i < 9; i++) engine.advance(1);
    expect(liquid(now)).toBeGreaterThan(100_000);
    expect(deserialize(serialize(now))).toEqual(now);
  });
  it('leaves an ordinary run exactly as it was', () => {
    const one = startRun(data, { cityId: 'detroit', seed: 'start' }).getState();
    expect(one.finance.hasBank).toBe(false);
    expect(one.player.items).toEqual([]);
  });
  it('is understood by worlds from before, and refuses nonsense from others', () => {
    expect(rulesShape.parse({ together: true })).toEqual({ together: true });
    const rules = (start: unknown) => rulesShape.safeParse({ together: true, start }).success;
    expect(rules({ money: 500, job: true })).toBe(true);
    for (const money of [-1, 1.5, 1e12, '5', null]) expect(rules({ money, job: true })).toBe(false);
  });
});
