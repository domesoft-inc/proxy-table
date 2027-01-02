// What lands could produce is worked out until their types no longer change, not only how many they are (CR 106.7).
import { describe, expect, it } from 'vitest';
import { landsCouldProduce } from './couldProduce.js';
import type { CardSpec } from './testing/scenario.js';
import { playTable, readCard } from './testing/play.js';

const land = (name: string, text: string, type = 'Land'): CardSpec => readCard(name, type, '', text);
const grey = readCard('Test Void', 'Artifact', '{1}', 'If a land is tapped for two or more mana, it produces {C} instead of any other type and amount.');
const copies = '{T}: Add one mana of any type that a land you control could produce.';
const seed = land('Test Seed', '{T}: Add {G}.');
const mixer = land('Test Mixer', '{T}: Add {G}. Add one mana of any type that a land you control could produce.');
const fixed = land('Test Mixer', '{T}: Add {C}{C}.');
const follower = land('Test Follower', '{T}: Add {G}.\n' + copies, 'Land — Gate');

describe('lands that hang on each other, with "tapped for two or more mana, it produces {C} instead"', () => {
  // Only the follower is asked about: it is the one Gate.
  const could = (...lands: CardSpec[]): string => {
    const t = playTable({ battlefield: [[], [grey, ...lands]] });
    return landsCouldProduce(t.sc.state, t.sc.lib, 0, { lands: 'opponent', of: 'type', subtype: 'Gate' }).join('');
  };
  it('a land whose one type becomes another is looked at again', () => {
    expect(could(seed, fixed, follower)).toBe('GC');
    expect(could(seed, mixer, follower)).toBe('GC');
  });
});
