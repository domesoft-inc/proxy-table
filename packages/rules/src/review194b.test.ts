// What a review of the card reader, the effects and the computer player found: each case is an invented
// card whose words were read or carried out wrongly, played to the end.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { counted } from './playerRules.js';
import { aimAt, both, countersOf, fight, pick, playTable, read, readCard, say, written, type Chooser, type PlayTable } from './testing/play.js';
import { basic, creature, placed, type CardSpec, type Placement } from './testing/scenario.js';

const ox = (name: string, p = 2, t = 2): CardSpec => creature('Test ' + name, '{1}', p, t);
const being = (name: string, type: string, pt: string, text = ''): CardSpec => readCard('Test ' + name, 'Creature — ' + type, '{1}', text, pt);
const spell = (name: string, text: string): CardSpec => readCard('Test ' + name, 'Instant', '{0}', text);
const thing = (name: string, type: string, text: string): CardSpec => readCard('Test ' + name, type, '{1}', text);
const lands = (n = 9): CardSpec[] => Array.from({ length: n }, () => basic('Plains'));

describe('F1: "enters with X counters, where X is the greatest mana value among two groups"', () => {
  const words = '~ enters with X +1/+1 counters on it, where X is the greatest mana value among other creatures you control and creature cards in your graveyard.';
  const enters = (board: string, grave: string): number => {
    const at = (cost: string): CardSpec => creature('Test Cost' + cost, cost, 1, 1);
    const t = playTable({ libraries: [lands(), lands()], hands: [[being('Heir', 'Elf', '1/1', words)], []], battlefield: [[at(board)], []], graveyards: [[at(grave)], []] });
    t.cast(0, 'Test Heir');
    return countersOf(t, 'Test Heir');
  };
  it('is the greater of the two, whichever group it is in (CR 614.12)', () => {
    expect([enters('{2}', '{5}'), enters('{5}', '{2}')]).toStrictEqual([5, 5]);
  });
});

describe('F2: "at the beginning of that combat" is a trigger of the additional combat (CR 500.11, 603.7)', () => {
  const words = "There's an additional combat phase after this phase. At the beginning of that combat, untap all creatures you control.";
  const table = (skip: boolean): PlayTable => {
    const t = playTable({ libraries: [lands(), lands()], hands: [[spell('War', words), spell('Peace', 'You skip your next combat phase this turn.')], []], battlefield: [[placed(ox('Ox'), { tapped: true })], []] });
    if (skip) t.cast(0, 'Test Peace');
    t.cast(0, 'Test War');
    return t;
  };
  it('a skipped combat untaps nothing', () => {
    const t = table(true);
    fight(t, []);
    expect(t.sc.find('Test Ox').status.tapped).toBe(true);
  });
  it('the untapping goes on the stack as that combat begins', () => {
    const t = table(false);
    for (let i = 0; i < 9 && t.sc.state.turn.step === 'main1'; i++) t.d.pass(t.sc.state.turn.priority as number);
    expect([t.sc.state.turn.step, t.sc.state.zones.stack.length, t.sc.find('Test Ox').status.tapped]).toStrictEqual(['beginCombat', 1, true]);
    t.settle();
    expect(t.sc.find('Test Ox').status.tapped).toBe(false);
    expect(t.sc.state.turn.step).toBe('beginCombat');
  });
});

describe('F28: "if you rolled 3 exactly two times" after dice that have no 3', () => {
  it('speaks of the dice rolled last (CR 706.2)', () => {
    const words = (more: string): CardSpec => spell('Dice', 'Roll two three-sided dice.' + more + ' If you rolled 3 exactly two times, you gain 5 life.');
    const gained = (seed: number, more: string): number => {
      const t = playTable({ seed, libraries: [lands(), lands()], hands: [[words(more)], []] });
      t.cast(0, 'Test Dice');
      return t.life(0) - 40;
    };
    const seeds = Array.from({ length: 30 }, (_x, i) => i + 1).filter((seed) => gained(seed, '') === 5);
    expect(seeds.length).toBeGreaterThan(0);
    expect(seeds.map((seed) => gained(seed, ' Roll two two-sided dice.'))).toStrictEqual(seeds.map(() => 0));
  });
});

