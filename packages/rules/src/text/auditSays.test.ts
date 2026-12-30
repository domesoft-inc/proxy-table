// Explanations that said something else than what the engine does: a condition left unsaid, the wrong
// player's hand or library, each card where one is meant, an action taken apart.
import { describe, expect, it } from 'vitest';
import { compileText } from './compile.js';
import { explainAbility } from './explain.js';

describe('the explanation says what will happen', () => {
  it.each<[string, string, boolean]>([
    ["At the beginning of combat on your turn, target Elf you control gains menace until end of turn. It connives.", 'same', false],
    ["Whenever another Villain you control enters, you may have it connive.", 'same', false],
    ["Target creature you control connives 2.", 'same', true],
    ["At the beginning of your upkeep, you may move any number of +1/+1 counters from ~ onto other creatures.", 'same', false],
    ["You may cast a spell with mana value 4 or less from your hand without paying its mana cost.", 'same', true],
    ["Draw X cards. If X is 5 or more, you may cast a Hero spell from your hand without paying its mana cost.", 'same', true],
    ["{1}, {T}: Proliferate X times, where X is the number of creatures you control.", 'same', false],
    ["Whenever a creature you control attacks, it gets +1/+0 until end of turn for each other attacking creature that shares a creature type with it.", 'same', false],
    ["When ~ leaves the battlefield, choose an opponent. If that player has more cards in hand than you, draw cards equal to the difference.", "When ~ leaves the battlefield, choose an opponent. If that player has more cards in hand than you, draw cards equal to the difference between the number of cards in your hand and the number of cards in that player's hand.", false],
    ["At the beginning of your upkeep, exile the top card of each opponent's library. Until end of turn, you may cast spells from among those exiled cards, and you may spend mana as though it were mana of any color to cast those spells.", "At the beginning of your upkeep, exile the top card of each opponent's library. Until end of turn, you may cast those cards and you may spend mana as though it were mana of any color to cast those spells.", false],
    ["~ gets +2/+2 as long as you have at least 7 life more than your starting life total.", "~ gets +2/+2 as long as your life total is greater than or equal to your starting life total plus 7.", false],
    ["Whenever you attack, if the number of attacking creatures is greater than the number of quest counters on ~, put a quest counter on it.", "Whenever one or more creatures you control attack, if the number of attacking creatures is greater than the number of quest counters on ~, put a quest counter on ~.", false],
    ["Until end of turn, whenever a creature deals combat damage to you, destroy that creature.", "Whenever a creature deals combat damage to you this turn, destroy it.", true],
    ["Wraiths you control have protection from Ring-bearers.", "Wraiths you control have protection from ring-bearers.", false],
    ["Whenever you cast a noncreature spell, create an X/X red Dragon creature token with flying, where X is the amount of mana spent to cast that spell.", 'same', false],
    ["~ enters with a charge counter on it for each time it was kicked.", "~ enters with a number of charge counters on it equal to the number of times it was kicked.", false],
    ["At the beginning of combat on your turn, put your choice of a +1/+1 counter or two charge counters on up to one other target artifact.", "At the beginning of combat on your turn, put your choice of a +1/+1 counter or 2 charge counters on up to one other target artifact.", false],
    ["If a player attacked you during their last turn, draw a card.", 'same', true],
    ["Other Heroes and Armies you control have trample.", 'same', false],
  ])('%s', (text, said, isSpell) => {
    const [a] = compileText(text, { isSpell });
    expect(a?.conf).toBe('understood');
    expect(explainAbility(a!)).toBe(said === 'same' ? text : said);
  });
});
