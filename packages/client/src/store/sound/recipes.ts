// Every soundboard effect, designed one at a time from the pieces in foley.ts.
import { rng } from '../../cosmetics/fx.js';
import { drive, env, filter, gainCurve, Mix, noise, osc, path, sum } from './dsp.js';
import * as F from './foley.js';
import type { Cue } from './foley.js';

/** A take in a room. */
const room = (size: number, wet: number, build: Cue): Cue => (m) => {
  build(m);
  m.reverb(size, wet);
};
const dry = (build: Cue): Cue => build;
const gym = (build: Cue): Cue => room(0.55, 0.3, build);
const arena = (build: Cue): Cue => room(0.75, 0.34, build);
const hall = (build: Cue): Cue => room(0.85, 0.45, build);
const cavern = (build: Cue): Cue => room(0.95, 0.55, build);
const outdoors = (build: Cue): Cue => room(0.7, 0.18, build);
const tavern = (build: Cue): Cue => room(0.3, 0.22, build);

const times = (n: number, f: (i: number) => void): void => {
  for (let i = 0; i < n; i++) f(i);
};

/** A brass phrase with its low part and a cymbal at the end. */
const fanfare = (notes: readonly (readonly [number, number, number])[], size = 0.7): Cue =>
  room(size, 0.3, (m) => {
    for (const [n, at, long] of notes) {
      F.brass(m, at, n, long, 0.5, -0.25);
      F.brass(m, at + 0.006, n - 5, long, 0.3, 0.3);
      F.brass(m, at, n - 12, long, 0.3);
    }
    const [, at] = notes[notes.length - 1]!;
    F.cymbal(m, at, 0.35);
    F.taiko(m, at, 0.6);
  });

const shimmer = (m: Mix, at: number, root: number, count = 14, gain = 0.3): void => {
  const scale = [0, 4, 7, 11, 14, 16, 19, 23, 26];
  times(count, (i) => F.chime(m, at + i * 0.045, root + scale[i % scale.length]! + Math.floor(i / 9) * 12, gain * (1 - i / (count * 1.5)), 1.2, Math.sin(i * 2.1) * 0.8));
};
const rise = (m: Mix, at: number, long: number, gain = 0.5): void => {
  m.add(gainCurve(filter(noise(long, 'pink', 201), 'band', path([0, 300], [long, 5200]), 2.5), path([0, 0], [long * 0.95, 1], [long, 0])), at, gain * 1.6);
  m.add(gainCurve(osc(long, path([0, 110], [long, 660]), 'saw'), path([0, 0], [long * 0.95, 0.5], [long, 0])), at, gain * 0.14);
};

/** The three words of a shout: each its vowels, pitch and opening consonant. */
type Word = [vowels: Parameters<typeof F.shoutWord>[4], pitch: number, onset: number];
const thuum = (words: Word[], after?: Cue): Cue =>
  cavern((m) => {
    // The breath drawn before it.
    m.add(gainCurve(filter(noise(0.32, 'pink', 211), 'band', path([0, 500], [0.3, 1900]), 1.3), path([0, 0], [0.28, 0.5], [0.32, 0])), 0, 0.8);
    let at = 0.34;
    words.forEach(([vowels, pitch, onset], i) => {
      const last = i === words.length - 1;
      const long = last ? 1.1 : 0.34;
      F.shoutWord(m, at, long, pitch, vowels, last ? 1 : 0.78, onset, 5 + i * 9);
      at += last ? long : i === 0 ? 0.5 : 0.4;
    });
    F.boom(m, at - 1.08, 1, 36, 1.8);
    F.wind(m, at - 0.9, 1.9, 0.35, 420);
    after?.(m);
  });

