// What an ability is explained as is read back as the same ability: the wordings whose explanation left something out, said it twice or put it in an order nobody reads.
import { expect, it } from 'vitest';
import { compileText } from './compile.js';
import { explainAbility } from './explain.js';
import { withoutSpans } from './testing.js';

it.each<[string, string, string?]>([
  ['Destroy each creature that attacked you this turn.', 'Destroy each creature that attacked you this turn.', 'spell'],
  ['Destroy each creature that is blocking a creature you control.', "Destroy each creature that's blocking a creature you control.", 'spell'],
  ['Destroy each creature attacking alone.', 'Destroy each creature attacking alone.', 'spell'],
  ['Destroy each creature without mana abilities.', 'Destroy each creature without mana abilities.', 'spell'],
  ['If a spell or ability an opponent controls causes you to discard a card, you may reveal that card and put it on top of your library instead of putting it anywhere else.',
    'If a spell or ability an opponent controls causes you to discard a card, you may reveal that card and put it on top of your library instead of putting it anywhere else.'],
  ['If an effect causes you to discard a card, discard it, but you may put it on top of your library instead of into your graveyard.',
    'If an effect causes you to discard a card, discard it, but you may put it on top of your library instead of into your graveyard.'],
  ['If a land entering causes a triggered ability of ~ or an emblem you own to trigger, that ability triggers an additional time.',
    'If a land entering causes a triggered ability of ~ or an emblem you own to trigger, that ability triggers an additional time.'],
  ['If a creature you control attacking causes a triggered ability of ~ or an emblem you own to trigger, that ability triggers an additional time.',
    'If a creature you control attacking causes a triggered ability of ~ or an emblem you own to trigger, that ability triggers an additional time.'],
  ['Whenever one or more cards are put into exile from graveyards and/or the battlefield during your turn, draw a card.',
    'Whenever one or more cards are put into exile from graveyards and/or the battlefield during your turn, draw a card.'],
  ['Whenever an opponent casts an instant spell other than the first instant spell that player casts each turn, draw a card.',
    'Whenever an opponent casts an instant spell other than the first instant spell that player casts each turn, draw a card.'],
  ["Whenever you activate an artifact's ability without {T} in its activation cost, draw a card.", "Whenever you activate an artifact's ability without {T} in its activation cost, draw a card."],
  ['Whenever you investigate for the first time each turn, draw a card.', 'Whenever you investigate for the first time each turn, draw a card.'],
  ['Whenever you attack with creatures with total power 6 or greater for the first time each turn, draw a card.', 'Whenever you attack with creatures with total power 6 or greater for the first time each turn, draw a card.'],
  ['Whenever the first creature spell of a turn is cast, draw a card.', 'Whenever the first creature spell of a turn is cast, draw a card.'],
  ['Whenever you cast your first creature spell from your graveyard each turn, draw a card.', 'Whenever you cast your first creature spell from your graveyard each turn, draw a card.'],
  ["Whenever one or more counters are put on a creature, if it's the first time counters have been put on that creature this turn, draw a card.",
    "Whenever one or more counters are put on a creature, if it's the first time counters have been put on that creature this turn, draw a card."],
  ['If an opponent had three or more cards put into their graveyard from anywhere this turn, draw a card.', 'If an opponent had 3 or more cards put into their graveyard from anywhere this turn, draw a card.', 'spell'],
  ['Starting with you, each player votes for time or money. For each time vote, take an extra turn after this one.',
    'Starting with you, each player votes for time or money. For each time vote, take an extra turn after this one.', 'spell'],
  ['Goad each creature your opponents control. After this phase, there is an additional combat phase. Each of those creatures attacks that combat if able. They can\'t attack you or planeswalkers you control that combat.',
    'Goad each creature an opponent controls. After this phase, there is an additional combat phase. Each of those creatures attacks that combat if able. They can\'t attack you or planeswalkers you control that combat.', 'spell'],
  ['Exile the top X cards of your library, where X is the number of lands you control. You may cast a spell with mana value less than X from among them without paying its mana cost.',
    'Exile the top X cards of your library, where X is the number of lands you control. You may cast a spell with mana value less than X from among them without paying its mana cost.', 'spell'],
  ['Whenever a creature you control deals 3 or more damage to an opponent who controls more lands than you, draw a card.', 'Whenever a creature you control deals 3 or more damage to an opponent who controls more lands than you, draw a card.'],
])('%s', (text, english, spell) => {
  const opts = { isSpell: spell !== undefined };
  const [ir, ...rest] = compileText(text, opts);
  expect([ir?.conf, rest]).toEqual(['understood', []]);
  expect(explainAbility(ir!)).toBe(english);
  expect(withoutSpans(compileText(english, opts))).toStrictEqual(withoutSpans([ir]));
});

it.each(['', 'combat ', 'noncombat '])('%sdamage to the chosen player is doubled, and no other kind', (kind) => {
  const said = 'If a source would deal ' + kind + 'damage to the chosen player or a permanent they control, it deals double that damage instead.';
  const irs = compileText('As ~ enters, choose a player.\n' + said);
  expect(irs.map((a) => a.conf)).toEqual(['understood', 'understood']);
  expect(explainAbility(irs[1]!)).toBe(said);
});
