// Readings that played as if right and were not, found by comparing what real cards print with what the
// engine did; each with invented cards. Fifth round: what a ward cost is paid with, the counters a permanent
// enters with put on another one too, damage that can't be prevented, and tapping for mana that makes none.
import { describe, expect, it } from 'vitest';
import { aimAt, both, countersOf, pick, playTable, readCard, say, type PlayTable } from './testing/play.js';
import { basic, creature, type CardSpec } from './testing/scenario.js';

const being = (name: string, type: string, pt: string, text: string): CardSpec => readCard(name, 'Creature — ' + type, '{1}', text, pt);
const ox = (name = 'Test Ox', p = 2, t = 2): CardSpec => creature(name, '{1}', p, t);
const zap = readCard('Test Zap', 'Instant', '{1}', 'Test Zap deals 3 damage to any target.');
const lands = (n: number): CardSpec[][] => Array.from({ length: n }, () => Array.from({ length: 8 }, () => basic('Plains')));
const board = (t: PlayTable): string[] => t.names(t.sc.state.zones.battlefield);

describe('who pays a ward cost chooses what with (CR 118.12, 702.21a)', () => {
  const pay = (cost: string, theirs: CardSpec[], hand: CardSpec[], what: string | null): PlayTable => {
    const t = playTable({ libraries: lands(2), battlefield: [[being('Test Ward Ox', 'Ox', '4/4', 'Ward—' + cost)], theirs], hands: [[], [zap, ...hand]] });
    t.d.pass(0);
    t.cast(1, 'Test Zap', both(aimAt(['Test Ward Ox']), say(what !== null), pick(what ?? '')));
    return t;
  };
  it('the creature to put -1/-1 counters on (CR 701.68a)', () => {
    const t = pay('Blight 2.', [ox('Yak A', 3, 3), ox('Yak B', 3, 3)], [], 'Yak B');
    expect([countersOf(t, 'Yak A', '-1/-1'), countersOf(t, 'Yak B', '-1/-1'), t.sc.find('Test Ward Ox').damage]).toStrictEqual([0, 2, 3]);
  });
  it('the creature to sacrifice', () => {
    expect(board(pay('Sacrifice a creature.', [ox('Yak A'), ox('Yak B')], [], 'Yak B'))).toStrictEqual(['Test Ward Ox', 'Yak A']);
  });
  it('the card to discard, asked of that player alone', () => {
    const t = pay('Discard a card.', [], [ox('Calf A'), ox('Calf B')], 'Calf B');
    expect(t.names(t.hand(1))).toStrictEqual(['Calf A']);
    expect(t.asked.filter((p) => p.body.k === 'chooseObjects').map((p) => [p.seat, p.private])).toStrictEqual([[1, true]]);
  });
  it('is not asked with one thing to pay with, nor when they do not pay', () => {
    const one = pay('Sacrifice a creature.', [ox('Yak A')], [], 'Yak A');
    expect([board(one), one.asked.some((p) => p.body.k === 'chooseObjects')]).toStrictEqual([['Test Ward Ox'], false]);
    const no = pay('Sacrifice a creature.', [ox('Yak A'), ox('Yak B')], [], null);
    expect([board(no).length, no.sc.find('Test Ward Ox').damage, no.asked.some((p) => p.body.k === 'chooseObjects')]).toStrictEqual([3, 0, false]);
  });
});
