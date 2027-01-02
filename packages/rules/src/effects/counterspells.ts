// Counterspells and payments inside an effect (CR 701.6, 118.12).
import { noteActed } from './acted.js';
import { makePrompt } from '../agenda.js';
import { chars } from '../characteristics.js';
import { clone } from '../clone.js';
import { noteBend } from '../bends.js';
import * as costs from '../costs.js';
import type { Color, CostSymbol } from '@proxytable/shared';
import { matchesFilter } from '../mana.js';
import type { ConditionIR, CostIR, EffectIR, Ref, StepIR } from '../ir.js';
import { namesObjects } from '../ir.js';
import type { CardLibrary } from '../library.js';
import { waterbendReduce, waterbenders } from '../convoke.js';
import { emit } from '../events.js';
import type { Derived } from '../state.js';
import { ruledUncounterable } from '../playerRules.js';
import type { Answer, Prompt } from '../prompts.js';
import { removeFromStack } from '../stack.js';
import { CAST_MANA, condition } from '../triggers.js';
import { costText as wholeCost, payQuestion, payText } from '../text/explain.js';
import type { GameState, ObjId, Seat } from '../state.js';
import { findObject, getObject, isPlaying, zoneList } from '../state.js';
import { doneForAll, noteDone } from '../swarm.js';
import { holdsSecret } from '../hidden.js';
import { comesOfIt, nothingToSpeakOf } from './choices.js';
import type { Out, QStep, Run } from './context.js';
import { MANUAL, addRule, askFor, describe, momentOf, objectsOf, players, quantity, showTo, topOf, whole, ofThem } from './context.js';
import { began, noteCountered } from './results.js';

// --- counterspells and payments --------------------------------------------------------------

/** CR 101.2: whether the spell says it can't be countered (a rule on the spell itself). */
export function cantBeCountered(state: GameState, lib: CardLibrary, id: ObjId, by: Derived | null = null): boolean {
  const spell = findObject(state, id);
  const x = spell?.stack?.x;
  // "If X is 5 or more, this spell can't be countered": as it is now, of its controller (CR 608.2h).
  const holds = (c: ConditionIR | undefined): boolean => c === undefined || (spell !== undefined && condition(state, lib, c, { controller: spell.controller, source: id, lib, ...(typeof x === 'number' ? { x } : {}) }) === true);
  return spell?.stack?.uncounterable === true || chars(state, lib, id).abilities.some((a) => a.ir.kind === 'static' && holds(a.ir.cond) && a.ir.mods.some((m) => 'rule' in m && m.rule.k === 'cantBeCountered'))
    || ruledUncounterable(state, lib, id, by);   // "spells can't be countered" of another object
}

/** Whether a seat could pay a cost right now, without choosing anything (the quick check behind the question). */
function canPayNow(run: Run, seat: Seat, cost: CostIR, source: ObjId | null): boolean {
  return costs.canPay(run.state, run.lib, seat, costs.freed(cost), source);
}

/** How many choices of so many permanents to waterbend with are tried for one payment. */
const MAX_BENDER_CHOICES = 200;

/** Every choice of k of these, the ones listed first before the others. */
function* choicesOf(ids: readonly ObjId[], k: number, from = 0): Generator<ObjId[]> {
  if (k === 0) { yield []; return; }
  for (let i = from; i <= ids.length - k; i++) for (const rest of choicesOf(ids, k - 1, i + 1)) yield [ids[i] as ObjId, ...rest];
}

/**
 * Pays a cost as part of an effect (CR 118.12): the engine's own plan for the mana, the first
 * candidates for anything to be chosen. False when it could not be paid; nothing is paid then.
 * amounts: the counters the payer chose to take off, as the shares answered or already as costs.spreadPicks names them for each part of the cost.
 */
function payNow(run: Run, seat: Seat, cost: CostIR, source: ObjId | null, picked?: ObjId[], amounts?: readonly number[] | { counters: string[][] }): boolean {
  const { state, lib } = run;
  cost = costs.freed(cost);
  if (cost.waterbend) {
    // CR 701.67a: mana first, and only as many taps as the mana falls short of; artifacts that are no creature before creatures,
    // and before either whatever could give mana instead.
    const able = waterbenders(state, lib, seat);
    const keep = (id: ObjId): number => {
      const d = chars(state, lib, id);
      return (d.abilities.some((a) => a.ir.kind === 'activated' && a.ir.mana) ? 2 : 0) + (d.types.includes('creature') ? 1 : 0);
    };
    able.sort((a, b) => keep(a) - keep(b));
    const most = waterbendReduce(cost, able.length, 0).used;
    for (let k = 0; k <= most; k++) {
      const { waterbend: _w, ...less } = waterbendReduce(cost, k, 0).cost;
      let tries = 0;
      // The first of them in that order, or others where one of those is needed for its mana.
      for (const ids of choicesOf(able, k)) {
        if (++tries > MAX_BENDER_CHOICES) break;
        // Tapped while the rest is paid, since one permanent can't do both; a payment that fails
        // pays nothing, so they are untapped again (CR 118.3).
        const taps = ids.flatMap((id) => findObject(state, id) ?? []);
        for (const o of taps) o.status.tapped = true;
        if (!payNow(run, seat, less, source, picked, amounts)) {
          for (const o of taps) o.status.tapped = false;
          continue;
        }
        for (const o of taps) emit(state, 'public', { k: 'tap', obj: o.id });
        noteBend(state, seat, 'water');
        return true;
      }
    }
    return false;
  }
  const asked = picked ? toPick(run, seat, cost, source)?.part : undefined;
  const given = cost.parts.map((part, i) => (part.k === 'removeCounters' ? (amounts && 'counters' in amounts ? amounts.counters[i] : costs.spreadPicks(state, lib, seat, part, source, amounts)) : part === asked ? picked : undefined))
    .map((ids) => (ids?.length === 0 ? undefined : ids));
  // The mana and the rest of it are not paid with the same things (CR 118.3).
  const found = costs.payTogether(state, lib, seat, cost, source, { x: null, forObj: null, given });
  if (found === null) return false;
  const { plan } = found;
  const chosen = costs.takeChosen(state, cost.parts.map((_part, i) => given[i] ?? found.chosen[i] ?? []));
  // A card discarded for an opponent's "unless you discard a card" counts as discarded because of their spell or ability:
  // it is what their effect asked for, no cost of one's own. (Decision pending, see the questions issue.)
  const moment = momentOf(run, 'paid');
  return costs.payCost(state, lib, seat, cost, source, { plan, x: null, chosen, by: run.you, ...(moment === undefined ? {} : { moment }) }, null).ok;
}

