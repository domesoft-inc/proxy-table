// What restricted mana may be spent on (CR 106.6), read from invented card text and played
// through engine.apply: the mana is in the pool, and the payment the engine proposes uses it only
// where the restriction allows.
import { describe, expect, it } from 'vitest';
import { legalActions } from './engine.js';
import { playTable, written, type PlayTable, readCard } from './testing/play.js';
import type { CardSpec } from './testing/scenario.js';

const tapFor = (t: PlayTable, name: string): void => { t.d.act(0, { t: 'manaAbility', obj: t.sc.id(name), ability: 0, choice: null }); };
const poolSize = (t: PlayTable): number => (t.sc.state.players[0]?.pool ?? []).length;
/** Whether the engine finds a way to pay for casting this card now, with what is in the pool. */
const canCast = (t: PlayTable, name: string): boolean => {
  const before = t.sc.state;
  t.d.act(0, { t: 'cast', obj: t.sc.id(name), face: 'front' });
  const p = t.sc.state.pending?.prompts.find((x) => x.body.k === 'pay');
  const ok = p !== undefined && p.body.k === 'pay' && p.body.plan !== null;
  t.sc.state = before;
  return ok;
};
/** The same for activating an ability. */
const canActivate = (t: PlayTable, name: string, ability: number): boolean => {
  const before = t.sc.state;
  t.d.act(0, { t: 'activate', obj: t.sc.id(name), ability });
  const p = t.sc.state.pending?.prompts.find((x) => x.body.k === 'pay');
  const ok = p !== undefined && p.body.k === 'pay' && p.body.plan !== null;
  t.sc.state = before;
  return ok;
};

const relic = () => written('Test Relic', 'Artifact', '{2}', '{2}: Draw a card.');
const beast = () => written('Test Beast', 'Creature — Beast', '{2}', '{2}: Test Beast gets +1/+1 until end of turn.', { pt: '2/2' });
const table = (source: CardSpec): PlayTable => {
  const t = playTable({ pools: ['', ''], hands: [[written('Spare Relic', 'Artifact', '{2}', ''), written('Spare Beast', 'Creature — Beast', '{2}', '', { pt: '1/1' })], []], battlefield: [[source, relic(), beast()], []] });
  tapFor(t, source.card.name);
  expect(poolSize(t)).toBe(2);
  return t;
};

describe('mana that may be spent only on some things (CR 106.6)', () => {
  it('"only to cast artifact spells or activate abilities of artifacts"', () => {
    const t = table(readCard('Test Foundry', 'Land', '', '{T}: Add {C}{C}. Spend this mana only to cast artifact spells or activate abilities of artifacts.'));
    expect([canCast(t, 'Spare Relic'), canCast(t, 'Spare Beast')]).toStrictEqual([true, false]);
    expect([canActivate(t, 'Test Relic', 0), canActivate(t, 'Test Beast', 0)]).toStrictEqual([true, false]);
  });

  it('"only to cast Equipment spells or activate equip abilities" (CR 702.6a)', () => {
    const blade = (name: string) => written(name, 'Artifact — Equipment', '{2}', '{2}: Test Blade deals 1 damage to any target.\nEquip {2}');
    const forge = readCard('Test Forge', 'Land', '', '{T}: Add {C}{C}. Spend this mana only to cast Equipment spells or activate equip abilities.');
    const t = playTable({ pools: ['', ''], hands: [[blade('Spare Blade'), written('Spare Relic', 'Artifact', '{2}', '')], []], battlefield: [[forge, blade('Test Blade'), beast()], []] });
    tapFor(t, 'Test Forge');
    expect([canCast(t, 'Spare Blade'), canCast(t, 'Spare Relic')]).toStrictEqual([true, false]);
    expect(legalActions(t.sc.state, t.sc.lib, 0).flatMap(({ action }) => (action.t === 'activate' ? [action.ability] : []))).toStrictEqual([2]);   // the equip ability, not the other
    t.activate(0, 'Test Blade', 2);
    expect([t.sc.find('Test Blade').attachedTo, poolSize(t)]).toStrictEqual([{ obj: t.sc.id('Test Beast') }, 0]);
  });

  it('"only to cast sorcery, Beast, and Robot spells": any of the kinds in the list', () => {
    const t = table(readCard('Test Grove', 'Land', '', '{T}: Add {C}{C}. Spend this mana only to cast sorcery, Beast, and Robot spells.'));
    expect([canCast(t, 'Spare Relic'), canCast(t, 'Spare Beast')]).toStrictEqual([false, true]);
  });

  it('"only to activate abilities of creatures": no spell, and no other ability', () => {
    const t = table(readCard('Test Kennel', 'Land', '', '{T}: Add {C}{C}. Spend this mana only to activate abilities of creatures.'));
    expect([canCast(t, 'Spare Relic'), canCast(t, 'Spare Beast')]).toStrictEqual([false, false]);
    expect([canActivate(t, 'Test Relic', 0), canActivate(t, 'Test Beast', 0)]).toStrictEqual([false, true]);
  });

  it('"only to cast creature spells or activate abilities": any ability, creature spells only', () => {
    const t = table(readCard('Test Grove', 'Land', '', '{T}: Add {C}{C}. Spend this mana only to cast creature spells or activate abilities.'));
    expect([canCast(t, 'Spare Relic'), canCast(t, 'Spare Beast')]).toStrictEqual([false, true]);
    expect([canActivate(t, 'Test Relic', 0), canActivate(t, 'Test Beast', 0)]).toStrictEqual([true, true]);
  });

  it('"only to cast a creature spell" is the restriction to creature spells', () => {
    const t = table(readCard('Test Den', 'Land', '', '{T}: Add {C}{C}. Spend this mana only to cast a creature spell.'));
    expect([canCast(t, 'Spare Relic'), canCast(t, 'Spare Beast')]).toStrictEqual([false, true]);
    expect(canActivate(t, 'Test Beast', 0)).toBe(false);
  });

  it('two different descriptions in one sentence are two purposes, and either will do', () => {
    const card = written('Test Shrine', 'Land', '', '{T}: Add {C}. Spend this mana only to cast Beast spells or activate abilities of artifacts.');
    expect(card.extra[0]).toMatchObject({ conf: 'understood', effect: { steps: [{ restriction: { k: 'oneOf', of: [{ k: 'spells', filter: { subtypes: ['Beast'] } }, { k: 'abilities', filter: { types: ['artifact'] } }] } }] } });
  });
});