describe('F29: a card with an Adventure cast without paying its mana cost', () => {
  const scout = (): CardSpec => read(written('Test Scout // Test Trip', 'Creature — Elf // Sorcery — Adventure', '{1} // {5}', 'Vigilance\n---\nYou gain 7 life.', { pt: '1/1', layout: 'adventure' }));
  const cast = (words: string): string[] => {
    const t = playTable({ libraries: [lands(), lands()], hands: [[spell('Gift', words), scout()], []] });
    t.cast(0, 'Test Gift', both(say(true), pick('Test Scout')));
    return t.asked.flatMap((p) => (p.body.k === 'modes' ? p.body.texts : []));
  };
  it('offers both parts, however much the Adventure costs (CR 716.3)', () => {
    const limited = cast('You may cast a spell with mana value 9 or less from your hand without paying its mana cost.');
    expect(limited).toHaveLength(2);
    expect(cast('You may cast a spell from your hand without paying its mana cost.')).toStrictEqual(limited);
  });
});

describe('F30: "any number of creature cards with total power 4 or less"', () => {
  it('offers a large one that a creature of negative power makes room for (CR 608.2d)', () => {
    const words = 'Look at the top four cards of your library. Put any number of creature cards with total power 4 or less from among them onto the battlefield. Put the rest on the bottom of your library in a random order.';
    const table = (): PlayTable => playTable({ libraries: [[ox('Giant', 6, 6), being('Husk', 'Zombie', '-2/3'), ox('Titan', 7, 7), basic('Plains'), ...lands()], lands()], hands: [[spell('Call', words)], []] });
    const t = table();
    t.cast(0, 'Test Call', pick('Test Giant', 'Test Husk'));
    expect(['Test Giant', 'Test Husk', 'Test Titan'].map((name) => t.sc.find(name).zone)).toStrictEqual(['battlefield', 'battlefield', 'library']);
    // Seven and minus two are more than four: no choice of cards has room for it.
    expect(t.asked.flatMap((p) => (p.body.k === 'chooseObjects' ? [t.names(p.body.from).length] : []))).toStrictEqual([2]);
    const over = table();
    expect(() => over.cast(0, 'Test Call', pick('Test Giant'))).toThrow();
  });
});

describe('F31: "until you exile another card with ~"', () => {
  it('goes on when the library had no card to exile', () => {
    const t = playTable({ libraries: [[spell('Last', 'You gain 3 life.')], lands()], battlefield: [[thing('Orb', 'Artifact', '{0}: Exile the top card of your library. You may play that card until you exile another card with ~.')], []] });
    t.activate(0, 'Test Orb', 0);
    t.activate(0, 'Test Orb', 0);
    t.cast(0, 'Test Last');
    expect(t.life(0)).toBe(43);
  });
});

describe('F32: "creatures you control attack that player this turn if able"', () => {
  it('speaks of creatures that come later too (CR 611.2c)', () => {
    const t = playTable({ players: 3, libraries: [lands(), lands(), lands()], battlefield: [[ox('Ox')], [], []],
      hands: [[spell('Taunt', 'Target opponent loses 1 life. Creatures you control attack that player this turn if able.'), being('Runner', 'Goblin', '1/1', 'Haste')], [], []] });
    t.cast(0, 'Test Taunt', aimAt([1]));
    t.cast(0, 'Test Runner');
    fight(t, [['Test Ox', 1], ['Test Runner', 1]]);
    expect(t.asked.flatMap((p) => (p.body.k === 'attackers' ? [t.names(p.body.must)] : []))).toStrictEqual([['Test Ox', 'Test Runner']]);
  });
});

/** A spell of these words cast by the first of so many players, each with these cards in hand and on the battlefield. */
const order = (words: string, more: { players?: number; hands?: CardSpec[][]; battlefield?: Placement[][] }, choose?: Chooser): PlayTable => {
  const players = more.players ?? 2;
  const of = <T>(x: T[][] | undefined, i: number): T[] => x?.[i] ?? [];
  const seats = Array.from({ length: players }, (_x, i) => i);
  const t = playTable({ players, libraries: seats.map(() => lands()), hands: seats.map((i) => [...(i === 0 ? [spell('Order', words)] : []), ...of(more.hands, i)]), battlefield: seats.map((i) => of(more.battlefield, i)) });
  t.cast(0, 'Test Order', choose);
  return t;
};
const lives = (t: PlayTable): number[] => t.sc.state.players.map((p) => p.life);
/** Yes to the question of these seats, no to the others. */
const only = (...seats: number[]): Chooser => (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: seats.includes(p.seat) } : undefined);