/** The first part of a cost with more things to pay it with than it takes: which ones is the payer's choice (CR 601.2b, 118.3). */
function toPick(run: Run, seat: Seat, cost: CostIR, source: ObjId | null): { part: CostIR['parts'][number]; from: ObjId[]; n: number; evidence?: ReturnType<typeof costs.evidenceBody> } | null {
  for (const part of costs.freed(cost).parts) {
    if (!namesObjects(part) || part.what.t === 'self' || typeof part.n !== 'number' || part.all) continue;   // (A whole hand: nothing to choose.)
    const from = costs.candidatesFor(run.state, run.lib, seat, part, source);
    // "Collect evidence 4": as many as add up (CR 701.59a).
    if (part.totalMana !== undefined) return { part, from, n: 0, evidence: costs.evidenceBody(run.state, run.lib, from, part.totalMana) };
    // The only card of a hand that fits is shown too, unless it is the whole hand: how many fit is the payer's to know (CR 400.2, hidden.ts).
    if (from.length > part.n || (from.length > 0 && costs.fromHand(run.state, from) && zoneList(run.state, 'hand', seat).length > from.length && holdsSecret(run.state, seat))) return { part, from, n: part.n };
  }
  return null;
}

const pickPrompt = (run: Run, seat: Seat, cost: CostIR, which: NonNullable<ReturnType<typeof toPick>>): Prompt => makePrompt(run.state, {
  seat, for: run.obj.id, title: 'choosing what to pay with', private: which.part.k === 'discard' || costs.fromHand(run.state, which.from),
  ...(which.evidence ?? { body: { k: 'chooseObjects', from: which.from, min: which.n, max: which.n, text: 'Choose what to pay with: ' + costText(cost) + '.' }, default: { k: 'chooseObjects', objs: which.from.slice(0, which.n) } }),
});

/** The question of a payment that this player cannot make and nobody else can tell so: the same to the others, and one answer only (hidden.ts). */
const cannotPay = (run: Run, seat: Seat, cost: CostIR, source: ObjId | null, about: ObjId, more = ''): Prompt | null => (!costs.secretlyShort(run.state, run.lib, seat, cost, source) ? null : makePrompt(run.state, {
  seat, for: about, title: 'deciding whether to pay', private: true,
  body: { k: 'chooseObjects', from: [], min: 0, max: 0, text: 'You cannot pay this: ' + costText(cost) + '. No card in your hand fits.' + more }, default: { k: 'chooseObjects', objs: [] },
}));

function costText(cost: CostIR): string {
  const mana = (cost.mana ?? []).map((s) => {
    switch (s.kind) {
      case 'generic': return '{' + s.n + '}';
      case 'color': return '{' + s.c + '}';
      case 'colorless': return '{C}';
      case 'x': return '{X}';
      case 'snow': return '{S}';
      default: return '{?}';
    }
  }).join('');
  if (cost.waterbend) return 'Waterbend ' + mana;
  const parts = cost.parts.map((p) => (p.k === 'life' ? 'pay ' + (typeof p.n === 'number' ? p.n : 'some') + ' life' : p.k === 'unread' ? p.text : wholeCost({ parts: [p] })));
  return [mana, ...parts].filter((x) => x !== '').join(', ') || 'nothing';
}

/** What the controller of the spell has to pay: with so much more for each of something, counted once, as it is asked (CR 608.2h). */
function withMore(run: Run, step: Extract<StepIR, { op: 'counter' }>, unless: CostIR, first: boolean): CostIR | null {
  if (!step.unlessMore) return unless;
  if (first) {
    const n = whole(quantity(run, step.unlessMore.each));
    if (n === null) return null;
    run.memo.price = n;
  }
  const times = Number(run.memo.price);
  const mana: CostSymbol[] = [...(unless.mana ?? [])];
  for (const symbol of step.unlessMore.mana) {
    // {1} for each of five things is {5}, one symbol.
    if (symbol.kind === 'generic') { if (symbol.n * times > 0 || step.unlessMore.mana.length === 1) mana.push({ kind: 'generic', n: symbol.n * times }); } else for (let i = 0; i < times; i++) mana.push(clone(symbol));
  }
  return { ...unless, mana };
}

