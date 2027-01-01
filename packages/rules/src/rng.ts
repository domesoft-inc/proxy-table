// The game's random numbers: a small seedable generator whose whole state lives in GameState, so
// a game replays exactly from its seed and actions (CR 103.3 and 701.24 shuffles, 103.1 starting
// player). Never Math.random or crypto in this package: the server seeds the state once.
//
// The generator is xoshiro128** (four 32-bit words; public domain, Blackman and Vigna).

/** The generator state: four unsigned 32-bit words, not all zero. Plain JSON. */
export interface RngState { s0: number; s1: number; s2: number; s3: number }

/** Anything carrying a generator; in practice a GameState. */
export interface HasRng { rng: RngState }

const TWO_32 = 0x100000000;
const TWO_21 = 2 ** 21;
const TWO_53 = 2 ** 53;

function rotl(x: number, k: number): number {
  return ((x << k) | (x >>> (32 - k))) >>> 0;
}

/**
 * A generator state from any list of numbers (the server passes a few draws of its own random
 * source; tests pass one small integer). Each number is folded in with a splitmix32 step, so
 * nearby seeds give unrelated streams, and the result is never the all-zero state.
 */
export function seedFrom(numbers: readonly number[]): RngState {
  let h = 0x9e3779b9;
  const mix = (): number => {
    h = (h + 0x9e3779b9) >>> 0;
    let z = h;
    z = Math.imul(z ^ (z >>> 16), 0x21f0aaad);
    z = Math.imul(z ^ (z >>> 15), 0x735a2d97);
    return (z ^ (z >>> 15)) >>> 0;
  };
  for (const n of numbers) {
    // The low word, the high word and the fraction all count; NaN and infinities fold in as 0.
    const whole = Number.isFinite(n) ? Math.floor(n) : 0;
    const frac = Number.isFinite(n) ? Math.floor((n - whole) * TWO_32) : 0;
    h = (h ^ (whole >>> 0)) >>> 0;
    h = mix();
    h = (h ^ (Math.floor(whole / TWO_32) >>> 0) ^ Math.imul(frac >>> 0, 0x85ebca6b)) >>> 0;
    h = mix();
  }
  const state = { s0: mix(), s1: mix(), s2: mix(), s3: mix() };
  if ((state.s0 | state.s1 | state.s2 | state.s3) === 0) state.s0 = 1;
  return state;
}

/** The next unsigned 32-bit number; advances the state. */
export function nextU32(state: HasRng): number {
  const r = state.rng;
  const result = Math.imul(rotl(Math.imul(r.s1, 5) >>> 0, 7), 9) >>> 0;
  const t = (r.s1 << 9) >>> 0;
  let { s0, s1, s2, s3 } = r;
  s2 = (s2 ^ s0) >>> 0;
  s3 = (s3 ^ s1) >>> 0;
  s1 = (s1 ^ s2) >>> 0;
  s0 = (s0 ^ s3) >>> 0;
  s2 = (s2 ^ t) >>> 0;
  s3 = rotl(s3, 11);
  r.s0 = s0;
  r.s1 = s1;
  r.s2 = s2;
  r.s3 = s3;
  return result;
}

/** A uniform whole number in 0..n-1 (no modulo bias). n is a whole number from 1 to 2^53. */
export function nextInt(state: HasRng, n: number): number {
  if (!Number.isInteger(n) || n < 1 || n > TWO_53) throw new Error('nextInt: n must be a whole number from 1 to 2^53, got ' + n);
  if (n > TWO_32) {
    // (A token out of a very large swarm.) Two draws make a number of 53 bits.
    const end = TWO_53 - (TWO_53 % n);
    for (;;) {
      const wide = (nextU32(state) % TWO_21) * TWO_32 + nextU32(state);
      if (wide < end) return wide % n;
    }
  }
  // Reject the draws above the largest multiple of n, so every result is equally likely.
  const limit = TWO_32 - (TWO_32 % n);
  let x = nextU32(state);
  while (x >= limit) x = nextU32(state);
  return x % n;
}

/** Shuffles the array in place (Fisher-Yates) and returns it (CR 701.24a). */
export function shuffle<T>(state: HasRng, array: T[]): T[] {
  for (let i = array.length - 1; i > 0; i--) {
    const j = nextInt(state, i + 1);
    const a = array[i] as T;
    array[i] = array[j] as T;
    array[j] = a;
  }
  return array;
}

/** Each half of an id is one draw from this many values (5 base-36 digits), as in the server's nextIid. */
const ID_PART = 36 ** 5;

/**
 * A random id: prefix plus ten base-36 digits from the game's generator. taken says whether a
 * candidate is in use; a clash (about one in 3.6e15 per draw) draws again.
 */
export function newId(state: HasRng, prefix: string, taken: (id: string) => boolean = () => false): string {
  const part = (): string => nextInt(state, ID_PART).toString(36).padStart(5, '0');
  for (let tries = 0; tries < 16; tries++) {
    const id = prefix + part() + part();
    if (!taken(id)) return id;
  }
  throw new Error('newId: the generator keeps repeating itself');
}

/**
 * A new object id ("o" plus ten digits), unused by any current object. Ids are random and not
 * sequential on purpose: an id that counted up would tell opponents how long ago a card was
 * drawn, and a card entering a hidden zone gets a new one so nobody can link it to what it was
 * (CR 400.7; the same reasoning as nextIid in packages/server/src/game/cards.ts).
 */
export function newObjId(state: HasRng & { objects: Record<string, unknown> }): string {
  return newId(state, 'o', (id) => Object.hasOwn(state.objects, id));
}

/** A new physical-card key ("k" plus ten digits), unused by any card. */
export function newCardKey(state: HasRng & { cards: Record<string, unknown> }): string {
  return newId(state, 'k', (id) => Object.hasOwn(state.cards, id));
}
