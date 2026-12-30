// Readings that played as if right and were not, found by comparing what real cards print with what the
// engine did; each with invented cards. An X defined a sentence earlier, "that spell" after a draw, "it"
// with nothing to be, a shield that a creature arriving later stands under too, and others.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { maySpend } from './mana.js';
import { compileText } from './text/compile.js';
import { advance } from './testing/advance.js';
import { aimAt, both, countersOf, fight, pick, playTable, readCard, say, written, type Chooser, type PlayTable } from './testing/play.js';
import { basic, creature, placed, type CardSpec } from './testing/scenario.js';

const being = (name: string, type: string, pt: string, text = ''): CardSpec => readCard(name, 'Creature — ' + type, '{1}', text, pt);
const ox = (name = 'Test Ox', p = 2, t = 2): CardSpec => creature(name, '{1}', p, t);
const lands = (n: number): CardSpec[][] => Array.from({ length: n }, () => Array.from({ length: 8 }, () => basic('Plains')));
const keywords = (t: PlayTable, name: string): readonly string[] => chars(t.sc.state, t.sc.lib, t.sc.id(name)).keywords;
const board = (t: PlayTable): string[] => t.names(t.sc.state.zones.battlefield);
const upkeepOf = (t: PlayTable, seat: number, choose?: Chooser): void => { advance(t, (s) => s.turn.step === 'upkeep' && s.turn.active === seat && s.zones.stack.length === 0 && !s.pending, choose); };

describe('an X a sentence defines is the X of the whole text (CR 107.3c, 107.3i)', () => {
  const after = (words: string): PlayTable => {
    const t = playTable({ libraries: lands(2), battlefield: [[ox('Big Ox', 3, 3), ox('Small Ox', 1, 1)], []], hands: [[readCard('Test Boon', 'Sorcery', '{1}', words)], []] });
    t.cast(0, 'Test Boon');
    return t;
  };
  it('"twice X" and "X" in a later sentence', () => {
    const t = after('Draw X cards, where X is the greatest power among creatures you control. If you control a creature, you gain twice X life.');
    expect([t.hand(0).length, t.life(0)]).toStrictEqual([3, 46]);
    expect(after('Draw X cards, where X is the greatest power among creatures you control. You gain X life.').life(0)).toBe(43);
  });
  it('two definitions are each of their own sentence', () => {
    const t = after('Draw X cards, where X is the greatest power among creatures you control. You gain X life, where X is the number of creatures you control.');
    expect([t.hand(0).length, t.life(0)]).toStrictEqual([3, 42]);
  });
  it('an X of the cost that nothing defines is the one announced', () => {
    const t = playTable({ libraries: lands(2), hands: [[readCard('Test Ration', 'Sorcery', '{X}', 'Draw X cards. You gain twice X life.')], []] });
    t.cast(0, 'Test Ration', (p) => (p.body.k === 'x' ? { k: 'x', x: 2 } : undefined));
    expect([t.hand(0).length, t.life(0)]).toStrictEqual([2, 44]);
  });
});

describe('"that spell" after an instruction that acts on no object (CR 608.2c)', () => {
  const twice = readCard('Test Caller', 'Enchantment', '{1}', 'Whenever you cast a creature spell, put a charge counter on Test Caller. If that spell\'s power is 2 or greater, draw a card. If that spell\'s power is 6 or greater, Test Caller deals damage equal to that spell\'s power to each opponent.');
  const cast = (power: number): number[] => {
    const t = playTable({ libraries: lands(2), battlefield: [[twice], []], hands: [[ox('Test Calf', power, power)], []] });
    t.cast(0, 'Test Calf');
    return [t.hand(0).length, t.life(1)];
  };
  it('is the spell in every sentence', () => {
    expect([cast(1), cast(2), cast(6)]).toStrictEqual([[0, 40], [1, 40], [1, 34]]);
  });
  it('after an instruction about something else the words are not taken for that', () => {
    const t = playTable({ libraries: lands(2), battlefield: [[readCard('Test Judge', 'Enchantment', '{1}', 'Whenever you cast a creature spell, draw a card. You gain life equal to that spell\'s mana value.')], []], hands: [[creature('Test Calf', '{3}', 1, 1)], []] });
    t.cast(0, 'Test Calf');
    expect([t.hand(0).length, t.life(0)]).toStrictEqual([1, 43]);
  });
});


