import { describe, expect, it } from 'vitest';
import type { TokenSpec } from '../../ir.js';
import { parseWith } from '../testing.js';
import { tokenPhrase } from './token.js';

const kw = (k: string) => ({ kind: 'keyword', kw: k, conf: 'understood' });
const art = (name: 'Treasure' | 'Food' | 'Clue'): TokenSpec => ({ colors: [], supertypes: [], types: ['artifact'], subtypes: [name], abilities: [], predefined: name });

describe('token specs (CR 111.4, 111.10)', () => {
  it.each<[string, unknown]>([
    ['a Treasure token', { spec: art('Treasure'), n: 1 }],
    ['two Food tokens', { spec: art('Food'), n: 2 }],
    ['a Clue token', { spec: art('Clue'), n: 1 }],
    ['a tapped Treasure token', { spec: art('Treasure'), n: 1, tapped: true }],
    ['a 1/1 white Soldier creature token', { spec: { colors: ['W'], supertypes: [], types: ['creature'], subtypes: ['Soldier'], power: 1, toughness: 1, abilities: [] }, n: 1 }],
    ['two 2/2 green Wolf creature tokens', { spec: { colors: ['G'], supertypes: [], types: ['creature'], subtypes: ['Wolf'], power: 2, toughness: 2, abilities: [] }, n: 2 }],
    ['a 1/1 red Goblin creature token with haste', { spec: { colors: ['R'], supertypes: [], types: ['creature'], subtypes: ['Goblin'], power: 1, toughness: 1, abilities: [kw('haste')] }, n: 1 }],
    ['a 4/4 colorless Construct artifact creature token', { spec: { colors: [], supertypes: [], types: ['artifact', 'creature'], subtypes: ['Construct'], power: 4, toughness: 4, abilities: [] }, n: 1 }],
    ['a 3/3 black and red Demon creature token with flying and trample', { spec: { colors: ['B', 'R'], supertypes: [], types: ['creature'], subtypes: ['Demon'], power: 3, toughness: 3, abilities: [kw('flying'), kw('trample')] }, n: 1 }],
    ['a 1/1 white Spirit creature token with flying for each creature you control', { spec: { colors: ['W'], supertypes: [], types: ['creature'], subtypes: ['Spirit'], power: 1, toughness: 1, abilities: [kw('flying')] }, n: { count: { types: ['creature'], controller: 'you' } } }],
    ['a legendary 5/5 red Dragon creature token named Emberjaw with flying', { spec: { name: 'Emberjaw', colors: ['R'], supertypes: ['legendary'], types: ['creature'], subtypes: ['Dragon'], power: 5, toughness: 5, abilities: [kw('flying')] }, n: 1 }],
    ["a 1/1 colorless Thopter artifact creature token with flying that's tapped and attacking", { spec: { colors: [], supertypes: [], types: ['artifact', 'creature'], subtypes: ['Thopter'], power: 1, toughness: 1, abilities: [kw('flying')] }, n: 1, tapped: true, attacking: true }],
    ["a 3/3 green Elk creature token with trample named Buck that's tapped and attacking", { spec: { name: 'Buck', colors: ['G'], supertypes: [], types: ['creature'], subtypes: ['Elk'], power: 3, toughness: 3, abilities: [kw('trample')] }, n: 1, tapped: true, attacking: true }],
    // The name first, for one legendary token that has no name yet (CR 111.4).
    ['Emberjaw, a legendary 5/5 red Dragon creature token with flying', { spec: { name: 'Emberjaw', colors: ['R'], supertypes: ['legendary'], types: ['creature'], subtypes: ['Dragon'], power: 5, toughness: 5, abilities: [kw('flying')] }, n: 1 }],
    ['Old Emberjaw, a legendary 5/5 red Dragon creature token', { spec: { name: 'Old Emberjaw', colors: ['R'], supertypes: ['legendary'], types: ['creature'], subtypes: ['Dragon'], power: 5, toughness: 5, abilities: [] }, n: 1 }],
    ['Emberjaw, a legendary 5/5 red Dragon creature token for each creature you control', { spec: { name: 'Emberjaw', colors: ['R'], supertypes: ['legendary'], types: ['creature'], subtypes: ['Dragon'], power: 5, toughness: 5, abilities: [] }, n: { count: { types: ['creature'], controller: 'you' } } }],
    ['Emberjaw, two legendary 5/5 red Dragon creature tokens for each creature you control', null],
    ['Emberjaw, a 5/5 red Dragon creature token', null],
    ['Emberjaw, two legendary 5/5 red Dragon creature tokens', null],
    ['Emberjaw, a legendary 5/5 red Dragon creature token named Buck', null],
    // A token that is no creature has no power or toughness, and a predefined one is never spelled out this way (CR 111.10).
    ['a colorless Treasure artifact token', null],
    ['a nice token', null],
  ])('%s', (text, expected) => expect(parseWith(tokenPhrase, text)).toStrictEqual(expected));
});
