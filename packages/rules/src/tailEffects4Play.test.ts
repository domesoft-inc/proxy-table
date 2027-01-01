// Wordings one to four cards print: read, and one game with an invented card for each construct.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { explainAbility } from './text/explain.js';
import type { PlayTable } from './testing/play.js';
import { aimAt, both, countersOf, pick, playedWhole, readCard, readings, written } from './testing/play.js';
import { basic, creature } from './testing/scenario.js';

const deck = Array.from({ length: 12 }, () => basic('Forest'));
const ant = creature('Test Ant', '{G}', 1, 1);
const cow = creature('Test Cow', '{G}', 3, 3);
const elk = creature('Test Elk', '{G}', 2, 2);
const spell = (text: string, cost = '{B}') => readCard('Test Spell', 'Sorcery', cost, text);
const host = (text: string) => readCard('Test Host', 'Artifact', '{1}', text);
const where = (t: PlayTable, name: string): string => t.sc.find(name).zone;
const held = (t: PlayTable, name: string): number => chars(t.sc.state, t.sc.lib, t.sc.id(name)).controller;

describe('read', () => {
  it.each([
    'Each player chooses an artifact, a creature, an enchantment, and a planeswalker from among the nonland permanents they control, then sacrifices the rest.',
    'Each player chooses a number of permanents they control equal to the number of permanents controlled by the player who controls the fewest, then sacrifices the rest. Each player discards cards the same way.',
    'Target opponent sacrifices a creature of their choice. If they can\'t, they lose 2 life and you draw a card. Then repeat this process for an enchantment and a planeswalker.',
    'Reveal the top X cards of your library, where X is the number of basic land types among lands you control. An opponent separates those cards into two piles. Put one pile into your hand and the other into your graveyard.',
    'Until end of turn, target creature has base power 1 or base toughness 1.',
  ])('%s', (text) => expect(readings(written('Test Spell', 'Sorcery', '{B}', text))).toEqual(['understood']));
  it.each([
    '{4}{B}, Exile another creature card from your graveyard: Return this card from your graveyard to the battlefield tapped with a +1/+1 counter on her.',
    'When ~ dies, return her to the battlefield under her owner\'s control with a +1/+1 counter on her. She loses all abilities and gains haste.',
    '{4}, {T}: Exile ~ and all cards from all graveyards. Draw a card.',
    '{2}{U}: ~ becomes a copy of another target permanent until end of turn, except his name is Test Host.',
    '{5}{B}{R}, {T}: Choose up to two creatures, then destroy the rest. Activate only as a sorcery.',
    '{2}{U}, Discard a card: Counter target spell if it has the same mana value as the discarded card.',
    '{T}: Until end of turn, target creature can\'t be blocked by creatures with power 2 or less and/or Walls.',
    '{B}{R}, Sacrifice ~: Target player sacrifices a permanent of their choice for each blood counter on ~.',
    'At the beginning of your upkeep, you may exchange control of ~ and target permanent you neither own nor control.',
  ])('%s', (text) => expect(readings(written('Test Host', 'Legendary Creature — Bear', '{B}', text, { pt: '1/1' }))).toEqual(['understood']));
  it('a card taken from the top goes where the words say', () => {
    const text = 'Look at the top three cards of your library. Put one of them back on top of your library, then exile the rest.';
    expect(explainAbility(spell(text).extra[0] as never)).toContain('back on top of your library and exile the rest');
  });
});

describe('as many as the player with the fewest (CR 101.4, 608.2e)', () => {
  it('lands kept, cards discarded, creatures kept', () => {
    const text = 'Each player chooses a number of lands they control equal to the number of lands controlled by the player who controls the fewest, then sacrifices the rest. Players discard cards and sacrifice creatures the same way.';
    const t = playedWhole({ battlefield: [[basic('Plains'), ant], [basic('Plains'), basic('Swamp'), basic('Island'), cow, elk]], hands: [[spell(text), basic('Mountain')], [basic('Swamp'), basic('Plains'), basic('Plains')]], libraries: [deck, deck] });
    t.cast(0, 'Test Spell', (p, x) => (p.seat === 1 && p.body.k === 'chooseObjects' ? pick(...(p.body.min === 2 ? ['Swamp', 'Plains'] : p.body.from.length === 2 ? ['Test Elk'] : ['Island']))(p, x) : undefined));
    const left = (seat: number): string[] => t.names(t.sc.state.zones.battlefield.filter((id) => chars(t.sc.state, t.sc.lib, id).controller === seat)).sort();
    expect([left(0), left(1), t.hand(0).length, t.hand(1).length]).toStrictEqual([['Plains', 'Test Ant'], ['Island', 'Test Elk'], 1, 1]);
  });
});

