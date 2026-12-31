// What a review of the second part of the precon wordings found in the effects: each case is an
// invented card whose words were carried out wrongly, played to the end.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { explainAbility } from './text/explain.js';
import { compileText } from './text/compile.js';
import { aimAt, both, countersOf, fight, playTable, readCard, say, type Chooser, type PlayTable } from './testing/play.js';
import { basic, creature, placed, type CardSpec, type ScenarioOptions } from './testing/scenario.js';

const ox = (name: string, p = 2, t = 2): CardSpec => creature('Test ' + name, '{1}', p, t);
const being = (name: string, type: string, pt: string, text = ''): CardSpec => readCard('Test ' + name, 'Creature — ' + type, '{1}', text, pt);
const spell = (name: string, text: string): CardSpec => readCard('Test ' + name, 'Instant', '{0}', text);
const thing = (name: string, type: string, text: string): CardSpec => readCard('Test ' + name, type, '{1}', text);
const lands = (n = 9): CardSpec[] => Array.from({ length: n }, () => basic('Plains'));

/** A table where this spell has been cast and carried out. */
function order(words: string, over: ScenarioOptions = {}, choose?: Chooser): PlayTable {
  const { hands = [], ...rest } = over;
  const seats = Array.from({ length: over.players ?? 2 }, (_x, i) => i);
  const t = playTable({ libraries: seats.map(() => lands()), hands: seats.map((i) => [...(i === 0 ? [spell('Order', words)] : []), ...(hands[i] ?? [])]), ...rest });
  t.cast(0, 'Test Order', choose);
  return t;
}
const onBoard = (t: PlayTable): string[] => t.sc.state.zones.battlefield.map((id) => chars(t.sc.state, t.sc.lib, id).name);
const tokens = (t: PlayTable): string[] => t.sc.state.zones.battlefield.filter((id) => t.sc.state.objects[id]?.kind === 'token').map((id) => chars(t.sc.state, t.sc.lib, id).name).sort();
const toEndStep = (t: PlayTable): void => { fight(t, []); for (let i = 0; i < 30 && t.sc.state.turn.step !== 'end'; i++) t.d.pass(t.sc.state.turn.priority as number); t.settle(); };

const TWICE = 'If you would put one or more counters on a permanent or player, put twice that many of each of those kinds of counters on that permanent or player instead.';
const SOLDIER_TOO = 'If one or more tokens would be created under your control, those tokens plus an additional 1/1 white Soldier creature token are created instead.';

describe('G1: counters shared out among permanents', () => {
  const words = 'Distribute three stun counters among any number of tapped creatures your opponents control.';
  const put = (rule: string | null, seat = 0): number => {
    const own = rule === null ? [] : [thing('Rule', 'Enchantment', rule)];
    return countersOf(order(words, { battlefield: [seat === 0 ? own : [], [placed(ox('Ox'), { tapped: true }), ...(seat === 1 ? own : [])]] }), 'Test Ox', 'stun');
  };
  it('meet what replaces or forbids them, like any counters (CR 614.1a, 101.2)', () => {
    expect([put(null), put(TWICE), put(TWICE, 1), put("Creatures can't have counters put on them.")]).toStrictEqual([3, 6, 3, 0]);
  });
});

describe('G78: three gifts, one after the other', () => {
  it('each is given before the next player is chosen (CR 608.2c)', () => {
    const words = 'Choose a player. They put two +1/+1 counters on a creature they control. Choose a second player to draw a card. Then choose a third player to create two Treasure tokens.';
    const seen: [number, number][] = [];
    const who = [1, 0, 2];
    const t = order(words, { players: 4, battlefield: [[], [ox('Ox')], [], []] }, (p, x) => {
      if (p.body.k !== 'choosePlayer') return undefined;
      seen.push([countersOf(x, 'Test Ox'), x.hand(0).length]);
      return { k: 'choosePlayer', seat: who[seen.length - 1] as number };
    });
    expect(seen).toStrictEqual([[0, 0], [2, 0], [2, 1]]);
    expect(t.sc.state.zones.battlefield.filter((id) => t.sc.state.objects[id]?.controller === 2)).toHaveLength(2);
  });
  it('with two players the third part does nothing', () => {
    const t = order('Choose a player. They put two +1/+1 counters on a creature they control. Choose a second player to draw a card. Then choose a third player to create two Treasure tokens.', { battlefield: [[ox('Ox')], []] });
    expect([countersOf(t, 'Test Ox'), t.hand(1).length, tokens(t)]).toStrictEqual([2, 1, []]);
  });
});

describe('G79: money, friends, or secrets', () => {
  it('money comes first, then friends, then secrets, whoever chose what (CR 608.2c)', () => {
    const words = 'Each opponent chooses money, friends, or secrets. For each player who chose money, you and that player each create a Treasure token. For each player who chose friends, you and that player each create a 1/1 green and white Citizen creature token. For each player who chose secrets, you and that player each draw a card.';
    // Seat 1 chooses secrets, seat 2 friends, seat 3 money.
    const t = order(words, { players: 4 }, (p) => (p.body.k === 'modes' ? { k: 'modes', modes: [3 - p.seat] } : undefined));
    const happened = t.sc.state.events.flatMap(({ e }) => (e.k === 'zone' && e.from === 'library' && e.to === 'hand' ? ['card'] : [])).length;
    expect([happened, tokens(t), [0, 1, 2, 3].map((s) => t.hand(s).length)]).toStrictEqual([2, ['Citizen', 'Citizen', 'Treasure', 'Treasure'], [1, 1, 0, 0]]);
    expect(t.sc.state.zones.battlefield.map((id) => chars(t.sc.state, t.sc.lib, id).name)).toStrictEqual(['Treasure', 'Treasure', 'Citizen', 'Citizen']);
    // A card drawn after the Treasures is seen by what they brought: the last things to happen are the draws.
    const last = t.sc.state.objects[t.hand(0)[0] as string]?.timestamp ?? 0;
    expect(t.sc.state.zones.battlefield.every((id) => (t.sc.state.objects[id]?.timestamp ?? 0) < last)).toBe(true);
  });
});
