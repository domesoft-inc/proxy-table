// Rolls with something done to the result, two dice of which one counts, and what is done before a results table (CR 706.2, 706.3, 706.6).
import { describe, expect, it } from 'vitest';
import { explainAbility } from './text/explain.js';
import { aimAt, countNamed, playTable, readCard, readings, written } from './testing/play.js';
import type { Chooser, PlayTable } from './testing/play.js';
import { basic, creature } from './testing/scenario.js';

const spell = (text: string): ReturnType<typeof readCard> => readCard('Test Wager', 'Sorcery', '{R}', text);
const elk = creature('Test Elk', '{1}{G}', 2, 2);
const noHands = (t: PlayTable): void => expect(t.asked.some((p) => p.body.k === 'resolveByHand')).toBe(false);
const deck = Array.from({ length: 30 }, () => basic('Forest'));
const cast = (text: string, choose: Chooser = () => undefined, opts: Parameters<typeof playTable>[0] = {}) => {
  const t = playTable({ hands: [[spell(text)], []], libraries: [deck, deck], ...opts });
  const events = t.cast(0, 'Test Wager', choose);
  noHands(t);
  const rolls = (events ?? []).flatMap((e) => (e.e.k === 'roll' ? [e.e.result] : []));
  return { t, rolls };
};
const life = (t: PlayTable, seat: number): number => t.sc.state.players[seat]?.life ?? 0;

describe('"roll two dN and choose one result"', () => {
  const text = 'Roll two d8 and choose one result. You gain life equal to that result. Then create a number of Treasure tokens equal to the other result.';
  it.each([0, 1])('the one chosen is "that result", the other "the other result": %i', (which) => {
    const { t, rolls } = cast(text, (p) => (p.body.k === 'modes' ? { k: 'modes', modes: [which] } : undefined));
    expect(rolls).toHaveLength(2);
    expect([life(t, 0) - 40, countNamed(t, 'Treasure')]).toEqual([rolls[which], rolls[1 - which]]);
  });
  it('a creature enters with as many counters, and a spell costs up to the other', () => {
    const { t, rolls } = cast('Roll two d10 and choose one result. Return a creature card from your graveyard to the battlefield with a number of +1/+1 counters on it equal to that result. Then each opponent loses X life and you gain X life, where X is the other result.',
      (p) => (p.body.k === 'modes' ? { k: 'modes', modes: [1] } : undefined), { graveyards: [[elk], []] });
    expect([t.sc.find('Test Elk').zone, t.sc.find('Test Elk').counters['+1/+1'], 40 - life(t, 1), life(t, 0) - 40]).toEqual(['battlefield', rolls[1], rolls[0], rolls[0]]);
  });
});

describe('the higher of two, and a roll with something added', () => {
  it('ignores the lower roll', () => {
    const lowFirst = new Set<boolean>();
    for (let seed = 1; seed <= 8; seed++) {
      const { t, rolls } = cast('Roll two d20 and ignore the lower roll. You gain life equal to the result.', undefined, { seed });
      // What both dice showed, as the log tells it.
      const shown = t.sc.state.events.flatMap((e) => { const m = e.e.k === 'note' ? /^Rolled (\d+) and (\d+):/.exec(e.e.text) : null; return m ? [[Number(m[1]), Number(m[2])] as const] : []; });
      expect(shown).toHaveLength(1);
      const [a, b] = shown[0]!;
      if (a !== b) lowFirst.add(a < b);
      expect([rolls, life(t, 0) - 40]).toEqual([[a > b ? a : b], a > b ? a : b]);
    }
    // The higher was the first die in some and the second in others.
    expect(lowFirst.size).toBe(2);
  });
  const text = 'Roll a d20 and add the number of cards in your hand.\n1—14 | You gain 1 life.\n15+ | You gain 2 life.';
  it('adds the cards in hand; the last row has no end', () => {
    const hand = Array.from({ length: 25 }, () => basic('Island'));
    const { t, rolls } = cast(text, undefined, { hands: [[spell(text), ...hand], []] });
    expect(rolls[0]).toBeGreaterThan(25);
    expect(life(t, 0)).toBe(42);
  });
});

describe('what is done before the table', () => {
  it('a creature exiled, then its controller gets a token by the row', () => {
    const { t } = cast('Exile target creature, then roll a d20.\n1—9 | Its controller creates a 4/4 green Ox creature token.\n10—19 | Its controller creates a 2/2 green Boar creature token.\n20 | Its controller creates a 0/1 white Goat creature token.', aimAt(['Test Elk']), { battlefield: [[], [elk]] });
    const tokens = t.sc.state.zones.battlefield.map((id) => t.sc.state.objects[id]);
    expect([t.sc.find('Test Elk').zone, tokens.length, tokens[0]?.controller]).toEqual(['exile', 1, 1]);
  });
  it('a creature chosen first: "that creature" of each row is it', () => {
    const { t } = cast('Choose target creature an opponent controls, then roll a d20.\n1—9 | Tap that creature.\n10—20 | Return that creature to its owner\'s hand.', aimAt(['Test Elk']), { battlefield: [[], [elk]] });
    const o = t.sc.find('Test Elk');
    expect(o.zone === 'hand' || o.status.tapped).toBe(true);
    expect(t.asked.filter((p) => p.body.k === 'targets').length).toBeLessThanOrEqual(1);
  });
  it('"two of those tokens"', () => {
    const c = readCard('Test Swarm', 'Creature — Goblin', '{4}{R}', 'When this creature enters, roll a d20.\n1—9 | Create a 1/1 red Goblin creature token.\n10—19 | Create two of those tokens.\n20 | Create three of those tokens.', '3/3');
    expect(c.extra.map((a) => explainAbility(a))).toEqual(['When ~ enters, roll a d20. If the result is 9 or less, create a 1/1 red Goblin creature token. If the result is 10 or greater and the result is 19 or less, create two 1/1 red Goblin creature tokens. If the result is 20, create three 1/1 red Goblin creature tokens.']);
  });
});

describe('near misses stay by hand', () => {
  it.each([
    'Roll a d8. You gain life equal to the other result.',
    'Roll three d8 and choose one result. You gain life equal to that result.',
    'Roll a d20 and multiply it.\n1—14 | You gain 1 life.\n15+ | You gain 2 life.',
    'Roll a d20.\n1—14 | You gain 1 life.\n25+ | You gain 2 life.',
    'You gain 1 life, then roll a d20.\n1—9 | Return that creature to its owner\'s hand.\n10—20 | You gain 2 life.',
  ])('%s', (text) => expect(readings(written('Test Wager', 'Sorcery', '{R}', text))).not.toEqual(['understood']));
});