export const RECIPES: Record<string, Cue> = {
  // ---- the originals -----------------------------------------------------------------------
  'Air Horn': arena((m) => [[0, 0.16], [0.22, 0.16], [0.44, 0.95]].forEach(([at, long]) => [62, 66, 69].forEach((n) => F.brass(m, at!, n, long!, 0.55)))),
  'Shot Clock': gym((m) => F.buzzer(m, 0, 1.05, 0.9, 262)),
  Swish: gym((m) => {
    F.whoosh(m, 0, 0.22, 0.25, 500, 1500);
    F.net(m, 0.14, 1);
    F.bounce(m, 0.78, 0.45);
    F.bounce(m, 1.12, 0.25);
  }),
  Brick: gym((m) => {
    F.rim(m, 0, 1);
    F.rim(m, 0.19, 0.4);
    F.bounce(m, 0.62, 0.6);
    F.bounce(m, 0.98, 0.35);
  }),
  Dribble: gym((m) => [0, 0.36, 0.72, 0.98, 1.2].forEach((at, i) => F.bounce(m, at, 1 - (i % 2) * 0.12, 1 + (i % 3) * 0.02))),
  'Ref Whistle': gym((m) => F.whistle(m, 0, 0.6, 0.8)),
  'Home Crowd': arena((m) => F.crowd(m, 0, 2.6, 1, 'cheer', 3)),
  'Boo Birds': arena((m) => F.crowd(m, 0, 2.4, 1.1, 'boo', 4)),
  'Arena Organ': arena((m) => F.play(m, F.organ, [[67, 0, 0.12], [72, 0.13, 0.12], [76, 0.26, 0.12], [79, 0.39, 0.3], [76, 0.72, 0.12], [79, 0.86, 0.7]], 0.55)),
  'Charge!': arena((m) => {
    F.play(m, F.organ, [[67, 0, 0.11], [72, 0.12, 0.11], [76, 0.24, 0.11], [79, 0.36, 0.28], [76, 0.68, 0.1], [79, 0.8, 0.6]], 0.45);
    F.crowd(m, 1.35, 1.1, 0.8, 'cheer', 6);
  }),
  'Sad Trombone': tavern((m) => [[58, 0, 0.36], [57, 0.4, 0.36], [56, 0.8, 0.36], [55, 1.2, 1.1]].forEach(([n, at, long]) => {
    F.brass(m, at!, n!, long!, 0.6);
    F.speak(m, at!, long!, F.midi(n!), ['u', 'a'], 0.25, { breath: 0.05 });
  })),
  'Drum Roll': tavern((m) => {
    times(34, (i) => F.snare(m, i * 0.038, 0.16 + i * 0.012, i));
    F.cymbal(m, 1.34, 0.9);
    F.taiko(m, 1.34, 0.8);
  }),
  'Ba Dum Tss': tavern((m) => {
    F.taiko(m, 0, 0.6, 140);
    F.taiko(m, 0.19, 0.7, 100);
    F.cymbal(m, 0.42, 0.9, 1.1);
    F.snare(m, 0.42, 0.4);
  }),
  Crickets: outdoors((m) => [0, 0.55, 1.1, 1.65].forEach((at, k) => times(4, (i) => m.add(env(sum(osc(0.028, 4500), [osc(0.028, 4545), 0.8]), 0.006, 2), at + i * 0.036, 0.35, k % 2 ? 0.6 : -0.5)))),
  Boing: tavern((m) => {
    const wobble = (t: number): number => 180 + 190 * Math.sin(t * 2 * Math.PI * 13) * Math.exp(-t * 3.4) + 90 * Math.exp(-t * 8);
    m.add(env(sum(osc(1.1, wobble), [osc(1.1, (t) => wobble(t) * 2.7), 0.35], [osc(1.1, (t) => wobble(t) * 4.2), 0.16]), 0.002, 3.5), 0, 0.8);
    F.iron(m, 0, 180, 0.3, 0.5);
  }),
  'Slide Whistle': dry((m) => m.add(gainCurve(sum(osc(0.8, path([0, 500], [0.75, 1800])), [filter(noise(0.8, 'white', 221), 'band', path([0, 500], [0.75, 1800]), 9), 1.6]), path([0, 0], [0.05, 1], [0.7, 1], [0.8, 0])), 0, 0.6)),
  Deflate: dry((m) => {
    const fall = path([0, 620], [1.2, 90]);
    m.add(gainCurve(filter(drive(sum(osc(1.2, fall, 'square'), [noise(1.2, 'white', 222), 0.6]), 2), 'band', path([0, 1600], [1.2, 300]), 2), (t) => (Math.sin(t * 2 * Math.PI * (38 - t * 22)) > -0.2 ? 1 - t / 1.25 : 0.1)), 0, 1);
  }),
  'Cha-Ching': tavern((m) => {
    times(5, (i) => F.wood(m, i * 0.035, 900 + i * 90, 0.2));
    F.bell(m, 0.22, 2093, 0.6, 1.3);
    F.bell(m, 0.34, 2637, 0.5, 1.1);
    F.coins(m, 0.4, 10, 0.5);
  }),
  'Level Up': room(0.6, 0.35, (m) => {
    rise(m, 0, 0.4, 0.3);
    [60, 64, 67, 72, 76].forEach((n, i) => F.chime(m, 0.3 + i * 0.07, n + 12, 0.45));
    [60, 64, 67, 72].forEach((n) => F.strings(m, 0.3, n, 1.2, 0.25));
    shimmer(m, 0.65, 84, 9, 0.2);
  }),
  'Game Over': room(0.6, 0.3, (m) => {
    [[64, 0], [63, 0.28], [62, 0.56]].forEach(([n, at]) => F.brass(m, at!, n!, 0.24, 0.45));
    [48, 51, 55].forEach((n) => F.strings(m, 0.9, n, 1.6, 0.4));
    F.taiko(m, 0.9, 0.9, 55);
  }),
  'Victory Fanfare': fanfare([[67, 0, 0.13], [67, 0.15, 0.13], [67, 0.3, 0.13], [72, 0.45, 0.42], [71, 0.9, 0.16], [72, 1.08, 0.16], [76, 1.28, 1.2]]),
  Kaboom: outdoors((m) => {
    F.boom(m, 0, 1.4, 42, 1.8);
    m.add(env(drive(filter(noise(1.6, 'brown', 223), 'low', path([0, 3500], [1.6, 100])), 2.5), 0.001, 4), 0, 1.2);
    m.add(env(filter(noise(0.2, 'white', 224), 'high', 1200), 0.001, 6), 0, 0.9);
    F.debris(m, 0.15, 1.4, 90, 400, 5000, 0.28, 225);
  }),
  'Pew Pew': room(0.4, 0.2, (m) => [0, 0.19, 0.38].forEach((at, i) => {
    const fall = path([0, 2600], [0.14, 180]);
    m.add(env(sum(osc(0.18, fall, 'saw'), [osc(0.18, (t) => fall(t) * 1.51), 0.6], [filter(noise(0.18, 'white', i), 'band', fall, 9), 3]), 0.001, 4), at, 0.45, (i - 1) * 0.5);
  })),
  Bruh: tavern((m) => F.speak(m, 0, 0.7, path([0, 118], [0.12, 126], [0.7, 82]), ['r', 'uh', 'uh'], 1, { rough: 0.3, breath: 0.12, tract: 0.88 })),
  'Power Chord': arena((m) => {
    const notes = [40, 47, 52];
    const raw = sum(...notes.map((n) => sum(osc(1.9, F.midi(n), 'saw'), [osc(1.9, F.midi(n) * 1.006, 'square', 0.4), 0.6])));
    const amp = filter(filter(drive(raw.map((x) => x * 0.6) as Float32Array<ArrayBuffer>, 6), 'low', 3600), 'high', 90);
    m.add(env(amp, 0.004, 2.6, 0.5), 0, 0.8, -0.3);
    m.add(env(amp.slice(), 0.004, 2.6, 0.5), 0.012, 0.6, 0.35);
    F.cymbal(m, 0, 0.4);
    F.taiko(m, 0, 0.9, 60);
  }),
  'Fight Bell': gym((m) => [0, 0.34, 0.68].forEach((at) => F.bell(m, at, 698, 0.9, 2))),
  Heartbeat: room(0.3, 0.2, (m) => [0, 0.26, 0.92, 1.18, 1.84, 2.1].forEach((at, i) => F.thud(m, at, i % 2 ? 0.75 : 1, i % 2 ? 62 : 52))),
  'Dun Dun DUNNN': hall((m) => {
    [[0, 0.2, 55], [0.34, 0.2, 55], [0.7, 1.7, 51]].forEach(([at, long, n]) => {
      F.brass(m, at!, n!, long!, 0.6);
      F.brass(m, at!, n! - 12, long!, 0.5);
      F.strings(m, at!, n! + 3, long!, 0.3);
      F.taiko(m, at!, 0.9, 60);
    });
    F.cymbal(m, 0.7, 0.5, 2);
  }),
  'Sneaker Squeak': gym((m) => {
    F.squeak(m, 0, 0.9, 1900, 0.1);
    F.squeak(m, 0.2, 0.8, 2350, 0.14);
    F.step(m, 0.42, 0.7);
  }),
  'Mic Drop': arena((m) => {
    m.add(env(osc(0.5, path([0, 2300], [0.5, 2500])), 0.1, 2), 0, 0.12);
    F.thud(m, 0.42, 1.3, 70);
    F.boom(m, 0.42, 0.8);
    F.thud(m, 0.72, 0.7, 85);
    F.thud(m, 0.9, 0.4, 95);
    m.add(env(filter(noise(0.35, 'brown', 226), 'low', 260), 0.002, 4), 0.42, 0.9);
    F.crowd(m, 1.0, 1.6, 0.6, 'ooh', 8);
  }),

  // ---- magic -------------------------------------------------------------------------------
  'Tap the Lands': tavern((m) => {
    times(3, (i) => {
      F.wood(m, i * 0.14, 240 - i * 25, 0.7);
      F.whoosh(m, i * 0.14, 0.12, 0.2, 800, 3000);
    });
    shimmer(m, 0.45, 72, 6, 0.2);
  }),
  Counterspell: hall((m) => {
    rise(m, 0, 0.45, 0.5);
    F.glass(m, 0.45, 0.9);
    F.boom(m, 0.45, 0.8);
    [61, 67].forEach((n) => F.choir(m, 0.5, n, 1.2, 0.3, 'o'));
  }),
  'Lightning Bolt': outdoors((m) => F.thunder(m, 0, 1.1)),
  Planeswalk: hall((m) => {
    rise(m, 0, 0.8, 0.5);
    F.boom(m, 0.8, 0.9);
    F.choir(m, 0.8, 57, 1.6, 0.4);
    F.choir(m, 0.8, 64, 1.6, 0.3);
    shimmer(m, 0.82, 76, 18, 0.3);
  }),
  'Summon Sickness': tavern((m) => {
    F.speak(m, 0, 0.9, path([0, 190], [0.4, 120], [0.9, 95]), ['u', 'uh', 'm'], 0.8, { rough: 0.7, breath: 0.3, vibrato: 0.05 });
    times(7, (i) => m.add(env(osc(0.08, path([0, 160 + i * 25], [0.08, 420 + i * 30])), 0.004, 4), 0.8 + i * 0.09, 0.35, Math.sin(i)));
  }),
  'Dragon Spark': outdoors((m) => {
    F.roar(m, 0, 0.9, 95, 0.7);
    F.fire(m, 0.35, 1.3, 0.8);
    F.boom(m, 0.35, 0.5);
  }),
  'Mana Flood': hall((m) => {
    F.water(m, 0, 1.8, 0.8);
    shimmer(m, 0.5, 67, 14, 0.25);
  }),
  'Card Draw': tavern((m) => {
    m.add(env(filter(noise(0.16, 'white', 231), 'band', path([0, 2200], [0.16, 6500]), 1.6), 0.03, 3), 0, 0.9, -0.3);
    F.wood(m, 0.17, 1200, 0.15);
    F.chime(m, 0.2, 88, 0.35);
    F.chime(m, 0.28, 95, 0.25);
  }),
  'Board Wipe': cavern((m) => {
    rise(m, 0, 0.6, 0.7);
    F.boom(m, 0.6, 1.5, 38, 2.2);
    F.whoosh(m, 0.6, 1.4, 1, 3800, 180);
    F.debris(m, 0.65, 1.6, 110, 300, 6000, 0.3, 232);
  }),
  'Topdeck Miracle': hall((m) => {
    F.whoosh(m, 0, 0.3, 0.5, 600, 5000);
    [60, 64, 67, 72, 79].forEach((n) => F.choir(m, 0.25, n, 1.8, 0.28));
    shimmer(m, 0.25, 72, 16, 0.3);
    F.taiko(m, 0.25, 0.7);
  }),
  'Graveyard Call': cavern((m) => {
    F.wind(m, 0, 2.6, 0.5, 330);
    F.howl(m, 0.3, 210, 1.8, 0.4, -0.4);
    F.howl(m, 0.8, 160, 1.6, 0.35, 0.5);
    F.bell(m, 1.3, 196, 0.5, 2.5);
  }),
  Trample: outdoors((m) => {
    times(12, (i) => F.thud(m, i * 0.11 + (i % 3) * 0.02, 0.6 + i * 0.04, 60 + (i % 3) * 12));
    F.debris(m, 0.2, 1.3, 40, 300, 2500, 0.2, 233);
    F.roar(m, 0.9, 0.9, 110, 0.55);
  }),
  'Flying In': outdoors((m) => {
    times(5, (i) => F.whoosh(m, i * 0.26, 0.24, 0.35 + i * 0.1, 150, 900, Math.sin(i)));
    F.screech(m, 1.0, 0.4, 2200);
    F.thud(m, 1.5, 0.8);
  }),
  Deathtouch: cavern((m) => {
    m.add(env(filter(noise(0.9, 'white', 234), 'band', path([0, 6500], [0.9, 1800]), 4), 0.2, 2.5), 0, 0.9);
    F.sword(m, 0.1, 0.35);
    [42, 48].forEach((n) => F.strings(m, 0.35, n, 1.4, 0.5));
    F.bell(m, 0.4, 147, 0.5, 2.2);
  }),
  Lifelink: hall((m) => {
    F.thud(m, 0, 0.8, 55);
    F.thud(m, 0.24, 0.6, 62);
    [64, 68, 71, 76].forEach((n, i) => F.chime(m, 0.45 + i * 0.09, n + 12, 0.35));
    [52, 59, 64].forEach((n) => F.choir(m, 0.45, n, 1.4, 0.25, 'o'));
  }),
  'Enter the Battlefield': fanfare([[62, 0, 0.18], [69, 0.2, 0.18], [74, 0.42, 1.1]]),
  'Exile Zone': cavern((m) => {
    F.whoosh(m, 0, 1.1, 1, 5200, 90);
    m.add(gainCurve(osc(1.2, path([0, 420], [1.2, 38])), path([0, 0], [0.4, 0.6], [1.2, 0])), 0, 0.6);
    F.boom(m, 1.05, 0.6, 34);
  }),
  'Scry Glimmer': hall((m) => {
    shimmer(m, 0, 79, 9, 0.3);
    shimmer(m, 0.5, 84, 7, 0.2);
    F.choir(m, 0.1, 76, 1.2, 0.2, 'u');
  }),
  'Combat Phase': arena((m) => {
    times(4, (i) => F.taiko(m, i * 0.24, 0.8, 65));
    F.sword(m, 0.9, 0.7);
    F.clash(m, 1.45, 0.9);
  }),
  'Goblin Giggle': tavern((m) => [0, 0.11, 0.22, 0.33, 0.52, 0.62, 0.74].forEach((at, i) => F.speak(m, at, 0.09, path([0, 560 - (i % 4) * 40], [0.09, 440]), ['i', 'e'], 0.8, { tract: 1.3, rough: 0.4, breath: 0.2, seed: i }))),
  'Elf Harp': hall((m) => [62, 66, 69, 74, 78, 81, 86].forEach((n, i) => F.lute(m, i * 0.09, n, 1.8, 0.6, (i - 3) / 4))),
  'Angel Choir': hall((m) => {
    [60, 67, 72, 76].forEach((n, i) => F.choir(m, i * 0.12, n, 2.4, 0.35));
    shimmer(m, 0.7, 84, 10, 0.15);
  }),
  'Demon Pact': cavern((m) => {
    F.speak(m, 0, 1.6, path([0, 62], [1.6, 54]), ['o', 'a', 'o', 'u'], 1, { tract: 0.65, rough: 0.6, breath: 0.2 });
    F.speak(m, 0.05, 1.5, path([0, 93], [1.5, 80]), ['o', 'a', 'o', 'u'], 0.5, { tract: 0.75, rough: 0.6 });
    F.fire(m, 0.2, 1.8, 0.45);
    F.bell(m, 1.2, 110, 0.5, 2.4);
  }),
  'Wolf Token': outdoors((m) => {
    F.wind(m, 0, 2.2, 0.2);
    F.howl(m, 0.1, 360, 1.7, 0.8);
  }),
  'Treasure Token': tavern((m) => {
    F.wood(m, 0, 210, 0.7);
    F.coins(m, 0.14, 26, 0.55, 0.9);
    shimmer(m, 0.3, 84, 6, 0.15);
  }),
  'Island Tide': outdoors((m) => {
    F.water(m, 0, 2.2, 0.9);
    F.water(m, 1.0, 1.6, 0.6);
  }),
  'Mountain Rumble': cavern((m) => {
    m.add(gainCurve(filter(noise(2.4, 'brown', 235), 'low', 260), path([0, 0], [0.7, 1], [1.6, 0.7], [2.4, 0])), 0, 1.4);
    F.debris(m, 0.6, 1.6, 45, 200, 1800, 0.35, 236);
    F.boom(m, 0.9, 0.8, 32, 1.4);
  }),
  'Forest Flute': room(0.75, 0.4, (m) => {
    [[74, 0, 0.3], [77, 0.32, 0.18], [81, 0.52, 0.36], [79, 0.9, 0.2], [74, 1.12, 0.9]].forEach(([n, at, long]) => F.flute(m, at!, n!, long!, 0.7));
    times(4, (i) => m.add(env(osc(0.09, path([0, 3200], [0.05, 4400], [0.09, 3600])), 0.01, 3), 0.3 + i * 0.45, 0.07, i % 2 ? 0.8 : -0.8));
  }),
  'Swamp Dread': cavern((m) => {
    [36, 42].forEach((n) => F.strings(m, 0, n, 2.4, 0.6));
    times(12, (i) => m.add(env(osc(0.1, path([0, 90 + i * 9], [0.1, 260 + i * 14])), 0.01, 3), 0.2 + i * 0.17, 0.4, Math.sin(i * 2)));
  }),
  'Plains Bell': outdoors((m) => [0, 0.9].forEach((at) => F.bell(m, at, 523, 0.8, 2.6))),
  Mulligan: tavern((m) => {
    times(14, (i) => m.add(env(filter(noise(0.035, 'white', i), 'band', 2500 + (i % 4) * 600, 1.4), 0.001, 5), i * 0.032, 0.7, Math.sin(i)));
    F.speak(m, 0.6, 0.5, path([0, 170], [0.5, 120]), ['o', 'u'], 0.6, { breath: 0.3 });
  }),
  'Land Drop': outdoors((m) => {
    F.boom(m, 0, 0.9, 60, 0.7);
    F.debris(m, 0.03, 0.6, 30, 500, 3000, 0.25, 237);
    F.chime(m, 0.25, 72, 0.25);
  }),
  'Critical Hit': gym((m) => {
    F.whoosh(m, 0, 0.18, 0.6, 700, 5000);
    F.boom(m, 0.18, 1.2, 70, 0.6);
    F.clash(m, 0.18, 0.8);
    F.glass(m, 0.2, 0.25);
  }),
  Sacrifice: cavern((m) => {
    F.sword(m, 0, 0.6);
    F.thud(m, 0.55, 1);
    F.bell(m, 0.75, 131, 0.8, 3);
    F.choir(m, 0.75, 45, 1.8, 0.35, 'u');
  }),
  Proliferate: room(0.6, 0.35, (m) => times(5, (k) => times(2 ** Math.min(3, k), (i) => F.chime(m, k * 0.16 + i * 0.018, 67 + k * 4 + i * 3, 0.28, 0.8, Math.sin(i * 2 + k))))),
  'Storm Count': outdoors((m) => {
    F.zap(m, 0, 0.12, 0.6);
    F.zap(m, 0.2, 0.12, 0.7);
    F.zap(m, 0.36, 0.15, 0.8);
    F.thunder(m, 0.55, 1);
  }),
  'Shuffle Up': tavern((m) => {
    times(40, (i) => m.add(env(filter(noise(0.022, 'white', i), 'band', 2800 + (i % 5) * 500, 1.8), 0.001, 5), i * 0.017, 0.55, i % 2 ? 0.5 : -0.5));
    F.wood(m, 0.82, 700, 0.3);
    F.wood(m, 0.94, 650, 0.35);
  }),
  'Victory Sigil': fanfare([[65, 0, 0.16], [69, 0.18, 0.16], [72, 0.36, 0.3], [69, 0.68, 0.14], [77, 0.84, 1.3]]),
  'Defeat Knell': cavern((m) => [0, 1.1].forEach((at) => {
    F.bell(m, at, 98, 0.9, 3);
    F.thud(m, at, 0.5, 49);
  })),
  'Phoenix Cry': hall((m) => {
    F.screech(m, 0, 0.8, 2100);
    F.fire(m, 0.2, 1.8, 0.7);
    shimmer(m, 0.9, 74, 12, 0.2);
  }),
  'Kraken Wake': cavern((m) => {
    F.water(m, 0, 2.2, 0.9);
    F.roar(m, 0.5, 2, 48, 1);
    F.boom(m, 0.5, 0.8, 30, 1.8);
  }),
  'Portal Hum': hall((m) => {
    const hum = (f: number): void => void m.add(gainCurve(sum(osc(2.2, f, 'saw'), [osc(2.2, f * 1.012, 'saw'), 1]).map((x) => x * 0.5) as Float32Array<ArrayBuffer>, (t) => Math.sin((Math.min(t, 2.2) / 2.2) * Math.PI) * (0.7 + 0.3 * Math.sin(t * 31))), 0, 0.3);
    hum(82);
    hum(123);
    m.add(gainCurve(filter(noise(2.2, 'pink', 238), 'band', (t) => 900 + 600 * Math.sin(t * 9), 7), path([0, 0], [1, 1], [2.2, 0])), 0, 1.6);
    shimmer(m, 1.0, 72, 8, 0.15);
  }),
  'Curse Laid': cavern((m) => {
    times(9, (i) => F.speak(m, i * 0.13, 0.22, 130 + (i % 3) * 30, ['i', 'u'], 0.3, { breath: 0.9, rough: 0.8, seed: i }, Math.sin(i * 2)));
    [39, 40, 46].forEach((n) => F.strings(m, 0.2, n, 1.8, 0.35));
  }),
  Blessing: hall((m) => {
    [65, 69, 72].forEach((n) => F.choir(m, 0, n, 2, 0.3, 'o'));
    F.bell(m, 0.3, 880, 0.35, 2);
    shimmer(m, 0.5, 77, 10, 0.2);
  }),
  Ambush: outdoors((m) => {
    m.add(env(filter(noise(0.5, 'pink', 239), 'band', 3000, 1), 0.2, 2), 0, 0.3, -0.7);
    F.sword(m, 0.35, 0.7);
    F.speak(m, 0.72, 0.4, path([0, 190], [0.1, 240], [0.4, 170]), ['a', 'uh'], 1, { rough: 0.6, breath: 0.3 });
    F.clash(m, 0.85, 0.8);
    F.boom(m, 0.85, 0.7);
  }),
  'War Horn': cavern((m) => {
    [[0, 0.55, 43], [0.65, 1.6, 50]].forEach(([at, long, n]) => {
      F.brass(m, at!, n!, long!, 0.8);
      F.brass(m, at!, n! - 12, long!, 0.6);
      F.brass(m, at! + 0.02, n! + 7, long!, 0.3, 0.4);
    });
  }),
  'Arcane Alarm': hall((m) => times(5, (i) => {
    F.bell(m, i * 0.26, i % 2 ? 1175 : 1568, 0.55, 0.6);
    F.zap(m, i * 0.26, 0.08, 0.18);
  })),
  'Fairy Dust': hall((m) => times(26, (i) => F.chime(m, i * 0.038, 91 + ((i * 7) % 17), 0.16, 0.5, Math.sin(i * 1.7)))),
  'Golem Step': cavern((m) => [0, 0.7, 1.4].forEach((at, i) => {
    F.boom(m, at, 1, 40, 0.7);
    F.debris(m, at + 0.02, 0.45, 25, 300, 2200, 0.3, 240 + i);
  })),
  'Final Spell': hall((m) => {
    rise(m, 0, 1, 0.7);
    F.boom(m, 1, 1.4, 40, 2);
    [57, 61, 64, 69].forEach((n) => {
      F.choir(m, 1, n, 1.8, 0.3);
      F.brass(m, 1, n, 1.5, 0.3);
    });
    F.cymbal(m, 1, 0.6, 2);
    shimmer(m, 1.02, 81, 16, 0.25);
  }),

  // ---- the northern holds ------------------------------------------------------------------
  'Unrelenting Force': thuum([[['u', 'u'], 96, 900], [['o', 'o'], 112, 1500], [['a', 'a', 'uh'], 92, 700]], (m) => F.whoosh(m, 1.25, 0.9, 1.1, 3000, 200)),
  'Fire Breath Shout': thuum([[['i', 'o'], 100, 3500], [['u', 'u'], 116, 1200], [['u', 'o', 'u'], 90, 800]], (m) => F.fire(m, 1.4, 1.8, 1)),
  'Whirlwind Sprint': thuum([[['u', 'u'], 108, 4200], [['a', 'a'], 124, 1400], [['e', 'e', 'i'], 118, 1600]], (m) => {
    F.whoosh(m, 1.3, 0.5, 1.4, 300, 6000, 0.9);
    F.boom(m, 1.3, 0.6);
  }),
  'Clear Skies': thuum([[['o', 'u', 'o'], 104, 3000], [['a', 'a'], 116, 1800], [['uh', 'a', 'a'], 98, 2600]], (m) => {
    F.wind(m, 1.4, 2.2, 0.6, 900);
    shimmer(m, 2.0, 74, 10, 0.12);
  }),
  'Greybeard Summons': thuum([[['o', 'o'], 70, 600], [['a', 'a'], 66, 900], [['i', 'i', 'uh'], 72, 2200]], (m) => {
    F.boom(m, 0.3, 1, 28, 2.4);
    F.thunder(m, 1.6, 0.7);
  }),
  'Become Ethereal': cavern((m) => {
    F.speak(m, 0, 0.5, 120, ['e', 'i'], 0.6, { breath: 0.5, tract: 0.85 });
    F.speak(m, 0.45, 1.4, path([0, 132], [1.4, 196]), ['i', 'a', 'u'], 0.5, { breath: 0.8, vibrato: 0.05 });
    F.wind(m, 0.4, 2, 0.45, 1400);
    shimmer(m, 0.6, 79, 12, 0.2);
  }),
  'Storm Call': thuum([[['u', 'u'], 94, 3800], [['a', 'o'], 110, 900], [['u', 'uh'], 88, 700]], (m) => {
    F.thunder(m, 1.5, 1);
    F.thunder(m, 2.3, 0.6);
    F.wind(m, 1.3, 2, 0.4, 500);
  }),
  'Dragon Overhead': outdoors((m) => {
    F.wind(m, 0, 3, 0.2);
    times(3, (i) => F.whoosh(m, i * 0.55, 0.5, 0.7, 80, 500, -0.8 + i * 0.8));
    F.roar(m, 0.9, 2, 68, 1);
  }),
  'Word Wall': cavern((m) => {
    [38, 45, 50].forEach((n) => F.choir(m, 0, n, 2.6, 0.4, 'o'));
    times(11, (i) => F.speak(m, 0.3 + i * 0.16, 0.14, 98 + (i % 4) * 16, ['u', 'a', 'o'], 0.25, { breath: 0.7, seed: i }, Math.sin(i * 2)));
    F.boom(m, 1.9, 0.8, 36);
  }),
  'Sweetroll Stolen': tavern((m) => {
    F.lute(m, 0, 57, 0.4, 0.6);
    F.lute(m, 0.2, 56, 0.4, 0.6);
    F.lute(m, 0.4, 55, 1.2, 0.7);
    F.speak(m, 0.55, 0.6, path([0, 150], [0.2, 190], [0.6, 110]), ['e', 'a'], 0.7, { rough: 0.3 });
  }),
  'Level Up Skyward': hall((m) => {
    rise(m, 0, 0.7, 0.45);
    F.boom(m, 0.7, 1, 46, 1.6);
    [50, 57, 62, 69].forEach((n) => F.choir(m, 0.7, n, 1.8, 0.35, 'o'));
    [62, 69, 74].forEach((n) => F.brass(m, 0.7, n, 1.4, 0.3));
    F.cymbal(m, 0.7, 0.4, 2);
  }),
  'Quest Added': room(0.6, 0.35, (m) => {
    F.taiko(m, 0, 0.6, 80);
    F.bell(m, 0.05, 392, 0.5, 1.8);
    F.strings(m, 0.1, 55, 1.2, 0.4);
    F.strings(m, 0.1, 62, 1.2, 0.3);
  }),
  'Quest Complete': fanfare([[57, 0, 0.3], [64, 0.34, 0.3], [62, 0.68, 0.2], [69, 0.9, 1.3]], 0.8),
  'Lockpick Snap': tavern((m) => {
    times(6, (i) => F.iron(m, i * 0.09 + (i % 2) * 0.02, 2600 + i * 130, 0.18, 0.06));
    F.wood(m, 0.62, 1500, 0.8);
    F.iron(m, 0.63, 3400, 0.7, 0.25);
    F.coins(m, 0.75, 2, 0.2, 0.15);
  }),
  'Septim Purse': tavern((m) => {
    m.add(env(filter(noise(0.25, 'pink', 241), 'low', 1400), 0.02, 3), 0, 0.6);
    F.coins(m, 0.05, 22, 0.55, 0.45);
  }),
  'Tavern Lute': tavern((m) => {
    [[62, 0], [69, 0.16], [65, 0.32], [69, 0.48], [67, 0.64], [72, 0.8], [69, 0.96], [74, 1.12]].forEach(([n, at]) => F.lute(m, at!, n!, 0.7, 0.7));
    [50, 53, 50].forEach((n, i) => F.lute(m, i * 0.48, n, 0.9, 0.6, -0.3));
    times(5, (i) => F.wood(m, i * 0.32, 110, 0.25));
  }),
  'Mead Toast': tavern((m) => {
    F.wood(m, 0, 520, 0.8);
    F.wood(m, 0.02, 610, 0.6);
    F.water(m, 0.05, 0.6, 0.3);
    F.crowd(m, 0.15, 1.3, 0.5, 'cheer', 12);
  }),
  'Guard Halt': outdoors((m) => {
    F.chain(m, 0, 0.2, 0.2);
    F.speak(m, 0.15, 0.52, path([0, 130], [0.1, 160], [0.52, 98]), ['a', 'a', 'uh'], 1, { rough: 0.35, breath: 0.2, tract: 0.9 });
    F.step(m, 0.75, 0.9);
    F.iron(m, 0.77, 700, 0.3, 0.3);
  }),
  'Arrow Loosed': outdoors((m) => {
    m.add(env(filter(noise(0.35, 'brown', 242), 'band', path([0, 300], [0.35, 900]), 5), 0.25, 1), 0, 0.8);
    F.lute(m, 0.34, 40, 0.3, 0.8);
    F.whoosh(m, 0.36, 0.3, 0.8, 1500, 6000, 0.8);
    F.wood(m, 0.75, 260, 0.9);
    F.wood(m, 0.8, 900, 0.2);
  }),
  'Knee Shot': tavern((m) => {
    F.whoosh(m, 0, 0.2, 0.7, 2000, 6000);
    F.thud(m, 0.2, 1);
    F.wood(m, 0.2, 480, 0.5);
    F.speak(m, 0.3, 0.6, path([0, 260], [0.1, 330], [0.6, 160]), ['a', 'u'], 0.9, { rough: 0.4, breath: 0.2 });
  }),
  'Giant Club': cavern((m) => {
    F.speak(m, 0, 0.55, path([0, 90], [0.55, 70]), ['uh', 'a'], 0.8, { tract: 0.6, rough: 0.7 });
    F.whoosh(m, 0.35, 0.4, 0.9, 90, 700);
    F.boom(m, 0.72, 1.5, 36, 1.6);
    F.wood(m, 0.72, 95, 1);
    F.debris(m, 0.75, 1, 50, 300, 3000, 0.3, 243);
  }),
  'Mammoth Trumpet': outdoors((m) => {
    const call = path([0, 180], [0.15, 410], [0.7, 390], [1.3, 250]);
    m.add(env(drive(sum(osc(1.3, (t) => call(t) * (1 + 0.04 * Math.sin(t * 130)), 'saw'), [filter(noise(1.3, 'white', 244), 'band', (t) => call(t) * 3, 4), 1.4]), 2), 0.05, 2, 0.8), 0, 0.5);
    F.boom(m, 1.25, 0.7, 40);
  }),
  'Skeever Squeal': cavern((m) => [0, 0.18, 0.3, 0.52].forEach((at, i) => F.speak(m, at, 0.14, path([0, 1100 + i * 90], [0.05, 1500], [0.14, 900]), ['i', 'e'], 0.6, { tract: 1.6, rough: 0.7, breath: 0.3, seed: i }))),
  'Wolf of the Pale': outdoors((m) => {
    F.wind(m, 0, 2.8, 0.3, 700);
    F.howl(m, 0.1, 300, 1.8, 0.75, -0.2);
    F.howl(m, 1.0, 380, 1.5, 0.35, 0.7);
  }),
  'Draugr Rise': cavern((m) => {
    F.debris(m, 0, 0.9, 35, 300, 2000, 0.3, 245);
    F.speak(m, 0.35, 1.5, path([0, 70], [0.5, 105], [1.5, 62]), ['uh', 'o', 'a', 'uh'], 0.9, { tract: 0.75, rough: 1, breath: 0.6 });
    F.chain(m, 0.5, 0.6, 0.15);
  }),
  'Daedric Laugh': cavern((m) => [0, 0.26, 0.5, 0.72, 0.92, 1.12].forEach((at, i) => {
    F.speak(m, at, 0.2, path([0, 92 - i * 4], [0.2, 70 - i * 4]), ['a', 'uh'], 0.9, { tract: 0.66, rough: 0.6, breath: 0.3, seed: i });
    F.speak(m, at + 0.02, 0.18, 138 - i * 6, ['a', 'uh'], 0.35, { tract: 0.8, rough: 0.5, seed: i + 9 }, 0.5);
  })),
  'Oblivion Opens': cavern((m) => {
    rise(m, 0, 0.9, 0.6);
    F.boom(m, 0.9, 1.4, 32, 2.2);
    F.fire(m, 0.9, 2, 0.8);
    F.choir(m, 0.9, 37, 1.8, 0.4, 'o');
    F.choir(m, 0.9, 43, 1.8, 0.35, 'a');
    F.roar(m, 1.3, 1.3, 55, 0.5);
  }),
  'Soul Trap': cavern((m) => {
    F.whoosh(m, 0, 0.9, 0.8, 200, 4200);
    F.speak(m, 0, 0.9, path([0, 220], [0.9, 640]), ['a', 'i'], 0.35, { breath: 0.8, vibrato: 0.06 });
    F.glass(m, 0.92, 0.45);
    F.chime(m, 0.92, 64, 0.5, 2);
    F.chime(m, 0.92, 71, 0.4, 2);
  }),
  'Shrine Blessing': hall((m) => {
    F.bell(m, 0, 587, 0.45, 2.6);
    [62, 66, 69].forEach((n) => F.choir(m, 0.2, n, 1.8, 0.28, 'o'));
  }),
  'Forge Hammer': room(0.5, 0.25, (m) => {
    F.fire(m, 0, 1.9, 0.3);
    [0.1, 0.55, 1.0].forEach((at) => F.anvil(m, at, 0.9));
    F.anvil(m, 1.2, 0.4);
  }),
  'Fort Drums': cavern((m) => [0, 0.32, 0.48, 0.64, 0.96, 1.28].forEach((at, i) => F.taiko(m, at, i % 3 ? 0.7 : 1, i % 2 ? 80 : 58))),
  'Dwemer Gears': cavern((m) => {
    times(16, (i) => {
      F.iron(m, i * 0.11, i % 4 ? 640 : 410, 0.3, 0.1);
      if (i % 4 === 0) F.thud(m, i * 0.11, 0.4, 100);
    });
    m.add(env(filter(noise(0.7, 'white', 246), 'high', 2500), 0.1, 2), 1.1, 0.5);
    m.add(gainCurve(filter(osc(1.9, 55, 'saw'), 'low', 300), path([0, 0], [0.3, 1], [1.9, 0])), 0, 0.3);
  }),
  'Centurion Stomp': cavern((m) => {
    m.add(env(filter(noise(0.6, 'white', 247), 'band', path([0, 6000], [0.6, 1500]), 1), 0.02, 3), 0, 0.7);
    F.boom(m, 0.55, 1.3, 38, 1.2);
    F.iron(m, 0.55, 190, 0.9, 1.4);
    F.chain(m, 0.6, 0.4, 0.2);
  }),
  'Sneak Attack': room(0.55, 0.3, (m) => {
    m.add(env(filter(noise(0.3, 'pink', 248), 'band', 2000, 2), 0.2, 2), 0, 0.2, -0.8);
    F.whoosh(m, 0.35, 0.16, 0.7, 1500, 7000);
    F.boom(m, 0.5, 1.1, 58, 0.8);
    F.sword(m, 0.5, 0.45);
    [43, 49].forEach((n) => F.strings(m, 0.52, n, 1, 0.4));
  }),
  'Hidden Then Detected': room(0.6, 0.3, (m) => {
    [52, 53].forEach((n) => F.strings(m, 0, n, 0.9, 0.3));
    F.taiko(m, 0.85, 1, 62);
    [64, 70].forEach((n) => F.brass(m, 0.85, n, 0.8, 0.45));
    F.cymbal(m, 0.85, 0.35);
  }),
  'Cheese Summoned': tavern((m) => {
    rise(m, 0, 0.35, 0.3);
    m.add(env(osc(0.12, path([0, 500], [0.12, 180])), 0.002, 4), 0.35, 0.8);
    F.thud(m, 0.47, 0.8, 130);
    [72, 76, 79, 84].forEach((n, i) => F.lute(m, 0.6 + i * 0.09, n, 0.6, 0.55));
  }),
  'Fast Travel': hall((m) => {
    F.whoosh(m, 0, 0.9, 0.7, 250, 2500, 0.8);
    times(4, (i) => F.step(m, 0.9 + i * 0.26, 0.5, 0.9 + (i % 2) * 0.2));
    [57, 64, 69].forEach((n) => F.strings(m, 0.2, n, 1.6, 0.25));
  }),
  'Wagon Ride': outdoors((m) => {
    F.hooves(m, 0, 2.2, 0.55);
    m.add(gainCurve(filter(noise(2.2, 'brown', 249), 'low', 400), (t) => 0.7 + 0.3 * Math.sin(t * 23)), 0, 0.5);
    times(5, (i) => m.add(env(filter(osc(0.16, path([0, 260 + i * 20], [0.16, 330]), 'saw'), 'band', 900, 6), 0.05, 2), 0.2 + i * 0.42, 0.25));
  }),
  'Sovngarde Hall': cavern((m) => {
    [43, 50, 55, 62].forEach((n) => F.choir(m, 0, n, 2.8, 0.38));
    F.brass(m, 0.5, 55, 1.8, 0.25);
    F.taiko(m, 0, 0.8, 55);
    F.taiko(m, 1.4, 0.8, 55);
  }),
  'Companions March': outdoors((m) => {
    times(8, (i) => {
      F.step(m, i * 0.3, 0.9, 0.8);
      F.chain(m, i * 0.3, 0.08, 0.12);
      if (i % 2 === 0) F.taiko(m, i * 0.3, 0.5, 70);
    });
    [[45, 0, 0.55], [52, 0.6, 0.55], [50, 1.2, 1]].forEach(([n, at, long]) => F.choir(m, at!, n!, long!, 0.35, 'o'));
  }),
  'Nightingale Call': room(0.8, 0.45, (m) => {
    const trill = (at: number, f: number, pan: number): void => times(7, (i) => m.add(env(osc(0.07, path([0, f * 0.9], [0.03, f * 1.25], [0.07, f])), 0.006, 3), at + i * 0.065, 0.3, pan));
    trill(0, 3300, -0.4);
    trill(0.65, 2700, 0.4);
    trill(1.25, 3900, 0);
    F.strings(m, 0, 57, 2, 0.15);
  }),
  'Atronach Spark': cavern((m) => {
    F.zap(m, 0, 0.5, 0.8);
    F.zap(m, 0.4, 0.3, 0.5);
    F.boom(m, 0.55, 0.9, 50);
    F.debris(m, 0.55, 0.8, 30, 2000, 8000, 0.2, 250);
  }),
  'Frost Spell': hall((m) => {
    m.add(env(filter(noise(1.3, 'white', 251), 'band', path([0, 9000], [1.3, 3200]), 2), 0.15, 2.5), 0, 0.8);
    F.debris(m, 0.2, 1, 55, 4000, 11000, 0.16, 252);
    F.glass(m, 1.0, 0.35);
  }),
  'Flame Spell': outdoors((m) => {
    F.whoosh(m, 0, 0.45, 0.9, 200, 1800);
    F.fire(m, 0.2, 1.3, 0.9);
    F.boom(m, 0.42, 0.6);
  }),
  'Healing Hands': hall((m) => {
    [60, 64, 67, 72].forEach((n, i) => F.chime(m, i * 0.14, n + 12, 0.35, 2));
    [48, 55, 64].forEach((n) => F.choir(m, 0, n, 1.8, 0.25, 'u'));
    m.add(gainCurve(filter(noise(1.6, 'pink', 253), 'band', 3200, 4), path([0, 0], [0.7, 1], [1.6, 0])), 0, 0.5);
  }),
  'Iron War Horn': cavern((m) => {
    F.brass(m, 0, 38, 1.9, 0.9);
    F.brass(m, 0.01, 26, 1.9, 0.7);
    F.brass(m, 0.05, 45, 1.8, 0.35, 0.4);
    F.iron(m, 0, 160, 0.25, 1);
  }),
  'Steel Unsheathed': cavern((m) => F.sword(m, 0, 1)),
  'Temple Bell': cavern((m) => F.bell(m, 0, 165, 1, 3.6)),
  'Bard Encore': tavern((m) => {
    [[67, 0], [71, 0.14], [74, 0.28], [79, 0.42], [76, 0.62], [79, 0.76]].forEach(([n, at]) => F.lute(m, at!, n!, 0.9, 0.7));
    [55, 59, 62].forEach((n, i) => F.lute(m, 0.95 + i * 0.015, n, 1.2, 0.6));
    F.crowd(m, 1.3, 1.2, 0.45, 'cheer', 14);
  }),
  'Dragon Soul Taken': cavern((m) => {
    F.roar(m, 0, 1.1, 80, 0.7);
    F.whoosh(m, 0.5, 1.3, 1, 150, 4800);
    F.wind(m, 0.5, 1.8, 0.4, 1000);
    [45, 52, 57, 64].forEach((n) => F.choir(m, 1.0, n, 1.8, 0.35, 'o'));
    F.boom(m, 1.75, 1, 34, 1.6);
  }),

  // ---- the arena ---------------------------------------------------------------------------
  'Pure Swish': gym((m) => F.net(m, 0, 1.2)),
  'Rim Rattle': gym((m) => [0, 0.13, 0.23, 0.31, 0.37].forEach((at, i) => F.rim(m, at, 1 - i * 0.16))),
  'Backboard Shatter': gym((m) => {
    F.rim(m, 0, 0.8);
    F.backboard(m, 0, 1);
    F.boom(m, 0, 0.8, 60);
    F.glass(m, 0.08, 1);
    F.crowd(m, 0.5, 1.6, 0.7, 'ooh', 21);
  }),
  'Shot Clock Expired': arena((m) => F.buzzer(m, 0, 1.6, 1, 247)),
  'Halftime Horn': arena((m) => F.buzzer(m, 0, 2.1, 1, 147)),
  'Tip Off': arena((m) => {
    F.crowd(m, 0, 2, 0.35, 'murmur', 22);
    F.whistle(m, 0.2, 0.45, 0.9);
    F.squeak(m, 0.75, 0.6);
    F.bounce(m, 1.0, 0.6, 1.3);
  }),
  'Technical Foul': gym((m) => {
    F.whistle(m, 0, 0.18, 0.8);
    F.whistle(m, 0.26, 0.75, 0.9);
    F.crowd(m, 0.9, 1.4, 0.55, 'boo', 23);
  }),
  'Travel Call': gym((m) => {
    times(4, (i) => F.step(m, i * 0.14, 0.7, 1.1));
    F.whistle(m, 0.65, 0.5, 0.9);
  }),
  'Sneaker Screech': gym((m) => {
    F.squeak(m, 0, 1, 1700, 0.32);
    F.squeak(m, 0.36, 0.5, 2500, 0.08);
  }),
  Crossover: gym((m) => {
    F.bounce(m, 0, 0.9);
    F.squeak(m, 0.12, 0.7, 2000);
    F.bounce(m, 0.24, 1, 1.05);
    F.squeak(m, 0.36, 0.8, 2600);
    F.bounce(m, 0.52, 0.9);
    F.squeak(m, 0.6, 0.9, 1800, 0.18);
  }),
  'Between the Legs': gym((m) => [0, 0.2, 0.4, 0.6, 0.8].forEach((at, i) => {
    F.bounce(m, at, 0.95, i % 2 ? 1.08 : 0.96);
    F.whoosh(m, at + 0.06, 0.1, 0.18, 600, 1800, i % 2 ? 0.6 : -0.6);
  })),
  'Hard Dribble': gym((m) => [0, 0.27, 0.54, 0.81].forEach((at) => {
    F.bounce(m, at, 1.3, 0.85);
    F.thud(m, at, 0.5);
  })),
  'Alley Oop': arena((m) => {
    F.whoosh(m, 0, 0.55, 0.6, 400, 2800, 0.7);
    F.rim(m, 0.55, 1);
    F.boom(m, 0.55, 0.9, 62);
    F.crowd(m, 0.68, 1.7, 1, 'cheer', 24);
  }),
  'Poster Dunk': arena((m) => {
    F.squeak(m, 0, 0.6);
    F.whoosh(m, 0.1, 0.4, 0.8, 200, 1800);
    F.rim(m, 0.48, 1.1);
    F.backboard(m, 0.48, 1);
    F.boom(m, 0.48, 1.3, 55);
    F.crowd(m, 0.65, 2, 1.1, 'cheer', 25);
  }),
  Tomahawk: arena((m) => {
    F.step(m, 0, 0.8);
    F.step(m, 0.16, 0.9);
    F.whoosh(m, 0.25, 0.35, 1, 150, 2400);
    F.rim(m, 0.56, 1.2);
    F.boom(m, 0.56, 1.2, 50);
    F.net(m, 0.6, 0.6);
    F.crowd(m, 0.75, 1.7, 0.8, 'ooh', 26);
  }),
  'Three from Downtown': arena((m) => {
    F.net(m, 0, 1);
    [72, 76, 79].forEach((n, i) => F.organ(m, 0.3 + i * 0.1, n, i === 2 ? 0.5 : 0.09, 0.4));
    F.crowd(m, 0.35, 1.7, 0.8, 'cheer', 27);
  }),
  'Buzzer Beater': arena((m) => {
    F.whoosh(m, 0, 0.5, 0.5, 500, 2500);
    F.buzzer(m, 0.2, 0.9, 0.55);
    F.net(m, 0.85, 1.2);
    F.crowd(m, 1.05, 2.4, 1.3, 'cheer', 28);
  }),
  'And One': arena((m) => {
    F.rim(m, 0, 0.6);
    F.net(m, 0.1, 0.8);
    F.whistle(m, 0.3, 0.4, 0.8);
    F.crowd(m, 0.55, 1.6, 0.9, 'cheer', 29);
    F.clap(m, 0.6, 0.5);
  }),
  'Defense Chant': arena((m) => [0, 0.86, 1.72].forEach((at, k) => {
    F.crowd(m, at, 0.34, 0.9, 'murmur', 30 + k);
    F.speak(m, at, 0.3, 150, ['i', 'i'], 0.5);
    F.speak(m, at + 0.3, 0.26, 130, ['e', 'uh'], 0.5);
    F.clap(m, at + 0.6, 0.9);
    F.taiko(m, at + 0.6, 0.5);
  })),
  'Arena Organ Charge': arena((m) => {
    F.play(m, F.organ, [[55, 0, 0.1], [60, 0.11, 0.1], [64, 0.22, 0.1], [67, 0.33, 0.26], [64, 0.62, 0.1], [67, 0.73, 0.5]], 0.5);
    F.speak(m, 1.3, 0.35, 200, ['a', 'a'], 0.8);
    F.crowd(m, 1.3, 0.9, 0.9, 'cheer', 33);
  }),
  'Organ Riff': arena((m) => F.play(m, F.organ, [[65, 0, 0.14], [68, 0.15, 0.14], [70, 0.3, 0.2], [68, 0.55, 0.1], [70, 0.66, 0.1], [72, 0.78, 0.3], [70, 1.12, 0.14], [65, 1.28, 0.6]], 0.55)),
  'Crowd Eruption': arena((m) => {
    F.crowd(m, 0, 3, 1, 'cheer', 34);
    F.crowd(m, 0.15, 2.8, 0.9, 'cheer', 35);
    F.boom(m, 0, 0.5);
  }),
  'Road Boos': arena((m) => {
    F.crowd(m, 0, 2.8, 1.1, 'boo', 36);
    F.crowd(m, 0.2, 2.5, 0.8, 'boo', 37);
  }),
  'Road Silence Ooh': arena((m) => F.crowd(m, 0, 2, 1, 'ooh', 38)),
  'Home Court Roar': arena((m) => {
    times(6, (i) => F.taiko(m, i * 0.22, 0.6));
    F.crowd(m, 0.2, 2.8, 1.2, 'cheer', 39);
  }),
  'Airball Chant': arena((m) => [0, 0.95, 1.9].forEach((at, k) => {
    F.crowd(m, at, 0.45, 0.6, 'ooh', 40 + k);
    F.speak(m, at, 0.38, 196, ['e', 'r'], 0.6, {}, -0.3);
    F.speak(m, at + 0.44, 0.4, 165, ['o', 'uh'], 0.6, {}, 0.3);
  })),
  'Clank City': gym((m) => {
    F.rim(m, 0, 1);
    F.rim(m, 0.34, 0.8);
    F.backboard(m, 0.56, 0.7);
    F.rim(m, 0.8, 0.45);
  }),
  'Off the Glass': gym((m) => {
    F.backboard(m, 0, 1);
    F.net(m, 0.28, 0.9);
    F.bounce(m, 0.85, 0.6);
  }),
  'Ankles Gone': arena((m) => {
    F.squeak(m, 0, 0.9, 2200, 0.2);
    F.squeak(m, 0.24, 0.9, 1600, 0.3);
    F.thud(m, 0.6, 1);
    F.crowd(m, 0.65, 1.8, 1.1, 'ooh', 43);
  }),
  'Splash Zone': gym((m) => {
    F.net(m, 0, 1);
    F.water(m, 0.05, 1, 0.5);
    F.net(m, 0.55, 0.8);
    F.net(m, 1.0, 0.9);
  }),
  'Heat Check': arena((m) => {
    F.whoosh(m, 0, 0.35, 0.6, 500, 3000);
    F.net(m, 0.35, 1);
    F.fire(m, 0.4, 1.2, 0.8);
    F.crowd(m, 0.5, 1.5, 0.7, 'cheer', 44);
  }),
  'Ice Cold': gym((m) => {
    F.net(m, 0, 0.8);
    m.add(env(filter(noise(0.9, 'white', 254), 'band', path([0, 8000], [0.9, 4000]), 3), 0.1, 3), 0.2, 0.5);
    [88, 95, 100].forEach((n, i) => F.chime(m, 0.25 + i * 0.1, n, 0.3, 1.4));
  }),
  'MVP Chant': arena((m) => [0, 1.0].forEach((at, k) => {
    ['e', 'i', 'i'].forEach((v, i) => {
      for (const [pitch, pan] of [[147, -0.6], [196, 0.6], [110, 0]] as const) F.speak(m, at + i * 0.28, 0.25, pitch * (i === 2 ? 0.94 : 1), [v as 'e', v as 'i'], 0.35, { breath: 0.3, seed: k * 9 + i }, pan);
      F.clap(m, at + i * 0.28, 0.35);
    });
    F.crowd(m, at, 0.9, 0.35, 'murmur', 45 + k);
  })),
  'Banner Raising': fanfare([[60, 0, 0.3], [65, 0.34, 0.3], [69, 0.68, 0.3], [72, 1.02, 1.3]], 0.8),
  'Ring Night': arena((m) => {
    shimmer(m, 0, 84, 14, 0.3);
    [60, 64, 67].forEach((n) => F.brass(m, 0.45, n, 1.4, 0.35));
    F.crowd(m, 0.5, 2, 0.8, 'cheer', 47);
  }),
  'Parade Day': outdoors((m) => {
    times(16, (i) => F.snare(m, i * 0.125, i % 4 ? 0.3 : 0.65, i));
    [[67, 0], [67, 0.25], [72, 0.5], [76, 1], [72, 1.25], [79, 1.5]].forEach(([n, at]) => F.brass(m, at!, n!, 0.22, 0.4));
    F.crowd(m, 0, 2.4, 0.5, 'cheer', 48);
  }),
  'Trophy Lift': arena((m) => {
    rise(m, 0, 0.6, 0.35);
    [55, 62, 67, 71].forEach((n) => F.brass(m, 0.6, n, 1.6, 0.35));
    F.cymbal(m, 0.6, 0.5, 2);
    F.crowd(m, 0.6, 2.2, 1, 'cheer', 49);
  }),
  'Draft Pick': arena((m) => {
    F.bell(m, 0, 784, 0.5, 1.4);
    F.bell(m, 0.16, 1047, 0.45, 1.4);
    F.crowd(m, 0.4, 1.6, 0.5, 'ooh', 50);
  }),
  'Lineup Intro': arena((m) => {
    F.boom(m, 0, 1.2, 45);
    times(8, (i) => F.taiko(m, 0.4 + i * 0.2, 0.4 + i * 0.07));
    [48, 55, 60].forEach((n) => F.organ(m, 0.4, n, 1.7, 0.2));
    F.cymbal(m, 2.0, 0.6);
    F.crowd(m, 1.2, 1.8, 0.8, 'cheer', 51);
  }),
  'Lights Down': arena((m) => {
    F.wood(m, 0, 180, 0.8);
    F.thud(m, 0, 1, 60);
    m.add(gainCurve(osc(1.4, path([0, 190], [1.4, 30]), 'saw'), path([0, 0.6], [1.4, 0])), 0.05, 0.3);
    F.crowd(m, 0.9, 1.6, 0.7, 'cheer', 52);
  }),
  'Game Seven': arena((m) => {
    [[0, 45], [0.5, 45], [1.0, 48], [1.5, 51]].forEach(([at, n]) => {
      F.strings(m, at!, n!, 0.5, 0.6);
      F.taiko(m, at!, 0.9, 60);
    });
    F.crowd(m, 0, 2.6, 0.45, 'murmur', 53);
    F.cymbal(m, 1.9, 0.4);
  }),
  Overtime: arena((m) => {
    F.buzzer(m, 0, 0.45, 0.8);
    F.buzzer(m, 0.6, 0.45, 0.8);
    F.crowd(m, 0.9, 1.7, 0.9, 'cheer', 54);
  }),
  Timeout: arena((m) => {
    F.whistle(m, 0, 0.35, 0.8);
    F.buzzer(m, 0.45, 0.9, 0.55, 185);
  }),
  'Sub Buzzer': gym((m) => F.buzzer(m, 0, 0.55, 0.8, 330)),
  'Free Throw Hush': arena((m) => {
    F.crowd(m, 0, 1.2, 0.22, 'murmur', 55);
    F.bounce(m, 0.25, 0.55);
    F.bounce(m, 0.65, 0.55);
    F.net(m, 1.5, 0.7);
    F.crowd(m, 1.7, 1, 0.6, 'cheer', 56);
  }),
  Stepback: gym((m) => {
    F.bounce(m, 0, 0.9);
    F.squeak(m, 0.14, 1, 1750, 0.16);
    F.step(m, 0.36, 0.8);
    F.step(m, 0.44, 0.7);
    F.whoosh(m, 0.55, 0.3, 0.35, 500, 2200);
  }),
  'No Look Pass': gym((m) => {
    F.whoosh(m, 0, 0.25, 0.8, 500, 3200, 0.9);
    F.bounce(m, 0.24, 0.35, 1.4);
    F.net(m, 0.55, 0.7);
  }),
  'Block Party': arena((m) => {
    F.whoosh(m, 0, 0.18, 0.5, 600, 2500);
    F.bounce(m, 0.18, 1.6, 0.9);
    F.boom(m, 0.18, 0.9, 70, 0.5);
    F.bounce(m, 0.62, 0.6, 1.1);
    F.crowd(m, 0.3, 1.7, 1, 'ooh', 57);
  }),
  'Full Court Press': gym((m) => {
    times(10, (i) => F.squeak(m, i * 0.11, 0.35 + (i % 3) * 0.15, 1600 + ((i * 370) % 1200), 0.07));
    times(5, (i) => F.bounce(m, i * 0.24, 0.8));
    F.clap(m, 1.25, 0.6);
  }),
  'Mascot Spring': arena((m) => {
    const wobble = (t: number): number => 200 + 220 * Math.sin(t * 2 * Math.PI * 11) * Math.exp(-t * 3) + t * 260;
    m.add(env(sum(osc(0.9, wobble), [osc(0.9, (t) => wobble(t) * 2.6), 0.3]), 0.002, 3), 0, 0.7);
    F.clap(m, 0.75, 0.6);
    F.crowd(m, 0.8, 1.2, 0.5, 'cheer', 58);
  }),

  // ---- the heartland -----------------------------------------------------------------------
  'Liberty Bell': outdoors((m) => [0, 1.0].forEach((at) => F.bell(m, at, 311, 1, 3))),
  'Eagle Screech': outdoors((m) => {
    F.wind(m, 0, 1.8, 0.15, 900);
    F.screech(m, 0.1, 1);
  }),
  'Fourth of July': outdoors((m) => {
    [0, 0.45, 0.8].forEach((at, i) => firework(m, at, i));
    F.crowd(m, 1.6, 1.4, 0.45, 'cheer', 59);
  }),
  'Grand Finale': outdoors((m) => {
    times(7, (i) => firework(m, i * 0.22, i));
    F.crowd(m, 1.4, 2, 0.6, 'cheer', 60);
  }),
  'Bottle Rocket': outdoors((m) => firework(m, 0, 4)),
  'Marching Band': outdoors((m) => {
    times(16, (i) => F.snare(m, i * 0.13, i % 4 ? 0.3 : 0.6, i));
    times(4, (i) => F.taiko(m, i * 0.52, 0.6, 75));
    [[65, 0, 0.24], [69, 0.26, 0.24], [72, 0.52, 0.36], [69, 0.92, 0.1], [72, 1.04, 0.1], [77, 1.3, 0.8]].forEach(([n, at, long]) => {
      F.brass(m, at!, n!, long!, 0.45, -0.3);
      F.brass(m, at!, n! - 8, long!, 0.3, 0.3);
    });
    F.cymbal(m, 1.3, 0.4);
  }),
  'Fife and Drum': outdoors((m) => {
    [[86, 0], [88, 0.16], [90, 0.32], [86, 0.48], [93, 0.64], [90, 0.88], [88, 1.04], [86, 1.2]].forEach(([n, at]) => F.flute(m, at!, n!, at === 1.2 ? 0.7 : 0.16, 0.6));
    times(20, (i) => F.snare(m, i * 0.08, i % 4 ? 0.18 : 0.5, i));
  }),
  'Yankee Tune': outdoors((m) => [[72, 0], [72, 0.16], [74, 0.32], [76, 0.48], [72, 0.64], [76, 0.8], [74, 0.96], [67, 1.12]].forEach(([n, at]) => {
    F.flute(m, at!, n! + 12, 0.15, 0.55);
    F.snare(m, at!, 0.2);
  })),
  Reveille: outdoors((m) => [[55, 0, 0.1], [60, 0.12, 0.12], [64, 0.26, 0.1], [60, 0.38, 0.1], [67, 0.5, 0.26], [64, 0.8, 0.1], [60, 0.92, 0.1], [55, 1.04, 0.2], [67, 1.3, 0.8]].forEach(([n, at, long]) => F.brass(m, at!, n! + 7, long!, 0.6))),
  'Taps at Dusk': room(0.9, 0.5, (m) => [[55, 0, 0.3], [55, 0.34, 0.14], [60, 0.52, 1], [55, 1.6, 0.3], [60, 1.94, 0.14], [64, 2.12, 1.4]].forEach(([n, at, long]) => F.brass(m, at!, n! + 7, long!, 0.5))),
  'Cavalry Charge': outdoors((m) => {
    F.hooves(m, 0, 2.3, 0.5, 0.11);
    [[60, 0], [64, 0.13], [67, 0.26], [72, 0.39], [67, 0.65], [72, 0.78]].forEach(([n, at]) => F.brass(m, at!, n! + 7, at === 0.78 ? 0.8 : 0.12, 0.6));
  }),
  'Steam Train': outdoors((m) => {
    [[0, 0.5], [0.62, 1]].forEach(([at, long]) => [63, 67, 70, 75].forEach((n) => F.flute(m, at!, n, long!, 0.4)));
    times(16, (i) => m.add(env(filter(noise(0.11, 'pink', i), 'band', i % 4 ? 900 : 1400, 0.8), 0.015, 4), 0.3 + i * (0.17 - i * 0.004), i % 4 ? 0.6 : 1));
  }),
  'Golden Spike': outdoors((m) => [0, 0.45, 0.9].forEach((at, i) => F.anvil(m, at, 0.6 + i * 0.2))),
  'Gold Panned': tavern((m) => {
    F.water(m, 0, 1.3, 0.5);
    F.debris(m, 0.1, 0.9, 40, 1500, 5000, 0.14, 255);
    F.coins(m, 0.95, 6, 0.55, 0.3);
    F.chime(m, 1.2, 91, 0.3);
  }),
  'Saloon Piano': tavern((m) => {
    [[72, 0], [76, 0.1], [79, 0.2], [81, 0.3], [79, 0.46], [76, 0.56], [72, 0.72], [74, 0.84], [76, 0.96]].forEach(([n, at]) => F.piano(m, at!, n!, 0.7, 0.55));
    [[48, 0], [55, 0.24], [53, 0.48], [55, 0.72], [48, 0.96]].forEach(([n, at]) => F.piano(m, at!, n!, 0.8, 0.5));
  }),
  'Banjo Breakdown': tavern((m) => {
    const roll = [62, 67, 71, 74, 71, 67];
    times(18, (i) => F.banjo(m, i * 0.085, roll[i % 6]! + (i > 11 ? 5 : i > 5 ? 2 : 0), i % 3 ? 0.5 : 0.75, Math.sin(i) * 0.4));
    [55, 62, 67].forEach((n) => F.banjo(m, 1.6, n, 0.8));
  }),
  'Front Porch Pickin': outdoors((m) => {
    [[55, 0], [62, 0.2], [59, 0.4], [62, 0.6], [57, 0.8], [64, 1], [62, 1.2], [67, 1.4]].forEach(([n, at]) => F.banjo(m, at!, n!, 0.65));
    [43, 50, 45, 50].forEach((n, i) => F.lute(m, i * 0.4, n, 0.8, 0.5));
    times(30, (i) => m.add(env(osc(0.02, 4700), 0.004, 2), i * 0.07, 0.05, 0.8));
  }),
  'Coyote Night': outdoors((m) => {
    times(14, (i) => m.add(env(osc(0.025, 4500), 0.005, 2), i * 0.16, 0.12, 0.7));
    [0, 0.16, 0.34].forEach((at) => F.speak(m, at, 0.14, path([0, 520], [0.14, 700]), ['a', 'i'], 0.5, { breath: 0.1 }, -0.3));
    F.howl(m, 0.52, 520, 1.6, 0.75, -0.2);
  }),
  'Prairie Thunder': outdoors((m) => {
    F.wind(m, 0, 3, 0.35, 450);
    F.thunder(m, 0.3, 1);
  }),
  'Bison Stampede': outdoors((m) => {
    times(36, (i) => F.thud(m, i * 0.065 + Math.sin(i * 7) * 0.02, 0.25 + Math.sin((i / 36) * Math.PI) * 0.8, 55 + (i % 5) * 9));
    m.add(gainCurve(filter(noise(2.5, 'brown', 256), 'low', 300), path([0, 0], [1.2, 1], [2.5, 0])), 0, 1);
    F.speak(m, 0.9, 0.8, path([0, 95], [0.8, 75]), ['m', 'o', 'u'], 0.6, { tract: 0.7, rough: 0.5 });
  }),
  'Rodeo Buzzer': arena((m) => {
    F.buzzer(m, 0, 0.9, 0.9, 196);
    F.crowd(m, 0.7, 1.6, 0.8, 'cheer', 61);
  }),
  'Bull Loose': outdoors((m) => {
    F.wood(m, 0, 140, 1);
    F.speak(m, 0.15, 1, path([0, 90], [0.3, 140], [1, 80]), ['m', 'o', 'o', 'u'], 1, { tract: 0.72, rough: 0.6, breath: 0.3 });
    F.hooves(m, 1.05, 1, 0.8, 0.1);
  }),
  'Grizzly Growl': cavern((m) => F.roar(m, 0, 1.7, 85, 1, 63)),
  'Bayou Frogs': outdoors((m) => {
    times(9, (i) => {
      const f = [95, 130, 180][i % 3]!;
      F.speak(m, i * 0.21, 0.16, path([0, f], [0.16, f * 1.3]), ['r', 'o'], 0.55, { rough: 1, tract: 0.9 + (i % 3) * 0.2, seed: i }, Math.sin(i * 2.3));
    });
    times(20, (i) => m.add(env(osc(0.02, 5200), 0.004, 2), i * 0.11, 0.06, -0.8));
  }),
  'Cicada Summer': outdoors((m) => {
    for (const [f, pan] of [[5200, -0.6], [6100, 0.6]] as const) m.add(gainCurve(filter(noise(2.6, 'white', f), 'band', f, 9), (t) => Math.sin((Math.min(t, 2.6) / 2.6) * Math.PI) * (0.6 + 0.4 * Math.sign(Math.sin(t * 2 * Math.PI * 58)))), 0, 1.4, pan);
  }),
  'Church Social': hall((m) => {
    [[60, 64, 67], [65, 69, 72], [60, 64, 67]].forEach((chord, i) => chord.forEach((n) => F.choir(m, i * 0.62, n, i === 2 ? 1.4 : 0.66, 0.28, i === 2 ? 'e' : 'a')));
    [48, 53, 48].forEach((n, i) => F.piano(m, i * 0.62, n, 1, 0.4));
  }),
  'Gospel Lift': hall((m) => {
    [[55, 0], [59, 0.45], [60, 0.9]].forEach(([n, at]) => [n!, n! + 7, n! + 16].forEach((x) => F.choir(m, at!, x, at === 0.9 ? 1.8 : 0.5, 0.25, 'a')));
    times(6, (i) => F.clap(m, 0.22 + i * 0.45, 0.45));
    [43, 47, 48].forEach((n, i) => F.organ(m, i * 0.45, n, i === 2 ? 1.6 : 0.45, 0.25));
  }),
  'Town Crier': outdoors((m) => {
    times(3, (i) => F.bell(m, i * 0.2, 988, 0.5, 0.7));
    F.speak(m, 0.7, 0.34, 196, ['i', 'e'], 0.9, { breath: 0.1, tract: 0.95 });
    F.speak(m, 1.1, 0.7, path([0, 220], [0.3, 247], [0.7, 185]), ['i', 'e', 'e'], 1, { breath: 0.1, tract: 0.95 });
  }),
  'Auctioneer Hey': tavern((m) => {
    times(16, (i) => F.speak(m, i * 0.085, 0.085, 185 + (i % 4) * 22, [(['a', 'i', 'o', 'e'] as const)[i % 4]!, (['uh', 'a', 'e', 'o'] as const)[i % 4]!], 0.7, { breath: 0.1, seed: i }));
    F.speak(m, 1.42, 0.55, path([0, 230], [0.2, 300], [0.55, 220]), ['o', 'u'], 1, {});
    F.wood(m, 2.0, 380, 1);
  }),
  'Cattle Drive': outdoors((m) => {
    F.speak(m, 0, 0.8, path([0, 260], [0.2, 420], [0.5, 380], [0.8, 230]), ['i', 'a', 'o'], 0.9, { breath: 0.1 });
    F.hooves(m, 0.5, 1.8, 0.4);
    F.speak(m, 1.1, 0.9, path([0, 100], [0.9, 82]), ['m', 'u', 'u'], 0.7, { tract: 0.72, rough: 0.3 }, 0.5);
  }),
  'Rocket Launch': outdoors((m) => {
    times(3, (i) => m.add(env(osc(0.12, 900), 0.005, 1), i * 0.3, 0.2));
    const burn = path([0, 0], [0.5, 1], [2, 0.8], [2.8, 0]);
    m.add(gainCurve(drive(filter(noise(2.8, 'brown', 257), 'low', path([0, 250], [1.2, 2200], [2.8, 500])), 2), burn), 0.9, 1.4);
    m.add(gainCurve(filter(noise(2.8, 'white', 258), 'band', 2600, 0.5), (t) => burn(t) * (0.6 + 0.4 * Math.sin(t * 90) * Math.sin(t * 37))), 0.9, 0.45);
    F.boom(m, 0.9, 0.8, 34, 2);
  }),
  'Moon Landing Beep': room(0.3, 0.12, (m) => {
    const hiss = (at: number, long: number, g: number): void => void m.add(env(filter(noise(long, 'white', 259), 'band', 1800, 1), 0.01, 1, long), at, g);
    hiss(0, 1.9, 0.18);
    m.add(env(osc(0.25, 2525), 0.004, 0.3, 0.2), 0.1, 0.4);
    times(7, (i) => F.speak(m, 0.55 + i * 0.13, 0.12, 120 + (i % 3) * 14, [(['a', 'o', 'e'] as const)[i % 3]!, 'uh'], 0.4, { tract: 1.2, breath: 0.2, seed: i }));
    m.add(env(osc(0.25, 2475), 0.004, 0.3, 0.2), 1.6, 0.4);
  }),
  'Mission Control': room(0.3, 0.15, (m) => {
    times(5, (i) => m.add(env(osc(0.09, i % 2 ? 1400 : 1050, 'square'), 0.004, 1, 0.07), i * 0.16, 0.2));
    times(14, (i) => F.wood(m, 0.8 + i * 0.07 + (i % 3) * 0.015, 1800 + (i % 4) * 300, 0.18));
    m.add(env(filter(noise(0.9, 'white', 260), 'band', 2200, 2), 0.02, 1, 0.8), 0.9, 0.15);
  }),
  'Route 66 Roll By': outdoors((m) => engine(m, 0, 2.4, path([0, 60], [1.1, 90], [1.3, 66], [2.4, 55]), (t) => Math.exp(-((t - 1.15) ** 2) * 2.4), path([0, -1], [2.4, 1]))),
  'Muscle Car': outdoors((m) => {
    engine(m, 0, 2.6, path([0, 30], [0.3, 92], [0.55, 45], [0.8, 110], [1.05, 50], [1.3, 40], [2.6, 165]), path([0, 0.7], [0.3, 1], [0.8, 1], [1.3, 0.6], [2.3, 1], [2.6, 0]), () => 0);
    F.squeak(m, 1.3, 0.3, 1100, 0.45);
  }),
  'Diner Order Up': tavern((m) => {
    F.bell(m, 0, 1976, 0.8, 1.4);
    F.bell(m, 0.22, 1976, 0.7, 1.4);
    F.wood(m, 0.6, 900, 0.4);
    F.crowd(m, 0.2, 1.2, 0.18, 'murmur', 64);
  }),
  Jukebox: tavern((m) => {
    F.coins(m, 0, 1, 0.6, 0.01);
    F.wood(m, 0.22, 400, 0.4);
    m.add(env(filter(noise(0.3, 'white', 261), 'high', 3000), 0.02, 2), 0.35, 0.18);
    [[64, 0], [67, 0.16], [69, 0.32], [71, 0.48], [69, 0.72], [67, 0.88], [64, 1.04]].forEach(([n, at]) => F.piano(m, 0.6 + at!, n! + 5, 0.6, 0.5));
    [40, 47, 45, 47].forEach((n, i) => F.lute(m, 0.6 + i * 0.32, n + 5, 0.5, 0.7));
    times(8, (i) => F.snare(m, 0.76 + i * 0.16, 0.18, i));
  }),
  'Ballgame Organ': arena((m) => {
    F.play(m, F.organ, [[60, 0, 0.3], [72, 0.32, 0.14], [69, 0.48, 0.14], [67, 0.64, 0.14], [64, 0.8, 0.14], [67, 0.96, 0.46], [62, 1.45, 0.7]], 0.5);
    F.crowd(m, 0, 2.3, 0.25, 'murmur', 65);
  }),
  'Crack of the Bat': arena((m) => {
    F.whoosh(m, 0, 0.14, 0.4, 500, 3000);
    F.wood(m, 0.14, 870, 1.4);
    m.add(env(filter(noise(0.025, 'white', 262), 'high', 1500), 0.0003, 5), 0.14, 1.6);
    F.thud(m, 0.14, 0.7);
    F.crowd(m, 0.4, 2, 0.9, 'cheer', 66);
  }),
  'Stadium Wave': arena((m) => [0, 0.45, 0.9, 1.35].forEach((at, i) => {
    F.crowd(m, at, 1.0, 0.75, 'ooh', 67 + i);
    F.whoosh(m, at, 0.9, 0.3, 300, 2000, -0.9 + i * 0.6);
  })),
  'Election Night': arena((m) => {
    F.wood(m, 0, 250, 0.8);
    [62, 66, 69, 74].forEach((n) => F.brass(m, 0.15, n, 1.3, 0.3));
    F.cymbal(m, 0.15, 0.4);
    F.crowd(m, 0.3, 2.4, 1, 'cheer', 71);
  }),
  'Gavel Bang': hall((m) => [0, 0.36, 0.72].forEach((at) => {
    F.wood(m, at, 290, 1.3);
    F.thud(m, at, 0.6, 110);
  })),
  'Quill Signature': room(0.3, 0.15, (m) => {
    [[0, 0.24], [0.3, 0.14], [0.48, 0.3], [0.84, 0.5]].forEach(([at, long], i) => m.add(gainCurve(filter(noise(long!, 'white', 263 + i), 'band', path([0, 3200], [long! / 2, 5600], [long!, 3600]), 2.5), (t) => Math.sin((Math.min(t, long!) / long!) * Math.PI) * (0.55 + 0.45 * Math.sin(t * 190))), at!, 0.8));
    F.wood(m, 1.45, 600, 0.2);
  }),
  'Tea Overboard': outdoors((m) => {
    F.wood(m, 0, 220, 0.9);
    F.whoosh(m, 0.1, 0.4, 0.4, 300, 1200);
    F.water(m, 0.45, 1.5, 1);
    F.thud(m, 0.45, 0.9);
    F.crowd(m, 0.8, 1.3, 0.4, 'cheer', 72);
  }),
  'Minuteman Alert': outdoors((m) => {
    F.hooves(m, 0, 1.4, 0.55, 0.11);
    F.bell(m, 0.5, 659, 0.6, 1);
    F.bell(m, 0.85, 659, 0.6, 1);
    F.speak(m, 1.2, 0.8, path([0, 190], [0.2, 250], [0.8, 180]), ['o', 'a', 'uh'], 0.9, { breath: 0.2, rough: 0.2 });
  }),
  'Lighthouse Horn': cavern((m) => [0, 1.3].forEach((at) => {
    F.brass(m, at, 31, 1, 1);
    F.brass(m, at, 43, 1, 0.5);
    F.water(m, at, 1, 0.15);
  })),
  'Old Faithful': outdoors((m) => {
    m.add(gainCurve(filter(noise(2.6, 'white', 264), 'band', path([0, 600], [0.8, 3800], [2.6, 1800]), 0.6), path([0, 0], [0.9, 1], [1.7, 0.8], [2.6, 0])), 0, 1.3);
    F.water(m, 0.2, 2.2, 0.6);
    m.add(gainCurve(filter(noise(2.6, 'brown', 265), 'low', 300), path([0, 0], [0.7, 1], [2.6, 0])), 0, 0.8);
  }),
  'Canyon Echo': dry((m) => {
    const call = (at: number, g: number, pan: number): void => {
      F.speak(m, at, 0.2, 300, ['e', 'e'], g, { breath: 0.1 }, pan);
      F.speak(m, at + 0.22, 0.4, path([0, 370], [0.4, 280]), ['o', 'u'], g, { breath: 0.1 }, pan);
    };
    [1, 0.5, 0.27, 0.14, 0.07].forEach((g, i) => call(i * 0.72, g, i % 2 ? 0.6 : -0.4));
    m.reverb(0.8, 0.35);
  }),
  'Snowbird Chime': hall((m) => {
    F.wind(m, 0, 2, 0.12, 1500);
    [91, 88, 84, 88, 93].forEach((n, i) => F.chime(m, i * 0.22, n, 0.35, 1.8, Math.sin(i * 2)));
  }),
  'Stars and Sparkle': room(0.6, 0.35, (m) => {
    [67, 72, 76, 79, 84].forEach((n, i) => F.chime(m, i * 0.07, n + 12, 0.4));
    F.debris(m, 0.3, 1.1, 60, 6000, 12000, 0.1, 266);
  }),
};

