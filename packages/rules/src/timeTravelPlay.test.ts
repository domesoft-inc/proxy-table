// Time travel and what gives or takes time counters and suspend (CR 701.56, 702.62) from card text to the table.
import { describe, expect, it } from 'vitest';
import { decide, newMemory } from './bot/index.js';
import type { Answer, Prompt } from './prompts.js';
import { countNamed, playTable, readCard, readings, written, type PlayTable } from './testing/play.js';
import { basic, creature } from './testing/scenario.js';
import { TIME_LESS_TITLE, TIME_MORE_TITLE } from './promptTitles.js';
import { viewFor } from './view.js';

const woods = Array.from({ length: 20 }, (_x, i) => basic('Forest', 'Spare Wood ' + i));
const lands = (n: number) => Array.from({ length: n }, () => basic('Island'));
const slow = readCard('Test Slow Rite', 'Sorcery', '{5}{U}', 'Suspend 3—{U}\nDraw two cards.');
const relic = readCard('Test Fading Relic', 'Artifact', '{1}', 'Vanishing 3');
const trip = readCard('Test Trip', 'Sorcery', '{0}', 'Time travel.');
const time = (t: PlayTable, name: string) => t.sc.find(name).counters.time ?? 0;
const back = (name: string) => creature(name, '{2}', 2, 2);
/** Uses the one ability that is offered of a card, its questions answered by choose. */
function use(t: PlayTable, name: string, choose?: (p: Prompt) => Answer | undefined): void {
  const act = viewFor(t.sc.state, t.sc.lib, 0).myActions.map((a) => a.action).find((a) => a.t === 'activate' && a.obj === t.sc.id(name));
  t.activate(0, name, act?.t === 'activate' ? act.ability : -1, choose);
}
function suspended(): PlayTable {
  const t = playTable({ hands: [[slow, trip]], battlefield: [[relic, ...lands(2)]], libraries: [woods, woods] });
  t.d.act(0, { t: 'fix', op: { op: 'counters', on: { obj: t.sc.id('Test Fading Relic') }, kind: 'time', delta: 3 } });
  use(t, 'Test Slow Rite');
  return t;
}

describe('time travel (CR 701.56)', () => {
  it('asks what gets one more and then what of the rest loses one', () => {
    const t = suspended();
    expect([time(t, 'Test Slow Rite'), time(t, 'Test Fading Relic')]).toStrictEqual([3, 3]);
    const asked: string[] = [];
    t.cast(0, 'Test Trip', (p) => {
      if (p.body.k !== 'chooseObjects') return undefined;
      asked.push(p.title);
      return { k: 'chooseObjects', objs: [t.sc.id(asked.length === 1 ? 'Test Fading Relic' : 'Test Slow Rite')] };
    });
    expect(asked).toStrictEqual([TIME_MORE_TITLE, TIME_LESS_TITLE]);
    expect([time(t, 'Test Slow Rite'), time(t, 'Test Fading Relic')]).toStrictEqual([2, 4]);
  });
  it('does nothing and asks nothing when there is nothing with a time counter', () => {
    const t = playTable({ hands: [[trip]], libraries: [woods, woods] });
    t.cast(0, 'Test Trip');
    expect(t.asked.filter((p) => p.body.k === 'chooseObjects')).toStrictEqual([]);
  });
  it('the computer player hurries what is suspended and keeps what fades', () => {
    const t = suspended();
    t.cast(0, 'Test Trip', (p) => {
      if (p.body.k !== 'chooseObjects') return undefined;
      const move = decide(viewFor(t.sc.state, t.sc.lib, 0), newMemory(), { level: 'steady', own: () => undefined, dice: () => 0.99 });
      return move?.t === 'answer' ? move.answer : undefined;
    });
    expect([time(t, 'Test Slow Rite'), time(t, 'Test Fading Relic')]).toStrictEqual([2, 4]);
  });
});

