// "Each player loses a third of their life, then discards a third of ..., Round up each time" (CR 107.1a): each part worked out when its turn comes (CR 608.2c).
import { expect, it } from 'vitest';
import { compileText } from './text/compile.js';
import { playedWhole, readCard, readings } from './testing/play.js';

const spell = (text: string) => { const c = readCard('Test Blight', 'Sorcery', '{0}', text); expect(readings(c), text).toEqual(readings(c).map(() => 'understood')); return c; };
const n = (kind: string, k: number, type = 'Creature — Ox') => Array.from({ length: k }, (_x, i) => readCard('Test ' + kind + ' ' + (i + 1), type, type.startsWith('Land') ? '' : '{1}', '', type.startsWith('Creature') ? '1/1' : undefined));
const counts = (t: ReturnType<typeof playedWhole>, seat: number) => ({ life: t.life(seat as 0), hand: t.sc.state.zones.hand[seat]!.length, creatures: count(t, seat, 'Ox'), lands: count(t, seat, 'Field'), others: count(t, seat, 'Rock') });
const count = (t: ReturnType<typeof playedWhole>, seat: number, kind: string) => t.names(t.sc.state.zones.battlefield.filter((id) => t.sc.state.objects[id]!.controller === seat)).filter((x) => x.includes(kind)).length;

it('a third of each, rounded up', () => {
  const c = spell('Each player loses a third of their life, then discards a third of the cards in their hand, then sacrifices a third of the creatures they control of their choice, then sacrifices a third of the lands they control of their choice. Round up each time.');
  const t = playedWhole({ players: 2, hands: [[c, ...n('Card', 4)], n('Paper', 3)], battlefield: [[...n('Ox', 4), ...n('Field', 7, 'Land')], [...n('Elder Ox', 3), ...n('Rock', 5, 'Artifact')]] });
  t.cast(0, 'Test Blight');
  // 40 less 14; 4 less 2; 4 less 2; 7 less 3. The other: 3 less 1, 3 less 1, no lands.
  expect([counts(t, 0), counts(t, 1)]).toEqual([{ life: 26, hand: 2, creatures: 2, lands: 4, others: 0 }, { life: 26, hand: 2, creatures: 2, lands: 0, others: 5 }]);
});

it('half of each, rounded down', () => {
  const c = spell('Each player loses half their life, then discards half the cards in their hand, then sacrifices half the permanents they control of their choice. Round down each time.');
  const t = playedWhole({ players: 2, hands: [[c, ...n('Card', 1)], n('Paper', 5)], battlefield: [n('Ox', 5), n('Rock', 1, 'Artifact')] });
  t.sc.state.players[1]!.life = 7;
  t.cast(0, 'Test Blight');
  expect([counts(t, 0), counts(t, 1)]).toEqual([{ life: 20, hand: 1, creatures: 3, lands: 0, others: 0 }, { life: 4, hand: 3, creatures: 0, lands: 0, others: 1 }]);
});

it('half and a third in one line, or no rounding said, stay by hand', () => {
  for (const text of ['Each player loses half their life, then discards a third of the cards in their hand, then sacrifices half the creatures they control of their choice. Round up each time.', 'Each player loses a third of their life.']) expect(compileText(text, { isSpell: true }).map((a) => a.conf), text).not.toContain('understood');
});
