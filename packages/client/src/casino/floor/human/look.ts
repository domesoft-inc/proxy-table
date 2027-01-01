// What a person looks like, all from one number: the same number is always the same person.
import { clamp, mix, numbers } from './sculpt.js';

export type Hair = 'short' | 'swept' | 'curls' | 'buzz' | 'bald' | 'long' | 'bob' | 'tail' | 'bun';
export type Outfit = 'tee' | 'hoodie' | 'blazer' | 'shirt' | 'leather' | 'jumper' | 'dealer';
export interface Look {
  seed: number;
  /** 0 for a man's build, 1 for a woman's. */
  fem: number;
  skin: string;
  lips: string;
  eyes: string;
  hair: Hair;
  hairColour: string;
  /** 0 none, 1 stubble, 2 a full beard. */
  beard: number;
  glasses: boolean;
  outfit: Outfit;
  top: string;
  under: string;
  trousers: string;
  shoes: string;
  tall: number;
  heavy: number;
  /** How the face differs from the ordinary, each from -1 to 1. */
  face: { jaw: number; nose: number; bridge: number; brow: number; lips: number; cheeks: number; long: number; eyes: number };
}

const SKINS = [['#f0c8ac', '#c26a62'], ['#e8b48f', '#b85f55'], ['#d79e76', '#a9564b'], ['#b97b53', '#8f463d'], ['#8f5a3a', '#74382f'], ['#66402b', '#5a2b27']] as const;
const HAIRS = ['#17110e', '#2b1a12', '#4a2d1b', '#6e4526', '#a87a42', '#c9a468', '#7d3218', '#8b8782'];
const EYES = ['#5a3a20', '#3f2714', '#4f7a9c', '#5d7a4a', '#7a6a3a', '#6f8796'];
const TOPS = ['#b3202f', '#2f5fae', '#2c7a4b', '#d08a26', '#6c3a9c', '#1c7f86', '#b8447e', '#6f7430', '#e6e1d6', '#30343f'];
const OUTFITS: readonly Outfit[] = ['tee', 'hoodie', 'blazer', 'shirt', 'leather', 'jumper'];

/** A person's number from their name, so that a friend looks the same each time they come in. */
export function numberOf(name: string): number {
  let h = 2166136261;
  for (const c of name) h = Math.imul(h ^ c.codePointAt(0)!, 16777619);
  return h >>> 0;
}

export function lookOf(seed: number, dealer: boolean): Look {
  const r = numbers(seed);
  const pick = <T>(list: readonly T[]): T => list[Math.floor(r() * list.length)]!;
  const give = (): number => clamp(r() + r() - 1, -1, 1);
  const fem = r() < 0.45 ? 1 : 0;
  const tone = Math.floor(r() * SKINS.length);
  const [skin, lips] = SKINS[tone]!;
  const outfit = dealer ? 'dealer' : pick(OUTFITS);
  return {
    seed, fem, skin, lips,
    eyes: tone > 2 ? pick(EYES.slice(0, 2)) : pick(EYES),
    hair: pick<Hair>(fem ? ['long', 'bob', 'tail', 'bun', 'long', 'curls'] : ['short', 'swept', 'curls', 'buzz', 'short', 'swept', 'bald']),
    hairColour: tone > 2 ? pick(HAIRS.slice(0, 3)) : pick(HAIRS),
    beard: fem ? 0 : pick(dealer ? [0, 1, 2] : [0, 0, 1, 1, 2]),
    glasses: r() < 0.22,
    outfit,
    top: outfit === 'leather' ? pick(['#1b1716', '#3d2418']) : outfit === 'blazer' ? pick(['#232b45', '#3b3d44', '#4d2230', '#5a4a38']) : pick(TOPS),
    under: pick(['#f1efe9', '#dfe7f2', '#2a2b30', '#c9d6e6']),
    trousers: dealer ? '#17171c' : outfit === 'blazer' || outfit === 'shirt' ? pick(['#2b2d36', '#8a7553', '#4a4436']) : pick(['#2d3f61', '#3f587f', '#22252e', '#54606e']),
    shoes: dealer || outfit === 'blazer' ? '#15110f' : pick(['#e9e7e2', '#26272c', '#a3342f', '#5b3a22']),
    tall: mix(0.97, 1.05, r()) - fem * 0.055,
    heavy: give(),
    face: { jaw: give() - fem * 0.45, nose: give() - fem * 0.3, bridge: give(), brow: give() - fem * 0.7, lips: give() + fem * 0.4, cheeks: give(), long: give(), eyes: give() * 0.7 + fem * 0.45 },
  };
}
