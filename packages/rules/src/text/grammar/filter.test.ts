import { describe, expect, it } from 'vitest';
import type { ObjectFilter } from '../../ir.js';
import { parseWith } from '../testing.js';
import { filterPhrase } from './filter.js';

describe('filterPhrase (CR 109, 205)', () => {
  it.each<[string, ObjectFilter | null, boolean?]>([
    ['creature', { types: ['creature'] }],
    ['creatures you control', { types: ['creature'], controller: 'you' }, true],
    ['nontoken creature an opponent controls', { types: ['creature'], controller: 'opponent', token: false }],
    ['another Soldier you control', { subtypes: ['Soldier'], controller: 'you', other: true }],
    ['other Soldiers you control', { subtypes: ['Soldier'], controller: 'you', other: true }, true],
    ['Elves', { subtypes: ['Elf'] }, true],
    ['tapped artifact', { types: ['artifact'], tapped: true }],
    ['untapped land you control', { types: ['land'], controller: 'you', tapped: false }],
    ['instant or sorcery spell', { types: ['instant', 'sorcery'], zone: 'stack' }],
    ['instants and sorcery spells', { types: ['instant', 'sorcery'], zone: 'stack' }, true],
    ['artifact, enchantment, or land', { types: ['artifact', 'enchantment', 'land'] }],
    ['nonland permanent', { not: { types: ['land'] }, zone: 'battlefield' }],
    // The comma between two exclusions, and between nothing else.
    ['noncreature, nonland permanent', { not: { types: ['creature', 'land'] }, zone: 'battlefield' }],
    ['non-Saga, nonland permanent', { not: { anyOf: [{ subtypes: ['Saga'] }, { types: ['land'] }] }, zone: 'battlefield' }],
    ['tapped, nonland permanent', null],
    ['nonland, legendary permanent', null],
    ['legendary creature', { types: ['creature'], supertypes: ['legendary'] }],
    ['red creature', { types: ['creature'], colors: ['R'] }],
    // A word of the language the reader is written in is no color.
    ['constructor creature', null],
    ['nonconstructor creature', null],
    ['nonblack creature', { types: ['creature'], not: { colors: ['B'] } }],
    ['creature with power 3 or greater', { types: ['creature'], power: ['>=', 3] }],
    ['creature with mana value 2 or less', { types: ['creature'], manaValue: ['<=', 2] }],
    ['creature with flying', { types: ['creature'], keyword: 'flying' }],
    ['creature card in your graveyard', { types: ['creature'], controller: 'you', zone: 'graveyard' }],
    ['creature token', { types: ['creature'], token: true }],
    ['permanents your opponents control', { controller: 'opponent', zone: 'battlefield' }, true],
    ['card', {}],
    ['artifact creature', { allTypes: ['artifact', 'creature'] }],
    ['Human Soldier', { allSubtypes: ['Human', 'Soldier'] }],
    ['artifact creature land', null],
    ['creature or Vehicle', { anyOf: [{ types: ['creature'] }, { subtypes: ['Vehicle'] }] }],
    ['creature or Vehicles', null],
    // A comma with no "and" or "or" after it ends the list: "if you control six or more artifacts, creatures you control get ...".
    ['artifacts, creatures, and lands', { types: ['artifact', 'creature', 'land'] }, true],
    ['attacking creature', { types: ['creature'], attacking: true }],
    ['dragon creature', { types: ['creature'], subtypes: ['Dragon'] }],
  ])('%s', (text, expected, plural = false) => {
    const r = parseWith(filterPhrase, text);
    expect(r?.f ?? null).toStrictEqual(expected);
    if (expected) expect(r?.plural).toBe(plural);
  });

  it('reads the card\'s own subtypes in lower case', () => {
    expect(parseWith(filterPhrase, 'couriers you control', { ownSubtypes: ['Courier'], compileQuoted: () => [] })?.f)
      .toStrictEqual({ subtypes: ['Courier'], controller: 'you' });
  });
});
