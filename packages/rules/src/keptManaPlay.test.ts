// "Until end of turn, you don't lose this mana as steps and phases end" (CR 106.4, 500.5) where the mana was not the very last
// thing done: "add {W}{W}{W} and you gain 3 life", "you may sacrifice another creature. If you do, add ..."; "they don't lose
// this mana"; "until end of combat, you don't lose this mana as steps end".
import { describe, expect, it } from 'vitest';
import { fight, playTable, readCard, readings, say, written } from './testing/play.js';
import { explainAbility } from './text/explain.js';

const words = (text: string): string[] => {
  const s = written('Test Card', 'Creature — Bear', '{1}', text, { pt: '2/2' });
  return s.extra.map((a, i) => (readings(s)[i] === 'understood' ? explainAbility(a) : 'by hand'));
};
const EOT = "Until end of turn, you don't lose this mana as steps and phases end.";
const EOC = "Until end of combat, you don't lose this mana as steps end.";

describe('read, and near misses left by hand', () => {
  it.each([
    ['Whenever this creature attacks, add {W}{W}{W} and you gain 3 life. ' + EOT, "Whenever ~ attacks, add {W}{W}{W}. You don't lose this mana until end of turn. You gain 3 life."],
    ['Whenever this creature attacks, add {R}{R}. ' + EOC, "Whenever ~ attacks, add {R}{R}. You don't lose this mana until end of combat."],
    ["At the beginning of each player's upkeep, that player adds {G}{G}{G}. Until end of turn, they don't lose this mana as steps and phases end.", "At the beginning of each upkeep, that player adds {G}{G}{G}. They don't lose this mana until end of turn."],
    // No mana was added; it is another player's than the words say.
    ['Whenever this creature attacks, you gain 3 life. ' + EOT, 'by hand'],
    ["At the beginning of each player's upkeep, that player adds {G}{G}{G}. " + EOT, 'by hand'],
    ["Whenever this creature attacks, add {G}. Until end of turn, they don't lose this mana as steps and phases end.", 'by hand'],
  ])('%s', (text, says) => expect(words(text)).toStrictEqual([says]));
});

describe('at the table', () => {
  /** After the combat, in the second main phase: the pool, the life, the by-hand prompts; and the mana there was in the combat damage step. */
  const after = (text: string) => {
    const t = playTable({ hands: [[], []], battlefield: [[readCard('Test Lord', 'Creature — Elf', '{1}', text, '3/3'), readCard('Test Bear', 'Creature — Bear', '{1}', '', '2/2')], []] });
    let inDamage = -1;
    const seen = (): void => { if (t.sc.state.turn.step === 'combatDamage') inDamage = t.sc.state.players[0]?.pool.length ?? 0; };
    const act = t.d.act.bind(t.d);
    t.d.act = (...a: Parameters<typeof act>) => { const r = act(...a); seen(); return r; };
    fight(t, [['Test Lord', 1]], [], say(true));
    return { step: t.sc.state.turn.step, pool: t.sc.state.players[0]?.pool.length, life: t.life(0), byHand: t.asked.filter((p) => p.body.k === 'resolveByHand').length, inDamage };
  };
  it('kept into the second main phase, with the life gained', () => {
    expect(after('Whenever this creature attacks, add {W}{W}{W} and you gain 3 life. ' + EOT)).toEqual({ step: 'main2', pool: 3, life: 43, byHand: 0, inDamage: 3 });
  });
  it('kept through combat and no longer', () => {
    expect(after('Whenever this creature attacks, add {R}{R}. ' + EOC)).toEqual({ step: 'main2', pool: 0, life: 40, byHand: 0, inDamage: 2 });
  });
  it('of a creature sacrificed for it', () => {
    expect(after("Whenever this creature attacks, you may sacrifice another creature. If you do, add an amount of {R} equal to the sacrificed creature's power. " + EOC)).toEqual({ step: 'main2', pool: 0, life: 40, byHand: 0, inDamage: 2 });
  });
  it('without the words it is gone with the step', () => {
    expect(after('Whenever this creature attacks, add {R}{R}.')).toEqual({ step: 'main2', pool: 0, life: 40, byHand: 0, inDamage: 0 });
  });
});
