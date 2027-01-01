// Villainous choices faced an additional time, after another instruction, and by the opponent with the most life (CR 701.55).
import { expect, it } from 'vitest';
import { playedWhole, readCard } from './testing/play.js';
import type { PlayTable } from './testing/play.js';

const fiend = readCard('Fiend', 'Creature — Demon', '{0}', 'When Fiend enters, draw a card. Then each opponent faces a villainous choice — That player loses 3 life, or you draw a card.', '1/1');
const lord = readCard('Lord', 'Creature — Advisor', '{0}', 'If an opponent would face a villainous choice, they face that choice an additional time.', '1/1');

/** Every choice answered with its first option. */
const first = (t: PlayTable, name: string): PlayTable => { t.cast(0, name, (p) => (p.body.k === 'modes' ? { k: 'modes', modes: [0] } : undefined)); return t; };

it('faced once, or once more for each that says so, and never by what their own permanent says', () => {
  const play = (mine: number, theirs: number): number => first(playedWhole({ hands: [[fiend], []], battlefield: [Array(mine).fill(lord), Array(theirs).fill(lord)], libraries: [Array(5).fill(lord), []] }), 'Fiend').life(1);
  expect([play(0, 0), play(1, 0), play(2, 0), play(0, 1)]).toEqual([37, 34, 31, 37]);
});

it('the opponent with the most life among the opponents', () => {
  const schemer = readCard('Schemer', 'Creature — Rogue', '{0}', 'When Schemer enters, choose an opponent with the most life among your opponents. That player faces a villainous choice — They lose 4 life, or you draw a card.', '1/1');
  const t = playedWhole({ players: 3, hands: [[schemer], [], []], life: [50, 20, 30] });
  first(t, 'Schemer');
  expect([0, 1, 2].map((s) => t.life(s))).toEqual([50, 20, 26]);
});
