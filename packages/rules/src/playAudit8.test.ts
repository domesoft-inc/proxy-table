// Readings that played as if right and were not, found by playing what real cards print, each with
// invented cards: the eighth list of the audit by play.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { advance, mainOf } from './testing/advance.js';
import { aimAt, both, fight, pick, playTable, readCard, say, type Chooser, type PlayTable } from './testing/play.js';
import { artifact, basic, creature, placed, token, type CardSpec } from './testing/scenario.js';

const ox = (name = 'Test Ox', p = 2, t = 2): CardSpec => creature(name, '{1}', p, t);
const being = (name: string, type: string, pt: string, text = '', cost = '{1}'): CardSpec => readCard(name, 'Creature — ' + type, cost, text, pt);
const thing = (name: string, type: string, text: string, cost = '{1}'): CardSpec => readCard(name, type, cost, text);
const spell = (name: string, text: string): CardSpec => readCard(name, 'Instant', '{0}', text);
const lands = (n: number): CardSpec[][] => Array.from({ length: n }, () => Array.from({ length: 8 }, () => basic('Plains')));
const board = (t: PlayTable): string[] => t.names(t.sc.state.zones.battlefield);
const yard = (t: PlayTable, seat: number): string[] => t.names(t.sc.state.zones.graveyard[seat] ?? []);
const exiled = (t: PlayTable): string[] => t.names(t.sc.state.zones.exile);
/** A library from its top card down. */
const library = (t: PlayTable, seat: number): string[] => t.names([...(t.sc.state.zones.library[seat] ?? [])].reverse());
const questions = (t: PlayTable): string[] => t.asked.flatMap((p) => (p.body.k === 'yesNo' ? [p.body.text] : []));
const choices = (t: PlayTable): string[] => t.asked.flatMap((p) => (p.body.k === 'chooseObjects' ? [p.body.text] : []));
const abilityOf = (t: PlayTable, name: string, words: string): number => chars(t.sc.state, t.sc.lib, t.sc.id(name)).abilities.findIndex((a) => a.ir.kind === 'activated' && a.ir.span.text.includes(words));
const doom = spell('Test Doom', 'Destroy target permanent.');

describe('-1/-1 counters from wither and infect are put on by the player who controls the source (CR 120.3d)', () => {
  const clerk = being('Test Clerk', 'Cleric', '2/1', 'At the beginning of each end step, if you put a counter on a creature this turn, investigate.');
  const bout = (own: CardSpec[], theirs: CardSpec[], attack: string, block: string): PlayTable => {
    const t = playTable({ libraries: lands(2), battlefield: [own, theirs] });
    fight(t, [[attack, 1]], [[block, attack]]);
    advance(t, mainOf(1, 3));
    return t;
  };
  for (const kw of ['Wither', 'Infect']) {
    it('"if you put a counter on a creature this turn" sees it: ' + kw, () => {
      expect(board(bout([clerk, being('Test Imp', 'Imp', '1/1', kw)], [ox('Test Wall', 0, 5)], 'Test Imp', 'Test Wall'))).toContain('Clue');
    });
  }
  it('not when the source is an opponent\'s, and not for damage of the common kind', () => {
    expect(board(bout([clerk, ox('Test Ox', 1, 5)], [being('Test Imp', 'Imp', '0/5', 'Wither\nTest Imp gets +1/+0.')], 'Test Ox', 'Test Imp'))).not.toContain('Clue');
    expect(board(bout([clerk, ox('Test Ox', 1, 5)], [ox('Test Wall', 0, 5)], 'Test Ox', 'Test Wall'))).not.toContain('Clue');
  });
  it('"whenever you put one or more counters on a creature" triggers', () => {
    const guard = being('Test Guard', 'Artificer', '2/3', 'Whenever you put one or more counters on a creature, you gain 1 life.');
    const t = playTable({ libraries: lands(2), battlefield: [[guard, being('Test Imp', 'Imp', '2/2', 'Wither')], [ox('Test Wall', 0, 5)]] });
    fight(t, [['Test Imp', 1]], [['Test Wall', 'Test Imp']]);
    expect([t.life(0), t.sc.find('Test Wall').counters]).toStrictEqual([41, { '-1/-1': 2 }]);
  });
});

