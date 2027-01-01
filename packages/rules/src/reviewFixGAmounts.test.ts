// Amounts that are fixed by the words: two or none of the cards looked at (text/grammar/digs.ts), a life total doubled (control.ts), and what cannot be paid (cumulative.ts).
import { describe, expect, it } from 'vitest';
import { validateAnswer } from './answers.js';
import { explainAbility } from './text/explain.js';
import type { Chooser } from './testing/play.js';
import { both, playedWhole, readCard, say } from './testing/play.js';
import { advance } from './testing/advance.js';
import { basic, placed } from './testing/scenario.js';

const deck = Array.from({ length: 12 }, () => basic('Forest'));
const rite = (text: string) => readCard('Test Rite', 'Instant', '{R}', text);
const some = (n: number): Chooser => (p) => (p.body.k === 'chooseObjects' && p.body.max > 0 ? { k: 'chooseObjects', objs: p.body.from.slice(0, n) } : undefined);

describe('"you may put two of them"', () => {
  const TWO = 'Look at the top five cards of your library. You may put two of them into your hand. Put the rest on the bottom of your library in a random order.';
  it('is two or none (CR 608.2d)', () => {
    const t = playedWhole({ hands: [[rite(TWO)], []], libraries: [deck, deck] });
    const wrong: boolean[] = [];
    t.cast(0, 'Test Rite', (p, at) => {
      if (p.body.k !== 'chooseObjects' || wrong.length > 0) return undefined;
      for (const n of [0, 1, 2, 3]) wrong.push(validateAnswer(at.sc.state, at.sc.lib, p, { k: 'chooseObjects', objs: p.body.from.slice(0, n) }) !== null);
      return { k: 'chooseObjects', objs: p.body.from.slice(0, 2) };
    });
    expect([wrong, t.hand(0).length]).toStrictEqual([[false, true, false, true], 2]);
    expect(rite(TWO).extra.map((a) => explainAbility(a)).join()).toContain('you may put 2 of them into your hand');
  });
  it('"up to two" is still one as well', () => {
    const t = playedWhole({ hands: [[rite(TWO.replace('put two', 'put up to two'))], []], libraries: [deck, deck] });
    t.cast(0, 'Test Rite', some(1));
    expect(t.hand(0).length).toBe(1);
  });
  it('as many as there are, with fewer than that', () => {
    const t = playedWhole({ hands: [[rite(TWO)], []], libraries: [[basic('Forest')], deck] });
    t.cast(0, 'Test Rite', some(1));
    expect(t.hand(0).length).toBe(1);
  });
});

describe('a doubled life total', () => {
  const after = (text: string, lives: number[], more: string[] = []): number[] => {
    const angel = readCard('Test Angel', 'Enchantment', '{W}', "You can't lose the game and your opponents can't win the game.");
    const t = playedWhole({ battlefield: [[angel, ...more.map((x, i) => readCard('Test Rule ' + 'ABC'[i], 'Enchantment', '{W}', x))], [angel]], hands: [[rite(text)], []], libraries: [deck, deck], life: lives });
    t.cast(0, 'Test Rite', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ player: 1 }]] } : undefined));
    return [t.life(0), t.life(1)];
  };
  it('below zero it is twice as far below: that much is lost (CR 107.1b, 701.10d)', () => {
    expect([after('Double your life total.', [-3, 20]), after("Double target player's life total.", [20, -4]), after('Double your life total.', [0, 20]), after('Double your life total.', [7, 20])])
      .toStrictEqual([[-6, 20], [20, -8], [0, 20], [14, 20]]);
  });
  it('the gain is a gain, and can be forbidden', () => {
    expect([after('Double your life total.', [7, 20], ["Players can't gain life."]), after('Double your life total.', [7, 20], ['If you would gain life, you gain that much life plus 1 instead.'])]).toStrictEqual([[7, 20], [15, 20]]);
  });
  it('an amount that only happens to be below zero is none', () => {
    expect(after('You gain life equal to your life total.', [-3, 20])[0]).toBe(-3);
  });
});

describe('cumulative upkeep an opponent gains life for', () => {
  const beast = readCard('Test Beast', 'Creature — Beast', '{1}', 'Cumulative upkeep—An opponent gains 1 life.', '4/4');
  const play = (seats: number, rule: string | null, locked: number[] = []) => {
    const t = playedWhole({
      players: seats, libraries: Array.from({ length: seats }, () => deck), life: Array.from({ length: seats }, () => 20), turn: { active: seats - 1, step: 'main1' },
      battlefield: Array.from({ length: seats }, (_x, i) => [...(i === 0 ? [placed(beast, {})] : []), ...(rule !== null && locked.includes(i) ? [readCard('Test Rule', 'Enchantment', '{1}', rule)] : [])]),
    });
    const offered: number[][] = [];
    const asked: string[] = [];
    advance(t, (s) => s.turn.active === 0 && s.turn.step === 'main1', both((p) => {
      asked.push(p.body.k);
      if (p.body.k === 'choosePlayer') offered.push([...p.body.options]);
      return undefined;
    }, say(true)));
    return { stays: t.sc.state.zones.battlefield.some((id) => t.names([id])[0] === 'Test Beast'), lives: t.sc.state.players.map((p) => p.life), offered, asked: asked.includes('yesNo') };
  };
  it('is paid by one who can', () => {
    expect(play(2, null)).toMatchObject({ stays: true, lives: [20, 21] });
  });
  it('cannot be paid where nobody can gain life (CR 119.7)', () => {
    expect(play(2, "Your opponents can't gain life.", [0])).toMatchObject({ stays: false, lives: [20, 20], asked: false });
  });
  it('only those who can are offered', () => {
    const r = play(4, "You can't gain life.", [1]);
    expect([r.stays, r.offered]).toStrictEqual([true, [[2, 3]]]);
  });
});