describe('F34: "return one of them" of cards put into your graveyard from anywhere', () => {
  it('offers those of one moment, whichever zone they came from (CR 603.2c)', () => {
    const well = thing('Well', 'Enchantment', 'Whenever one or more creature cards are put into your graveyard from anywhere, return one of them to your hand.');
    // The Elk is seat 0's own card under the control of seat 1, who sacrifices it as seat 0 discards the Ox.
    const t = order('Each player discards a card or sacrifices a permanent.', { hands: [[ox('Ox')], []], battlefield: [[well, placed(ox('Elk'), { controller: 1 })], []] }, (p, x) => {
      if (p.body.k !== 'chooseObjects') return undefined;
      const { from } = p.body;
      return { k: 'chooseObjects', objs: [from.find((id) => ['Test Ox', 'Test Elk'].includes(x.names([id])[0] ?? '')) as string] };
    });
    const offered = t.asked.flatMap((p) => (p.seat === 0 && p.body.k === 'chooseObjects' ? [p.body.from.length] : []));
    expect([offered[offered.length - 1], t.hand(0).length, t.sc.state.zones.graveyard[0]?.length]).toStrictEqual([2, 1, 2]);
  });
});

describe('F35: "each player who doesn\'t ... each player who does ..."', () => {
  it('both speak of who did what was offered (CR 608.2c)', () => {
    const words = "Each player may discard a card. Each player who doesn't loses 2 life. Each player who does gains 2 life.";
    const hands = [[ox('Ox')], [ox('Elk')]];
    expect(lives(order(words, { hands }, only(0)))).toStrictEqual([42, 38]);
    expect(lives(order(words, { hands }, only(0, 1)))).toStrictEqual([42, 42]);
    expect(lives(order(words, { hands }, only()))).toStrictEqual([38, 38]);
  });
});

describe('F80: "each player who discarded a card this way" after another offer', () => {
  it('speaks of the discarding, not of what was offered last', () => {
    const words = (what: string): string => 'Each player may discard a card. Each player may sacrifice a creature. Each player who ' + what + ' this way gains 5 life.';
    const board = { hands: [[ox('Ox')], [ox('Elk')]], battlefield: [[ox('Yak')], [ox('Ram')]] };
    // Seat 0 says yes to the first question and no to the second, seat 1 the other way round.
    const choose: Chooser = (p, t) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: (p.seat === 0) === (t.asked.filter((x) => x.seat === p.seat && x.body.k === 'yesNo').length === 1) } : undefined);
    expect(lives(order(words('discarded a card'), board, choose))).toStrictEqual([45, 40]);
    expect(lives(order(words('sacrificed a creature'), board, choose))).toStrictEqual([40, 45]);
  });
});

describe('F36: "attach target Equipment to a creature you control"', () => {
  it('offers only creatures it may be attached to (CR 702.16d)', () => {
    const blade = thing('Blade', 'Artifact — Equipment', 'Equipped creature gets +1/+1.\nEquip {1}');
    const monk = being('Monk', 'Monk', '1/1', 'Protection from artifacts');
    const words = 'Attach target Equipment to a creature you control.';
    const at = (t: PlayTable): string[] => { const to = t.sc.find('Test Blade').attachedTo; return to && 'obj' in to ? t.names([to.obj]) : []; };
    expect(at(order(words, { battlefield: [[monk, ox('Ox'), blade], []] }))).toStrictEqual(['Test Ox']);
    const both2 = order(words, { battlefield: [[monk, ox('Ox'), ox('Elk'), blade], []] }, pick('Test Elk'));
    expect(both2.asked.flatMap((p) => (p.body.k === 'chooseObjects' ? [both2.names(p.body.from)] : []))).toStrictEqual([['Test Ox', 'Test Elk']]);
    expect(at(both2)).toStrictEqual(['Test Elk']);
  });
});

