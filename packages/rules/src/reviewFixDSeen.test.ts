// Who may see what is face down of a permanent another player took (CR 708.5, 731.2e).
import { describe, expect, it } from 'vitest';
import type { ObjId, Seat } from './state.js';
import { both, playTable, readCard, say } from './testing/play.js';
import type { PlayTable } from './testing/play.js';
import { viewFor } from './view.js';

const morph = readCard('Test Morph', 'Creature — Beast', '{G}', 'Morph {G}\nTrample', '5/5');
const boar = readCard('Test Boar', 'Creature — Boar', '{G}', 'Mutate {G}\nVigilance', '1/1');
const borrow = readCard('Test Borrow', 'Instant', '{U}', 'Gain control of target creature until end of turn.');
const take = (t: PlayTable, id: ObjId) => { t.d.passAll((s) => s.turn.priority === 1); return t.cast(1, 'Test Borrow', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: id }]] } : undefined)); };
const seenBy = (t: PlayTable, seat: Seat | null, id: ObjId) => viewFor(t.sc.state, t.sc.lib, seat).battlefield.find((o) => o.id === id);
const faceDown = (t: PlayTable): ObjId => { const id = t.sc.id('Test Morph'); t.sc.state.objects[id]!.status.faceDown = true; return id; };

describe('what is face down of a permanent is for whoever controls it now', () => {
  it('a card that lies face down under a merged permanent', () => {
    const t = playTable({ players: 3, battlefield: [[morph]], hands: [[boar], [borrow]] });
    const id = faceDown(t);
    t.cast(0, 'Test Boar', both(
      (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: id }]] } : p.body.k === 'modes' && p.title === 'choosing how to cast a spell' ? { k: 'modes', modes: [p.body.texts.findIndex((x) => /mutate cost/.test(x))] } : undefined), say(true)));
    const under = () => [0, 1, 2, null].map((seat) => seenBy(t, seat, id)?.under?.map((u) => u?.name ?? null));
    expect(under()).toStrictEqual([['Test Morph'], [null], [null], [null]]);
    take(t, id);
    expect(under()).toStrictEqual([[null], ['Test Morph'], [null], [null]]);
  });
  it('a permanent that is face down itself', () => {
    const t = playTable({ players: 3, battlefield: [[morph]], hands: [[], [borrow]] });
    const id = faceDown(t);
    const names = () => [0, 1, 2, null].map((seat) => seenBy(t, seat, id)?.def?.name ?? null);
    expect(names()).toStrictEqual(['Test Morph', null, null, null]);
    take(t, id);
    expect(names()).toStrictEqual([null, 'Test Morph', null, null]);
  });
});
