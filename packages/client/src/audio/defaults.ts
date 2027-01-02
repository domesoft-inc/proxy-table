// The built-in sounds, computed with the same workbench as the soundboard (store/sound): layered,
// in stereo and put in a room, so nothing needs to be downloaded or chosen. Each is built from a
// hit you feel (a low thump), the thing itself (card, coin, steel, flame) and a tail.
import { drive, env, filter, gainCurve, Mix, modal, noise, osc, path, RATE, sum } from '../store/sound/dsp.js';
import * as F from '../store/sound/foley.js';
import type { SlotId } from './slots.js';

interface Design {
  /** How loud it sits in the mix, 0 to 1: alerts above actions, actions above small ticks. */
  level: number;
  /** The room: size and how much of it. */
  room: [number, number];
  build: (m: Mix) => void;
}

/** A card moving through the air: paper hiss sweeping from one pitch to another. */
const swipe = (m: Mix, at: number, long: number, from: number, to: number, gain: number, pan = 0): void => {
  m.add(gainCurve(filter(noise(long, 'white', Math.round(from)), 'band', path([0, from], [long, to]), 1.2), path([0, 0], [long * 0.6, 1], [long, 0])), at, gain, pan);
};
/** A card slapped on the felt. */
const slap = (m: Mix, at: number, gain = 1): void => {
  m.add(env(filter(noise(0.035, 'white', 301), 'band', 2300, 0.8), 0.0004, 6), at, gain);
  F.thud(m, at, gain * 0.9, 85);
};
/** A sound that swells up into a hit. */
const swell = (m: Mix, at: number, long: number, gain: number, seed = 311): void => {
  m.add(gainCurve(filter(noise(long, 'pink', seed), 'band', path([0, 250], [long, 4200]), 2), path([0, 0], [long * 0.96, 1], [long, 0])), at, gain);
};
const sparkle = (m: Mix, at: number, notes: readonly number[], gain: number, gap = 0.05, ring = 1.2): void => {
  notes.forEach((n, i) => F.chime(m, at + i * gap, n, gain, ring, i % 2 ? 0.55 : -0.55));
};

