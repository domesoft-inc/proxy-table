// "Choose an opponent", "choose another player", "target opponent chooses ...": choices made as
// the effect resolves (CR 608.2d), not targets (CR 115.1). The player chosen is "that player" for
// the rest of the effect. Cards written as text, compiled, and played through engine.apply.
import { describe, expect, it } from 'vitest';
import type { Prompt } from './prompts.js';
import { aimAt, both, pick, playTable, readings, written, type Chooser, type PlayTable } from './testing/play.js';
import { basic, creature } from './testing/scenario.js';
import { compileText } from './text/compile.js';
import { explainAbility } from './text/explain.js';
import { withoutSpans } from './text/testing.js';

const choose = (seat: number): Chooser => (p) => (p.body.k === 'choosePlayer' ? { k: 'choosePlayer', seat } : undefined);
const asked = (t: PlayTable, k: Prompt['body']['k']): Prompt[] => t.asked.filter((p) => p.body.k === k);

describe('choosing a player as an effect resolves', () => {
  it('"Choose an opponent. That player discards a card.": asked of the controller, among opponents, and remembered', () => {
    const jab = written('Test Jab', 'Sorcery', '{B}', 'Choose an opponent. That player discards a card.');
    expect(readings(jab)).toStrictEqual(['understood']);
    const t = playTable({ players: 3, hands: [[jab], [basic('Swamp')], [basic('Island')]] });
    t.cast(0, 'Test Jab', choose(2));
    const [p] = asked(t, 'choosePlayer');
    expect(p).toMatchObject({ seat: 0, body: { k: 'choosePlayer', options: [1, 2] } });
    // No target was chosen as it was cast: an opponent with hexproof could be chosen (CR 115.1).
    expect(asked(t, 'targets')).toStrictEqual([]);
    expect(t.hand(2)).toStrictEqual([]);
    expect(t.hand(1)).toHaveLength(1);
  });

  it('with one opponent left there is nothing to ask', () => {
    const jab = written('Test Jab', 'Sorcery', '{B}', 'Choose an opponent. That player discards a card.');
    const t = playTable({ hands: [[jab], [basic('Swamp')]] });
    t.cast(0, 'Test Jab');
    expect(asked(t, 'choosePlayer')).toStrictEqual([]);
    expect(t.hand(1)).toStrictEqual([]);
  });

  it('"choose another player" in a triggered ability, and "that player" over several sentences', () => {
    const envoy = written('Test Envoy', 'Creature — Advisor', '{2}{W}', 'When Test Envoy enters, choose another player. That player loses 2 life. You draw a card for each creature that player controls.', { pt: '1/3' });
    expect(readings(envoy)).toStrictEqual(['understood']);
    const t = playTable({ players: 3, hands: [[envoy], [], []], battlefield: [[], [], [creature('Test Bear', '{1}{G}', 2, 2), creature('Test Cub', '{G}', 1, 1)]], libraries: [[basic('Plains'), basic('Plains'), basic('Plains')], [], []] });
    t.cast(0, 'Test Envoy', choose(2));
    expect(t.life(2)).toBe(38);
    expect(t.life(1)).toBe(40);
    expect(t.hand(0)).toHaveLength(2);
  });

  it('"choose a player" offers everyone, the chooser too', () => {
    const boon = written('Test Boon', 'Instant', '{G}', 'Choose a player. That player gains 4 life.');
    const t = playTable({ players: 3, hands: [[boon], [], []] });
    t.cast(0, 'Test Boon', choose(0));
    expect(asked(t, 'choosePlayer')[0]?.body).toMatchObject({ options: [0, 1, 2] });
    expect(t.life(0)).toBe(44);
  });

  it('the choice is the default when the answer names nobody offered, and a wrong seat is refused', () => {
    const jab = written('Test Jab', 'Sorcery', '{B}', 'Choose an opponent. That player discards a card.');
    const t = playTable({ players: 3, hands: [[jab], [basic('Swamp')], [basic('Island')]] });
    t.d.act(0, { t: 'cast', obj: t.sc.id('Test Jab'), face: 'front' });
    while (t.sc.state.pending?.prompts[0]?.body.k !== 'choosePlayer') {
      if (t.sc.state.pending) t.d.answerDefault(t.sc.state.pending.prompts[0]!.seat);
      else t.d.pass(t.sc.state.turn.priority as number);
    }
    const prompt = t.sc.state.pending.prompts[0]!;
    expect(t.d.refuse(0, { t: 'answer', prompt: prompt.id, answer: { k: 'choosePlayer', seat: 0 } })).toMatch(/players shown/);
    expect(prompt.default).toStrictEqual({ k: 'choosePlayer', seat: 1 });
  });

  it('"Target opponent chooses a creature they control. Destroy it.": the opponent picks, among their own', () => {
    const edict = written('Test Verdict', 'Sorcery', '{1}{B}', 'Target opponent chooses a creature they control. Destroy it.');
    expect(readings(edict)).toStrictEqual(['understood']);
    const t = playTable({ hands: [[edict], []], battlefield: [[creature('Test Hound', '{R}', 2, 1)], [creature('Test Bear', '{1}{G}', 2, 2), creature('Test Ogre', '{3}{R}', 4, 4)]] });
    let offered: string[] = [];
    t.cast(0, 'Test Verdict', both(aimAt([1]), (p, tt) => {
      if (p.body.k === 'chooseObjects') offered = tt.names(p.body.from);
      return pick('Test Ogre')(p, tt);
    }));
    expect(asked(t, 'chooseObjects')[0]?.seat).toBe(1);
    expect(offered).toStrictEqual(['Test Bear', 'Test Ogre']);
    expect(t.sc.find('Test Ogre').zone).toBe('graveyard');
    expect(t.sc.find('Test Bear').zone).toBe('battlefield');
    expect(t.sc.find('Test Hound').zone).toBe('battlefield');
  });

  it('what was read is explained in card English and reads back the same', () => {
    for (const [text, isSpell] of [
      ['Choose an opponent. That player discards a card.', true],
      ['Choose a player. That player gains 4 life.', true],
      ['Target opponent chooses a creature they control. Destroy it.', true],
    ] as const) {
      const ir = compileText(text, { isSpell });
      expect(ir.map((a) => a.conf), text).toStrictEqual(['understood']);
      const english = ir.map(explainAbility).join('\n');
      expect(withoutSpans(compileText(english, { isSpell })), english).toStrictEqual(withoutSpans(ir));
    }
  });

  it('where the rest is not understood, the whole line is left by hand and nobody is chosen by the engine', () => {
    const [a] = compileText('When ~ dies, choose an opponent. That player gets an emblem of some kind.');
    expect(a).toMatchObject({ conf: 'none', effect: { steps: [{ op: 'manual', text: 'When ~ dies, choose an opponent. That player gets an emblem of some kind.' }] } });
  });
});
