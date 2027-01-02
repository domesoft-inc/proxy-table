// "Each player may discard their hand and draw five cards", "each player who controls a creature with
// power 4 or greater draws a card", "each player searches their library for a basic land card" (CR
// 101.4, 608.2c): the instructions of StepIR eachDoes are followed once for each of the players, one
// after the other in turn order starting with the active player, each of them "that player" meanwhile.
//
// Who of them did it ("each player who discarded a card this way") is kept in the resolution's memo
// for a later eachDoes. What all of them did together is one "this way" afterwards (results.ts).
import { makePrompt } from '../agenda.js';
import { chars } from '../characteristics.js';
import type { EffectIR, Quantity, StepIR } from '../ir.js';
import type { Answer } from '../prompts.js';
import { emit } from '../events.js';
import type { ObjId, Seat } from '../state.js';
import { findObject, howMany } from '../state.js';
import { loosen, MAX_SWARM_TRIGGERS, withParts } from '../swarm.js';
import { condition, syncTurnLog } from '../triggers.js';
import type { Out, QStep, Run, StepOf } from './context.js';
import { offerText } from './choices.js';
import { discardedTogether, searchedTogether } from './cards.js';
import { sacrificedTogether } from './zones.js';
import { actOf } from '../text/settleInTurn.js';
import { doesNothing } from './idle.js';
import { askFor, leftAs, objectsOf, players, quantity, speakingOf } from './context.js';
import { doneAs, resultLog } from './results.js';
import { holdsNow } from './flow.js';
import { heldBack } from './loop.js';
import { clone } from '../clone.js';

const DID: QStep = { op: '_inTurn', at: 'did' };
/** The instructions with a note, once they are done, that this player did it. */
function noted(steps: readonly StepIR[]): QStep[] {
  const [first, ...rest] = steps;
  if (!first) return [];
  if (first.op === 'may') return [{ ...first, ifYouDo: { steps: [DID as unknown as StepIR, ...(first.ifYouDo?.steps ?? [])] } }, ...rest];
  const of = doneAs(first);
  return [first, ...(of === undefined ? [DID] : [{ op: 'if' as const, cond: { c: 'result' as const, of }, then: { steps: [DID as unknown as StepIR] } }]), ...rest];
}

/**
 * "Each player may ..." (CR 101.4): all of them decide first, in turn order, each knowing what was
 * decided before them and nobody having done anything yet; then it is done. What is searched for,
 * discarded or sacrificed is chosen by all of them before any of it happens, and happens at once; other
 * things, and what comes after ("discard a card, then draw a card"), one player after the other.
 */
