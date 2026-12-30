// Trigger events and descriptions read since magecraft: "cast or copy" (CR 707.10), "create a token"
// (111.2), "commit a crime" (700.13), "your first noncreature spell each turn" (603.2h), historic
// (700.6), modified (700.9), goaded (701.15), and the reflexive "Sacrifice it. When you do" (603.12).
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { advance } from './testing/advance.js';
import { asCommander, basic, type CardSpec } from './testing/scenario.js';
import { aimAt, both, countNamed, fight, pick, playTable, readCard, say, type PlayTable } from './testing/play.js';

const deck = (n = 12): CardSpec[] => Array.from({ length: n }, (_x, i) => basic('Forest', 'Spare Forest ' + i));
const gains = (t: PlayTable, act: () => unknown, seat = 0): number => { const was = t.life(seat); act(); return t.life(seat) - was; };
const cheer = (when: string): CardSpec => readCard('Test Cheer', 'Enchantment', '{W}', when + ', you gain 1 life.');
const bolt = (n = 'Test Spark'): CardSpec => readCard(n, 'Instant', '{R}', '~ deals 1 damage to any target.');
const cub = (n = 'Test Cub', extra = ''): CardSpec => readCard(n, 'Creature — Bear', '{G}', extra, '2/2');
const keywordsOf = (t: PlayTable, name: string): readonly string[] => chars(t.sc.state, t.sc.lib, t.sc.id(name)).keywords;

const drain = readCard('Test Drain', 'Instant', '{B}', 'Each opponent loses 1 life.');

describe('cast or copy', () => {
  it('triggers for the spell and again for the copy, not for a creature spell', () => {
    const twin = readCard('Test Twin', 'Instant', '{U}', 'Copy target instant or sorcery spell. You may choose new targets for the copy.');
    const t = playTable({ battlefield: [[cheer('Magecraft — Whenever you cast or copy an instant or sorcery spell')], []], hands: [[drain, twin, cub()], []] });
    expect(gains(t, () => t.cast(0, 'Test Cub'))).toBe(0);
    t.put(0, 'Test Drain');
    // One for the drain, one for the twin, one for the copy.
    expect(gains(t, () => t.cast(0, 'Test Twin', aimAt(['Test Drain'])))).toBe(3);
  });
  it('"cast" alone does not see the copy', () => {
    const twin = readCard('Test Twin', 'Instant', '{U}', 'Copy target instant or sorcery spell. You may choose new targets for the copy.');
    const t = playTable({ battlefield: [[cheer('Whenever you cast an instant or sorcery spell')], []], hands: [[drain, twin], []] });
    t.put(0, 'Test Drain');
    expect(gains(t, () => t.cast(0, 'Test Twin', aimAt(['Test Drain'])))).toBe(2);
  });
});

describe('create a token', () => {
  const herd = (text: string): CardSpec => readCard('Test Herd', 'Sorcery', '{G}', text);
  it('one or more is one trigger, "a token" one each, and an opponent or another kind none', () => {
    const run = (when: string, text: string, seat: 0 | 1 = 0): number => {
      const t = playTable({ hands: seat === 0 ? [[herd(text)], []] : [[], [herd(text)]], ...(seat === 0 ? { battlefield: [[cheer(when)], []] } : { battlefield: [[], [cheer(when)]] }) });
      return gains(t, () => t.cast(seat, 'Test Herd'), seat);
    };
    const two = 'Create two 1/1 green Squirrel creature tokens.';
    expect(run('Whenever you create one or more creature tokens', two)).toBe(1);
    expect(run('Whenever you create a token', two)).toBe(2);
    expect(run('Whenever you create one or more creature tokens', 'Create a Treasure token.')).toBe(0);
    expect(run('Whenever an opponent creates a token', two)).toBe(0);
  });
});

