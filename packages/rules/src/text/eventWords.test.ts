// Readings of the trigger events and descriptions played in eventWordsPlay.test.ts, and wordings close to them that must stay with the players.
import { describe, expect, it } from 'vitest';
import { explainAbility } from './explain.js';
import { isAutomatic } from '../index.js';
import { written } from '../testing/play.js';

const abilities = (text: string, type = 'Creature — Elf') => written('Test Courier', type, '{2}{G}', text, type.startsWith('Creature') ? '2/2' : '').extra;

describe('read, and said back', () => {
  it.each([
    ['Magecraft — Whenever you cast or copy an instant or sorcery spell, draw a card.', 'Whenever you cast an instant or sorcery spell or you copy an instant or sorcery spell, draw a card.'],
    ['Whenever you cast a historic spell, draw a card.', 'Whenever you cast a historic spell, draw a card.'],
    ['Whenever you cast your first noncreature spell each turn, draw a card.', 'Whenever you cast your first noncreature spell each turn, draw a card.'],
    ['Whenever you cast a noncreature or Dragon spell, draw a card.', 'Whenever you cast a noncreature or Dragon spell, draw a card.'],
    ['Whenever you create one or more creature tokens, draw a card.', 'Whenever you create one or more creature tokens, draw a card.'],
    ['Whenever an opponent commits a crime, draw a card.', 'Whenever an opponent commits a crime, draw a card.'],
    ['Whenever a player casts a spell from a graveyard, draw a card.', 'Whenever a player casts a spell from a graveyard, draw a card.'],
    ['Whenever you attack with your commander, draw a card.', 'Whenever you attack with your commander, draw a card.'],
    ['Other modified creatures you control have trample.', 'Other modified creatures you control have trample.'],
  ])('%s', (text, said) => {
    const [a, ...more] = abilities(text);
    expect([more.length, a && isAutomatic(a), a && explainAbility(a)]).toStrictEqual([0, true, said]);
  });
});

describe('left to the players', () => {
  it.each([
    ['Mayhem', 'Creature — Elf'],
    ['Goaded creatures get +1/+0.', 'Enchantment'],
    ['Whenever you copy or frobnicate a spell, draw a card.', 'Creature — Elf'],
    ['Whenever you cast your first frobnicated spell each turn, draw a card.', 'Creature — Elf'],
    ['Whenever you commit a grave crime, draw a card.', 'Creature — Elf'],
    ['Whenever you create a frobnicated token, draw a card.', 'Creature — Elf'],
    ['Whenever ~ attacks, draw a card for each color of mana spent to cast it.', 'Creature — Elf'],
    ['When ~ enters, sacrifice it. When you do, frobnicate a card.', 'Creature — Elf'],
  ])('%s', (text, type) => {
    expect(abilities(text, type).every(isAutomatic)).toBe(false);
  });
});
