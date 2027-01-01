// Explanations that left out, or said wrongly, a word of the line they explain.
import { describe, expect, it } from 'vitest';
import { written } from '../testing/play.js';
import { explainAbility } from './explain.js';

const says = (type: string, text: string): string => written('Test It', type, '{1}', text, /Creature/.test(type) ? { pt: '2/2' } : {}).extra.map(explainAbility).join('\n');

describe('explanations say the whole line', () => {
  it.each([
    ['a number that is counted is X', 'Creature — Bear', 'When this creature enters, bolster X, where X is the number of lands you control.', 'When ~ enters, bolster X, where X is the number of lands you control.'],
    ['a number of targets that is counted', 'Sorcery', 'Return up to X target cards from your graveyard to your hand, where X is the number of opponents who have three or more poison counters.', 'Return up to X target cards from your graveyard to your hand, where X is the number of opponents who have 3 or more poison counters.'],
    ['what a spell targets', 'Creature — Bear', 'Heroic — Whenever you cast a spell that targets this creature, draw a card.', 'Whenever you cast a spell that targets ~, draw a card.'],
    ['what a spell targets alone', 'Creature — Bear', 'Whenever you cast an instant or sorcery spell that targets only this creature, draw a card.', 'Whenever you cast an instant or sorcery spell that targets only ~, draw a card.'],
    ['how many cards are in a graveyard', 'Creature — Bear', 'When this creature dies, draw a card for each graveyard with seven or more cards in it.', 'When ~ dies, draw a card for each player who has 7 or more cards in their graveyard.'],
    ['a card of some mana value searched for', 'Sorcery', 'Search your library for a permanent card with mana value 3 or less, put it onto the battlefield, then shuffle.', 'Search your library for a permanent card with mana value 3 or less, put it onto the battlefield. Shuffle your library.'],
    ['what is counted on the battlefield', 'Creature — Bear', "When this creature enters, you gain 1 life for each creature on the battlefield.", 'When ~ enters, you gain 1 life for each creature.'],
    ['what it is unless it escaped', 'Creature — Bear', 'This creature enters with six +1/+1 counters on it unless it escaped.', '~ enters with 6 +1/+1 counters on it unless it escaped.'],
    ['counters for a turn', 'Artifact', '{T}: This turn, each creature you control enters with an additional +1/+1 counter on it.', '{T}: Each creature you control enters with an additional +1/+1 counter on it until end of turn.'],
    ['two cards of opponents', 'Creature — Bear', "When this creature enters, you may put two cards your opponents own from exile into their owners' graveyards. If you do, draw a card.", "When ~ enters, you may put 2 cards your opponents own from exile into their owners' graveyards. If you do, draw a card."],
    ['whose hand it is', 'Creature — Bear', 'When this creature enters, each opponent may put any number of artifact, creature, enchantment, and/or land cards from their hand onto the battlefield.', "When ~ enters, each opponent may put any number of artifact, creature, enchantment, or land cards from their hand onto the battlefield under its owner's control."],
    ['tokens created instead', 'Creature — Bear', 'If one or more tokens would be created under your control, that many 3/3 colorless Illusion artifact creature tokens are created instead.', 'If one or more tokens would be created under your control, that many of these are created instead: a 3/3 colorless Illusion artifact creature token.'],
    ['what an escape costs besides its mana', 'Artifact', '{T}: Target legendary creature card in your graveyard gains escape until end of turn. The escape cost is equal to its mana cost plus exile three other cards from your graveyard.', '{T}: Target legendary creature card in your graveyard gains escape for its mana cost and exile 3 other cards in your graveyard until end of turn.'],
    ['half of them', 'Sorcery', 'Each player sacrifices half the non-God creatures they control of their choice, rounded down.', 'Each player sacrifices half the non-God creatures they control, rounded down.'],
    ['how many share a type', 'Sorcery', 'You gain X life, where X is the greatest number of creatures you control that have a creature type in common.', 'You gain life equal to the greatest number of creatures you control that have a creature type in common.'],
    ['where it is searched for', 'Creature — Bear', 'When this creature enters, you may search your graveyard, hand, and/or library for an Aura card and put it onto the battlefield attached to this creature. If you search your library this way, shuffle.', 'When ~ enters, you may search your hand, graveyard, and/or library for an Aura card, put it onto the battlefield attached to ~.'],
    ['neither of a colour nor with a keyword', 'Creature — Bear', 'When this creature leaves the battlefield, it deals damage to each nonblue creature without flying equal to half the number of Islands you control, rounded down.', 'When ~ leaves the battlefield, it deals damage equal to half the number of Islands you control, rounded down to each nonblue creature without flying.'],
    ['what it gains protection from', 'Enchantment', 'When an opponent casts a creature spell, if this permanent is an enchantment, this enchantment becomes a 3/4 Gargoyle creature with flying and protection from red.', 'Whenever an opponent casts a creature spell, if ~ is an enchantment, ~ becomes a 3/4 Gargoyle creature with flying and protection from red.'],
    ['whose graveyard', 'Enchantment', 'If a card or token would be put into a graveyard from anywhere, exile it instead.', 'If a card or token would be put into a graveyard from anywhere, exile it instead.'],
    ['how many a deck may have', 'Creature — Bear', 'A deck can have up to nine cards named Test It.', 'A deck can have up to nine cards named ~.'],
    ['protection from everything', 'Creature — Bear', 'When this creature enters, target creature gains protection from everything until end of turn.', 'When ~ enters, target creature gains protection from everything until end of turn.'],
    ['the number of a crew', 'Artifact — Vehicle', "You may have this Vehicle enter as a copy of a creature an opponent controls, except it's a Vehicle artifact with crew 3 and it loses all other card types.", "You may have ~ enter as a copy of a creature an opponent controls, except it's a Vehicle artifact and loses all other card types and it has crew 3."],
    ['differently named', 'Creature — Bear', 'This spell costs {X} less to cast, where X is the number of differently named lands you control.', '~ costs {1} less to cast for each differently named land you control.'],
    ['none at all', 'Artifact', '{T}: Draw a card. Activate only if you have no cards in hand.', '{T}: Draw a card. Activate only if you have no cards in hand.'],
  ])('%s', (_what, type, text, words) => expect(says(type, text)).toBe(words));
  it.each([
    ['one card put back on top', 'Creature — Bear', 'You may reveal this card from your opening hand. If you do, at the beginning of your first upkeep, look at the top four cards of your library. You may put one of those cards back on top of your library. Exile the rest.', 'You may put one of them back on top of your library. Exile the rest.'],
    ['a number of counters told after', 'Sorcery', 'Distribute X +1/+1 counters among any number of creatures you control, where X is the amount of {S} spent to cast this spell.', 'Distribute X +1/+1 counters among any number of creatures you control, where X is the amount of snow mana spent to cast it.'],
    ['the next time only', 'Creature — Bear', '{3}: The next time this creature would deal damage to you this turn, prevent that damage. Any player may activate this ability.', '{3}: The next time ~ would deal damage to you this turn, prevent that damage. Any player may activate this ability.'],
    ['what the new target must be', 'Creature — Bear', '{U}: Change the target of target spell or ability that targets only this creature. The new target must be a creature.', '{U}: Change the target of target spell or ability that targets only ~. The new target must be a creature.'],
    ['a choice by its name', 'Sorcery', 'Each opponent chooses fame or fortune. For each player who chose fame, gain control of a creature that player controls until end of turn. Untap those creatures and they gain haste until end of turn. For each player who chose fortune, you draw a card and create a Treasure token.', 'For each opponent who chose fame, '],
    ['until an upkeep', 'Artifact', '{3}, {T}: Exile the top card of your library. Until the beginning of your next upkeep, you may play that card.', '{3}, {T}: Exile the top card of your library, you may play it until the beginning of your next upkeep.'],
  ])('%s', (_what, type, text, words) => expect(says(type, text)).toContain(words));
  it('a copy with half its size', () => {
    expect(says('Sorcery', "Destroy target creature. If that creature dies this way, its controller creates two tokens that are copies of that creature, except their power is half that creature's power and their toughness is half that creature's toughness. Round up each time."))
      .toContain('with half its power and half its toughness, rounded up each time');
  });
});
