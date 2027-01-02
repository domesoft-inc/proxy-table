import { describe, expect, it } from 'vitest';
import type { CostIR, SpendRestrictionIR } from './ir.js';
import { dataSpan, tapForMana } from './ir.js';
import { planPayment, planPaymentWith, maxAffordableX } from './payment.js';
import type { AbilityOf } from './ir.js';
import { printedName } from './library.js';
import { costOf, putOnStack } from './testing/harness.js';
import { artifact, basic, creature, expectInvariants, land, placed, scenario, sorcery, type Placement, type Scenario } from './testing/scenario.js';


// Invented cards: every name here is made up for the tests.
const forest = (n: number): Placement => basic('Forest', 'Forest ' + n);
const plains = (n: number): Placement => basic('Plains', 'Plains ' + n);
const island = (n: number): Placement => basic('Island', 'Island ' + n);
const dual = (name: string, a: string, b: string): Placement => land(name, [a, b]);

/** A permanent that taps for mana as a creature does (it can be summoning sick). */
const mushroom = (name: string, produces: string[], sick = false): Placement =>
  placed(creature(name, '{G}', 1, 1, { abilities: [tapForMana(...produces)] }), { sick });

/** "{T}, Sacrifice this: Add {G}" (a one-shot source). */
function treasure(name: string): Placement {
  const ability: AbilityOf<'activated'> = {
    kind: 'activated', conf: 'understood', span: dataSpan('treasure'), mana: true, timing: 'instant',
    cost: { tap: true, parts: [{ k: 'sacrifice', what: { t: 'self' }, n: 1 }] },
    effect: { steps: [{ op: 'addMana', choices: [['G'], ['W']], n: 1 }] },
  };
  return artifact(name, '{0}', { abilities: [ability] });
}

/** An artifact that taps for {C} that may be spent only as the restriction says. */
function restrictedRock(name: string, restriction: SpendRestrictionIR): Placement {
  const ability = tapForMana('C');
  ability.effect = { steps: [{ op: 'addMana', choices: [['C']], n: 1, restriction }] };
  return artifact(name, '{1}', { abilities: [ability] });
}

function setup(board: Placement[], pool = '', life = 20): Scenario {
  const sc = scenario({ battlefield: [board], pools: [pool], life: [life], hands: [[sorcery('Spell', '{1}')]] });
  return sc;
}

const nameOf = (sc: Scenario, id: string): string => printedName(sc.state, sc.lib, sc.state.objects[id]!) ?? '?';

function plan(sc: Scenario, cost: CostIR, opts: { x?: number | null; forObj?: string | null } = {}) {
  return planPayment(sc.state, sc.lib, 0, cost, { x: opts.x ?? null, forObj: opts.forObj ?? null });
}
const tapped = (sc: Scenario, p: NonNullable<ReturnType<typeof plan>>): string[] => p.taps.map((t) => nameOf(sc, t.source)).sort();

