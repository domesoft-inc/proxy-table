// Readings that played as if right and were not, found by playing what real cards print, each with
// invented cards: the second list of the audit by play.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { advance } from './testing/advance.js';
import { aimAt, both, fight, pick, playTable, readCard, say, type Chooser, type PlayTable } from './testing/play.js';
import { basic, commander, creature, type CardSpec } from './testing/scenario.js';

const ox = (name = 'Test Ox', p = 2, t = 2): CardSpec => creature(name, '{1}', p, t);
const being = (name: string, type: string, pt: string, text: string): CardSpec => readCard(name, 'Creature — ' + type, '{1}', text, pt);
const spell = (name: string, text: string): CardSpec => readCard(name, 'Instant', '{1}', text);
const lands = (n: number): CardSpec[][] => Array.from({ length: n }, () => Array.from({ length: 8 }, () => basic('Plains')));
const board = (t: PlayTable): string[] => t.names(t.sc.state.zones.battlefield);
const yard = (t: PlayTable, seat: number): string[] => t.names(t.sc.state.zones.graveyard[seat] ?? []);
const exiled = (t: PlayTable): string[] => t.names(t.sc.state.zones.exile);
const modes = (...m: number[]): Chooser => (p) => (p.body.k === 'modes' ? { k: 'modes', modes: m } : undefined);
/** The activated ability of that permanent whose text has these words. */
const use = (t: PlayTable, seat: number, name: string, words: string, choose?: Chooser): void => {
  const at = chars(t.sc.state, t.sc.lib, t.sc.id(name)).abilities.findIndex((a) => a.ir.kind === 'activated' && a.ir.span.text.includes(words));
  t.activate(seat, name, at, choose);
};

describe('a permanent given "During your turn, this creature has first strike" (CR 613.1f, 613.8a)', () => {
  const spire = readCard('Test Spire', 'Land', '', '{T}: Add {U} or {R}.\n{U}{R}: Until end of turn, this land becomes a 2/1 blue and red Elemental creature with "During your turn, this creature has first strike." It\'s still a land.');
  const keywords = (t: PlayTable, name: string): string[] => chars(t.sc.state, t.sc.lib, t.sc.id(name)).keywords;
  it('has it in combat on its controller\'s turn: the blocker deals no damage', () => {
    const t = playTable({ libraries: lands(2), battlefield: [[spire], [ox()]] });
    use(t, 0, 'Test Spire', 'becomes');
    expect(keywords(t, 'Test Spire')).toStrictEqual(['firstStrike']);
    fight(t, [['Test Spire', 1]], [['Test Ox', 'Test Spire']]);
    expect([board(t), yard(t, 1)]).toStrictEqual([['Test Spire'], ['Test Ox']]);
    advance(t, (s) => s.turn.active === 1);
    expect([keywords(t, 'Test Spire'), chars(t.sc.state, t.sc.lib, t.sc.id('Test Spire')).types]).toStrictEqual([[], ['land']]);
  });
  it('and not on another player\'s turn', () => {
    const t = playTable({ libraries: lands(2), turn: { active: 1, priority: 0 }, battlefield: [[spire], [ox()]] });
    use(t, 0, 'Test Spire', 'becomes');
    expect([keywords(t, 'Test Spire'), chars(t.sc.state, t.sc.lib, t.sc.id('Test Spire')).power]).toStrictEqual([[], 2]);
  });
  it('the same of what an Equipment gives; gone once it loses all abilities', () => {
    const blade = readCard('Test Blade', 'Artifact — Equipment', '{1}', 'Equipped creature has "During your turn, this creature has first strike."\nEquip {1}');
    const t = playTable({ libraries: lands(2), battlefield: [[ox(), blade], []], hands: [[spell('Test Hush', 'Target creature loses all abilities until end of turn.')], []] });
    use(t, 0, 'Test Blade', 'Equip', aimAt(['Test Ox']));
    expect(keywords(t, 'Test Ox')).toStrictEqual(['firstStrike']);
    t.cast(0, 'Test Hush', aimAt(['Test Ox']));
    expect(keywords(t, 'Test Ox')).toStrictEqual([]);
  });
});
