// Readings of later times, graveyard abilities and activation and cast restrictions (CR 113.6,
// 601.3, 602.2, 602.5, 603.7, 611.2): what is read, what stays with the players because some of its
// words were not, and that the reader's own words (explain.ts) read back to the same thing.
import { describe, expect, it } from 'vitest';
import { isAutomatic } from '../effects.js';
import type { AbilityIR } from '../ir.js';
import { compileText } from './compile.js';
import { explainAbility } from './explain.js';

const one = (text: string, isSpell = false): AbilityIR => {
  const got = compileText(text, { isSpell });
  expect(got, text).toHaveLength(1);
  return got[0] as AbilityIR;
};
const COMBAT = ['beginCombat', 'declareAttackers', 'declareBlockers', 'firstStrikeDamage', 'combatDamage', 'endCombat'];
const bare = (a: AbilityIR): string => JSON.stringify(a, (k, v: unknown) => (k === 'span' || k === 'text' || k === 'texts' ? undefined : v));

describe('activation restrictions (CR 602.5b)', () => {
  it.each([
    ['{1}: Draw a card. Activate only during combat.', { during: COMBAT }],
    ['{1}: Draw a card. Activate this ability only during combat after blockers are declared.', { during: COMBAT.slice(2) }],
    ['{1}: Draw a card. Activate only during the declare blockers step.', { during: ['declareBlockers'] }],
    ['{1}: Draw a card. Activate only during your upkeep.', { during: ['upkeep'], cond: { c: 'yourTurn' } }],
    ['{1}: Draw a card. Activate only twice each turn.', { perTurn: 2 }],
    ['{1}: Draw a card. Activate only three times each turn.', { perTurn: 3 }],
    ['{1}: Draw a card. Activate only during combat and only once each turn.', { during: COMBAT, limit: 'oncePerTurn' }],
    ['{1}: Draw a card. Activate only during your turn and only if you control a creature.', { cond: { c: 'all', conds: [{ c: 'yourTurn' }, { c: 'controls' }] } }],
    ['{1}: Draw a card. Activate only as a sorcery and only if you control a creature.', { timing: 'sorcery', cond: { c: 'controls' } }],
    ['{1}: Draw a card. Activate only if you have more life than each opponent.', { cond: { c: 'forPlayer', who: 'eachOpponent', cond: { c: 'compare', a: { lifeOf: 'you' }, cmp: '>', b: { lifeOf: 'thatPlayer' } } } }],
  ])('%s', (text, want) => {
    const a = one(text);
    expect(a).toMatchObject({ kind: 'activated', conf: 'understood', effect: { steps: [{ op: 'draw' }] }, ...want });
    expect(isAutomatic(a)).toBe(true);
  });

  it.each([
    '{1}: Draw a card. Activate only before blockers are declared.',
    '{1}: Draw a card. Activate only during combat and only if a creature danced this turn.',
    '{1}: Draw a card. Activate only as a sorcery and only during combat.',
    '{1}: Draw a card. Activate only once each turn and only twice each turn.',
    '{1}: Draw a card. Activate only during combat or whenever you like.',
  ])('a restriction with words that are not read stays with the players whole: %s', (text) => {
    const a = one(text);
    expect(a.conf).toBe('none');
    expect(a).not.toHaveProperty('during');
    expect(a).not.toHaveProperty('perTurn');
    expect(a).toMatchObject({ timing: 'instant', effect: { steps: [{ op: 'manual', text }] } });
  });

  it('who may activate: any player, and an opponent only', () => {
    expect(one("{2}: ~'s controller loses 1 life. Any player may activate this ability.")).toMatchObject({ who: 'anyPlayer', conf: 'understood', effect: { steps: [{ op: 'loseLife', who: 'sourceController', n: 1 }] } });
    // The controller may by the rules (CR 602.2), so "any opponent may" makes it every player.
    expect(one("{2}: ~'s controller loses one life, any opponent may activate this ability.")).toMatchObject({ who: 'anyPlayer', conf: 'understood', effect: { steps: [{ op: 'loseLife' }] } });
    expect(one('{2}: You lose 1 life. Only your opponents may activate this ability.')).toMatchObject({ who: 'anyOpponent', conf: 'understood' });
    expect(one('{2}: You lose 1 life. Any player may activate this ability on a Tuesday.')).toMatchObject({ conf: 'none' });
    expect(one('{2}: You lose 1 life. Any player may activate this ability on a Tuesday.')).not.toHaveProperty('who');
  });
});

