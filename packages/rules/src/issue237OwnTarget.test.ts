// An instruction about a target player is about that very target, whoever else the spell targets or its event was about
// (CR 115.1, 608.2c, 603.7c); your graveyard is not another player's; what attackers count for in a cost and in the view.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { spellCostChanges } from './playerRules.js';
import { aimAt, both, countNamed, playedWhole, readCard, readings, say, type PlayTable } from './testing/play.js';
import { basic, creature, type CardSpec } from './testing/scenario.js';
import { viewFor } from './view.js';

const woods = Array.from({ length: 9 }, (_x, i) => basic('Forest', 'Spare Wood ' + i));
const ox = (name = 'Test Ox'): CardSpec => creature(name, '{1}', 2, 2);
const spell = (text: string): CardSpec => readCard('Test Spell', 'Sorcery', '{0}', text);

describe('a hand and a graveyard of the second player targeted', () => {
  it.each([
    "Target player gains 1 life. Exile all cards from target opponent's hand and graveyard.",
    "Target player gains 1 life. Exile target opponent's hand.",
  ])('%s', (text) => {
    const t = playedWhole({ libraries: [woods, woods], hands: [[spell(text), ox('Mine')], [ox('Theirs')]], graveyards: [[ox('Old')], [ox('Older')]] });
    t.cast(0, 'Test Spell', aimAt([0], [1]));
    expect(['Mine', 'Old', 'Theirs', 'Older'].map((n) => t.sc.find(n).zone)).toStrictEqual(['hand', 'graveyard', 'exile', text.includes('and graveyard') ? 'exile' : 'graveyard']);
  });
  it('not the player the event was about', () => {
    const bell = readCard('Test Bell', 'Enchantment', '{1}', "Whenever a player casts a spell, exile all cards from target opponent's hand and graveyard.");
    const t = playedWhole({ libraries: [woods, woods], battlefield: [[bell]], hands: [[spell('You gain 1 life.'), ox('Mine')], [ox('Theirs')]], graveyards: [[ox('Old')], [ox('Older')]] });
    t.cast(0, 'Test Spell', aimAt([1]));
    expect(['Mine', 'Old', 'Theirs', 'Older'].map((n) => t.sc.find(n).zone)).toStrictEqual(['hand', 'graveyard', 'exile', 'exile']);
  });
});

describe('what waits for the next end step is about its own target', () => {
  it.each([
    ['Target player gains 1 life. Target opponent loses 3 life at the beginning of the next end step.', [1, -3]],
    ['Target player gains 1 life. If you control a creature, target opponent loses 3 life at the beginning of the next end step.', [1, -3]],
    ["Target player gains 1 life. You may pay {2}. If you don't, target opponent loses 3 life at the beginning of the next end step.", [1, -3]],
    ['Target player gains 1 life. Test Spell deals 3 damage to target opponent at the beginning of the next end step.', [1, -3]],
  ])('%s', (text, want) => {
    const card = spell(text);
    expect(new Set(readings(card))).toStrictEqual(new Set(['understood']));
    const t = playedWhole({ libraries: [woods, woods], battlefield: [[ox()], []], hands: [[card], []] });
    const was = [t.life(0), t.life(1)];
    t.cast(0, 'Test Spell', both(aimAt([0], [1]), say(false)));
    t.d.run((s) => s.turn.step === 'end' && s.zones.stack.length === 0 && s.delayed.length === 0, 60);
    expect([t.life(0) - was[0]!, t.life(1) - was[1]!]).toStrictEqual(want);
  });
});

it('"put into your graveyard this way" counts none that went to another graveyard (CR 404.1)', () => {
  const text = "Exile the top two cards of each player's library. You may play those cards this turn. At the beginning of the next end step, if any of those cards remain exiled, put them into your graveyard, then create a 1/1 green Elf creature token for each card put into your graveyard this way.";
  const t = playedWhole({ libraries: [woods, woods], hands: [[spell(text)], []] });
  t.cast(0, 'Test Spell');
  expect(t.sc.state.zones.exile).toHaveLength(4);
  t.d.run((s) => s.turn.step === 'end' && s.zones.stack.length === 0 && s.delayed.length === 0, 60);
  expect([t.sc.state.zones.graveyard[1]?.length, countNamed(t, 'Elf')]).toStrictEqual([2, 2]);
});

/** Goes on to the attack, and declares these attackers. */
const attacking = (t: PlayTable, attacks: [string, number][]): void => {
  for (let i = 0; i < 60; i++) {
    const p = t.sc.state.pending?.prompts[0];
    if (p?.body.k === 'attackers') { t.d.act(0, { t: 'answer', prompt: p.id, answer: { k: 'attackers', attacks: attacks.map(([name, seat]) => ({ id: t.sc.id(name), target: { player: seat } })) } }); return; }
    if (p) t.settle(); else t.d.pass(t.sc.state.turn.priority ?? 0);
  }
  throw new Error('no attack');
};

it.each(['for each player you attacked this combat', "for each opponent you're attacking"])('a spell costs less %s (CR 601.2f)', (each) => {
  const rule = readCard('Test Rule', 'Enchantment', '{1}', 'Creature spells you cast cost {1} less to cast ' + each + '.');
  const t = playedWhole({ players: 3, libraries: [woods, woods, woods], battlefield: [[rule, ox('A'), ox('B'), ox('C')], [], []], hands: [[creature('Test Wurm', '{5}', 5, 5)], [], []] });
  const less = () => { const c = spellCostChanges(t.sc.state, t.sc.lib, chars(t.sc.state, t.sc.lib, t.sc.id('Test Wurm')), 0, 0); return [c.reduce.reduce((n, r) => n + r.times * (r.s.kind === 'generic' ? r.s.n : 1), 0), c.notes.filter((x) => x.includes('could not be worked out')).length]; };
  expect(less()).toStrictEqual([0, 0]);
  attacking(t, [['A', 1], ['B', 2], ['C', 2]]);
  expect(less()).toStrictEqual([2, 0]);
});

it('the view says what an attacker assigns where that is not its power (CR 510.1a)', () => {
  const rule = (name: string, text: string) => readCard(name, 'Enchantment', '{1}', text);
  const t = playedWhole({ libraries: [woods, woods], battlefield: [[rule('Test Shells', 'Each creature you control with toughness greater than its power assigns combat damage equal to its toughness rather than its power.'), creature('Turtle', '{1}', 1, 4), creature('Shark', '{1}', 3, 1), creature('Idle', '{1}', 1, 4)], []], hands: [[], []] });
  attacking(t, [['Turtle', 1], ['Shark', 1]]);
  const said = (name: string) => viewFor(t.sc.state, t.sc.lib, 1).battlefield.find((o) => o.id === t.sc.id(name))?.rules;
  expect([said('Turtle')?.assigns, said('Shark') && 'assigns' in said('Shark')!, said('Idle') && 'assigns' in said('Idle')!]).toStrictEqual([4, false, false]);
});
