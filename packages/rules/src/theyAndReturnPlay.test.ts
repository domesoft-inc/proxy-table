// "They" for the one player an event names (text/sameWords.ts), permanents returned by choice
// (grammar/zoneMove.ts, CR 608.2d), colours said with "or" (grammar/filter.ts, CR 105.2), and two
// kinds of counters put at once (CR 122.6), read and played.
import { describe, expect, it } from 'vitest';
import { advance } from './testing/advance.js';
import { aimAt, countersOf, pick, playTable, readCard, readings, written } from './testing/play.js';
import { basic } from './testing/scenario.js';

const lib = Array.from({ length: 12 }, () => basic('Forest'));
const seat = (text: string): ReturnType<typeof readCard> => readCard('Test Seat', 'Enchantment', '{1}', text);
const man = (name: string, cost: string): ReturnType<typeof readCard> => readCard(name, 'Creature — Human', cost, '', '2/2');
const spell = (text: string, name = 'Test Deed', cost = '{1}'): ReturnType<typeof readCard> => readCard(name, 'Instant', cost, text);

describe('"they" is left by hand where it could be somebody or something else', () => {
  it.each([
    'Whenever a player attacks with two or more creatures, they gain 2 life.',
    'Whenever one or more creatures you control attack, they lose 2 life.',
    'Whenever a creature an opponent controls attacks, they gain two life each.',
    'When ~ enters, return a permanent an opponent controls to its owner\'s hand.',
    'When ~ enters, destroy target red and green creature.',
  ])('%s', (text) => {
    expect(readings(written('Test Card', 'Creature — Elf', '{1}', text, { pt: '1/1' }))).not.toContain('understood');
  });
});

describe('"they" after an event about one player', () => {
  it('that player loses the life, and it is their permanents that are counted', () => {
    const t = playTable({ libraries: [lib, lib], hands: [[spell('Target opponent draws a card.')], []], battlefield: [[seat('Whenever an opponent draws a card, they lose 2 life.'), man('Test Mine', '{W}')], []] });
    t.cast(0, 'Test Deed', aimAt([1]));
    expect([t.life(0), t.life(1)]).toStrictEqual([40, 38]);
    const u = playTable({ libraries: [lib, lib], battlefield: [[seat("At the beginning of each player's end step, ~ deals X damage to that player, where X is the number of creatures they control."), man('Test A', '{W}'), man('Test B', '{W}')], [man('Test C', '{W}')]] });
    const n = u.sc.state.turn.number;
    advance(u, (s) => s.turn.number > n + 1);
    expect([u.life(0), u.life(1)]).toStrictEqual([38, 39]);
  });
  it('a spell of theirs that is cast or copied', () => {
    const t = playTable({ hands: [[spell('You gain 1 life.')], []], battlefield: [[], [seat('Whenever an opponent casts or copies an instant or sorcery spell, they lose 3 life.')]] });
    t.cast(0, 'Test Deed');
    expect([t.life(0), t.life(1)]).toStrictEqual([38, 40]);
  });
});

describe('a permanent of yours returned to its owner\'s hand', () => {
  it('any permanent, chosen as it resolves; another: not the source', () => {
    const t = playTable({ hands: [[readCard('Test Bird', 'Creature — Bird', '{W}', "When ~ enters, return a permanent you control to its owner's hand.", '3/3'), readCard('Test Cat', 'Creature — Cat', '{W}', "When ~ enters, sacrifice it unless you return another creature you control to its owner's hand.", '3/3')], []], battlefield: [[basic('Plains')], [man('Test Foe', '{W}')]] });
    let from: string[] = [];
    t.cast(0, 'Test Bird', (p, x) => { if (p.body.k === 'chooseObjects') from = t.names(p.body.from); return pick('Plains')(p, x); });
    expect([from.sort(), t.sc.find('Plains').zone]).toStrictEqual([['Plains', 'Test Bird'], 'hand']);
    t.cast(0, 'Test Cat', (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined));
    expect([t.sc.find('Test Bird').zone, t.sc.find('Test Cat').zone]).toStrictEqual(['hand', 'battlefield']);
  });
  it('red or green: a creature that is neither is not offered', () => {
    const t = playTable({ hands: [[spell("Return a red or green creature you control to its owner's hand.")], []], battlefield: [[man('Test Red', '{R}'), man('Test Green', '{G}'), man('Test White', '{W}')], []] });
    let from: string[] = [];
    t.cast(0, 'Test Deed', (p) => { if (p.body.k === 'chooseObjects') from = t.names(p.body.from); return undefined; });
    expect(from.sort()).toStrictEqual(['Test Green', 'Test Red']);
  });
});

it('two kinds of counters go on the same target; "if it\'s red" asks about it', () => {
  const t = playTable({ hands: [[spell('Put two +1/+1 counters and a trample counter on target creature.'), spell("Destroy target creature if it's red.", 'Test Kill'), spell("Destroy target creature if it's red.", 'Test Again')], []], battlefield: [[man('Test Red', '{R}'), man('Test White', '{W}')], []] });
  t.cast(0, 'Test Deed', aimAt(['Test Red']));
  expect([countersOf(t, 'Test Red'), countersOf(t, 'Test Red', 'trample')]).toStrictEqual([2, 1]);
  t.cast(0, 'Test Kill', aimAt(['Test White']));
  t.cast(0, 'Test Again', aimAt(['Test Red']));
  expect([t.sc.find('Test White').zone, t.sc.find('Test Red').zone]).toStrictEqual(['battlefield', 'graveyard']);
});
