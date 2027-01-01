// When spells may be cast and for what: a rule that leaves players only some moments, a leave to cast without
// paying that is good once a turn, a card that has flash on a condition, hands and libraries everybody sees.
import { describe, expect, it } from 'vitest';
import { eventsFor, viewFor } from './view.js';
import { explainAbility } from './text/explain.js';
import { aimAt, countNamed, playTable, readCard, readings, written, type PlayTable } from './testing/play.js';
import { basic, creature, type CardSpec } from './testing/scenario.js';

const bear = (name = 'Test Bear', cost = '{1}{G}') => creature(name, cost, 2, 2, { subtypes: ['Bear'] });
const rule = (text: string, name = 'Test Rule') => readCard(name, 'Enchantment', '{2}', text);
const zap = (name: string) => readCard(name, 'Instant', '{R}', name + ' deals 1 damage to any target.');
const spark = zap('Test Spark');
const refused = (f: () => unknown): boolean => { try { f(); return false; } catch { return true; } };
const says = (type: string, text: string, pt?: string): string[] => readCard('Test Notion', type, '{1}', text, pt).extra.map((a) => explainAbility(a).replace(/\.$/, ''));
const understood = (type: string, text: string, pt?: string): boolean => readings(written('Test Notion', type, '{1}', text, pt === undefined ? {} : { pt })).every((c) => c === 'understood');

describe('reading', () => {
  it.each([
    ['Players can cast spells only during their own turns.', 'Players can cast spells only during their own turns'],
    ['Each opponent can cast spells only any time they could cast a sorcery.', 'Your opponents can cast spells only any time they could cast a sorcery'],
    ["Players can't cast spells during combat.", "Players can't cast spells during combat"],
    ["Players can't cast spells from graveyards or libraries.", "Players can't cast spells from graveyards or libraries"],
    ["Players can't activate abilities of cards in graveyards.", "Players can't activate abilities of cards in graveyards"],
    ['Your opponents play with their hands revealed.', 'Your opponents play with their hands revealed'],
    ['Players play with the top card of their libraries revealed.', 'Players play with the top card of their libraries revealed'],
    ['Once each turn, you may pay {0} rather than pay the mana cost for a spell you cast from exile.', 'Once each turn, you may pay {0} rather than pay the mana cost for a spell you cast from exile'],
    ['Once during each of your turns, you may cast a noncreature or Robot spell from your hand without paying its mana cost.', 'Once during each of your turns, you may cast a noncreature or Robot spell from your hand without paying its mana cost'],
    ['You may cast Dragon spells without paying their mana costs.', 'You may cast Dragon spells without paying their mana costs'],
    ['The "legend rule" doesn\'t apply.', 'The "legend rule" doesn\'t apply'],
  ])('is read: %s', (text, said) => expect(says('Enchantment', text)).toStrictEqual([said]));
  it.each([
    'You may cast a Dragon spell without paying its mana cost.',
    'Once each turn, you may cast Dragon spells without paying their mana costs.',
    'Once each turn, you may pay {0} rather than pay the mana cost for a creature you control.',
    'Players can cast spells only during their own dreams.',
    'Your opponents play with their books revealed.',
  ])('is not read: %s', (text) => expect(understood('Enchantment', text)).toBe(false));
});

describe('only at some times (CR 101.2)', () => {
  const at = (text: string, act: (t: PlayTable) => void): boolean => {
    const t = playTable({ battlefield: [[rule(text)], []], hands: [[spark], [zap('Test Zap'), bear()]] });
    return refused(() => act(t));
  };
  it('only during their own turns: not in another player\'s, for either of them', () => {
    const own = 'Players can cast spells only during their own turns.';
    expect(at(own, (t) => { t.put(0, 'Test Spark', aimAt([1])); })).toBe(false);
    expect(at(own, (t) => { t.d.pass(0); t.d.act(1, { t: 'cast', obj: t.hand(1)[0] as string, face: 'front' }); })).toBe(true);
    expect(at("Your opponents can't cast spells from graveyards.", (t) => { t.d.pass(0); t.d.act(1, { t: 'cast', obj: t.hand(1)[0] as string, face: 'front' }); })).toBe(false);
  });
  it('only as sorceries: an instant waits for its caster\'s own main phase, and the controller of the rule is free', () => {
    const slow = 'Your opponents can cast spells only any time they could cast a sorcery.';
    expect(at(slow, (t) => { t.d.pass(0); t.d.act(1, { t: 'cast', obj: t.hand(1)[0] as string, face: 'front' }); })).toBe(true);
    const mine = playTable({ battlefield: [[], [rule(slow)]], hands: [[spark, readCard('Test Slow', 'Sorcery', '{R}', 'You gain 1 life.')], []] });
    mine.put(0, 'Test Slow');
    expect(refused(() => mine.put(0, 'Test Spark', aimAt([1])))).toBe(true);
    mine.settle();
    mine.cast(0, 'Test Spark', aimAt([1]));
    expect(mine.life(1)).toBe(39);
  });
  it('not during combat', () => {
    const t = playTable({ battlefield: [[rule("Players can't cast spells during combat."), bear()], []], hands: [[spark, zap('Test Zap')], []] });
    t.cast(0, 'Test Spark', aimAt([1]));
    t.d.passAll((s) => s.turn.step === 'beginCombat' && s.turn.priority === 0);
    expect(refused(() => t.d.act(0, { t: 'cast', obj: t.hand(0)[0] as string, face: 'front' }))).toBe(true);
  });
});

