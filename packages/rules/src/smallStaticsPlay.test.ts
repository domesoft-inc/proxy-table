// Small static wordings from invented card text: who can't block whom with the blockers named first (CR
// 509.1b), what a kind of spell costs by its power or its place in the turn (CR 601.2f), a permission or a
// rule while something holds (CR 611.3a), preventing part of damage (CR 615.7).
import { describe, expect, it } from 'vitest';
import { castableElsewhere } from './castWays.js';
import { chars } from './characteristics.js';
import { mayBlock, ruleBoard } from './rules.js';
import { aimAt, playTable, readCard, type PlayTable } from './testing/play.js';
import { basic, type CardSpec } from './testing/scenario.js';
import { compileText } from './text/compile.js';

const beast = (name: string, pt: string, text = '', cost = '{1}{G}') => readCard(name, 'Creature — Beast', cost, text, pt);
const automatic = (text: string): boolean => compileText(text).every((a) => a.conf === 'understood');
const of = (t: PlayTable, name: string) => chars(t.sc.state, t.sc.lib, t.sc.id(name));
const blocks = (t: PlayTable, attacker: string, blocker: string): boolean => mayBlock(t.sc.state, ruleBoard(t.sc.state, t.sc.lib), of(t, attacker), of(t, blocker));

describe('who can\'t block, the blockers named first', () => {
  it('reads the two forms and nothing vaguer', () => {
    for (const text of ["Creatures with power less than ~'s power can't block it.", "Creatures with power 2 or less can't block creatures you control."]) expect([text, automatic(text)]).toStrictEqual([text, true]);
    for (const text of ["Creatures with power less than ~'s toughness can't block it.", "Creatures with grim faces can't block it."]) expect([text, automatic(text)]).toStrictEqual([text, false]);
  });
  it('power less than the source\'s own, for it and for your other creatures', () => {
    const t = playTable({ battlefield: [[beast('Lord', '3/3', "Creatures with power less than ~'s power can't block creatures you control."), beast('Pup', '1/1')], [beast('Two', '2/2'), beast('Three', '3/3')]] });
    expect([blocks(t, 'Pup', 'Two'), blocks(t, 'Pup', 'Three'), blocks(t, 'Lord', 'Two')]).toStrictEqual([false, true, false]);
    const u = playTable({ battlefield: [[beast('Sly', '3/3', "Creatures with power less than ~'s power can't block it."), beast('Pup', '1/1')], [beast('Two', '2/2'), beast('Three', '3/3')]] });
    expect([blocks(u, 'Sly', 'Two'), blocks(u, 'Sly', 'Three'), blocks(u, 'Pup', 'Two')]).toStrictEqual([false, true, true]);
  });
  it('creatures without flying or reach', () => {
    const t = playTable({ battlefield: [[beast('Lord', '2/2', "Creatures your opponents control without flying or reach can't block creatures with power 2 or less."), beast('Big', '5/5')], [beast('Plain', '4/4'), beast('Spider', '4/4', 'Reach'), beast('Bird', '1/1', 'Flying')]] });
    expect(['Plain', 'Spider', 'Bird'].map((b) => blocks(t, 'Lord', b))).toStrictEqual([false, true, true]);
    expect(blocks(t, 'Big', 'Plain')).toBe(true);
  });
});

describe('what spells cost', () => {
  const untapped = (t: PlayTable): number => t.sc.state.zones.battlefield.filter((id) => !t.sc.state.objects[id]?.status.tapped && chars(t.sc.state, t.sc.lib, id).types.includes('land')).length;
  const lands = (n: number): CardSpec[] => Array.from({ length: n }, (_x, i) => basic('Forest', 'F' + i));
  it('by the power of the creature', () => {
    const t = playTable({ pools: ['', ''], hands: [[beast('Large', '4/4', '', '{3}{G}'), beast('Little', '3/3', '', '{3}{G}')], []], battlefield: [[beast('Lord', '2/2', 'Creature spells you cast with power 4 or greater cost {2} less to cast.'), ...lands(6)], []] });
    t.cast(0, 'Large');
    expect(untapped(t)).toBe(4);
    t.cast(0, 'Little');
    expect(untapped(t)).toBe(0);
  });
  it('the second spell of the turn only', () => {
    const t = playTable({ pools: ['', ''], hands: [[beast('A', '1/1', '', '{2}{G}'), beast('B', '1/1', '', '{2}{G}'), beast('C', '1/1', '', '{2}{G}')], []], battlefield: [[beast('Lord', '2/2', 'The second spell you cast each turn costs {2} less to cast.'), ...lands(7)], []] });
    const left = ['A', 'B', 'C'].map((n) => { t.cast(0, n); return untapped(t); });
    expect(left).toStrictEqual([4, 3, 0]);
  });
});

it('casting from the top of the library only while it is attached (CR 611.3a)', () => {
  const lens = readCard('Lens', 'Artifact — Equipment', '{1}', 'You may look at the top card of your library any time.\nAs long as ~ is attached to a creature, you may cast creature spells from the top of your library.\nEquip {0}');
  const t = playTable({ battlefield: [[lens, beast('Bearer', '1/1')], []], libraries: [[beast('Top', '1/1')], []] });
  expect(castableElsewhere(t.sc.state, t.sc.lib, 0)).toHaveLength(0);
  t.activate(0, 'Lens', chars(t.sc.state, t.sc.lib, t.sc.id('Lens')).abilities.findIndex((a) => a.ir.kind === 'activated'), aimAt(['Bearer']));
  expect(t.sc.find('Lens').attachedTo).toStrictEqual({ obj: t.sc.id('Bearer') });
  expect(castableElsewhere(t.sc.state, t.sc.lib, 0)).toHaveLength(1);
});

it('prevents 1 of the damage each time, from an opponent\'s source only (CR 615.7)', () => {
  const herb = readCard('Herb', 'Artifact', '{1}', 'If a source an opponent controls would deal damage to you, prevent 1 of that damage.');
  const zap = readCard('Zap', 'Instant', '{R}', 'Zap deals 3 damage to each player.');
  const t = playTable({ pools: ['R', ''], hands: [[zap], []], battlefield: [[herb], []] });
  const life = t.life(0);
  t.cast(0, 'Zap');
  expect(life - t.life(0)).toBe(3);
  const u = playTable({ pools: ['', 'R'], turn: { active: 1, priority: 1 }, hands: [[], [readCard('Bolt', 'Instant', '{R}', 'Bolt deals 3 damage to each player.')]], battlefield: [[herb], []] });
  u.cast(1, 'Bolt');
  expect([life - u.life(0), life - u.life(1)]).toStrictEqual([2, 3]);
});
