import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';
import { defaultAnswer, waitingOn } from './engine.js';

const singer = written('Singer', 'Creature — Bard', '{3}{U}', 'Warp {1}{U} (You may cast this card from your hand for its warp cost.)', { pt: '3/4' });

describe('warp (CR 702.185a)', () => {
  it('is exiled at the next end step and can be cast from exile only on a later turn', () => {
    const page = written('Page', 'Sorcery', '{G}', 'You gain 1 life.');
    const t = playTable({ hands: [[singer], []], battlefield: [[], []], libraries: [[page, page, page], [page, page, page]] });
    const floating = [...t.sc.state.players[0]!.pool];
    t.cast(0, 'Singer', (p) => (p.body.k === 'modes' ? { k: 'modes', modes: [p.body.texts.findIndex((x) => /warp/i.test(x))] } : p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined));
    expect(t.sc.state.zones.battlefield.length).toBe(1);
    for (let i = 0; i < 20 && t.sc.state.turn.step !== 'end'; i++) t.d.pass(t.sc.state.turn.priority!);
    t.settle();
    expect([t.sc.state.zones.battlefield.length, t.sc.state.zones.exile.length]).toEqual([0, 1]);
    const id = t.sc.state.zones.exile[0]!;
    // Refused for being the same turn, not for the time of the turn.
    expect(() => t.d.act(0, { t: 'cast', obj: id, face: 'front' })).toThrow(/not a card you can cast|only from your hand/);
    const turn = t.sc.state.turn.number;
    for (let i = 0; i < 200 && !(t.sc.state.turn.number > turn && t.sc.state.turn.active === 0 && t.sc.state.turn.step === 'main1'); i++) {
      const waiting = waitingOn(t.sc.state)[0];
      if (!waiting) break;
      t.d.act(waiting!.seat, defaultAnswer(t.sc.state, t.sc.lib, waiting!.seat)!);
    }
    t.sc.state.players[0]!.pool = floating;
    t.d.act(0, { t: 'cast', obj: id, face: 'front' });
    t.settle();
    expect(t.sc.state.zones.battlefield.length).toBe(1);
  });
});