export function counter(run: Run, step: Extract<StepIR, { op: 'counter' }>, answers: Answer[] | null): Out {
  const { state, lib, memo } = run;
  const ids = objectsOf(run, step.what).filter((id) => findObject(state, id)?.zone === 'stack' && id !== run.obj.id);
  const id = ids[0];
  if (!answers) memo.paid = null;
  if (!answers) began(run, 'countered');
  // "Counter all spells your opponents control": each of them, one after the other (CR 608.2c).
  // With nothing to ask, they are one counting for what comes after ("for each spell countered this way").
  if (!answers && ids.length > 1 && !step.unless && !step.ifTopMatches && step.to !== 'either') {
    const gone: string[] = [];
    for (const one of ids) { counterOne(run, step, one, null); gone.push(...memo.them); }
    memo.them = gone;
    return 'next';
  }
  if (!answers && ids.length > 1) return [{ op: 'eachOne', what: step.what, body: { steps: [{ ...step, what: { t: 'it' } }] } }];
  if (id === undefined) return 'next';
  const target = getObject(state, id);
  if (step.ifTopMatches) {
    // CR 701.20a: the card is shown to everyone; with an empty library nothing is revealed and nothing matches.
    const top = topOf(state, run.you, 1)[0];
    if (top === undefined) return 'next';
    showTo(state, [top], 'all');
    const shown = chars(state, lib, top);
    const match = shown.manaValue === chars(state, lib, id).manaValue;
    emit(state, 'public', { k: 'note', text: shown.name + ' is revealed, mana value ' + shown.manaValue + (match ? ': the same, so the spell is countered.' : ': not the same.') });
    if (!match) return 'next';
  }
  let unless = step.unless;
  if (unless && step.x !== undefined) {
    // "Its mana value" is the spell's (CR 608.2h).
    memo.them = [id];
    const x = whole(quantity(run, step.x));
    if (x === null) return MANUAL('Offer the payment, and counter the spell if it is not made (the engine could not work out X).');
    unless = withX(unless, x);
  }
  // "Ward—Pay life equal to ~'s power": worked out as it resolves, by what the creature last was if it has gone (CR 608.2h).
  if (unless && unless.parts.some((p) => p.k === 'life' && typeof p.n === 'object' && 'stat' in p.n)) {
    const parts = unless.parts.map((p) => (p.k === 'life' && typeof p.n === 'object' && 'stat' in p.n ? { ...p, n: whole(quantity(run, p.n)) } : p));
    if (parts.some((p) => p.k === 'life' && p.n === null)) return MANUAL('Pay the life the card says, or counter the spell (the engine could not work out how much).');
    unless = { ...unless, parts: parts as CostIR['parts'] };
  }
  if (unless && step.unlessMore) {
    const more = withMore(run, step, unless, answers === null);
    if (more === null) return MANUAL(describe({ steps: [step] }));
    unless = more;
  }
  if (unless) {
    // CR 118.12: its controller may pay to stop it.
    const payer = target.controller;
    if (!answers && isPlaying(state, payer) && canPayNow(run, payer, unless, target.id)) {
      return askFor(run, makePrompt(state, {
        seat: payer, for: target.id, title: 'deciding whether to pay',
        body: { k: 'yesNo', text: payQuestion(costText(unless)) + ' Otherwise your spell or ability is countered.' }, default: { k: 'yesNo', yes: false },
      }));
    }
    const short = !answers && isPlaying(state, payer) ? cannotPay(run, payer, unless, target.id, target.id, ' Your spell or ability is countered.') : null;
    if (short) return askFor(run, short);
    const a = answers?.[0];
    // With more to pay it with than it takes, which is the payer's choice (CR 118.3): the creature to sacrifice, the card to discard.
    const which = a && a.k === 'yesNo' && a.yes ? toPick(run, payer, unless, target.id) : null;
    if (which) {
      return askFor(run, makePrompt(state, {
        seat: payer, for: target.id, title: 'choosing what to pay with', private: which.part.k === 'discard' || costs.fromHand(run.state, which.from),
        ...(which.evidence ?? { body: { k: 'chooseObjects', from: which.from, min: which.n, max: which.n, text: 'Choose what to pay with: ' + costText(unless) + '.' }, default: { k: 'chooseObjects', objs: which.from.slice(0, which.n) } }),
      }));
    }
    const spread = a && a.k === 'yesNo' && a.yes ? costs.askSpread(state, lib, payer, unless, target.id, run.obj.id) : null;
    if (spread) return askFor(run, spread);
    if (a && (a.k === 'divide' ? payNow(run, payer, unless, target.id, undefined, a.amounts) : a.k === 'chooseObjects' ? a.objs.length > 0 && payNow(run, payer, unless, target.id, a.objs) : a.k === 'yesNo' && a.yes && payNow(run, payer, unless, target.id))) {
      memo.paid = true;
      return 'next';
    }
    // "If they don't, ..." (ConditionIR unpaid) asks about this.
    memo.paid = false;
  }
  return counterOne(run, step, id, answers);
}

/** Counters one spell or ability, unless it can't be (CR 701.6a, 101.2). */
function counterOne(run: Run, step: Extract<StepIR, { op: 'counter' }>, id: ObjId, answers: Answer[] | null): Out {
  const { state, lib, memo } = run;
  const target = getObject(state, id);
  const lki = clone(chars(state, lib, id));
  const from = target.stack?.kind === 'spell' ? null : target.stack?.source ?? null;
  if (step.tellMana && target.stack) run.st.bindings[CAST_MANA] = { n: target.stack.paid.mana.length };
  // (Only a spell that counters is a "blue spell"; an ability of a blue permanent is not.)
  const source = run.st.kind === 'spell' && findObject(state, run.obj.id) ? chars(state, lib, run.obj.id) : null;
  if (target.stack?.kind === 'spell' ? cantBeCountered(state, lib, id, source) : ruledUncounterable(state, lib, id, source)) {
    // "Its controller may draw ... at the beginning of the next turn's upkeep": it has resolved by then, and is spoken of as it is now (CR 603.7c, 608.2h).
    run.st.bindings.itLki = { lki };
    return 'next';
  }
  // Where it goes, when it is a spell the sentence speaks of; a copy is no card and ceases to exist all the same (CR 707.10a).
  const sent = target.stack?.kind === 'spell' && (step.toOnly === undefined || matchesFilter(step.toOnly, chars(state, lib, id))) && (step.to !== 'battlefield' || target.kind === 'card');
  if (sent && step.to === 'either' && target.kind === 'card' && answers?.[0]?.k !== 'modes') return askFor(run, makePrompt(state, {
    seat: run.you, for: run.obj.id, title: 'putting a card into a library',
    body: { k: 'modes', min: 1, max: 1, texts: ["Put it on the top of its owner's library.", "Put it on the bottom of its owner's library."] }, default: { k: 'modes', modes: [0] },
  }));
  const low = step.to === 'bottom' || (step.to === 'either' && answers?.[0]?.k === 'modes' && answers[0].modes[0] === 1);
  removeFromStack(state, lib, id, 'countered', !sent ? 'graveyard' : step.exiles ? 'exile' : step.to === 'bottom' || step.to === 'either' ? 'library' : step.to ?? 'graveyard',
    { by: run.you, ...(low ? { pos: 'bottom' as const } : {}), ...(step.to === 'battlefield' ? { controller: run.you } : {}) });
  // Countered also while the owner of a commander is still asked where it goes (CR 701.6a, 903.9b).
  noteCountered(run, id, lki, target.card);
  // Its permanent as it is now; one that has left is not that permanent any more (CR 400.7).
  if (step.source && from !== null && findObject(state, from)?.zone === 'battlefield') {
    if (step.source === 'cantActivate') addRule(state, 'cantActivate', [from], run.you, 'untilEOT');
    else { memo.them = [from]; return [{ op: 'destroy', what: { t: 'it' } }]; }
  }
  const now = step.exiles && target.card !== null ? state.cards[target.card]?.obj : undefined;
  memo.them = now && findObject(state, now)?.zone === 'exile' ? [now] : [];
  // It may be cast by this effect, whoever owns it (flow of castNow: what the effect itself put there).
  if (step.exiles) memo.hits = [...memo.them];
  // "Its controller" afterwards is whoever controlled the spell as it was countered (CR 608.2h).
  run.st.bindings.itLki = { lki };
  return 'next';
}

