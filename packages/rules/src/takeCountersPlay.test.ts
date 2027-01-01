// "Remove up to three counters from target permanent", "... any number of counters from among permanents", and counters
// among what a targeted player controls (CR 122.1, 608.2d).
import { describe, expect, it } from 'vitest';
import type { Chooser } from './testing/play.js';
import { aimAt, both, countNamed, countersOf, playTable, readCard, readings, written } from './testing/play.js';
import { basic, creature } from './testing/scenario.js';

const deck = Array.from({ length: 12 }, () => basic('Forest'));
const ant = creature('Test Ant', '{G}', 1, 3);
const cow = creature('Test Cow', '{1}{G}', 3, 3);
/** Answers the questions about numbers in order. */
const numbers = (...ns: number[]): Chooser => (p) => (p.body.k === 'chooseNumber' ? { k: 'chooseNumber', n: ns.shift() ?? 0 } : undefined);

describe('from one target', () => {
  const cure = readCard('Test Cure', 'Sorcery', '{G}', 'Remove up to three counters from target permanent.');
  const play = (held: Record<string, number>, ...ns: number[]) => {
    const t = playTable({ battlefield: [[ant], []], hands: [[cure], []], libraries: [deck, deck] });
    Object.assign(t.sc.find('Test Ant').counters, held);
    t.cast(0, 'Test Cure', both(aimAt(['Test Ant']), numbers(...ns)));
    return [t.asked.flatMap((p) => (p.body.k === 'chooseNumber' ? [p.body.max] : [])), Object.fromEntries(Object.entries(t.sc.find('Test Ant').counters).filter(([, n]) => n > 0))];
  };
  it('three at most, over the kinds; fewer or none are allowed', () => {
    expect(play({ '+1/+1': 5 }, 3)).toStrictEqual([[3], { '+1/+1': 2 }]);
    expect(play({ '+1/+1': 2, charge: 5 }, 1, 2)).toStrictEqual([[2, 2], { '+1/+1': 1, charge: 3 }]);
    expect(play({ '+1/+1': 2 }, 0)).toStrictEqual([[2], { '+1/+1': 2 }]);
  });
  it('asks nothing where there are none', () => {
    expect(play({})).toStrictEqual([[], {}]);
  });
});

describe('from among permanents', () => {
  const dusk = readCard('Test Dusk', 'Sorcery', '{B}', 'Remove any number of counters from among permanents on the battlefield. You draw cards and lose life equal to the number of counters removed this way.');
  const table = () => {
    const t = playTable({ battlefield: [[ant], [cow]], hands: [[dusk], []], libraries: [deck, deck] });
    t.sc.find('Test Ant').counters['-1/-1'] = 2;
    t.sc.find('Test Cow').counters['+1/+1'] = 3;
    return t;
  };
  it('so many of each, and the cards and the life follow the number', () => {
    const t = table();
    t.cast(0, 'Test Dusk', numbers(2, 1));
    expect([countersOf(t, 'Test Cow'), t.sc.find('Test Ant').counters['-1/-1'] ?? 0, t.hand(0).length, t.sc.state.players[0]?.life]).toStrictEqual([2, 0, 3, 37]);
  });
  it('the answer proposed never costs the last life', () => {
    const t = table();
    (t.sc.state.players[0] as { life: number }).life = 3;
    t.cast(0, 'Test Dusk');
    expect([t.hand(0).length, t.sc.state.players[0]?.life]).toStrictEqual([2, 1]);
  });
});

it('counters among creatures of a targeted player: counted, not the creatures', () => {
  const yew = readCard('Test Yew', 'Creature — Treefolk', '{2}{G}', 'When ~ enters, create a number of 1/1 green Saproling creature tokens equal to the number of counters among creatures target player controls.', '2/2');
  const t = playTable({ battlefield: [[ant], [cow]], hands: [[yew], []], libraries: [deck, deck] });
  t.sc.find('Test Ant').counters.charge = 1;
  t.sc.find('Test Cow').counters['+1/+1'] = 3;
  t.cast(0, 'Test Yew', aimAt([1]));
  expect(countNamed(t, 'Saproling')).toBe(3);
});

it.each(['Remove up to three counters from among creatures you control.', 'Remove up to three counters from each creature.'])('near ones are not read: %s', (s) => {
  expect(readings(written('Test Odd', 'Sorcery', '{W}', s))).not.toContain('understood');
});
