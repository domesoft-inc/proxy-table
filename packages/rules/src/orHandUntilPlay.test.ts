import { describe, expect, it } from 'vitest';
import { written, playTable, fight } from './testing/play.js';

const song = written('Song', 'Enchantment — Aura', '{W}', "Enchant creature\nWhenever enchanted creature attacks, reveal cards from the top of your library until you reveal an Aura card. You may put that card onto the battlefield. If you don't, put it into your hand. Put the rest on the bottom of your library in a random order.");
const other = written('Charm', 'Enchantment — Aura', '{W}', 'Enchant creature');
const filler = written('Filler', 'Sorcery', '{9}', '');
const ox = written('Ox', 'Creature — Ox', '{G}', '', { pt: '2/2' });

const run = (yes: boolean) => {
  const t = playTable({ hands: [[song], []], battlefield: [[ox], []], libraries: [[filler, other], []] });
  t.cast(0, 'Song');
  fight(t, [['Ox', 1]], [], (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes } : undefined));
  return t.sc.find('Charm').zone;
};

describe('the Aura revealed may go down or to hand', () => {
  it('goes onto the battlefield when taken', () => expect(run(true)).toBe('battlefield'));
  it('goes to hand otherwise', () => expect(run(false)).toBe('hand'));
});
