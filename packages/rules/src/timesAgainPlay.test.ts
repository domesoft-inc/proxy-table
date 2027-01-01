// "If it's the second time, ... If it's the third time, ..." after a sentence that asked how often this ability has resolved this turn (CR 608.2c, 608.2h).
import { describe, expect, it } from 'vitest';
import { countNamed, playTable, readCard, readings, say, written } from './testing/play.js';
import { basic } from './testing/scenario.js';
import { explainAbility } from './text/explain.js';

const words = (text: string): string[] => {
  const s = written('Test Card', 'Creature — Bear', '{1}', text, { pt: '2/2' });
  return s.extra.map((a, i) => (readings(s)[i] === 'understood' ? explainAbility(a) : 'by hand'));
};
const COUNTS = "Whenever a token you control enters, you gain 1 life if this is the first time this ability has resolved this turn. If it's the second time, draw a card. If it's the third time, each opponent loses 2 life.";

describe('read, and near misses left by hand', () => {
  it.each([
    [COUNTS, 'Whenever a token you control enters, you gain 1 life if this is the first time this ability has resolved this turn. If this is the second time this ability has resolved this turn, draw a card. If this is the third time this ability has resolved this turn, each opponent loses 2 life.'],
    // Nothing before says what is counted, or over which time.
    ["Whenever a token you control enters, you gain 1 life. If it's the second time, draw a card.", 'by hand'],
    ["Whenever a token you control enters, you gain 1 life if this is the first time this ability has resolved. If it's the second time, draw a card.", 'by hand'],
  ])('%s', (text, says) => expect(words(text)).toStrictEqual([says]));
});

describe('at the table', () => {
  it('each resolution of a turn does its own thing, a fourth nothing, and the next turn counts anew', () => {
    const maker = readCard('Test Maker', 'Artifact', '{1}', '{0}: Create a Treasure token.');
    const t = playTable({ players: 2, battlefield: [[readCard('Test Counter', 'Creature — Bear', '{1}', COUNTS, '2/2'), maker], []], libraries: [Array.from({ length: 5 }, () => basic('Forest')), []] });
    const now = (): number[] => [t.life(0), t.hand(0).length, t.life(1)];
    const [life, hand, theirs] = now() as [number, number, number];
    const seen: number[][] = [];
    for (let i = 0; i < 4; i++) { t.activate(0, 'Test Maker', 0, say(true)); seen.push(now()); }
    expect(countNamed(t, 'Treasure')).toBe(4);
    expect(seen).toStrictEqual([[life + 1, hand, theirs], [life + 1, hand + 1, theirs], [life + 1, hand + 1, theirs - 2], [life + 1, hand + 1, theirs - 2]]);
    t.d.run((s) => s.turn.active === 1 && s.turn.step === 'upkeep' && s.zones.stack.length === 0 && s.turn.priority === 0, 400);
    const before = t.life(0);
    t.activate(0, 'Test Maker', 0, say(true));
    expect(t.life(0)).toBe(before + 1);
  });
});
