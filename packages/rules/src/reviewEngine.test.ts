import { describe, expect, it } from 'vitest';
import { written, playTable, fight } from './testing/play.js';
import { legalActions } from './engine.js';

const echo = written('Echo Hall', 'Enchantment', '{U}', 'Whenever an attacking ability of a creature you control triggers, you may copy that ability.');
const herald = written('Watcher', 'Creature — Goblin', '{R}', 'Whenever an attacking ability of a creature you control triggers, you may copy that ability.\nWhenever Watcher attacks, you gain 2 life.', { pt: '1/1' });
const payback = written('Payback', 'Instant', '{W}', "Prevent all damage that would be dealt to you and planeswalkers you control this turn by sources you don't control. If damage from a creature source is prevented this way, Payback deals that much damage to that creature. If damage from a noncreature source is prevented this way, Payback deals that much damage to the source's controller.");
const retort = written('Retort', 'Instant', '{W}', "Prevent all damage that would be dealt to you and planeswalkers you control this turn by sources you don't control. If damage from a creature source is prevented this way, Retort deals that much damage to that creature. If damage from a noncreature source is prevented this way, Retort deals that much damage to the source's controller.");
const zap = written('Zaplet', 'Instant', '{R}', 'Zaplet deals 3 damage to any target.');
const hall = written('Attic // Cellar', 'Enchantment — Room', '{1}{B} // {4}{B}', 'Whenever a creature you control dies, you gain 2 life.\n\n---\n\nWhen you unlock this door, draw a card.', { layout: 'split' });

describe('engine review fixes', () => {
  it('does not let a copying watcher set itself off (CR 603.2)', () => {
    const t = playTable({ battlefield: [[echo, herald], []] });
    fight(t, [['Watcher', 1]], [], (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined));
    expect(t.sc.state.players[0]!.life).toBeGreaterThan(40);
  });

  it('does not deal dealt-back damage back again', () => {
    const t = playTable({ hands: [[payback, zap], [retort]], battlefield: [[], []] });
    t.cast(0, 'Payback');
    t.d.act(0, { t: 'pass' });
    t.cast(1, 'Retort');
    t.cast(0, 'Zaplet', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ player: 1 }]] } : undefined));
    expect(t.sc.state.players.map((p) => p.life)).toEqual([40, 40]);
  });

  it('offers a Room for the price of one door (CR 709.3a)', () => {
    const lands = ['A', 'B'].map((n) => written('Bog ' + n, 'Basic Land — Swamp', '', ''));
    const t = playTable({ hands: [[hall], []], battlefield: [lands, []], pools: ['', ''] });
    expect(JSON.stringify(legalActions(t.sc.state, t.sc.lib, 0))).toContain('"cast"');
  });
});
