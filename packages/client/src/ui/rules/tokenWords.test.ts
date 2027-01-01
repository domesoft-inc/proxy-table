// The ability of a token made from card text, from the engine to what the player reads: "~" never gets
// there, and the token is still found in the card database.
import { expect, it } from 'vitest';
import { legalActions, viewFor } from '@proxytable/rules';
import { basic } from '@proxytable/rules/testing';
import { playTable, readCard } from '../../../../rules/src/testing/play.js';
import type { IndexCard } from '../../data/cardIndex.js';
import { isSameToken } from './adapter.js';
import { hintLabel } from './cardRules.js';

it('a token\'s ability reads "this token" in the menu, and matches its database entry', () => {
  const nest = readCard('Test Nest', 'Sorcery', '{0}', 'Create a 1/1 green Snake creature token with "Sacrifice this token: Add {C}."');
  const t = playTable({ libraries: [[basic('Forest')], [basic('Forest')]], hands: [[nest], []] });
  t.cast(0, 'Test Nest');
  const snake = viewFor(t.sc.state, t.sc.lib, 0).battlefield[0];
  expect(legalActions(t.sc.state, t.sc.lib, 0).map(hintLabel)).toContain('Mana: Sacrifice this token: Add {C}.');
  expect(snake?.rules?.abilities.map((a) => a.text)).toStrictEqual(['Sacrifice this token: Add {C}.']);
  const made = snake?.def?.made;
  const entry: IndexCard = {
    name: 'Snake Token', text: 'Sacrifice this token: Add {C}.', typeLine: 'Token Creature — Snake', mainType: 'Creature', manaCost: '', cmc: 0, colors: ['G'], colorIdentity: ['G'],
    layout: 'normal', side: 'front', isToken: true, related: [], printings: [{ set: 'TST', num: '1' }], isCustom: false, pt: '1/1',
  };
  expect(made && isSameToken(entry, made)).toBe(true);
});
