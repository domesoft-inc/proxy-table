// Each reveals the top card and loses life by the other's; each exiles until a nonland card and an opponent
// takes one out (CR 608.2d); a name shared with another object (CR 201.2a, 603.4); an Aura moved to the
// token just made (CR 303.4, 701.3a); base power and toughness become another's (CR 613.4b); cards for
// the damage dealt to a player this turn (CR 120.3).
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { aimAt, both, countNamed, fight, playTable, readCard, readings, say, written, type Chooser, type PlayTable } from './testing/play.js';
import { basic, creature, placed, type CardSpec } from './testing/scenario.js';

const wall = (name: string, cost: string) => creature(name, cost, 1, 6);
const top = (card: CardSpec) => [card];

describe('each loses life by the card the other revealed', () => {
  const duelist = () => readCard('Test Duelist', 'Sorcery', '{B}', 'You and target opponent each reveal the top card of your library. You each lose life equal to the mana value of the card revealed by the other player. You each put the card you revealed into your hand.');
  const go = (mine: CardSpec[], theirs: CardSpec[]) => {
    const t = playTable({ players: 3, battlefield: [[], [], []], hands: [[duelist()], [], []], libraries: [mine, [], theirs] });
    const before = [t.life(0), t.life(2)];
    t.cast(0, 'Test Duelist', aimAt([2]));
    return { lost: [before[0]! - t.life(0), before[1]! - t.life(2)], hands: [t.names(t.hand(0)), t.names(t.hand(2))] };
  };
  it('the numbers cross over, the cards do not', () => {
    expect(go(top(wall('Test Two', '{2}')), top(wall('Test Five', '{4}{G}')))).toStrictEqual({ lost: [5, 2], hands: [['Test Two'], ['Test Five']] });
  });
  it('a land costs nothing, and so does an empty library', () => {
    expect(go(top(basic('Island')), top(wall('Test Five', '{4}{G}')))).toStrictEqual({ lost: [5, 0], hands: [['Island'], ['Test Five']] });
    expect(go(top(wall('Test Two', '{2}')), [])).toStrictEqual({ lost: [0, 2], hands: [['Test Two'], []] });
  });
});

describe('each player exiles until a nonland card', () => {
  const pair = () => readCard('Test Pair', 'Sorcery', '{R}', 'Each player exiles cards from the top of their library until they exile a nonland card. An opponent chooses a nonland card exiled this way. You may cast up to two spells from among the other cards exiled this way without paying their mana costs.');
  const start = () => playTable({ players: 4, battlefield: [[], [], [], []], hands: [[pair()], [], [], []],
    libraries: [[basic('Forest'), wall('Test A', '{3}'), wall('Test Under', '{1}')], [wall('Test B', '{4}')], [basic('Island'), basic('Island'), wall('Test C', '{5}')], [wall('Test D', '{6}')]].map((l) => l) });
  const nonland = ['Test A', 'Test B', 'Test C', 'Test D'];
  const play = (t: PlayTable, out: string, want: string[]) => {
    const asked: number[] = []; const offers: string[][] = [];
    t.cast(0, 'Test Pair', (p, tt) => {
      if (p.title === 'choosing one of them') { asked.push(p.seat); return p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.filter((id) => tt.names([id])[0] === out) } : undefined; }
      if (p.body.k === 'chooseObjects' && p.seat === 0) {
        const names = tt.names(p.body.from); offers.push(names);
        return { k: 'chooseObjects', objs: p.body.from.filter((id) => tt.names([id])[0] === want.find((w) => names.includes(w))).slice(0, 1) };
      }
      return p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined;
    });
    return { asked, offers };
  };
  it('an opponent takes one out; two of the others are cast, no third', () => {
    const t = start();
    const { asked } = play(t, 'Test D', nonland);
    expect(asked).toHaveLength(1);
    expect(asked[0]).not.toBe(0);
    expect(nonland.filter((n) => countNamed(t, n) > 0)).toHaveLength(2);
    expect(countNamed(t, 'Test D')).toBe(0);
    expect(t.names(t.sc.state.zones.exile)).toContain('Test D');
    expect(t.names(t.sc.state.zones.exile)).not.toContain('Test Under');
  });
  it('the one taken out is never offered to be cast', () => {
    const { offers } = play(start(), 'Test A', []);
    expect(offers.flat()).not.toContain('Test A');
    expect(offers.flat()).toContain('Test B');
  });
});

describe('a name shared with another', () => {
  const project = () => readCard('Test Project', 'Enchantment', '{3}{G}', "Whenever a nontoken creature you control enters, if it doesn't have the same name as another creature you control or a creature card in your graveyard, draw a card.");
  const elk = () => creature('Test Elk', '{1}', 3, 3);
  const drawn = (more: { board?: CardSpec[]; yard?: CardSpec[]; theirs?: CardSpec[] }) => {
    const t = playTable({ battlefield: [[placed(project(), {}), ...(more.board ?? []).map((c) => placed(c, {}))], (more.theirs ?? []).map((c) => placed(c, {}))], hands: [[elk()], []], graveyards: [more.yard ?? [], []], libraries: [[basic('Forest'), basic('Forest')], []] });
    t.d.act(0, { t: 'cast', obj: t.hand(0)[0]!, face: 'front' });
    t.settle();
    return t.hand(0).length;
  };
  it('asks your battlefield and your graveyard, and nobody else\'s', () => {
    expect([drawn({}), drawn({ board: [elk()] }), drawn({ yard: [elk()] }), drawn({ theirs: [elk()] }), drawn({ yard: [wall('Test Wall', '{1}')] })]).toStrictEqual([1, 0, 0, 1, 1]);
  });
});

