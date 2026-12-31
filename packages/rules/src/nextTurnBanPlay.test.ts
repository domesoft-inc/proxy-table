import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';

const decree = written('Decree', 'Sorcery', '{W}', "Each opponent can't cast instant or sorcery spells during that player's next turn.");
const zap = written('Zaplet', 'Instant', '{R}', 'Draw a card.');
const fill = Array.from({ length: 8 }, (_x, i) => written('F' + i, 'Sorcery', '{9}', ''));

describe('a ban for that player\'s next turn (CR 611.2a)', () => {
  it('not now, only on their own next turn', () => {
    const t = playTable({ hands: [[decree], [zap, written('Zap2', 'Instant', '{R}', 'Draw a card.')]], libraries: [fill, fill] });
    t.cast(0, 'Decree');
    const may = (name: string): boolean => { t.sc.state.players[1]!.pool = [{ type: 'R', snow: false, source: null, restriction: null }]; try { return t.d.act(1, { t: 'cast', obj: t.sc.id(name), face: 'front' }).ok; } catch { return false; } };
    t.d.pass(0);
    expect(may('Zaplet')).toBe(true);
    t.d.run(() => t.sc.state.turn.active === 1 && t.sc.state.turn.step === 'main1' && t.sc.state.turn.priority === 1, 200);
    expect(may('Zap2')).toBe(false);
  });
});
