import { describe, expect, it } from 'vitest';
import { playTable, written } from './testing/play.js';

const blood = written('Blood Price', 'Instant', '{4}{B}', "If you control a Swamp, you may pay 4 life rather than pay this spell's mana cost.\nDestroy target creature.");
const bog = written('Plain Bog', 'Land — Swamp', '', '');
const pup = written('Pup', 'Creature — Dog', '{G}', '', { pt: '1/1' });

describe('a cost other than mana', () => {
  it('may be life while the condition holds', () => {
    const t = playTable({ hands: [[blood], []], battlefield: [[bog], [pup]] });
    t.cast(0, 'Blood Price', (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : p.body.k === 'modes' ? { k: 'modes', modes: [1] } : undefined));
    expect(t.life(0)).toBe(36);
  });
});

describe('flash for the rest of the turn', () => {
  it('is a rule of the player until the turn ends', () => {
    const gust = written('Open Gate', 'Instant', '{U}', 'You may cast spells this turn as though they had flash.');
    const t = playTable({ hands: [[gust, pup], []], battlefield: [[], []] });
    t.cast(0, 'Open Gate');
    expect(t.sc.state.playerRules?.length ?? 0).toBeGreaterThan(0);
  });
});

describe('where a countered spell goes', () => {
  it('can be the top of its library', () => {
    const lapse = written('Slow Memory', 'Instant', '{U}', "Counter target spell. If that spell is countered this way, put it on top of its owner's library instead of into that player's graveyard.");
    const t = playTable({ hands: [[pup], [lapse]], battlefield: [[], []] });
    t.put(0, 'Pup');
    t.d.pass(0);
    t.cast(1, 'Slow Memory');
    expect(t.sc.find('Pup').zone).toBe('library');
  });
});

describe('creatures that are not enchanted', () => {
  it('are the only ones destroyed', () => {
    const sweep = written('Plain Sweep', 'Sorcery', '{W}', "Destroy all creatures that aren't enchanted.");
    const ward = written('Kind Ward', 'Enchantment — Aura', '{W}', 'Enchant creature');
    const t = playTable({ hands: [[ward, sweep], []], battlefield: [[pup], [written('Cub', 'Creature — Bear', '{G}', '', { pt: '2/2' })]] });
    t.cast(0, 'Kind Ward', (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: [t.sc.id('Pup')] } : undefined));
    t.cast(0, 'Plain Sweep');
    expect(t.sc.find('Pup').zone).toBe('battlefield');
    expect(t.sc.find('Cub').zone).toBe('graveyard');
  });
});