describe('piles', () => {
  it('a face-down pile is told to the chooser only by its size (CR 701.33)', () => {
    const t = playedWhole({ battlefield: [[], []], hands: [[spell('Look at the top four cards of your library and separate them into a face-down pile and a face-up pile. An opponent chooses one of the piles. Put that pile into your hand and the other into your graveyard.')], []], libraries: [[ant, cow, elk, basic('Swamp'), ...deck], deck] });
    const told: string[] = [];
    t.cast(0, 'Test Spell', (p, x) => {
      if (p.body.k === 'modes' && p.seat === 1) { told.push(...p.body.texts); return { k: 'modes', modes: [0] }; }
      return p.body.k === 'chooseObjects' ? pick('Test Cow')(p, x) : undefined;
    });
    expect(told[0]).toContain('one card');
    expect(told.join(' ')).not.toContain('Test Cow');
    expect(told[1]).toContain('Test Ant');
    expect([t.names(t.hand(0)), where(t, 'Test Ant'), where(t, 'Swamp')]).toStrictEqual([['Test Cow'], 'graveyard', 'graveyard']);
  });
});

describe('each player', () => {
  it('turns up cards: lands enter tapped, the rest is exiled', () => {
    const t = playedWhole({ battlefield: [[], []], hands: [[spell('Each player reveals the top three cards of their library, puts all land cards revealed this way onto the battlefield tapped, and exiles the rest.')], []], libraries: [[ant, basic('Swamp'), basic('Plains'), ...deck], [basic('Island'), cow, elk, ...deck]] });
    t.cast(0, 'Test Spell');
    expect(['Test Ant', 'Swamp', 'Plains', 'Island', 'Test Cow', 'Test Elk'].map((n) => where(t, n))).toStrictEqual(['exile', 'battlefield', 'battlefield', 'battlefield', 'exile', 'exile']);
    expect([held(t, 'Swamp'), held(t, 'Island'), t.sc.find('Island').status.tapped]).toStrictEqual([0, 1, true]);
  });
  it('returns a permanent or pays life', () => {
    const t = playedWhole({ battlefield: [[host("{3}: Each player returns a permanent they control to its owner's hand unless they pay 2 life.")], [cow]], libraries: [deck, deck] });
    t.activate(0, 'Test Host', 0, (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: p.seat === 0 } : undefined));
    expect([where(t, 'Test Host'), where(t, 'Test Cow'), t.life(0), t.life(1)]).toStrictEqual(['battlefield', 'hand', 38, 40]);
  });
});

describe('one player', () => {
  it('returns one of each kind', () => {
    const t = playedWhole({ battlefield: [[], [cow, ant, basic('Swamp'), readCard('Test Cup', 'Artifact', '{1}', '{T}: Add {C}.')]], hands: [[spell("Target player returns a creature they control to its owner's hand, then repeats this process for an artifact, an enchantment, and a land.")], []], libraries: [deck, deck] });
    t.cast(0, 'Test Spell', both(aimAt([1]), (p, x) => (p.body.k === 'chooseObjects' ? pick('Test Ant')(p, x) : undefined)));
    expect(['Test Ant', 'Test Cow', 'Swamp', 'Test Cup'].map((n) => where(t, n))).toStrictEqual(['hand', 'battlefield', 'hand', 'hand']);
  });
  it('keeps one card on top and exiles the others', () => {
    const t = playedWhole({ battlefield: [[host('{3}, {T}: Target player looks at the top three cards of their library, puts one of them back on top of their library, then exiles the rest.')], []], libraries: [deck, [ant, cow, elk, ...deck]] });
    t.activate(0, 'Test Host', 0, both(aimAt([1]), (p, x) => (p.seat === 1 && p.body.k === 'chooseObjects' ? pick('Test Cow')(p, x) : undefined)));
    expect([t.names(t.sc.state.zones.library[1] ?? []).at(-1), where(t, 'Test Ant'), where(t, 'Test Elk')]).toStrictEqual(['Test Cow', 'exile', 'exile']);
  });
  it('takes back a card with a counter out of exile', () => {
    const t = playedWhole({ battlefield: [[host('{0}: Exile the top two cards of your library and put a study counter on each of them. Then you may put a card you own in exile with a study counter on it into your hand.')], []], libraries: [[ant, cow, ...deck], deck] });
    t.activate(0, 'Test Host', 0, (p, x) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : p.body.k === 'chooseObjects' ? pick('Test Cow')(p, x) : undefined));
    expect([t.names(t.hand(0)), where(t, 'Test Ant'), countersOf(t, 'Test Ant', 'study')]).toStrictEqual([['Test Cow'], 'exile', 1]);
  });
  it.each([0, 1])('sacrifices a creature or loses life, three times over: %s creatures', (n) => {
    const t = playedWhole({ battlefield: [[], n ? [ant] : []], hands: [[spell("Target opponent sacrifices a creature of their choice. If they can't, they lose 2 life and you draw a card. Then repeat this process for an enchantment and a planeswalker.")], []], libraries: [deck, deck] });
    t.cast(0, 'Test Spell');
    expect([t.life(1), t.hand(0).length]).toStrictEqual([40 - 2 * (3 - n), 3 - n]);
  });
});