describe('commit a crime', () => {
  it('an opponent, what one controls or a card in their graveyard; never what is your own', () => {
    const bury = readCard('Test Bury', 'Instant', '{B}', 'Exile target card from a graveyard.');
    const t = playTable({
      battlefield: [[cheer('Whenever you commit a crime'), cub('Own Cub')], [cub('Their Cub')]],
      hands: [[bolt('Spark One'), bolt('Spark Two'), bolt('Spark Three'), bury], []],
      graveyards: [[], [cub('Dead Cub')]],
    });
    expect(gains(t, () => t.cast(0, 'Spark One', aimAt([1])))).toBe(1);
    expect(gains(t, () => t.cast(0, 'Spark Two', aimAt(['Own Cub'])))).toBe(0);
    expect(gains(t, () => t.cast(0, 'Spark Three', aimAt(['Their Cub'])))).toBe(1);
    expect(gains(t, () => t.cast(0, 'Test Bury', aimAt(['Dead Cub'])))).toBe(1);
  });
  it('two such targets are one crime', () => {
    const both2 = readCard('Test Fork', 'Instant', '{R}', 'Destroy two target creatures.');
    const t = playTable({ battlefield: [[cheer('Whenever you commit a crime')], [cub('Their Cub'), cub('Other Cub')]], hands: [[both2], []] });
    expect(gains(t, () => t.cast(0, 'Test Fork', aimAt(['Other Cub', 'Their Cub'])))).toBe(1);
  });
});

describe('the first spell of a kind each turn', () => {
  it('counts only spells of the kind', () => {
    const t = playTable({ battlefield: [[cheer('Whenever you cast your first noncreature spell each turn')], []], hands: [[cub(), bolt('Spark One'), bolt('Spark Two')], []] });
    expect(gains(t, () => t.cast(0, 'Test Cub'))).toBe(0);
    expect(gains(t, () => t.cast(0, 'Spark One', aimAt([1])))).toBe(1);
    expect(gains(t, () => t.cast(0, 'Spark Two', aimAt([1])))).toBe(0);
  });
  it('a spell cast before the enchantment came still counts', () => {
    const t = playTable({ hands: [[cheer('Whenever you cast your first noncreature spell each turn'), bolt('Spark One')], []] });
    t.cast(0, 'Test Cheer');
    expect(gains(t, () => t.cast(0, 'Spark One', aimAt([1])))).toBe(0);
  });
  it('with {X} in its mana cost', () => {
    const blaze = readCard('Test Blaze', 'Sorcery', '{X}{R}', '~ deals X damage to any target.');
    const t = playTable({ battlefield: [[cheer('Whenever you cast your first spell with {X} in its mana cost each turn')], []], hands: [[bolt(), blaze], []] });
    expect(gains(t, () => t.cast(0, 'Test Spark', aimAt([1])))).toBe(0);
    expect(gains(t, () => t.cast(0, 'Test Blaze', aimAt([1])))).toBe(1);
  });
});

describe('historic, modified, goaded', () => {
  it('historic: artifact, legendary or Saga', () => {
    const t = playTable({ battlefield: [[cheer('Whenever you cast a historic spell')], []], hands: [[cub(), readCard('Test Cog', 'Artifact', '{1}', ''), readCard('Test Queen', 'Legendary Creature — Elf', '{G}', '', '1/1')], []] });
    expect(gains(t, () => t.cast(0, 'Test Cub'))).toBe(0);
    expect(gains(t, () => t.cast(0, 'Test Cog'))).toBe(1);
    expect(gains(t, () => t.cast(0, 'Test Queen'))).toBe(1);
  });
  it('modified: a counter, an Equipment, or an Aura of its controller, but not an Aura of somebody else', () => {
    const lead = readCard('Test Lead', 'Creature — Elf', '{G}', 'Other modified creatures you control have trample.', '1/1');
    const aura = (n: string): CardSpec => readCard(n, 'Enchantment — Aura', '{W}', 'Enchant creature\nEnchanted creature gets +0/+1.');
    const t = playTable({ battlefield: [[lead, cub('Grown Cub'), cub('Own Cub'), cub('Cursed Cub'), cub('Plain Cub')], []], hands: [[aura('Test Gift'), readCard('Test Snack', 'Instant', '{G}', 'Put a +1/+1 counter on target creature.')], [aura('Test Curse')]] });
    t.cast(0, 'Test Snack', aimAt(['Grown Cub']));
    t.cast(0, 'Test Gift', aimAt(['Own Cub']));
    t.sc.find('Test Curse');
    t.sc.state.turn.active = 1;
    t.sc.state.turn.priority = 1;
    t.cast(1, 'Test Curse', aimAt(['Cursed Cub']));
    expect(['Grown Cub', 'Own Cub', 'Cursed Cub', 'Plain Cub'].map((n) => keywordsOf(t, n).includes('trample'))).toStrictEqual([true, true, false, false]);
  });
  it('goaded: only while it is', () => {
    const t = playTable({ players: 3, battlefield: [[cheer('Whenever a goaded creature attacks'), cub('Own Cub')], [cub('Their Cub')], []], hands: [[readCard('Test Taunt', 'Sorcery', '{R}', 'Goad target creature.')], [], []] });
    t.cast(0, 'Test Taunt', aimAt(['Own Cub']));
    expect(gains(t, () => fight(t, [['Own Cub', 1]]))).toBe(1);
    const u = playTable({ battlefield: [[cheer('Whenever a goaded creature attacks'), cub('Own Cub')], []] });
    expect(gains(u, () => fight(u, [['Own Cub', 1]]))).toBe(0);
  });
});

