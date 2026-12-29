import { describe, expect, it } from 'vitest';
import { renameOwnText, renameReferences } from './mentions.js';
import { card } from './testKit.js';

const own = (text: string, from: string, to: string, type = 'Creature — Ox'): string =>
  /<text>([^<]*)<\/text>/.exec(renameOwnText(card(from, { text, type }), from, to))![1]!;

describe('a renamed card’s own rules text', () => {
  it('says the new name, whole words only', () => {
    expect(own('When Ox enters, Ox’s owner draws. Oxen are fine.', 'Ox', 'Bull', 'Creature — Beast')).toBe('When Bull enters, Bull’s owner draws. Oxen are fine.');
  });

  it('follows a legendary card’s short name too', () => {
    expect(own('When Morro, the Mud Sage enters, Morro fights.', 'Morro, the Mud Sage', 'Pip, the Dry Sage', 'Legendary Creature — Frog')).toBe('When Pip, the Dry Sage enters, Pip fights.');
  });

  it('does not say the new name twice when the text already has it', () => {
    expect(own('Ox the Great and Ox.', 'Ox', 'Ox the Great', 'Creature — Beast')).toBe('Ox the Great and Ox the Great.');
  });

  it('follows one half of a split card', () => {
    expect(own('Ember hits. Frost taps.', 'Ember // Frost', 'Ember // Ice &amp; Co', 'Instant')).toBe('Ember hits. Ice &amp; Co taps.');
  });

  it('leaves a name that is also the card’s own type', () => {
    expect(own('Other Frog creatures get +1/+1.', 'Frog', 'Toad', 'Token Creature — Frog')).toBe('Other Frog creatures get +1/+1.');
  });
});

describe('another card’s mention of a renamed card', () => {
  it('follows where the text says it is a name', () => {
    const block = card('A', { text: 'Partner with Ox\nSearch for a card named Ox. Create an Ox token.' });
    expect(renameReferences(block, 'Ox', 'Bull')).toContain('<text>Partner with Bull\nSearch for a card named Bull. Create an Ox token.</text>');
    expect(renameReferences(block, 'Elk', 'Bull')).toBe(block);
  });
});