describe('F37: "if a creature died this way" after "discards a card or sacrifices a permanent"', () => {
  const played = (after: string, sacrifice: boolean): number[] => {
    const choose: Chooser = (p, t) => {
      if (p.body.k !== 'chooseObjects') return undefined;
      const want = p.body.from.filter((id) => (t.sc.state.objects[id]?.zone === 'battlefield') === sacrifice);
      return { k: 'chooseObjects', objs: want.slice(0, 1) };
    };
    return lives(order('Each player discards a card or sacrifices a permanent. ' + after, { hands: [[ox('Ox')], [ox('Elk')]], battlefield: [[ox('Yak')], [ox('Ram')]] }, choose));
  };
  it('a creature card discarded did not die (CR 700.4)', () => {
    const died = 'If a creature died this way, you gain 5 life.';
    expect([played(died, false), played(died, true)]).toStrictEqual([[40, 40], [45, 40]]);
  });
});

describe('F38: "for each opponent who drew a card this way"', () => {
  it('counts all of them, though they draw one after the other (CR 121.1)', () => {
    const words = 'Each opponent may draw a card. Draw a card for each opponent who drew a card this way.';
    const cards = (...yes: number[]): number => order(words, { players: 3 }, only(...yes)).hand(0).length;
    expect([cards(1, 2), cards(2), cards()]).toStrictEqual([2, 1, 0]);
  });
});

describe('F39: a copy of a permanent that left with many others', () => {
  it('is of what it was there, not of the front of its card (CR 608.2h)', () => {
    const back = being('Wolf', 'Wolf', '4/4', "{0}: Create a token that's a copy of ~.");
    const front = written('Test Lad', 'Creature — Human', '{1}', '{0}: Transform ~.', { pt: '1/1', back });
    const crowd = Array.from({ length: 30 }, (_x, i) => ox('Sheep' + i, 1, 1));
    const t = playTable({ libraries: [lands(), lands()], hands: [[spell('Doom', 'Destroy all creatures.')], []], battlefield: [[front, ...crowd], []] });
    t.activate(0, 'Test Lad', 0);
    t.d.act(0, { t: 'activate', obj: t.sc.id('Test Wolf'), ability: 0 });
    t.cast(0, 'Test Doom');
    expect(t.sc.state.zones.battlefield.map((id) => { const d = chars(t.sc.state, t.sc.lib, id); return [d.name, d.power, d.toughness]; })).toStrictEqual([['Test Wolf', 4, 4]]);
  });
});

describe('F40: a player leaves the game during a vote', () => {
  it('the others all vote, each for themselves (CR 701.38a, 800.4a)', () => {
    const words = 'Starting with you, each player votes for grace or sorrow. You gain 1 life for each grace vote.';
    const seats = [0, 1, 2, 3];
    const t = playTable({ players: 4, libraries: seats.map(() => lands()), hands: [[spell('Order', words)], [], [], []] });
    const votes: number[] = [];
    t.cast(0, 'Test Order', (p) => {
      if (p.title !== 'voting') return undefined;
      votes.push(p.seat);
      return { k: 'chooseType', type: 'grace' };
    });
    expect([votes, t.life(0)]).toStrictEqual([seats, 44]);
    const u = playTable({ players: 4, libraries: seats.map(() => lands()), hands: [[spell('Order', words)], [], [], []] });
    const asked: number[] = [];
    let left = false;
    u.d.act(0, { t: 'cast', obj: u.sc.id('Test Order'), face: 'front' });
    for (let i = 0; i < 60 && u.sc.state.zones.stack.length > 0; i++) {
      const prompt = u.sc.state.pending?.prompts[0];
      if (!prompt) { u.d.pass(u.sc.state.turn.priority as number); continue; }
      if (prompt.seat === 2 && !left) { left = true; u.d.act(1, { t: 'concede' }); continue; }
      asked.push(prompt.seat);
      u.d.act(prompt.seat, { t: 'answer', prompt: prompt.id, answer: { k: 'chooseType', type: prompt.seat === 1 ? 'sorrow' : 'grace' } });
    }
    expect([asked, u.life(0)]).toStrictEqual([seats, 43]);
  });
});

describe('F87: "attach it to target creature" of an Aura that enchants something else', () => {
  it('leaves the Aura where it is (CR 303.4j)', () => {
    const plate = readCard('Test Plate', 'Enchantment — Aura', '{0}', 'Enchant artifact');
    const t = playTable({ libraries: [lands(), lands()], hands: [[plate, spell('Order', 'Attach target Aura you control to target creature.')], []], battlefield: [[thing('Orb', 'Artifact', ''), ox('Ox')], []] });
    t.cast(0, 'Test Plate', aimAt(['Test Orb']));
    t.cast(0, 'Test Order', aimAt(['Test Plate'], ['Test Ox']));
    expect([t.sc.find('Test Plate').zone, t.sc.find('Test Plate').attachedTo]).toStrictEqual(['battlefield', { obj: t.sc.id('Test Orb') }]);
  });
});