describe('without paying (CR 118.9)', () => {
  it('one spell a turn of that kind, from that zone', () => {
    const gift = rule('Once each turn, you may pay {0} rather than pay the mana cost for a creature spell you cast from your hand.');
    const t = playTable({ battlefield: [[gift], []], hands: [[bear('Test Bear A'), bear('Test Bear B')], []], pools: ['', ''] });
    t.cast(0, 'Test Bear A');
    expect(countNamed(t, 'Test Bear A')).toBe(1);
    expect(refused(() => t.cast(0, 'Test Bear B'))).toBe(true);
  });
  it('as many as wanted where nothing says once, and only of that kind', () => {
    const t = playTable({ battlefield: [[rule('You may cast Bear spells without paying their mana costs.')], []], hands: [[bear('Test Bear A'), bear('Test Bear B'), creature('Test Elk', '{G}', 1, 1)], []], pools: ['', ''] });
    t.cast(0, 'Test Bear A');
    t.cast(0, 'Test Bear B');
    expect([countNamed(t, 'Test Bear A'), countNamed(t, 'Test Bear B')]).toStrictEqual([1, 1]);
    expect(refused(() => t.cast(0, 'Test Elk'))).toBe(true);
  });
  it('the first spell of a player\'s own turn, whoever has the permanent', () => {
    const t = playTable({ battlefield: [[], [rule('The first spell each player casts during each of their turns may be cast without paying its mana cost.')]], hands: [[bear('Test Bear A'), bear('Test Bear B')], []], pools: ['', ''] });
    t.cast(0, 'Test Bear A');
    expect(refused(() => t.cast(0, 'Test Bear B'))).toBe(true);
  });
  it('on what both players control', () => {
    const cheap = readCard('Test Cheap', 'Sorcery', '{5}', 'If an opponent controls a Forest and you control a Swamp, you may cast this spell without paying its mana cost.\nDraw a card.');
    const can = (mine: CardSpec[], theirs: CardSpec[]): boolean => !refused(() => playTable({ battlefield: [mine, theirs], hands: [[cheap], []], pools: ['', ''] }).put(0, 'Test Cheap'));
    const [swamp, forest] = [basic('Swamp', 'Test Bog'), basic('Forest', 'Test Wood')];
    expect([can([swamp], [forest]), can([swamp], []), can([], [forest]), can([swamp, forest], [])]).toStrictEqual([true, false, false, false]);
  });
});

describe('flash on a condition (CR 601.3b)', () => {
  it.each([
    ['Creature — Cat', 'You may cast this spell as though it had flash if you control a Bear.', '1/1'],
    ['Creature — Cat', 'This spell has flash as long as you control a Bear.', '1/1'],
    ['Sorcery', 'This spell has flash as long as you control a Bear.\nDraw a card.', undefined],
    ['Sorcery', 'If you control a Bear, you may cast this spell as though it had flash.\nDraw a card.', undefined],
  ])('%s: %s', (type, text, pt) => {
    const card = readCard('Test Quick', type, '{1}', text, pt);
    const can = (field: CardSpec[]): boolean => {
      const t = playTable({ battlefield: [[], field], hands: [[], [card]] });
      t.d.pass(0);
      return !refused(() => t.d.act(1, { t: 'cast', obj: t.hand(1)[0] as string, face: 'front' }));
    };
    expect([can([bear()]), can([])]).toStrictEqual([true, false]);
  });
});

describe('what everybody sees (CR 402.3, 401.5)', () => {
  const shown = (text: string, viewer: number | null): string[] => {
    const deck = [creature('Test Top', '{1}', 1, 1)];
    const t = playTable({ players: 3, battlefield: [[rule(text)], [], []], hands: [[bear('Mine')], [bear('Theirs')], [bear('Third')]], libraries: [deck, deck, deck] });
    expect(eventsFor(t.sc.state, t.sc.lib, viewer, [])).toStrictEqual([]);
    return viewFor(t.sc.state, t.sc.lib, viewer).revealed.map((o) => o.zone + ' ' + o.owner).sort();
  };
  it('the hands of those players, and of nobody else', () => {
    expect([0, 1, null].map((v) => shown('Your opponents play with their hands revealed.', v))).toStrictEqual([['hand 1', 'hand 2'], ['hand 2'], ['hand 1', 'hand 2']]);
    expect(shown('Players play with their hands revealed.', 1)).toStrictEqual(['hand 0', 'hand 2']);
    expect(shown('Play with your hand revealed.', 2)).toStrictEqual(['hand 0']);
  });
  it('the top card of every library', () => expect(shown('Players play with the top card of their libraries revealed.', 1)).toStrictEqual(['library 0', 'library 1', 'library 2']));
});

it('spells and abilities that nothing counters (CR 101.2)', () => {
  const no = readCard('Test No', 'Instant', '{U}', 'Counter target spell, activated ability, or triggered ability.');
  const pinger = readCard('Test Pinger', 'Artifact', '{1}', '{T}: Test Pinger deals 1 damage to any target.');
  const hits = (text: string): number => {
    const t = playTable({ battlefield: [[pinger], [rule(text)]], hands: [[], [no]] });
    t.d.act(0, { t: 'activate', obj: t.sc.id('Test Pinger'), ability: 0 });
    for (const p of [...(t.sc.state.pending?.prompts ?? [])]) t.d.act(0, { t: 'answer', prompt: p.id, answer: aimAt([1])(p, t) as never });
    t.d.pass(0);
    t.put(1, 'Test No');
    t.settle();
    return 40 - t.life(1);
  };
  expect([hits("Spells and abilities can't be countered."), hits("Spells can't be countered.")]).toStrictEqual([1, 0]);
});