describe('time counters and suspend (CR 702.62)', () => {
  it('Suspend X: X is announced and paid, never 0, and a trigger for each counter that comes off', () => {
    const later = readCard('Test Later Band', 'Creature — Soldier', '{4}{U}', "Suspend X—{X}{U}. X can't be 0.\nWhenever a time counter is removed from this card while it's exiled, create a 1/1 white Soldier creature token.", '2/2');
    const t = playTable({ hands: [[later]], battlefield: [lands(3)], libraries: [woods, woods] });
    use(t, 'Test Later Band', (p) => (p.body.k === 'x' ? { k: 'x', x: 2 } : undefined));
    expect([t.sc.find('Test Later Band').zone, time(t, 'Test Later Band')]).toStrictEqual(['exile', 2]);
    t.d.run((s) => s.turn.active === 0 && s.turn.number > 1 && s.turn.step === 'draw', 600);
    expect([time(t, 'Test Later Band'), countNamed(t, 'Soldier')]).toStrictEqual([1, 1]);
    const poor = playTable({ pools: ['U', ''], hands: [[later]], libraries: [woods, woods] });
    expect(viewFor(poor.sc.state, poor.sc.lib, 0).myActions.filter((a) => a.action.t === 'activate')).toStrictEqual([]);
  });
  it('a card exiled from the hand with as many counters as its mana value has suspend there', () => {
    const well = readCard('Test Well', 'Sorcery', '{0}', "Exile a nonland card from your hand with a number of time counters on it equal to its mana value. If it doesn't have suspend, it gains suspend.");
    const t = playTable({ hands: [[well, back('Test Ox')]], libraries: [woods, woods] });
    t.cast(0, 'Test Well');
    expect([t.sc.find('Test Ox').zone, time(t, 'Test Ox')]).toStrictEqual(['exile', 2]);
    t.d.run((s) => s.turn.active === 0 && s.turn.number > 1 && s.turn.step === 'draw', 600);
    expect(time(t, 'Test Ox')).toBe(1);
  });
  it('the card exiled to pay for an ability gets them', () => {
    const scholar = readCard('Test Scholar', 'Creature — Human', '{1}', "{2}, Exile a nonland card from your hand: Put four time counters on the exiled card. If it doesn't have suspend, it gains suspend.", '1/1');
    const t = playTable({ hands: [[back('Test Ox')]], battlefield: [[scholar, ...lands(2)]], libraries: [woods, woods] });
    use(t, 'Test Scholar');
    expect([t.sc.find('Test Ox').zone, time(t, 'Test Ox')]).toStrictEqual(['exile', 4]);
    t.d.run((s) => s.turn.active === 0 && s.turn.number > 1 && s.turn.step === 'draw', 600);
    expect(time(t, 'Test Ox')).toBe(3);
  });
  it('"target permanent or suspended card" takes either, and no other card in exile', () => {
    const bug = readCard('Test Bug', 'Sorcery', '{0}', 'Remove two time counters from target permanent or suspended card.');
    const t = playTable({ hands: [[slow, bug]], battlefield: [[...lands(1)]], exile: [[back('Test Stray')]], libraries: [woods, woods] } as never);
    use(t, 'Test Slow Rite');
    let offered: string[] = [];
    t.cast(0, 'Test Bug', (p) => {
      if (p.body.k !== 'targets') return undefined;
      offered = t.names((p.body.legal?.[0] ?? []).flatMap((x) => ('obj' in x ? [x.obj] : [])));
      return { k: 'targets', chosen: [[{ obj: t.sc.id('Test Slow Rite') }]] };
    });
    expect(offered.sort()).toStrictEqual(['Island', 'Test Slow Rite']);
    expect(time(t, 'Test Slow Rite')).toBe(1);
  });
  it('is read whole or not at all', () => {
    const all = (text: string, type = 'Sorcery') => readings(written('Test Card', type, '{1}', text));
    expect(all('Time travel, then time travel.')).toStrictEqual(['understood']);
    expect(all('Return target nonland permanent or suspended card to its owner\'s hand.')).toStrictEqual(['understood']);
    expect(all('Draw a card. It gains suspend.')).not.toContain('understood');
    expect(all('Target creature gets +1/+1 until end of turn. It gains suspend.')).not.toContain('understood');
    expect(all('{2}: Put four time counters on the exiled card. If it doesn\'t have suspend, it gains suspend.', 'Artifact')).not.toContain('understood');
    expect(all("Suspend X—{2}{U}. X can't be 0.")).not.toContain('understood');
  });
});
