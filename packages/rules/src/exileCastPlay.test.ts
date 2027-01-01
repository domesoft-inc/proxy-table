import { describe, expect, it } from 'vitest';
import { advance, mainOf } from './testing/advance.js';
import { written, playTable } from './testing/play.js';
import { basic } from './testing/scenario.js';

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
    const captive = written('Captive', 'Creature — Bear', '{G}', '', { pt: '2/2' });
    const jailer = written('Jailer', 'Sorcery', '{W}', 'Exile target creature. For as long as that card remains exiled, its owner may cast it.');
    const t = playTable({ hands: [[jailer], []], battlefield: [[], [captive, basic('Forest')]], libraries: [[bear, bear], [bear, bear]] });
    t.cast(0, 'Jailer', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: t.sc.id('Captive') }]] } : undefined));
    expect(t.sc.find('Captive').zone).toBe('exile');
    expect(() => t.cast(0, 'Captive')).toThrow('That is not a card you can cast');
    advance(t, mainOf(1, 0));
    t.cast(1, 'Captive');
    expect([t.sc.find('Captive').zone, t.sc.find('Captive').controller]).toStrictEqual(['battlefield', 1]);
  });
});
