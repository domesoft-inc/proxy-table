// "As ~ enters, sacrifice a creature" never means ~ itself, which is not there yet (CR 614.12, 614.13a); as it is turned face
// up (CR 708.11) or transforms it is there, and is one of the creatures.
import { describe, expect, it } from 'vitest';
import { countNamed, pick, playedWhole, readCard, written } from './testing/play.js';
import { creature } from './testing/scenario.js';
import { explainAbility } from './text/explain.js';

const ox = creature('Test Ox', '{G}', 2, 2);
const cow = creature('Test Cow', '{G}', 2, 2);
const unveil = readCard('Test Unveil', 'Instant', '{0}', 'Turn target face-down creature face up.');
const shade = (text: string) => readCard('Test Shade', 'Creature — Spirit', '{1}', text + '\nMorph {9}', '4/4');

/** What is left of the two after Test Shade is turned face up beside an Ox. */
const turnedUp = (text: string): number[] => {
  const t = playedWhole({ hands: [[unveil], []], battlefield: [[shade(text), ox], []] });
  t.sc.find('Test Shade').status.faceDown = true;
  t.cast(0, 'Test Unveil');
  return [countNamed(t, 'Test Shade'), countNamed(t, 'Test Ox')];
};
const entered = (text: string): number[] => {
  const t = playedWhole({ hands: [[shade(text)], []], battlefield: [[ox, cow], []] });
  t.cast(0, 'Test Shade', (p, x) => (p.body.k === 'modes' ? { k: 'modes', modes: [Math.max(0, p.body.texts.findIndex((w) => !/face down/.test(w)))] } : p.body.k === 'chooseObjects' && p.body.min === 1 ? pick('Test Ox')(p, x) : undefined));
  return [countNamed(t, 'Test Shade'), countNamed(t, 'Test Ox') + countNamed(t, 'Test Cow')];
};

describe('a permanent that is there is one of those to give up', () => {
  it.each(['As ~ is turned face up, sacrifice two creatures.', 'As ~ enters or is turned face up, sacrifice two creatures.'])('%s', (text) => {
    expect(turnedUp(text)).toStrictEqual([0, 0]);
  });
  it('not where the text says "another"', () => {
    expect(turnedUp('As ~ is turned face up, sacrifice another creature.')).toStrictEqual([1, 0]);
    expect(turnedUp('As ~ enters or is turned face up, sacrifice another creature.')).toStrictEqual([1, 0]);
  });
  it('nor as it enters', () => {
    expect(entered('As ~ enters or is turned face up, sacrifice two creatures.')).toStrictEqual([1, 0]);
    expect(entered('As ~ enters, sacrifice two creatures.')).toStrictEqual([1, 0]);
    expect(entered('As ~ enters or is turned face up, sacrifice another creature.')).toStrictEqual([1, 1]);
  });
  it('as it transforms', () => {
    const back = written('Test Maw', 'Creature — Horror', '', 'As ~ transforms into Test Maw, sacrifice two creatures.', { pt: '5/5' });
    const front = written('Test Pup', 'Creature — Dog', '{1}', '{0}: Transform ~.', { pt: '1/1', back });
    const t = playedWhole({ battlefield: [[front, ox], []] });
    t.activate(0, 'Test Pup', 0);
    expect(t.sc.state.zones.battlefield).toHaveLength(0);
  });
  it('is said as the card says it', () => {
    const says = (text: string): string => explainAbility(shade(text).extra[0]!);
    expect(says('As ~ enters or is turned face up, sacrifice two creatures.')).not.toMatch(/other/);
    expect(says('As ~ enters or is turned face up, sacrifice another creature.')).toMatch(/another/);
  });
});
