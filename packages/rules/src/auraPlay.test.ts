// Auras cast on other players' creatures: who the creature may not attack, goad (CR 701.15),
// "enchanted by an Aura you control" and Role tokens (CR 111.10, 704.5y), read from invented
// card text and played through engine.apply.
import { describe, expect, it } from 'vitest';
import { chars, controllerOf } from './characteristics.js';
import { attackOptions } from './combat.js';
import type { Target } from './state.js';
import { aimAt, playTable, written, type PlayTable, readCard } from './testing/play.js';
import { basic, placed } from './testing/scenario.js';

const bear = (name: string) => written(name, 'Creature — Bear', '{1}{G}', '', { pt: '2/2' });
const walker = (name: string) => placed(written(name, 'Legendary Planeswalker — Tester', '{2}', '', { loyalty: '3' }), { counters: { loyalty: 3 } });
const plains = (tag: string) => [1, 2].map((i) => basic('Plains', tag + ' Plains ' + i));
const aura = (name: string, text: string) => readCard(name, 'Enchantment — Aura', '{1}{W}', 'Enchant creature\n' + text);
const libraries = (n: number) => Array.from({ length: n }, (_, s) => Array.from({ length: 8 }, (_, i) => basic('Forest', 'Spare ' + s + '-' + i)));

/** What a creature of the active seat may attack: 'P1' for a player, a name for a permanent. */
const mayAttack = (t: PlayTable, name: string): string[] => {
  const found = attackOptions(t.sc.state, t.sc.lib).find((o) => o.id === t.sc.id(name));
  return (found?.targets ?? []).map((x: Target) => ('player' in x ? 'P' + x.player : t.names([x.obj])[0] as string)).sort();
};
/** Plays on until the given seat is asked for attackers. */
const toAttack = (t: PlayTable, seat: number) => {
  t.d.run((s) => s.turn.active === seat && s.pending?.prompts[0]?.body.k === 'attackers');
  const p = t.sc.state.pending?.prompts[0];
  if (p?.body.k !== 'attackers') throw new Error('no attackers prompt');
  return p.body;
};
const toNextTurn = (t: PlayTable, seat: number) => toAttack(t, seat);
const role = (t: PlayTable): string[] => t.sc.state.zones.battlefield
  .map((id) => chars(t.sc.state, t.sc.lib, id)).filter((d) => d.subtypes.includes('Role')).map((d) => d.name);

