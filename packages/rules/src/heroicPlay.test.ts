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
