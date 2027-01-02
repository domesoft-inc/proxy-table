// "Your opponents can't cast spells with the same name as the exiled card" (CR 607.2a, 201.2a, 601.3).
import { describe, expect, it } from 'vitest';
import { legalActions } from './engine.js';
import { aimAt, playTable, readCard, readings, written } from './testing/play.js';
import type { PlayTable } from './testing/play.js';

const EXILE = 'When ~ enters, exile target nonland permanent an opponent controls until ~ leaves the battlefield.\n';
const seal = (who = 'Your opponents') => readCard('Test Seal', 'Enchantment', '{W}', EXILE + who + " can't cast spells with the same name as the exiled card.");
const ox = written('Test Ox', 'Creature — Ox', '{G}', '', { pt: '3/3' });
const cat = written('Test Cat', 'Creature — Cat', '{G}', '', { pt: '1/1' });
const castable = (t: PlayTable, seat: number): string[] => legalActions(t.sc.state, t.sc.lib, seat).flatMap((h) => (h.action.t === 'cast' ? t.names([h.action.obj]) : [])).sort();


describe('spells named like the exiled card', () => {
  for (const [who, mine] of [['Your opponents', ['Test Ox']], ['Players', []]] as const) {
    it(who, () => {
      const start = () => playTable({ hands: [[seal(who), ox], [ox, cat]], battlefield: [[], [ox]] });
      const t = start();
      t.cast(0, 'Test Seal', aimAt([t.sc.state.zones.battlefield[0]!]));
      expect(castable(t, 0)).toEqual(mine);
      t.sc.state.turn.active = 1;
      t.sc.state.turn.priority = 1;
      expect(castable(t, 1)).toEqual(['Test Cat']);
    });
  }
  it('is not read of a card nothing exiled', () => {
    expect(readings(written('Test Odd', 'Enchantment', '{W}', "Your opponents can't cast spells with the same name as the exiled card."))).not.toEqual(['understood']);
  });
});