describe('"it" is what the instruction before spoke of, also when that was nothing (CR 608.2c, 609.3)', () => {
  const enter = (words: string, choose: Chooser, foe: CardSpec[] = [ox('Their Ox')]): PlayTable => {
    const t = playTable({ libraries: lands(2), battlefield: [[], foe], hands: [[being('Test Caller', 'Ox', '2/2', 'When Test Caller enters, ' + words)], []] });
    t.cast(0, 'Test Caller', choose);
    return t;
  };
  it('a counter on up to one target: with none chosen nothing gains flying', () => {
    const words = 'put a flying counter on up to one other target creature. It gains haste until end of turn.';
    const none = enter(words, aimAt([]));
    expect(keywords(none, 'Test Caller')).toStrictEqual([]);
    const one = enter(words, aimAt(['Their Ox']));
    expect([keywords(one, 'Test Caller'), [...keywords(one, 'Their Ox')].sort()]).toStrictEqual([[], ['flying', 'haste']]);
  });
  it('a counter on each of a group: with none of them "they" are nobody', () => {
    const words = 'put a +1/+1 counter on each Elf you control. They gain haste until end of turn.';
    expect(keywords(enter(words, () => undefined), 'Test Caller')).toStrictEqual([]);
  });
  it('damage to up to one target', () => {
    const words = 'it deals 1 damage to up to one target creature. That creature can\'t block this turn.';
    const rules = (t: PlayTable): number => t.sc.state.ruleEffects.reduce((n, r) => n + r.objs.length, 0);
    expect([rules(enter(words, aimAt([]))), rules(enter(words, aimAt(['Their Ox'])))]).toStrictEqual([0, 1]);
  });
  it('a counter put on a player leaves "it" what it was', () => {
    const t = playTable({ libraries: lands(2), battlefield: [[readCard('Test Fang', 'Enchantment', '{1}', 'Whenever a creature you control attacks, target opponent gets a poison counter. That creature gets +2/+0 until end of turn.'), ox()], []] });
    fight(t, [['Test Ox', 1]], [], aimAt([1]));
    expect(t.life(1)).toBe(36);
  });
});

describe('"it" after an offer that was declined (CR 608.2c, 608.2d)', () => {
  const offer = (yes: boolean): PlayTable => {
    const t = playTable({ libraries: lands(2), battlefield: [[], []], hands: [[being('Test Caller', 'Ox', '2/2', 'When Test Caller enters, you may put a creature card from your hand onto the battlefield. It gains haste. Sacrifice it at the beginning of the next end step.'), ox('Test Calf')], []] });
    t.cast(0, 'Test Caller', both(say(yes), pick('Test Calf')));
    return t;
  };
  it('nothing was put onto the battlefield: nothing gains haste and nothing is sacrificed', () => {
    const t = offer(false);
    expect(keywords(t, 'Test Caller')).toStrictEqual([]);
    upkeepOf(t, 1);
    expect(board(t)).toStrictEqual(['Test Caller']);
  });
  it('taken up, it is the card that came', () => {
    const t = offer(true);
    expect([keywords(t, 'Test Caller'), keywords(t, 'Test Calf')]).toStrictEqual([[], ['haste']]);
    upkeepOf(t, 1);
    expect(board(t)).toStrictEqual(['Test Caller']);
  });
  it('a search that was declined', () => {
    const t = playTable({ libraries: [[ox('Test Calf'), ...lands(1)[0]!], lands(1)[0]!], hands: [[being('Test Seeker', 'Ox', '2/2', 'When Test Seeker enters, you may search your library for a creature card, put it onto the battlefield, then shuffle. It gains haste until end of turn.')], []] });
    t.cast(0, 'Test Seeker', say(false));
    expect(keywords(t, 'Test Seeker')).toStrictEqual([]);
  });
  it('declining to gain life leaves "it" what it was', () => {
    const t = playTable({ libraries: lands(2), battlefield: [[readCard('Test Drum', 'Enchantment', '{1}', 'Whenever a creature you control enters, you may gain 1 life. It gains haste until end of turn.')], []], hands: [[ox()], []] });
    t.cast(0, 'Test Ox', say(false));
    expect([t.life(0), keywords(t, 'Test Ox')]).toStrictEqual([40, ['haste']]);
  });
});