/** Whether a part of a cost can be paid several times over by paying more of it: not one about the source itself, nor one that may fall on the same thing again. */
const repeats = (p: CostIR['parts'][number]): boolean => (namesObjects(p) ? p.what.t !== 'self' && p.totalPower === undefined && p.totalMana === undefined && !p.all && !p.top && p.k !== 'counterOn'
  : p.k === 'life' || p.k === 'energy' || p.k === 'mill' || p.k === 'putCounters' || (p.k === 'removeCounters' && p.one === undefined)) && 'n' in p && typeof p.n === 'number';

/** A cost so many times over: its mana, its life and what is given up for it (CR 702.24a). Null for one the engine cannot repeat. */
function timesCost(cost: CostIR, n: number): CostIR | null {
  if (n === 0) return { ...(cost.mana ? { mana: [] } : {}), parts: [] };
  if (n > 1 && (cost.tap || cost.untap || !cost.parts.every(repeats))) return null;
  return {
    ...cost,
    ...(cost.mana ? { mana: Array.from({ length: n }, () => cost.mana ?? []).flat() } : {}),
    parts: cost.parts.map((p) => (n > 1 && 'n' in p && typeof p.n === 'number' ? { ...p, n: p.n * n } : p)),
  };
}

/** A cost with its {X} given a value (CR 107.3c): X generic mana, or X of one color. */
function withX(cost: CostIR, x: number, color?: Color): CostIR {
  const mana = (cost.mana ?? []).flatMap((s): CostSymbol[] => (s.kind === 'x' && color !== undefined ? Array.from({ length: x }, (): CostSymbol => ({ kind: 'color', c: color })) : s.kind === 'x' ? (x > 0 ? [{ kind: 'generic' as const, n: x }] : []) : [s]));
  return { ...cost, ...(cost.mana ? { mana } : {}), parts: cost.parts.map((p) => ((p.k === 'energy' || p.k === 'life') && typeof p.n === 'object' && 'x' in p.n ? { ...p, n: x } : p)) };
}

/** What comes of paying and of not paying, said with the question: "If you do: draw a card." "If you do not: sacrifice it (Test Calf)." (CR 608.2d) */
function orElse(run: Run, step: Extract<StepIR, { op: 'pay' }>, seat: Seat): string {
  const said = (e: EffectIR | undefined, when: string): string => {
    if (!e || e.steps.length === 0) return '';
    const id = JSON.stringify(e).includes('"t":"it"') ? objectsOf(run, { t: 'it' })[0] : undefined;
    const o = id === undefined ? undefined : findObject(run.state, id);
    const name = o && o.zone === 'battlefield' && !o.status.faceDown ? chars(run.state, run.lib, o.id).name : '';
    const words = comesOfIt(run, e, seat, step.who);
    return ' ' + when + ': ' + words + (name === '' || words.includes(name) ? '' : ' (' + name + ')') + '.';
  };
  return said(step.then, 'If you do') + said(step.otherwise, 'If you do not');
}

/** "Sacrifice it unless you pay {2}" of a permanent that has gone, or that somebody else controls now: there is nothing to pay for (CR 118.12a, 701.21a). */
function nothingAtStake(run: Run, step: Extract<StepIR, { op: 'pay' }>): boolean {
  const steps = step.otherwise?.steps ?? [];
  return steps.length > 0 && steps.every((s) => (s.op === 'sacrifice' || s.op === 'destroy') && (s.what.t === 'it' || s.what.t === 'self')
    && !objectsOf(run, s.what).some((id) => findObject(run.state, id)?.zone === 'battlefield' && (s.op === 'destroy' || s.byController === true || chars(run.state, run.lib, id).controller === run.you)));
}

/** The object target the steps speak of ("tap target creature unless its controller pays {1}"). */
function aimOf(v: unknown): Ref | null {
  if (typeof v !== 'object' || v === null) return null;
  const r = v as Ref;
  if (r.t === 'target' && r.req.what !== 'player') return r;
  for (const x of Object.values(v)) { const found = aimOf(x); if (found) return found; }
  return null;
}

/** The mana cost of this object, empty for {0}; null when it has none (CR 202.1b), as a token or what is face down. */
function manaCostOf(state: GameState, lib: CardLibrary, id: ObjId): CostSymbol[] | null {
  const d = chars(state, lib, id);
  return d.manaCost.length > 0 || d.zeroCost ? d.manaCost : null;
}

