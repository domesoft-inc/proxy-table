// Played from invented text: "another target" (CR 115.3), a commander's ability that works from
// the command zone (CR 113.6, 903), and mana for spells or abilities of the chosen type (CR 106.6).
import type { CostSymbol } from '@proxytable/shared';
import { describe, expect, it } from 'vitest';
import { writeChosen } from './chosen.js';
import { playTable, readings, written, type PlayTable } from './testing/play.js';
import { asCommander } from './testing/scenario.js';

const bear = () => written('Test Bear', 'Creature — Bear', '{1}{G}', '', { pt: '2/2' });
const ogre = () => written('Test Ogre', 'Creature — Ogre', '{2}{R}', '', { pt: '3/3' });

describe('"Target creature you control fights another target creature", read from the text', () => {
  const brawl = () => written('Test Brawl', 'Sorcery', '{1}', 'Target creature you control fights another target creature.');

  it('the same creature twice is refused; two different creatures fight', () => {
    expect(readings(brawl())).toStrictEqual(['understood']);
    const t = playTable({ battlefield: [[bear()], [ogre()]], hands: [[brawl()], []] });
    t.d.act(0, { t: 'cast', obj: t.sc.id('Test Brawl'), face: 'front' });
    const p = t.sc.state.pending?.prompts.find((x) => x.body.k === 'targets');
    expect(p).toBeDefined();
    const twice = { k: 'targets' as const, chosen: [[{ obj: t.sc.id('Test Bear') }], [{ obj: t.sc.id('Test Bear') }]] };
    expect(t.d.refuse(0, { t: 'answer', prompt: p!.id, answer: twice })).toMatch(/another target/);
    t.d.act(0, { t: 'answer', prompt: p!.id, answer: { k: 'targets', chosen: [[{ obj: t.sc.id('Test Bear') }], [{ obj: t.sc.id('Test Ogre') }]] } });
    t.settle();
    expect(t.sc.find('Test Bear').zone).toBe('graveyard');
    expect(t.sc.find('Test Ogre')).toMatchObject({ zone: 'battlefield', damage: 2 });
  });
});

describe('a commander whose text says it works from the command zone', () => {
  const elder = (text: string) => asCommander(written('Test Elder', 'Legendary Creature — Dragon', '{4}', text, { pt: '5/5' }));
  const whelp = () => written('Test Whelp', 'Creature — Dragon', '{2}', '', { pt: '2/2' });
  const words = (mana: readonly CostSymbol[] | undefined): string => (mana ?? []).map((s) => (s.kind === 'generic' ? '{' + s.n + '}' : '{?}')).join('');
  const cost = (t: PlayTable, name: string): string => {
    const from = t.asked.length;
    t.cast(0, name);
    const p = t.asked.slice(from).find((x) => x.body.k === 'pay');
    if (!p || p.body.k !== 'pay') throw new Error('no payment was asked for ' + name);
    return words(p.body.cost.mana);
  };
  const LESS = 'other Dragon spells you cast cost {1} less to cast.';

  it('the cost change applies from the command zone and from the battlefield', () => {
    const both = 'Eminence — As long as ~ is in the command zone or on the battlefield, ' + LESS;
    expect(cost(playTable({ command: [[elder(both)], []], hands: [[whelp()], []] }), 'Test Whelp')).toBe('{1}');
    expect(cost(playTable({ battlefield: [[elder(both)], []], hands: [[whelp()], []] }), 'Test Whelp')).toBe('{1}');
  });

  it('the same card without those words does nothing from the command zone', () => {
    expect(cost(playTable({ command: [[elder('Other Dragon spells you cast cost {1} less to cast.')], []], hands: [[whelp()], []] }), 'Test Whelp')).toBe('{2}');
  });

  it('a trigger with the words triggers while the commander is in the command zone', () => {
    const gain = 'Whenever you cast a Dragon spell, if ~ is in the command zone or on the battlefield, you gain 1 life.';
    const t = playTable({ command: [[elder(gain)], []], hands: [[whelp()], []] });
    const before = t.life(0);
    t.cast(0, 'Test Whelp');
    expect(t.life(0)).toBe(before + 1);
    const plain = playTable({ command: [[elder('Whenever you cast a Dragon spell, you gain 1 life.')], []], hands: [[whelp()], []] });
    const was = plain.life(0);
    plain.cast(0, 'Test Whelp');
    expect(plain.life(0)).toBe(was);
  });
});

describe('mana for a creature spell or an ability of a creature of the chosen type', () => {
  const HAVEN = 'As ~ enters, choose a creature type.\n{T}: Add one mana of any color. Spend this mana only to cast a creature spell of the chosen type or activate an ability of a creature source of the chosen type.';
  const payable = (t: PlayTable, action: object): boolean => {
    const before = t.sc.state;
    t.d.act(0, action as never);
    const p = t.sc.state.pending?.prompts.find((x) => x.body.k === 'pay');
    const ok = p !== undefined && p.body.k === 'pay' && p.body.plan !== null;
    t.sc.state = before;
    return ok;
  };
  const canCast = (t: PlayTable, name: string): boolean => payable(t, { t: 'cast', obj: t.sc.id(name), face: 'front' });
  const canActivate = (t: PlayTable, name: string): boolean => payable(t, { t: 'activate', obj: t.sc.id(name), ability: 0 });

  it('pays for a Dragon creature spell and a Dragon creature\'s ability, and for nothing else', () => {
    const haven = written('Test Haven', 'Land', '', HAVEN);
    expect(readings(haven)).toStrictEqual(['understood', 'understood']);
    const drake = written('Test Drake', 'Creature — Dragon', '{1}', '{1}: You gain 1 life.', { pt: '2/2' });
    const imp = written('Test Imp', 'Creature — Goblin', '{1}', '{1}: You gain 1 life.', { pt: '1/1' });
    const t = playTable({
      pools: ['', ''], battlefield: [[haven, drake, imp], []],
      hands: [[written('Test Dragon', 'Creature — Dragon', '{1}', '', { pt: '4/4' }), written('Test Goblin', 'Creature — Goblin', '{1}', '', { pt: '1/1' }), written('Test Charm', 'Instant', '{1}', 'Draw a card.')], []],
    });
    writeChosen(t.sc.find('Test Haven'), { types: ['Dragon'] });
    expect([canCast(t, 'Test Dragon'), canCast(t, 'Test Goblin'), canCast(t, 'Test Charm')]).toStrictEqual([true, false, false]);
    expect([canActivate(t, 'Test Drake'), canActivate(t, 'Test Imp')]).toStrictEqual([true, false]);
  });
});
