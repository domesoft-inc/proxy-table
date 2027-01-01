// Encore (CR 702.141a): for each opponent, a token that is a copy of the card exiled from the
// graveyard to pay for this, that attacks that opponent this turn if able; the tokens have haste
// and are sacrificed at the beginning of the next end step.
//
// Each token is made by the token instruction (effects/tokens.ts), so what changes how many
// tokens a player creates applies to it (CR 614.1a), and every token it makes must attack that
// opponent. "Attacks that opponent if able" is the requirement combat.ts already holds creatures
// to (CR 508.1d), made in the name of the opponent to attack.
import { keywordAbility } from '../ir.js';
import { newId } from '../rng.js';
import type { Answer } from '../prompts.js';
import { opponentsOf } from '../state.js';
import type { Out, QStep, Run, StepOf } from './context.js';
import { makeTokens } from './tokens.js';

export function encore(run: Run, _step: StepOf<'encore'>): Out {
  const tokens: QStep[] = opponentsOf(run.state, run.you).map((seat) => ({ op: '_encoreToken' as const, seat }));
  run.memo.them = [];
  if (tokens.length === 0) return 'next';
  return [
    // (All of them are made at the same time, CR 702.141a.)
    { op: '_loop', at: 'start' }, ...tokens, { op: '_loop', at: 'end' },
    { op: 'grant', what: { t: 'it' }, abilities: [keywordAbility('haste')], dur: 'permanent' },
    { op: 'delayed', when: { ev: 'step', step: 'end', whose: 'each' }, body: { steps: [{ op: 'sacrifice', what: { t: 'it' } }] } },
  ];
}

export function encoreToken(run: Run, step: StepOf<'_encoreToken'>, answers: Answer[] | null): Out {
  const { state, memo } = run;
  const before = [...memo.them];
  const out = makeTokens(run, {
    op: 'token', n: 1, spec: { colors: [], supertypes: [], types: [], subtypes: [], abilities: [], copyOf: { t: 'self' } },
  }, answers);
  if (out === 'asked') { memo.them = before; return out; }
  const made = [...memo.them];
  memo.them = [...before, ...made];
  if (made.length > 0) {
    const all = state.combatRules ?? (state.combatRules = []);
    all.push({ id: newId(state, 'c', (id) => all.some((e) => e.id === id)), rule: { k: 'mustAttackYou' }, objs: made, controller: step.seat, duration: 'untilEOT', createdTurn: state.turn.number });
  }
  return out;
}
