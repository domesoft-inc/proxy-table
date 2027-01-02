// Costs and mana: findings put off from a review of the engine.
import { describe, expect, it } from 'vitest';
import { payCost, runTask } from './costs.js';
import { landsCouldProduce } from './couldProduce.js';
import type { ConditionIR, CostIR } from './ir.js';
import { manaSources } from './mana.js';
import type { TaskOf } from './state.js';
import type { PlayTable } from './testing/play.js';
import { playTable, playedWhole, readCard } from './testing/play.js';
import type { CardSpec } from './testing/scenario.js';
import { basic, creature, placed } from './testing/scenario.js';

const land = (name: string, text: string): CardSpec => readCard(name, 'Land', '', text);
const pool = (t: PlayTable): string => t.sc.state.players[0]!.pool.map((u) => u.type).sort().join('');
const tap = (t: PlayTable, name: string, ability = 0): string => { t.d.act(0, { t: 'manaAbility', obj: t.sc.id(name), ability, choice: null }); return pool(t); };

it('"discard a card at random" beside a card that is named: never the same one, whatever the order of the hand (CR 601.2b, 601.2h)', () => {
  const red = creature('Test Red', '{R}', 1, 1);
  const green = creature('Test Green', '{G}', 1, 1);
  const discard = (filter: object, more: object = {}): object => ({ k: 'discard', what: { t: 'choose', filter: { zone: 'hand', ...filter } }, n: 1, ...more });
  const cost = { parts: [discard({}, { random: true }), discard({ colors: ['R'] })] } as unknown as CostIR;
  const pay = (hand: CardSpec[]): string | number => {
    const t = playTable({ hands: [hand, []] });
    const r = payCost(t.sc.state, t.sc.lib, 0, cost, null, { x: null, plan: null, chosen: [[], [t.sc.id('Test Red')]] } as unknown as Parameters<typeof payCost>[5], null);
    return r.ok ? r.paid.discarded?.length ?? 0 : r.reason;
  };
  expect([pay([red, green]), pay([green, red])]).toStrictEqual([2, 2]);
  expect(pay([red])).toMatch(/not enough cards/);
});

it('a payment whose spell a fix took off the stack is over, whatever its cost asks of X', () => {
  const t = playTable({});
  const cost = { parts: [{ k: 'discard', what: { t: 'choose', filter: { zone: 'hand', manaValueX: '=' } }, n: 1 }] } as unknown as CostIR;
  expect(() => runTask(t.sc.state, t.sc.lib, { k: 'pay', obj: 'gone', seat: 0, cost, stage: 0, memo: {} } as unknown as TaskOf<'pay'>)).not.toThrow();
});

describe('what a land could produce (CR 106.7)', () => {
  const quiet = readCard('Test Damper', 'Enchantment', '{1}', 'If a land is tapped for two or more mana, it produces {C} instead of any other type and amount.');
  const each = land('Test Each', '{T}: For each color among permanents you control, add one mana of that color.');
  it('a mana of each color is all one output: two or more of them', () => {
    const could = (field: CardSpec[]): string[] => { const t = playTable({ battlefield: [[each, ...field], []] }); return landsCouldProduce(t.sc.state, t.sc.lib, 0, { lands: 'you', of: 'type' }); };
    const two = [creature('Test Green', '{G}', 1, 1), creature('Test Blue', '{U}', 1, 1)];
    expect([could(two).sort(), could([...two, quiet]), could([two[0]!, quiet])]).toStrictEqual([['G', 'U'], ['C'], ['G']]);
  });
  it('"that a basic land you control could produce", one land after another', () => {
    const copy = readCard('Test Copy', 'Land — Test', '', '{T}: Add one mana of any color that a basic land you control could produce.');
    const own = land('Test Grove', '{T}: Add {G}.');
    const could = (...field: CardSpec[]): string[] => { const t = playTable({ battlefield: [[], [copy, ...field]] }); return landsCouldProduce(t.sc.state, t.sc.lib, 0, { lands: 'opponent', of: 'color', subtype: 'Test' }); };
    expect([could(own), could(own, basic('Island'))]).toStrictEqual([[], ['U']]);
  });
});

describe('a condition of what changes the mana is asked once the cost is paid (CR 605.3b, 106.12b)', () => {
  /** Such an ability under a condition, as a level or station line gives one. */
  const twice = (name: string, ability: string, cond: ConditionIR): CardSpec => {
    const card = land(name, ability + '\nIf you tap a land for mana, it produces twice as much of that mana instead.');
    return { ...card, extra: card.extra.map((a) => (a.kind === 'static' ? { ...a, cond } : a)) };
  };
  const charged: ConditionIR = { c: 'compare', a: { countersOn: { t: 'self' }, kind: 'charge' }, cmp: '>=', b: 1 };
  const grower = twice('Test Grower', '{T}, Put a charge counter on Test Grower: Add {G}.', charged);
  it('the counter put on for the mana counts, and the plan for a payment knows it', () => {
    const t = playedWhole({ pools: ['', ''], battlefield: [[grower], []] });
    expect(manaSources(t.sc.state, t.sc.lib, 0).map((s) => s.produces)).toStrictEqual([[['G', 'G']]]);
    expect(tap(t, 'Test Grower')).toBe('GG');
  });
  it('one taken off for it does not', () => {
    const shrinker = twice('Test Shrinker', '{T}, Remove a charge counter from Test Shrinker: Add {G}.', charged);
    for (const [n, out] of [[1, 'G'], [2, 'GG']] as const) expect(tap(playedWhole({ pools: ['', ''], battlefield: [[placed(shrinker, { counters: { charge: n } })], []] }), 'Test Shrinker')).toBe(out);
  });
  it('the source is tapped by then', () => {
    const drowsy = twice('Test Drowsy', '{T}: Add {G}.', { c: 'is', what: { t: 'self' }, filter: { tapped: false } });
    expect(tap(playedWhole({ pools: ['', ''], battlefield: [[drowsy], []] }), 'Test Drowsy')).toBe('G');
  });
});