const isFree = (cost: CostIR): boolean => (cost.mana ?? []).length === 0 && cost.parts.length === 0 && !cost.tap && !cost.untap;

export function pay(run: Run, step: Extract<StepIR, { op: 'pay' }>, answers: Answer[] | null): Out {
  const { state, memo } = run;
  const aimed = step.ofAimed ? aimOf(step.otherwise) : null;
  const seats = aimed ? objectsOf(run, aimed).flatMap((id) => players({ ...run, memo: { ...run.memo, them: [id] } }, 'controllerOfIt')) : players(run, step.who, step.whoRef);
  const onceKey = step.once ? (run.st.source ?? run.obj.id) + ':' + run.st.abilityIndex + ':done' : null;
  if (onceKey !== null && doneForAll(state, onceKey, run.st.source, run.st.sourceLki)) return 'next';
  const paid = (by?: Seat): Out => {
    // "When ~'s echo cost is paid", "whenever you pay ~'s cumulative upkeep" (CR 702.30a, 702.24a).
    const upkeep = step.echo ? 'echoPaid' : typeof step.per === 'object' && 'kind' in step.per && step.per.kind === 'age' ? 'upkeepPaid' : null;
    if (upkeep !== null && run.self !== null) noteActed(state, run.self, upkeep);
    if (onceKey !== null) noteDone(state, onceKey);
    // "If a player does, ... that player": the one of the group who did.
    if (by !== undefined && step.then && (step.named || step.who === 'eachOpponent' || step.who === 'eachPlayer') && /"thatPlayer"|"name":"player"/.test(JSON.stringify(step.then))) {
      return [{ op: '_player', binding: { player: by } }, ...clone(step.then.steps), { op: '_player', binding: run.st.bindings.player ?? null }];
    }
    return step.then?.steps ?? 'next';
  };
  let cost = step.cost;
  if (step.ownMana) {
    const source = run.self === null ? undefined : findObject(state, run.self);
    // What has no mana cost has one that can't be paid, which is not a cost of {0} (CR 202.1b, 118.6).
    const mana = source ? manaCostOf(state, run.lib, source.id) : null;
    if (!mana) return step.otherwise?.steps ?? 'next';
    // (X is 0 but on the stack, CR 107.3g.)
    cost = withX({ ...cost, mana: [...mana, ...(cost.mana ?? [])] }, 0);
  }
  if (step.x !== undefined) {
    // "pay {X}, where X is ...": worked out as the payment is offered (CR 107.3c, 608.2h).
    const x = whole(quantity(run, step.x));
    if (x === null) return MANUAL('Offer the payment (the engine could not work out X).');
    cost = withX(cost, x);
  }
  // "you may pay that much life", "pay X life, where X is that spell's mana value": the amount the event carried, worked out before anybody is asked (CR 118.12).
  // "Pay an amount of {E} equal to that card's mana value" (CR 107.14).
  if (cost.parts.some((p) => p.k === 'energy' && typeof p.n === 'object' && !('x' in p.n))) {
    const parts = cost.parts.map((p) => (p.k === 'energy' && !(typeof p.n === 'object' && 'x' in p.n) ? { ...p, n: whole(quantity(run, p.n)) } : p));
    // (Of a token that was never made, there is no amount and nothing to lose.)
    // ("Choose up to one target card ... pay an amount equal to that card's mana value": with none chosen there is no amount, so nobody can pay it, CR 608.2b.)
    const noCard = cost.parts.some((p) => p.k === 'energy' && typeof p.n === 'object' && 'stat' in p.n && (p.n.of.t === 'it' || p.n.of.t === 'target') && objectsOf(run, p.n.of).length === 0) && run.obj.stack?.targets.every((t) => t.length === 0) === true;
    if (noCard && parts.some((p) => p.k === 'energy' && p.n === null)) return step.otherwise?.steps ?? 'next';
    if (parts.some((p) => p.k === 'energy' && p.n === null)) return !step.then && nothingAtStake(run, step) ? 'next' : MANUAL('Pay the energy the card says, or not (the engine could not work out how much).');
    cost = { ...cost, parts: parts as CostIR['parts'] };
  }
  if (cost.parts.some((p) => (p.k === 'energy' || (p.k === 'life' && step.x === undefined && run.st.x === null)) && typeof p.n === 'object' && 'x' in p.n)) return payChosen(run, step, cost, seats[0], answers);
  // "Any player may pay half their life": another amount for each of them, worked out as that one is asked.
  const byLife = step.who === 'eachPlayer' || step.who === 'eachOpponent' ? cost.parts.find((p) => p.k === 'life' && JSON.stringify(p.n).includes('{"lifeOf":"thatPlayer"}')) : undefined;
  if (!byLife && cost.parts.some((p) => p.k === 'life' && typeof p.n === 'object' && !('x' in p.n))) {
    const parts = cost.parts.map((p) => (p.k === 'life' && typeof p.n === 'object' && !('x' in p.n) ? { ...p, n: whole(quantity(run, p.n)) } : p));
    if (parts.some((p) => p.k === 'life' && p.n === null)) return MANUAL('Pay the life the card says, or not (the engine could not work out how much).');
    cost = { ...cost, parts: parts as CostIR['parts'] };
  }
  // "Its controller may pay X life" of a spell with an {X}: the X it was cast with (CR 107.3i).
  if (run.st.x !== null && cost.parts.some((p) => p.k === 'life' && typeof p.n === 'object' && 'x' in p.n)) cost = { ...cost, parts: withX({ parts: cost.parts }, run.st.x).parts };
  if (step.joined) return payJoined(run, cost, seats, answers);
  // "You may pay {X}" with nothing that says what X is: the payer chooses it (CR 107.3f).
  if ((cost.mana ?? []).some((s) => s.kind === 'x')) {
    if (run.st.x !== null) cost = withX(cost, run.st.x, step.xIn);
    else if (step.together || step.each || seats.length > 1) return MANUAL('Offer the payment (the engine cannot ask several players for X).');
    else return payChosen(run, step, cost, seats[0], answers);
  }
  if (step.times) return payChosen(run, step, cost, seats[0], answers);
  if (!answers && !step.then && nothingAtStake(run, step)) return 'next';
  if (step.per !== undefined) {
    const n = whole(quantity(run, step.per));
    if (n === null) return MANUAL('Offer the payment (the engine could not work out how many times).');
    const all = timesCost(cost, n);
    if (all === null) return MANUAL('Pay this ' + n + ' times, or not: ' + wholeCost(cost) + '.' + (seats[0] === undefined ? '' : orElse(run, step, seats[0])));
    cost = all;
  }
  if (step.together) return payTogether(run, step, cost, seats, answers);
  if (step.each) return payEach(run, step, cost, seats, answers);
  // One player at a time; scr is how many have answered. The first who pays decides it.
  let done = typeof memo.scr === 'number' ? memo.scr : 0;
  for (;;) {
    const seat = seats[done];
    if (byLife && seat !== undefined) {
      const n = whole(quantity({ ...run, st: { ...run.st, bindings: { ...run.st.bindings, player: { player: seat } } } }, (byLife as Extract<typeof byLife, { k: 'life' }>).n));
      if (n === null) return MANUAL('Offer the payment (the engine could not work out how much life).');
      cost = { ...cost, parts: cost.parts.map((p) => (p.k === 'life' ? { ...p, n } : p)) };
    }
    if (seat === undefined && !step.otherwise) nothingToSpeakOf(run, step.then);
    if (seat === undefined) return step.otherwise ? (seats.length === 1 && seats[0] !== undefined ? ofThem(run, step.who, seats[0], step.otherwise.steps) : step.otherwise.steps) : 'next';
    if (answers) {
      const a = answers[0];
      answers = null;
      const which = a && a.k === 'yesNo' && a.yes ? toPick(run, seat, cost, run.self) : null;
      if (which) {
        memo.scr = done;
        return askFor(run, pickPrompt(run, seat, cost, which));
      }
      // "You may remove three quest counters from among permanents you control": from which, once that is agreed.
      const spread = a && a.k === 'yesNo' && a.yes ? costs.askSpread(state, run.lib, seat, cost, run.self, run.obj.id) : null;
      if (spread) { memo.scr = done; return askFor(run, spread); }
      if (a && (a.k === 'divide' ? payNow(run, seat, cost, run.self, undefined, a.amounts) : a.k === 'chooseObjects' ? a.objs.length > 0 && payNow(run, seat, cost, run.self, a.objs) : a.k === 'yesNo' && a.yes && payNow(run, seat, cost, run.self))) return paid(seat);
    } else if (canPayNow(run, seat, cost, run.self)) {
      memo.scr = done;
      // "Target opponent may have you draw three cards" names no cost: a plain choice, not a payment of {0} (CR 118.5, 608.2d).
      const plain = step.then !== undefined && step.cost.mana === undefined && isFree(cost);
      return askFor(run, makePrompt(state, {
        seat, for: run.obj.id, title: plain ? 'deciding whether to allow something' : 'deciding whether to pay',
        body: { k: 'yesNo', text: plain ? 'Have this happen: ' + comesOfIt(step.named ? { ...run, st: { ...run.st, bindings: { ...run.st.bindings, player: { player: seat } } } } : run, step.then as EffectIR, seat, step.who) + '?' + orElse(run, { ...step, then: undefined }, seat) : payQuestion(costText(cost)) + orElse(run, step, seat) }, default: { k: 'yesNo', yes: false },
      }));
    } else {
      const short = cannotPay(run, seat, cost, run.self, run.obj.id, orElse(run, { ...step, then: undefined }, seat).replace(' If you do not: ', ' What follows: '));
      if (short) { memo.scr = done; return askFor(run, short); }
    }
    done += 1;
    memo.scr = done;
  }
}

