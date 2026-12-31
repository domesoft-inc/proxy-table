import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';
import { defaultAnswer, waitingOn } from './engine.js';

const zap = written('Zaplet', 'Instant', '{R}', 'Destroy target creature.');
const turn = written('Turn', 'Instant', '{B}', 'Change the target of target spell with a single target.');
const ox = written('Ox', 'Creature — Ox', '{G}', '', { pt: '2/2' });
const elk = written('Elk', 'Creature — Elk', '{G}', '', { pt: '2/2' });

describe('a spell pointed somewhere else (CR 115.7a)', () => {
  it('hits the other creature', () => {
    const t = playTable({ hands: [[zap], [turn]], battlefield: [[elk], [ox]] });
    const answer = (seat: 0 | 1, targetName: string) => {
      const state = t.sc.state;
      const next = defaultAnswer(state, t.sc.lib, seat)!;
      const prompt = state.pending!.prompts.find((p) => next.t === 'answer' && p.id === next.prompt)!;
      if (prompt.body.k === 'targets') t.d.act(seat, { t: 'answer', prompt: prompt.id, answer: { k: 'targets', chosen: [[{ obj: t.sc.id(targetName) }]] } });
      else t.d.act(seat, next);
    };
    t.d.act(0, { t: 'cast', obj: t.sc.id('Zaplet'), face: 'front' });
    while (t.sc.state.pending && waitingOn(t.sc.state)[0]) answer(0, 'Ox');
    t.d.act(0, { t: 'pass' });
    t.d.act(1, { t: 'cast', obj: t.sc.id('Turn'), face: 'front' });
    while (t.sc.state.pending && waitingOn(t.sc.state)[0]) answer(1, 'Zaplet');
    for (let i = 0; i < 12 && t.sc.state.zones.stack.length > 0; i++) {
      const w = waitingOn(t.sc.state)[0]!;
      if (t.sc.state.pending) answer(w.seat as 0 | 1, 'Elk');
      else t.d.act(w.seat, defaultAnswer(t.sc.state, t.sc.lib, w.seat)!);
    }
    expect([t.sc.find('Ox').zone, t.sc.find('Elk').zone]).toEqual(['battlefield', 'graveyard']);
  });
});
