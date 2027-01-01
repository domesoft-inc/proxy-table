// Wordings of cards played now and then, each read from invented text and played once.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import type { Seat } from './state.js';
import { compileText } from './text/compile.js';
import { explainAbility } from './text/explain.js';
import { aimAt, both, countersOf, countNamed, fight, pick, playedWhole, readCard, say, type Chooser, type PlayTable } from './testing/play.js';

const of = (t: PlayTable, name: string) => chars(t.sc.state, t.sc.lib, t.sc.id(name));
const size = (t: PlayTable, name: string) => { const d = of(t, name); return [d.power, d.toughness]; };
const being = (name: string, pt = '2/2', text = '', type = 'Creature — Bear', cost = '{1}{G}') => readCard(name, type, cost, text, pt);
const spell = (text: string, cost = '{1}{G}', name = 'Test Spell', type = 'Sorcery') => readCard(name, type, cost, text);
const thing = (name: string, text: string, type = 'Artifact', cost = '{2}') => readCard(name, type, cost, text);
const land = (name: string, sub = 'Forest') => readCard(name, 'Basic Land — ' + sub, '', '');
const zone = (t: PlayTable, z: 'graveyard' | 'hand' | 'library' | 'exile', seat = 0) => t.names((z === 'exile' ? t.sc.state.zones.exile : t.sc.state.zones[z][seat]) ?? []);
const deck = (n = 9, name = 'Card ') => Array.from({ length: n }, (_x, i) => being(name + i));
const understood = (text: string, isSpell = true) => compileText(text, { isSpell }).every((a) => a.conf === 'understood');
const explained = (text: string, isSpell = true) => compileText(text, { isSpell }).map((a) => explainAbility(a)).join(' ');
const energy = (t: PlayTable, seat = 0) => t.sc.state.players[seat]!.counters.energy ?? 0;

describe('energy, mana and owners', () => {
  it('more energy is got, and what was paid this turn is counted (CR 107.14, 614.1a)', () => {
    const t = playedWhole({ battlefield: [[thing('Mill', 'If you would get one or more {E}, you get that many plus one {E} instead.\n{T}: Draw a card. Activate only if you\'ve paid or lost four or more {E} this turn.'),
      thing('Cell', '{0}: You get {E}{E}.'), thing('Spark', 'Pay {E}{E}: You gain 1 life.'), thing('Hulk', 'This spell costs {1} less to cast for each {E} you\'ve paid or lost this turn.\n{0}: You gain X life, where X is the amount of {E} you have.')], []], libraries: [deck(), deck()] });
    t.activate(0, 'Cell', 0); t.activate(0, 'Cell', 0);
    expect(energy(t)).toBe(6);
    t.activate(0, 'Spark', 0);
    expect(t.d.refuse(0, { t: 'activate', obj: t.sc.id('Mill'), ability: 1 })).not.toBe('');
    t.activate(0, 'Spark', 0);
    t.activate(0, 'Mill', 1);
    expect([energy(t), zone(t, 'hand').length]).toEqual([2, 1]);
  });
  it("the card's owner draws and puts a land, whoever has it (CR 108.3)", () => {
    const text = "{2}, {T}: Draw a card, then you may put a land card from your hand onto the battlefield. This artifact's owner draws a card, then that player may put a land card from their hand onto the battlefield.";
    const t = playedWhole({ hands: [[land('Wood A')], [land('Wood B')]], libraries: [deck(3), deck(3, 'Foe ')], battlefield: [[thing('Charm', text)], [thing('Lure', '{0}: Gain control of target artifact.')]] });
    t.d.act(0, { t: 'pass' });
    t.activate(1, 'Lure', 0, aimAt(['Charm']));
    t.d.act(0, { t: 'pass' });
    t.activate(1, 'Charm', 0, both(say(true), (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.slice(0, 1) } : undefined)));
    expect([t.sc.find('Wood A').controller, t.sc.find('Wood B').controller, zone(t, 'hand', 0).length, zone(t, 'hand', 1).length]).toEqual([0, 1, 1, 1]);
  });
  it('mana that would be lost turns black (CR 106.4, 614.1a)', () => {
    expect(explained('If you would lose unspent mana, that mana becomes black instead.', false)).toBe('If you would lose unspent mana, that mana becomes black instead.');
    const t = playedWhole({ pools: ['GG', ''], battlefield: [[thing('Root', 'If you would lose unspent mana, that mana becomes black instead.')], []] });
    fight(t, []);
    expect(t.sc.state.players[0]!.pool.map((u) => u.type)).toEqual(['B', 'B']);
  });
});

