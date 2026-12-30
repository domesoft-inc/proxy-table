// Readings of the trigger events and descriptions played in eventWordsPlay.test.ts, and wordings close to them that must stay with the players.
import { describe, expect, it } from 'vitest';
import { explainAbility } from './explain.js';
import { isAutomatic } from '../index.js';
import { written } from '../testing/play.js';

const abilities = (text: string, type = 'Creature — Elf') => written('Test Courier', type, '{2}{G}', text, type.startsWith('Creature') ? { pt: '2/2' } : {}).extra;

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
    ["Untap all artifacts you control during each other player's untap step.", "Untap all artifacts you control during each other player's untap step."],
    ['The "legend rule" doesn\'t apply to creatures you control.', 'The "legend rule" doesn\'t apply to creatures you control.'],
    ['When ~ enters, you gain X life, where X is the number of colors among permanents you control.', 'When ~ enters, you gain 1 life for each color among permanents you control.'],
    ['When ~ enters, you gain life equal to the number of differently named lands you control.', 'When ~ enters, you gain 1 life for each differently named land you control.'],
    ['Other modified creatures you control have trample.', 'Other modified creatures you control have trample.'],
  ])('%s', (text, said) => {
    const [a, ...more] = abilities(text);
    expect([more.length, a && isAutomatic(a), a && explainAbility(a)]).toStrictEqual([0, true, said]);
  });
});

describe('a keyword word before a dash', () => {
  it('begins the name of a mode, or is the keyword with its cost', () => {
    const [mode, ...more] = abilities('Choose two —\n• Test Kick — Destroy target artifact.\n• Dash Attack — You gain 1 life.\n• Test Toss — Draw a card.', 'Instant');
    expect([more.length, mode && isAutomatic(mode)]).toStrictEqual([0, true]);
    const [label] = abilities('Mayhem Hour — Whenever ~ attacks, draw a card.');
    expect(label && explainAbility(label)).toBe('Whenever ~ attacks, draw a card.');
    const [squad] = abilities('Squad—{1}, Discard a card.');
    expect([squad?.kind, squad && isAutomatic(squad)]).toStrictEqual(['keyword', true]);
  });
});

describe('left to the players', () => {
  it.each([
    ['Mayhem', 'Creature — Elf'],
    ["Untap all creatures during each other player's untap step.", 'Enchantment'],
    ['The "legend rule" doesn\'t apply on Tuesdays.', 'Enchantment'],
    ['When ~ enters, you gain X life, where X is the number of frobs among permanents you control.', 'Creature — Elf'],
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
