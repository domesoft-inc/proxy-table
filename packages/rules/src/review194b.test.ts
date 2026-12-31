// What a review of the card reader, the effects and the computer player found: each case is an invented
// card whose words were read or carried out wrongly, played to the end.
import { describe, expect, it } from 'vitest';
import { aimAt, both, countersOf, fight, pick, playTable, read, readCard, say, written, type PlayTable } from './testing/play.js';
import { basic, creature, placed, type CardSpec } from './testing/scenario.js';

const ox = (name: string, p = 2, t = 2): CardSpec => creature('Test ' + name, '{1}', p, t);
const being = (name: string, type: string, pt: string, text = ''): CardSpec => readCard('Test ' + name, 'Creature — ' + type, '{1}', text, pt);
const spell = (name: string, text: string): CardSpec => readCard('Test ' + name, 'Instant', '{0}', text);
const thing = (name: string, type: string, text: string): CardSpec => readCard('Test ' + name, type, '{1}', text);
const lands = (n = 9): CardSpec[] => Array.from({ length: n }, () => basic('Plains'));

describe('F1: "enters with X counters, where X is the greatest mana value among two groups"', () => {
  const words = '~ enters with X +1/+1 counters on it, where X is the greatest mana value among other creatures you control and creature cards in your graveyard.';
  const enters = (board: string, grave: string): number => {
    const at = (cost: string): CardSpec => creature('Test Cost' + cost, cost, 1, 1);
    const t = playTable({ libraries: [lands(), lands()], hands: [[being('Heir', 'Elf', '1/1', words)], []], battlefield: [[at(board)], []], graveyards: [[at(grave)], []] });
    t.cast(0, 'Test Heir');
    return countersOf(t, 'Test Heir');
  };
  it('is the greater of the two, whichever group it is in (CR 614.12)', () => {
    expect([enters('{2}', '{5}'), enters('{5}', '{2}')]).toStrictEqual([5, 5]);
  });
});

describe('F2: "at the beginning of that combat" is a trigger of the additional combat (CR 500.11, 603.7)', () => {
  const words = "There's an additional combat phase after this phase. At the beginning of that combat, untap all creatures you control.";
  const table = (skip: boolean): PlayTable => {
    const t = playTable({ libraries: [lands(), lands()], hands: [[spell('War', words), spell('Peace', 'You skip your next combat phase this turn.')], []], battlefield: [[placed(ox('Ox'), { tapped: true })], []] });
    if (skip) t.cast(0, 'Test Peace');
    t.cast(0, 'Test War');
    return t;
  };
  it('a skipped combat untaps nothing', () => {
    const t = table(true);
    fight(t, []);
    expect(t.sc.find('Test Ox').status.tapped).toBe(true);
  });
  it('the untapping goes on the stack as that combat begins', () => {
    const t = table(false);
    for (let i = 0; i < 9 && t.sc.state.turn.step === 'main1'; i++) t.d.pass(t.sc.state.turn.priority as number);
    expect([t.sc.state.turn.step, t.sc.state.zones.stack.length, t.sc.find('Test Ox').status.tapped]).toStrictEqual(['beginCombat', 1, true]);
    t.settle();
    expect(t.sc.find('Test Ox').status.tapped).toBe(false);
    expect(t.sc.state.turn.step).toBe('beginCombat');
  });
});
