// A player who pressed "pass until" (passing.ts) is still asked what only they can decide in the middle of an
// effect: whether to take the damage they are offered, in what order their cards go on their library.
import { describe, expect, it } from 'vitest';
import { waitingOn } from './engine.js';
import type { Answer } from './prompts.js';
import { defaultStops } from './state.js';
import { basic } from './testing/scenario.js';
import { playTable, read, written } from './testing/play.js';

const fill = Array.from({ length: 8 }, () => basic('Forest'));
type Kind = 'endOfTurn' | 'myTurn';

/** Seat 1 passes until then; seat 0, whose turn it is, casts this. What seat 1 is asked, and the table. */
function whilePassing(kind: Kind, text: string, answer: (k: string) => Answer | undefined) {
  const t = playTable({ hands: [[read(written('Test Dare', 'Sorcery', '{0}', text))], []], libraries: [fill, fill],
    battlefield: [[], [written('Test Bear', 'Creature — Bear', '{1}', '', { pt: '2/2' }), written('Test Wolf', 'Creature — Wolf', '{1}', '', { pt: '2/2' })]] });
  for (const p of t.sc.state.players) p.stops = defaultStops();
  t.d.act(1, { t: 'setStops', stops: { ...t.sc.state.players[1]!.stops, passUntil: { k: kind, turn: t.sc.state.turn.number } } });
  t.d.act(0, { t: 'cast', obj: t.sc.id('Test Dare'), face: 'front' });
  const asked: string[] = [];
  for (let i = 0; i < 40 && t.sc.state.zones.stack.length > 0; i++) {
    const seat = waitingOn(t.sc.state)[0]!.seat;
    const p = t.sc.state.pending?.prompts.find((x) => x.seat === seat);
    if (seat === 1 && p) asked.push(p.body.k);
    const mine = seat === 1 && p ? answer(p.body.k) : undefined;
    if (p && mine) t.d.act(seat, { t: 'answer', prompt: p.id, answer: mine }); else if (p) t.d.answerDefault(seat); else t.d.pass(seat);
  }
  return { t, asked };
}

describe.each<Kind>(['endOfTurn', 'myTurn'])('passing until %s', (kind) => {
  it('is asked about the damage, and the answer counts', () => {
    const { t, asked } = whilePassing(kind, 'Any player may have Test Dare deal 5 damage to them. If no one does, you gain 1 life.', (k) => (k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined));
    expect(asked).toStrictEqual(['yesNo']);
    expect([t.life(0), t.life(1)]).toStrictEqual([40, 35]);
  });
  it('is asked for the order of their own cards on their library (CR 401.4)', () => {
    const { t, asked } = whilePassing(kind, "Put all creatures on top of their owners' libraries.", () => undefined);
    expect(asked).toHaveLength(1);
    expect(t.names(t.sc.state.zones.library[1] ?? []).filter((n) => n.startsWith('Test'))).toHaveLength(2);
  });
});

it.each(['.', ' in any order.'])('"up to two target cards from your graveyard on the bottom of your library%s" is one instruction, the order said or not (CR 401.4)', (end) => {
  const spec = read(written('Test Tuck', 'Sorcery', '{0}', 'Put up to two target cards from your graveyard on the bottom of your library' + end));
  expect(JSON.stringify(spec.extra)).toContain('"op":"move"');
  expect(JSON.stringify(spec.extra)).toContain('"pos":"bottom"');
});
