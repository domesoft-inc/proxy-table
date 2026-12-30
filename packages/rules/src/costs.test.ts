import { describe, expect, it, vi } from 'vitest';
import { openPrompts, recordAnswer } from './agenda.js';
import { findNonJson, hashState } from './clone.js';
import { canPay, canPayFor, checkAnswer, payCost, runTask, totalCost } from './costs.js';
import type { AbilityIR, CostIR, CostPart } from './ir.js';
import { dataSpan, tapForMana } from './ir.js';
import { activateManaAbility } from './mana.js';
import type { Answer } from './prompts.js';
import { task, type TaskOf } from './state.js';
import { costOf, putAbilityOnStack, putOnStack } from './testing/harness.js';
import {
  artifact, basic, commander, creature, expectInvariants, placed, scenario, sorcery, type Placement, type Scenario,
} from './testing/scenario.js';


const forest = (n: number): Placement => basic('Forest', 'Forest ' + n);
const cub = creature('Cub', '{1}{G}', 1, 1);
const chief = commander('Chief', '{2}{G}', 3, 3);

function table(board: Placement[], extra: { hand?: ReturnType<typeof creature>[]; graveyard?: ReturnType<typeof creature>[]; command?: ReturnType<typeof creature>[]; pool?: string; opp?: Placement[]; life?: number } = {}): Scenario {
  return scenario({
    battlefield: [board, extra.opp ?? []],
    hands: [extra.hand ?? [cub, sorcery('Brew', '{1}')]],
    graveyards: [extra.graveyard ?? []],
    command: [extra.command ?? []],
    pools: [extra.pool ?? ''],
    life: [extra.life ?? 20],
  });
}

const manaOf = (cost: CostIR): string => JSON.stringify(cost.mana);
const sym = (text: string): string => manaOf(costOf(text));

function staticMod(rule: object): AbilityIR {
  return { kind: 'static', conf: 'understood', span: dataSpan('cost change'), mods: [{ rule } as never] };
}
const change = (over: object): AbilityIR => staticMod({ k: 'costChange', spells: { types: ['creature'] }, who: 'you', delta: [{ kind: 'generic', n: 1 }], reduce: true, ...over });

