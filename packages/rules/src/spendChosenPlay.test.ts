// Mana that may be spent only on things "of the chosen type" (CR 106.6, 607.2d), and a restriction
// with a part the engine cannot tell: it must never let the mana pay for more than its text allows.
import { describe, expect, it } from 'vitest';
import { writeChosen } from './chosen.js';
import type { AbilityIR, SpendRestrictionIR } from './ir.js';
import { dataSpan } from './ir.js';
import { maySpend } from './mana.js';
import { chars } from './characteristics.js';
import { playTable, readings, written, type PlayTable } from './testing/play.js';
import { land, type CardSpec } from './testing/scenario.js';

const HAVEN = 'As ~ enters, choose a creature type.\n{T}: Add one mana of any color. Spend this mana only to cast a creature spell of the chosen type.';
const goblin = () => written('Test Goblin', 'Creature — Goblin', '{1}', '', { pt: '1/1' });
const dragon = () => written('Test Dragon', 'Creature — Dragon', '{1}', '', { pt: '4/4' });
const charm = () => written('Test Charm', 'Instant', '{1}', 'Draw a card.');

/** Whether the engine finds a way to pay for this action now. */
const payable = (t: PlayTable, action: object): boolean => {
  const before = t.sc.state;
  t.d.act(0, action as never);
  const p = t.sc.state.pending?.prompts.find((x) => x.body.k === 'pay');
  const ok = p !== undefined && p.body.k === 'pay' && p.body.plan !== null;
  t.sc.state = before;
  return ok;
};
const canCast = (t: PlayTable, name: string): boolean => payable(t, { t: 'cast', obj: t.sc.id(name), face: 'front' });
const canActivate = (t: PlayTable, name: string, ability: number): boolean => payable(t, { t: 'activate', obj: t.sc.id(name), ability });
const table = (source: CardSpec, more: CardSpec[] = [], type: string | null = 'Dragon'): PlayTable => {
  const t = playTable({ pools: ['', ''], hands: [[goblin(), dragon(), charm()], []], battlefield: [[source, ...more], []] });
  if (type !== null) writeChosen(t.sc.find(source.card.name), { types: [type] });
  return t;
};

describe('mana for spells "of the chosen type" (CR 106.6)', () => {
  it('the text is read by the engine itself', () => {
    expect(readings(written('Test Haven', 'Land', '', HAVEN))).toStrictEqual(['understood', 'understood']);
  });

  it('with the land untapped: it pays for a creature of the chosen type and for no other spell', () => {
    const t = table(written('Test Haven', 'Land', '', HAVEN));
    expect([canCast(t, 'Test Dragon'), canCast(t, 'Test Goblin'), canCast(t, 'Test Charm')]).toStrictEqual([true, false, false]);
  });

  it('with the mana in the pool: the same, and a payment that spends it on another creature is refused', () => {
    const t = table(written('Test Haven', 'Land', '', HAVEN));
    t.d.act(0, { t: 'manaAbility', obj: t.sc.id('Test Haven'), ability: 1, choice: 0 });
    expect(t.sc.state.players[0]?.pool.length).toBe(1);
    expect([canCast(t, 'Test Dragon'), canCast(t, 'Test Goblin'), canCast(t, 'Test Charm')]).toStrictEqual([true, false, false]);
    t.d.act(0, { t: 'cast', obj: t.sc.id('Test Goblin'), face: 'front' });
    const pay = t.sc.state.pending?.prompts.find((x) => x.body.k === 'pay');
    expect(pay).toBeDefined();
    expect(t.d.refuse(0, { t: 'answer', prompt: pay!.id, answer: { k: 'pay', plan: { taps: [], fromPool: [0], life: 0, x: null } } })).toMatch(/restricted/);
    expect(t.sc.state.players[0]?.pool.length).toBe(1);
  });

  it('the mana keeps the type it was made for when the choice changes afterwards', () => {
    const t = table(written('Test Haven', 'Land', '', HAVEN));
    t.d.act(0, { t: 'manaAbility', obj: t.sc.id('Test Haven'), ability: 1, choice: 0 });
    writeChosen(t.sc.find('Test Haven'), { types: ['Goblin'] });
    expect([canCast(t, 'Test Dragon'), canCast(t, 'Test Goblin')]).toStrictEqual([true, false]);
  });

  it('with no type chosen it pays for no creature spell', () => {
    const t = table(written('Test Haven', 'Land', '', HAVEN), [], null);
    expect([canCast(t, 'Test Dragon'), canCast(t, 'Test Goblin')]).toStrictEqual([false, false]);
  });

  it('"or activate an ability of a creature source of the chosen type", as data', () => {
    const restriction: SpendRestrictionIR = { k: 'spellsOrAbilities', filter: { types: ['creature'], chosenType: true } };
    const ability: AbilityIR = {
      kind: 'activated', conf: 'understood', span: dataSpan('{T}: Add {C}{C}.'), mana: true, timing: 'instant', cost: { tap: true, parts: [] },
      effect: { steps: [{ op: 'addMana', choices: [['C']], n: 2, restriction }] },
    };
    const pump = (name: string, type: string) => written(name, 'Creature — ' + type, '{2}', '{2}: ~ gets +1/+1 until end of turn.', { pt: '2/2' });
    const t = table(land('Test Vault', [], { abilities: [ability] }), [pump('Old Dragon', 'Dragon'), pump('Old Beast', 'Beast'), written('Old Relic', 'Artifact', '{2}', '{2}: Draw a card.')]);
    expect([canActivate(t, 'Old Dragon', 0), canActivate(t, 'Old Beast', 0), canActivate(t, 'Old Relic', 0)]).toStrictEqual([true, false, false]);
    expect([canCast(t, 'Test Dragon'), canCast(t, 'Test Goblin')]).toStrictEqual([true, false]);
  });
});

