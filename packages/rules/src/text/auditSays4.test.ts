// What the engine says an ability does, for wordings where it said something else than it did, or read
// the words wrongly: found by comparing the explanations of real cards with what they print. Fourth round.
import { describe, expect, it } from 'vitest';
import { compileText } from './compile.js';
import { explainAbility } from './explain.js';

const says = (text: string, isSpell = false): string[] => compileText(text, { isSpell }).map((a) => (a.conf === 'understood' ? explainAbility(a) : a.conf));

describe("the exiled card's owner (CR 607.2a)", () => {
  const leaves = (what: string): string[] => says('When ~ enters, exile target creature.\nWhen ~ leaves the battlefield, ' + what);
  it('is said as it is printed, with the size of what is made', () => {
    expect(leaves("the exiled card's owner creates an X/X blue Bird creature token, where X is the mana value of the exiled card.")[1]).toBe("When ~ leaves the battlefield, the exiled card's owner creates an X/X blue Bird creature token, where X is the mana value of the exiled card.");
    expect(leaves("you gain life equal to the exiled card's mana value.")[1]).toBe('When ~ leaves the battlefield, you gain life equal to the mana value of the exiled card.');
  });
  it('needs another ability of the card that exiles', () => {
    expect(says("When ~ leaves the battlefield, the exiled card's owner draws a card.")).toStrictEqual(['none']);
    expect(says('When ~ leaves the battlefield, you gain life equal to the mana value of the exiled card.')).toStrictEqual(['none']);
    expect(says("Exile target creature. The exiled card's owner draws a card.", true)).not.toStrictEqual(['understood']);
  });
});

describe('what an explanation left out or named wrongly', () => {
  const one = (text: string, isSpell = false): string => says(text, isSpell).join(' / ');
  it('who does it, and to what', () => {
    expect(one('Whenever ~ deals combat damage to an opponent, you draw a card and that player may draw a card. If they do, that player can\'t attack you or permanents you control during their next turn.')).toBe("Whenever ~ deals combat damage to an opponent, draw a card. That player may draw a card. If they do, that player can't attack you or permanents you control during their next turn.");
    expect(one('Whenever an enchantment you control enters, create a 2/2 white Cat creature token. If that enchantment is an Aura, you may attach it to the token.')).toContain('you may attach it to that token.');
    expect(one('Whenever one or more opponents lose life, draw a card.')).toBe('Whenever one or more opponents lose life, draw a card.');
    expect(one('Whenever an opponent loses life, draw a card.')).toBe('Whenever an opponent loses life, draw a card.');
    expect(one("Whenever you cast a noncreature spell, you may pay X life, where X is that spell's mana value. If you do, create a 1/1 colorless Hero creature token and put X +1/+1 counters on it. Do this only once each turn.")).toContain("X +1/+1 counters on it, where X is that spell's mana value.");
  });
  it('which cards, and from where to where', () => {
    expect(one('Whenever ~ attacks, search your library and/or graveyard for a basic land card or a card named Brass Warden, reveal it, and put it into your hand. If you search your library this way, shuffle.')).toContain('for a basic land card or a card named Brass Warden, reveal it');
    expect(one('Whenever one or more creature cards are put into your graveyard from your library, put one of them onto the battlefield.')).toContain('are put into your graveyard from your library, ');
    expect(one('Whenever you sacrifice a nontoken permanent, exile the top card of your library.')).toBe('Whenever you sacrifice a nontoken permanent, exile the top card of your library.');
    expect(one('When ~ enters, you may discard one or more land cards. When you do, return up to that many target nonland permanent cards from your graveyard to your hand.')).toBe('When ~ enters, you may discard one or more land cards. When you do, return up to that many target nonland permanent cards from your graveyard to your hand.');
    expect(one("Return target creature to its owner's hand.", true)).toBe("Return target creature to its owner's hand.");
    expect(one('Whenever you discard one or more nonland cards, you may exile one of them from your graveyard. If you do, you may cast it this turn.')).toContain('exile one of them from your graveyard.');
    expect(one("When ~ enters, for each opponent, you may put up to one target creature card from that player's graveyard onto the battlefield under your control.")).toContain("you may return up to one target creature card from that player's graveyard (for each opponent)");
    expect(one("Whenever a nontoken creature you control enters, if it doesn't have the same name as another creature you control or a creature card in your graveyard, draw a card.")).toContain('or a creature card in your graveyard, draw');
  });
  it('how many, how much and how often', () => {
    expect(one('Reveal the top X cards of your library. Put all land cards from among them onto the battlefield tapped and the rest on the bottom of your library in a random order.\nSpell mastery — If there are two or more instant and/or sorcery cards in your graveyard, untap those lands.', true)).toBe('Reveal the top X cards of your library, put all land cards from among them onto the battlefield tapped and the rest on the bottom of your library in a random order. If you have 2 or more instant or sorcery cards in your graveyard, untap them.');
    expect(one('Whenever ~ attacks, you may pay {R}. If you do, until end of turn, whenever ~ deals combat damage to an opponent, it deals that much damage to each other opponent.')).toContain('deals that much damage to each other opponent.');
    expect(one('Whenever ~ deals combat damage to a player, until the end of your next turn, target creature attacks that player each combat if able.')).toContain('attacks that player each combat until the end of your next turn if able.');
    expect(one("Whenever ~ attacks, you may have the base power and toughness of other creatures you control become equal to ~'s power and toughness until end of turn.")).toContain('you may have each other creature you control have base power and toughness equal to');
    expect(one('At the beginning of your upkeep, each player exiles cards from the top of their library until they exile a nonland card. An opponent chooses a nonland card exiled this way. You may cast up to two spells from among the other cards exiled this way without paying their mana costs.')).toContain('That player chooses a nonland card exiled this way. You may cast up to 2 spells from among the other cards exiled this way without paying their mana costs.');
  });
});
