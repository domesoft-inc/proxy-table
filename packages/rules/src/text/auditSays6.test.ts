// What the engine says it does, where it left out or misplaced what the card says. Sixth round.
import { expect, it } from 'vitest';
import { compileText } from './compile.js';
import { explainAbility } from './explain.js';

const says = (text: string, isSpell = false): string => compileText(text, { isSpell }).map((a) => a.conf + ': ' + explainAbility(a)).join(' / ');

it.each([
  ['~ gets -4/-4 for each card in your hand.', false, '~ gets -4/-4 for each card in your hand.'],
  ['~ gets +2/+1 for each artifact you control.', false, '~ gets +2/+1 for each artifact you control.'],
  ['~ gets -1/-1 for each card in your hand.', false, '~ gets -X/-X, where X is the number of cards in your hand.'],
  ["Put target creature into its owner's library second from the top.", true, "Put target creature into its owner's library second from the top."],
  ["Put target creature on top of its owner's library.", true, "Put target creature on top of its owner's library."],
  ['Whenever a goaded attacking or blocking creature dies, draw a card.', false, 'Whenever a goaded attacking or blocking creature dies, draw a card.'],
] as const)('%s', (text, spell, said) => expect(says(text, spell)).toBe('understood: ' + said));
