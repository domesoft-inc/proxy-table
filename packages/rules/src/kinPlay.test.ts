// What shares a creature type with something (CR 205.3m): the one and its kin acted on at once, a card that has kin among the creatures
// you control or the cards in your graveyard, and cards revealed until one is kin.
import { describe, expect, it } from 'vitest';
import type { PlayTable } from './testing/play.js';
import { both, fight, aimAt, pick, playedWhole, readings, say, written } from './testing/play.js';
import type { CardSpec } from './testing/scenario.js';
import { basic } from './testing/scenario.js';
import { chars } from './characteristics.js';
import { explainAbility } from './text/explain.js';

const wood = (tag: string, n = 20): CardSpec[] => Array.from({ length: n }, (_x, i) => basic('Forest', tag + i));
const beast = (name: string, kinds: string, pt = '2/2', text = ''): CardSpec => written(name, 'Creature \u{2014} ' + kinds, '{0}', text, { pt });
const host = (text: string): CardSpec => written('Test Host', 'Enchantment', '{1}', text);
const has = (t: PlayTable, name: string, kw: string): boolean => chars(t.sc.state, t.sc.lib, t.sc.find(name).id).keywords.includes(kw as never);
const ptOf = (t: PlayTable, name: string): string => { const d = chars(t.sc.state, t.sc.lib, t.sc.find(name).id); return d.power + '/' + d.toughness; };
const ELF = beast('Test Elf', 'Elf Scout');
const ELF2 = beast('Test Archer', 'Elf Archer');
const OX = beast('Test Ox', 'Ox');
const toUpkeep = (t: PlayTable, choose: Parameters<PlayTable['settle']>[0]): void => {
  for (let i = 0; i < 200 && !(t.sc.state.turn.active === 0 && t.sc.state.turn.step === 'upkeep'); i++) { t.settle(say(false)); t.d.pass(t.sc.state.turn.priority!); }
  t.settle(choose);
};