describe('totalCost (CR 601.2f)', () => {
  it('is the printed mana cost for a spell', () => {
    const sc = table([]);
    putOnStack(sc.state, sc.id('Cub'));
    const cost = totalCost(sc.state, sc.lib, sc.id('Cub'));
    expect(manaOf(cost)).toBe(sym('{1}{G}'));
    expect(cost.parts).toStrictEqual([]);
    expect(findNonJson(cost)).toBeNull();
    expectInvariants(sc.state, sc.lib);
  });

  it('fills in X wherever it stands (CR 107.3a)', () => {
    const sc = table([], { hand: [sorcery('Burst', '{X}{X}{R}')] });
    putOnStack(sc.state, sc.id('Burst'), { x: 3 });
    expect(manaOf(totalCost(sc.state, sc.lib, sc.id('Burst')))).toBe(sym('{6}{R}'));
  });

  it('adds commander tax for a cast from the command zone, and only then (CR 903.8)', () => {
    const sc = table([], { command: [chief] });
    sc.card('Chief').castsFromCommand = 2;
    putOnStack(sc.state, sc.id('Chief'), { castFrom: 'command' });
    expect(manaOf(totalCost(sc.state, sc.lib, sc.id('Chief')))).toBe(sym('{6}{G}'));
    const hand = table([], { hand: [chief] });
    hand.card('Chief').castsFromCommand = 2;
    putOnStack(hand.state, hand.id('Chief'), { castFrom: 'hand' });
    expect(manaOf(totalCost(hand.state, hand.lib, hand.id('Chief')))).toBe(sym('{2}{G}'));
  });

  it.each([
    ['one less generic', change({}), '{G}'],
    ['more reduction than generic mana', change({ delta: [{ kind: 'generic', n: 5 }] }), '{G}'],
    ['a reduction by colored mana', change({ delta: [{ kind: 'color', c: 'G' }] }), '{1}'],
    ['a reduction by a color the cost lacks, which takes generic mana (CR 118.7b)', change({ delta: [{ kind: 'color', c: 'R' }] }), '{G}'],
    ['an increase', change({ reduce: false }), '{2}{G}'],
    ['an increase by a colored symbol', change({ reduce: false, delta: [{ kind: 'color', c: 'B' }] }), '{1}{G}{B}'],
    ['a rule for another kind of spell', change({ spells: { types: ['instant'] } }), '{1}{G}'],
    ['a rule for opponents only', change({ who: 'eachOpponent' }), '{1}{G}'],
    ['a rule for everyone', change({ who: 'eachPlayer' }), '{G}'],
  ])('applies %s', (_name, rule, expected) => {
    const sc = table([artifact('Lantern', '{1}', { abilities: [rule] })]);
    putOnStack(sc.state, sc.id('Cub'));
    expect(manaOf(totalCost(sc.state, sc.lib, sc.id('Cub')))).toBe(sym(expected));
  });

  it('adds increases before taking reductions, so the cost never goes below zero (CR 601.2f)', () => {
    const sc = table([
      artifact('Lantern', '{1}', { abilities: [change({ delta: [{ kind: 'generic', n: 4 }] })] }),
      artifact('Tax Stone', '{1}', { abilities: [change({ reduce: false, delta: [{ kind: 'generic', n: 2 }] })] }),
    ]);
    putOnStack(sc.state, sc.id('Cub'));
    expect(manaOf(totalCost(sc.state, sc.lib, sc.id('Cub')))).toBe(sym('{G}'));
  });

  it('applies the cost changes of an opponent’s permanents to the spell’s controller', () => {
    const sc = table([], { opp: [artifact('Tax Stone', '{1}', { abilities: [change({ reduce: false, who: 'eachOpponent' })] })] });
    putOnStack(sc.state, sc.id('Cub'));
    expect(manaOf(totalCost(sc.state, sc.lib, sc.id('Cub')))).toBe(sym('{2}{G}'));
  });

  it('is the activation cost for an ability, with its X, its {T} and its other parts', () => {
    const part: CostPart = { k: 'life', n: 2 };
    const ability: AbilityIR = {
      kind: 'activated', conf: 'understood', span: dataSpan('x'), mana: false, timing: 'instant',
      cost: { mana: [{ kind: 'x' }, { kind: 'color', c: 'U' }], tap: true, parts: [part] }, effect: { steps: [] },
    };
    const sc = table([creature('Engine', '{2}', 1, 1, { abilities: [ability] })]);
    const id = putAbilityOnStack(sc.state, sc.lib, sc.id('Engine'), ability, { x: 2 });
    const cost = totalCost(sc.state, sc.lib, id);
    expect(cost).toStrictEqual({ mana: [{ kind: 'generic', n: 2 }, { kind: 'color', c: 'U' }], tap: true, parts: [part] });
    expect(cost.parts).not.toBe((ability as { cost: CostIR }).cost.parts);
    expectInvariants(sc.state, sc.lib);
  });

  it('is empty for an ability that costs nothing', () => {
    const ability: AbilityIR = { kind: 'activated', conf: 'understood', span: dataSpan('x'), mana: false, timing: 'instant', cost: { parts: [] }, effect: { steps: [] } };
    const sc = table([creature('Engine', '{2}', 1, 1, { abilities: [ability] })]);
    expect(totalCost(sc.state, sc.lib, putAbilityOnStack(sc.state, sc.lib, sc.id('Engine'), ability))).toStrictEqual({ parts: [] });
  });
});