describe('an Aura moved to the token', () => {
  const chosen = () => readCard('Test Chosen', 'Creature — Cat', '{2}{W}', 'Whenever an enchantment you control enters, create a 2/2 white Cat creature token. If that enchantment is an Aura, you may attach it to the token.', '3/3');
  const go = (card: CardSpec, yes: boolean, name = 'Test Wings') => {
    const t = playTable({ battlefield: [[placed(chosen(), {}), placed(creature('Test Ox', '{1}', 5, 5), {})], []], hands: [[card], []] });
    t.cast(0, name, both(aimAt(['Test Ox']), say(yes)));
    const cat = t.sc.state.zones.battlefield.find((id) => t.names([id])[0] === 'Cat')!;
    return [chars(t.sc.state, t.sc.lib, cat).power, chars(t.sc.state, t.sc.lib, t.sc.id('Test Ox')).power];
  };
  const aura = () => readCard('Test Wings', 'Enchantment — Aura', '{W}', 'Enchant creature\nEnchanted creature gets +1/+1.');
  it('if wanted, and only an Aura', () => {
    expect(go(aura(), true)).toStrictEqual([3, 5]);
    expect(go(aura(), false)).toStrictEqual([2, 6]);
    expect(go(readCard('Test Shrine', 'Enchantment', '{W}', 'You have no maximum hand size.'), true, 'Test Shrine')).toStrictEqual([2, 5]);
  });
});

describe('base power and toughness become its own', () => {
  const elder = () => readCard('Test Elder', 'Creature — Dragon', '{3}{G}{U}', "Whenever Test Elder attacks, you may have the base power and toughness of other creatures you control become equal to Test Elder's power and toughness until end of turn.", '4/7');
  it('both numbers, each its own, of the others', () => {
    const t = playTable({ battlefield: [[placed(elder(), {}), placed(creature('Test Ox', '{1}', 1, 1), {})], [placed(creature('Test Yak', '{1}', 1, 1), {})]] });
    const seen: unknown[] = [];
    const size = (n: string) => { const d = chars(t.sc.state, t.sc.lib, t.sc.id(n)); return [d.power, d.toughness]; };
    const choose: Chooser = (p) => { if (p.body.k === 'yesNo') return { k: 'yesNo', yes: true }; if (p.body.k === 'blockers') seen.push(size('Test Ox'), size('Test Yak'), size('Test Elder')); return undefined; };
    fight(t, [['Test Elder', 1]], [], choose);
    seen.push(size('Test Ox'));
    expect(seen.slice(-1)).toStrictEqual([[4, 7]]);
    expect(size('Test Yak')).toStrictEqual([1, 1]);
  });
});

describe('cards for the damage dealt to a player this turn', () => {
  const dragon = () => readCard('Test Dragon', 'Creature — Dragon', '{5}{R}', 'When this creature enters, you may discard your hand and draw cards equal to the damage dealt to target opponent this turn.', '7/5');
  const bolt = (n: number) => readCard('Test Bolt', 'Instant', '{R}', 'Test Bolt deals ' + n + ' damage to any target.');
  it('all damage to that one, life lost without damage not counted', () => {
    const t = playTable({ players: 3, battlefield: [[], [], []], hands: [[bolt(3), readCard('Test Drain', 'Instant', '{B}', 'Each opponent loses 4 life.'), dragon(), basic('Forest')], [], []], libraries: [Array.from({ length: 9 }, () => basic('Island')), [], []] });
    t.cast(0, 'Test Bolt', aimAt([1]));
    t.cast(0, 'Test Drain');
    t.cast(0, 'Test Dragon', both(aimAt([1]), say(true)));
    expect(t.names(t.hand(0))).toStrictEqual(['Island', 'Island', 'Island']);
  });
});

describe('near misses stay with the players', () => {
  it.each([
    'When Test Odd enters, create a 2/2 white Cat creature token. If that enchantment is an Aura, you may attach it to the token.',
    "At the beginning of your upkeep, if it doesn't have the same name as another creature you control, draw a card.",
    "Whenever one or more creatures you control enter, if it doesn't have the same name as another creature you control, draw a card.",
    'When Test Odd enters, each player exiles cards from the top of their library until they exile a nonland card. An opponent chooses a land card exiled this way. You may cast up to two spells from among the other cards exiled this way without paying their mana costs.',
    'When Test Odd enters, you and target opponent each reveal the top card of your library. You each lose life equal to the mana value of the card you revealed.',
  ])('%s', (text) => {
    expect(readings(written('Test Odd', 'Creature — Bird', '{3}{U}', text, { pt: '2/2' }))).toStrictEqual(['none']);
  });
});
