// Explanations that would have misled a player: an amount said as "X is X" or as 1, "an opponent" for
// all of them together, the wrong player's life or hand, a payment of nothing, a condition left out.
import { describe, expect, it } from 'vitest';
import { compileText } from './compile.js';
import { explainAbility } from './explain.js';

describe('the explanation says what will happen', () => {
  it.each<[string, string, boolean]>([
    ["Draw X cards, where X is the greatest power among creatures you control. You gain twice X life.",
      "Draw cards equal to the greatest power among creatures you control. You gain X life, where X is twice the greatest power among creatures you control.", true],
    ["~ gets +2/+2 for each Aura attached to it.",
      "~ gets +X/+X, where X is twice the number of Auras attached to ~.", false],
    ["~ enters tapped unless your opponents control eight or more lands.",
      "~ enters tapped unless your opponents control 8 or more lands.", false],
    ["At the beginning of each end step, each opponent loses life equal to the life that player lost this turn.",
      "At the beginning of each end step, for each opponent, that player loses life equal to the life that player lost this turn.", false],
    ["The second spell you cast each turn costs {2} less to cast.",
      'same', false],
    ["When ~ enters, target opponent may have you draw three cards. If the player doesn't, you mill three cards, then ~ deals damage to that player equal to the total mana value of those cards.",
      "When ~ enters, target opponent may have you draw three cards. If they don't, you mill three cards, then ~ deals damage equal to the total mana value of those cards to that player.", false],
    ["When ~ enters, exile the top eight cards of your library. You may cast an Aura spell from among them without paying its mana cost. Then put the rest on the bottom of your library in a random order.",
      "When ~ enters, exile the top eight cards of your library. You may cast an Aura spell from among them without paying its mana cost. Put the rest on the bottom of their owner's library in a random order.", false],
    ["Whenever ~ attacks, mill four cards. You may cast an instant or sorcery spell from your graveyard with mana value 4 or less without paying its mana cost. If that spell would be put into your graveyard, exile it instead.",
      "Whenever ~ attacks, mill four cards. You may cast an instant or sorcery spell with mana value 4 or less from your graveyard without paying its mana cost. If that spell would be put into a graveyard, exile it instead.", false],
    ["As long as this card is in your graveyard and you control an Island, creatures you control have flying.",
      "As long as ~ is in your graveyard and you control an Island, creatures you control have flying.", false],
    ["At the beginning of your end step, create a Treasure token for each nontoken creature that died this turn.",
      'same', false],
    ["Search your library for up to X basic land cards, where X is the number of tapped creatures you control, put those cards onto the battlefield tapped, then shuffle.",
      "Search your library for up to X basic land cards, put them onto the battlefield tapped, where X is the number of tapped creatures you control. Shuffle your library.", true],
    ["{2}{U}, Sacrifice ~: When you next cast an instant or sorcery spell this turn, copy it for each time you've cast your commander from the command zone this game. You may choose new targets for the copies.",
      "{2}{U}, Sacrifice ~: When you next cast an instant or sorcery spell this turn, copy that spell a number of times equal to the number of times you've cast your commander from the command zone this game. You may choose new targets for the copies.", false],
    ["Draw cards equal to the number of cards in target opponent's hand.",
      "Draw a card for each card in target opponent's hand.", true],
    ["Artifact creatures you control gain protection from the color of your choice until end of turn.",
      "Each artifact creature you control gains protection from the color of your choice until end of turn.", true],
    ["{T}: Add {G}{U}. Spend this mana only to cast spells with mana value 5 or greater or spells with {X} in their mana costs.",
      "{T}: Add {G}{U}. Spend this mana only to cast spells with mana value 5 or greater or spells with {X} in its mana cost.", false],
    ["~ deals X damage to any target. Put up to X land cards from your hand and/or graveyard onto the battlefield tapped.",
      "~ deals X damage to any target. Put up to X land cards from your hand or graveyard onto the battlefield tapped.", true],
    ["Enchant player",
      'same', false],
    ["If a source an opponent controls would deal damage to you, prevent 1 of that damage.",
      'same', false],
    ["Whenever ~ attacks, return target nonland permanent card with mana value X or less from your graveyard to the battlefield, where X is this creature's power.",
      "Whenever ~ attacks, return target nonland permanent card with mana value less than or equal to ~'s power from your graveyard to the battlefield.", false],
    ["Create a 1/1 colorless Mite artifact creature token with toxic 1.",
      'same', true],
    ["Auras, Equipment, and modified creatures you control gain hexproof until end of turn.",
      "Each Aura, Equipment, or modified creature you control gains hexproof until end of turn.", true],
    ["~ can't attack unless you control four or more artifacts.",
      "~ can't attack as long as you don't control 4 or more artifacts.", false],
  ])('%s', (text, said, isSpell) => {
    const [a] = compileText(text, { isSpell });
    expect(a?.conf).toBe('understood');
    expect(explainAbility(a!)).toBe(said === 'same' ? text : said);
  });
});