describe('"prevent all damage ... by" a described group for the turn (CR 611.2c, 615.1)', () => {
  const shield = (words: string): CardSpec => readCard('Test Web', 'Instant', '{1}', words);
  const late = (name: string, type = 'Ox'): CardSpec => being(name, type, '3/3', 'Haste');
  it('a creature that arrives later is one of them', () => {
    const t = playTable({ battlefield: [[], []], hands: [[shield('Prevent all combat damage that would be dealt this turn by non-Spider creatures.'), late('Late Ox'), late('Late Spider', 'Spider')], []] });
    for (const n of ['Test Web', 'Late Ox', 'Late Spider']) t.cast(0, n);
    fight(t, [['Late Ox', 1], ['Late Spider', 1]]);
    expect(t.life(1)).toBe(37);
  });
  it('damage to creatures you control: to a later one of yours, not to theirs', () => {
    const t = playTable({ battlefield: [[], [ox('Their Ox', 2, 4)]], hands: [[shield('Prevent all damage that would be dealt this turn to creatures you control.'), late('Late Ox')], []] });
    t.cast(0, 'Test Web');
    t.cast(0, 'Late Ox');
    fight(t, [['Late Ox', 1]], [['Their Ox', 'Late Ox']]);
    expect([t.sc.find('Late Ox').damage, t.sc.find('Their Ox').damage]).toStrictEqual([0, 3]);
  });
  it('"other than target creature" is by all but that one, later ones too', () => {
    const t = playTable({ battlefield: [[ox('Chosen Ox')], []], hands: [[shield('Prevent all combat damage that would be dealt this turn by creatures other than target creature.'), late('Late Ox')], []] });
    t.cast(0, 'Test Web', aimAt(['Chosen Ox']));
    t.cast(0, 'Late Ox');
    fight(t, [['Late Ox', 1], ['Chosen Ox', 1]]);
    expect(t.life(1)).toBe(38);
  });
  it('by one target creature is that one only', () => {
    const t = playTable({ battlefield: [[ox('Chosen Ox')], []], hands: [[shield('Prevent all combat damage that would be dealt this turn by target creature.'), late('Late Ox')], []] });
    t.cast(0, 'Test Web', aimAt(['Chosen Ox']));
    t.cast(0, 'Late Ox');
    fight(t, [['Late Ox', 1], ['Chosen Ox', 1]]);
    expect(t.life(1)).toBe(37);
  });
});

describe('"put the rest on the bottom of your library in a random order" (CR 401.4)', () => {
  const orders = (words: string): Set<string> => {
    const seen = new Set<string>();
    for (let seed = 1; seed <= 12; seed++) {
      const cards = ['A', 'B', 'C', 'D', 'E'].map((n) => ox('Ox ' + n));
      const t = playTable({ seed, libraries: [[...cards, basic('Forest', 'Under')], []], hands: [[readCard('Test Scout', 'Sorcery', '{1}', words)], []] });
      t.cast(0, 'Test Scout', both(say(true), (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.slice(0, 1) } : undefined)));
      expect([t.hand(0).length, t.names(t.sc.state.zones.library[0]!).at(-1)]).toStrictEqual([1, 'Under']);
      seen.add(t.names(t.sc.state.zones.library[0]!).join());
    }
    return seen;
  };
  it.each([
    'Look at the top five cards of your library. You may reveal a creature card from among them and put it into your hand. Put the rest on the bottom of your library in a random order.',
    'Look at the top five cards of your library. Put one of them into your hand and the rest on the bottom of your library in a random order.',
    'Look at the top five cards of your library. You may put a creature card from among them into your hand. Put the rest on the bottom of your library in a random order.',
  ])('nobody knows it: %s', (words) => expect(orders(words).size).toBeGreaterThan(3));
});

