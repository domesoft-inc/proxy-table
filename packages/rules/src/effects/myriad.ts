// Myriad (CR 702.116): as the attack trigger resolves, for each opponent other than the defending
// player the controller may create a token that is a copy of the creature, tapped and attacking
// that player or a planeswalker they control; the tokens made are exiled at end of combat.
//
// The tokens are put onto the battlefield attacking (CR 508.4): none was declared as an attacker,
// so nothing that triggers on an attack sees them, their own myriad included. They copy the
// creature as it is, copy effects on it included (CR 707.3), and nothing else about it: no
// counters, no Equipment (CR 707.2). Each is made by the token instruction (effects/tokens.ts),
// so what changes how many tokens a player creates applies to it (CR 614.1a).
//
// A creature that has left the battlefield before this resolves is copied as it last was there
// (CR 608.2h): the token instruction takes the values kept as it left (GameState.leftValues).
import { makePrompt } from '../agenda.js';
import { chars } from '../characteristics.js';
import type { Answer, Prompt } from '../prompts.js';
import { newId } from '../rng.js';
import type { Binding, ObjId, Seat, Target } from '../state.js';
import { findObject, objectsIn, opponentsOf } from '../state.js';
import { seatWord } from '../turnOrder.js';
import type { Out, QStep, Run, StepOf } from './context.js';
import { askFor } from './context.js';
import { makeTokens } from './tokens.js';

/** The player the creature attacks, or attacked (CR 506.2, 508.5): from combat, else as the trigger saw it. */
function defendingPlayer(run: Run): Seat | null {
  const now = run.state.turn.combat?.attackers.find((a) => a.id === (run.self ?? run.st.source));
  if (now) return now.defender;
  const b = run.st.bindings.defender;
  return b && 'player' in b ? b.player : null;
}

/** The planeswalkers a player controls: what a token may attack instead of that player. */
function walkersOf(run: Run, seat: Seat): ObjId[] {
  return objectsIn(run.state, 'battlefield').map((o) => chars(run.state, run.lib, o.id)).filter((d) => d.controller === seat && d.types.includes('planeswalker')).map((d) => d.id);
}

export function myriad(run: Run, _step: StepOf<'myriad'>, answers: Answer[] | null): Out {
  const { state } = run;
  const defender = defendingPlayer(run);
  // Not attacking and never seen attacking: there is no defending player to leave out, so nothing is made.
  if (defender === null || !state.turn.combat) return 'next';
  const others = opponentsOf(state, run.you).filter((s) => s !== defender);
  if (others.length === 0) return 'next';
  const plan = others.map((seat) => ({ seat, walkers: walkersOf(run, seat) }));
  if (!answers) {
    const prompts: Prompt[] = [];
    for (const p of plan) {
      prompts.push(makePrompt(state, {
        seat: run.you, for: run.obj.id, title: 'deciding whether to make a myriad token',
        body: { k: 'yesNo', text: "Myriad: create a token that's a copy of the creature, tapped and attacking " + seatWord(p.seat) + '?' }, default: { k: 'yesNo', yes: false },
      }));
      // "that player or a planeswalker they control": asked only when there is one.
      if (p.walkers.length > 0) prompts.push(makePrompt(state, {
        seat: run.you, for: run.obj.id, title: 'choosing what a myriad token attacks',
        body: { k: 'chooseObjects', from: p.walkers, min: 0, max: 1, text: 'If you make that token: a planeswalker of ' + seatWord(p.seat) + ' for it to attack (none: it attacks the player)' },
        default: { k: 'chooseObjects', objs: [] },
      }));
    }
    return askFor(run, prompts);
  }
  const out: QStep[] = [];
  let i = 0;
  for (const p of plan) {
    const yes = answers[i++];
    const pick = p.walkers.length > 0 ? answers[i++] : undefined;
    if (!yes || yes.k !== 'yesNo' || !yes.yes) continue;
    const walker = pick && pick.k === 'chooseObjects' ? pick.objs.find((id) => p.walkers.includes(id)) : undefined;
    out.push({ op: '_myriadToken', attacks: walker !== undefined ? { obj: walker } : { player: p.seat } });
  }
  if (out.length === 0) return 'next';
  run.memo.them = [];
  return [{ op: '_loop', at: 'start' }, ...out, { op: '_loop', at: 'end' }, { op: '_myriadExile' }];
}

/** One of the tokens: made as any token copy is, attacking what was chosen, and counted with the ones before it. */
export function myriadToken(run: Run, step: StepOf<'_myriadToken'>, answers: Answer[] | null): Out {
  const before = [...run.memo.them];
  // What it was to attack is gone or theirs no longer: it attacks nothing and is only created (CR 508.4a).
  const at: Target | null = 'obj' in step.attacks && findObject(run.state, step.attacks.obj)?.zone !== 'battlefield' ? null : step.attacks;
  const out = makeTokens(run, {
    op: 'token', n: 1, tapped: true, ...(at ? { attacking: true as const } : {}),
    spec: { colors: [], supertypes: [], types: [], subtypes: [], abilities: [], copyOf: { t: 'self' } },
  }, answers, at);
  if (out === 'asked') return out;
  run.memo.them = [...before, ...run.memo.them];
  return out;
}

/** CR 702.116a: one delayed trigger exiles the tokens made, each by the id it has (CR 603.7c). */
export function myriadExile(run: Run, _step: StepOf<'_myriadExile'>): Out {
  const { state, memo } = run;
  const made = memo.them.filter((id) => findObject(state, id)?.zone === 'battlefield');
  if (made.length === 0) return 'next';
  const bindings: Record<string, Binding> = {};
  made.forEach((id, k) => { bindings['myriad' + k] = { obj: id }; });
  state.delayed.push({
    id: newId(state, 'd', (id) => state.delayed.some((d) => d.id === id)), created: state.eventSeq, controller: run.you, source: run.self,
    when: { ev: 'step', step: 'endCombat', whose: 'each' },
    effect: { steps: made.map((_id, k) => ({ op: 'move' as const, what: { t: 'bound' as const, name: 'myriad' + k }, to: 'exile' as const })) },
    bindings, once: true, duration: 'permanent', confidence: run.st.confidence,
    text: made.length === 1 ? 'Exile the token myriad made.' : 'Exile the tokens myriad made.',
  });
  return 'next';
}
