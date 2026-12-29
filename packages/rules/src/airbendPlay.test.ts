import { describe, expect, it } from 'vitest';
import { playTable, readings, written } from './testing/play.js';
import { basic } from './testing/scenario.js';

const gust = written('Sharp Gust', 'Instant', '{W}', 'Airbend target nonland permanent.');
const hush = written('Loud Hush', 'Instant', '{W}', 'Airbend up to one other target creature or spell.');
const ox = written('Heavy Ox', 'Creature — Ox', '{3}{G}{G}', 'Flash', { pt: '5/5' });

describe('airbend', () => {
  it('is read', () => {
    expect(readings(gust)).toEqual(['understood']);
    expect(readings(hush)).toEqual(['understood']);
  });

  it('exiles a creature its owner may cast again for two', () => {
    const t = playTable({ hands: [[gust], []], battlefield: [[], [ox, basic('Forest', 'Spare Land')]] });
    t.cast(0, 'Sharp Gust');
    t.settle();
    const card = t.sc.find('Heavy Ox');
    expect(card.zone).toBe('exile');
    const permission = t.sc.state.ruleEffects.find((e) => e.rule === 'mayPlay' && e.objs.includes(card.id));
    expect(permission?.controller).toBe(1);
    expect(permission?.cast?.cost).toEqual([{ kind: 'generic', n: 2 }]);
    const before = t.sc.state.players[1]?.pool.length ?? 0;
    t.d.act(0, { t: 'pass' });
    t.cast(1, 'Heavy Ox');
    t.settle();
    expect(t.sc.find('Heavy Ox').zone).toBe('battlefield');
    expect(before - (t.sc.state.players[1]?.pool.length ?? 0)).toBe(2);
  });
});