describe('protection that leaves some things on (CR 702.16c)', () => {
  const on = (tail: string) => {
    const t = playedWhole({ hands: [[thing('Veil', 'Enchant creature\nEnchanted creature gets +2/+2 and has protection from white. ' + tail, 'Enchantment — Aura', '{W}')], []],
      battlefield: [[being('Ox'), readCard('Blade', 'Artifact — Equipment', '{W}', 'Equipped creature gets +1/+0.\nEquip {0}')], []] });
    t.activate(0, 'Blade', of(t, 'Blade').abilities.findIndex((a) => a.ir.kind === 'activated'), aimAt(['Ox']));
    t.cast(0, 'Veil', aimAt(['Ox']));
    return t;
  };
  it('Auras stay, or those and Equipment of yours', () => {
    expect(on("This effect doesn't remove Auras.").sc.find('Veil').zone).toBe('battlefield');
    const t = on("This effect doesn't remove Auras and Equipment you control that are already attached to it.");
    expect([t.sc.find('Veil').zone, size(t, 'Ox')]).toEqual(['battlefield', [5, 4]]);
    expect(understood("Enchant creature\nEnchanted creature has protection from white. This effect doesn't remove Equipment.", false)).toBe(false);
  });
});

it('turned face down as something, until it is turned up (CR 708.2a)', () => {
  const t = playedWhole({ hands: [[spell("Turn target creature face down. It's a 2/2 Cyberman artifact creature."), spell('Turn target face-down creature face up.', '{G}', 'Test Up')], []], battlefield: [[], [being('Foe', '5/5', 'Flying')]] });
  const id = t.sc.id('Foe');
  t.cast(0, 'Test Spell', aimAt(['Foe']));
  const d = chars(t.sc.state, t.sc.lib, id);
  expect([d.types, d.subtypes, d.power, d.keywords]).toEqual([['artifact', 'creature'], ['Cyberman'], 2, []]);
  t.cast(0, 'Test Up', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: id }]] } : undefined));
  const up = chars(t.sc.state, t.sc.lib, id);
  expect([up.types, up.power]).toEqual([['creature'], 5]);
});

it('an emblem with an activated ability (CR 114.4, 602.2)', () => {
  const t = playedWhole({ hands: [[spell('You get an emblem with "{1}{B}, Sacrifice a creature: You gain X life and draw X cards, where X is the sacrificed creature\'s power."'), spell('You get an emblem with "Tap an untapped artifact you control: This emblem deals 1 damage to any target."', '{R}', 'Test Two')], []], libraries: [deck(), deck()], battlefield: [[being('Ox', '3/3'), thing('Rock', '')], []] });
  t.cast(0, 'Test Spell');
  t.cast(0, 'Test Two');
  const [a, b] = t.sc.state.zones.command.filter((id) => t.sc.state.objects[id]?.kind === 'emblem');
  t.d.act(0, { t: 'activate', obj: a!, ability: 0 });
  t.settle();
  expect([t.life(0), zone(t, 'hand').length, t.sc.find('Ox').zone]).toEqual([43, 3, 'graveyard']);
  t.d.act(0, { t: 'activate', obj: b!, ability: 0 });
  t.settle(aimAt([1 as Seat]));
  expect([t.life(1), t.sc.find('Rock').status.tapped]).toEqual([39, true]);
  expect(understood('You get an emblem with "{T}: Draw a card."')).toBe(false);
});
