import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { written, playTable } from './testing/play.js';

const names = (t: ReturnType<typeof playTable>): string[] => t.sc.state.zones.battlefield.map((id) => chars(t.sc.state, t.sc.lib, id).name).sort();
const toTurnOf = (t: ReturnType<typeof playTable>, seat: number, step: string): void => {
  for (let i = 0; i < 120 && !(t.sc.state.turn.active === seat && t.sc.state.turn.step === step); i++) { t.settle(); if (t.sc.state.turn.priority !== null) t.d.pass(t.sc.state.turn.priority); }
};

describe('phasing (CR 702.26)', () => {
  const card = written('Card', 'Sorcery', '{G}', 'Draw a card.');
  const bear = written('Bear', 'Creature — Bear', '{G}', '', { pt: '2/2' });
  const fade = written('Fade', 'Instant', '{U}', 'Creatures you control phase out until your next turn.');

  it('takes a creature and what is attached to it, and brings them back before its controller untaps', () => {
    const chain = written('Chain', 'Enchantment — Aura', '{W}', 'Enchant creature\nEnchanted creature gets +1/+1.');
    const t = playTable({ hands: [[chain, fade], []], battlefield: [[bear], []], libraries: [[card, card, card], [card, card, card]] });
    t.cast(0, 'Chain', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: t.sc.id('Bear') }]] } : undefined));
    t.sc.find('Bear').counters['+1/+1'] = 1;
    t.cast(0, 'Fade');
    expect(names(t)).toEqual([]);
    expect(t.sc.state.zones.phased).toHaveLength(2);
    toTurnOf(t, 1, 'main1');
    expect(names(t)).toEqual([]);
    toTurnOf(t, 0, 'upkeep');
    expect(names(t)).toEqual(['Bear', 'Chain']);
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Bear')).power).toBe(4);
  });

  it('does not let a phased-out creature be targeted, and keeps a token', () => {
    const zap = written('Zap', 'Instant', '{R}', 'Destroy target creature.');
    const spawn = written('Spawn', 'Sorcery', '{G}', 'Create a 1/1 green Saproling creature token.');
    const t = playTable({ hands: [[spawn, fade, zap], []], libraries: [[card, card], [card, card]] });
    t.cast(0, 'Spawn');
    t.cast(0, 'Fade');
    expect(() => t.cast(0, 'Zap')).toThrow();
    expect(t.sc.state.zones.phased).toHaveLength(1);
  });
});