describe('payCost: the parts of a cost', () => {
  const bearTap = (extra: Partial<{ sick: boolean; tapped: boolean }> = {}): Placement => placed(creature('Pit Bear', '{G}', 2, 2), extra);

  it('taps the source for {T}', () => {
    const sc = table([bearTap()]);
    const out = payCost(sc.state, sc.lib, 0, { tap: true, parts: [] }, sc.id('Pit Bear'), { plan: null, x: null, chosen: [] }, null);
    expect(out).toMatchObject({ ok: true, paid: { tapped: [sc.id('Pit Bear')] } });
    expect(sc.find('Pit Bear').status.tapped).toBe(true);
    expectInvariants(sc.state, sc.lib);
  });

  it.each([
    ['an already tapped source', () => table([bearTap({ tapped: true })]), 'Pit Bear', 'tapped'],
    ['a summoning-sick creature (CR 302.6)', () => table([bearTap({ sick: true })]), 'Pit Bear', '{T}'],
    ['someone else’s permanent', () => table([], { opp: [bearTap()] }), 'Pit Bear', 'nothing of yours'],
  ])('refuses {T} for %s, and changes nothing', (_name, make, name, text) => {
    const sc = make();
    const before = hashState(sc.state);
    const out = payCost(sc.state, sc.lib, 0, { tap: true, parts: [] }, sc.id(name), { plan: null, x: null, chosen: [] }, null);
    expect(out).toMatchObject({ ok: false, reason: expect.stringContaining(text) });
    expect(hashState(sc.state)).toBe(before);
  });

  it('refuses {T} when there is no source', () => {
    const sc = table([]);
    expect(payCost(sc.state, sc.lib, 0, { tap: true, parts: [] }, null, { plan: null, x: null, chosen: [] }, null)).toMatchObject({ ok: false });
  });

  it('untaps the source for {Q}, only when it is tapped', () => {
    const sc = table([bearTap({ tapped: true })]);
    expect(payCost(sc.state, sc.lib, 0, { untap: true, parts: [] }, sc.id('Pit Bear'), { plan: null, x: null, chosen: [] }, null)).toMatchObject({ ok: true });
    expect(sc.find('Pit Bear').status.tapped).toBe(false);
    expect(payCost(sc.state, sc.lib, 0, { untap: true, parts: [] }, sc.id('Pit Bear'), { plan: null, x: null, chosen: [] }, null)).toMatchObject({ ok: false });
  });

  it('sacrifices the source itself', () => {
    const sc = table([bearTap()]);
    const id = sc.id('Pit Bear');
    const out = payCost(sc.state, sc.lib, 0, { parts: [{ k: 'sacrifice', what: { t: 'self' }, n: 1 }] }, id, { plan: null, x: null, chosen: [[]] }, null);
    expect(out).toMatchObject({ ok: true, paid: { sacrificed: [id] } });
    expect(sc.state.objects[id]).toBeUndefined();
    expect(sc.all('Pit Bear')[0]!.zone).toBe('graveyard');
    expectInvariants(sc.state, sc.lib);
  });

  describe('objects the payer chooses', () => {
    const part = (k: 'sacrifice' | 'discard' | 'exile' | 'returnToHand' | 'tapOther', filter: object = {}, n = 1): CostPart => ({ k, what: { t: 'choose', filter }, n });
    const world = (): Scenario => table([creature('Goat', '{G}', 1, 1), basic('Forest', 'Forest 1'), creature('Ram', '{G}', 1, 1)], {
      opp: [creature('Their Goat', '{G}', 1, 1)], graveyard: [creature('Old Bone', '{B}', 1, 1)],
    });
    const cases: { name: string; part: CostPart; chosen: string[]; check: (sc: Scenario, paid: any) => void }[] = [
      { name: 'sacrifice a creature', part: part('sacrifice', { types: ['creature'] }), chosen: ['Goat'], check: (sc, paid) => { expect(paid.sacrificed).toHaveLength(1); expect(sc.all('Goat')[0]!.zone).toBe('graveyard'); } },
      { name: 'sacrifice two permanents', part: part('sacrifice', {}, 2), chosen: ['Goat', 'Forest 1'], check: (sc, paid) => { expect(paid.sacrificed).toHaveLength(2); expect(sc.state.zones.battlefield).toHaveLength(2); } },
      { name: 'discard a card', part: part('discard'), chosen: ['Brew'], check: (sc, paid) => { expect(paid.discarded).toHaveLength(1); expect(sc.all('Brew')[0]!.zone).toBe('graveyard'); } },
      { name: 'exile a card from the graveyard', part: part('exile', { zone: 'graveyard' }), chosen: ['Old Bone'], check: (sc, paid) => { expect(paid.exiled).toHaveLength(1); expect(sc.all('Old Bone')[0]!.zone).toBe('exile'); } },
      { name: 'return a permanent to hand', part: part('returnToHand', { types: ['creature'] }), chosen: ['Ram'], check: (sc, paid) => { expect(paid.returned).toHaveLength(1); expect(sc.all('Ram')[0]!.zone).toBe('hand'); } },
      { name: 'tap another permanent', part: part('tapOther', { types: ['land'] }), chosen: ['Forest 1'], check: (sc, paid) => { expect(paid.tapped).toStrictEqual([sc.id('Forest 1')]); expect(sc.find('Forest 1').status.tapped).toBe(true); } },
    ];
    it.each(cases)('pays: $name', ({ part: p, chosen, check }) => {
      const sc = world();
      const ids = chosen.map((n) => sc.id(n));
      const out = payCost(sc.state, sc.lib, 0, { parts: [p] }, null, { plan: null, x: null, chosen: [ids] }, null);
      expect(out.ok, out.ok ? '' : out.reason).toBe(true);
      if (out.ok) check(sc, out.paid);
      expectInvariants(sc.state, sc.lib);
    });

    it.each([
      ['too few', part('sacrifice', {}, 2), ['Goat'], 'exactly 2'],
      ['too many', part('sacrifice'), ['Goat', 'Ram'], 'exactly 1'],
      ['one that does not fit the description', part('sacrifice', { types: ['creature'] }), ['Forest 1'], 'does not qualify'],
      ['one of the opponent’s', part('sacrifice', { types: ['creature'] }), ['Their Goat'], 'does not qualify'],
      ['one from the wrong zone', part('discard'), ['Goat'], 'does not qualify'],
      ['the same one twice', part('sacrifice', {}, 2), ['Goat', 'Goat'], 'twice'],
      ['a tapped permanent to tap', part('tapOther'), ['Goat'], ''],
    ])('refuses %s, and changes nothing', (name, p, chosen, text) => {
      const sc = world();
      if (name.startsWith('a tapped')) sc.find('Goat').status.tapped = true;
      const before = hashState(sc.state);
      const out = payCost(sc.state, sc.lib, 0, { parts: [p] }, null, { plan: null, x: null, chosen: [chosen.map((n) => sc.id(n, n === 'Their Goat' ? { owner: 1 } : {}))] }, null);
      expect(out).toMatchObject({ ok: false, reason: expect.stringContaining(text) });
      expect(hashState(sc.state)).toBe(before);
    });
  });

  it('pays life, announced to all, and refuses more than the player has (CR 118.3, 119.4)', () => {
    const sc = table([], { life: 5 });
    expect(payCost(sc.state, sc.lib, 0, { parts: [{ k: 'life', n: 6 }] }, null, { plan: null, x: null, chosen: [[]] }, null)).toMatchObject({ ok: false });
    expect(sc.state.players[0]!.life).toBe(5);
    const out = payCost(sc.state, sc.lib, 0, { parts: [{ k: 'life', n: 5 }] }, null, { plan: null, x: null, chosen: [[]] }, null);
    expect(out).toMatchObject({ ok: true, paid: { life: 5 } });
    expect(sc.state.players[0]!.life).toBe(0);
    expect(sc.state.events.at(-1)!.e).toStrictEqual({ k: 'life', seat: 0, delta: -5, cause: 'payment' });
  });

  it('removes counters from the source, and refuses without enough', () => {
    const sc = table([placed(artifact('Battery', '{1}'), { counters: { charge: 2 } })]);
    const id = sc.id('Battery');
    const part: CostPart = { k: 'removeCounters', kind: 'charge', n: 2 };
    expect(payCost(sc.state, sc.lib, 0, { parts: [{ ...part, n: 3 }] }, id, { plan: null, x: null, chosen: [[]] }, null)).toMatchObject({ ok: false });
    expect(payCost(sc.state, sc.lib, 0, { parts: [part] }, id, { plan: null, x: null, chosen: [[]] }, null)).toMatchObject({ ok: true });
    expect(sc.find('Battery').counters).toStrictEqual({});
    expectInvariants(sc.state, sc.lib);
  });

  it('refuses a part it could not read', () => {
    const sc = table([]);
    expect(payCost(sc.state, sc.lib, 0, { parts: [{ k: 'unread', text: 'Do a handstand' }] }, null, { plan: null, x: null, chosen: [[]] }, null)).toMatchObject({ ok: false, reason: expect.stringContaining('by hand') });
  });

  it('uses X for the number of a part', () => {
    const sc = table([], { life: 10 });
    const cost: CostIR = { parts: [{ k: 'life', n: { x: true } }] };
    expect(payCost(sc.state, sc.lib, 0, cost, null, { plan: null, x: null, chosen: [[]] }, null)).toMatchObject({ ok: false });
    expect(payCost(sc.state, sc.lib, 0, cost, null, { plan: null, x: 4, chosen: [[]] }, null)).toMatchObject({ ok: true, paid: { life: 4 } });
  });
});

