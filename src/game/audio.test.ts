import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAudio, type Sound } from './audio.ts';

const SOUNDS: Sound[] = [
  'step',
  'door',
  'coin',
  'spend',
  'good',
  'bad',
  'event',
  'click',
  'ending',
];

let started = 0;

const param = () => ({
  value: 0,
  setValueAtTime: vi.fn(),
  linearRampToValueAtTime: vi.fn(),
  exponentialRampToValueAtTime: vi.fn(),
  cancelScheduledValues: vi.fn(),
});

const node = () => ({ connect: vi.fn(), disconnect: vi.fn() });

class FakeContext {
  currentTime = 0;
  state = 'running';
  destination = {};
  resume = () => Promise.resolve();
  createGain = () => ({ ...node(), gain: param() });
  createOscillator = () => ({
    ...node(),
    type: 'sine',
    frequency: param(),
    onended: null,
    start: () => {
      started += 1;
    },
    stop: vi.fn(),
  });
}

function useAll(audio: ReturnType<typeof createAudio>): void {
  audio.unlock();
  for (const sound of SOUNDS) audio.play(sound);
  audio.setMusic('day');
  audio.setMusic('tense');
  audio.setVolume(0);
  audio.setVolume(Number.NaN);
  audio.setMusic('off');
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  started = 0;
});

describe('without working audio', () => {
  it('is silent and never throws when AudioContext is missing', () => {
    expect(() => useAll(createAudio())).not.toThrow();
  });

  it('never throws when AudioContext is blocked', () => {
    vi.stubGlobal('AudioContext', function blocked() {
      throw new Error('blocked');
    });
    expect(() => useAll(createAudio())).not.toThrow();
  });
});

describe('with audio', () => {
  const setup = () => {
    vi.useFakeTimers();
    vi.stubGlobal('AudioContext', FakeContext);
    const audio = createAudio();
    audio.unlock();
    return audio;
  };

  it('plays every sound', () => {
    const audio = setup();
    for (const sound of SOUNDS) {
      const before = started;
      audio.play(sound);
      expect(started, sound).toBeGreaterThan(before);
    }
  });

  it('runs one timer while music plays and none when it is off', () => {
    const audio = setup();
    expect(vi.getTimerCount()).toBe(0);
    audio.setMusic('day');
    audio.setMusic('night');
    expect(vi.getTimerCount()).toBe(1);
    expect(started).toBeGreaterThan(0);
    audio.setMusic('off');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('stops everything at volume 0 and resumes the mood afterwards', () => {
    const audio = setup();
    audio.setMusic('tense');
    audio.setVolume(0);
    expect(vi.getTimerCount()).toBe(0);
    const before = started;
    audio.play('coin');
    expect(started).toBe(before);
    audio.setVolume(0.5);
    expect(vi.getTimerCount()).toBe(1);
  });

  it('starts music chosen before the first gesture', () => {
    vi.useFakeTimers();
    vi.stubGlobal('AudioContext', FakeContext);
    const audio = createAudio();
    audio.setMusic('day');
    expect(vi.getTimerCount()).toBe(0);
    audio.unlock();
    expect(vi.getTimerCount()).toBe(1);
  });
});