describe('"partner with" another card that shares a word of this card\'s name (CR 201.5, 702.124j)', () => {
  const twin = (name: string, other: string): CardSpec => readCard(name, 'Legendary Creature — Elf', '{1}', 'Partner with ' + other + '\nWhenever ' + name.split(' ')[0] + ' attacks, you gain 1 life.', '2/2');
  it('the search looks for the other name as it is printed', () => {
    const t = playTable({ libraries: [[basic('Plains'), ox('Berin Levellane'), basic('Plains')], []], hands: [[twin('Alva Levellane', 'Berin Levellane')], []] });
    t.cast(0, 'Alva Levellane', both(aimAt([0]), both(say(true), (p) => (p.body.k === 'chooseObjects' ? pick('Berin Levellane')(p, t) : undefined))));
    expect(t.names(t.hand(0))).toStrictEqual(['Berin Levellane']);
  });
  it('the rest of the card still speaks of itself by its short name', () => {
    const t = playTable({ libraries: lands(2), battlefield: [[twin('Alva Levellane', 'Berin Levellane')], []] });
    fight(t, [['Alva Levellane', 1]]);
    expect(t.life(0)).toBe(41);
  });
});

describe('Junk, Powerstone and Shard tokens have what the rules give them (CR 111.10e, 111.10h, 111.10t)', () => {
  const maker = (words: string): PlayTable => {
    const t = playTable({ libraries: lands(2), hands: [[readCard('Test Forge', 'Sorcery', '{0}', words), readCard('Test Relic', 'Artifact', '{1}', ''), creature('Test Colt', '{1}', 1, 1)], []], pools: ['', ''] });
    t.cast(0, 'Test Forge');
    return t;
  };
  it('a Shard is an enchantment: scry 1, then draw a card', () => {
    const t = playTable({ libraries: lands(2), hands: [[readCard('Test Forge', 'Sorcery', '{1}', 'Create a Shard token.')], []] });
    t.cast(0, 'Test Forge');
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Shard')).types).toStrictEqual(['enchantment']);
    t.activate(0, 'Shard', 0);
    expect([t.hand(0).length, board(t)]).toStrictEqual([1, []]);
  });
  it('a Junk token exiles the top card, which may be played this turn', () => {
    const t = playTable({ libraries: lands(2), hands: [[readCard('Test Forge', 'Sorcery', '{1}', 'Create a Junk token.')], []] });
    t.cast(0, 'Test Forge');
    t.activate(0, 'Junk', 0);
    const [gone] = t.sc.state.zones.exile;
    t.d.act(0, { t: 'playLand', obj: gone!, face: 'front' });
    expect(board(t)).toStrictEqual(['Plains']);
  });
  it('the mana of a Powerstone pays for an artifact and for an ability, not for another spell', () => {
    const t = maker('Create a Powerstone token.');
    t.d.act(0, { t: 'manaAbility', obj: t.sc.id('Powerstone'), ability: 0, choice: null });
    expect(t.sc.state.players[0]!.pool.map((u) => u.type)).toStrictEqual(['C']);
    const [unit] = t.sc.state.players[0]!.pool;
    const of = (kind: 'spell' | 'ability', name: string) => maySpend(unit!, { kind, d: chars(t.sc.state, t.sc.lib, t.sc.id(name)) });
    expect([of('spell', 'Test Relic'), of('spell', 'Test Colt'), of('ability', 'Test Colt'), maySpend(unit!, null)]).toStrictEqual([true, false, true, true]);
  });
});

