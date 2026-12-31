// Readings that played as if right and were not, found by playing forty more cards of the precons one by
// one, each with an invented card of the same wording: what is asked and how it is said, "if it was an
// artifact" of a commander that went elsewhere, questions whose answer changes nothing, and costs that nobody could pay.
import { describe, expect, it } from 'vitest';
import { legalActions } from './engine.js';
import { aimAt, both, countersOf, fight, pick, playTable, readCard, say, type Chooser, type PlayTable } from './testing/play.js';
import { asCommander, basic, creature, placed, type CardSpec, type Placement } from './testing/scenario.js';

const being = (name: string, type: string, pt: string, text = '', cost = '{1}'): CardSpec => readCard(name, 'Creature — ' + type, cost, text, pt);
const ox = (name = 'Test Ox', p = 2, t = 2): CardSpec => creature(name, '{1}', p, t);
const spell = (name: string, text: string, cost = '{1}'): CardSpec => readCard(name, 'Instant', cost, text);
const rock = (name = 'Test Rock', text = ''): CardSpec => readCard(name, 'Artifact', '{1}', text);
const lands = (n: number): CardSpec[][] => Array.from({ length: n }, () => Array.from({ length: 9 }, () => basic('Plains')));
const board = (t: PlayTable): string[] => t.names(t.sc.state.zones.battlefield);
const lives = (t: PlayTable): number[] => t.sc.state.players.map((p) => p.life);
const asked = (t: PlayTable, k: string): number => t.asked.filter((p) => p.body.k === k).length;
const modes = (...chosen: number[]): Chooser => (p) => (p.body.k === 'modes' ? { k: 'modes', modes: chosen } : undefined);

describe('the colour of "that much mana of any one color" is asked with the amount (CR 608.2d, 106.1)', () => {
  const ray = (p: number): CardSpec => readCard('Test Ray', 'Legendary Creature — Hero', '{1}', "Flying\nWhenever Test Ray deals combat damage to a player, add that much mana of any one color. Until end of turn, you don't lose this mana as steps and phases end.", p + '/3');
  const hit = (p: number): [string | undefined, string[]] => {
    const t = playTable({ libraries: lands(2), pools: ['', ''], battlefield: [[ray(p)], []] });
    fight(t, [['Test Ray', 1]], [], modes(4));
    expect([t.sc.state.turn.step, lives(t)]).toStrictEqual(['main2', [40, 40 - p]]);
    const q = t.asked.find((x) => x.body.k === 'modes');
    return [q?.body.k === 'modes' ? q.body.texts[4] : undefined, (t.sc.state.players[0]?.pool ?? []).map((u) => u.type)];
  };
  it('each choice shows all of the mana, and the mana is kept until the second main phase', () => {
    expect(hit(3)).toStrictEqual(['Add {G}{G}{G}', ['G', 'G', 'G']]);
    expect(hit(1)).toStrictEqual(['Add {G}', ['G']]);
  });
  it('a large amount is said as a number', () => {
    expect(hit(12)[0]).toBe('Add {G} 12 times');
  });
});

describe('"If it was an artifact" of a permanent that was returned (CR 608.2h, 903.9b)', () => {
  const saver = being('Test Saver', 'Hero', '2/2', "Flash\nFlying\nWhen Test Saver enters, return up to one other target artifact or creature you control to its owner's hand. If it was an artifact, put a +1/+1 counter on Test Saver.");
  const rescue = (what: Placement, name: string | null, move = true): [number, string[], string[]] => {
    const t = playTable({ libraries: lands(2), battlefield: [[what], []], hands: [[saver], []] });
    t.cast(0, 'Test Saver', both(aimAt(name === null ? [] : [name]), (p) => (p.body.k === 'commanderToCommand' ? { k: 'commanderToCommand', move } : undefined)));
    return [countersOf(t, 'Test Saver'), t.names(t.hand(0)), t.names(t.sc.state.zones.command)];
  };
  const chief = asCommander(readCard('Test Chief', 'Legendary Artifact Creature — Golem', '{2}', '', '2/2'));
  it('a commander that its owner puts into the command zone was an artifact all the same', () => {
    expect(rescue(chief, 'Test Chief')).toStrictEqual([1, [], ['Test Chief']]);
    expect(rescue(chief, 'Test Chief', false)).toStrictEqual([1, ['Test Chief'], []]);
  });
  it('one that was no artifact, and none at all, give nothing', () => {
    expect(rescue(asCommander(readCard('Test Boss', 'Legendary Creature — Ogre', '{2}', '', '2/2')), 'Test Boss')).toStrictEqual([0, [], ['Test Boss']]);
    expect(rescue(rock(), null)).toStrictEqual([0, [], []]);
    expect(rescue(rock(), 'Test Rock')).toStrictEqual([1, ['Test Rock'], []]);
  });
  it('"returned to its owner\'s hand this way" still asks where it went', () => {
    const t = playTable({ libraries: lands(2), battlefield: [[chief], []], hands: [[spell('Test Recall', "Return target permanent to its owner's hand. If an artifact was returned to its owner's hand this way, you gain 3 life.")], []] });
    t.cast(0, 'Test Recall', both(aimAt(['Test Chief']), (p) => (p.body.k === 'commanderToCommand' ? { k: 'commanderToCommand', move: true } : undefined)));
    expect(lives(t)).toStrictEqual([40, 40]);
  });
});

