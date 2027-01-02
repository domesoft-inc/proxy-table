// The targets of a modal spell belong to the modes that were chosen (CR 700.2, 601.2c): a mode
// that is not the first acts on its own target, and a spell is offered when any of its modes
// can be carried through. Found by a real-deck browser game: the second mode of a "choose one"
// sorcery took its target and then did nothing with it.
import { describe, expect, it } from 'vitest';
import { legalActions } from './engine.js';
import { printedName } from './library.js';
import type { Prompt } from './prompts.js';
import type { Answer } from './prompts.js';
import { playTable, written, type Chooser, type PlayTable } from './testing/play.js';
import { basic, creature, placed } from './testing/scenario.js';

const rite = (): ReturnType<typeof written> => written('Crypt Rite', 'Sorcery', '{2}{B}', 'Choose one —\n• Destroy target tapped creature.\n• Mill three cards, then return target creature card from your graveyard to your hand.');
const forests = (n: number) => Array.from({ length: n }, () => basic('Forest'));
const mode = (...modes: number[]): Chooser => (prompt: Prompt): Answer | undefined => (prompt.body.k === 'modes' ? { k: 'modes', modes } : undefined);
const offered = (t: PlayTable, name: string): boolean => legalActions(t.sc.state, t.sc.lib, 0).some((h) => h.action.t === 'cast' && h.obj === t.sc.id(name));
const names = (t: PlayTable, zone: 'hand' | 'graveyard', seat = 0): string[] => t.sc.state.zones[zone][seat]!.map((id) => printedName(t.sc.state, t.sc.lib, t.sc.state.objects[id]!) ?? '?').sort();

describe('targets of the chosen modes', () => {
  it('the second mode acts on its own target', () => {
    const t = playTable({ hands: [[rite()], []], graveyards: [[creature('Dead Bear', '{1}{G}', 2, 2)], []], libraries: [forests(5), []] });
    t.cast(0, 'Crypt Rite', mode(1));
    expect(names(t, 'hand')).toStrictEqual(['Dead Bear']);
    expect(names(t, 'graveyard')).toStrictEqual(['Crypt Rite', 'Forest', 'Forest', 'Forest']);
  });

  it('the first mode still acts on its target when both modes could', () => {
    const t = playTable({
      hands: [[rite()], []], graveyards: [[creature('Dead Bear', '{1}{G}', 2, 2)], []], libraries: [forests(5), []],
      battlefield: [[], [placed(creature('Tired Ogre', '{3}{R}', 4, 4), { tapped: true })]],
    });
    t.cast(0, 'Crypt Rite', mode(0));
    expect(names(t, 'graveyard', 1)).toStrictEqual(['Tired Ogre']);
    expect(names(t, 'hand')).toStrictEqual([]);
  });

  it('is offered when only a later mode has a target, and the suggestion takes that mode', () => {
    const t = playTable({ hands: [[rite()], []], graveyards: [[creature('Dead Bear', '{1}{G}', 2, 2)], []], libraries: [forests(5), []] });
    expect(offered(t, 'Crypt Rite')).toBe(true);
    t.d.act(0, { t: 'cast', obj: t.sc.id('Crypt Rite'), face: 'front' });
    expect(t.sc.state.pending?.prompts[0]?.default).toStrictEqual({ k: 'modes', modes: [1] });
    t.settle();
    expect(names(t, 'hand')).toStrictEqual(['Dead Bear']);
  });

  it('is not offered when no mode has a target', () => {
    const t = playTable({ hands: [[rite()], []], libraries: [forests(5), []] });
    expect(offered(t, 'Crypt Rite')).toBe(false);
  });
});
