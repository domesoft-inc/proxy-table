// Annihilator, afflict, bushido, battle cry, training and decayed (CR 702.86, 702.130, 702.45, 702.91,
// 702.149, 702.147), printed and granted, from invented card text.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { advance, mainOf } from './testing/advance.js';
import { blockChoices, countNamed, countersOf, fight, pick, playTable, readCard, readings, written, type PlayTable } from './testing/play.js';
import { basic, type CardSpec } from './testing/scenario.js';

const deck = (): CardSpec[] => Array.from({ length: 8 }, (_x, i) => basic('Forest', 'Spare ' + i));
const beast = (name: string, text: string, pt = '2/2'): CardSpec => readCard(name, 'Creature — Beast', '{G}', text, pt);
const table = (mine: CardSpec[], theirs: CardSpec[] = []): PlayTable => playTable({ battlefield: [mine, theirs], libraries: [deck(), deck()] });
/** How many creatures of a subtype a seat's side of the table has, by what they are and not what they are called. */
const kinds = (t: PlayTable, sub: string): number => t.sc.state.zones.battlefield.filter((id) => chars(t.sc.state, t.sc.lib, id).subtypes.includes(sub)).length;
const size = (t: PlayTable, name: string): string => { const d = chars(t.sc.state, t.sc.lib, t.sc.id(name)); return d.power + '/' + d.toughness; };

describe('annihilator (CR 702.86)', () => {
  it('defending player sacrifices that many permanents of their choice; also when an Aura gives it', () => {
    const t = table([beast('Maw', 'Annihilator 2', '7/7')], [beast('One', ''), beast('Two', ''), beast('Three', '')]);
    fight(t, [['Maw', 1]], [], pick('One', 'Three'));
    expect(['One', 'Two', 'Three'].map((n) => countNamed(t, n))).toStrictEqual([0, 1, 0]);
    const robe = readCard('Robe', 'Artifact — Equipment', '{1}', 'Equipped creature gets +10/+10 and has trample and annihilator 1.\nEquip {0}');
    const u = table([robe, beast('Pup', '')], [beast('One', '')]);
    u.activate(0, 'Robe', chars(u.sc.state, u.sc.lib, u.sc.id('Robe')).abilities.findIndex((a) => a.ir.kind === 'activated'), pick('Pup'));
    fight(u, [['Pup', 1]]);
    expect(countNamed(u, 'One')).toBe(0);
  });
});

it('afflict: life lost only when it is blocked (CR 702.130a)', () => {
  for (const blocked of [true, false]) {
    const t = table([beast('Lash', 'Afflict 3', '1/1')], [beast('Wall', '', '0/4')]);
    const life = t.life(1);
    fight(t, [['Lash', 1]], blocked ? [['Wall', 'Lash']] : []);
    expect(life - t.life(1)).toBe(blocked ? 3 : 1);
  }
});

it('bushido: blocking or blocked, not when unblocked (CR 702.45a)', () => {
  const t = table([beast('Ronin', 'Bushido 2')], [beast('Ox', '', '3/3')]);
  fight(t, [['Ronin', 1]], [['Ox', 'Ronin']]);
  expect([countNamed(t, 'Ronin'), countNamed(t, 'Ox')]).toStrictEqual([1, 0]);
  const u = table([beast('Ox', '', '3/3')], [beast('Ronin', 'Bushido 2')]);
  fight(u, [['Ox', 1]], [['Ronin', 'Ox']]);
  expect([countNamed(u, 'Ronin'), countNamed(u, 'Ox')]).toStrictEqual([1, 0]);
  const v = table([beast('Ronin', 'Bushido 2')]);
  const life = v.life(1);
  fight(v, [['Ronin', 1]]);
  expect(life - v.life(1)).toBe(2);
});

it('battle cry: each other attacker, not itself (CR 702.91a)', () => {
  const t = table([beast('Drum', 'Battle cry', '1/1'), beast('A', '', '1/1'), beast('B', '', '1/1'), beast('Home', '', '1/1')]);
  const life = t.life(1);
  fight(t, [['Drum', 1], ['A', 1], ['B', 1]]);
  expect(life - t.life(1)).toBe(5);
});

describe('training (CR 702.149)', () => {
  it('a counter when a creature with greater power attacks too, once', () => {
    const t = table([beast('Cadet', 'Training', '1/1'), beast('Ox', '', '3/3')]);
    fight(t, [['Cadet', 1], ['Ox', 1]]);
    expect([countersOf(t, 'Cadet'), size(t, 'Cadet')]).toStrictEqual([1, '2/2']);
  });
  it('none alone, nor beside one of the same power, nor for a bigger one that stays home', () => {
    const t = table([beast('Cadet', 'Training', '2/2'), beast('Twin', '', '2/2'), beast('Ox', '', '3/3')]);
    fight(t, [['Cadet', 1], ['Twin', 1]]);
    expect(countersOf(t, 'Cadet')).toBe(0);
  });
  it('given to tokens by another permanent', () => {
    const chief = beast('Chief', 'Creature tokens you control have training.', '4/4');
    const t = playTable({ battlefield: [[chief], []], hands: [[readCard('Call', 'Sorcery', '{G}', 'Create a 1/1 white Soldier creature token.')], []], libraries: [deck(), deck()] });
    t.cast(0, 'Call');
    advance(t, mainOf(0, t.sc.state.turn.number));
    fight(t, [['Soldier', 1], ['Chief', 1]]);
    expect(countersOf(t, 'Soldier')).toBe(1);
  });
});

describe('decayed (CR 702.147)', () => {
  it("can't block, and is sacrificed at end of combat only when it attacked", () => {
    const rot = beast('Rot', 'Decayed');
    expect(blockChoices(table([beast('Ox', '')], [rot, beast('Guard', '')]), [['Ox', 1]])).toStrictEqual({ Guard: ['Ox'] });
    const t = table([rot, beast('Ox', '')]);
    fight(t, [['Ox', 1]]);
    advance(t, (s) => s.turn.step === 'end');
    expect(countNamed(t, 'Rot')).toBe(1);
    const u = table([rot]);
    const life = u.life(1);
    fight(u, [['Rot', 1]]);
    advance(u, (s) => s.turn.step === 'end');
    expect([countNamed(u, 'Rot'), life - u.life(1)]).toStrictEqual([0, 2]);
  });
  it('"if you control no creatures with decayed, create a ... token with decayed"', () => {
    const digger = readCard('Digger', 'Creature — Human', '{B}', 'At the beginning of your end step, if you control no creatures with decayed, create a 2/2 black Zombie creature token with decayed.', '1/1');
    const t = table([digger]);
    advance(t, mainOf(1, t.sc.state.turn.number));
    expect(kinds(t, 'Zombie')).toBe(1);
    advance(t, mainOf(1, t.sc.state.turn.number));
    expect(kinds(t, 'Zombie')).toBe(1);
  });
});

it('a number is needed where the rules have one', () => {
  for (const line of ['Annihilator', 'Bushido', 'Afflict']) expect([line, readings(written('Odd', 'Creature — Beast', '{G}', line, { pt: '1/1' }))]).not.toStrictEqual([line, ['understood']]);
});
