// Explanations that left out, or said wrongly, a word of the line they explain.
import { describe, expect, it } from 'vitest';
import { written } from '../testing/play.js';
import { explainAbility } from './explain.js';

const says = (type: string, text: string): string => written('Test It', type, '{1}', text, /Creature/.test(type) ? { pt: '2/2' } : {}).extra.map(explainAbility).join('\n');

describe('explanations say the whole line', () => {
  it.each([
    ['a number that is counted is X', 'Creature — Bear', 'When this creature enters, bolster X, where X is the number of lands you control.', 'When ~ enters, bolster X, where X is the number of lands you control.'],
    ['a number of targets that is counted', 'Sorcery', 'Return up to X target cards from your graveyard to your hand, where X is the number of opponents who have three or more poison counters.', 'Return up to X target cards from your graveyard to your hand, where X is the number of opponents who have 3 or more poison counters.'],
    ['whose hand it is', 'Creature — Bear', 'When this creature enters, each opponent may put any number of artifact, creature, enchantment, and/or land cards from their hand onto the battlefield.', "When ~ enters, each opponent may put any number of artifact, creature, enchantment, or land cards from their hand onto the battlefield under its owner's control."],
    ['tokens created instead', 'Creature — Bear', 'If one or more tokens would be created under your control, that many 3/3 colorless Illusion artifact creature tokens are created instead.', 'If one or more tokens would be created under your control, that many of these are created instead: a 3/3 colorless Illusion artifact creature token.'],
    ['what an escape costs besides its mana', 'Artifact', '{T}: Target legendary creature card in your graveyard gains escape until end of turn. The escape cost is equal to its mana cost plus exile three other cards from your graveyard.', '{T}: Target legendary creature card in your graveyard gains escape for its mana cost and exile 3 other cards in your graveyard until end of turn.'],
    ['half of them', 'Sorcery', 'Each player sacrifices half the non-God creatures they control of their choice, rounded down.', 'Each player sacrifices half the non-God creatures they control, rounded down.'],
    ['none at all', 'Artifact', '{T}: Draw a card. Activate only if you have no cards in hand.', '{T}: Draw a card. Activate only if you have no cards in hand.'],
  ])('%s', (_what, type, text, words) => expect(says(type, text)).toBe(words));
  it('a copy with half its size', () => {
    expect(says('Sorcery', "Destroy target creature. If that creature dies this way, its controller creates two tokens that are copies of that creature, except their power is half that creature's power and their toughness is half that creature's toughness. Round up each time."))
      .toContain('with half its power and half its toughness, rounded up each time');
  });
});