describe('F78: "if you cast an artifact spell this way, that artifact enters tapped"', () => {
  it('says nothing of the other spells (CR 608.2c)', () => {
    const lens = thing('Lens', 'Enchantment', 'You may look at the top card of your library any time.\nYou may cast permanent spells from the top of your library. If you cast an artifact spell this way, that artifact enters tapped.');
    const tapped = (type: string): boolean => {
      const t = playTable({ libraries: [[written('Test Top', type, '{0}', ''), ...lands()], []], battlefield: [[lens], []] });
      t.cast(0, 'Test Top');
      return t.sc.find('Test Top', { zone: 'battlefield' }).status.tapped;
    };
    expect([tapped('Artifact'), tapped('Enchantment')]).toStrictEqual([true, false]);
  });
});

describe('F79: "exile that card from your graveyard"', () => {
  it('leaves a card in the graveyard of its owner, who is another player (CR 404.2)', () => {
    const watch = thing('Watch', 'Enchantment', 'Whenever another creature dies, you may exile that card from your graveyard.');
    const t = order('Destroy all creatures.', { battlefield: [[watch, ox('Mine')], [ox('Theirs')]] }, say(true));
    expect([t.sc.find('Test Mine').zone, t.sc.find('Test Theirs').zone]).toStrictEqual(['exile', 'graveyard']);
  });
});

describe('F81: "if that creature has greater power than ~"', () => {
  it('speaks of the creature, not of the artifact exiled since (CR 608.2c)', () => {
    const judge = being('Judge', 'Elf', '2/3', 'Whenever another creature enters, exile target noncreature artifact. If that creature has greater power than ~, draw a card.');
    const t = playTable({ libraries: [lands(), lands()], hands: [[ox('Ox', 3, 3)], []], battlefield: [[judge], [thing('Relic', 'Artifact', '')]] });
    t.cast(0, 'Test Ox');
    expect([t.sc.find('Test Relic').zone, t.hand(0).length]).toStrictEqual(['exile', 1]);
  });
});

describe('F83: "that creature explores" after cards were milled', () => {
  it('is the creature, not a card milled (CR 701.44a)', () => {
    const scout = being('Scout', 'Elf', '1/1', 'When ~ enters, mill two cards. That creature explores.');
    const t = playTable({ libraries: [[basic('Plains'), basic('Plains'), ox('Ox'), ...lands()], []], hands: [[scout], []] });
    t.cast(0, 'Test Scout');
    expect(countersOf(t, 'Test Scout')).toBe(1);
  });
  it('and the target named before it', () => {
    const t = playTable({ libraries: [[basic('Plains'), ox('Elk'), ...lands()], []], hands: [[being('Guide', 'Elf', '1/1', 'When ~ enters, target creature gains vigilance until end of turn. Mill a card. It explores.')], []], battlefield: [[ox('Bear')], []] });
    t.cast(0, 'Test Guide', aimAt(['Test Bear']));
    expect([countersOf(t, 'Test Bear'), countersOf(t, 'Test Guide')]).toStrictEqual([1, 0]);
  });
});

describe('F84: "it connives" after another creature was named', () => {
  it('is that creature, not the one that entered (CR 608.2c, 701.50a)', () => {
    const boss = being('Boss', 'Human', '1/1', 'Whenever another creature you control enters, target creature you control gains vigilance until end of turn. It connives.');
    const t = playTable({ libraries: [lands(), lands()], hands: [[ox('Ox'), ox('Elk')], []], battlefield: [[boss, ox('Bear')], []] });
    t.cast(0, 'Test Ox', both(aimAt(['Test Bear']), pick('Test Elk')));
    expect([countersOf(t, 'Test Bear'), countersOf(t, 'Test Ox')]).toStrictEqual([1, 0]);
  });
});

