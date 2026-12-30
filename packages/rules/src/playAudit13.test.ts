// Readings that played as if right and were not, found by playing forty more cards of the precons one by
// one, each with an invented card of the same wording: the thirteenth list of the audit by play.
import { describe, expect, it } from 'vitest';
import { playTable, readCard, type Chooser, type PlayTable } from './testing/play.js';
import { basic, commander, creature, placed, token, type CardSpec, type Placed } from './testing/scenario.js';

const lands = (n: number): CardSpec[][] => Array.from({ length: n }, () => Array.from({ length: 9 }, () => basic('Plains')));
const lives = (t: PlayTable): number[] => t.sc.state.players.map((p) => p.life);
const toCommand = (move: boolean): Chooser => (p) => (p.body.k === 'commanderToCommand' ? { k: 'commanderToCommand', move } : undefined);

describe('"its controller", of a permanent put into a hand or a library that is no object there (CR 608.2h, 111.7, 903.9b)', () => {
  const ways = [
    "Return target creature to its owner's hand.", "Put target creature on the bottom of its owner's library.",
    "Shuffle target creature into its owner's library.", 'The owner of target creature shuffles it into their library.',
  ];
  /** The life totals after "... Its controller loses 3 life." and "... Its owner gains 1 life." of a creature that seat 1 owns. */
  const after = (way: string, what: CardSpec | Placed, move = true): number[][] => ['Its controller loses 3 life.', 'Its owner gains 1 life.'].map((then) => {
    const t = playTable({ libraries: lands(2), hands: [[readCard('Test Push', 'Sorcery', '{1}', way + ' ' + then)], []], battlefield: [[], [what]] });
    t.cast(0, 'Test Push', toCommand(move));
    expect(t.sc.state.zones.battlefield).toStrictEqual([]);
    return lives(t);
  });
  const theirs = [[40, 37], [40, 41]];
  it.each(ways)('%s', (way) => {
    expect(after(way, creature('Test Ox', '{1}', 2, 2))).toStrictEqual(theirs);
    expect(after(way, token('Test Bug', 1, 1))).toStrictEqual(theirs);
    // A commander, whether it goes to the command zone instead or not.
    for (const move of [true, false]) expect(after(way, commander('Test Lord', '{3}', 3, 3), move)).toStrictEqual(theirs);
    // One that seat 0 had taken: who last controlled it, and who owns it.
    expect(after(way, placed(creature('Test Ox', '{1}', 2, 2), { controller: 0 }))).toStrictEqual([[37, 40], [40, 41]]);
  });
});