describe('payCost: mana (CR 601.2g-h)', () => {
  const none = { x: null, chosen: [] };

  it('carries out the plan: taps, then spends', () => {
    const sc = table([forest(1), forest(2), forest(3)]);
    const cost = costOf('{1}{G}');
    const mark = sc.state.eventSeq;
    const plan = { taps: ['Forest 1', 'Forest 2'].map((n) => ({ source: sc.id(n), ability: 0, produce: ['G' as const] })), fromPool: [0, 1], life: 0, x: null };
    const out = payCost(sc.state, sc.lib, 0, cost, null, { ...none, plan }, null);
    expect(out).toMatchObject({ ok: true });
    expect(out.ok && out.paid.mana.map((u) => u.type)).toStrictEqual(['G', 'G']);
    expect(sc.state.players[0]!.pool).toStrictEqual([]);
    expect(['Forest 1', 'Forest 2', 'Forest 3'].map((n) => sc.find(n).status.tapped)).toStrictEqual([true, true, false]);
    expect(sc.state.events.filter((e) => e.seq >= mark).map((e) => e.e.k)).toStrictEqual(['tap', 'mana', 'tap', 'mana']);
    expectInvariants(sc.state, sc.lib);
  });

  it('spends from the pool as it stands when there is no plan, and leaves the rest', () => {
    const sc = table([], { pool: 'GGW' });
    const out = payCost(sc.state, sc.lib, 0, costOf('{1}{G}'), null, { ...none, plan: null }, null);
    expect(out).toMatchObject({ ok: true });
    expect(sc.state.players[0]!.pool).toHaveLength(1);
    expect(out.ok && out.paid.mana).toHaveLength(2);
  });

  it('refuses a pool that cannot pay, and a plan that pays too much or too little', () => {
    const sc = table([forest(1), forest(2)], { pool: 'G' });
    const before = hashState(sc.state);
    expect(payCost(sc.state, sc.lib, 0, costOf('{1}{G}'), null, { ...none, plan: null }, null)).toMatchObject({ ok: false, reason: expect.stringContaining('pool') });
    const cost = costOf('{G}');
    expect(payCost(sc.state, sc.lib, 0, cost, null, { ...none, plan: { taps: [], fromPool: [], life: 0, x: null } }, null)).toMatchObject({ ok: false });
    expect(payCost(sc.state, sc.lib, 0, cost, null, { ...none, plan: { taps: [{ source: sc.id('Forest 1'), ability: 0, produce: ['G'] }], fromPool: [0, 1], life: 0, x: null } }, null))
      .toMatchObject({ ok: false, reason: expect.stringContaining('exactly') });
    expect(hashState(sc.state)).toBe(before);
  });

  it.each([
    ['taps a source that is already tapped', (sc: Scenario) => { sc.find('Forest 1').status.tapped = true; }, 'tapped'],
    ['names mana that cannot be made', () => undefined, 'cannot add'],
    ['spends mana that is not there', () => undefined, 'not there'],
  ])('refuses a plan that %s', (name, prepare, text) => {
    const sc = table([forest(1)]);
    prepare(sc);
    const plan = name.startsWith('names')
      ? { taps: [{ source: sc.id('Forest 1'), ability: 0, produce: ['R' as const] }], fromPool: [0], life: 0, x: null }
      : name.startsWith('spends')
        ? { taps: [], fromPool: [4], life: 0, x: null }
        : { taps: [{ source: sc.id('Forest 1'), ability: 0, produce: ['G' as const] }], fromPool: [0], life: 0, x: null };
    const before = hashState(sc.state);
    expect(payCost(sc.state, sc.lib, 0, costOf('{G}'), null, { ...none, plan }, null)).toMatchObject({ ok: false, reason: expect.stringContaining(text) });
    expect(hashState(sc.state)).toBe(before);
  });

  it('does not let the source of {T} be tapped for mana too', () => {
    const sc = table([creature('Pit Bear', '{G}', 1, 1, { abilities: [tapForMana('G')] })]);
    const id = sc.id('Pit Bear');
    const plan = { taps: [{ source: id, ability: 0, produce: ['G' as const] }], fromPool: [0], life: 0, x: null };
    expect(payCost(sc.state, sc.lib, 0, costOf('{G}', [], { tap: true }), id, { ...none, plan }, null)).toMatchObject({ ok: false, reason: expect.stringContaining('twice') });
  });

  it('pays Phyrexian life with the plan, and X from the choices', () => {
    const sc = table([forest(1), forest(2), forest(3)], { life: 10 });
    const planned = (cost: CostIR, x: number | null) => sc.state && canPayFor(sc.state, sc.lib, 0, cost, null, null, x);
    expect(planned(costOf('{X}{G/P}'), 3)).toBe(true);
    const out = payCost(sc.state, sc.lib, 0, costOf('{G/P}'), null, { ...none, plan: { taps: [], fromPool: [], life: 2, x: null } }, null);
    expect(out).toMatchObject({ ok: true, paid: { life: 2 } });
    expect(sc.state.players[0]!.life).toBe(8);
    expect(payCost(sc.state, sc.lib, 0, costOf('{X}'), null, { ...none, plan: null }, null)).toMatchObject({ ok: false, reason: expect.stringContaining('X') });
  });

  it('spends restricted mana only for what it allows (CR 106.6)', () => {
    const sc = table([], { hand: [creature('Cub', '{G}', 1, 1), sorcery('Brew', '{G}')] });
    sc.state.players[0]!.pool.push({ type: 'G', snow: false, source: null, restriction: { k: 'spells', filter: { types: ['creature'] } } });
    putOnStack(sc.state, sc.id('Cub'));
    putOnStack(sc.state, sc.id('Brew'));
    const cost = costOf('{G}');
    const before = hashState(sc.state);
    expect(payCost(sc.state, sc.lib, 0, cost, null, { ...none, plan: null }, sc.id('Brew'))).toMatchObject({ ok: false });
    expect(hashState(sc.state)).toBe(before);
    expect(payCost(sc.state, sc.lib, 0, cost, null, { ...none, plan: null }, sc.id('Cub'))).toMatchObject({ ok: true });
  });

  it('is all or nothing: a part that fails stops the mana and the taps too', () => {
    const sc = table([forest(1), creature('Goat', '{G}', 1, 1)]);
    const cost: CostIR = { mana: costOf('{G}').mana as never, parts: [{ k: 'sacrifice', what: { t: 'choose', filter: { types: ['creature'] } }, n: 1 }] };
    const plan = { taps: [{ source: sc.id('Forest 1'), ability: 0, produce: ['G' as const] }], fromPool: [0], life: 0, x: null };
    const before = hashState(sc.state);
    expect(payCost(sc.state, sc.lib, 0, cost, null, { plan, x: null, chosen: [[]] }, null)).toMatchObject({ ok: false });
    expect(hashState(sc.state)).toBe(before);
    expect(payCost(sc.state, sc.lib, 0, cost, null, { plan, x: null, chosen: [[sc.id('Goat')]] }, null)).toMatchObject({ ok: true });
    expect(sc.find('Forest 1').status.tapped).toBe(true);
    expectInvariants(sc.state, sc.lib);
  });
});

