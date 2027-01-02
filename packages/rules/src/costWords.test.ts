// Costs that change with where a spell is cast from, how many were cast before it, whose turn it is and what the spell itself
// is like (CR 601.2f), and the first spell of a kind cast as though it had flash (CR 601.3b).
import { describe, expect, it } from 'vitest';
import { compileText } from './text/compile.js';
import { explainAbility } from './text/explain.js';
import { spellCostChanges } from './playerRules.js';
import { chars } from './characteristics.js';
import { aimAt, fight, playTable, readCard } from './testing/play.js';
import type { PlayTable } from './testing/play.js';

const said = (text: string, type = 'Enchantment'): string[] => (readCard('Test Card', type, '{1}', text, type.startsWith('Creature') ? '2/2' : undefined).extra ?? []).map((a) => (a.conf === 'understood' ? explainAbility(a) : a.conf));
const being = (name: string, text = '', pt = '1/1', cost = '{4}', kind = 'Beast') => readCard('Test ' + name, 'Creature — ' + kind, cost, text, pt);
const rule = (text: string) => readCard('Test Rule', 'Enchantment', '{1}', text);
const spell = (name: string, cost = '{4}', text = 'You gain 1 life.', type = 'Sorcery') => readCard('Test ' + name, type, cost, text);
/** What the cost of the card named changes by, for that player to cast it now. */
const off = (t: PlayTable, name: string, seat = 0): number => {
  const id = t.hand(seat).find((x) => t.names([x])[0] === name) ?? t.sc.id(name);
  const c = spellCostChanges(t.sc.state, t.sc.lib, { ...chars(t.sc.state, t.sc.lib, id), controller: seat }, seat, 0);
  const sum = (list: typeof c.add): number => list.reduce((n, { s, times }) => n + ('n' in s ? s.n : 1) * times, 0);
  return sum(c.add) - sum(c.reduce);
};

it.each([
  ['Spells you cast from your graveyard or from exile cost {2} less to cast.', 'Spells you cast from your graveyard or from exile cost {2} less to cast.'],
  ['The first creature spell you cast during each of your turns costs {1} less to cast.', "The first creature spell you cast each turn costs {1} less to cast as long as it's your turn."],
  ['The first creature spell you cast each turn costs {2} less to cast and can be cast as though it had flash.', 'The first creature spell you cast each turn costs {2} less to cast. You may cast the first creature spell you cast each turn as though it had flash.'],
  ['You may cast the first creature spell you cast each turn as though it had flash.', 'You may cast the first creature spell you cast each turn as though it had flash.'],
  ['Instant and sorcery spells you cast cost {1} less to cast for each experience counter you have.', 'Instant or sorcery spells you cast cost X less to cast, where X is the number of experience counters you have.'],
  ['Spells you cast cost {1} less to cast for each card with the same name as that spell in your graveyard.', 'Spells you cast cost {1} less to cast for each card with its name in your graveyard.'],
  ['Each artifact spell costs {1} more to cast for each artifact its controller controls.', 'Artifact spells cost {1} more to cast for each artifact its caster controls.'],
  ['Spells your opponents cast during your turn cost {1} more to cast.', "Spells your opponents cast cost {1} more to cast as long as it's your turn."],
])('reads %s', (text, want) => expect(said(text)).toEqual([want]));
it('reads what a card says of its own cost', () => {
  expect(said('~ costs {X} less to cast, where X is the total amount of noncombat damage dealt to your opponents this turn.', 'Creature — Beast')).toEqual(['~ costs X less to cast, where X is the total amount of noncombat damage dealt to your opponents this turn.']);
  expect(said("Test Card costs {2} less to cast if you've cast another instant or sorcery spell this turn.\nYou gain 1 life.", 'Sorcery')).toEqual(["~ costs {2} less to cast as long as you've cast an instant or sorcery spell this turn.", 'You gain 1 life.']);
});
it.each([
  'Spells you cast from your graveyard or from your hand cost {2} less to cast.',
  'The first permanent you control costs {1} less to cast.',
  "Spells you cast cost {2} less to cast if you've cast another instant or sorcery spell this turn.",
  'Spells you cast cost {1} less to cast for each card with the same name as that spell in all graveyards.',
])('leaves %s', (text) => expect(compileText(text, { isSpell: false }).every((a) => a.conf === 'understood')).toBe(false));

