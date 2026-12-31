import { describe, expect, it } from 'vitest';
import { isAutomatic } from './effects/automatic.js';
import { basic, creature } from './testing/scenario.js';
import { playTable, written, type PlayTable } from './testing/play.js';
import { defaultAnswer, waitingOn } from './index.js';
import type { Prompt } from './prompts.js';

// "Exile all creatures you control. At the beginning of the next end step, ... that many": how many it
// was is counted as the delayed trigger is made and kept for it (CR 603.7c, 608.2c).

const REFORGE = 'Exile all creatures you control. At the beginning of the next end step, reveal cards from the top of your library until you reveal that many creature cards, put all creature cards revealed this way onto the battlefield, then shuffle the rest of the revealed cards into your library.';
const reads = (text: string): boolean => written('Test Words', 'Sorcery', '{1}', text).extra?.every(isAutomatic) ?? false;
const Reforge = written('Test Reforge', 'Instant', '{1}', REFORGE);
const beast = (n: number) => creature('Test Beast ' + n, '{4}', 4, 4);

/** Passes and takes what is proposed until the delayed trigger of the end step is done. */
function toEnd(t: PlayTable, seen: (p: Prompt) => void = () => undefined): void {
  for (let i = 0; i < 300; i++) {
    const { state } = t.sc;
    if (state.turn.step === 'end' && state.zones.stack.length === 0 && !state.pending && state.delayed.length === 0) return;
    const seat = waitingOn(state)[0]?.seat ?? 0;
    const next = defaultAnswer(state, t.sc.lib, seat);
    if (!next) throw new Error('nothing to do');
    if (next.t === 'answer') state.pending?.prompts.filter((p) => p.id === next.prompt).forEach(seen);
    t.d.act(seat, next);
  }
}

describe('that many, later', () => {
  it('reads it', () => {
    expect(reads(REFORGE)).toBe(true);
    expect(reads('Destroy all creatures. At the beginning of the next end step, create that many Treasure tokens.')).toBe(true);
  });
  it.each([
    'Exile target creature. At the beginning of the next end step, create that many Treasure tokens.',
    'You gain 3 life. At the beginning of the next end step, create that many Treasure tokens.',
    'At the beginning of the next end step, create that many Treasure tokens.',
  ])('leaves by hand: %s', (text) => { expect(reads(text)).toBe(false); });

  /** Plays it with two creatures and a token of yours and one of theirs, and goes on to the end step. */
  const play = (library: ReturnType<typeof basic>[]) => {
    const Pair = written('Test Pair', 'Sorcery', '{1}', 'Create a 1/1 white Soldier creature token.');
    const t = playTable({ hands: [[Reforge, Pair]], libraries: [library], battlefield: [[creature('Test Ox', '{1}', 2, 2), creature('Test Elk', '{1}', 3, 3)], [creature('Test Mole', '{1}', 1, 1)]] });
    t.cast(0, 'Test Pair');
    t.cast(0, 'Test Reforge');
    const field = () => t.names(t.sc.state.zones.battlefield).filter((n) => /^Test|Soldier/.test(n)).sort();
    expect(field()).toStrictEqual(['Test Mole']);
    expect(t.names(t.sc.state.zones.exile).sort()).toStrictEqual(['Test Elk', 'Test Ox']);
    return { t, field };
  };

  it('three were exiled, the token too: three creature cards come at the end step, the rest is shuffled in', () => {
    const { t, field } = play([basic('Forest'), beast(1), beast(2), basic('Island'), beast(3), beast(4), basic('Swamp')]);
    const shown: string[] = [];
    toEnd(t, (p) => { if (p.title === 'revealing cards from the top of a library' && p.body.k === 'chooseObjects') shown.push(...t.names(p.body.from)); });
    expect(shown).toStrictEqual(['Forest', 'Test Beast 1', 'Test Beast 2', 'Island', 'Test Beast 3']);
    expect(field()).toStrictEqual(['Test Beast 1', 'Test Beast 2', 'Test Beast 3', 'Test Mole']);
    expect(t.names(t.sc.state.zones.library[0] ?? []).sort()).toStrictEqual(['Forest', 'Island', 'Swamp', 'Test Beast 4']);
  });

  it('with too few in the library all of it is revealed, and the creature cards there enter', () => {
    const { t, field } = play([basic('Forest'), beast(1), basic('Island')]);
    toEnd(t);
    expect(field()).toStrictEqual(['Test Beast 1', 'Test Mole']);
    expect(t.names(t.sc.state.zones.library[0] ?? []).sort()).toStrictEqual(['Forest', 'Island']);
  });
});