describe('canPay', () => {
  const choose = (k: 'sacrifice' | 'discard', filter: object = {}, n = 1): CostPart => ({ k, what: { t: 'choose', filter }, n });
  it.each([
    ['mana it has', () => table([forest(1), forest(2)]), costOf('{1}{G}'), null, true],
    ['mana it lacks', () => table([forest(1)]), costOf('{1}{G}'), null, false],
    ['mana from the pool', () => table([], { pool: 'GG' }), costOf('{1}{G}'), null, true],
    ['{T} of an untapped creature', () => table([creature('Pit Bear', '{G}', 1, 1)]), { tap: true, parts: [] } as CostIR, 'Pit Bear', true],
    ['{T} of a sick creature', () => table([placed(creature('Pit Bear', '{G}', 1, 1), { sick: true })]), { tap: true, parts: [] } as CostIR, 'Pit Bear', false],
    ['{T} with no source', () => table([]), { tap: true, parts: [] } as CostIR, null, false],
    ['a sacrifice it can make', () => table([creature('Goat', '{G}', 1, 1)]), { parts: [choose('sacrifice', { types: ['creature'] })] } as CostIR, null, true],
    ['a sacrifice with nothing to sacrifice', () => table([forest(1)]), { parts: [choose('sacrifice', { types: ['creature'] })] } as CostIR, null, false],
    ['a discard', () => table([]), { parts: [choose('discard', {}, 2)] } as CostIR, null, true],
    ['a discard of too many', () => table([]), { parts: [choose('discard', {}, 3)] } as CostIR, null, false],
    ['life it has', () => table([], { life: 3 }), { parts: [{ k: 'life', n: 3 }] } as CostIR, null, true],
    ['life it lacks', () => table([], { life: 2 }), { parts: [{ k: 'life', n: 3 }] } as CostIR, null, false],
    ['Phyrexian life that another part needs', () => table([], { life: 3 }), { mana: costOf('{G/P}').mana, parts: [{ k: 'life', n: 2 }] } as CostIR, null, false],
    ['a part not read', () => table([]), { parts: [{ k: 'unread', text: 'x' }] } as CostIR, null, false],
    ['mana, when the source of {T} is the only way', () => table([creature('Pit Bear', '{G}', 1, 1, { abilities: [tapForMana('G')] })]), costOf('{G}', [], { tap: true }), 'Pit Bear', false],
    ['X as zero', () => table([forest(1)]), costOf('{X}{G}'), null, true],
  ])('says whether it can pay %s', (_name, make, cost, source, expected) => {
    const sc = make();
    expect(canPay(sc.state, sc.lib, 0, cost, source === null ? null : sc.id(source))).toBe(expected);
    expectInvariants(sc.state, sc.lib);
  });
});

