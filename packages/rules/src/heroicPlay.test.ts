import { describe, expect, it } from 'vitest';
import { playTable, written } from './testing/play.js';

const pup = written('Pup', 'Creature — Dog', '{G}', 'Heroic — Whenever you cast a spell that targets this creature, put a +1/+1 counter on this creature.', { pt: '1/1' });
const grow = written('Grow', 'Instant', '{G}', 'Target creature gets +1/+1 until end of turn.');

describe('a trigger on a spell that targets the creature', () => {
  it('triggers for a spell aimed at it', () => {
    const t = playTable({ hands: [[grow], []], battlefield: [[pup], []] });
    t.cast(0, 'Grow');
    expect(t.sc.find('Pup', { zone: 'battlefield' }).counters['+1/+1']).toBe(1);
  });
});

describe('a creature that comes back as an enchantment only', () => {
  it('returns once', () => {
    const wisp = written('Lasting Wisp', 'Enchantment Creature — Glimmer', '{W}', "When this creature dies, if it was a creature, return it to the battlefield under its owner's control. It's an enchantment.", { pt: '2/2' });
    const zap = written('Zap', 'Instant', '{R}', 'Destroy target creature.');
    const t = playTable({ hands: [[zap], []], battlefield: [[wisp], []] });
    t.cast(0, 'Zap');
    const back = t.sc.find('Lasting Wisp', { zone: 'battlefield' });
    expect(back.zone).toBe('battlefield');
    expect(() => t.cast(0, 'Lasting Wisp')).toThrow();
  });
});

describe('damage to its controller is prevented', () => {
  it('takes no damage from a burn spell', () => {
    const vault = written('Still Vault', 'Land', '', 'Prevent all damage that would be dealt to you.');
    const bolt = written('Bolt', 'Instant', '{R}', 'Bolt deals 3 damage to target player or planeswalker.');
    const t = playTable({ hands: [[], [bolt]], battlefield: [[vault], []] });
    t.d.pass(0);
    t.cast(1, 'Bolt', (p) => (p.body.k === 'chooseTargets' ? undefined : undefined));
    expect(t.life(0)).toBe(40);
    expect(t.life(1)).toBeLessThanOrEqual(40);
  });
});