describe('"Cast this spell only ..." (CR 601.3)', () => {
  it('a condition, steps, or both', () => {
    expect(one('Cast this spell only if you control a creature.', true)).toMatchObject({ kind: 'static', conf: 'understood', mods: [{ rule: { k: 'castOnlyIf', cond: { c: 'controls' } } }] });
    expect(one('Cast this spell only during combat.', true)).toMatchObject({ kind: 'static', mods: [{ rule: { k: 'castOnlyIf', during: COMBAT } }] });
    expect(one('Cast ~ only during your turn and only if you control an artifact.', true)).toMatchObject({ mods: [{ rule: { k: 'castOnlyIf', cond: { c: 'all' } } }] });
    expect(isAutomatic(one('Cast this spell only during the declare attackers step.', true))).toBe(true);
  });

  it('a condition without words here, or a limit that is no cast restriction, leaves the line unread', () => {
    expect(one('Cast this spell only if you danced this turn.', true)).toMatchObject({ kind: 'unread', conf: 'none' });
    expect(one('Cast this spell only once each turn.', true)).toMatchObject({ kind: 'unread', conf: 'none' });
    expect(one('Cast this spell only as a sorcery.', true)).toMatchObject({ kind: 'unread', conf: 'none' });
  });
});

describe('abilities that return their own card from the graveyard (CR 113.6)', () => {
  it('an activated one works from the graveyard', () => {
    expect(one('{4}{B}{B}: Return ~ from your graveyard to the battlefield tapped.')).toMatchObject({ kind: 'activated', zone: 'graveyard', conf: 'understood', effect: { steps: [{ op: 'move', what: { t: 'self' }, to: 'battlefield', from: 'graveyard', tapped: true }] } });
    expect(one('{2}{R}: Return ~ from your graveyard to your hand. Activate only as a sorcery.')).toMatchObject({ zone: 'graveyard', timing: 'sorcery', effect: { steps: [{ op: 'move', to: 'hand', from: 'graveyard' }] } });
    expect(one('{1}{B}: Put ~ from your graveyard onto the battlefield under your control.')).toMatchObject({ zone: 'graveyard', effect: { steps: [{ under: 'you', from: 'graveyard' }] } });
  });

  it('a triggered one does when its event is not about the card itself', () => {
    expect(one('Whenever you cast a Dragon spell, you may return ~ from your graveyard to the battlefield.')).toMatchObject({ kind: 'triggered', zone: 'graveyard', optional: true, conf: 'understood' });
    expect(one('At the beginning of your upkeep, you may pay {B}. If you do, return ~ from your graveyard to your hand.')).toMatchObject({ kind: 'triggered', zone: 'graveyard', conf: 'understood' });
    expect(one('When ~ dies, return ~ from your graveyard to the battlefield at the beginning of the next end step.')).not.toHaveProperty('zone');
    expect(one('Whenever you cast a Dragon spell, draw a card.')).not.toHaveProperty('zone');
  });

  it('what follows the words that are read is not dropped', () => {
    expect(one("{1}{B}: Return ~ from your graveyard to the battlefield under an opponent's control.")).toMatchObject({ conf: 'none' });
    expect(one('{1}{B}: Return ~ from your graveyard to the top of your library.')).toMatchObject({ conf: 'none' });
  });
});