function firework(m: Mix, at: number, i: number): void {
  const pan = Math.sin(i * 2.4) * 0.8;
  const lift = 0.45;
  m.add(env(sum(osc(lift, path([0, 700], [lift, 2100 + (i % 3) * 300])), [filter(noise(lift, 'white', 300 + i), 'band', path([0, 1500], [lift, 4500]), 6), 2]), 0.1, 1, lift), at, 0.14, pan);
  F.boom(m, at + lift + 0.06, 0.8, 58 + (i % 3) * 12, 0.7);
  m.add(env(filter(noise(0.25, 'white', 310 + i), 'band', 2200, 0.5), 0.001, 5), at + lift + 0.06, 0.8, pan);
  F.debris(m, at + lift + 0.2, 0.9, 45, 2000, 9000, 0.22, 320 + i);
}

/** Eight cylinders: a train of bangs through an exhaust. */
function engine(m: Mix, at: number, long: number, rate: (t: number) => number, level: (t: number) => number, pan: (t: number) => number): void {
  const random = rng(331);
  const firing = osc(long, (t) => rate(t) * 2, 'saw');
  const lope = osc(long, (t) => rate(t) / 2, 'sine');
  const raw = firing.map((v, i) => v * (0.7 + 0.3 * lope[i]!) + (random() - 0.5) * 0.7 * Math.max(0, v)) as Float32Array<ArrayBuffer>;
  const pipes = sum([filter(raw, 'low', 420, 1.2), 1.5], [filter(raw, 'band', 140, 3), 1.6], [filter(drive(raw.slice(), 4), 'band', 1100, 1.5), 0.35]);
  const shaped = gainCurve(pipes, level);
  const steps = 12;
  const part = Math.floor(shaped.length / steps);
  for (let i = 0; i < steps; i++) m.add(shaped.slice(i * part, i === steps - 1 ? shaped.length : (i + 1) * part), at + (i * part) / 32000, 0.6, pan((i * long) / steps));
}

