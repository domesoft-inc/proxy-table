// What an Aura makes of a permanent, in the words of much-played cards: a colorless land, a creature with
// another name, a Vehicle; and every nonbasic land type. Read from invented text and played.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { isAutomatic } from './effects.js';
import { compileText } from './text/compile.js';
import { aimAt, playedWhole, readCard, type PlayTable } from './testing/play.js';
import { basic } from './testing/scenario.js';

const auto = (text: string, isSpell = false): boolean => compileText(text, { isSpell }).every((a) => a.conf === 'understood' && isAutomatic(a));
const of = (t: PlayTable, name: string) => chars(t.sc.state, t.sc.lib, t.sc.id(name));
const knight = readCard('Test Knight', 'Legendary Creature — Human Knight', '{2}{W}', 'Flying\n{T}: You gain 1 life.', '3/4');
const aura = (text: string, enchant = 'permanent') => readCard('Test Shroud', 'Enchantment — Aura', '{U}', 'Enchant ' + enchant + '\n' + text);

describe('reading', () => {
  it.each([
    'Enchanted permanent is a colorless Forest land.',
    'Enchanted permanent is a colorless land with "{T}: Add {C}" and loses all other card types and abilities.',
    'Enchanted creature loses all abilities and is a green and white Citizen creature with base power and toughness 1/1 named Plain Citizen.',
    'Enchanted permanent is a Vehicle artifact with crew 5 and it loses all other card types.',
  ])('is read: %s', (text) => expect(auto(text)).toBe(true));
  it.each([
    'Enchanted creature is a colorless Forest land in addition to its other types.',
    'Enchanted creature is a colorless creature with base power and toughness 1/1.',
    'Enchanted permanent is a colorless artifact and loses all other card types and abilities.',
  ])('is not read: %s', (text) => expect(auto(text)).toBe(false));
});

describe('a colorless land (CR 205.1a, 305.7, 613.1)', () => {
  it('a colorless Forest: only a land, no abilities but {G}, no size, still legendary', () => {
    const t = playedWhole({ hands: [[aura('Enchanted permanent is a colorless Forest land.')], []], battlefield: [[], [knight]] });
    t.cast(0, 'Test Shroud', aimAt(['Test Knight']));
    const d = of(t, 'Test Knight');
    expect(d).toMatchObject({ types: ['land'], subtypes: ['Forest'], supertypes: ['legendary'], colors: [], keywords: [], power: null });
    expect(d.abilities.map((a) => a.ir.kind === 'activated' && a.ir.effect.steps[0])).toMatchObject([{ op: 'addMana', choices: [['G']] }]);
  });
  it('a colorless land with {T}: Add {C}: the types and abilities go, a land keeps its land types but not their mana', () => {
    const jail = aura('Enchanted permanent is a colorless land with "{T}: Add {C}" and loses all other card types and abilities.', 'creature, land, or planeswalker');
    const t = playedWhole({ hands: [[jail], []], battlefield: [[], [knight]] });
    t.cast(0, 'Test Shroud', aimAt(['Test Knight']));
    const d = of(t, 'Test Knight');
    expect(d).toMatchObject({ types: ['land'], subtypes: [], colors: [], keywords: [], power: null });
    expect(d.abilities.map((a) => a.ir.kind)).toEqual(['activated']);
    const u = playedWhole({ hands: [[jail], []], battlefield: [[], [basic('Forest')]] });
    u.cast(0, 'Test Shroud', aimAt(['Forest']));
    const f = of(u, 'Forest');
    expect(f).toMatchObject({ types: ['land'], subtypes: ['Forest'] });
    expect(f.abilities.map((a) => a.ir.kind === 'activated' && a.ir.effect.steps[0])).toMatchObject([{ op: 'addMana', choices: [['C']] }]);
  });
});

describe('another name (CR 612.8)', () => {
  it('loses its abilities, types, colors and name', () => {
    const t = playedWhole({ hands: [[aura('Enchanted creature loses all abilities and is a green and white Citizen creature with base power and toughness 1/1 named Plain Citizen.', 'creature')], []], battlefield: [[], [knight]] });
    t.cast(0, 'Test Shroud', aimAt(['Test Knight']));
    const it = t.sc.state.zones.battlefield.map((id) => chars(t.sc.state, t.sc.lib, id)).find((x) => x.types.includes('creature'));
    expect(it).toMatchObject({ name: 'Plain Citizen', subtypes: ['Citizen'], colors: ['W', 'G'], power: 1, toughness: 1, keywords: [], abilities: [] });
  });
});

describe('a Vehicle', () => {
  it('no creature until it is crewed, then with its own size; the Aura stays', () => {
    const t = playedWhole({ hands: [[aura('Enchanted permanent is a Vehicle artifact with crew 5 and it loses all other card types.', 'creature or Vehicle')], []], battlefield: [[knight, readCard('Test Pilot', 'Creature — Giant', '{5}', '', '5/5')], []] });
    t.cast(0, 'Test Shroud', aimAt(['Test Knight']));
    expect(of(t, 'Test Knight')).toMatchObject({ types: ['artifact'], subtypes: ['Vehicle'], power: null });
    expect(of(t, 'Test Knight').keywords).toContain('flying');
    const crew = of(t, 'Test Knight').abilities.findIndex((a) => a.ir.kind === 'activated' && a.ir.cost.parts.some((x) => x.k === 'tapOther'));
    t.activate(0, 'Test Knight', crew);
    expect(of(t, 'Test Knight')).toMatchObject({ types: ['artifact', 'creature'], power: 3, toughness: 4 });
    expect(t.sc.find('Test Pilot').status.tapped).toBe(true);
    expect(t.sc.find('Test Shroud').zone).toBe('battlefield');
  });
});

describe('every nonbasic land type (CR 205.3i, 604.3)', () => {
  const nexus = readCard('Test Nexus', 'Land', '', 'Test Nexus is every nonbasic land type.\n{T}: Add {C}.');
  it('on the battlefield and in the library', () => {
    const gate = readCard('Test Herald', 'Sorcery', '{W}', 'Search your library for a Gate card, put it onto the battlefield, then shuffle. You gain 1 life for each Cave you control.');
    const t = playedWhole({ hands: [[gate], []], libraries: [[basic('Plains'), nexus], []] });
    t.cast(0, 'Test Herald', (p, x) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: [x.sc.id('Test Nexus')] } : undefined));
    expect(t.sc.find('Test Nexus').zone).toBe('battlefield');
    expect(t.life(0)).toBe(41);
    expect(of(t, 'Test Nexus').subtypes).not.toContain('Forest');
  });
});
