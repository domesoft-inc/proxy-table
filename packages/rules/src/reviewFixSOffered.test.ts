// "Its controller may put a +1/+1 counter on ~, then draw a card" (CR 608.2c, 608.2d): all of it is done by the one player who was
// offered it, whatever an instruction on the way has made "it".
import { describe, expect, it } from 'vitest';
import { both, countersOf, playedWhole, readCard, say, aimAt } from './testing/play.js';
import { creature, placed } from './testing/scenario.js';

const bear = creature('Test Bear', '{1}{G}', 2, 2);
const post = (then: string) => readCard('Test Post', 'Creature — Golem', '{2}', `When ~ enters, tap target creature. Its controller may put a +1/+1 counter on ~, then ${then}.`, '1/1');
const cards = [0, 1].map((s) => Array.from({ length: 5 }, (_, i) => creature('Lib ' + s + i, '{1}', 1, 1)));

describe('who was offered it does all of it', () => {
  it.each([['draw a card', [0, 1], [0, 0]], ['gain 2 life', [0, 0], [0, 2]]] as const)('%s', (then, hands, gained) => {
    const t = playedWhole({ hands: [[post(then)], []], battlefield: [[], [bear]], libraries: cards });
    const before = [t.life(0), t.life(1)];
    t.cast(0, 'Test Post', both(aimAt(['Test Bear']), say(true)));
    expect(countersOf(t, 'Test Post')).toBe(1);
    expect([0, 1].map((s) => t.hand(s).length)).toStrictEqual(hands);
    expect([0, 1].map((s) => t.life(s) - (before[s] as number))).toStrictEqual(gained);
  });
  it('a player the event named is still "that player" afterwards', () => {
    const t = playedWhole({ hands: [[post('draw a card')], []], battlefield: [[], [placed(bear, { controller: 0 })]], libraries: cards });
    t.cast(0, 'Test Post', both(aimAt(['Test Bear']), say(true)));
    expect([0, 1].map((s) => t.hand(s).length)).toStrictEqual([1, 0]);
  });
});