const inOrder = (run: Run, step: StepOf<'eachDoes'>, seats: Seat[]): Seat[] => {
  if (!step.order) return seats;
  // Turn order from this player on, or from the next one on (CR 101.4, 103.1).
  const all = run.state.players.length;
  const place = (s: Seat): number => (s - run.you - (step.order === 'youLast' ? 1 : 0) + 2 * all) % all;
  return [...seats].sort((a, b) => place(a) - place(b));
};
/** The instructions with their amounts as they are for this player now (StepIR eachDoes fixed). One the engine cannot tell is left to the instruction, which says so. */
function withAmounts(run: Run, seat: Seat, steps: readonly QStep[], only?: readonly number[]): QStep[] {
  return steps.map((s, i) => {
    if (only?.includes(i) === false || !('n' in s) || typeof s.n !== 'object' || s.n === null) return s;
    const blind = run.blind;
    const n = speakingOf(run, seat, () => quantity(run, s.n as Quantity));
    run.blind = blind;
    return n === null ? s : { ...s, n } as QStep;
  });
}
export function eachDoes(run: Run, step: StepOf<'eachDoes'>, answers: Answer[] | null): Out {
  const { state, lib, memo } = run;
  const { cond, did } = step;
  if (cond) syncTurnLog(state, lib);
  const doers = (step.act ? memo.doersOf?.[step.act] : memo.doers) ?? [];
  // What each chose in secret, or the votes for each, only this effect knows (Quantity said).
  const spoken = cond !== undefined && /"said":|"result":|"dealtThisWay"/.test(JSON.stringify(cond));
  const seats = inOrder(run, step, players(run, step.who, step.whoRef)).filter((s) => (did === undefined || doers.includes(s) === did)
    && (!cond || (spoken ? speakingOf(run, s, () => holdsNow(run, cond)) === true : condition(state, lib, cond, { controller: run.you, source: run.self, lki: run.st.sourceLki, that: s, player: s }) === true)));

  const before = run.st.bindings.player ?? null;
  const offer = step.body.steps[0];
  const said: boolean[] = Array.isArray(memo.scr) ? (memo.scr as boolean[]).slice() : [];
  const first = offer?.op === 'may' && offer.who === 'thatPlayer' && !offer.must && !offer.either && !offer.once && offer.again === undefined ? offer : null;
  if (first) {
    if (answers) said.push(answers[0]?.k === 'yesNo' && answers[0].yes);
    // Who could only do nothing (no card to discard, no creature to sacrifice) cannot choose it and is not asked (CR 608.2d, 609.3).
    for (let s = seats[said.length]; s !== undefined && speakingOf(run, s, () => doesNothing(run, first.body, (first.ifYouDo ?? first.whenYouDo) !== undefined)); s = seats[said.length]) said.push(false);
    const seat = seats[said.length];
    if (seat !== undefined) {
      memo.scr = said;
      // "Each opponent who doesn't loses 2 life": what a no leads to belongs to the question.
      const next = memo.q[1];
      const after = next?.op === 'eachDoes' && next.did !== undefined && !next.cond && players(run, next.who).includes(seat) ? { did: next.did, body: next.body } : null;
      return askFor(run, makePrompt(state, {
        seat, for: run.obj.id, title: 'deciding whether to do something optional',
        body: { k: 'yesNo', text: speakingOf(run, seat, () => offerText(run, first, after)) }, default: { k: 'yesNo', yes: false },
      }));
    }
    memo.scr = null;
  }
  const amounts = (seat: Seat, steps: readonly QStep[]): QStep[] => (step.fixed ? withAmounts(run, seat, steps, step.fixed === true ? undefined : step.fixed.map((i) => i - (step.body.steps.length - steps.length))) : [...steps]);
  // "Each player who doesn't ... Each player who does ...": both speak of the same offer, so the first leaves word of it as it was.
  const start: QStep = { op: '_inTurn', at: 'start', ...(did !== undefined && !first ? { retold: true as const } : {}) };
  const act = actOf(step);
  const end: QStep = { op: '_inTurn', at: 'end', ...(act ? { act } : {}) };
  // A search is hidden: all of them make it at once (CR 101.4a).
  const hunt = first ? (first.ifYouDo || first.whenYouDo || first.ifYouDont ? [] : first.body.steps) : step.body.steps;
  const alone = first ? step.body.steps.length === 1 : true;
  if (seats.length > 1 && alone && searchedTogether(hunt[0]) && (hunt.length === 1 || (hunt.length === 2 && hunt[1]?.op === 'shuffle' && hunt[1].who === 'thatPlayer'))) {
    return [start, { op: '_searchTogether', seats: first ? seats.filter((_s, i) => said[i]) : seats, step: hunt[0] }, end];
  }
  // Which card each gives up is hidden too until all have chosen, and then all are discarded at once; so
  // are permanents sacrificed. What each does after it speaks of the player alone, not of what they gave up.
  const [lead, ...rest] = hunt;
  if (seats.length > 1 && alone && (discardedTogether(lead) || sacrificedTogether(lead)) && !/"t":"(it|result|aside|oneOf)"|"result"|"samePut"/.test(JSON.stringify(rest))) {
    const those = first ? seats.filter((_s, i) => said[i]) : seats;
    return [
      start, lead.op === 'playerSacrifices' ? { op: '_sacrificeTogether', seats: those, step: lead } : { op: '_discardTogether', seats: those, step: lead },
      ...(rest.length === 0 ? [] : [...those.flatMap((seat): QStep[] => [{ op: '_player', binding: { player: seat } }, ...amounts(seat, rest), { op: '_inTurn', at: 'done' }]), { op: '_player' as const, binding: before }]),
      end,
    ];
  }
  // "Starting with you" is one after the other; else what they do is done by all of them at the same time (CR 101.4, 608.2e-f).
  const together = step.order === undefined && !ONE_BY_ONE.test(JSON.stringify(step.body));
  // (Whether a player who may put a card onto the battlefield did it is seen from the card, which then cannot wait for the others: it is
  // of one moment with theirs all the same.)
  const puts = first !== null && first.body.steps.length === 2 && first.body.steps[0]?.op === 'chooses' && first.body.steps[1]?.op === 'move';
  const held = together && !puts && (first !== null || doneAs(step.body.steps[0]) === undefined) ? heldBack(step.body.steps) : null;
  const body = held ?? step.body.steps;
  const lead0 = body[0];
  const out: QStep[] = [start, ...(together ? [{ op: '_loop' as const, at: 'start' as const }] : [])];
  seats.forEach((seat, i) => out.push({ op: '_player', binding: { player: seat } }, ...noted(first && lead0?.op === 'may' ? [{ ...lead0, said: said[i] === true }, ...body.slice(1)] : step.fixed ? amounts(seat, body) as StepIR[] : body), { op: '_inTurn', at: 'done' }));
  if (held) out.push({ op: '_atOnce', bindings: clone(run.st.bindings) });
  if (together) out.push({ op: '_loop', at: 'end' });
  out.push({ op: '_player', binding: before }, end);
  return out;
}