describe('mana for spells "with the chosen name" (CR 106.6, 201.2)', () => {
  it('a name typed in other capitals is still that name once the mana is made', () => {
    const restriction: SpendRestrictionIR = { k: 'spells', filter: { chosenName: true } };
    const ability: AbilityIR = {
      kind: 'activated', conf: 'understood', span: dataSpan('{T}: Add {C}.'), mana: true, timing: 'instant', cost: { tap: true, parts: [] },
      effect: { steps: [{ op: 'addMana', choices: [['C']], n: 1, restriction }] },
    };
    const t = table(land('Test Vault', [], { abilities: [ability] }), [], null);
    writeChosen(t.sc.find('Test Vault'), { name: 'test dragon' });
    expect([canCast(t, 'Test Dragon'), canCast(t, 'Test Goblin')]).toStrictEqual([true, false]);
    t.d.act(0, { t: 'manaAbility', obj: t.sc.id('Test Vault'), ability: 0, choice: 0 });
    expect([canCast(t, 'Test Dragon'), canCast(t, 'Test Goblin')]).toStrictEqual([true, false]);
  });
});

describe('a restriction with a part the engine cannot tell (CR 106.6)', () => {
  it('lets the mana pay for nothing it describes, rather than for everything', () => {
    const t = table(written('Test Haven', 'Land', '', HAVEN));
    const d = chars(t.sc.state, t.sc.lib, t.sc.id('Test Dragon'));
    const unit = (restriction: SpendRestrictionIR) => ({ type: 'C' as const, snow: false, source: null, restriction });
    expect(maySpend(unit({ k: 'spells', filter: { types: ['creature'] } }), { kind: 'spell', d })).toBe(true);
    expect(maySpend(unit({ k: 'spells', filter: { types: ['creature'], attackedThisTurn: true } }), { kind: 'spell', d })).toBe(false);
    expect(maySpend(unit({ k: 'spells', filter: { types: ['creature'], chosenType: true } }), { kind: 'spell', d })).toBe(false);
    // Inside "non-...": an unknown part there must not make everything fit either.
    expect(maySpend(unit({ k: 'spells', filter: { not: { enteredThisTurn: true } } }), { kind: 'spell', d })).toBe(false);
    expect(maySpend(unit({ k: 'spellsOrAbilities', filter: { linkedTo: 'chosen' }, anyAbility: true }), { kind: 'spell', d })).toBe(false);
  });
});