describe('your commander', () => {
  it('attacking with it, and not with another creature', () => {
    const chief = asCommander(cub('Test Chief'));
    const run = (name: string): number => {
      const t = playTable({ battlefield: [[cheer('Whenever you attack with your commander'), chief, cub('Own Cub')], []] });
      return gains(t, () => fight(t, [[name, 1]]));
    };
    expect([run('Test Chief'), run('Own Cub')]).toStrictEqual([1, 0]);
  });
});

describe('Sacrifice it. When you do', () => {
  const search = 'search your library for a basic Mountain, Forest, or Plains card, put it onto the battlefield tapped, then shuffle and you gain 1 life.';
  it('the land goes, the found land comes tapped', () => {
    const t = playTable({ hands: [[readCard('Test Crossing', 'Land', '', 'When ~ enters, sacrifice it. When you do, ' + search)], []], libraries: [[basic('Island', 'Test Island'), ...deck(3)], []] });
    const got = gains(t, () => { t.d.act(0, { t: 'playLand', obj: t.sc.id('Test Crossing'), face: 'front' }); t.settle(both(say(true), pick('Spare Forest 1'))); });
    expect([got, t.sc.find('Test Crossing').zone, t.sc.find('Spare Forest 1').zone, t.sc.find('Spare Forest 1').status.tapped]).toStrictEqual([1, 'graveyard', 'battlefield', true]);
  });
  it('nothing to sacrifice, nothing follows', () => {
    const rite = readCard('Test Rite', 'Sorcery', '{B}', 'Sacrifice a creature. When you do, you gain 3 life.');
    const t = playTable({ hands: [[rite], []] });
    expect(gains(t, () => t.cast(0, 'Test Rite'))).toBe(0);
    const u = playTable({ hands: [[rite], []], battlefield: [[cub()], []] });
    expect(gains(u, () => u.cast(0, 'Test Rite', pick('Test Cub')))).toBe(3);
    expect(countNamed(u, 'Test Cub')).toBe(0);
  });
});

describe('enters tapped unless your opponents control', () => {
  const lands = (seat: string, n: number): CardSpec[] => Array.from({ length: n }, (_x, i) => basic('Swamp', seat + ' Swamp ' + i));
  const tapped = (text: string, one: number, two: number): boolean => {
    const t = playTable({ players: 3, hands: [[readCard('Test Harbor', 'Land', '', text + '\n{T}: Add {G}.')], [], []], battlefield: [lands('Own', 9), lands('A', one), lands('B', two)] });
    t.d.act(0, { t: 'playLand', obj: t.sc.id('Test Harbor'), face: 'front' });
    return t.sc.find('Test Harbor').status.tapped;
  };
  it('counts the lands of all opponents together', () => {
    const text = '~ enters tapped unless your opponents control eight or more lands.';
    expect([tapped(text, 4, 4), tapped(text, 4, 3)]).toStrictEqual([false, true]);
  });
  it('"an opponent controls" is one of them alone', () => {
    const text = '~ enters tapped unless an opponent controls two or more lands.';
    expect([tapped(text, 2, 0), tapped(text, 1, 1)]).toStrictEqual([false, true]);
  });
});

