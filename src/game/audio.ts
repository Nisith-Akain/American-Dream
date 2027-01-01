/** All sound is synthesised here with Web Audio: no files, no network. */

export type Sound =
  | 'step'
  | 'door'
  | 'coin'
  | 'spend'
  | 'payday'
  | 'good'
  | 'bad'
  | 'event'
  | 'click'
  | 'ending'
  | 'punch'
  | 'shot'
  | 'siren'
  | 'crash'
  | 'wake';

export type Mood = 'day' | 'night' | 'tense' | 'off';

export interface GameAudio {
  play(sound: Sound): void;
  setMusic(mood: Mood): void;
  /** 0-1; 0 is fully silent. */
  setVolume(volume: number): void;
  /** Call from the first user gesture. */
  unlock(): void;
}

interface Note {
  /** Hz. */
  freq: number;
  /** Seconds after the sound starts. */
  at: number;
  length: number;
  gain: number;
  wave: OscillatorType;
  /** Glide to this pitch over the note. */
  to?: number;
}

const note = (
  freq: number,
  at: number,
  length: number,
  gain: number,
  wave: OscillatorType = 'sine',
  to?: number,
): Note => ({ freq, at, length, gain, wave, to });

const SOUNDS: Record<Sound, Note[]> = {
  step: [note(110, 0, 0.06, 0.12, 'triangle', 70)],
  door: [note(180, 0, 0.12, 0.2, 'triangle', 90), note(95, 0.11, 0.16, 0.22, 'sine', 60)],
  coin: [note(988, 0, 0.08, 0.12, 'square'), note(1319, 0.07, 0.22, 0.12, 'square')],
  spend: [note(660, 0, 0.08, 0.1, 'square'), note(440, 0.07, 0.16, 0.1, 'square')],
  // Coins running up a scale while the sum counts up, then a chord when it stops.
  payday: [
    ...[523, 587, 659, 784, 880, 1047, 1175, 1319].map((freq, i) =>
      note(freq, i * 0.13, 0.09, 0.08, 'square'),
    ),
    note(523, 1.15, 0.7, 0.13, 'triangle'),
    note(659, 1.15, 0.7, 0.12, 'triangle'),
    note(784, 1.15, 0.7, 0.12, 'triangle'),
    note(1047, 1.2, 0.8, 0.1, 'triangle'),
  ],
  good: [
    note(523, 0, 0.14, 0.16, 'triangle'),
    note(659, 0.1, 0.14, 0.16, 'triangle'),
    note(784, 0.2, 0.3, 0.16, 'triangle'),
  ],
  bad: [note(311, 0, 0.2, 0.16, 'triangle'), note(233, 0.17, 0.4, 0.18, 'triangle', 208)],
  event: [note(587, 0, 0.18, 0.15), note(880, 0.14, 0.35, 0.13)],
  click: [note(1200, 0, 0.03, 0.07, 'triangle', 800)],
  punch: [note(160, 0, 0.07, 0.3, 'square', 60), note(90, 0.03, 0.1, 0.25, 'triangle', 45)],
  shot: [note(900, 0, 0.05, 0.22, 'sawtooth', 80), note(140, 0.02, 0.2, 0.3, 'square', 40)],
  siren: [
    note(640, 0, 0.35, 0.07, 'triangle', 900),
    note(900, 0.35, 0.35, 0.07, 'triangle', 640),
    note(640, 0.7, 0.35, 0.07, 'triangle', 900),
  ],
  crash: [note(300, 0, 0.12, 0.25, 'sawtooth', 50), note(80, 0.05, 0.45, 0.35, 'square', 30)],
  wake: [note(880, 0, 0.09, 0.09, 'square'), note(880, 0.16, 0.09, 0.09, 'square')],
  ending: [
    note(262, 0, 1.6, 0.12, 'triangle'),
    note(330, 0.25, 1.4, 0.11, 'triangle'),
    note(392, 0.5, 1.3, 0.11, 'triangle'),
    note(523, 0.85, 1.8, 0.12),
  ],
};

interface Score {
  /** Root of the scale, Hz. */
  root: number;
  /** Semitones above the root. */
  scale: number[];
  /** Semitone offsets of the pad chords, cycled slowly. */
  chords: number[][];
  /** Seconds per bar. */
  bar: number;
  /** Chance of a melody note on each of the bar's four beats. */
  density: number;
  wave: OscillatorType;
}

const SCORES: Record<Exclude<Mood, 'off'>, Score> = {
  day: {
    root: 220,
    scale: [0, 2, 4, 7, 9, 12, 14],
    chords: [
      [0, 4, 7],
      [-3, 0, 4],
      [-7, -3, 0],
      [-5, -1, 2],
    ],
    bar: 4.8,
    density: 0.35,
    wave: 'triangle',
  },
  night: {
    root: 196,
    scale: [0, 3, 5, 7, 10, 12],
    chords: [
      [0, 3, 7],
      [-4, 0, 3],
      [-7, -4, 0],
    ],
    bar: 6.4,
    density: 0.2,
    wave: 'sine',
  },
  tense: {
    root: 174.6,
    scale: [0, 1, 5, 7, 8, 12],
    chords: [
      [0, 5, 7],
      [1, 5, 8],
    ],
    bar: 3.6,
    density: 0.25,
    wave: 'sine',
  },
};

const FADE = 2.5;
/** How far ahead of the clock bars are scheduled, seconds. */
const LOOKAHEAD = 1;
const TICK_MS = 400;