/** "Starting with you, each player may pay any amount of mana" (CR 101.4, 107.3f): asked and paid one after the other, each seeing what was paid before; X is then the total. */
function payJoined(run: Run, cost: CostIR, order: Seat[], answers: Answer[] | null): Out {
  const { state, memo } = run;
  const seats = [...order.slice(order.indexOf(run.you)), ...order.slice(0, order.indexOf(run.you))];
  let { done, sum } = (memo.scr as { done: number; sum: number } | null | undefined) ?? { done: 0, sum: 0 };
  let a = answers?.[0];
  for (; ; done += 1, a = undefined) {
    const seat = seats[done];
    if (seat === undefined) { memo.scr = null; run.st.x = sum; return 'next'; }
    const able = (x: number): boolean => canPayNow(run, seat, withX(cost, x), run.self);
    let max = 0;
    while (max < 99 && able(max + 1)) max += 1;
    if (max === 0) continue;
    if (!a) {
      memo.scr = { done, sum };
      return askFor(run, makePrompt(state, {
        seat, for: run.obj.id, title: 'choosing X',
        body: { k: 'chooseNumber', min: 0, max, text: 'Choose how much mana to pay, from 0 to ' + max + '. Paid so far: ' + sum + '.' }, default: { k: 'chooseNumber', n: 0 },
      }));
    }
    const x = a.k === 'chooseNumber' ? Math.max(0, Math.min(max, Math.floor(a.n))) : 0;
    if (x > 0 && payNow(run, seat, withX(cost, x), run.self)) sum += x;
  }
}