describe("during each other player's untap step", () => {
  const rod = (n: string): CardSpec => readCard(n, 'Artifact', '{1}', '{T}: You gain 1 life.');
  const run = (field: CardSpec[]): boolean[] => {
    const t = playTable({ battlefield: [[...field, rod('Test Rod'), cub('Own Cub')], [rod('Their Rod')]], libraries: [deck(), deck()] });
    for (const n of ['Test Rod', 'Own Cub', 'Their Rod']) t.sc.find(n).status.tapped = true;
    advance(t, (s) => s.turn.active === 1 && s.turn.step === 'draw');
    return ['Test Rod', 'Own Cub', 'Their Rod'].map((n) => t.sc.find(n).status.tapped);
  };
  it('what it names untaps in the turn of another player, and nothing else of yours', () => {
    expect(run([readCard('Test Spring', 'Enchantment', '{G}', "Untap all artifacts you control during each other player's untap step.")])).toStrictEqual([false, true, false]);
    expect(run([])).toStrictEqual([true, true, false]);
  });
  it('"doesn\'t untap during your untap step" says nothing of that step', () => {
    const t = playTable({
      battlefield: [[readCard('Test Spring', 'Enchantment', '{G}', "Untap all artifacts you control during each other player's untap step."), readCard('Test Anvil', 'Artifact', '{1}', "~ doesn't untap during your untap step.")], []],
      libraries: [deck(), deck()],
    });
    t.sc.find('Test Anvil').status.tapped = true;
    advance(t, (s) => s.turn.active === 1 && s.turn.step === 'draw');
    expect(t.sc.find('Test Anvil').status.tapped).toBe(false);
    t.sc.find('Test Anvil').status.tapped = true;
    advance(t, (s) => s.turn.active === 0 && s.turn.step === 'draw');
    expect(t.sc.find('Test Anvil').status.tapped).toBe(true);
  });
});

describe('the "legend rule"', () => {
  const queen = (): CardSpec => readCard('Test Queen', 'Legendary Creature — Elf', '{G}', '', '1/1');
  const orb = (): CardSpec => readCard('Test Orb', 'Legendary Artifact', '{1}', '');
  const left = (field: CardSpec[], twin: () => CardSpec, name: string): number => {
    const t = playTable({ battlefield: [[...field, twin()], []], hands: [[twin()], []] });
    const held = t.hand(0)[0]!;
    t.d.act(0, { t: 'cast', obj: held, face: 'front' });
    t.settle((p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: [p.body.from[0]!] } : undefined));
    return countNamed(t, name);
  };
  it('does not apply to creatures under the ability, and does to anything else', () => {
    const mirror = readCard('Test Mirror', 'Enchantment', '{W}', 'The "legend rule" doesn\'t apply to creatures you control.');
    expect([left([mirror], queen, 'Test Queen'), left([], queen, 'Test Queen'), left([mirror], orb, 'Test Orb')]).toStrictEqual([2, 1, 1]);
  });
});

describe('colors among permanents, differently named lands', () => {
  it('each colour, and each name, once', () => {
    const t = playTable({
      battlefield: [[cub(), cub('Second Cub'), readCard('Test Moth', 'Creature — Insect', '{W}{U}', '', '1/1'), readCard('Test Cog', 'Artifact', '{1}', ''), basic('Forest', 'Forest'), basic('Forest', 'Forest'), basic('Island', 'Island')], [readCard('Their Imp', 'Creature — Imp', '{B}', '', '1/1')]],
      hands: [[readCard('Test Hue', 'Sorcery', '{G}', 'You gain X life, where X is the number of colors among permanents you control.'), readCard('Test Map', 'Sorcery', '{G}', 'You gain life equal to the number of differently named lands you control.')], []],
    });
    expect([gains(t, () => t.cast(0, 'Test Hue')), gains(t, () => t.cast(0, 'Test Map'))]).toStrictEqual([3, 2]);
  });
});
