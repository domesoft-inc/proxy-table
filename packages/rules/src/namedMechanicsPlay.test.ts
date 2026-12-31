// Named mechanics from card text to the table: a card is written, read by the compiler, and played through
// the engine. Each block names its rule. Near-miss wordings that must stay by hand are tried beside them.
import { describe, expect, it } from 'vitest';
import { playableActions } from './casting.js';
import { chars } from './characteristics.js';
import type { GameState, Seat } from './state.js';
import type { PlayTable } from './testing/play.js';
import { aimAt, countNamed, playTable, readCard, readings, written } from './testing/play.js';
import type { ScenarioOptions } from './testing/scenario.js';
import { basic, creature } from './testing/scenario.js';

const deck = (n = 12) => Array.from({ length: n }, (_x, i) => basic('Forest', 'Spare Wood ' + i));
/** A table whose players have cards to draw. */
const table = (opts: ScenarioOptions): PlayTable => playTable({ libraries: Array.from({ length: opts.players ?? 2 }, () => deck()), ...opts });
/** Goes on, everybody passing, to that seat's main phase in that turn or a later one. */
const mainOf = (t: PlayTable, seat: Seat, turn: number): void => void t.d.run((s: GameState) => s.turn.active === seat && s.turn.number >= turn && s.turn.step === 'main1' && s.turn.priority === seat && s.zones.stack.length === 0 && !s.pending, 600);
const offers = (t: PlayTable, seat: Seat, name: string, what: 'cast' | 'activate' = 'cast'): boolean => playableActions(t.sc.state, t.sc.lib, seat).some((h) => h.action.t === what && h.obj === t.sc.id(name));
/** Activates the first activated ability of the card and carries it to the end. */
const use = (t: PlayTable, seat: Seat, name: string, choose?: Parameters<PlayTable['activate']>[3]) =>
  t.activate(seat, name, chars(t.sc.state, t.sc.lib, t.sc.id(name)).abilities.findIndex((a) => a.ir.kind === 'activated'), choose);

describe('Plot (CR 702.170)', () => {
  const rustler = readCard('Test Rustler', 'Creature — Rogue', '{4}{R}', 'Haste\nPlot {1}{R} (You may pay {1}{R} and exile this card from your hand. Cast it as a sorcery on a later turn without paying its mana cost. Plot only as a sorcery.)', '4/2');
  const quick = readCard('Test Interjection', 'Instant', '{3}{R}', 'You gain 2 life.\nPlot {R}');

  it('exiles the card face up without the stack; it is cast for nothing on a later turn of its owner', () => {
    const t = table({ hands: [[rustler]] });
    use(t, 0, 'Test Rustler');
    expect(t.sc.find('Test Rustler')).toMatchObject({ zone: 'exile', revealedTo: 'all' });
    expect([t.sc.state.zones.stack.length, t.sc.state.turn.priority]).toStrictEqual([0, 0]);
    expect(offers(t, 0, 'Test Rustler')).toBe(false);
    mainOf(t, 1, 4);
    expect(offers(t, 0, 'Test Rustler')).toBe(false);
    mainOf(t, 0, 5);
    expect(t.sc.state.players[0]?.pool).toStrictEqual([]);
    t.cast(0, 'Test Rustler');
    expect(countNamed(t, 'Test Rustler')).toBe(1);
  });
  it('a plotted instant is still cast only as a sorcery (CR 702.170d)', () => {
    const t = table({ hands: [[quick]] });
    use(t, 0, 'Test Interjection');
    t.d.run((s) => s.turn.number === 5 && s.turn.step === 'upkeep' && s.turn.priority === 0, 600);
    expect(offers(t, 0, 'Test Interjection')).toBe(false);
    mainOf(t, 0, 5);
    t.cast(0, 'Test Interjection');
    expect(t.life(0)).toBe(42);
  });
  it('is not done on another player\'s turn', () => {
    const t = table({ hands: [[rustler]], turn: { active: 1, number: 4, priority: 0 } });
    expect(offers(t, 0, 'Test Rustler', 'activate')).toBe(false);
  });
  it('"When ~ becomes plotted" triggers from exile, also when an effect plots it (CR 702.170c)', () => {
    const herb = readCard('Test Herbalist', 'Creature — Plant', '{3}{G}', 'When this card becomes plotted, you gain 3 life.\nPlot {1}{G}', '3/2');
    const t = table({ hands: [[herb]] });
    use(t, 0, 'Test Herbalist');
    expect(t.life(0)).toBe(43);
    const hoarder = readCard('Test Hoarder', 'Enchantment', '{2}{U}', 'When this enchantment enters, exile target creature card from your graveyard. It becomes plotted.');
    const u = table({ hands: [[hoarder]], graveyards: [[herb]] });
    u.cast(0, 'Test Hoarder', aimAt(['Test Herbalist']));
    expect([u.life(0), u.sc.find('Test Herbalist').zone]).toStrictEqual([43, 'exile']);
    mainOf(u, 0, 5);
    u.cast(0, 'Test Herbalist');
    expect(countNamed(u, 'Test Herbalist')).toBe(1);
  });
});
