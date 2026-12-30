import { describe, expect, it, vi } from 'vitest';
import { ask, makePrompt } from './agenda.js';
import { activateManaAbility, addMana, emptyPools, manaSources, readManaAbility } from './mana.js';
import type { AbilityOf, SpendRestrictionIR } from './ir.js';
import { dataSpan, tapForMana } from './ir.js';
import { eventsSince } from './events.js';
import { chars } from './characteristics.js';
import { artifact, asCommander, basic, creature, expectInvariants, land, placed, scenario, type Placement, type Scenario } from './testing/scenario.js';
import { task } from './state.js';


/** A mana ability written out: cost parts and effect, for the odd ones. */
function manaAbility(over: Partial<AbilityOf<'activated'>> & { choices?: ('W' | 'U' | 'B' | 'R' | 'G' | 'C')[][] | 'anyColor' | 'commanderIdentity'; n?: number; restriction?: SpendRestrictionIR }): AbilityOf<'activated'> {
  const { choices, n, restriction, ...rest } = over;
  return {
    kind: 'activated', conf: 'understood', span: dataSpan('mana'), mana: true, timing: 'instant',
    cost: { tap: true, parts: [] },
    effect: { steps: [{ op: 'addMana', choices: choices ?? [['G']], n: n ?? 1, ...(restriction ? { restriction } : {}) }] },
    ...rest,
  };
}

const board = (...cards: Placement[]): Scenario => scenario({ battlefield: [cards, [basic('Swamp', 'Their Swamp')]] });
const types = (sc: Scenario, seat = 0): string => sc.state.players[seat]!.pool.map((u) => u.type).join('');