const DESIGNS: Record<SlotId, Design> = {
  // ---- turns and alerts
  yourTurn: {
    level: 0.95,
    room: [0.75, 0.3],
    build: (m) => {
      F.taiko(m, 0, 0.9, 62);
      F.taiko(m, 0.16, 1, 55);
      for (const [n, at, long] of [[55, 0.16, 0.16], [60, 0.34, 0.16], [67, 0.52, 0.85]] as const) {
        F.brass(m, at, n, long, 0.55, -0.3);
        F.brass(m, at + 0.006, n + 7, long, 0.3, 0.3);
        F.brass(m, at, n - 12, long, 0.35);
      }
      F.boom(m, 0.52, 0.9, 46, 1.1);
      F.cymbal(m, 0.52, 0.4);
    },
  },
  turnEnd: {
    level: 0.6,
    room: [0.8, 0.35],
    build: (m) => {
      F.bell(m, 0, 196, 0.8, 1.6);
      F.boom(m, 0, 0.55, 48, 0.8);
      swipe(m, 0, 0.4, 3200, 500, 0.4);
    },
  },
  needsYou: {
    level: 0.75,
    room: [0.8, 0.38],
    build: (m) => {
      F.bell(m, 0, 660, 0.8, 1.4);
      F.bell(m, 0.22, 988, 0.8, 1.6);
      F.thud(m, 0, 0.5, 110);
      F.thud(m, 0.22, 0.65, 120);
    },
  },
  // Someone rang your bell: a struck bell, twice, high enough to cut through.
  ding: {
    level: 0.85,
    room: [0.75, 0.35],
    build: (m) => {
      F.bell(m, 0, 1568, 0.9, 1.5);
      F.bell(m, 0.18, 2093, 0.8, 1.6);
      F.thud(m, 0, 0.4, 140);
    },
  },
  // A card was pinged: two light, rising notes, so that it is not taken for the bell.
  ping: {
    level: 0.7,
    room: [0.6, 0.3],
    build: (m) => {
      F.bell(m, 0, 1319, 0.7, 0.7);
      F.bell(m, 0.11, 1976, 0.8, 0.9);
    },
  },
  attacked: {
    level: 1,
    room: [0.7, 0.28],
    build: (m) => {
      F.taiko(m, 0, 1, 80);
      F.taiko(m, 0.13, 0.9, 80);
      F.taiko(m, 0.3, 1.2, 58);
      for (const at of [0.3, 0.52]) {
        F.brass(m, at, 43, 0.2, 0.8, -0.2);
        F.brass(m, at, 49, 0.2, 0.55, 0.2);
      }
      F.iron(m, 0.3, 430, 0.7, 0.9);
      F.boom(m, 0.3, 1, 44, 1);
    },
  },
  damage: {
    level: 1,
    room: [0.55, 0.22],
    build: (m) => {
      m.add(env(drive(filter(noise(0.2, 'white', 321), 'band', path([0, 2600], [0.2, 400]), 0.8), 3), 0.001, 5), 0, 1.1);
      F.boom(m, 0, 1.3, 44, 1);
      m.add(env(drive(osc(0.45, path([0, 210], [0.45, 45]), 'saw'), 2.5), 0.002, 3), 0, 0.55);
      F.debris(m, 0.03, 0.4, 26, 700, 5000, 0.3, 322);
    },
  },
  combat: {
    level: 0.9,
    room: [0.6, 0.25],
    build: (m) => {
      swipe(m, 0, 0.14, 800, 4000, 0.6, -0.4);
      F.iron(m, 0.13, 640, 0.9, 0.8);
      F.anvil(m, 0.135, 0.35);
      F.boom(m, 0.13, 1.1, 50, 0.8);
      F.debris(m, 0.15, 0.3, 20, 2000, 8000, 0.25, 323);
    },
  },
  lifeGain: {
    level: 0.75,
    room: [0.85, 0.42],
    build: (m) => {
      swell(m, 0, 0.3, 0.35);
      for (const n of [60, 64, 67, 72]) F.choir(m, 0.18, n, 1.1, 0.4);
      sparkle(m, 0.2, [72, 76, 79, 84, 88], 0.5, 0.07);
      F.boom(m, 0.2, 0.45, 60, 0.8);
    },
  },
  phase: {
    level: 0.45,
    room: [0.6, 0.3],
    build: (m) => {
      swipe(m, 0, 0.18, 500, 2400, 0.55);
      F.taiko(m, 0.14, 0.7, 75);
      F.chime(m, 0.14, 67, 0.35, 0.7);
    },
  },

  // ---- cards
  destroyed: {
    level: 0.9,
    room: [0.7, 0.3],
    build: (m) => {
      F.boom(m, 0, 1.3, 40, 1.3);
      m.add(env(drive(filter(noise(0.8, 'brown', 331), 'low', path([0, 2800], [0.8, 110])), 2.8), 0.001, 4), 0, 1);
      F.glass(m, 0.02, 0.45);
      F.debris(m, 0.08, 0.8, 60, 300, 4500, 0.3, 332);
      m.add(env(drive(osc(0.7, path([0, 150], [0.7, 34]), 'saw'), 2), 0.004, 3), 0.02, 0.4);
    },
  },
  exiled: {
    level: 0.8,
    room: [0.95, 0.5],
    build: (m) => {
      swell(m, 0, 0.34, 0.9, 341);
      F.boom(m, 0.34, 0.8, 38, 1.2);
      m.add(env(sum(osc(1.1, path([0, 1500], [1.1, 90])), [osc(1.1, path([0, 1513], [1.1, 94])), 0.8]), 0.01, 3), 0.34, 0.35);
      for (const n of [61, 68]) F.choir(m, 0.34, n, 0.9, 0.3, 'u');
      sparkle(m, 0.36, [96, 91, 85, 80], 0.3, 0.09, 0.8);
    },
  },
  planeswalker: {
    level: 0.95,
    room: [0.9, 0.4],
    build: (m) => {
      swell(m, 0, 0.36, 0.7);
      F.boom(m, 0.36, 1.2, 40, 1.4);
      for (const n of [43, 55, 62, 67]) F.strings(m, 0.36, n, 1.3, 0.45);
      for (const n of [67, 71, 74]) F.choir(m, 0.36, n, 1.3, 0.35);
      F.cymbal(m, 0.36, 0.5);
      sparkle(m, 0.45, [86, 91, 95, 98], 0.35, 0.08);
    },
  },
  creature: {
    level: 0.85,
    room: [0.65, 0.28],
    build: (m) => {
      slap(m, 0, 0.8);
      F.boom(m, 0.02, 1.1, 52, 0.8);
      F.roar(m, 0.06, 0.75, 85, 0.75, 351);
    },
  },
  instant: {
    level: 0.85,
    room: [0.6, 0.3],
    build: (m) => {
      swipe(m, 0, 0.1, 900, 7000, 0.7);
      m.add(env(drive(filter(noise(0.35, 'white', 361), 'high', 1800), 3), 0.001, 7), 0.09, 0.85);
      m.add(env(drive(osc(0.3, path([0, 2600], [0.3, 120]), 'square'), 1.5), 0.001, 5), 0.09, 0.35);
      F.boom(m, 0.09, 1, 58, 0.7);
      F.debris(m, 0.1, 0.35, 24, 3000, 9000, 0.3, 362);
    },
  },
  sorcery: {
    level: 0.9,
    room: [0.8, 0.35],
    build: (m) => {
      m.add(gainCurve(filter(noise(0.42, 'pink', 371), 'band', path([0, 200], [0.4, 3000]), 1.5), path([0, 0], [0.38, 1], [0.42, 0])), 0, 1.1);
      F.taiko(m, 0.4, 1.1, 60);
      F.boom(m, 0.4, 1.2, 42, 1.2);
      m.add(env(drive(filter(noise(0.8, 'brown', 372), 'low', path([0, 3500], [0.8, 200])), 2.5), 0.002, 4), 0.4, 0.8);
      for (const n of [50, 57, 62]) F.choir(m, 0.4, n, 0.9, 0.3, 'o');
    },
  },
  artifact: {
    level: 0.75,
    room: [0.65, 0.3],
    build: (m) => {
      [0, 0.06, 0.11].forEach((at, i) => F.iron(m, at, 1500 + i * 260, 0.35, 0.18));
      F.anvil(m, 0.18, 0.9);
      F.boom(m, 0.18, 0.7, 62, 0.6);
    },
  },
  enchantment: {
    level: 0.7,
    room: [0.9, 0.45],
    build: (m) => {
      swell(m, 0, 0.26, 0.4);
      for (const n of [62, 69, 74]) F.choir(m, 0.16, n, 1, 0.32);
      sparkle(m, 0.2, [81, 86, 88, 93, 98], 0.45, 0.055);
      F.boom(m, 0.2, 0.5, 66, 0.7);
    },
  },
  battle: {
    level: 0.85,
    room: [0.7, 0.3],
    build: (m) => {
      F.brass(m, 0, 50, 0.14, 0.6);
      F.brass(m, 0.15, 57, 0.55, 0.7);
      F.snare(m, 0, 0.6);
      F.taiko(m, 0.15, 1.1, 65);
      F.iron(m, 0.15, 380, 0.6, 0.8);
    },
  },
  land: {
    level: 0.8,
    room: [0.55, 0.24],
    build: (m) => {
      swipe(m, 0, 0.09, 3000, 900, 0.3);
      slap(m, 0.08, 0.9);
      F.boom(m, 0.08, 1.2, 46, 0.9);
      m.add(env(filter(noise(0.7, 'brown', 381), 'low', 260), 0.01, 3), 0.09, 1);
      F.debris(m, 0.1, 0.45, 28, 500, 3000, 0.2, 382);
    },
  },
  card: {
    level: 0.65,
    room: [0.45, 0.2],
    build: (m) => {
      swipe(m, 0, 0.12, 3600, 900, 0.5);
      slap(m, 0.11, 1);
      F.boom(m, 0.11, 0.6, 62, 0.4);
    },
  },
  shuffle: {
    level: 0.6,
    room: [0.35, 0.18],
    build: (m) => {
      // Two halves riffled together, then squared with a knock.
      for (let i = 0; i < 26; i++) {
        const at = i * 0.014 + (i > 12 ? 0.05 : 0);
        m.add(env(filter(noise(0.022, 'white', 391 + i), 'band', 1800 + (i % 5) * 450, 1.4), 0.0005, 5), at, 0.5 + 0.4 * Math.sin((i / 26) * Math.PI), i % 2 ? 0.6 : -0.6);
      }
      slap(m, 0.5, 0.9);
      F.thud(m, 0.6, 0.6, 100);
    },
  },
  draw: {
    level: 0.6,
    room: [0.4, 0.2],
    build: (m) => {
      swipe(m, 0, 0.2, 900, 6500, 1);
      m.add(env(filter(noise(0.025, 'white', 401), 'high', 2500), 0.0004, 6), 0.17, 0.8);
      F.thud(m, 0.17, 0.5, 130);
      F.chime(m, 0.18, 86, 0.18, 0.5, 0.3);
    },
  },
  counter: {
    level: 0.6,
    room: [0.55, 0.28],
    build: (m) => {
      F.coins(m, 0, 4, 0.7);
      F.wood(m, 0, 260, 0.8);
      F.chime(m, 0.05, 79, 0.5, 0.8, -0.3);
      F.chime(m, 0.12, 86, 0.5, 0.9, 0.3);
    },
  },
  cardTap: {
    level: 0.45,
    room: [0.4, 0.18],
    build: (m) => {
      swipe(m, 0, 0.08, 1500, 3500, 0.35);
      F.wood(m, 0.06, 230, 1);
      F.thud(m, 0.06, 0.7, 95);
    },
  },

  // ---- mana: each colour has its own element over the same low knock
  tapW: {
    level: 0.6,
    room: [0.8, 0.35],
    build: (m) => {
      F.thud(m, 0, 0.6, 120);
      F.bell(m, 0, 1047, 0.8, 1);
      for (const n of [72, 79]) F.choir(m, 0, n, 0.55, 0.25);
    },
  },
  tapU: {
    level: 0.6,
    room: [0.75, 0.35],
    build: (m) => {
      F.thud(m, 0, 0.6, 100);
      // Drops into deep water, then a wash.
      for (const [at, f] of [[0, 380], [0.09, 520], [0.17, 700]] as const) m.add(env(osc(0.14, path([0, f], [0.14, f * 2.4])), 0.004, 3), at, 0.55, at * 4 - 0.4);
      swipe(m, 0.05, 0.45, 2400, 350, 0.55);
    },
  },
  tapB: {
    level: 0.65,
    room: [0.85, 0.4],
    build: (m) => {
      F.boom(m, 0, 0.8, 42, 0.8);
      for (const n of [38, 44]) F.choir(m, 0, n, 0.6, 0.4, 'u');
      swipe(m, 0, 0.4, 900, 200, 0.4);
    },
  },
  tapR: {
    level: 0.65,
    room: [0.5, 0.25],
    build: (m) => {
      F.thud(m, 0, 0.9, 90);
      m.add(env(drive(filter(noise(0.45, 'pink', 411), 'band', path([0, 500], [0.12, 2400], [0.45, 700]), 0.7), 2), 0.01, 3), 0, 0.9);
      F.debris(m, 0.04, 0.35, 22, 2000, 7000, 0.35, 412);
    },
  },
  tapG: {
    level: 0.65,
    room: [0.65, 0.3],
    build: (m) => {
      F.wood(m, 0, 196, 1);
      F.thud(m, 0, 0.7, 80);
      for (const n of [55, 62, 67]) F.strings(m, 0.02, n, 0.55, 0.3);
      F.debris(m, 0.05, 0.3, 16, 1500, 5000, 0.2, 421);
    },
  },
  tapC: {
    level: 0.55,
    room: [0.55, 0.28],
    build: (m) => {
      F.thud(m, 0, 0.7, 105);
      F.iron(m, 0, 820, 0.6, 0.45);
      m.add(modal([[1640, 0.6, 0.4], [2460, 0.35, 0.3]], 0), 0.02, 0.4);
    },
  },
};

export interface Take {
  left: Float32Array;
  right: Float32Array;
  rate: number;
}

/** The finished sound of a slot, computed anew on every call. The app has it done by store/sound/builder.ts. */
export function renderDefault(id: SlotId): Take {
  const { build, room, level } = DESIGNS[id];
  const mix = new Mix();
  build(mix);
  mix.reverb(...room);
  const [left, right] = mix.render();
  for (const channel of [left, right]) for (let i = 0; i < channel.length; i++) channel[i]! *= level;
  return { left, right, rate: RATE };
}