describe('costs', () => {
  it('from a graveyard or exile, not from hand', () => {
    const r = rule('Spells you cast from your graveyard or from exile cost {2} less to cast.');
    const t = playTable({ hands: [[spell('One')], []], graveyards: [[spell('Two')], []], battlefield: [[r], []] });
    expect([off(t, 'Test One'), off(t, 'Test Two')]).toEqual([0, -2]);
  });
  it('the first creature spell of your turn only', () => {
    const r = rule('The first creature spell you cast during each of your turns costs {1} less to cast.');
    const t = playTable({ hands: [[being('Ox'), being('Elk'), spell('One')], []], battlefield: [[r], []] });
    expect([off(t, 'Test Ox'), off(t, 'Test One')]).toEqual([-1, 0]);
    t.cast(0, 'Test One');
    expect(off(t, 'Test Ox')).toBe(-1);
    t.cast(0, 'Test Ox');
    expect(off(t, 'Test Elk')).toBe(0);
    const theirs = playTable({ hands: [[being('Ox')], []], battlefield: [[r], []], turn: { active: 1 } });
    expect(off(theirs, 'Test Ox')).toBe(0);
  });
  it('cards with its name in your graveyard; artifacts of whoever casts it', () => {
    const t = playTable({ hands: [[spell('Echo')], []], graveyards: [[spell('Echo'), spell('Echo'), spell('One')], [spell('Echo')]], battlefield: [[rule('Spells you cast cost {1} less to cast for each card with the same name as that spell in your graveyard.')], []] });
    expect(off(t, 'Test Echo')).toBe(-2);
    const relic = (n: string) => readCard('Test ' + n, 'Artifact', '{4}', '');
    const u = playTable({ hands: [[relic('Cup')], []], battlefield: [[rule('Each artifact spell costs {1} more to cast for each artifact its controller controls.')], [relic('A'), relic('B')]] });
    expect([off(u, 'Test Cup', 0), off(u, 'Test Cup', 1)]).toEqual([0, 2]);
  });
  it('a creature type shared with it; card types shared with what it exiled', () => {
    const chief = being('Chief', 'Creature spells you cast that share a creature type with ~ cost {1} less to cast.', '2/2', '{4}', 'Bear Wizard');
    const t = playTable({ hands: [[being('Cub', '', '1/1', '{4}', 'Bear'), being('Ox'), spell('One')], []], battlefield: [[chief], []] });
    expect(['Test Cub', 'Test Ox', 'Test One'].map((n) => off(t, n))).toEqual([-1, 0, 0]);
    const wolf = being('Wolf', '{T}: Exile target card from a graveyard.\nSpells you cast cost {1} less to cast for each card type they share with cards exiled with ~.', '3/4', '{4}', 'Wolf');
    const u = playTable({ hands: [[being('Ox'), readCard('Test Golem', 'Artifact Creature — Golem', '{4}', '', '1/1'), spell('One')], []], graveyards: [[], [readCard('Test Husk', 'Artifact Creature — Husk', '{1}', '', '1/1')]], battlefield: [[wolf], []] });
    expect(off(u, 'Test Golem')).toBe(0);
    u.activate(0, 'Test Wolf', 0, aimAt(['Test Husk']));
    expect(['Test Ox', 'Test Golem', 'Test One'].map((n) => off(u, n))).toEqual([-1, -2, 0]);
  });
  it('experience counters', () => {
    const t = playTable({ hands: [[spell('One'), being('Ox')], []], battlefield: [[rule('Instant and sorcery spells you cast cost {1} less to cast for each experience counter you have.')], []] });
    t.sc.state.players[0]!.counters.experience = 3;
    expect([off(t, 'Test One'), off(t, 'Test Ox')]).toEqual([-3, 0]);
  });
  it('noncombat damage dealt to the opponents, combat damage not', () => {
    const fire = being('Fire', '~ costs {X} less to cast, where X is the total amount of noncombat damage dealt to your opponents this turn.', '4/4', '{5}{R}');
    const bolt = readCard('Test Bolt', 'Instant', '{R}', 'Test Bolt deals 3 damage to any target.');
    const t = playTable({ players: 3, hands: [[fire, bolt], [], []], battlefield: [[being('Ox', '', '2/2')], [], []] });
    t.cast(0, 'Test Bolt', aimAt([1]));
    expect(off(t, 'Test Fire')).toBe(-3);
    fight(t, [['Test Ox', 2]]);
    expect([t.life(2), off(t, 'Test Fire')]).toEqual([38, -3]);
  });
  it('after another instant or sorcery spell; a creature spell is none', () => {
    const duel = spell('Duel', '{4}', "Test Duel costs {2} less to cast if you've cast another instant or sorcery spell this turn.\nYou gain 1 life.");
    const t = playTable({ hands: [[duel, spell('One'), being('Ox')], []] });
    t.cast(0, 'Test Ox');
    expect(off(t, 'Test Duel')).toBe(0);
    t.cast(0, 'Test One');
    expect(off(t, 'Test Duel')).toBe(-2);
    t.cast(0, 'Test Duel');
    expect(t.life(0)).toBe(42);
  });
  it('the opponents, during your turn', () => {
    const r = rule('Spells your opponents cast during your turn cost {1} more to cast.');
    const at = (active: number) => off(playTable({ hands: [[], [spell('One')]], battlefield: [[r], []], turn: { active } }), 'Test One', 1);
    expect([at(0), at(1)]).toEqual([1, 0]);
  });
  it('until your next turn, and no longer', () => {
    const law = spell('Law', '{1}', 'Noncreature spells your opponents cast cost {2} more to cast until your next turn.');
    const t = playTable({ hands: [[law], [spell('One'), being('Ox')]], libraries: [Array.from({ length: 5 }, () => spell('Filler')), Array.from({ length: 5 }, () => spell('Filler'))] });
    t.cast(0, 'Test Law');
    expect([off(t, 'Test One', 1), off(t, 'Test Ox', 1)]).toEqual([2, 0]);
    t.d.run((x) => x.turn.active === 1 && x.turn.step === 'main1');
    expect(off(t, 'Test One', 1)).toBe(2);
    t.d.run((x) => x.turn.active === 0 && x.turn.step === 'main1');
    expect(off(t, 'Test One', 1)).toBe(0);
  });
});

it('the first creature spell as though it had flash, the second not', () => {
  const r = rule('You may cast the first creature spell you cast each turn as though it had flash.');
  const t = playTable({ hands: [[being('Ox'), being('Elk')], []], battlefield: [[r], []], turn: { active: 1 }, pools: ['CCCCCCCCCC', ''] });
  t.d.run((x) => x.turn.priority === 0);
  t.cast(0, 'Test Ox');
  t.d.run((x) => x.turn.priority === 0);
  expect(() => t.cast(0, 'Test Elk')).toThrow();
});
