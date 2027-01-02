// "~ can't be the target of red spells or abilities from red sources" and its kind (grammar/playerRules.ts,
// playerRules.ts targetForbidden): read and played with invented cards (CR 113.7a, 115.4).
import { describe, expect, it } from 'vitest';
import { isAutomatic } from './effects.js';
import { compileText } from './text/compile.js';
import { explainAbility } from './text/explain.js';
import { playTable, readCard, type Chooser } from './testing/play.js';

const auto = (text: string): boolean => compileText(text).every((a) => a.conf === 'understood' && isAutomatic(a));
describe('reading', () => {
  it.each([
    "~ can't be the target of red spells or abilities from red sources.",
    "~ can't be the target of nongreen spells or abilities from nongreen sources.",
    "Creatures you control can't be the targets of blue spells or abilities from blue sources.",
    "~ can't be the target of abilities from artifact sources your opponents control.",
    "~ can't be the target of abilities your opponents control.",
  ])('is read and said again: %s', (text) => {
    expect(auto(text)).toBe(true);
    expect(compileText(text).map((a) => explainAbility(a)).join('').replace('targets', 'target')).toBe(text.replace('targets', 'target'));
  });
  it.each([
    "~ can't be the target of red spells or abilities from blue sources.",
    "~ can't be the target of red spells or abilities from curious sources.",
    "~ can't be the target of activated abilities your opponents control.",
  ])('is not read: %s', (text) => expect(auto(text)).toBe(false));
});

describe('play', () => {
  const wall = (text: string): ReturnType<typeof readCard> => readCard('Test Wall', 'Creature — Wall', '{W}', text, '0/9');
  const pinger = (name: string, type: string, cost: string): ReturnType<typeof readCard> => readCard(name, type, cost, '{0}: ' + name + ' deals 1 damage to target creature.', type.startsWith('Creature') ? '1/1' : undefined);
  const table = (text: string, mine = false) => {
    const theirs = [pinger('Test Redcap', 'Creature — Goblin', '{R}'), pinger('Test Elf', 'Creature — Elf', '{G}'), pinger('Test Gadget', 'Artifact', '{2}')];
    return playTable({ hands: [[readCard('Test Scorch', 'Instant', '{R}', 'Test Scorch deals 1 damage to target creature.')], []], pools: ['R', ''], battlefield: mine ? [[...theirs, wall(text)], []] : [theirs, [wall(text)]] });
  };
  const hits = (text: string, mine = false): string[] => ['Test Scorch', 'Test Redcap', 'Test Elf', 'Test Gadget'].filter((name) => {
    const t = table(text, mine);
    try {
      const at: Chooser = (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: t.sc.id('Test Wall') }]] } : undefined);
      if (name === 'Test Scorch') t.cast(0, name, at);
      else t.activate(0, name, 0, at);
    } catch { return false; }
    return t.sc.find('Test Wall').damage === 1;
  });
  it('without the words everything can', () => expect(hits('Defender')).toEqual(['Test Scorch', 'Test Redcap', 'Test Elf', 'Test Gadget']));
  it('a color', () => expect(hits("Test Wall can't be the target of red spells or abilities from red sources.")).toEqual(['Test Elf', 'Test Gadget']));
  it('its own controller neither', () => expect(hits("Test Wall can't be the target of red spells or abilities from red sources.", true)).toEqual(['Test Elf', 'Test Gadget']));
  it('all but a color', () => expect(hits("Test Wall can't be the target of nongreen spells or abilities from nongreen sources.")).toEqual(['Test Elf']));
  it('abilities and no spell', () => {
    expect(hits("Test Wall can't be the target of abilities your opponents control.")).toEqual(['Test Scorch']);
    expect(hits("Test Wall can't be the target of abilities your opponents control.", true)).toHaveLength(4);
    expect(hits("Test Wall can't be the target of abilities from artifact sources your opponents control.")).toEqual(['Test Scorch', 'Test Redcap', 'Test Elf']);
  });
});