describe('"when ~ dies, ... another target card from your graveyard" is another than the card ~ became (CR 400.7)', () => {
  const knight = (text: string): CardSpec => being('Test Knight', 'Knight', '5/6', text);
  const returns = 'When ~ dies, you may exile it. If you do, put another target card from your graveyard on top of your library.';
  const die = (graves: CardSpec[], text = returns, choose: Chooser = () => undefined): PlayTable => {
    const t = playTable({ libraries: lands(2), hands: [[], [doom]], graveyards: [graves, []], battlefield: [[knight(text)], []], turn: { active: 1 } });
    t.cast(1, 'Test Doom', both(choose, say(true)));
    return t;
  };
  it('it is not among the legal targets; the other card goes on top and it is exiled', () => {
    const t = die([ox('Test Elk'), ox('Test Hart')], returns, (p, x) => (p.body.k === 'targets' && p.seat === 0 ? aimAt(['Test Hart'])(p, x) : undefined));
    expect(t.asked.flatMap((p) => (p.body.k === 'targets' && p.seat === 0 ? p.body.legal.map((l) => l.map((x) => ('obj' in x ? x.obj : x.player))) : []))[0]?.length).toBe(2);
    expect([library(t, 0)[0], exiled(t), yard(t, 0)]).toStrictEqual(['Test Hart', ['Test Knight'], ['Test Elk']]);
  });
  it('alone in the graveyard there is no target: nothing is asked and it stays there (CR 603.3d)', () => {
    const t = die([]);
    expect([questions(t), exiled(t), yard(t, 0)]).toStrictEqual([[], [], ['Test Knight']]);
  });
  it('without "another" it may be the one', () => {
    expect(t0().hand(0).length).toBe(1);
  });
  const t0 = (): PlayTable => die([], "When ~ dies, return target creature card from your graveyard to your hand.");
});

describe('questions say what for, which and how many (CR 608.2d)', () => {
  it('"choose any number of permanents ... Those permanents phase out"', () => {
    const t = playTable({ libraries: lands(2), hands: [[spell('Test Ripple', 'Proliferate, then choose any number of permanents you control that had a counter put on them this way. Those permanents phase out.')], []], battlefield: [[placed(ox(), { counters: { '+1/+1': 1 } })], []] });
    t.cast(0, 'Test Ripple', (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from } : undefined));
    expect(choices(t)[1]).toBe('Choose up to 1 of these to phase out.');
    expect(board(t)).toStrictEqual([]);
  });
  it('"a creature card and/or a land card from your hand onto the battlefield": both questions', () => {
    const t = playTable({ libraries: lands(2), hands: [[spell('Test Vow', 'You may put a creature card and/or a land card from your hand onto the battlefield.'), ox(), basic('Swamp')], []] });
    t.cast(0, 'Test Vow', both(say(true), (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from } : undefined)));
    expect(choices(t)).toStrictEqual(['Choose up to 1 of these to put onto the battlefield.', 'Choose up to 1 of these to put onto the battlefield.']);
    expect(board(t).sort()).toStrictEqual(['Swamp', 'Test Ox']);
  });
  it('"you may exile target creature card from a graveyard" names the card, chosen by the game or not', () => {
    const rite = thing('Test Rite', 'Enchantment', 'At the beginning of your end step, you may exile target creature card from a graveyard. If you do, you gain 1 life.');
    const t = playTable({ libraries: lands(2), graveyards: [[], [ox('Test Elk')]], battlefield: [[rite], []] });
    advance(t, mainOf(1, 3), say(true));
    expect([questions(t), exiled(t), t.life(0)]).toStrictEqual([['You may: exile target creature card from a graveyard (Test Elk). If you do: gain 1 life.'], ['Test Elk'], 41]);
  });
  it('"you may move a counter from target creature onto a second target creature" names both; with no counter to move it is not asked (CR 122.5)', () => {
    const guide = being('Test Guide', 'Warrior', '3/3', 'At the beginning of combat on your turn, you may move a counter from target creature you control onto a second target creature you control.');
    const combat = (counters: Record<string, number>): PlayTable => {
      const t = playTable({ libraries: lands(2), battlefield: [[guide, placed(ox('Test Elk'), { counters })], []] });
      advance(t, (s) => s.turn.step === 'main2', both(aimAt(['Test Elk'], ['Test Guide']), say(true)));
      return t;
    };
    const t = combat({ '+1/+1': 1 });
    expect(questions(t)).toStrictEqual(['You may: move a counter from target creature you control onto a second target creature you control (Test Elk, Test Guide)']);
    expect([t.sc.find('Test Guide').counters, t.sc.find('Test Elk').counters]).toStrictEqual([{ '+1/+1': 1 }, {}]);
    expect(questions(combat({}))).toStrictEqual([]);
  });
});