/** The voices the emotes make; not sold on their own. */
export const VOICE_RECIPES: Record<string, Cue> = {
  'voice-laugh': tavern((m) => [0, 0.14, 0.28, 0.42, 0.56].forEach((at, i) => F.speak(m, at, 0.11, path([0, 330 - i * 22], [0.11, 250 - i * 18]), ['a', 'e'], 0.9, { breath: 0.35, seed: i }))),
  'voice-cry': tavern((m) => [0, 0.55].forEach((at) => F.speak(m, at, 0.5, path([0, 420], [0.12, 500], [0.5, 270]), ['u', 'a', 'u'], 0.8, { vibrato: 0.07, breath: 0.35 }))),
  'voice-rage': tavern((m) => F.speak(m, 0, 0.75, path([0, 120], [0.15, 190], [0.75, 130]), ['a', 'a', 'r'], 1, { rough: 0.9, breath: 0.4, tract: 0.85 })),
  'voice-smug': tavern((m) => {
    F.speak(m, 0, 0.2, path([0, 190], [0.2, 240]), ['m', 'm'], 0.8, { breath: 0.1 });
    F.speak(m, 0.28, 0.45, path([0, 210], [0.2, 170], [0.45, 195]), ['m', 'm'], 0.8, { breath: 0.1 });
  }),
  'voice-shock': tavern((m) => F.speak(m, 0, 0.45, path([0, 220], [0.25, 540], [0.45, 480]), ['a', 'o'], 0.9, { breath: 0.5 })),
};