describe('"blight 1" and other counters put on what is chosen: the question says so (CR 608.2d, 701.68a)', () => {
  const ask = (text: string, c?: Chooser): [string[], number, number] => {
    const t = playTable({ libraries: lands(2), battlefield: [[ox('Ox A', 5, 5), ox('Ox B', 5, 5)], [ox('Theirs')]], hands: [[spell('Test Act', text)], []] });
    t.cast(0, 'Test Act', c ?? pick('Ox B'));
    return [t.asked.flatMap((p) => (p.body.k === 'chooseObjects' ? [p.body.text] : [])), countersOf(t, 'Ox B', '-1/-1'), countersOf(t, 'Ox B')];
  };
  it('what kind of counter, and how many', () => {
    expect(ask('Draw a card and blight 1. (Put a -1/-1 counter on a creature you control.)')).toStrictEqual([['Choose one of these to put a -1/-1 counter on.'], 1, 0]);
    expect(ask('Blight 2. (Put two -1/-1 counters on a creature you control.)')).toStrictEqual([['Choose one of these to put 2 -1/-1 counters on.'], 2, 0]);
  });
  it('with one creature there is nothing to ask', () => {
    const t = playTable({ libraries: lands(2), battlefield: [[ox()], [ox('Theirs')]], hands: [[spell('Test Act', 'Blight 1. (Put a -1/-1 counter on a creature you control.)')], []] });
    t.cast(0, 'Test Act');
    expect([asked(t, 'chooseObjects'), countersOf(t, 'Test Ox', '-1/-1')]).toStrictEqual([0, 1]);
  });
});

describe('the order of abilities that are the same one is not asked for (CR 603.3b)', () => {
  const draw = (n: string): CardSpec => spell('Test Insight', 'Draw ' + n + ' cards.');
  const sage = (text: string, counters = 0): Placement => placed(readCard('Test Sage', 'Legendary Creature — Hero', '{1}', text, '3/3'), counters > 0 ? { counters: { '+1/+1': counters } } : {});
  it('one permanent\'s "whenever you draw a card" five times over', () => {
    const t = playTable({ libraries: lands(2), battlefield: [[sage('First strike\nWhenever you draw a card, put a +1/+1 counter on Test Sage.\nWhen the tenth +1/+1 counter is put on Test Sage, you draw five cards and gain 5 life.', 8)], []], hands: [[draw('two')], []] });
    t.cast(0, 'Test Insight');
    expect([countersOf(t, 'Test Sage'), t.hand(0).length, lives(t), asked(t, 'orderTriggers')]).toStrictEqual([15, 7, [45, 40], 0]);
  });
  it('with a target each of them still asks for its own', () => {
    const t = playTable({ libraries: lands(2), battlefield: [[sage('Whenever you draw a card, put a +1/+1 counter on target creature.'), ox()], []], hands: [[draw('two')], []] });
    let first = true;
    t.cast(0, 'Test Insight', (p, x) => { if (p.body.k !== 'targets') return undefined; const a = aimAt([first ? 'Test Sage' : 'Test Ox'])(p, x); first = false; return a; });
    expect([countersOf(t, 'Test Sage'), countersOf(t, 'Test Ox'), asked(t, 'targets'), asked(t, 'orderTriggers')]).toStrictEqual([1, 1, 2, 0]);
  });
  it('abilities that speak of what each was triggered by are still put in order', () => {
    const t = playTable({ libraries: lands(2), battlefield: [[readCard('Test Watch', 'Enchantment', '{1}', 'Whenever a creature dies, you gain life equal to its power.'), ox('Ox A', 1, 1), ox('Ox B', 3, 3)], []], hands: [[spell('Test Wipe', 'Destroy all creatures.')], []] });
    t.cast(0, 'Test Wipe');
    expect([asked(t, 'orderTriggers'), lives(t)]).toStrictEqual([1, [44, 40]]);
  });
  it('so are two different abilities, and those of two permanents', () => {
    const both2 = playTable({ libraries: lands(2), battlefield: [[sage('Whenever you draw a card, put a +1/+1 counter on Test Sage.\nWhenever you draw a card, you gain 1 life.')], []], hands: [[spell('Test Insight', 'Draw a card.')], []] });
    both2.cast(0, 'Test Insight');
    const text = 'Whenever you draw a card, put a +1/+1 counter on this creature.';
    const two = playTable({ libraries: lands(2), battlefield: [[being('Test Ape', 'Ape', '1/1', text), being('Test Bat', 'Bat', '1/1', text)], []], hands: [[spell('Test Insight', 'Draw a card.')], []] });
    two.cast(0, 'Test Insight');
    expect([asked(both2, 'orderTriggers'), asked(two, 'orderTriggers')]).toStrictEqual([1, 1]);
  });
});

