// Explanations that would have misled a player, third round: who chooses and whose things are chosen,
// which cards may be cast, when something happens later, and what an instruction acts on.
import { describe, expect, it } from 'vitest';
import { compileText } from './compile.js';
import { explainAbility } from './explain.js';

const says = (text: string, isSpell: boolean): string => {
  const [a] = compileText(text, { isSpell });
  expect(a?.conf).toBe('understood');
  return explainAbility(a!);
};

describe("who chooses, from whose cards, and which of them may be cast (CR 608.2d)", () => {
  it.each<[string, string, boolean]>([
    ["When ~ enters, each other player may put a creature card from their hand onto the battlefield.",
      "When ~ enters, each opponent may put a creature card from their hand onto the battlefield under its owner's control.", false],
    ["At the beginning of your end step, exile a card at random from each opponent's graveyard. You may cast any number of spells from among cards exiled this way without paying their mana costs. Then each player who owns a spell you cast this way loses life equal to its mana value.",
      "At the beginning of your end step, for each opponent, choose a card in that player's graveyard at random. Exile it. You may cast any number of spells from among the cards exiled this way without paying their mana costs. For each spell cast this way, its owner loses life equal to its mana value.", false],
    ["Exile an instant or sorcery card from each graveyard.",
      "For each player, choose an instant or sorcery card in that player's graveyard. Exile it.", true],
    ["If this spell was cast from exile, for each opponent, choose an artifact or land that player controls. Destroy the chosen permanents.",
      "If ~ was cast from exile, for each opponent, choose an artifact or land that player controls, then destroy it.", true],
    ["Mill two cards, then return a nonland card of an opponent's choice from your graveyard to your hand.",
      "Mill two cards. Choose an opponent. That player chooses a nonland card in your graveyard. Return it to its owner's hand.", true],
    ["{T}, Sacrifice ~: Choose an exiled card an opponent owns with a void counter on it. You may play it this turn without paying its mana cost.",
      "{T}, Sacrifice ~: Choose a card an opponent owns in exile with a void counter on it. You may play it this turn without paying its mana cost.", false],
    ["Draw a card, then you may put a creature card and/or a land card from your hand onto the battlefield.",
      "Draw a card. You may put a creature card and/or a land card from your hand onto the battlefield.", true],
    ["Mill X cards. You may cast an instant or sorcery spell with mana value X or less from among them without paying its mana cost.",
      "Mill X cards. You may cast an instant or sorcery spell with mana value X or less from among the cards milled this way without paying its mana cost.", true],
    ["{T}: Target opponent whose turn it is may cast a spell from their hand without paying its mana cost. If they do, you copy that spell. You may choose new targets for the copy. If they don't, you draw a card.",
      "{T}: Target opponent whose turn it is may cast a spell from their hand without paying its mana cost. If a spell was cast this way, copy that spell. You may choose new targets for the copy. Otherwise, draw a card.", false],
    ["Target opponent chooses a creature they control. Destroy it.",
      "Target opponent chooses a creature they control. Destroy it.", true],
  ])('%s', (text, said, isSpell) => {
    expect(says(text, isSpell)).toBe(said);
  });
});

describe("when it happens, and for how long (CR 603.7, 611.2)", () => {
  it.each<[string, string, boolean]>([
    ["At the beginning of your end step, if you control a creature with power 4 or greater, exile the top card of your library. You may play that card until you exile another card with this enchantment.",
      "At the beginning of your end step, if you control a creature with power 4 or greater, exile the top card of your library, you may play it until you exile another card with ~.", false],
    ["For each opponent, tap up to one target creature that player controls. Goad those creatures. Until your next turn, whenever any of those creatures deals combat damage to a player, draw a card.",
      "Tap up to one target creature that player controls (for each opponent). Goad it. Until your next turn, whenever any of those creatures deals combat damage to a player, draw a card.", true],
    ["Whenever you sacrifice a nontoken Elemental, create a token that's a copy of it. The token gains haste until end of turn. At the beginning of your next end step, sacrifice it unless you pay {W}{U}{B}{R}{G}.",
      "Whenever you sacrifice a nontoken Elemental, create a token that's a copy of it. It gains haste until end of turn. At the beginning of your next end step, you may pay {W}{U}{B}{R}{G}. If you don't, sacrifice it.", false],
    ["Whenever a land you control enters, you may put a creature card from your hand onto the battlefield. That creature gains haste. At the beginning of the next end step, put it on the bottom of your library. When you do, draw a card.",
      "Whenever a land you control enters, you may put a creature card from your hand onto the battlefield. It gains haste. At the beginning of the next end step, put it on the bottom of its owner's library. When you do, draw a card.", false],
    ["At end of combat on your turn, if you attacked this turn, create a Junk token for each opponent you attacked.",
      "At the end of combat on your turn, if you attacked this turn, create X Junk tokens, where X is the number of opponents you attacked this turn.", false],
    ["When ~ enters, choose another target creature you control and target creature an opponent controls. You may have the chosen creatures fight each other. Whenever a creature that fought this way dies this turn, you draw a card.",
      "When ~ enters, choose another target creature you control and target creature an opponent controls. You may have the chosen creatures fight each other, then whenever a creature that fought this way dies this turn, draw a card.", false],
    ["Exile target creature. Return it to the battlefield under its owner's control at the beginning of the next end step.",
      "Exile target creature. Return it to the battlefield under its owner's control at the beginning of the next end step.", true],
    ["Whenever ~ attacks, exile the top card of your library. You may play that card this turn.",
      "Whenever ~ attacks, exile the top card of your library, you may play it this turn.", false],
  ])('%s', (text, said, isSpell) => {
    expect(says(text, isSpell)).toBe(said);
  });
});
