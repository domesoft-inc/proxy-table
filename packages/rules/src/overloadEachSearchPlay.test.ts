import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';

const gust = written('Gust', 'Sorcery', '{1}{W}', "Exile target creature you don't control. For each creature exiled this way, its controller searches their library for a basic land card. Those players put those cards onto the battlefield tapped, then shuffle.\nOverload {4}{W}{W}");
const ox = written('Ox', 'Creature — Ox', '{G}', '', { pt: '2/2' });
const elk = written('Elk', 'Creature — Elk', '{G}', '', { pt: '2/2' });
const plain = (n: string) => written(n, 'Basic Land — Plains', '', '');

describe('a land for each creature exiled', () => {
  it('searches twice for a player who lost two', () => {
    const t = playTable({ hands: [[gust], []], battlefield: [[], [ox, elk]], libraries: [[], [plain('P1'), plain('P2')]] });
    t.cast(0, 'Gust', (p) => (p.body.k === 'modes' ? { k: 'modes', modes: [1] } : p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.slice(0, 1) } : undefined));
    expect(t.sc.state.zones.battlefield.length).toBe(2);
    expect(t.sc.state.zones.exile.length).toBe(2);
  });
});