const semitones = (root: number, steps: number): number => root * 2 ** (steps / 12);

interface Track {
  mood: Exclude<Mood, 'off'>;
  out: GainNode;
  next: number;
  bars: number;
}

type ContextClass = new () => AudioContext;

export function createAudio(): GameAudio {
  let context: AudioContext | null = null;
  let master: GainNode | null = null;
  let volume = 0.6;
  let mood: Mood = 'off';
  let track: Track | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;

  /** Runs audio code that must never break the game. */
  const safely = (work: () => void): void => {
    try {
      work();
    } catch {
      // A blocked or broken audio device only means silence.
    }
  };

  function tone(ctx: AudioContext, out: AudioNode, n: Note, start: number, attack: number): void {
    const oscillator = ctx.createOscillator();
    const envelope = ctx.createGain();
    const begin = start + n.at;
    const end = begin + n.length;
    oscillator.type = n.wave;
    oscillator.frequency.setValueAtTime(n.freq, begin);
    if (n.to) oscillator.frequency.exponentialRampToValueAtTime(n.to, end);
    envelope.gain.setValueAtTime(0, begin);
    envelope.gain.linearRampToValueAtTime(n.gain, begin + Math.min(attack, n.length / 2));
    envelope.gain.exponentialRampToValueAtTime(0.0001, end);
    oscillator.connect(envelope);
    envelope.connect(out);
    oscillator.onended = () => {
      oscillator.disconnect();
      envelope.disconnect();
    };
    oscillator.start(begin);
    oscillator.stop(end + 0.02);
  }

  function scheduleBar(ctx: AudioContext, current: Track): void {
    const score = SCORES[current.mood];
    const chord = score.chords[Math.floor(current.bars / 2) % score.chords.length]!;
    for (const step of chord) {
      const pad = note(semitones(score.root / 2, step), 0, score.bar * 1.2, 0.035, 'sine');
      tone(ctx, current.out, pad, current.next, score.bar / 3);
    }
    const beat = score.bar / 4;
    for (let i = 0; i < 4; i += 1) {
      if (Math.random() >= score.density) continue;
      const step = score.scale[Math.floor(Math.random() * score.scale.length)]!;
      const pluck = note(semitones(score.root * 2, step), i * beat, beat * 1.8, 0.03, score.wave);
      tone(ctx, current.out, pluck, current.next, 0.03);
    }
    current.next += score.bar;
    current.bars += 1;
  }

  function stopTimer(): void {
    if (timer !== null) clearInterval(timer);
    timer = null;
  }

  function fadeOut(ctx: AudioContext, old: Track): void {
    const now = ctx.currentTime;
    old.out.gain.cancelScheduledValues(now);
    old.out.gain.setValueAtTime(old.out.gain.value, now);
    old.out.gain.linearRampToValueAtTime(0, now + FADE);
    // A silent source ends after the fade, so the old track is released without a timer.
    const marker = ctx.createOscillator();
    marker.onended = () => {
      old.out.disconnect();
      marker.disconnect();
    };
    marker.start(now);
    marker.stop(now + FADE);
  }

  function tick(): void {
    safely(() => {
      if (!context || !track || context.state !== 'running') return;
      // After a sleeping tab, skip the missed bars instead of playing them all at once.
      if (track.next < context.currentTime) track.next = context.currentTime + 0.05;
      while (track.next < context.currentTime + LOOKAHEAD) scheduleBar(context, track);
    });
  }

  /** Brings the music in line with the chosen mood and volume. */
  function sync(): void {
    safely(() => {
      const ctx = context;
      if (!ctx || !master) return;
      const wanted = volume > 0 ? mood : 'off';
      if (track && track.mood !== wanted) {
        fadeOut(ctx, track);
        track = null;
      }
      if (wanted === 'off') {
        stopTimer();
        return;
      }
      if (!track) {
        const out = ctx.createGain();
        out.gain.setValueAtTime(0, ctx.currentTime);
        out.gain.linearRampToValueAtTime(1, ctx.currentTime + FADE);
        out.connect(master);
        track = { mood: wanted, out, next: ctx.currentTime + 0.05, bars: 0 };
      }
      if (timer === null) timer = setInterval(tick, TICK_MS);
      tick();
    });
  }

  return {
    unlock() {
      safely(() => {
        if (!context) {
          const scope = globalThis as {
            AudioContext?: ContextClass;
            webkitAudioContext?: ContextClass;
          };
          const Context = scope.AudioContext ?? scope.webkitAudioContext;
          if (!Context) return;
          const made = new Context();
          const gain = made.createGain();
          gain.gain.value = volume;
          gain.connect(made.destination);
          context = made;
          master = gain;
        }
        if (context.state === 'suspended') {
          context.resume().then(sync, () => undefined);
        }
      });
      sync();
    },

    play(sound) {
      safely(() => {
        if (!context || !master || volume === 0 || context.state !== 'running') return;
        for (const n of SOUNDS[sound]) tone(context, master, n, context.currentTime, 0.008);
      });
    },

    setMusic(next) {
      mood = next;
      sync();
    },

    setVolume(next) {
      volume = Number.isFinite(next) ? Math.min(1, Math.max(0, next)) : 0;
      safely(() => {
        if (context && master) master.gain.setValueAtTime(volume, context.currentTime);
      });
      sync();
    },
  };
}
