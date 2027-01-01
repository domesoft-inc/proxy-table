// Costs to attack and to block that are not mana, or only for some creatures (CR 508.1g-i, 509.1d-f, 119.4).
import { describe, expect, it } from 'vitest';
import { fight, playedWhole, readCard } from './testing/play.js';
import type { Chooser, PlayTable } from './testing/play.js';
import type { CardSpec, Placement } from './testing/scenario.js';
import { creature } from './testing/scenario.js';
import { explainAbility } from './text/explain.js';

const ench = (text: string) => readCard('Test Law', 'Enchantment', '{1}', text);
const beast = (text: string, name = 'Test Beast') => readCard(name, 'Creature — Beast', '{1}', text, '3/3');
const land = (name: string): CardSpec => readCard(name, 'Land', '', '{T}: Add {C}.');
const ox = (name = 'Ox', n = 3) => creature(name, '{1}', n, n);
const said = (c: CardSpec): string => c.extra.map((a) => explainAbility(a)).join(' ');
const table = (mine: Placement[], theirs: Placement[] = []): PlayTable => playedWhole({ battlefield: [mine, theirs] });
const there = (t: PlayTable): string[] => t.names(t.sc.state.zones.battlefield).sort();
const naming = (t: PlayTable, ...names: string[]): Chooser => (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: names.map((n) => t.sc.id(n)).filter((id) => p.body.k === 'chooseObjects' && p.body.from.includes(id)) } : undefined);

describe('read', () => {
  it.each([
    [ench("Creatures can't attack planeswalkers you control unless their controller pays {1} for each creature they control that's attacking a planeswalker you control."), 'planeswalkers you control unless their controller pays {1}'],
    [readCard('Test Sage', 'Legendary Planeswalker — Test', '{3}', "[+1]: Until your next turn, creatures can't attack you or planeswalkers you control unless their controller pays 2 life for each of those creatures."), 'pays 2 life for each'],
    [readCard('Test Veil', 'Enchantment — Aura', '{1}', "Enchant creature\nEnchanted creature can't attack or block unless its controller pays {1} for each card in your hand."), 'cards in your hand'],
    [readCard('Test Veil', 'Enchantment — Aura', '{1}', "Enchant creature\nEnchanted creature can't be blocked unless defending player pays {3} for each creature they control that's blocking it."), "can't block enchanted creature unless"],
    [beast("{1}{W}: Until end of turn, target creature gains \"This creature can't attack or block unless its controller pays {1} for each Cleric on the battlefield.\""), 'number of Clerics'],
  ])('%#', (c, words) => expect(said(c)).toContain(words));
  it('another group than the one that attacks, or a cost for all of them together, stays by hand', () => {
    expect(() => ench("Green creatures can't attack unless their controller sacrifices a land of their choice for each red creature they control that's attacking.")).toThrow('read as');
    expect(() => ench("Green creatures can't attack unless their controller sacrifices a land of their choice.")).toThrow('read as');
  });
});

describe('at the table', () => {
  it('a land is sacrificed to attack; choosing none takes the attack back', () => {
    const t = table([beast("~ can't attack unless you sacrifice a land."), land('One'), land('Two')]);
    let times = 0;
    fight(t, [['Test Beast', 1]], [], (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: times++ === 0 ? [] : [t.sc.id('Two')] } : undefined));
    // Asked again after the first answer: only what was paid for is gone.
    expect([times, t.life(1), there(t)]).toEqual([2, 37, ['One', 'Test Beast']]);
  });
  it('a land for each of the group, and for no other', () => {
    const law = ench("Green creatures can't attack unless their controller sacrifices a land of their choice for each green creature they control that's attacking.");
    const green = (name: string) => creature(name, '{G}', 2, 2);
    const t = table([green('Elk'), green('Doe'), ox(), land('One'), land('Two'), land('Three')], [law]);
    fight(t, [['Elk', 1], ['Doe', 1], ['Ox', 1]], [], naming(t, 'One', 'Three'));
    expect([t.life(1), there(t)]).toEqual([33, ['Doe', 'Elk', 'Ox', 'Test Law', 'Two']]);
  });
  it('a permanent returned, and life with mana beside it', () => {
    const t = table([beast("~ can't attack unless you return an enchantment you control to its owner's hand."), readCard('Test Charm', 'Enchantment', '{1}', 'You have no maximum hand size.')]);
    fight(t, [['Test Beast', 1]]);
    expect([t.life(1), t.names(t.hand(0))]).toEqual([37, ['Test Charm']]);
    const u = table([ox()], [ench("Creatures can't attack you unless their controller pays 2 life for each of those creatures.")]);
    fight(u, [['Ox', 1]]);
    expect([u.life(0), u.life(1)]).toEqual([38, 37]);
  });
  it('one that attacks or blocks is not tapped for it', () => {
    const text = "~ can't attack or block unless you tap an untapped creature you control not declared as an attacking or blocking creature this combat.";
    const t = table([beast(text), ox('Ox'), ox('Cow')]);
    fight(t, [['Test Beast', 1], ['Ox', 1]], [], (p) => { if (p.body.k === 'chooseObjects') expect(t.names(p.body.from)).toEqual(['Cow']); return undefined; });
    expect([t.life(1), t.sc.find('Cow').status.tapped]).toEqual([34, true]);
    const u = table([ox('Ox', 2)], [beast(text), ox('Cow')]);
    fight(u, [['Ox', 1]], [['Test Beast', 'Ox']]);
    expect([u.life(1), u.sc.find('Cow').status.tapped, there(u)]).toEqual([40, true, ['Cow', 'Test Beast']]);
    const alone = table([beast(text)]);
    expect(() => fight(alone, [['Test Beast', 1]])).toThrow('cannot pay what it costs to attack');
  });
  it('blocking some creatures costs, blocking others does not', () => {
    const law = ench("Nonblue creatures can't block creatures you control unless their controller pays 1 life for each blocking creature they control.");
    const t = table([ox('Ox', 2), law], [beast('Vigilance'), ox('Cow')]);
    fight(t, [['Ox', 1]], [['Test Beast', 'Ox'], ['Cow', 'Ox']]);
    expect([t.life(1), there(t)]).toEqual([38, ['Cow', 'Test Beast', 'Test Law']]);
    const shy = beast("~ can't block creatures with power 3 or greater unless you pay {1}.");
    const u = table([ox('Ox', 2)], [shy]);
    fight(u, [['Ox', 1]], [['Test Beast', 'Ox']]);
    expect([u.asked.filter((p) => p.body.k === 'pay').length, there(u)]).toEqual([0, ['Test Beast']]);
    const v = table([ox('Ox', 3)], [shy, land('One')]);
    fight(v, [['Ox', 1]], [['Test Beast', 'Ox']]);
    expect([v.asked.filter((p) => p.body.k === 'pay').length, there(v)]).toEqual([1, ['One']]);
  });
});