/** "You may pay {X}. If you do, ...": whether, then how much; X is that number for the rest of this ability. */
function payChosen(run: Run, step: Extract<StepIR, { op: 'pay' }>, cost: CostIR, seat: Seat | undefined, answers: Answer[] | null): Out {
  const { state } = run;
  const { times } = step;
  const least = times ? 1 : step.least ?? 0;
  /** The cost with X, or so many times over (CR 118.12); null where it cannot be repeated. */
  const costOf = (x: number): CostIR | null => (times ? timesCost(cost, x) : withX(cost, x, step.xIn));
  const payable = (x: number): boolean => { const c = costOf(x); return seat !== undefined && c !== null && canPayNow(run, seat, c, run.self); };
  // What follows may count what was paid ("deals that much damage"): of a payment declined it is nothing.
  const energy = cost.parts.some((p) => p.k === 'energy');
  const refusal = (): Out => { if (energy || (step.xIn !== undefined && !step.then)) run.st.x = 0; if (!step.otherwise) nothingToSpeakOf(run, step.then); return step.otherwise?.steps ?? 'next'; };
  if (seat === undefined || !payable(least)) return refusal();
  const life = cost.parts.some((p) => p.k === 'life' && typeof p.n === 'object');
  const most = step.most === undefined ? null : whole(quantity(run, step.most));
  if (most !== null && most < least) return refusal();
  let max = least;
  while (max < Math.min(most ?? Infinity, times?.max ?? (life ? 9999 : 99)) && payable(max + 1)) max += 1;
  const a = answers?.[0];
  if (!a) {
    return askFor(run, makePrompt(state, {
      seat, for: run.obj.id, title: 'deciding whether to pay',
      body: { k: 'yesNo', text: payQuestion(payText(step)) + orElse(run, step, seat) }, default: { k: 'yesNo', yes: false },
    }));
  }
  if (a.k === 'yesNo') {
    if (!a.yes) return refusal();
    if (max > least) {
      return askFor(run, makePrompt(state, {
        seat, for: run.obj.id, title: 'choosing X',
        body: { k: 'chooseNumber', min: least, max, text: (times ? 'Choose how many times, from ' : energy ? 'Choose how much {E} to pay, from ' : life ? 'Choose how much life to pay, from ' : 'Choose how much mana X is, from ') + least + ' to ' + max + '.' }, default: { k: 'chooseNumber', n: least },
      }));
    }
  }
  const x = a.k === 'chooseNumber' ? Math.max(least, Math.min(max, Math.floor(a.n))) : least;
  const owed = costOf(x);
  if (owed === null || !payNow(run, seat, owed, run.self)) return refusal();
  if (step.once) noteDone(state, (run.st.source ?? run.obj.id) + ':' + run.st.abilityIndex + ':done');
  run.st.x = x;
  return step.then?.steps ?? 'next';
}

/** The second of two ways to pay, offered to each of several players who did not take the first (text/grammar/offers.ts eitherPay); null for any other payment, or one whose price is still to be worked out. */
function otherWay(step: Extract<StepIR, { op: 'pay' }>): Extract<StepIR, { op: 'pay' }> | null {
  const only = step.otherwise?.steps.length === 1 ? step.otherwise.steps[0] : undefined;
  if (only?.op !== 'pay' || only.who !== 'thatPlayer' || isFree(step.cost) || isFree(only.cost) || Object.keys(only).some((k) => !['op', 'who', 'cost', 'then', 'otherwise'].includes(k))) return null;
  if (JSON.stringify(only.then) !== JSON.stringify(step.then) || (only.cost.mana ?? []).some((s) => s.kind === 'x') || only.cost.parts.some((p) => p.k === 'unread' || ('n' in p && typeof p.n !== 'number'))) return null;
  return only;
}

/**
 * "Each opponent may pay {2}. For each opponent who doesn't, ..." (CR 118.12, 101.4): every player
 * decides, in turn order starting with the active player, before anything happens; then those
 * who said yes pay, and for each player in the same order what follows from their answer is
 * carried out, "that player" being that one. A cost of nothing is a plain choice.
 */
