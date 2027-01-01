import { describe, expect, it } from 'vitest';
import { playTable, readings, written } from './testing/play.js';

const greeter = written('Door Greeter', 'Creature — Human', '{W}', 'When Door Greeter enters, you gain 1 life.', { pt: '1/1' });
const horn = written('Echo Horn', 'Artifact', '{1}', 'If a creature entering causes a triggered ability of a permanent you control to trigger, that ability triggers an additional time.');
const hush = written('Quiet Orb', 'Artifact', '{1}', "Creatures entering don't cause abilities to trigger.");

describe('abilities triggered by something entering', () => {
  it('are read', () => {
    expect([...readings(horn), ...readings(hush)]).toEqual(['understood', 'understood']);
  });

  it('trigger once more with a doubler, and not at all with a stopper', () => {
    for (const [board, life] of [[[], 41], [[horn], 42], [[hush], 40], [[horn, hush], 40]] as const) {
      const t = playTable({ hands: [[greeter], []], battlefield: [[...board], []] });
      t.cast(0, 'Door Greeter');
      t.settle();
      expect(t.life(0)).toBe(life);
    }
  });
});
