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
      "Tap up to one target creature that player controls (for each opponent). Goad them. Until your next turn, whenever any of those creatures deals combat damage to a player, draw a card.", true],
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

describe("how much, how many, and which of them", () => {
  it.each<[string, string, boolean]>([
    ["{T}: Add one mana of any type that a land you control could produce. If ~ has a +1/+1 counter on it, add three mana of that type instead.",
      "{T}: If ~ has 1 or more +1/+1 counters on it, add three mana of any one type that a land you control could produce. Otherwise, add one mana of any type that a land you control could produce.", false],
    ["At the beginning of combat on your turn, choose an opponent at random that ~ didn't attack during your last combat. ~ attacks that player this combat if able. If you can't choose an opponent this way, tap ~.",
      "At the beginning of combat on your turn, choose an opponent at random that ~ didn't attack during your last combat. ~ attacks that player this combat if able. If you can't choose a player this way, tap ~.", false],
    ["{2}, {T}: Surveil 2, then you may reveal the top card of your library. If an artifact card is revealed this way, draw a card. If you don't draw a card this way, put two +1/+1 counters on ~.",
      "{2}, {T}: Surveil 2. You may reveal the top card of your library. If an artifact card was revealed this way, draw a card. If you didn't draw a card this way, put two +1/+1 counters on ~.", false],
    ["At the beginning of your end step, you may sacrifice an artifact, creature, enchantment, land, or planeswalker. If you do, each opponent may sacrifice a permanent of their choice that shares a card type with it. For each opponent who doesn't, that player loses 2 life and you draw a card.",
      "At the beginning of your end step, you may sacrifice an artifact, creature, enchantment, land, or planeswalker. If you do, for each opponent, that player may sacrifice a permanent that shares a card type with the sacrificed permanent, then for each opponent who doesn't, that player loses 2 life, then draw a card.", false],
    ["At the beginning of each upkeep, creatures you control gain flying until end of turn if a creature you control has flying. The same is true for first strike and vigilance.",
      "At the beginning of each upkeep, each creature you control gains flying until end of turn if a creature you control has flying. The same is true for first strike, vigilance.", false],
    ["{T}, Remove a counter from a permanent you control: Search your library for a Plains card and reveal it. If an opponent controls more lands than you, you may put that card onto the battlefield tapped. If you don't put the card onto the battlefield, put it into your hand. Then shuffle.",
      "{T}, Remove a counter from a permanent you control: Search your library for a Plains card, reveal it, put it into your hand, or if you control fewer lands than an opponent onto the battlefield tapped if you want, then shuffle.", false],
    ["Put an indestructible counter on target creature you control.",
      "Put an indestructible counter on target creature you control.", true],
    ["At the beginning of combat on your turn, you may have ~ become a copy of another target creature you control until end of turn, except its name is ~. If you do, ~ and that creature each get +2/+0 and gain haste until end of turn and attack this turn if able.",
      "At the beginning of combat on your turn, you may have ~ become a copy of another target creature you control until end of turn, except its name is ~. If you do, ~ and that creature gets +2/+0 and gains haste until end of turn, then it attacks if able this turn.", false],
    ["Whenever you attack with eight or more creatures, those creatures get +4/+4 until end of turn.",
      "Whenever you attack with 8 or more creatures, they get +4/+4 until end of turn.", false],
    ["Put a +1/+1 counter on each creature you control and they gain vigilance until end of turn.",
      "Put a +1/+1 counter on each creature you control. They gain vigilance until end of turn.", true],
    ["Tap up to two target creatures. They don't untap during their controller's next untap step.",
      "Tap up to two target creatures. They don't untap during their controllers' next untap step.", true],
  ])('%s', (text, said, isSpell) => {
    expect(says(text, isSpell)).toBe(said);
  });
});

describe('cards exiled with ~ (CR 607.2a)', () => {
  it.each([
    ['one of them at random', "At the beginning of your upkeep, if there are four or more creature cards exiled with ~, flip a coin. If you lose the flip, sacrifice ~ and return a card exiled with it at random to its owner's hand.", 'return a card exiled with ~ at random to its owner\'s hand'],
    ['all of them', "At the beginning of the end step, if three or more cards have been exiled with ~, sacrifice it. If you do, return those cards to the battlefield under their owner's control.", 'return each card exiled with ~ to the battlefield under its owner\'s control'],
    ['their abilities', "Creatures you control have all activated abilities of all land cards exiled with ~.", 'Creatures you control have all activated abilities of all land cards exiled with ~.'],
  ])('%s', (_, text, said) => {
    const abilities = compileText('{2}, {T}: Exile target card from a graveyard.\n' + text, { isSpell: false });
    expect(abilities.map((a) => a.conf)).toStrictEqual(['understood', 'understood']);
    expect(explainAbility(abilities[1]!)).toContain(said);
  });
});