describe('"you may sacrifice one of them. If you do" with none of them left to sacrifice (CR 608.2d, 701.21a)', () => {
  const fury = thing('Test Fury', 'Enchantment', 'Whenever one or more creatures you control deal combat damage to a player, you may sacrifice one of them. If you do, reveal cards from the top of your library until you reveal a creature card that shares a creature type with the sacrificed creature. Put that card onto the battlefield and the rest on the bottom of your library in a random order.');
  const elf = being('Test Scout', 'Elf', '3/1', 'Trample');
  const top = [basic('Swamp'), being('Test Imp', 'Goblin', '1/1'), being('Test Chief', 'Elf Warrior', '3/3')];
  const table = (own: CardSpec[], theirs: CardSpec[], hand: CardSpec[] = []): PlayTable => playTable({ libraries: [top, lands(1)[0] ?? []], hands: [[], hand], battlefield: [[fury, ...own], theirs] });
  it('the one creature died in that combat: nothing is asked, nothing revealed, nothing left to the players', () => {
    const t = table([elf], [ox()]);
    fight(t, [['Test Scout', 1]], [['Test Ox', 'Test Scout']], say(true));
    expect([questions(t), t.asked.some((p) => p.body.k === 'resolveByHand'), library(t, 0), board(t)]).toStrictEqual([[], false, ['Swamp', 'Test Imp', 'Test Chief'], ['Test Fury']]);
  });
  it('of two the one still there is sacrificed; the other is not offered', () => {
    const t = table([elf, being('Test Runt', 'Goblin', '1/1')], [ox()]);
    fight(t, [['Test Scout', 1], ['Test Runt', 1]], [['Test Ox', 'Test Scout']], say(true));
    expect([yard(t, 0).sort(), board(t)]).toStrictEqual([['Test Runt', 'Test Scout'], ['Test Fury', 'Test Imp']]);
  });
  it('one an opponent has taken control of meanwhile cannot be sacrificed', () => {
    const t = table([being('Test Runt', 'Goblin', '1/1')], [], [spell('Test Snare', 'Gain control of target creature.')]);
    advance(t, (s) => s.zones.stack.length === 1 && !s.pending, (p) => (p.body.k === 'attackers' ? { k: 'attackers', attacks: [{ id: t.sc.id('Test Runt'), target: { player: 1 } }] } : undefined));
    t.d.pass(0);
    t.cast(1, 'Test Snare', both(aimAt(['Test Runt']), say(true)));
    expect([questions(t), t.asked.some((p) => p.body.k === 'resolveByHand'), chars(t.sc.state, t.sc.lib, t.sc.id('Test Runt')).controller, library(t, 0).length]).toStrictEqual([[], false, 1, 3]);
  });
  it('the question which one says what for', () => {
    const t = table([being('Test Scout', 'Elf', '1/1'), being('Test Runt', 'Goblin', '1/1')], []);
    fight(t, [['Test Scout', 1], ['Test Runt', 1]], [], both((p, x) => (p.body.k === 'chooseObjects' && p.body.min === 1 ? pick('Test Scout')(p, x) : undefined), say(true)));
    expect(choices(t)[0]).toBe('Choose one of these to sacrifice.');
    expect(board(t).sort()).toStrictEqual(['Test Chief', 'Test Fury', 'Test Runt']);
  });
});

