import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';

const bear = written('Bear', 'Creature — Bear', '{G}', '', { pt: '2/2' });

describe('casting what was exiled', () => {
  it('takes the top card of each opponent\'s library, to be cast with any mana', () => {
    const thief = written('Thief', 'Sorcery', '{B}', "Exile the top card of each opponent's library. You may play those cards for as long as they remain exiled. If you cast a spell this way, you may spend mana as though it were mana of any color to cast it.");
    const cub = written('Cub', 'Creature — Bear', '{G}', '', { pt: '1/1' });
    const t = playTable({ hands: [[thief], []], libraries: [[], [cub]], pools: ['BB', ''] });
    t.cast(0, 'Thief');
    t.cast(0, 'Cub');
    expect(t.sc.find('Cub').controller).toBe(0);
  });

  it('lets the owner cast what was exiled', () => {
    const jailer = written('Jailer', 'Sorcery', '{W}', 'Exile target creature. For as long as that card remains exiled, its owner may cast it.');
    const t = playTable({ hands: [[jailer], []], battlefield: [[], [bear]] });
    t.cast(0, 'Jailer', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: t.sc.id('Bear') }]] } : undefined));
    expect(t.sc.find('Bear').zone).toBe('exile');
    expect(() => t.cast(0, 'Bear')).toThrow('That is not a card you can cast');
  });
});
