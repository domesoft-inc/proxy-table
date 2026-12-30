// What an attack is asked afterwards (CR 608.2i, 508.6), and two wordings of the explanations.
import { describe, expect, it } from 'vitest';
import type { AbilityIR } from './ir.js';
import { attackersLastTurn, countTurn } from './state.js';
import { compileText } from './text/compile.js';
import { explainAbility } from './text/explain.js';
import { aimAt, both, countNamed, playTable, readCard, say } from './testing/play.js';
import type { Chooser } from './testing/play.js';
import { advance } from './testing/advance.js';
import { creature } from './testing/scenario.js';

describe('"if you attacked with creatures with total power 6 or greater this combat" (CR 608.2i)', () => {
  const pup = readCard('Test Pup', 'Creature — Kobold', '{R}', 'Whenever ~ attacks, if you attacked with creatures with total power 6 or greater this combat, create a Treasure token.', '1/1');
  const shrink = readCard('Test Shrink', 'Instant', '{0}', 'Target creature gets -2/-0 until end of turn.');
  const grow = readCard('Test Grow', 'Instant', '{0}', 'Target creature gets +3/+3 until end of turn.');
  const kill = readCard('Test Bolt', 'Instant', '{0}', 'Destroy target creature.');
  /** Attacks with the pup (1) and an ox of that power, answers the trigger with a spell on the ox, and lets both resolve. */
  const play = (power: number, reply: string): number => {
    const t = playTable({ hands: [[shrink, grow, kill], []], battlefield: [[pup, creature('Test Ox', '{3}', power, 5)], []] });
    advance(t, (s) => s.turn.step === 'declareAttackers' && s.pending !== null);
    const p = t.sc.state.pending?.prompts[0];
    t.d.act(0, { t: 'answer', prompt: p?.id ?? '', answer: { k: 'attackers', attacks: ['Test Pup', 'Test Ox'].map((n) => ({ id: t.sc.id(n), target: { player: 1 } })) } } as never);
    const choose: Chooser = both(aimAt(['Test Ox']), say(true));
    t.put(0, reply, choose);
    t.settle(choose);
    return countNamed(t, 'Treasure');
  };
  it('a creature made smaller, or gone, since it was declared still counts as it was', () => {
    expect([play(5, 'Test Shrink'), play(5, 'Test Bolt')]).toStrictEqual([1, 1]);
  });
  it('one made bigger afterwards does not make up for it', () => {
    expect(play(4, 'Test Grow')).toBe(0);
  });
});

it('"attacked you during their last turn", asked in a turn of theirs: the one they finished before it', () => {
  const { state } = playTable().sc;
  const them = state.players[1] as { attackedPlayers?: { seat: number; turn: number }[] };
  countTurn(state, 1, 20);
  them.attackedPlayers = [{ seat: 0, turn: 20 }];
  // Their next turn has begun: the attack of the one before still counts, one of this turn does not yet.
  countTurn(state, 1, 22);
  state.turn.active = 1;
  expect(attackersLastTurn(state, 0)).toStrictEqual([1]);
  them.attackedPlayers = [{ seat: 0, turn: 22 }];
  expect(attackersLastTurn(state, 0)).toStrictEqual([]);
  state.turn.active = 0;
  expect(attackersLastTurn(state, 0)).toStrictEqual([1]);
});

describe('explanations', () => {
  const said = (s: string, isSpell = false): string => explainAbility(compileText(s, { isSpell })[0] as AbilityIR);
  it('several Equipment are Equipment', () => {
    expect(said('Equipment you control have equip {1}.')).toBe('Equipment you control have equip {1}.');
  });
  it('a token with a size of its own is not called 0/0; one that is 0/0 is', () => {
    expect(said('Create a green Ooze creature token with "This token\'s power and toughness are each equal to the number of lands you control."', true)).not.toContain('0/0');
    expect(said('Create a 0/0 green Ooze creature token with "This token gets +1/+1 for each land you control."', true)).toContain('0/0 green Ooze');
  });
});