export function inTurn(run: Run, step: StepOf<'_inTurn'>): Out {
  const { memo } = run;
  const log = resultLog(run);
  if (step.at === 'start') {
    if (step.retold) memo.retold = true; else memo.doers = [];
    memo.turnsFrom = log.seq;
    memo.turnsThem = [];
  } else if (step.at === 'done') {
    memo.turnsThem = [...new Set([...(memo.turnsThem ?? []), ...memo.them])];
  } else if (step.at === 'did') {
    const b = run.st.bindings.player;
    if (b && 'player' in b && !memo.retold) memo.doers = [...(memo.doers ?? []), b.player as Seat];
  } else {
    if (step.act && !memo.retold) memo.doersOf = { ...memo.doersOf, [step.act]: memo.doers ?? [] };
    delete memo.retold;
    // "Those creatures", "they": what every one of them chose or made, not only the last player.
    if (memo.turnsThem && memo.turnsThem.length > 0) memo.them = memo.turnsThem;
    delete memo.turnsThem;
    // What each did in their turn was done by one instruction of the card.
    const from = memo.turnsFrom ?? log.seq;
    for (const o of log.objs) if (o.at > from) o.at = log.ran[o.of] ?? o.at;
    delete memo.turnsFrom;
  }
  return 'next';
}

/** These, with the tokens of each swarm among them on their own (swarm.ts): no more of them than an ability triggers for, and the log says so. */
function oneByOne(run: Run, ids: readonly ObjId[]): ObjId[] {
  const all = withParts(run.state, ids, () => { loosen(run.state, ids, MAX_SWARM_TRIGGERS); });
  return all.filter((id) => {
    const many = howMany(findObject(run.state, id));
    if (many > 1) emit(run.state, 'public', { k: 'note', text: chars(run.state, run.lib, id).name + ': this was done for ' + MAX_SWARM_TRIGGERS + ' of the stack, not for the other ' + many + '. If that is not enough, set the rest with a fix.' });
    return many === 1;
  });
}

/** What does the same to each of a stack at once as to one after the other: the stack stays whole. */
const WHOLE = new Set(['if', 'tap', 'untap', 'counters', 'pump']);
const asOne = (body: unknown): boolean => [...JSON.stringify(body).matchAll(/"op":"(\w+)"/g)].every(([, op]) => WHOLE.has(op as string));

/** What is done one after the other even where several do it: explore, connive (CR 701.44d, 701.50c), casting (CR 608.2g). */
const ONE_BY_ONE = /"op":"(?:explore|castNow|discard|draw|scry|surveil|dig|look)"/;

/** "Each creature that convoked this spell connives": the body once for each of them, which is "it" meanwhile. */
export function eachOne(run: Run, step: StepOf<'eachOne'>): Out {
  const before = run.st.bindings.it ?? null;
  // CR 701.50b: a creature that convoked the spell and has left since connives as it last was.
  const each = step.what.t === 'convoked' ? (run.obj.stack?.convoked ?? []).filter((id) => findObject(run.state, id)?.zone !== 'phased') : asOne(step.body) ? objectsOf(run, step.what) : oneByOne(run, objectsOf(run, step.what));
  const player = run.st.bindings.player ?? null;
  const together = !ONE_BY_ONE.test(JSON.stringify(step.body));
  const held = together ? heldBack(step.body.steps) : null;
  const body = held ?? step.body.steps;
  return [...(together ? [{ op: '_loop' as const, at: 'start' as const }] : []), ...each.flatMap((id): QStep[] => {
    const one: QStep = { op: '_it', binding: { obj: id } };
    // CR 701.50a: the one who controls the creature, or last did, draws and discards; another player may have taken it since it convoked the spell.
    const seat = (findObject(run.state, id) ? chars(run.state, run.lib, id) : leftAs(run.state, id))?.controller ?? run.you;
    // (Only there: "choose a player. For each creature, that player gains life" still means the player chosen, CR 608.2c.)
    if (seat === run.you || !body.some((s) => (s.op === 'draw' || s.op === 'discard') && s.who === 'you')) return [one, ...body];
    const theirs = body.map((s): StepIR => ((s.op === 'draw' || s.op === 'discard') && s.who === 'you' ? { ...s, who: 'thatPlayer' } : s));
    return [one, { op: '_player', binding: { player: seat } }, ...theirs, { op: '_player', binding: player }];
  }), ...(held ? [{ op: '_atOnce' as const, bindings: clone(run.st.bindings) }] : []), ...(together ? [{ op: '_loop' as const, at: 'end' as const }] : []), { op: '_it', binding: before, ...(step.what.t === 'target' ? { them: each } : {}) }];
}

export function setIt(run: Run, step: StepOf<'_it'>): Out {
  if (step.binding === null) delete run.st.bindings.it;
  else run.st.bindings.it = step.binding;
  // "Target creature connives. It gains flying": that creature.
  run.memo.them = step.them ? [...step.them] : step.binding && 'obj' in step.binding ? [step.binding.obj] : [];
  return 'next';
}
