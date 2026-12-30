// Readings that played as if right and were not, found by comparing what real cards print with what the
// engine did; each with invented cards. Fourth round: counters that protect, or doom, what they are on, an
// "if" about a creature that has left again, "other" after a target of another kind, "once each turn"
// after it was done, amounts of a spell that is gone, and what a creature put there attacking attacks.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { advance } from './testing/advance.js';
import { aimAt, both, countersOf, fight, pick, playTable, readCard, say, type Chooser, type PlayTable } from './testing/play.js';
import { basic, commander, creature, placed, token, type CardSpec } from './testing/scenario.js';

const being = (name: string, type: string, pt: string, text = '', cost = '{1}'): CardSpec => readCard(name, 'Creature — ' + type, cost, text, pt);
const ox = (name = 'Test Ox', p = 2, t = 2): CardSpec => creature(name, '{1}', p, t);
const ench = (name: string, text: string): CardSpec => readCard(name, 'Enchantment', '{1}', text);
const spell = (name: string, text: string, cost = '{1}'): CardSpec => readCard(name, 'Instant', cost, text);
const lands = (n: number): CardSpec[][] => Array.from({ length: n }, () => Array.from({ length: 8 }, () => basic('Plains')));
const board = (t: PlayTable): string[] => t.names(t.sc.state.zones.battlefield);
const exiled = (t: PlayTable): string[] => t.names(t.sc.state.zones.exile);
const yard = (t: PlayTable, seat: number): string[] => t.names(t.sc.state.zones.graveyard[seat] ?? []);
const lives = (t: PlayTable): number[] => t.sc.state.players.map((p) => p.life);
const xIs = (x: number): Chooser => (p) => (p.body.k === 'x' ? { k: 'x', x } : undefined);
/** Both players pass once: the top of the stack resolves, and what it triggered waits. */
const resolveOne = (t: PlayTable): void => { t.d.pass(0); t.d.pass(1); };
const mana = (t: PlayTable): void => { for (const c of 'WWWUUUBBBRRRGGG') t.sc.state.players[0]!.pool.push({ type: c as 'W', snow: false, source: null, restriction: null }); };

describe('a finality counter (CR 122.1h)', () => {
  const doom = spell('Test Doom', 'Destroy target creature.');
  it('what has one is exiled instead of going to the graveyard, and does not die', () => {
    const watch = ench('Test Watch', 'Whenever a creature you control dies, you gain 1 life.');
    const t = playTable({ libraries: lands(2), battlefield: [[watch, placed(ox(), { counters: { finality: 1 } })], []], hands: [[doom], []] });
    t.cast(0, 'Test Doom', aimAt(['Test Ox']));
    expect([exiled(t), yard(t, 0), t.life(0)]).toStrictEqual([['Test Ox'], ['Test Doom'], 40]);
  });
  it('also when it is sacrificed or dealt lethal damage; back to the hand it goes as ever', () => {
    const after = (text: string): string[][] => {
      const t = playTable({ libraries: lands(2), battlefield: [[placed(ox(), { counters: { finality: 2 } })], []], hands: [[spell('Test End', text)], []] });
      t.cast(0, 'Test End', both(aimAt(['Test Ox']), pick('Test Ox')));
      return [exiled(t), yard(t, 0), t.names(t.hand(0))];
    };
    expect(after('Sacrifice a creature.')).toStrictEqual([['Test Ox'], ['Test End'], []]);
    expect(after('Test End deals 2 damage to target creature.')).toStrictEqual([['Test Ox'], ['Test End'], []]);
    expect(after("Return target creature to its owner's hand.")).toStrictEqual([[], ['Test End'], ['Test Ox']]);
  });
  it('without one it dies', () => {
    const t = playTable({ libraries: lands(2), battlefield: [[ox()], []], hands: [[doom], []] });
    t.cast(0, 'Test Doom', aimAt(['Test Ox']));
    expect([exiled(t), yard(t, 0)]).toStrictEqual([[], ['Test Ox', 'Test Doom']]);
  });
  it('a card returned with one comes back once', () => {
    const horse = being('Test Horse', 'Horse', '3/3', "Whenever Test Horse attacks, return up to one target artifact, creature, or non-Aura enchantment card with mana value 3 or less from your graveyard to the battlefield with a finality counter on it. It's a 1/1 Spirit creature with flying in addition to its other types.");
    const t = playTable({ libraries: lands(2), battlefield: [[horse], []], graveyards: [[readCard('Test Rock', 'Artifact', '{2}', '')], []], hands: [[doom], []] });
    fight(t, [['Test Horse', 1]], [], (p, x) => aimAt(['Test Rock'])(p, x));
    const d = chars(t.sc.state, t.sc.lib, t.sc.id('Test Rock'));
    expect([d.types, d.power, d.keywords]).toStrictEqual([['artifact', 'creature'], 1, ['flying']]);
    mana(t);
    t.cast(0, 'Test Doom', aimAt(['Test Rock']));
    expect([exiled(t), yard(t, 0)]).toStrictEqual([['Test Rock'], ['Test Doom']]);
  });
});