describe('replacement effects whose order changes nothing are not asked about (CR 616.1)', () => {
  const giant = (name: string, how: string): CardSpec => being(name, 'Giant', '4/4', 'If another source you control would deal damage to an opponent or a permanent an opponent controls, it deals ' + how + ' instead.');
  const strike = (...more: CardSpec[]): [number[], number] => {
    const t = playTable({ libraries: lands(2), battlefield: [[...more, ox()], []] });
    fight(t, [['Test Ox', 1]]);
    return [lives(t), asked(t, 'replacement')];
  };
  it('"that much damage plus 1" twice over', () => {
    expect(strike(giant('Giant A', 'that much damage plus 1'))).toStrictEqual([[40, 37], 0]);
    expect(strike(giant('Giant A', 'that much damage plus 1'), giant('Giant B', 'that much damage plus 1'))).toStrictEqual([[40, 36], 0]);
    expect(strike(giant('Giant A', 'that much damage plus 1'), giant('Giant B', 'that much damage plus 2'))).toStrictEqual([[40, 35], 0]);
  });
  it('"double that damage" twice over', () => {
    expect(strike(giant('Giant A', 'double that damage'), giant('Giant B', 'double that damage'))).toStrictEqual([[40, 32], 0]);
  });
  it('plus 1 and double are asked about: the order matters', () => {
    expect(strike(giant('Giant A', 'that much damage plus 1'), giant('Giant B', 'double that damage'))).toStrictEqual([[40, 34], 1]);
  });
});