describe('activating a mana ability (CR 605.3)', () => {
  it('adds the mana at once, taps the land and says so', () => {
    const sc = board(basic('Forest', 'Forest 1'));
    const mark = sc.state.eventSeq;
    expect(activateManaAbility(sc.state, sc.lib, 0, sc.id('Forest 1'), 0, null)).toStrictEqual({ ok: true });
    expect(types(sc)).toBe('G');
    expect(sc.find('Forest 1').status.tapped).toBe(true);
    expect(sc.state.zones.stack).toHaveLength(0);
    expect(sc.state.players[0]!.pool[0]).toMatchObject({ type: 'G', snow: false, source: sc.id('Forest 1'), restriction: null });
    expect(eventsSince(sc.state, mark).map((e) => e.e.k)).toStrictEqual(['tap', 'mana']);
    expectInvariants(sc.state, sc.lib);
  });

  it('refuses a tapped land, and says so', () => {
    const sc = board(placed(basic('Forest', 'Forest 1'), { tapped: true }));
    const out = activateManaAbility(sc.state, sc.lib, 0, sc.id('Forest 1'), 0, null);
    expect(out).toMatchObject({ ok: false, reason: expect.stringContaining('tapped') });
    expect(types(sc)).toBe('');
  });

  it('refuses another player’s permanent', () => {
    const sc = board(basic('Forest', 'Forest 1'));
    expect(activateManaAbility(sc.state, sc.lib, 0, sc.id('Their Swamp'), 0, null)).toMatchObject({ ok: false, reason: expect.stringContaining('do not control') });
  });

  it('refuses a summoning-sick creature’s {T} ability (CR 302.6) but not a haste one', () => {
    const sick = placed(creature('Sap Bear', '{G}', 1, 1, { abilities: [tapForMana('G')] }), { sick: true });
    const fast = placed(creature('Quick Bear', '{G}', 1, 1, { abilities: [tapForMana('G')], keywords: ['haste'] }), { sick: true });
    const sc = board(sick, fast);
    expect(activateManaAbility(sc.state, sc.lib, 0, sc.id('Sap Bear'), 0, null)).toMatchObject({ ok: false, reason: expect.stringContaining('{T}') });
    expect(activateManaAbility(sc.state, sc.lib, 0, sc.id('Quick Bear'), 1, null)).toStrictEqual({ ok: true });
    expect(types(sc)).toBe('G');
  });

  it('lets a sick creature use an ability that does not tap', () => {
    const free = manaAbility({ cost: { parts: [{ k: 'life', n: 1 }] } });
    const sc = board(placed(creature('Blood Bear', '{G}', 1, 1, { abilities: [free] }), { sick: true }));
    expect(activateManaAbility(sc.state, sc.lib, 0, sc.id('Blood Bear'), 0, null)).toStrictEqual({ ok: true });
    expect(sc.state.players[0]!.life).toBe(39);
  });

  it('needs priority, or an open pay prompt (CR 605.3a)', () => {
    const sc = board(basic('Forest', 'Forest 1'));
    sc.state.turn.priority = 1;
    expect(activateManaAbility(sc.state, sc.lib, 0, sc.id('Forest 1'), 0, null)).toMatchObject({ ok: false, reason: expect.stringContaining('priority') });
    const prompt = makePrompt(sc.state, { seat: 0, title: 'Pay', body: { k: 'pay', cost: { parts: [] }, plan: null }, default: { k: 'pay', plan: null } });
    ask(sc.state, prompt, task({ k: 'pay', obj: 'x', seat: 0, cost: { parts: [] } }));
    expect(activateManaAbility(sc.state, sc.lib, 0, sc.id('Forest 1'), 0, null)).toStrictEqual({ ok: true });
    // The seat that has priority needs no prompt.
    expect(activateManaAbility(sc.state, sc.lib, 1, sc.id('Their Swamp'), 0, null)).toStrictEqual({ ok: true });
  });

  it('refuses an ability number that is not a mana ability', () => {
    const sc = board(basic('Forest', 'Forest 1'), creature('Plain Bear', '{G}', 1, 1));
    expect(activateManaAbility(sc.state, sc.lib, 0, sc.id('Forest 1'), 5, null)).toMatchObject({ ok: false });
    expect(activateManaAbility(sc.state, sc.lib, 0, sc.id('Plain Bear'), 0, null)).toMatchObject({ ok: false });
  });

  it('asks which mana when there is a choice, and takes the one chosen', () => {
    const sc = board(land('Twin Peaks', ['R', 'G']));
    expect(activateManaAbility(sc.state, sc.lib, 0, sc.id('Twin Peaks'), 0, null)).toMatchObject({ ok: false, reason: expect.stringContaining('Choose') });
    expect(activateManaAbility(sc.state, sc.lib, 0, sc.id('Twin Peaks'), 0, 2)).toMatchObject({ ok: false });
    expect(sc.find('Twin Peaks').status.tapped).toBe(false);
    expect(activateManaAbility(sc.state, sc.lib, 0, sc.id('Twin Peaks'), 0, 1)).toStrictEqual({ ok: true });
    expect(types(sc)).toBe('G');
  });

  it('adds several mana at once, and any color in WUBRG order', () => {
    const sc = board(land('Vault', ['CC']), artifact('Prism', '{2}', { abilities: [manaAbility({ choices: 'anyColor' })] }));
    activateManaAbility(sc.state, sc.lib, 0, sc.id('Vault'), 0, null);
    activateManaAbility(sc.state, sc.lib, 0, sc.id('Prism'), 0, 3);
    expect(types(sc)).toBe('CCR');
  });

  it('adds mana of the commander’s colors', () => {
    const chief = asCommander(artifact('Chief’s Stone', '{2}', { abilities: [manaAbility({ choices: 'commanderIdentity' })] }));
    chief.card.colorIdentity = ['U', 'G'];
    const sc = board(chief);
    const stone = sc.id('Chief’s Stone');
    expect(chars(sc.state, sc.lib, stone).abilities).toHaveLength(1);
    expect(readManaAbility(sc.state, sc.lib, chars(sc.state, sc.lib, stone), 0)!.options).toStrictEqual([['U'], ['G']]);
    activateManaAbility(sc.state, sc.lib, 0, stone, 0, 1);
    expect(types(sc)).toBe('G');
  });

  it('marks mana from a snow source, and carries a restriction (as a copy)', () => {
    const restriction: SpendRestrictionIR = { k: 'spells', filter: { types: ['creature'] } };
    const rock = artifact('Snow Rock', '{1}', { supertypes: ['snow'], abilities: [manaAbility({ choices: [['C']], restriction })] });
    const sc = board(rock);
    activateManaAbility(sc.state, sc.lib, 0, sc.id('Snow Rock'), 0, null);
    const unit = sc.state.players[0]!.pool[0]!;
    expect(unit).toMatchObject({ type: 'C', snow: true, restriction });
    expect(unit.restriction).not.toBe(restriction);
  });

  it('sacrifices itself as a cost, and the mana stays', () => {
    const gem = manaAbility({ cost: { tap: true, parts: [{ k: 'sacrifice', what: { t: 'self' }, n: 1 }] }, choices: [['G'], ['W']] });
    const sc = board(artifact('Gem', '{0}', { abilities: [gem] }));
    const id = sc.id('Gem');
    expect(activateManaAbility(sc.state, sc.lib, 0, id, 0, 1)).toStrictEqual({ ok: true });
    expect(sc.state.objects[id]).toBeUndefined();
    expect(sc.all('Gem')[0]!.zone).toBe('graveyard');
    expect(types(sc)).toBe('W');
    expectInvariants(sc.state, sc.lib);
  });

  it('pays life and removes counters as costs, and refuses when it cannot', () => {
    const wound = manaAbility({ cost: { tap: true, parts: [{ k: 'life', n: 2 }] }, choices: [['R']] });
    const charge = manaAbility({ cost: { parts: [{ k: 'removeCounters', kind: 'charge', n: 2 }] }, choices: [['U']], n: 2 });
    const sc = board(land('Sore Land', ['R'], { abilities: [wound] }), placed(artifact('Battery', '{1}', { abilities: [charge] }), { counters: { charge: 3 } }));
    expect(activateManaAbility(sc.state, sc.lib, 0, sc.id('Battery'), 0, null)).toStrictEqual({ ok: true });
    expect(sc.find('Battery').counters).toStrictEqual({ charge: 1 });
    expect(activateManaAbility(sc.state, sc.lib, 0, sc.id('Battery'), 0, null)).toMatchObject({ ok: false, reason: expect.stringContaining('charge') });
    sc.state.players[0]!.life = 1;
    expect(activateManaAbility(sc.state, sc.lib, 0, sc.id('Sore Land'), 1, null)).toMatchObject({ ok: false, reason: expect.stringContaining('life') });
    sc.state.players[0]!.life = 5;
    expect(activateManaAbility(sc.state, sc.lib, 0, sc.id('Sore Land'), 1, null)).toStrictEqual({ ok: true });
    expect(sc.state.players[0]!.life).toBe(3);
    expect(types(sc)).toBe('UUR');
    expectInvariants(sc.state, sc.lib);
  });

  it('honors once per turn', () => {
    const once = manaAbility({ cost: { parts: [] }, limit: 'oncePerTurn' });
    const sc = board(artifact('Well', '{1}', { abilities: [once] }));
    expect(activateManaAbility(sc.state, sc.lib, 0, sc.id('Well'), 0, null)).toStrictEqual({ ok: true });
    expect(activateManaAbility(sc.state, sc.lib, 0, sc.id('Well'), 0, null)).toMatchObject({ ok: false, reason: expect.stringContaining('already') });
  });

  it.each([
    ['costs mana of a kind it does not pay here', manaAbility({ cost: { tap: true, mana: [{ kind: 'x' }], parts: [] } })],
    ['does more than add mana', manaAbility({ effect: { steps: [{ op: 'addMana', choices: [['G']], n: 1 }, { op: 'gainLife', who: 'you', n: 1 }] } })],
    ['depends on the game', manaAbility({ effect: { steps: [{ op: 'addMana', choices: [['G']], n: { count: { types: ['creature'], zone: 'graveyard' } } }] } })],
    ['has a cost part it cannot pay', manaAbility({ cost: { tap: true, parts: [{ k: 'discard', what: { t: 'choose', filter: {} }, n: 1 }] } })],
  ])('refuses, and does not offer, an ability that %s', (_name, ability) => {
    const sc = board(artifact('Odd Stone', '{1}', { abilities: [ability] }));
    expect(activateManaAbility(sc.state, sc.lib, 0, sc.id('Odd Stone'), 0, null)).toMatchObject({ ok: false, reason: expect.stringContaining('fix') });
    expect(manaSources(sc.state, sc.lib, 0)).toStrictEqual([]);
  });
});