describe('planPayment: each kind of symbol', () => {
  const cases: { name: string; board: Placement[]; pool?: string; cost: string; x?: number; taps: string[] | null; life?: number }[] = [
    { name: 'generic takes any mana', board: [forest(1), plains(1)], cost: '{2}', taps: ['Forest 1', 'Plains 1'] },
    { name: 'generic is short', board: [forest(1)], cost: '{2}', taps: null },
    { name: 'colored needs its color', board: [forest(1), plains(1), forest(2)], cost: '{G}{G}', taps: ['Forest 1', 'Forest 2'] },
    { name: 'colored with the wrong color', board: [plains(1), plains(2)], cost: '{G}', taps: null },
    { name: 'colorless {C} needs colorless', board: [forest(1), land('Waste', ['C'])], cost: '{C}', taps: ['Waste'] },
    { name: 'colorless is not made by colored', board: [forest(1)], cost: '{C}', taps: null },
    { name: 'hybrid takes either half', board: [island(1)], cost: '{W/U}', taps: ['Island 1'] },
    { name: 'hybrid with neither half', board: [forest(1)], cost: '{W/U}', taps: null },
    { name: 'two-generic hybrid paid by its color', board: [plains(1), forest(1)], cost: '{2/W}', taps: ['Plains 1'] },
    { name: 'two-generic hybrid paid by two mana', board: [forest(1), forest(2)], cost: '{2/W}', taps: ['Forest 1', 'Forest 2'] },
    { name: 'two-generic hybrid is short', board: [forest(1)], cost: '{2/W}', taps: null },
    { name: 'Phyrexian paid with mana when there is some', board: [forest(1)], cost: '{G/P}', taps: ['Forest 1'], life: 0 },
    { name: 'Phyrexian paid with life when there is none', board: [plains(1)], cost: '{G/P}', taps: [], life: 2 },
    { name: 'hybrid Phyrexian paid with either color', board: [plains(1)], cost: '{G/W/P}', taps: ['Plains 1'], life: 0 },
    { name: 'hybrid Phyrexian paid with life', board: [], cost: '{G/W/P}', taps: [], life: 2 },
    { name: 'two Phyrexian: one mana one life', board: [forest(1)], cost: '{G/P}{G/P}', taps: ['Forest 1'], life: 2 },
    { name: 'snow is paid by a snow source', board: [basic('Forest', 'Plain Forest'), land('Frost Vale', ['G'], { supertypes: ['snow'] })], cost: '{S}', taps: ['Frost Vale'] },
    { name: 'snow with no snow source', board: [forest(1)], cost: '{S}', taps: null },
    { name: 'X paid as generic', board: [forest(1), forest(2), forest(3)], cost: '{X}{G}', x: 2, taps: ['Forest 1', 'Forest 2', 'Forest 3'] },
    { name: 'X too big', board: [forest(1), forest(2), forest(3)], cost: '{X}{G}', x: 3, taps: null },
    { name: 'X of zero', board: [forest(1)], cost: '{X}{G}', x: 0, taps: ['Forest 1'] },
    { name: 'mixed: a bit of everything', board: [forest(1), island(1), land('Waste', ['C']), forest(2)], cost: '{1}{G}{W/U}{C}', taps: ['Forest 1', 'Forest 2', 'Island 1', 'Waste'] },
    { name: 'a land that makes two mana', board: [land('Twin Vault', ['CC'])], cost: '{C}{C}', taps: ['Twin Vault'] },
    { name: 'a land that makes two mana pays one symbol and floats the rest', board: [land('Twin Vault', ['CC'])], cost: '{C}', taps: ['Twin Vault'] },
    { name: 'an empty cost needs nothing', board: [forest(1)], cost: '', taps: [] },
  ];
  it.each(cases)('$name', ({ board, pool, cost, x, taps, life }) => {
    const sc = setup(board, pool ?? '');
    const p = plan(sc, costOf(cost), { x: x ?? null });
    expectInvariants(sc.state, sc.lib);
    if (taps === null) { expect(p).toBeNull(); return; }
    expect(p).not.toBeNull();
    expect(tapped(sc, p!)).toStrictEqual([...taps].sort());
    if (life !== undefined) expect(p!.life).toBe(life);
    expect(p!.x).toBe(x ?? null);
  });
});