describe('later times (CR 603.7, 611.2)', () => {
  it('durations that end in a later turn of the controller', () => {
    expect(one('Gain control of target creature until the end of your next turn.', true)).toMatchObject({ conf: 'understood', effect: { steps: [{ op: 'control', dur: 'untilEndOfYourNextTurn' }] } });
    expect(one('Target creature gets +2/+2 until the beginning of your next end step.', true)).toMatchObject({ conf: 'understood', effect: { steps: [{ op: 'pump', dur: 'untilYourNextEndStep' }] } });
    expect(one('Target creature gains flying until your next upkeep.', true)).toMatchObject({ conf: 'understood', effect: { steps: [{ op: 'grant', dur: 'untilYourNextUpkeep' }] } });
    expect(one("Target creature gets +2/+2 until the beginning of its controller's next untap step.", true).conf).not.toBe('understood');
  });

  it('the permanent just exiled comes back in its controller\'s end step', () => {
    const blink = one('Exile target creature. Its controller may return it to the battlefield under their control at the beginning of their next end step.', true);
    expect(blink).toMatchObject({ conf: 'understood', effect: { steps: [{ op: 'exile' }, { op: 'delayed', when: { ev: 'step', step: 'end', of: 'controllerOfIt' },
      body: { steps: [{ op: 'may', who: 'thatPlayer', body: { steps: [{ op: 'move', what: { t: 'it' }, to: 'battlefield', under: 'thatPlayer' }] } }] } }] } });
    const back = one("When ~ enters, exile target creature an opponent controls. Return it to the battlefield under that opponent's control at the beginning of their next end step.");
    expect(back).toMatchObject({ conf: 'understood', effect: { steps: [{ op: 'exile' }, { op: 'delayed', when: { of: 'controllerOfIt' }, body: { steps: [{ op: 'move', under: 'thatPlayer' }] } }] } });
  });

  it('"their" with nobody it could plainly be is not guessed', () => {
    expect(one('Exile all creatures. Its controller may return it to the battlefield under their control at the beginning of their next end step.', true).conf).toBe('none');
    expect(one('Draw a card. Its controller may return it to the battlefield under their control at the beginning of their next end step.', true).conf).toBe('none');
    expect(one('Exile target creature. Return it to the battlefield under their control at the beginning of their next end step, then dance.', true).conf).toBe('none');
  });

  it('a moment of another player\'s turn, and a trigger that lasts the turn', () => {
    expect(one("Target opponent discards a card. Draw a card at the beginning of that player's next upkeep.", true)).toMatchObject({ conf: 'understood', effect: { steps: [{ op: 'discard' }, { op: 'delayed', when: { ev: 'step', step: 'upkeep', of: 'thatPlayer' } }] } });
    expect(one('Until end of turn, whenever a player casts a spell, create a 1/1 white Spirit creature token with flying.', true)).toMatchObject({ conf: 'understood', effect: { steps: [{ op: 'delayed', dur: 'untilEOT', when: { ev: 'cast', whose: 'each' }, body: { steps: [{ op: 'token' }] } }] } });
    expect(one('Until end of turn, whenever a player dances, create a 1/1 white Spirit creature token with flying.', true).conf).not.toBe('understood');
  });
});

describe("the reader's own words read back the same (explain.ts)", () => {
  it.each([
    ["{2}: ~'s controller loses 1 life. Any player may activate this ability.", false],
    ['{2}: You lose 1 life. Only your opponents may activate this ability.', false],
    ['{4}{B}{B}: Return ~ from your graveyard to the battlefield tapped.', false],
    ['{2}{R}: Return ~ from your graveyard to your hand. Activate only as a sorcery.', false],
    ['Whenever you cast a Dragon spell, you may return ~ from your graveyard to the battlefield.', false],
    ['Gain control of target creature until the end of your next turn.', true],
    ['Target creature gets +2/+2 until the beginning of your next end step.', true],
    ['Exile target creature. Its controller may return it to the battlefield under their control at the beginning of their next end step.', true],
    ["When ~ enters, exile target creature an opponent controls. Return it to the battlefield under that opponent's control at the beginning of their next end step.", false],
    ["Target opponent discards a card. Draw a card at the beginning of that player's next upkeep.", true],
    ['{1}: Draw a card. Activate only during combat and only once each turn.', false],
    ['{1}: Draw a card. Activate only during your upkeep.', false],
    ['{1}: Draw a card. Activate only three times each turn.', false],
    ['{1}: Draw a card. Activate only during your turn and only if you have more life than each opponent.', false],
    ['Cast this spell only during your turn and only if you control a creature.', true],
    ['Cast this spell only during the declare blockers step.', true],
  ] as [string, boolean][])('%s', (text, isSpell) => {
    const a = one(text, isSpell);
    const again = one(explainAbility(a), isSpell);
    expect(bare(again)).toBe(bare(a));
  });
});