describe('"put one of those cards on top of your library and the rest on the bottom in any order" (CR 401.4)', () => {
  const crop = (tail = ' in any order'): CardSpec => thing('Test Crop', 'Enchantment', 'Whenever a creature you control enters, you may look at the top X cards of your library, where X is that creature\'s power. If you do, put one of those cards on top of your library and the rest on the bottom of your library' + tail + '.');
  const top = ['Card A', 'Card B', 'Card C', 'Card D', 'Card E'];
  const enter = (power: number, choose: Chooser, tail?: string): PlayTable => {
    const t = playTable({ libraries: [top.map((n) => ox(n)), []], hands: [[ox('Test Calf', power, 3)], []], battlefield: [[crop(tail)], []] });
    t.cast(0, 'Test Calf', both(choose, say(true)));
    return t;
  };
  const inOrder: Chooser = (p, x) => (p.body.k !== 'chooseObjects' ? undefined : p.body.from.length === 3 ? pick('Card B')(p, x) : pick('Card C', 'Card A')(p, x));
  it('the player says the order of the rest', () => {
    const t = enter(3, inOrder);
    const under = library(t, 0);
    expect([under[0], under.slice(1, 3), under.slice(3).sort(), t.asked.filter((p) => p.body.k === 'chooseObjects').length]).toStrictEqual(['Card B', ['Card D', 'Card E'], ['Card A', 'Card C'], 2]);
    const other = enter(3, (p, x) => (p.body.k === 'chooseObjects' && p.body.from.length === 2 ? pick('Card A', 'Card C')(p, x) : inOrder(p, x)));
    expect(library(other, 0).slice(3)).toStrictEqual([...under.slice(3)].reverse());
  });
  it('one left over has no order to ask about', () => {
    const t = enter(2, () => undefined);
    expect(t.asked.filter((p) => p.body.k === 'chooseObjects').length).toBe(1);
  });
  it('the question says how many cards', () => {
    expect(questions(enter(3, inOrder))[0]).toContain('look at the top three cards of your library');
  });
  it('of no power there is nothing to look at, and nothing is asked (CR 608.2d)', () => {
    for (const p of [0, -1]) {
      const t = enter(p, () => undefined);
      expect([questions(t), library(t, 0)]).toStrictEqual([[], top]);
    }
  });
});

describe('the payment proposed for a spell that counts the colors of mana spent (CR 702.44a, 601.2g)', () => {
  const plains = (n: number): CardSpec[] => Array.from({ length: n }, () => basic('Plains'));
  const many = [...plains(4), basic('Island'), basic('Swamp'), basic('Forest')];
  const cast = (card: CardSpec, own: CardSpec[], pool = ''): PlayTable => {
    const t = playTable({ libraries: lands(2), pools: [pool, ''], hands: [[card], []], battlefield: [own, []] });
    t.cast(0, card.card.name);
    return t;
  };
  const tapped = (t: PlayTable): string[] => t.sc.state.zones.battlefield.filter((id) => t.sc.state.objects[id]?.status.tapped).flatMap((id) => t.names([id])).sort();
  it('converge and sunburst: as many colors as there are, and no land more than it takes', () => {
    const golem = readCard('Test Golem', 'Artifact Creature — Golem', '{4}', 'Converge — Test Golem enters with a +1/+1 counter on it for each color of mana spent to cast it.', '1/1');
    const prism = thing('Test Lens', 'Artifact', 'Sunburst', '{3}');
    const a = cast(golem, many);
    expect([a.sc.find('Test Golem').counters, tapped(a)]).toStrictEqual([{ '+1/+1': 4 }, ['Forest', 'Island', 'Plains', 'Swamp']]);
    expect(cast(prism, many).sc.find('Test Lens').counters).toStrictEqual({ charge: 3 });
  });
  it('mana already floating is spent, not left for the sake of a color', () => {
    const t = cast(thing('Test Lens', 'Artifact', 'Sunburst', '{2}'), many, 'WW');
    expect([t.sc.find('Test Lens').counters, tapped(t)]).toStrictEqual([{ charge: 1 }, []]);
  });
  it('from the pool, of what floats, the different colors', () => {
    expect(cast(thing('Test Lens', 'Artifact', 'Sunburst', '{2}'), [], 'WWU').sc.find('Test Lens').counters).toStrictEqual({ charge: 2 });
  });
  it('a spell given sunburst as it is cast counts them as well', () => {
    const array = thing('Test Array', 'Artifact', '{T}: Add one mana of any color. When you next cast an artifact spell this turn, that spell gains sunburst.');
    const t = playTable({ libraries: lands(2), pools: ['', ''], hands: [[thing('Test Rock', 'Artifact', '', '{2}')], []], battlefield: [[array, ...many], []] });
    t.d.act(0, { t: 'manaAbility', obj: t.sc.id('Test Array'), ability: 0, choice: 0 });
    t.cast(0, 'Test Rock');
    expect(t.sc.find('Test Rock').counters).toStrictEqual({ charge: 2 });
  });
  it('any other spell is paid as before', () => {
    expect(tapped(cast(artifact('Test Rock', '{3}'), many)).length).toBe(3);
  });
});

