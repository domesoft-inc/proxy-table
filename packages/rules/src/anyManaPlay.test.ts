// "You may spend mana as though it were mana of any color", "you can spend mana of any type to cast creature spells" (CR 609.4b).
import { describe, expect, it } from 'vitest';
import { legalActions } from './engine.js';
import { basic } from './testing/scenario.js';
import { playTable, readCard, readings, written } from './testing/play.js';
import type { PlayTable } from './testing/play.js';

const lens = (text: string) => readCard('Test Lens', 'Artifact', '{1}', text);
const ox = written('Test Ox', 'Creature — Ox', '{G}{U}', '', { pt: '2/2' });
const tonic = readCard('Test Tonic', 'Sorcery', '{B}{R}', 'You gain 3 life.');
const grey = readCard('Test Grey', 'Creature — Ox', '{C}', '', '1/1');
const pump = readCard('Test Pump', 'Creature — Ox', '{1}', '{R}: You gain 1 life.', '1/1');
const plains = (n: number) => Array(n).fill(basic('Plains'));
const stone = readCard('Test Stone', 'Artifact', '{1}', '{T}: Add {C}.');
const offered = (t: PlayTable, seat = 0): string[] => legalActions(t.sc.state, t.sc.lib, seat).flatMap((h) => (h.action.t === 'cast' || h.action.t === 'activate' ? t.names([h.action.obj]) : [])).filter((n) => /Ox|Tonic|Grey|Pump/.test(n)).sort();
const table = (text: string | null, more = plains(2)) => playTable({ pools: ['', ''], hands: [[ox, tonic, grey], [written('Test Oxen', 'Creature — Ox', '{G}{U}', '', { pt: '2/2' })]], battlefield: [[...(text === null ? [] : [lens(text)]), pump, ...more], plains(2)] });

describe('mana of any colour', () => {
  it('for everything one pays, colourless symbols excepted', () => {
    expect(offered(table(null))).toEqual([]);
    const t = table('You may spend mana as though it were mana of any color.');
    expect(offered(t)).toEqual(['Test Ox', 'Test Pump', 'Test Tonic']);
    t.cast(0, 'Test Tonic');
    expect([t.life(0), offered(t)]).toEqual([43, []]);
    // Colourless mana too may be spent as though it had a colour.
    const pumped = table('You may spend mana as though it were mana of any color.', [stone]);
    pumped.activate(0, 'Test Pump', 0);
    expect(pumped.life(0)).toBe(41);
  });
  it('of any type to cast creature spells: those only, {C} among them', () => {
    const t = table('You can spend mana of any type to cast creature spells.');
    expect(offered(t)).toEqual(['Test Grey', 'Test Ox']);
    t.cast(0, 'Test Ox');
    expect(t.names(t.sc.state.zones.battlefield)).toContain('Test Ox');
  });
  it('"players": the others as well; "you": not them', () => {
    for (const [who, theirs] of [['Players', ['Test Oxen']], ['You', []]] as const) {
      const t = table(who + ' may spend mana as though it were mana of any color.');
      t.sc.state.turn.active = 1;
      t.sc.state.turn.priority = 1;
      expect(offered(t, 1)).toEqual(theirs);
    }
  });
  it('left by hand for what the check of the mana cannot judge', () => {
    for (const text of ['You may spend mana as though it were mana of any color to activate abilities of creatures you control.', 'You may spend white mana as though it were red mana.']) {
      expect(readings(written('Test Odd', 'Artifact', '{1}', text))).not.toEqual(['understood']);
    }
  });
});
