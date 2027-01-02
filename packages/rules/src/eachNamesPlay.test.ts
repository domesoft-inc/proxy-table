// "Each player chooses a creature type", "each player chooses a color" (CR 101.4), and what is then done with what those choices single out.
import { expect, it } from 'vitest';
import { compileText } from './text/compile.js';
import { playedWhole, readCard, readings } from './testing/play.js';
import type { Chooser, PlayTable } from './testing/play.js';

const spell = (text: string) => { const c = readCard('Test Call', 'Sorcery', '{0}', text); expect(readings(c), text).toEqual(readings(c).map(() => 'understood')); return c; };
const being = (name: string, cost = '{G}', text = '') => readCard('Test ' + name, 'Creature — ' + name, cost, text, '2/2');
const thing = (name: string, cost: string) => readCard('Test ' + name, 'Artifact', cost, '');
/** Each seat's choice, by seat. */
const choose = (...of: string[]): Chooser => (p) => (p.body.k === 'chooseType' ? { k: 'chooseType', type: of[p.seat]! } : p.body.k === 'chooseColor' ? { k: 'chooseColor', color: of[p.seat] as 'W' } : undefined);
const board = (t: PlayTable, seat: number): string[] => t.names(t.sc.state.zones.battlefield.filter((id) => t.sc.state.objects[id]!.controller === seat)).sort();

it('reads these three and no others', () => {
  for (const text of ['Each player chooses a creature type. Destroy all creatures of a type chosen this way.', 'Each player chooses a color. Then exile each permanent of a color chosen this way.']) expect(compileText(text, { isSpell: true }).map((a) => a.conf), text).not.toContain('understood');
});

it('creature cards of any type chosen come back, each to its owner, lands and other kinds stay', () => {
  const t = playedWhole({ players: 3, hands: [[spell('Each player chooses a creature type. Each player returns all creature cards of a type chosen this way from their graveyard to the battlefield.')], [], []],
    graveyards: [[being('Elf'), being('Goat')], [being('Bear'), being('Elf'), being('Shape', '{G}', 'Changeling')], [being('Goat'), thing('Elfin', '{1}')]] });
  t.cast(0, 'Test Call', choose('elf', 'Bear', 'Ooze'));
  expect([0, 1, 2].map((s) => board(t, s))).toEqual([['Test Elf'], ['Test Bear', 'Test Elf', 'Test Shape'], []]);
  // One after the other in turn order, each for all to see.
  expect(t.asked.filter((p) => p.body.k === 'chooseType').map((p) => [p.seat, p.private ?? false])).toEqual([[0, false], [1, false], [2, false]]);
});

it('creatures of no type chosen are destroyed for good', () => {
  const t = playedWhole({ players: 2, hands: [[spell("Each player chooses a creature type. Destroy all creatures that aren't of a type chosen this way. They can't be regenerated.")], []],
    battlefield: [[being('Elf'), being('Goat', '{G}', '{0}: Regenerate ~.'), thing('Rock', '{1}')], [being('Bear'), being('Ape')]] });
  t.activate(0, 'Test Goat', 0);
  t.cast(0, 'Test Call', choose('Elf', 'Bear'));
  expect([board(t, 0), board(t, 1)]).toEqual([['Test Elf', 'Test Rock'], ['Test Bear']]);
});

it('permanents that are not only the color their controller chose are exiled, colorless ones stay', () => {
  const t = playedWhole({ players: 2, hands: [[spell("Each player chooses a color. Then exile each permanent unless it's colorless or it's only the color its controller chose.")], []],
    battlefield: [[being('Elf'), being('Imp', '{R}'), being('Mix', '{R}{G}'), thing('Rock', '{1}')], [being('Bear'), being('Fox', '{R}')]] });
  t.cast(0, 'Test Call', choose('G', 'R'));
  expect([board(t, 0), board(t, 1)]).toEqual([['Test Elf', 'Test Rock'], ['Test Fox']]);
  expect(t.sc.find('Test Mix').zone).toBe('exile');
});
