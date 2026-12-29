// Played: wordings a review found read wrongly, each seen to do what its words say.
import { describe, expect, it } from 'vitest';
import { aimAt, playTable, readings, written } from './testing/play.js';

describe('"is put into exile from the battlefield" (CR 603.6c, 603.10a)', () => {
  const bounce = () => written('Test Recall', 'Instant', '{U}', "Return target creature to its owner's hand.");
  const kill = () => written('Test End', 'Instant', '{B}', 'Destroy target creature.');
  const banish = () => written('Test Banish', 'Instant', '{W}', 'Exile target creature.');
  const table = (text: string) => {
    const wisp = written('Test Wisp', 'Creature — Spirit', '{1}', text, { pt: '1/1' });
    expect(readings(wisp)).toStrictEqual(['understood']);
    return playTable({ battlefield: [[wisp], []], hands: [[bounce(), kill(), banish()], []] });
  };

  it('only exile triggers "When ~ is put into exile from the battlefield"', () => {
    for (const [spell, gain] of [['Test Recall', 0], ['Test End', 0], ['Test Banish', 5]] as const) {
      const t = table('When ~ is put into exile from the battlefield, you gain 5 life.');
      const before = t.life(0);
      t.cast(0, spell, aimAt(['Test Wisp']));
      expect(t.life(0) - before, spell).toBe(gain);
    }
  });

  it('a graveyard or exile, and not a hand, triggers "dies or is put into exile from the battlefield"', () => {
    for (const [spell, gain] of [['Test Recall', 0], ['Test End', 5], ['Test Banish', 5]] as const) {
      const t = table('When ~ dies or is put into exile from the battlefield, you gain 5 life.');
      const before = t.life(0);
      t.cast(0, spell, aimAt(['Test Wisp']));
      expect(t.life(0) - before, spell).toBe(gain);
    }
  });
});