it.each<[string, RegExp]>([
  ['Whenever you cast a creature spell that doesn\'t share a creature type with a creature you control or a creature card in your graveyard, copy that spell.', /that doesn't share a creature type with a creature you control or a creature card in your graveyard/],
  ['Creatures you control have "Whenever this creature becomes tapped, it and other creatures you control that share a creature type with it each get +2/+0 until end of turn."', /it and each other creature you control that shares a creature type with it gets \+2\/\+0/],
])('read and said: %s', (text, want) => { const c = host(text); expect(readings(c)).toEqual(['understood']); expect(explainAbility(c.extra[0]!)).toMatch(want); });
it('not read: a group that is not named by what it shares', () =>
  expect(readings(host('Whenever a creature you control attacks, it and other creatures you control that share a card type with it get +1/+1 until end of turn.'))).not.toEqual(['understood']));

it('the enchanted creature and its kin, whoever controls them, after the Aura is gone; every one of them gets both', () => {
  const crown = written('Test Crown', 'Enchantment \u{2014} Aura', '{0}', 'Enchant creature\nSacrifice this Aura: Enchanted creature and other creatures that share a creature type with it get +1/+0 and gain first strike until end of turn.');
  const t = playedWhole({ battlefield: [[ELF, OX], [ELF2]], hands: [[crown], []] });
  t.cast(0, 'Test Crown', aimAt(['Test Elf']));
  t.activate(0, 'Test Crown', 1);
  expect([ptOf(t, 'Test Elf'), ptOf(t, 'Test Archer'), ptOf(t, 'Test Ox')]).toEqual(['3/2', '3/2', '2/2']);
  expect(['Test Elf', 'Test Archer', 'Test Ox'].map((n) => has(t, n, 'firstStrike'))).toEqual([true, true, false]);
});
it('an ability given to others: "it" there is the one that has it', () => {
  const pact = host('Creatures you control have "Whenever this creature becomes tapped, it and other creatures you control that share a creature type with it each get +2/+0 and gain trample until end of turn."');
  const t = playedWhole({ battlefield: [[pact, ELF, ELF2, OX], []] });
  fight(t, [['Test Elf', 1]], []);
  expect(['Test Elf', 'Test Archer', 'Test Ox'].map((n) => ptOf(t, n) + (has(t, n, 'trample') ? 't' : ''))).toEqual(['4/2t', '4/2t', '2/2']);
});

describe('revealed until one is kin of what died', () => {
  const blade = written('Test Blade', 'Artifact \u{2014} Equipment', '{0}', 'Whenever equipped creature dies, you may reveal cards from the top of your library until you reveal a creature card that shares a creature type with it. Put that card into your hand and the rest on the bottom of your library in a random order.\nEquip {1}');
  it.each([[true, ['Test Archer']], [false, []]] as const)('said %s', (yes, got) => {
    const t = playedWhole({ battlefield: [[blade, ELF, basic('Forest', 'land')], []], hands: [[written('Test Doom', 'Instant', '{0}', 'Destroy target creature.')], []], libraries: [[OX, basic('Forest', 'x'), ELF2, ...wood('A', 5)], wood('B')] });
    t.sc.find('Test Blade').attachedTo = { obj: t.sc.id('Test Elf') };
    t.cast(0, 'Test Doom', both(aimAt(['Test Elf']), say(yes)));
    expect(t.names(t.hand(0))).toEqual(got);
  });
});

describe('the top card has kin among the creatures you control', () => {
  const path = host("At the beginning of your upkeep, reveal the top card of your library. If it's a creature card that shares a creature type with a creature you control, you may cast it without paying its mana cost. If you don't cast it, put it on the bottom of your library.");
  it.each([[ELF2, true, 'battlefield'], [ELF2, false, 'library'], [OX, true, 'library']] as const)('%#', (top, yes, zone) => {
    const t = playedWhole({ battlefield: [[path, ELF], [beast('Test Their Ox', 'Ox')]], libraries: [[top, ...wood('A')], wood('B')], turn: { active: 1, step: 'main2', priority: 1 } });
    toUpkeep(t, say(yes));
    expect(t.sc.find(top.card.name).zone).toBe(zone);
    if (zone === 'library') expect(t.names(t.sc.state.zones.library[0]!)[0]).toBe(top.card.name);
  });
});

it('a creature spell with no kin is copied; kin of yours on the battlefield or in your graveyard counts, theirs does not', () => {
  const guide = host("Whenever you cast a creature spell that doesn't share a creature type with a creature you control or a creature card in your graveyard, copy that spell.");
  const t = playedWhole({ battlefield: [[guide, ELF], [beast('Test Their Ox', 'Ox')]], graveyards: [[beast('Test Cat', 'Cat')], []], hands: [[ELF2, OX, beast('Test Lion', 'Cat'), beast('Test Calf', 'Ox')], []] });
  for (const n of ['Test Archer', 'Test Ox', 'Test Lion', 'Test Calf']) t.cast(0, n);
  const on = t.names(t.sc.state.zones.battlefield);
  expect(['Test Archer', 'Test Ox', 'Test Lion', 'Test Calf'].map((n) => on.filter((x) => x === n).length)).toEqual([1, 2, 1, 1]);
});
it('a card with no kin may be taken from among those looked at, and no other', () => {
  const brown = host("Whenever another creature you control enters, look at the top three cards of your library. You may reveal a creature card that doesn't share a creature type with a creature you control from among those cards and put it into your hand. Put the rest on the bottom of your library in a random order.");
  const t = playedWhole({ battlefield: [[brown, ELF], []], hands: [[beast('Test Cat', 'Cat')], []], libraries: [[ELF2, beast('Test Lion', 'Cat'), OX, ...wood('A', 5)], wood('B')] });
  t.cast(0, 'Test Cat', pick('Test Ox'));
  expect(t.names(t.hand(0))).toEqual(['Test Ox']);
});