describe('the pay task', () => {
  const step = (sc: Scenario): void => {
    const next = sc.state.agenda.pop();
    if (!next || next.k !== 'pay') throw new Error('no pay task');
    runTask(sc.state, sc.lib, next as TaskOf<'pay'>);
    expectInvariants(sc.state, sc.lib);
  };
  const startPay = (sc: Scenario, id: string): void => {
    sc.state.agenda.push(task({ k: 'pay', obj: id, seat: 0, cost: totalCost(sc.state, sc.lib, id) }));
    step(sc);
  };
  const prompt = (sc: Scenario) => openPrompts(sc.state)[0]!;
  const answer = (sc: Scenario, a: Answer): string | null => {
    const p = prompt(sc);
    const why = checkAnswer(sc.state, sc.lib, p, a);
    if (why === null) expect(recordAnswer(sc.state, p.seat, p.id, a)).toBeNull();
    return why;
  };

  it('asks with the planner’s proposal, takes the default, and records what was paid', () => {
    const sc = table([forest(1), forest(2), forest(3)]);
    const id = sc.id('Cub');
    putOnStack(sc.state, id);
    startPay(sc, id);
    const p = prompt(sc);
    expect(p).toMatchObject({ seat: 0, for: id, body: { k: 'pay', plan: { life: 0, x: null } }, private: false });
    expect((p.body as { plan: { taps: unknown[] } }).plan.taps).toHaveLength(2);
    expect(answer(sc, p.default)).toBeNull();
    step(sc);
    expect(sc.state.pending).toBeNull();
    const paid = sc.find('Cub').stack!.paid;
    expect(paid.mana).toHaveLength(2);
    expect(paid.tax).toBe(0);
    expect(sc.state.players[0]!.pool).toStrictEqual([]);
    expect(sc.state.zones.battlefield.filter((b) => sc.state.objects[b]!.status.tapped)).toHaveLength(2);
  });

  it('lets the player tap by hand while the prompt is open, then pay from the pool', () => {
    const sc = table([forest(1), forest(2)]);
    const id = sc.id('Cub');
    putOnStack(sc.state, id);
    startPay(sc, id);
    sc.state.turn.priority = null;
    expect(activateManaAbility(sc.state, sc.lib, 0, sc.id('Forest 1'), 0, null)).toStrictEqual({ ok: true });
    expect(activateManaAbility(sc.state, sc.lib, 0, sc.id('Forest 2'), 0, null)).toStrictEqual({ ok: true });
    expect(answer(sc, { k: 'pay', plan: null })).toBeNull();
    step(sc);
    expect(sc.find('Cub').stack!.paid.mana).toHaveLength(2);
    expect(sc.state.players[0]!.pool).toStrictEqual([]);
  });

  it('refuses the proposal once the board has changed, and a pool that is short', () => {
    const sc = table([forest(1), forest(2)]);
    const id = sc.id('Cub');
    putOnStack(sc.state, id);
    startPay(sc, id);
    const proposal = (prompt(sc).body as unknown as { plan: never }).plan;
    activateManaAbility(sc.state, sc.lib, 0, sc.id('Forest 1'), 0, null);
    expect(answer(sc, { k: 'pay', plan: proposal })).toMatch(/tapped/);
    expect(answer(sc, { k: 'pay', plan: null })).toMatch(/pool/);
    expect(sc.state.pending).not.toBeNull();
  });

  it('refuses a plan that pays more than the cost', () => {
    const sc = table([forest(1), forest(2), forest(3)]);
    const id = sc.id('Cub');
    putOnStack(sc.state, id);
    startPay(sc, id);
    const plan = { taps: ['Forest 1', 'Forest 2', 'Forest 3'].map((n) => ({ source: sc.id(n), ability: 0, produce: ['G' as const] })), fromPool: [0, 1, 2], life: 0, x: null };
    expect(answer(sc, { k: 'pay', plan })).toMatch(/exactly/);
  });

  it('with no way to pay, proposes nothing and asks again until it can be paid (CR 601.2h)', () => {
    const sc = table([forest(1)]);
    const id = sc.id('Cub');
    putOnStack(sc.state, id);
    startPay(sc, id);
    expect(prompt(sc).body).toMatchObject({ k: 'pay', plan: null });
    expect(answer(sc, prompt(sc).default)).toBeNull();
    step(sc);
    expect(sc.state.pending).not.toBeNull();
    expect(sc.find('Cub').stack!.paid.mana).toStrictEqual([]);
    expect(sc.find('Forest 1').status.tapped).toBe(false);
  });

  it('records the commander tax it paid (CR 903.8)', () => {
    const sc = table([forest(1), forest(2), forest(3), forest(4), forest(5)], { command: [chief] });
    sc.card('Chief').castsFromCommand = 1;
    const id = sc.id('Chief');
    putOnStack(sc.state, id, { castFrom: 'command' });
    startPay(sc, id);
    const p = prompt(sc);
    expect(p.body).toMatchObject({ cost: { mana: [{ kind: 'generic', n: 4 }, { kind: 'color', c: 'G' }] } });
    answer(sc, p.default);
    step(sc);
    const paid = sc.find('Chief').stack!.paid;
    expect(paid.tax).toBe(2);
    expect(paid.mana).toHaveLength(5);
  });

  it('asks what to sacrifice first, then pays', () => {
    const ability: AbilityIR = {
      kind: 'activated', conf: 'understood', span: dataSpan('x'), mana: false, timing: 'instant',
      cost: { mana: costOf('{1}').mana as never, parts: [{ k: 'sacrifice', what: { t: 'choose', filter: { types: ['creature'], other: true } }, n: 1 }] }, effect: { steps: [] },
    };
    // Two to choose from: a cost only one creature can pay is no question (CR 118.3).
    const sc = table([forest(1), creature('Goat', '{G}', 1, 1), creature('Lamb', '{G}', 1, 1), creature('Engine', '{2}', 1, 1, { abilities: [ability] })]);
    const id = putAbilityOnStack(sc.state, sc.lib, sc.id('Engine'), ability);
    startPay(sc, id);
    const ask1 = prompt(sc);
    expect(ask1.body).toMatchObject({ k: 'chooseObjects', min: 1, max: 1, from: [sc.id('Goat'), sc.id('Lamb')] });
    expect(recordAnswer(sc.state, 0, ask1.id, ask1.default)).toBeNull();
    step(sc);
    const ask2 = prompt(sc);
    expect(ask2.body).toMatchObject({ k: 'pay' });
    expect(answer(sc, ask2.default)).toBeNull();
    step(sc);
    expect(sc.state.pending).toBeNull();
    const paid = sc.state.objects[id]!.stack!.paid;
    expect(paid.sacrificed).toHaveLength(1);
    expect(paid.mana).toHaveLength(1);
    expect(sc.all('Goat')[0]!.zone).toBe('graveyard');
  });

  it('pays {T} of the ability’s source', () => {
    const ability: AbilityIR = {
      kind: 'activated', conf: 'understood', span: dataSpan('x'), mana: false, timing: 'instant',
      cost: { tap: true, mana: costOf('{G}').mana as never, parts: [] }, effect: { steps: [] },
    };
    const sc = table([forest(1), creature('Engine', '{2}', 1, 1, { abilities: [ability, tapForMana('G')] })]);
    const id = putAbilityOnStack(sc.state, sc.lib, sc.id('Engine'), ability);
    startPay(sc, id);
    const plan = (prompt(sc).body as { plan: { taps: { source: string }[] } }).plan;
    expect(plan.taps.map((t) => t.source)).toStrictEqual([sc.id('Forest 1')]);
    answer(sc, prompt(sc).default);
    step(sc);
    expect(sc.find('Engine').status.tapped).toBe(true);
    expect(sc.state.objects[id]!.stack!.paid.tapped).toStrictEqual([sc.id('Engine')]);
  });

  it('finishes at once when there is nothing to pay', () => {
    const ability: AbilityIR = { kind: 'activated', conf: 'understood', span: dataSpan('x'), mana: false, timing: 'instant', cost: { parts: [] }, effect: { steps: [] } };
    const sc2 = table([creature('Engine', '{2}', 1, 1, { abilities: [ability] })]);
    const id = putAbilityOnStack(sc2.state, sc2.lib, sc2.id('Engine'), ability);
    startPay(sc2, id);
    expect(sc2.state.pending).toBeNull();
    expect(sc2.state.agenda).toHaveLength(0);
  });

  it('leaves other kinds of prompt alone', () => {
    const sc = table([]);
    expect(checkAnswer(sc.state, sc.lib, { ...{ id: 'p', seat: 0, for: null, title: '', private: false }, body: { k: 'yesNo', text: '' }, default: { k: 'yesNo', yes: false } }, { k: 'yesNo', yes: true })).toBeNull();
  });
});
