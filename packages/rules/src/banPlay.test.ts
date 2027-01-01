import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';

const bear = written('Bear', 'Creature — Bear', '{G}', '', { pt: '2/2' });

describe('bans and casts from elsewhere', () => {
  it('stops an opponent casting a noncreature spell dearer than their lands', () => {
    const warden = written('Warden', 'Creature — Soldier', '{W}', "Each opponent can't cast noncreature spells with mana value greater than the number of lands that player controls.", { pt: '2/2' });
    const boon = written('Boon', 'Instant', '{1}{U}', 'Draw a card.');
    const wood = written('Forest', 'Basic Land — Forest', '', '');
    const t = playTable({ hands: [[], [boon]], battlefield: [[warden], [wood]], libraries: [[bear], [bear]] });
    t.d.pass(0);
    expect(() => t.cast(1, 'Boon')).toThrow();
    const u = playTable({ hands: [[], [boon]], battlefield: [[warden], [wood, wood]], libraries: [[bear], [bear]] });
    u.d.pass(0);
    u.cast(1, 'Boon');
    expect(u.sc.state.zones.hand[1]).toHaveLength(1);
  });

  it('does not count a spell cast from hand', () => {
    const watcher = written('Watcher', 'Creature — Bird', '{W}', 'Whenever another player casts a spell from anywhere other than their hand, draw a card.', { pt: '1/1' });
    const jolt = written('Joltlet', 'Instant', '{U}', 'You gain 1 life.');
    const t = playTable({ hands: [[], [jolt]], battlefield: [[watcher], []], libraries: [[written('A', 'Sorcery', '{B}', ''), written('B', 'Sorcery', '{B}', '')], []] });
    t.d.pass(0);
    t.cast(1, 'Joltlet');
    t.settle();
    expect(t.sc.state.zones.hand[0]).toHaveLength(0);
  });
});
