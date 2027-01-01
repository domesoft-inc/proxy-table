// What the engine says it does, where it left out or misplaced what the card says. Fifth round.
import { describe, expect, it } from 'vitest';
import { compileText } from './compile.js';
import { explainAbility } from './explain.js';

const says = (text: string, isSpell = false): string => compileText(text, { isSpell }).map((a) => a.conf + ': ' + explainAbility(a)).join(' / ');

describe('an amount is said', () => {
  it('how many dice, and a token for each result', () => {
    const luck = says('{1}, {T}: Roll X six-sided dice, where X is the number of Clues you control. Create a tapped Treasure token for each even result. If you rolled 6 exactly seven times, you win the game.');
    expect(luck).toBe('understood: {1}, {T}: Roll X d6, where X is the number of Clues you control. Create a tapped Treasure token for each even result. If you rolled 6 exactly 7 times, you win the game.');
    expect(says('Roll two six-sided dice. Create a Treasure token for each odd result.', true)).toBe('understood: Roll 2 d6. Create a Treasure token for each odd result.');
  });
  it('how many lands may be put onto the battlefield, and from where', () => {
    const badge = says('Whenever ~ attacks, draw X cards, then you may put up to X land cards from your hand onto the battlefield tapped, where X is the number of other creatures you control.');
    expect(badge).toContain('draw a card for each other creature you control');
    expect(badge).toContain('put up to X land cards from your hand onto the battlefield tapped, where X is the number of other creatures you control');
  });
});

describe('which thing is meant', () => {
  it('damage goes to the creature chosen, not to another target', () => {
    const last = says('Choose target creature you control. Until end of turn, all damage that would be dealt to you and creatures you control is dealt to the chosen creature instead.', true);
    expect(last).toBe('understood: Choose target creature you control. Until end of turn, all damage that would be dealt to you and creatures you control is dealt to that creature instead.');
  });
  it('any of the two attackers, not one of them', () => {
    const duo = says('Whenever you attack with exactly two creatures, those creatures gain first strike until end of turn, then draw a card. Whenever either of those creatures deals combat damage to a player this combat, put a +1/+1 counter on it.');
    expect(duo).toContain('Whenever any of those creatures deals combat damage to a player this combat, put a +1/+1 counter on it.');
    const lone = says('Whenever you attack, target creature gains deathtouch until end of turn. Whenever that creature deals combat damage to a player this combat, draw a card.');
    expect(lone).toContain('henever that creature deals combat damage');
  });
  it('the mana value of the card exiled, not of each creature', () => {
    expect(says("Exile target instant or sorcery card from your graveyard. Creatures you control get +X/+0 until end of turn, where X is that card's mana value.", true)).toContain("where X is that card's mana value");
  });
  it('the mana value of the spell cast, not of the creature that grows', () => {
    expect(says("Whenever you cast an instant or sorcery spell, ~ gets +X/+0 until end of turn, where X is that spell's mana value.")).toContain("where X is that spell's mana value");
    expect(says("Whenever you cast an instant or sorcery spell, ~ gets +X/+0 until end of turn, where X is ~'s toughness.")).toContain("where X is ~'s toughness");
  });
  it('several cards are "them"', () => {
    const drain = says("Look at the top card of each player's library, then exile those cards face down. You may play them without paying their mana costs for as long as they remain exiled.", true);
    expect(drain).toBe("understood: Look at the top card of each player's library. Exile them face down. You may play them for as long as they remain exiled without paying their mana costs.");
    expect(says("Whenever ~ deals combat damage to a player, look at the top card of that player's library, then exile it face down. You may play it for as long as it remains exiled.")).toContain('Exile it face down. You may play it for as long as it remains exiled');
  });
});

describe('a condition and a choice are said as they are', () => {
  it("\"if it's not a Kree\"", () => {
    expect(says("Whenever you put one or more counters on another creature, if it's not a Kree, you may put the same number and kind of counters on ~.")).toContain("if it's not a Kree, you may");
  });
  it('one that must be made is not offered', () => {
    const all = 'Each opponent reveals cards from the top of their library until they reveal a creature card. Put one of the creature cards revealed this way onto the battlefield under your control. Then each opponent puts the other cards they revealed this way on the bottom of their library in a random order.';
    expect(says(all, true)).toContain('Put a creature card from among them onto the battlefield under your control');
    expect(says('Look at the top four cards of your library. You may put a creature card from among them onto the battlefield. Put the rest on the bottom of your library in a random order.', true)).toContain('ou may');
  });
});