describe('planPayment: what it prefers', () => {
  it('spends the pool before tapping anything', () => {
    const sc = setup([forest(1)], 'G');
    const p = plan(sc, costOf('{G}'))!;
    expect(p.taps).toStrictEqual([]);
    expect(p.fromPool).toStrictEqual([0]);
  });
  it('spends the pool for part and taps for the rest', () => {
    const sc = setup([forest(1), forest(2)], 'G');
    const p = plan(sc, costOf('{G}{G}'))!;
    // The pool unit and the unit the one tap makes (the pool as it is after the taps).
    expect(p.fromPool).toStrictEqual([0, 1]);
    expect(p.taps).toHaveLength(1);
  });
  it('prefers a source of one color to a flexible one', () => {
    const sc = setup([dual('Twin Peaks', 'G', 'W'), forest(1)], '');
    expect(tapped(sc, plan(sc, costOf('{G}'))!)).toStrictEqual(['Forest 1']);
  });
  it('keeps the flexible source for the color that needs it', () => {
    const sc = setup([dual('Twin Peaks', 'G', 'W'), forest(1)], '');
    expect(tapped(sc, plan(sc, costOf('{G}{W}'))!)).toStrictEqual(['Forest 1', 'Twin Peaks']);
  });
  it('prefers lands to creatures', () => {
    const sc = setup([mushroom('Spore Bear', ['G']), forest(1)], '');
    expect(tapped(sc, plan(sc, costOf('{G}'))!)).toStrictEqual(['Forest 1']);
  });
  it('uses a creature when it must', () => {
    const sc = setup([mushroom('Spore Bear', ['G']), forest(1)], '');
    expect(tapped(sc, plan(sc, costOf('{G}{G}'))!)).toStrictEqual(['Forest 1', 'Spore Bear']);
  });
  it('does not use a summoning-sick creature, nor a tapped land', () => {
    const sc = setup([mushroom('Spore Bear', ['G'], true), placed(basic('Forest', 'Spent Forest'), { tapped: true })], '');
    expect(plan(sc, costOf('{G}'))).toBeNull();
  });
  it('avoids a source that is sacrificed', () => {
    const sc = setup([treasure('Gem'), forest(1)], '');
    expect(tapped(sc, plan(sc, costOf('{G}'))!)).toStrictEqual(['Forest 1']);
  });
  it('sacrifices it when nothing else works', () => {
    const sc = setup([treasure('Gem'), forest(1)], '');
    const p = plan(sc, costOf('{G}{W}'))!;
    expect(tapped(sc, p)).toStrictEqual(['Forest 1', 'Gem']);
    expect(p.taps.find((t) => nameOf(sc, t.source) === 'Gem')!.produce).toStrictEqual(['W']);
  });
  it('pays Phyrexian life before sacrificing', () => {
    const sc = setup([treasure('Gem')], '');
    const p = plan(sc, costOf('{G/P}'))!;
    expect(p.taps).toStrictEqual([]);
    expect(p.life).toBe(2);
  });
  it('pays the least life', () => {
    const sc = setup([forest(1)], '');
    expect(plan(sc, costOf('{G/P}{G/P}{G/P}'))!.life).toBe(4);
  });
  it('cannot pay life it does not have', () => {
    const sc = setup([], '', 1);
    expect(plan(sc, costOf('{G/P}'))).toBeNull();
    expect(plan(setup([], '', 2), costOf('{G/P}'))!.life).toBe(2);
  });
  it('keeps life that another part of the cost needs', () => {
    const sc = setup([], '', 3);
    expect(planPaymentWith(sc.state, sc.lib, 0, costOf('{G/P}'), { x: null, forObj: null }, { reserveLife: 2 })).toBeNull();
  });
  it('does not tap a source it was told to leave', () => {
    const sc = setup([forest(1)], '');
    expect(planPaymentWith(sc.state, sc.lib, 0, costOf('{G}'), { x: null, forObj: null }, { exclude: [sc.id('Forest 1')] })).toBeNull();
  });
  it('can be limited to the pool', () => {
    const sc = setup([forest(1)], '');
    expect(planPaymentWith(sc.state, sc.lib, 0, costOf('{G}'), { x: null, forObj: null }, { poolOnly: true })).toBeNull();
  });
});