function payEach(run: Run, step: Extract<StepIR, { op: 'pay' }>, cost: CostIR, seats: Seat[], answers: Answer[] | null): Out {
  const { state, memo } = run;
  // No; yes; yes, with these (which of several things to pay with is the payer's own choice, CR 601.2b).
  type Said = boolean | ObjId[] | { counters: string[][] };
  const said: Said[] = Array.isArray(memo.scr) ? [...(memo.scr as Said[])] : [];
  // "... unless they sacrifice a nonland permanent or discard a card": each is asked about both before anybody pays either, so there are two answers for each player (CR 101.4).
  const second = otherWay(step);
  const ways = second ? [cost, second.cost] : [cost];
  const last = second ?? step;
  const now = (): CostIR => ways[said.length % ways.length] as CostIR;
  const asked = (): Seat | undefined => seats[Math.floor(said.length / ways.length)];
  /** An answer; who pays the one way is not asked about the other. */
  const say = (how: Said): void => { const more = how !== false && ways.length - 1 > said.length % ways.length; said.push(how); if (more) said.push(false); };
  if (answers) {
    const a = answers[0];
    const payer = asked();
    const which = payer !== undefined && !isFree(now()) && a?.k === 'yesNo' && a.yes ? toPick(run, payer, now(), run.self) : null;
    if (which && payer !== undefined) return askFor(run, pickPrompt(run, payer, now(), which));
    // Counters of several kinds or on several permanents: which, as above.
    const spread = payer !== undefined && a?.k === 'yesNo' && a.yes ? costs.askSpread(state, run.lib, payer, now(), run.self, run.obj.id) : null;
    if (spread) return askFor(run, spread);
    if (payer !== undefined && a?.k === 'divide') say({ counters: now().parts.map((part) => costs.spreadPicks(state, run.lib, payer, part, run.self, a.amounts)) });
    else say(a?.k === 'chooseObjects' ? a.objs.length > 0 && [...a.objs] : a?.k === 'yesNo' && a.yes);
  }
  for (;;) {
    const seat = asked();
    if (seat === undefined) break;
    memo.scr = said;
    const price = now();
    // (Each way by itself: with an X of 0 one may be a plain choice and the other still a payment.)
    const free = isFree(price);
    const then = second && price === second.cost ? second : step;
    if (!free && !canPayNow(run, seat, price, run.self)) {
      const short = cannotPay(run, seat, price, run.self, run.obj.id);
      if (short) return askFor(run, short);
      say(false);
      continue;
    }
    const yes = step.then ? comesOfIt(run, step.then, seat, 'thatPlayer') : 'nothing more';
    const no = then.otherwise ? ' If you do not: ' + comesOfIt(run, then.otherwise, seat, 'thatPlayer') + '.' : '';
    return askFor(run, makePrompt(state, {
      seat, for: run.obj.id, title: free ? 'deciding whether to allow something' : 'deciding whether to pay',
      body: { k: 'yesNo', text: (free ? 'Have this happen: ' + yes + '?' : payQuestion(costText(price)) + (step.then ? ' If you do: ' + yes + '.' : '')) + no }, default: { k: 'yesNo', yes: false },
    }));
  }
  // Everyone has chosen: the payments, then what follows for each player in the same order.
  // (Cards discarded and permanents sacrificed for it all go at the same time, CR 608.2f.)
  memo.batches = {};
  const pays = (seat: Seat, price: CostIR, how: Exclude<Said, false>): boolean => {
    if (how === true || Array.isArray(how)) return payNow(run, seat, price, run.self, how === true ? undefined : how);
    // (Where a player before took the last of those counters, others are taken: this one said they would pay.)
    return payNow(run, seat, price, run.self, undefined, how) || payNow(run, seat, price, run.self);
  };
  const paid = seats.map((seat, k) => ways.some((price, w) => { const how = said[k * ways.length + w] ?? false; return how !== false && (isFree(price) || pays(seat, price, how)); }));
  delete memo.batches;
  memo.accepted = seats.filter((_s, k) => paid[k]);
  const before = run.st.bindings.player ?? null;
  const out: QStep[] = [];
  // "Each opponent sacrifices a permanent unless they pay {1}": those who did not all choose, and then give it up together (CR 101.4).
  const lone = last.otherwise?.steps.length === 1 ? last.otherwise.steps[0] : undefined;
  const unpaid = seats.filter((_s, k) => !paid[k]);
  const all = lone?.op === 'playerSacrifices' && lone.who === 'thatPlayer' && unpaid.length > 1 ? lone : null;
  if (all) out.push({ op: '_sacrificeTogether', seats: unpaid, step: clone(all) });
  seats.forEach((seat, k) => {
    if (all && !paid[k]) return;
    const steps = (paid[k] ? step.then : last.otherwise)?.steps ?? [];
    if (steps.length > 0) out.push({ op: '_player', binding: { player: seat } }, ...clone(steps));
  });
  if (out.length === 0) return 'next';
  out.push({ op: '_player', binding: before });
  return [{ op: '_loop', at: 'start' }, ...out, { op: '_loop', at: 'end' }];
}

/**
 * "... unless all players pay a combined cost of {5}" (CR 118.12a, 101.4): each player in turn
 * order says how much of what is left they pay, knowing what was offered before them; when the
 * whole cost is offered everybody pays their part, otherwise nobody pays anything (CR 118.3).
 * Only a cost of generic mana is shared out by the engine.
 */
function payTogether(run: Run, step: Extract<StepIR, { op: 'pay' }>, cost: CostIR, seats: Seat[], answers: Answer[] | null): Out {
  const { state, memo } = run;
  const symbols = cost.mana ?? [];
  if (cost.parts.length > 0 || cost.tap || cost.untap || symbols.some((s) => s.kind !== 'generic')) return MANUAL('The players pay ' + costText(cost) + ' between them, or not: the game cannot share this cost out by itself.');
  const total = symbols.reduce((n, s) => n + (s.kind === 'generic' ? s.n : 0), 0);
  const offers: number[] = Array.isArray(memo.scr) ? [...(memo.scr as number[])] : [];
  const left = (): number => total - offers.reduce((x, y) => x + y, 0);
  const generic = (n: number): CostIR => ({ mana: n > 0 ? [{ kind: 'generic', n }] : [], parts: [] });
  const affordable = (seat: Seat): number => {
    for (let n = left(); n > 0; n--) if (canPayNow(run, seat, generic(n), run.self)) return n;
    return 0;
  };
  if (answers) {
    const a = answers[0];
    const seat = seats[offers.length];
    const max = seat === undefined ? 0 : affordable(seat);
    offers.push(a !== undefined && a.k === 'chooseNumber' ? Math.max(0, Math.min(max, Math.floor(a.n))) : 0);
  }
  while (left() > 0) {
    const seat = seats[offers.length];
    if (seat === undefined) break;
    const max = affordable(seat);
    if (max === 0) { offers.push(0); continue; }
    memo.scr = offers;
    return askFor(run, makePrompt(state, {
      seat, for: run.obj.id, title: 'deciding how much to pay',
      body: { k: 'chooseNumber', min: 0, max, text: 'The players may pay ' + costText(cost) + ' between them; ' + left() + ' is still to be paid. How much of it do you pay?' + (step.otherwise ? ' If it is not paid in full: ' + describe(step.otherwise) + '.' : '') },
      default: { k: 'chooseNumber', n: 0 },
    }));
  }
  // Paid in full or not at all: everything is checked before anybody pays.
  const payers = seats.flatMap((seat, k) => ((offers[k] ?? 0) > 0 ? [{ seat, n: offers[k] as number }] : []));
  if (left() === 0 && payers.every((p) => canPayNow(run, p.seat, generic(p.n), run.self)) && payers.every((p) => payNow(run, p.seat, generic(p.n), run.self))) return step.then?.steps ?? 'next';
  return step.otherwise?.steps ?? 'next';
}

/** Sets who "that player" is for the instructions that follow (the 'player' binding), or clears it. */
export function bindPlayer(run: Run, step: Extract<QStep, { op: '_player' }>): Out {
  if (step.binding === null) delete run.st.bindings.player;
  else run.st.bindings.player = clone(step.binding);
  return 'next';
}
