import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';

const bear = written('Bear // Lesson', 'Creature — Bear // Sorcery', '{G} // {1}{G}', 'This creature enters prepared. (While it\'s prepared, you may cast a copy of its spell. Doing so unprepares it.)\n\n---\n\nYou gain 3 life.', { pt: '1/1', layout: 'prepare' });

describe('prepared creatures', () => {
  it('casts a copy of its spell once', () => {
    const t = playTable({ hands: [[bear], []], battlefield: [[], []] });
    t.cast(0, 'Bear');
    const creature = t.sc.state.zones.battlefield[0]!;
    expect(t.sc.state.objects[creature]!.designations).toContain('prepared');
    const pool = t.sc.state.players[0]!.pool.length;
    t.d.act(0, { t: 'cast', obj: creature, face: 'back' });
    t.settle();
    expect([t.sc.state.players[0]!.life, pool - t.sc.state.players[0]!.pool.length, (t.sc.state.objects[creature]!.designations ?? []).includes('prepared'), t.sc.state.zones.stack.length]).toEqual([43, 2, false, 0]);
    expect(() => t.d.act(0, { t: 'cast', obj: creature, face: 'back' })).toThrow();
  });
});
