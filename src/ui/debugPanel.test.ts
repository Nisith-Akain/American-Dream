import { describe, expect, it } from 'vitest';
import { playBot } from '../../tools/bots.ts';
import { loadGameDataFromDisk } from '../../tools/loadData.ts';
import { debugData } from './debugPanel.ts';

const data = loadGameDataFromDisk();
const { state } = playBot(data, 'sensible', Object.keys(data.cities).sort()[0]!, 'debug');

describe('the debug panel', () => {
  it('leaves the game exactly as it found it', () => {
    const before = structuredClone(state);
    debugData(state, data);
    expect(state).toEqual(before);
  });

  it('shows everyone, their top three choices and why', () => {
    const rows = debugData(state, data);
    expect(rows.map((r) => r.name)).toEqual(data.npcs.map((n) => n.name));
    for (const row of rows) {
      expect(row.actions).toHaveLength(3);
      expect(row.actions[0]!.score).toBeGreaterThanOrEqual(row.actions[2]!.score);
      for (const action of row.actions) expect(action.reasons.length).toBeGreaterThan(0);
    }
  });

  it('lists the strongest memories first and names who passed them on', () => {
    const copy = structuredClone(state);
    const [def, teller] = data.npcs;
    const memory = { hour: copy.hour, floor: 0, detail: '' };
    copy.npcs[def!.id]!.memories = [
      { ...memory, kind: 'small', weight: 0.1, source: 'direct', fromNpc: null },
      { ...memory, kind: 'big', weight: -0.9, source: 'gossip', fromNpc: teller!.id },
    ];
    const [first, second] = debugData(copy, data)[0]!.memories;
    expect(first).toMatchObject({ kind: 'big', heardFrom: teller!.name, strength: -0.9 });
    expect(second).toMatchObject({ kind: 'small', heardFrom: null });
  });
});
