// Casting from the graveyard only while a condition holds, and a cost that drops on a condition.
import { describe, expect, it } from 'vitest';
import { isAutomatic } from './effects/automatic.js';
import { explainAbility } from './text/explain.js';
import { playTable, written } from './testing/play.js';
import type { CardSpec } from './testing/scenario.js';

const read = (c: CardSpec) => { for (const a of c.extra) { expect([a.conf, isAutomatic(a), a.span?.text]).toStrictEqual(['understood', true, a.span?.text]); expect(explainAbility(a)).not.toMatch(/undefined|\[object/); } return c; };
const creature = (name: string, type = 'Soldier') => written(name, 'Creature — ' + type, '{1}', '', { pt: '2/2' });

describe('casting from the graveyard while you control a Zombie', () => {
  const card = () => read(written('Test Crawler', 'Creature — Skeleton', '{0}', 'You may cast Test Crawler from your graveyard as long as you control a Zombie.', { pt: '2/1' }));
  it('allowed with one', () => {
    const t = playTable({ graveyards: [[card()], []], battlefield: [[creature('Walker', 'Zombie')], []] });
    t.cast(0, 'Test Crawler');
    expect(t.sc.find('Test Crawler').zone).toBe('battlefield');
  });
  it('refused without', () => {
    const t = playTable({ graveyards: [[card()], []] });
    expect(() => t.cast(0, 'Test Crawler')).toThrow('refused');
  });
});

describe('a spell that costs less on a condition', () => {
  const card = () => read(written('Test Raid', 'Sorcery', '{3}', 'This spell costs {3} less to cast if you control a Zombie.\nYou gain 2 life.'));
  it('free with one', () => {
    const t = playTable({ pools: ['', ''], hands: [[card()], []], battlefield: [[creature('Walker', 'Zombie')], []] });
    t.cast(0, 'Test Raid');
    expect(t.life(0)).toBe(42);
  });
  it('full price without', () => {
    const t = playTable({ pools: ['', ''], hands: [[card()], []] });
    expect(() => t.cast(0, 'Test Raid')).toThrow('no default for the prompt');
  });
});
