// A short text with a huge number in it ("incubate 1 1000000000 times") is not written out by the reader: a player's own deck
// brings its text to the server, which reads it there and then.
import { describe, expect, it } from 'vitest';
import { written } from './testing/play.js';

const conf = (text: string, type = 'Sorcery') => written('Test Flood', type, '{2}', text).extra.map((a) => a.conf);

describe('a number of times the reader writes out is bounded', () => {
  it.each(['Incubate 1 1000000000 times.', 'Incubate 2 4294967296 times.', 'Incubate 1 21 times.', 'Add 1000000000 {C}.', 'Add 4294967296 {G}.'])('%s is left to the players', (text) => {
    expect(conf(text)).not.toContain('understood');
  });
  it('the same in a mana ability', () => expect(conf('{T}: Add 1000000000 {C}.', 'Artifact')).not.toContain('understood'));
  it('and a number of times a card does say is written out', () => {
    const steps = (text: string) => written('Test Flood', 'Sorcery', '{2}', text).extra.map((a) => (a.kind === 'spell' ? a.effect.steps.length : 0));
    expect([steps('Incubate 2.'), steps('Incubate 2 twice.'), steps('Incubate 1 five times.')]).toStrictEqual([[1], [2], [5]]);
    expect(conf('{T}: Add three {C}.', 'Artifact')).toStrictEqual(['understood']);
  });
});
