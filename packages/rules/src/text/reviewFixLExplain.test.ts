// What a card is explained with says what was read of it: read again, the words come to the same.
import { describe, expect, it } from 'vitest';
import { readCard, written } from '../testing/play.js';
import { explainAbility } from './explain.js';

const again = (type: string, text: string): string => {
  const card = readCard('Test Word', type, '{2}', text, type.startsWith('Creature') ? '1/1' : undefined);
  const said = explainAbility(card.extra[0]!);
  const back = written('Test Word', type, '{2}', said, type.startsWith('Creature') ? { pt: '1/1' } : {}).extra[0]!;
  const bare = (x: unknown): string => JSON.stringify(x, (k, v: unknown) => (k === 'span' || k === 'text' ? undefined : v));
  expect(bare(back)).toBe(bare(card.extra[0]));
  return said;
};

describe('a replacement effect is explained in words that are read as the same', () => {
  it.each([
    "If ~ would be put into a graveyard, you may put it on top of its owner's library instead.",
    'If one or more -1/-1 counters would be put on a creature you control, that many -1/-1 counters minus one are put on it instead.',
    'If one or more +1/+1 counters would be put on a creature you control, that many plus one +1/+1 counters are put on it instead.',
  ])('%s', (text) => { expect(again('Creature — Cat', text)).toBe(text); });
});

describe('a spell with a mana value compared with X', () => {
  it.each(['X', 'X or less', 'X or greater', 'less than X'])('%s', (cmp) => {
    const card = readCard('Test Word', 'Sorcery', '{2}', 'Exile the top X cards of your library, where X is the number of creatures you control. You may cast a spell with mana value ' + cmp + ' from among them without paying its mana cost.');
    expect(explainAbility(card.extra[0]!)).toContain('a spell with mana value ' + cmp + ' from among them');
  });
});