describe("can't attack you or planeswalkers you control (CR 508.1c)", () => {
  const vow = () => aura('Test Vow', "Enchanted creature gets +2/+2, has vigilance, and can't attack you or planeswalkers you control.");

  it("on an opponent's creature: they keep it, it gets the rest, and may attack only the others", () => {
    const t = playTable({ players: 3, libraries: libraries(3), hands: [[vow()], [], []], battlefield: [[walker('My Walker')], [bear('Their Bear'), bear('Free Bear')], [walker('Third Walker')]] });
    t.cast(0, 'Test Vow', aimAt(['Their Bear']));
    const d = chars(t.sc.state, t.sc.lib, t.sc.id('Their Bear'));
    expect([d.power, d.toughness, d.keywords]).toStrictEqual([4, 4, ['vigilance']]);
    expect(controllerOf(t.sc.state, t.sc.lib, t.sc.find('Their Bear'))).toBe(1);
    expect(controllerOf(t.sc.state, t.sc.lib, t.sc.find('Test Vow'))).toBe(0);
    toNextTurn(t, 1);
    expect(mayAttack(t, 'Their Bear')).toStrictEqual(['P2', 'Third Walker']);
    expect(mayAttack(t, 'Free Bear')).toStrictEqual(['My Walker', 'P0', 'P2', 'Third Walker']);
  });

  it("\"can't attack you\" alone leaves your planeswalkers open", () => {
    const t = playTable({ libraries: libraries(2), hands: [[aura('Test Truce', "Enchanted creature can't attack you.")], []], battlefield: [[walker('My Walker')], [bear('Their Bear')]] });
    t.cast(0, 'Test Truce', aimAt(['Their Bear']));
    t.d.run((s) => s.turn.active === 1 && s.turn.step === 'main1');
    expect(mayAttack(t, 'Their Bear')).toStrictEqual(['My Walker']);
  });

  it('"each creature that\'s enchanted by an Aura you control": not one under another player\'s Aura, and the drain counts yours', () => {
    const queen = readCard('Test Queen', 'Legendary Creature — Human Warlock', '{1}{W}{B}',
      "Each creature that's enchanted by an Aura you control can't attack you or planeswalkers you control.\nAt the beginning of your end step, each opponent loses X life and you gain X life, where X is the number of Auras you control.", '2/4');
    const charm = () => aura('Test Charm', 'Enchanted creature gets +1/+1.');
    const theirs = aura('Other Charm', 'Enchanted creature gets +1/+1.');
    const t = playTable({
      players: 3, libraries: libraries(3), hands: [[charm()], [theirs], []],
      battlefield: [[queen], [bear('Their Bear'), bear('Free Bear'), ...plains('Their')], []],
    });
    t.cast(0, 'Test Charm', aimAt(['Their Bear']));
    t.d.run((s) => s.turn.active === 1 && s.turn.step === 'main1');
    expect([t.life(0), t.life(1), t.life(2)]).toStrictEqual([41, 39, 39]);
    t.cast(1, 'Other Charm', aimAt(['Free Bear']));
    expect(mayAttack(t, 'Their Bear')).toStrictEqual(['P2']);
    expect(mayAttack(t, 'Free Bear')).toStrictEqual(['P0', 'P2']);
  });
});

describe('goad from an Aura (CR 701.15)', () => {
  const goading = () => aura('Test Taunt', 'Enchanted creature gets +1/+0 and is goaded.');

  it('it must attack, and attacks a player other than you when it can', () => {
    const t = playTable({ players: 3, libraries: libraries(3), hands: [[goading()], [], []], battlefield: [[walker('My Walker')], [bear('Their Bear')], []] });
    t.cast(0, 'Test Taunt', aimAt(['Their Bear']));
    const body = toAttack(t, 1);
    expect(body.must).toStrictEqual([t.sc.id('Their Bear')]);
    expect(mayAttack(t, 'Their Bear')).toStrictEqual(['P2']);
  });

  it('with nobody else to attack it attacks you all the same', () => {
    const t = playTable({ libraries: libraries(2), hands: [[goading()], []], battlefield: [[walker('My Walker')], [bear('Their Bear')]] });
    t.cast(0, 'Test Taunt', aimAt(['Their Bear']));
    expect(toAttack(t, 1).must).toStrictEqual([t.sc.id('Their Bear')]);
    expect(mayAttack(t, 'Their Bear')).toStrictEqual(['My Walker', 'P0']);
  });

  it('"attacks each combat if able and can\'t attack you": the restriction wins over the requirement', () => {
    const t = playTable({ players: 3, libraries: libraries(3), hands: [[aura('Test Geas', "Enchanted creature attacks each combat if able and can't attack you.")], [], []], battlefield: [[], [bear('Their Bear')], []] });
    t.cast(0, 'Test Geas', aimAt(['Their Bear']));
    expect(toAttack(t, 1).must).toStrictEqual([t.sc.id('Their Bear')]);
    expect(mayAttack(t, 'Their Bear')).toStrictEqual(['P2']);
  });

  it('a goad instruction keeps the creature off its goader too', () => {
    const jeer = readCard('Test Jeer', 'Sorcery', '{R}', 'Goad target creature.');
    const t = playTable({ players: 3, libraries: libraries(3), hands: [[jeer], [], []], battlefield: [[], [bear('Their Bear')], []] });
    t.cast(0, 'Test Jeer', aimAt(['Their Bear']));
    expect(toAttack(t, 1).must).toStrictEqual([t.sc.id('Their Bear')]);
    expect(mayAttack(t, 'Their Bear')).toStrictEqual(['P2']);
  });
});