describe('an ability that mills as its cost is no mana ability (CR 605.1a)', () => {
  const relic = (text: string): PlayTable => playTable({ libraries: lands(2), battlefield: [[readCard('Test Relic', 'Artifact', '{1}', text)], []] });
  it('"{T}, Mill a card: Add {C}" goes on the stack and adds its mana as it resolves', () => {
    const t = relic('{T}, Mill a card: Add {C}.');
    const id = t.sc.id('Test Relic');
    const had = t.sc.state.players[0]!.pool.length;
    expect(t.d.refuse(0, { t: 'manaAbility', obj: id, ability: 0, choice: null })).toMatch(/no mana ability/);
    t.d.act(0, { t: 'activate', obj: id, ability: 0 });
    expect([t.sc.state.zones.stack.length, t.sc.state.players[0]!.pool.length - had, t.sc.state.zones.graveyard[0]!.length]).toStrictEqual([1, 0, 1]);
    t.settle();
    expect(t.sc.state.players[0]!.pool.length - had).toBe(1);
  });
  it('paying life is no such move: still a mana ability', () => {
    const t = relic('{T}, Pay 1 life: Add {C}.');
    t.d.act(0, { t: 'manaAbility', obj: t.sc.id('Test Relic'), ability: 0, choice: null });
    expect([t.sc.state.zones.stack.length, t.life(0)]).toStrictEqual([0, 39]);
  });
});

describe('"one or more creatures deal combat damage to a player" (CR 603.2c)', () => {
  const attack = (words: string, pairs: [string, number][], hand: CardSpec[] = [], choose?: Chooser): PlayTable => {
    const t = playTable({ players: 3, libraries: lands(3), battlefield: [[readCard('Test Banner', 'Enchantment', '{1}', 'Whenever one or more Elves you control deal combat damage to a player, ' + words), being('Elf A', 'Elf', '2/2'), being('Elf B', 'Elf', '3/3'), ox('Test Ox', 4, 4)], [], []], hands: [hand, [], []] });
    fight(t, pairs, [], choose);
    return t;
  };
  const both1: [string, number][] = [['Elf A', 1], ['Elf B', 1], ['Test Ox', 1]];
  it('"that much" is what all of them dealt that player together, and nothing another creature dealt', () => {
    expect(attack('you gain that much life.', both1).life(0)).toBe(45);
    const t = attack('create a 0/0 green Fractal creature token. Put a number of +1/+1 counters on it equal to the damage dealt.', both1);
    expect(t.sc.all('Fractal').map((o) => o.counters)).toStrictEqual([{ '+1/+1': 5 }]);
  });
  it('"that damage" in a description of a card', () => {
    const t = attack('you may put a permanent card with mana value less than or equal to that damage from your hand onto the battlefield.', both1, [creature('Test Giant', '{5}', 5, 5)], both(say(true), pick('Test Giant')));
    expect(board(t)).toContain('Test Giant');
  });
  it('one trigger for each player who was dealt damage, each with its own amount and its own creatures', () => {
    const split: [string, number][] = [['Elf A', 1], ['Elf B', 2]];
    expect([attack('you gain 10 life.', both1).life(0), attack('you gain 10 life.', split).life(0), attack('you gain that much life.', split).life(0)]).toStrictEqual([50, 60, 45]);
    const t = attack('put a +1/+1 counter on each of them.', split);
    expect([countersOf(t, 'Elf A'), countersOf(t, 'Elf B')]).toStrictEqual([1, 1]);
    const lost = attack('that player loses 1 life.', split);
    expect([lost.life(1), lost.life(2)]).toStrictEqual([37, 36]);
  });
});