describe('a mana ability paid with a counter can be used more than once for one payment (CR 605.3a, 118.3)', () => {
  const lens = thing('Test Lens', 'Artifact', 'Remove a charge counter from ~: Add one mana of any color.');
  const pays = (counters: number, card: CardSpec, more: CardSpec[] = [], source: CardSpec = lens): { board: boolean; left: number; takes: string[] | undefined } => {
    const t = playTable({ libraries: lands(2), pools: ['', ''], hands: [[card], []], battlefield: [[placed(source, { counters: { charge: counters } }), ...more], []] });
    t.d.act(0, { t: 'cast', obj: t.sc.id(card.card.name), face: 'front' });
    const prompt = t.sc.state.pending?.prompts[0];
    const takes = prompt?.body.k === 'pay' ? prompt.body.takes : undefined;
    if (prompt?.body.k === 'pay' && prompt.body.plan === null) return { board: false, left: counters, takes };
    t.settle();
    return { board: board(t).includes(card.card.name), left: t.sc.find(source.card.name).counters.charge ?? 0, takes };
  };
  it('two counters pay {G}{U}, and the question says that it takes both', () => {
    expect(pays(3, artifact('Test Moss', '{G}{U}'))).toStrictEqual({ board: true, left: 1, takes: ['Test Lens: remove a charge counter from it', 'Test Lens: remove a charge counter from it'] });
  });
  it('not more often than there are counters; a land is used first', () => {
    expect(pays(1, artifact('Test Moss', '{G}{U}')).board).toBe(false);
    expect(pays(3, artifact('Test Moss', '{2}'), [basic('Forest')])).toMatchObject({ board: true, left: 2 });
  });
  it('one that also taps, or is used once each turn, is used once', () => {
    const tap = thing('Test Lamp', 'Artifact', '{T}, Remove a charge counter from ~: Add one mana of any color.');
    const once = thing('Test Lamp', 'Artifact', 'Remove a charge counter from ~: Add one mana of any color. Activate only once each turn.');
    for (const source of [tap, once]) {
      expect(pays(3, artifact('Test Moss', '{G}{U}'), [], source).board).toBe(false);
      expect(pays(3, artifact('Test Moss', '{G}'), [], source)).toMatchObject({ board: true, left: 2 });
    }
  });
  it('X can be as much as the counters pay for', () => {
    const t = playTable({ libraries: lands(2), pools: ['', ''], hands: [[thing('Test Draught', 'Sorcery', 'You gain X life.', '{X}')], []], battlefield: [[placed(lens, { counters: { charge: 3 } })], []] });
    t.cast(0, 'Test Draught', (p) => (p.body.k === 'x' ? { k: 'x', x: p.body.max ?? 0 } : undefined));
    expect(t.life(0)).toBe(43);
  });
});