describe('F85: a cost reduced by what a graveyard holds', () => {
  it('counts the colors of the creature cards there (CR 601.2f)', () => {
    const t = playTable({ graveyards: [[creature('Test Red', '{R}', 1, 1), creature('Test Green', '{G}', 1, 1)], []] });
    expect(counted(t.sc.state, t.sc.lib, { colorsAmong: { types: ['creature'], zone: 'graveyard', controller: 'you' } }, 0, null, 0)).toBe(2);
  });
});

describe('F86: a cost reduced by the greatest power of two groups', () => {
  it('looks at both (CR 601.2f)', () => {
    const t = playTable({ battlefield: [[ox('Ox', 2)], []], graveyards: [[ox('Elk', 8)], []] });
    expect(counted(t.sc.state, t.sc.lib, { total: 'power', of: { types: ['creature'], controller: 'you' }, greatest: true, also: { types: ['creature'], zone: 'graveyard', controller: 'you' } }, 0, null, 0)).toBe(8);
  });
});

describe('F90: "one or more creatures you control attack and aren\'t blocked, those creatures get +1/+1"', () => {
  it('is all of them (CR 509.3g, 603.2c)', () => {
    const horn = thing('Horn', 'Enchantment', "Whenever one or more creatures you control attack and aren't blocked, those creatures get +1/+1 until end of turn.");
    const t = playTable({ libraries: [lands(), lands()], battlefield: [[horn, ox('Ox'), ox('Elk')], []] });
    fight(t, [['Test Ox', 1], ['Test Elk', 1]]);
    expect(t.life(1)).toBe(34);
  });
});

describe('F91: "if you put two or more +1/+1 counters on creatures this way"', () => {
  it('does not count counters of another kind', () => {
    const drawn = (kind: string): number => order('Put two ' + kind + ' counters on target creature. If you put two or more +1/+1 counters on creatures this way, draw a card.', { battlefield: [[ox('Ox')], []] }, aimAt(['Test Ox'])).hand(0).length;
    expect([drawn('+1/+1'), drawn('charge')]).toStrictEqual([1, 0]);
  });
});

describe('F92: "a creature with the greatest mana value among permanents they control"', () => {
  it('is no creature when something else has it', () => {
    const left = (cost: string): number => order('Target opponent sacrifices a creature with the greatest mana value among permanents they control.', { battlefield: [[], [creature('Test Ox', cost, 2, 2), written('Test Relic', 'Artifact', '{8}', '')]] }, aimAt([1])).sc.state.zones.battlefield.length;
    expect([left('{2}'), left('{8}')]).toStrictEqual([2, 1]);
  });
});

describe('F93, F94: a vote for permanents, and what is then said of creatures', () => {
  const words = 'Starting with you, each player votes for a permanent. If no creature got votes, each player draws a card. Destroy each creature with the most votes or tied for most votes.';
  const after = (name: string): [string, number] => {
    const t = order(words, { battlefield: [[ox('Ox'), thing('Relic', 'Artifact', '')], []] }, pick(name));
    return [t.sc.find(name).zone, t.hand(1).length];
  };
  it('asks whether it was a creature (CR 701.38b)', () => {
    expect([after('Test Ox'), after('Test Relic')]).toStrictEqual([['graveyard', 0], ['battlefield', 1]]);
  });
});

describe('F98: "create that many tokens, then you gain that much life"', () => {
  it('is the counters the creature had, also once tokens were spoken of (CR 603.10a, 608.2h)', () => {
    const ox3 = placed(ox('Ox'), { counters: { '+1/+1': 3 } });
    const heir = thing('Heir', 'Enchantment', 'Whenever a creature you control dies, if it had one or more counters on it, create that many 1/1 white Soldier creature tokens, then you gain that much life.');
    const t = order('Destroy target creature.', { battlefield: [[heir, ox3], []] }, aimAt(['Test Ox']));
    expect([t.sc.state.zones.battlefield.length, t.life(0)]).toStrictEqual([4, 43]);
  });
});

describe('F101: "each other player" and "each opponent" in one text', () => {
  it('are told apart (CR 608.2c, 102.2)', () => {
    const t = order('Target player draws a card. Each other player loses 1 life. Each opponent discards a card.', { players: 3, hands: [[ox('Ox')], [], [ox('Elk')]] }, aimAt([1]));
    expect([lives(t), t.sc.state.players.map((_p, i) => t.hand(i).length)]).toStrictEqual([[39, 40, 39], [1, 0, 0]]);
  });
});