describe('the X of a spell that made an ability trigger (CR 107.3e)', () => {
  const blaze = (name: string): CardSpec => readCard(name, 'Sorcery', '{X}', 'You gain X life.');
  const xIs = (x: number, rest?: Chooser): Chooser => (p, t) => (p.body.k === 'x' ? { k: 'x', x } : rest?.(p, t));
  it('"whenever you cast a spell with {X} in its mana cost, ... X": what was announced for that spell', () => {
    const t = playTable({ libraries: lands(2), battlefield: [[being('Test Dean', 'Elf', '1/1', 'Whenever you cast your first spell with {X} in its mana cost each turn, put X +1/+1 counters on Test Dean.')], []], hands: [[blaze('Blaze A'), blaze('Blaze B')], []] });
    t.cast(0, 'Blaze A', xIs(3));
    expect([countersOf(t, 'Test Dean'), t.life(0)]).toStrictEqual([3, 43]);
    t.cast(0, 'Blaze B', xIs(2));
    expect(countersOf(t, 'Test Dean')).toBe(3);
  });
  it('and "when you next cast" one', () => {
    const t = playTable({ libraries: lands(2), battlefield: [[readCard('Test Lens', 'Artifact', '{1}', '{T}: Add {C}{C}. When you next cast a spell with {X} in its mana cost this turn, you draw a card and gain half X life, rounded down.')], []], hands: [[blaze('Blaze A')], []] });
    t.d.act(0, { t: 'manaAbility', obj: t.sc.id('Test Lens'), ability: 0, choice: null });   // CR 605.1a: a mana ability, whatever else it does
    t.cast(0, 'Blaze A', xIs(5));
    expect([t.hand(0).length, t.life(0)]).toStrictEqual([1, 47]);
  });
});

describe('an X that nothing the engine knows sets is left to the players (CR 107.3)', () => {
  const read = (text: string): boolean => compileText(text).every((a) => a.conf === 'understood');
  it.each([
    'When ~ becomes monstrous, create X 1/1 green Hydra creature tokens.',
    'When you cycle this card, create an X/X blue Shark creature token with flying.',
    'When ~ is turned face up, create X 1/1 red Goblin creature tokens.',
  ])('left by hand: %s', (text) => expect(read(text)).toBe(false));
  it('it still triggers, and says what to do', () => {
    const [a] = compileText('When ~ becomes monstrous, create X 1/1 green Hydra creature tokens.');
    expect(a?.kind === 'triggered' && a.effect.steps).toStrictEqual([{ op: 'manual', text: 'When ~ becomes monstrous, create X 1/1 green Hydra creature tokens.' }]);
  });
  it.each([
    'When ~ becomes monstrous, create X 1/1 green Hydra creature tokens, where X is the number of lands you control.',
    'When you cycle this card, you may pay {X}. If you do, create X 1/1 white Soldier creature tokens.',
    'When ~ enters, create X 1/1 red Goblin creature tokens.',
    'Whenever you cast a spell with {X} in its mana cost, put X +1/+1 counters on ~.',
    'When ~ enters, it gains "{X}, {T}: This creature deals X damage to any target."',
  ])('read: %s', (text) => expect(read(text)).toBe(true));
});


describe('exerted: it does not untap in the next untap step of the player who exerted it (CR 701.43a)', () => {
  it('given back at the end of the turn it untaps with its owner\'s permanents', () => {
    const exert: Chooser = (p) => (p.title === 'choosing which attackers to exert' && p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from } : undefined);
    const t = playTable({ libraries: lands(2), hands: [[readCard('Test Loan', 'Sorcery', '{1}', 'Gain control of target creature until end of turn. Untap that creature. It gains haste until end of turn.')], []],
      battlefield: [[], [being('Test Runner', 'Ox', '2/2', 'You may exert ~ as it attacks. When you do, you gain 1 life.')]] });
    t.cast(0, 'Test Loan', aimAt(['Test Runner']));
    fight(t, [['Test Runner', 1]], [], exert);
    expect([t.life(0), t.sc.find('Test Runner').status.tapped]).toStrictEqual([41, true]);
    const turn = t.sc.state.turn.number;
    advance(t, (s) => s.turn.number === turn + 1 && s.turn.step === 'main1');
    expect(t.sc.find('Test Runner').status.tapped).toBe(false);
  });
});