describe('Role tokens (CR 111.10, 704.5y)', () => {
  const giver = (name: string, which: string) => readCard(name, 'Sorcery', '{1}{W}', 'Create a ' + which + ' Role token attached to target creature.');
  const size = (t: PlayTable, name: string) => {
    const d = chars(t.sc.state, t.sc.lib, t.sc.id(name));
    return [d.power, d.toughness, d.keywords];
  };

  it("a Monster Role on an opponent's creature is yours: +1/+1 and trample", () => {
    const t = playTable({ hands: [[giver('Test Gift', 'Monster')], []], battlefield: [[], [bear('Their Bear')]] });
    t.cast(0, 'Test Gift', aimAt(['Their Bear']));
    expect(role(t)).toStrictEqual(['Monster Role']);
    expect(size(t, 'Their Bear')).toStrictEqual([3, 3, ['trample']]);
    expect(controllerOf(t.sc.state, t.sc.lib, t.sc.find('Monster Role'))).toBe(0);
  });

  it('a newer Role of the same player replaces the older; another player\'s stays (CR 704.5y)', () => {
    const t = playTable({ libraries: libraries(2), hands: [[giver('Test Gift', 'Monster'), giver('Test Second', 'Royal')], [giver('Test Third', 'Cursed')]], battlefield: [[bear('My Bear'), ...plains('My')], plains('Their')] });
    t.cast(0, 'Test Gift', aimAt(['My Bear']));
    t.d.run((s) => s.turn.active === 1 && s.turn.step === 'main1');
    t.cast(1, 'Test Third', aimAt(['My Bear']));
    expect(role(t).sort()).toStrictEqual(['Cursed Role', 'Monster Role']);
    expect(size(t, 'My Bear')).toStrictEqual([2, 2, ['trample']]);
    t.d.run((s) => s.turn.active === 0 && s.turn.step === 'main1' && s.turn.number > 2);
    t.cast(0, 'Test Second', aimAt(['My Bear']));
    expect(role(t).sort()).toStrictEqual(['Cursed Role', 'Royal Role']);
    expect(size(t, 'My Bear')).toStrictEqual([2, 2, ['ward']]);
  });

  it('Virtuous counts your enchantments; Wicked drains when it goes', () => {
    const t = playTable({ pools: ['WWWWWWWW', ''], hands: [[giver('Test Gift', 'Virtuous'), giver('Test Second', 'Wicked'), giver('Test Third', 'Sorcerer')], []], battlefield: [[bear('My Bear')], []] });
    t.cast(0, 'Test Gift', aimAt(['My Bear']));
    expect(size(t, 'My Bear')).toStrictEqual([3, 3, []]);
    t.cast(0, 'Test Second', aimAt(['My Bear']));
    expect(size(t, 'My Bear')).toStrictEqual([3, 3, []]);
    expect(t.life(1)).toBe(40);
    t.cast(0, 'Test Third', aimAt(['My Bear']));
    expect(role(t)).toStrictEqual(['Sorcerer Role']);
    expect(t.life(1)).toBe(39);
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('My Bear')).abilities.map((a) => a.ir.kind)).toContain('triggered');
  });

  it('a Young Hero Role grows a small creature when it attacks', () => {
    const t = playTable({ libraries: libraries(2), hands: [[giver('Test Gift', 'Young Hero')], []], battlefield: [[bear('My Bear')], []] });
    t.cast(0, 'Test Gift', aimAt(['My Bear']));
    toAttack(t, 0);
    const p = t.sc.state.pending?.prompts[0];
    t.d.act(0, { t: 'answer', prompt: p?.id as string, answer: { k: 'attackers', attacks: [{ id: t.sc.id('My Bear'), target: { player: 1 } }] } });
    t.settle();
    expect(size(t, 'My Bear')).toStrictEqual([3, 3, []]);
  });
});