describe('a cost that cannot be paid at all is not begun (CR 601.2h, 602.2b, 118.3)', () => {
  const offers = (t: PlayTable, name: string): number => legalActions(t.sc.state, t.sc.lib, 0).filter((h) => h.obj === t.sc.id(name)).length;
  const shut = (text: string): CardSpec => readCard('Test Ward', 'Enchantment', '{1}', text);
  const sprout = placed(being('Test Sprout', 'Elf Druid', '0/2', '{T}: Add {G}.\nPut a -1/-1 counter on this creature: Untap this creature.'), { tapped: true });
  const free = (t: PlayTable, name: string, ability: number): string => { const before = t.sc.state; const why = t.d.refuse(0, { t: 'activate', obj: t.sc.id(name), ability }); expect(t.sc.state).toBe(before); return why; };
  it('"Put a -1/-1 counter on this creature" where none can be put', () => {
    const t = playTable({ battlefield: [[sprout, shut("Creatures you control can't have counters put on them.")], []] });
    expect([offers(t, 'Test Sprout'), free(t, 'Test Sprout', 1)]).toStrictEqual([0, 'You cannot pay this cost: Put a -1/-1 counter on Test Sprout.']);
  });
  it('and where one can, it untaps, also as its last act', () => {
    const t = playTable({ battlefield: [[sprout], []] });
    t.activate(0, 'Test Sprout', 1);
    expect([countersOf(t, 'Test Sprout', '-1/-1'), t.sc.find('Test Sprout').status.tapped]).toStrictEqual([1, false]);
    t.activate(0, 'Test Sprout', 1);
    expect([board(t), t.sc.state.zones.stack]).toStrictEqual([[], []]);
  });
  it('a sacrifice, a discard, life', () => {
    const altar = rock('Test Altar', 'Sacrifice a creature: You gain 1 life.\nDiscard two cards: You gain 1 life.\nPay 5 life: Draw a card.');
    const t = playTable({ life: [4, 40], libraries: lands(2), battlefield: [[altar], []], hands: [[ox()], []] });
    expect([0, 1, 2].map((i) => free(t, 'Test Altar', i))).toStrictEqual(['You cannot pay this cost: Sacrifice a creature.', 'You cannot pay this cost: Discard 2 cards.', 'You cannot pay this cost: Pay 5 life.']);
    const u = playTable({ life: [6, 40], libraries: lands(2), battlefield: [[altar, ox('Test Yak')], []], hands: [[ox(), ox('Test Cow')], []] });
    for (const i of [0, 1, 2]) u.activate(0, 'Test Altar', i);
    expect([lives(u), u.hand(0).length, board(u)]).toStrictEqual([[3, 40], 1, ['Test Altar']]);
  });
  it('without the mana the ability may still be begun: mana can be made on the way (CR 602.2b, 601.2g)', () => {
    const t = playTable({ pools: ['', ''], libraries: lands(2), battlefield: [[rock('Test Tome', '{1}: Draw a card.')], []] });
    t.d.act(0, { t: 'activate', obj: t.sc.id('Test Tome'), ability: 0 });
    expect(t.sc.state.pending?.prompts[0]?.body.k).toBe('pay');
  });
  const seraph = readCard('Test Seraph', 'Legendary Creature — Angel', '{4}{W}{W}{W}', "You may pay {W} and tap four untapped creatures you control with flying rather than pay this spell's mana cost.\nFlying, lifelink", '7/7');
  const birds = (n: number): CardSpec[] => Array.from({ length: n }, (_, i) => being('Bird ' + i, 'Bird', '1/1', 'Flying'));
  it('an alternative cost that cannot be paid is not among the ways', () => {
    const t = playTable({ libraries: lands(2), battlefield: [birds(3), []], hands: [[seraph], []] });
    t.cast(0, 'Test Seraph');
    expect([asked(t, 'modes'), board(t).length]).toStrictEqual([0, 4]);
    const u = playTable({ libraries: lands(2), battlefield: [birds(4), []], hands: [[seraph], []] });
    u.cast(0, 'Test Seraph', modes(1));
    expect([asked(u, 'modes'), u.sc.state.zones.battlefield.filter((id) => u.sc.state.objects[id]?.status.tapped).length]).toStrictEqual([1, 4]);
  });
  it('a spell none of whose costs can be paid is refused', () => {
    const rite = readCard('Test Rite', 'Sorcery', '{1}', 'As an additional cost to cast this spell, pay 5 life.\nDraw two cards.');
    const t = playTable({ life: [4, 40], libraries: lands(2), hands: [[rite], []] });
    expect([offers(t, 'Test Rite'), t.d.refuse(0, { t: 'cast', obj: t.sc.id('Test Rite'), face: 'front' })]).toStrictEqual([0, 'You cannot pay this cost: Pay 5 life.']);
  });
  it('nor is it offered by "you may cast a Hero spell from your hand without paying its mana cost" (CR 118.9d)', () => {
    const plan = readCard('Test Plan', 'Sorcery', '{X}{U}', 'Draw X cards. If X is 5 or more, you may cast a Hero spell from your hand without paying its mana cost.');
    const hero = readCard('Test Hero', 'Creature — Human Hero', '{4}', 'As an additional cost to cast this spell, sacrifice an artifact.\nFlying', '3/3');
    const go = (x: number, yes: boolean, ...field: CardSpec[]): [number, string[]] => {
      const t = playTable({ libraries: lands(2), battlefield: [field, []], hands: [[plan, hero], []] });
      t.cast(0, 'Test Plan', both((p) => (p.body.k === 'x' ? { k: 'x', x } : undefined), say(yes), (p, q) => (yes && p.body.k === 'chooseObjects' && p.body.max > 0 && p.body.min === 0 ? pick('Test Hero')(p, q) : undefined)));
      // (With no card that can be cast its player is only told so.)
      return [t.asked.filter((p) => p.body.k === 'yesNo' || (p.body.k === 'chooseObjects' && p.body.max > 0)).length, board(t)];
    };
    expect(go(5, true)).toStrictEqual([0, []]);
    expect(go(5, true, rock())[1]).toStrictEqual(['Test Hero']);
    expect(go(5, false, rock())).toStrictEqual([1, ['Test Rock']]);
    expect(go(4, true, rock())).toStrictEqual([0, ['Test Rock']]);
  });
});
