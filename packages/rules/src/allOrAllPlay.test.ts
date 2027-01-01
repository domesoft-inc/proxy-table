// "Destroy all lands or all creatures": one of the two, chosen as it resolves (CR 608.2d). "Return target creature
// and target land to their owners' hands": both at once (CR 608.2f).
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { aimAt, playTable, readCard, readings, written } from './testing/play.js';
import type { Chooser } from './testing/play.js';

const being = (name: string, cost = '{1}', text = '') => readCard('Test ' + name, 'Creature — Beast', cost, text, '2/2');
const soil = written('Test Soil', 'Land', '', '');
const choose = (n: number): Chooser => (p) => (p.body.k === 'modes' ? { k: 'modes', modes: [n] } : undefined);

describe('all of one kind or all of another', () => {
  const spell = readCard('Test Doom', 'Sorcery', '{B}', "Destroy all lands or all creatures. Creatures destroyed this way can't be regenerated.");
  it.each([[0, ['Test Ox']], [1, ['Test Soil']]] as const)('choice %i', (n, left) => {
    const t = playTable({ hands: [[spell], []], battlefield: [[soil], [soil, being('Ox')]] });
    const asked: string[][] = [];
    t.cast(0, 'Test Doom', (p, x) => { if (p.body.k === 'modes') asked.push([p.title, String(p.seat), ...p.body.texts]); return choose(n)(p, x); });
    // Only as it resolves, and of the player who cast it.
    expect(asked).toEqual([['choosing one', '0', "Destroy each land. Creatures destroyed this way can't be regenerated.", "Destroy each creature. Creatures destroyed this way can't be regenerated."]]);
    expect([...new Set(t.names(t.sc.state.zones.battlefield))]).toEqual(left);
  });
  it("only what the last sentence names can't be regenerated (CR 701.19c)", () => {
    const again = '{0}: Regenerate ~.';
    const field = readCard('Test Field', 'Land', '', again);
    const grove = readCard('Test Grove', 'Land Creature — Forest Dryad', '', again, '1/1');
    for (const [card, n, left] of [[spell, 0, ['Test Field', 'Test Ox']], [spell, 1, ['Test Field']],
      [readCard('Test Doom', 'Sorcery', '{B}', "Destroy all lands or all creatures. They can't be regenerated."), 0, ['Test Ox']]] as const) {
      const t = playTable({ hands: [[card], []], battlefield: [[], [field, grove, being('Ox', '{1}', again)]] });
      for (const name of ['Test Field', 'Test Grove', 'Test Ox']) { t.d.pass(0); t.activate(1, name, chars(t.sc.state, t.sc.lib, t.sc.id(name)).abilities.findIndex((a) => a.ir.kind === 'activated' && a.ir.effect.steps[0]?.op === 'regenerate')); }
      t.cast(0, 'Test Doom', choose(n));
      expect(t.names(t.sc.state.zones.battlefield).sort()).toEqual(left);
    }
  });
  it('is not read with one of a kind', () => {
    expect(readings(written('Test Odd', 'Sorcery', '{B}', 'Destroy all lands or target creature.'))).toEqual(['none']);
  });
});

describe('two targets returned together', () => {
  it('returns both, or the one that is still there', () => {
    const spell = readCard('Test Ebb', 'Instant', '{U}', "Return target creature you control and target creature you don't control to their owners' hands.");
    const t = playTable({ hands: [[spell], []], battlefield: [[being('Ox')], [being('Elk')]] });
    t.cast(0, 'Test Ebb', aimAt(['Test Ox'], ['Test Elk']));
    expect([t.names(t.sc.state.zones.hand[0]!), t.names(t.sc.state.zones.hand[1]!)]).toEqual([['Test Ox'], ['Test Elk']]);
  });
});