describe('planPayment: spending restrictions (CR 106.6)', () => {
  const creaturesOnly: SpendRestrictionIR = { k: 'spells', filter: { types: ['creature'] } };
  const board = (): Scenario => scenario({
    battlefield: [[restrictedRock('Bear Stone', creaturesOnly), forest(1)]],
    hands: [[creature('Cub', '{1}', 1, 1), sorcery('Brew', '{1}')]],
  });

  it('uses restricted mana for a spell it allows', () => {
    const sc = board();
    putOnStack(sc.state, sc.id('Cub'));
    const p = plan(sc, costOf('{C}'), { forObj: sc.id('Cub') })!;
    expect(tapped(sc, p)).toStrictEqual(['Bear Stone']);
  });
  it('does not use it for a spell it does not allow', () => {
    const sc = board();
    putOnStack(sc.state, sc.id('Brew'));
    expect(plan(sc, costOf('{C}'), { forObj: sc.id('Brew') })).toBeNull();
    expect(tapped(sc, plan(sc, costOf('{G}'), { forObj: sc.id('Brew') })!)).toStrictEqual(['Forest 1']);
  });
  it('does not use it when nothing is being paid for', () => {
    expect(plan(board(), costOf('{C}'))).toBeNull();
  });
  it('spends restricted mana in the pool first, and only where allowed', () => {
    const sc = board();
    sc.state.players[0]!.pool.push({ type: 'G', snow: false, source: null, restriction: creaturesOnly }, { type: 'G', snow: false, source: null, restriction: null });
    putOnStack(sc.state, sc.id('Cub'));
    expect(plan(sc, costOf('{G}'), { forObj: sc.id('Cub') })!.fromPool).toStrictEqual([0]);
    putOnStack(sc.state, sc.id('Brew'));
    expect(plan(sc, costOf('{G}'), { forObj: sc.id('Brew') })!.fromPool).toStrictEqual([1]);
  });
  it('treats a restriction it cannot read as no restriction', () => {
    const sc = scenario({ battlefield: [[restrictedRock('Odd Stone', { k: 'manual', text: 'only for odd things' })]] });
    expect(plan(sc, costOf('{C}'))).not.toBeNull();
  });
});

describe('maxAffordableX', () => {
  it('is the most X the board can pay', () => {
    const sc = setup([forest(1), forest(2), forest(3), plains(1)], 'G');
    expect(maxAffordableX(sc.state, sc.lib, 0, costOf('{X}{G}'), null)).toBe(4);
    expect(maxAffordableX(sc.state, sc.lib, 0, costOf('{X}{R}'), null)).toBe(0);
    expect(maxAffordableX(sc.state, sc.lib, 0, costOf('{2}{G}'), null)).toBeNull();
  });
});

describe('the bound', () => {
  /** Thirty sources of every kind. */
  const big = (): Placement[] => [
    ...Array.from({ length: 8 }, (_, i) => forest(i)),
    ...Array.from({ length: 8 }, (_, i) => plains(i)),
    ...Array.from({ length: 4 }, (_, i) => island(i)),
    ...Array.from({ length: 4 }, (_, i) => dual('Dual ' + i, 'R', i % 2 ? 'B' : 'W')),
    ...Array.from({ length: 3 }, (_, i) => mushroom('Spore ' + i, ['G', 'U'])),
    ...Array.from({ length: 2 }, (_, i) => land('Vault ' + i, ['CC'])),
    treasure('Gem'),
  ];
  it('has 30 sources', () => expect(big()).toHaveLength(30));
  it.each([
    ['a payable cost', '{3}{W}{W}{G/U}{R/P}{B/W}{2/U}', true],
    ['a cost that is nearly payable', '{W}{W}{W}{W}{W}{W}{W}{W}{G}{G}{G}{G}{G}{G}{G}{G}{G}{U}{U}{U}{U}{U}{U}{U}{U}', false],
    ['a cost with no way to pay', '{C}{C}{C}{C}{C}{B}{B}{B}{B}{B}{B}{R}{R}{R}{R}{R}{R}{R}{R}{R}{R}', false],
    ['a huge generic cost', '{25}', true],
    ['too much generic', '{40}', false],
  ])('answers for %s in good time', (_name, cost, payable) => {
    const sc = setup(big(), 'WWG', 20);
    const stats = { nodes: 0 };
    const p = planPaymentWith(sc.state, sc.lib, 0, costOf(cost), { x: null, forObj: null }, { stats });
    expect(p !== null).toBe(payable);
    expect(stats.nodes).toBeLessThan(150_000);
  });
});