describe('manaSources', () => {
  it('lists the untapped, usable mana abilities of one seat, with what they make', () => {
    const gem = manaAbility({ cost: { tap: true, parts: [{ k: 'sacrifice', what: { t: 'self' }, n: 1 }] }, choices: [['G'], ['W']] });
    const sc = board(
      basic('Forest', 'Forest 1'), placed(basic('Island', 'Used Island'), { tapped: true }), land('Twin Peaks', ['R', 'G']),
      placed(creature('Sap Bear', '{G}', 1, 1, { abilities: [tapForMana('G')] }), { sick: true }),
      creature('Mana Bear', '{G}', 1, 1, { abilities: [tapForMana('U')] }), artifact('Gem', '{0}', { abilities: [gem] }), creature('Plain Bear', '{G}', 1, 1),
    );
    const found = manaSources(sc.state, sc.lib, 0).map((s) => [sc.state.objects[s.source] && sc.lib.defs[sc.state.cards[sc.state.objects[s.source]!.card!]!.def]!.name, s.produces, s.costly, s.isLand]);
    expect(found).toStrictEqual([
      ['Forest 1', [['G']], false, true],
      ['Twin Peaks', [['R'], ['G']], false, true],
      ['Mana Bear', [['U']], false, false],
      ['Gem', [['G'], ['W']], true, false],
    ]);
    expect(manaSources(sc.state, sc.lib, 1).map((s) => s.isLand)).toStrictEqual([true]);
  });
});

describe('the pool (CR 106.4, 500.5)', () => {
  it('addMana puts copies in the pool; emptyPools empties every pool', () => {
    const sc = board();
    const unit = { type: 'R' as const, snow: false, source: null, restriction: { k: 'spells' as const } };
    addMana(sc.state, 0, [unit, unit]);
    addMana(sc.state, 1, [{ type: 'C', snow: true, source: null, restriction: null }]);
    expect(types(sc)).toBe('RR');
    expect(sc.state.players[0]!.pool[0]!.restriction).not.toBe(unit.restriction);
    expectInvariants(sc.state, sc.lib);
    emptyPools(sc.state);
    expect(sc.state.players.map((p) => p.pool)).toStrictEqual([[], []]);
  });
});