describe('triggers with the same words, to be ordered (CR 603.3b)', () => {
  it('say what each is about', () => {
    const guard = being('Test Guard', 'Artificer', '2/3', 'Whenever you put one or more counters on a creature, that creature gains flying until end of turn.');
    const t = playTable({ libraries: lands(2), hands: [[spell('Test Balm', 'Put a +1/+1 counter on each creature you control.')], []], battlefield: [[guard, ox('Test Elk'), token('Test Calf', 1, 1)], []] });
    t.cast(0, 'Test Balm');
    const said = t.asked.flatMap((p) => (p.body.k === 'orderTriggers' ? p.body.items.map((x) => x.text.replace(/^.*\(/, '(')) : []));
    expect(said.sort()).toStrictEqual(['(Test Calf)', '(Test Elk)', '(Test Guard)']);
  });
  it('triggers with different words are as they were', () => {
    const one = thing('Test One', 'Enchantment', 'Whenever a creature you control enters, you gain 1 life.');
    const two = thing('Test Two', 'Enchantment', 'Whenever a creature you control enters, you gain 2 life.');
    const t = playTable({ libraries: lands(2), hands: [[ox('Test Elk')], []], battlefield: [[one, two], []] });
    t.cast(0, 'Test Elk');
    const said = t.asked.flatMap((p) => (p.body.k === 'orderTriggers' ? p.body.items.map((x) => x.text) : []));
    expect(said.sort()).toStrictEqual(['Whenever a creature you control enters, you gain 1 life.', 'Whenever a creature you control enters, you gain 2 life.']);
  });
});

describe('counters taken for a cost are asked about only when there is a choice (CR 118.3, 602.2b)', () => {
  const guard = being('Test Trader', 'Citizen', '1/2', '{T}, Remove a counter from a nonland permanent you control: Draw a card.');
  const use = (counters: Record<string, number>): PlayTable => {
    const t = playTable({ libraries: lands(2), battlefield: [[guard, placed(ox(), { counters })], []] });
    t.activate(0, 'Test Trader', abilityOf(t, 'Test Trader', 'Draw'));
    return t;
  };
  it('one kind on one permanent: nothing to ask', () => {
    const t = use({ '+1/+1': 3 });
    expect([t.asked.length, t.sc.find('Test Ox').counters, t.hand(0).length]).toStrictEqual([0, { '+1/+1': 2 }, 1]);
  });
  it('two kinds: which', () => expect(use({ '+1/+1': 1, shield: 1 }).asked.map((p) => p.body.k)).toStrictEqual(['divide']));
  it('X = 0: nothing comes off, nothing is asked', () => {
    const mill = thing('Test Mill', 'Artifact', '{T}, Remove X counters from an artifact or creature you control: You gain X life. Activate only as a sorcery.');
    const t = playTable({ libraries: lands(2), battlefield: [[mill, placed(ox(), { counters: { '+1/+1': 1, shield: 1 } })], []] });
    t.activate(0, 'Test Mill', 0, (p) => (p.body.k === 'x' ? { k: 'x', x: 0 } : undefined));
    expect([t.asked.map((p) => p.body.k), t.sc.find('Test Ox').counters, t.life(0)]).toStrictEqual([['x'], { '+1/+1': 1, shield: 1 }, 40]);
  });
});

describe('what a permanent that enters as a copy counts as it enters (CR 614.12, 707.5)', () => {
  const mimic = readCard('Test Mimic', 'Artifact Creature — Shapeshifter', '{3}', 'You may have ~ enter as a copy of any artifact or creature on the battlefield.', '0/0');
  const captain = being('Test Captain', 'Angel Soldier', '2/2', 'Each other Angel you control enters with an additional +1/+1 counter on it for each Angel you already control.');
  const angel = being('Test Seraph', 'Angel', '2/2');
  const counted = (mine: CardSpec[], theirs: CardSpec[], copied: string): number => {
    const t = playTable({ hands: [[mimic], []], battlefield: [mine, theirs], libraries: [[basic('Plains')], [basic('Plains')]] });
    t.cast(0, 'Test Mimic', (p, x) => (p.body.k === 'chooseObjects' ? pick(copied)(p, x) : undefined));
    const its = t.sc.state.zones.battlefield.map((id) => t.sc.state.objects[id]).find((o) => o?.copyOf);
    return its?.counters['+1/+1'] ?? 0;
  };
  it('"for each Angel you already control" does not count the one that enters', () => {
    expect([counted([captain], [angel], 'Test Seraph'), counted([captain, angel], [], 'Test Seraph')]).toStrictEqual([1, 2]);
  });
  it('nor does its own "enters with a counter for each creature you control"', () => {
    const swarm = being('Test Swarm', 'Insect', '1/1', '~ enters with a +1/+1 counter on it for each creature you control.');
    expect([counted([], [swarm], 'Test Swarm'), counted([angel], [swarm], 'Test Swarm')]).toStrictEqual([0, 1]);
  });
  it('what does not count anything is as before', () => {
    const sealed = being('Test Sealed', 'Golem', '1/1', '~ enters with two +1/+1 counters on it.');
    expect(counted([], [sealed], 'Test Sealed')).toBe(2);
  });
});
