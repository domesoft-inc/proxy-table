// Choices made as the effect resolves: modes, "you may", choosing a player, a player choosing
// (CR 608.2d, 700.2).
import { syncTurnLog } from '../triggers.js';
import { makePrompt } from '../agenda.js';
import { effectSteps, modalMax, modeTexts } from '../casting.js';
import type { Modal } from '../modes.js';
import { modalsOf, modesFor, modesSettled, settleModes } from '../modes.js';
import { randomModes } from '../random.js';
import { ruleBoard } from '../rules.js';
import type { Derived } from '../state.js';
import { allChars, chars } from '../characteristics.js';
import { chosenOf as keptChoice, writeChosen } from '../chosen.js';
import { emit } from '../events.js';
import type { EffectIR, ObjectFilter, PlayerRef, Quantity, StepIR, TotalStat } from '../ir.js';
import { matchBody, matchesObjectFilter } from '../layers.js';
import type { Answer } from '../prompts.js';
import { VILLAINOUS_TITLE } from '../promptTitles.js';
import { cantBeMadeToSacrifice, counterStays, countersForbidden, lifeLocked, rulesInForce } from '../playerRules.js';
import type { CardType, ObjId, Seat } from '../state.js';
import { seatWord } from '../turnOrder.js';
import { apnapOrder, findObject, getObject, opponentsOf, playerOf, howMany, MAX_BATTLEFIELD, tally, zoneList } from '../state.js';
import { condition } from '../triggers.js';
import { totalProblem } from '../targetChoice.js';
import { statsOf } from './aside.js';
import { nextInt } from '../rng.js';
import { heldAt } from './loop.js';
import { doesNothing } from './idle.js';
import { doneAs } from './results.js';
import { auraMayGoOn } from './aside.js';
import { ofGreatest } from './zones.js';
import type { Out, QStep, Run, StepOf } from './context.js';
import { MANUAL, announcedTargets, askFor, chosenOf, describe, filterEnv, objectsOf, players, playersOfRef, quantity, sourceDerived, spokenOf, whole, byWhoWasOffered, ofThem } from './context.js';
import { chainText } from '../text/explain.js';
import { namedWords } from '../ownWords.js';
import { bareVerb } from '../text/explainBecome.js';
import { holdsSecret } from '../hidden.js';
import { doneForAll, loosen, loosenShared, MAX_SWARM_TRIGGERS, noteDone, readyToChoose, refill, single, separate, shownOf, withParts } from '../swarm.js';

/**
 * CR 700.2: modes are chosen as the spell is cast or the ability put on the stack, and are here as
 * '_chosen' (effects.ts); one of those lists that nobody was asked about yet (data given by hand) is
 * '_list'. What comes here as 'modal' is a list inside another instruction ("if ..., choose one"),
 * which is asked about now, also when it reads like one of the effect's own.
 */
/** A villainous choice (CR 701.55): each of those players in turn chooses one option, which is then carried out whole, possible or not. */
function villainous(run: Run, step: StepOf<'modal'>, answers: Answer[] | null): Out {
  const { state } = run;
  if (step.who !== 'thatPlayer' || step.whoRef) {
    const { whoRef: _ref, ...each } = step;
    const before = run.st.bindings.player ?? null;
    return [...players(run, step.who ?? 'you', step.whoRef).flatMap((player): QStep[] => [{ op: '_player', binding: { player } }, { ...each, who: 'thatPlayer' }]), { op: '_player', binding: before }];
  }
  const seat = players(run, 'thatPlayer')[0];
  if (seat === undefined) return 'next';
  // "They face that choice an additional time", once more for each permanent of an opponent's that says so.
  const again = step.again ? 0 : ruleBoard(state, run.lib).mods.filter((m) => m.rule.k === 'facesAgain' && m.src.controller !== seat).length;
  if (again > 0 && !answers) return Array.from({ length: again + 1 }, (): QStep => ({ ...step, again: true }));
  if (!answers) {
    return askFor(run, makePrompt(state, {
      seat, for: run.obj.id, title: seat === run.you ? 'choosing one' : VILLAINOUS_TITLE,
      body: { k: 'modes', min: 1, max: 1, texts: step.modes.map((m) => (seat === run.you ? inWords(run, m).replace(/^[a-z]/, (c) => c.toUpperCase()) + '.' : facedWords(run, m))) }, default: { k: 'modes', modes: [0] },
    }));
  }
  const a = answers[0];
  return step.modes[a?.k === 'modes' ? a.modes[0] ?? 0 : 0]?.steps ?? [];
}

/** One option of a villainous choice, said to the player who faces it (CR 701.55a): what they do themself, and what the player who set the choice does, by name. */
function facedWords(run: Run, e: EffectIR): string {
  const foe = seatWord(run.you);
  const parts = e.steps.map((s): string => {
    const who = 'who' in s && !('whoRef' in s && s.whoRef) ? s.who : undefined;
    if (who === 'thatPlayer') return chainText([{ ...s, who: 'you' } as StepIR]).replace(/^you /, '');
    if (who === 'you') return chainText([{ ...s, who: 'thatPlayer' } as StepIR]).replace(/\byour\b/g, 'their').replace(/\bthat player\b/g, foe);
    return foe + ': ' + inWords(run, { steps: [s] }).replace(/\bthat player\b/g, 'you');
  });
  const text = parts.join(', and ');
  return text.replace(/^[a-z]/, (c) => c.toUpperCase()) + '.';
}

export function modal(run: Run, step: StepOf<'modal'>, answers: Answer[] | null): Out {
  // (A choice of the controller's own as this resolves is asked the same way, but nobody faces it: it is never made an additional time, CR 701.55c.)
  if (step.who !== undefined) return villainous(run, step.who === 'you' ? { ...step, again: true } : step, answers);
  if (run.memo.listed) return askModes(run, step, undefined, answers);
  // A resolution that had begun in a game saved before those two existed: a list of the effect's own is told by its words.
  const words = JSON.stringify(step);
  const same = modalsOf(effectSteps(run.state, run.lib, run.obj)).flatMap((m, k) => (JSON.stringify(m) === words ? [k] : []));
  const open = same.find((k) => !modesSettled(run.st, k));
  if (same[0] !== undefined && open === undefined) return modesFor(run.st, same[0]).flatMap((i) => step.modes[i]?.steps ?? []);
  return askModes(run, step, open, answers);
}

/** One of the effect's own lists, not asked about before: asked now, and written down as chosen. */
export const ownList = (run: Run, step: StepOf<'_list'>, answers: Answer[] | null): Out => askModes(run, step.modal, step.list, answers);

/** Asks for the modes of a list; open: its place among the effect's own lists (modes.ts), when it is one of them. */
function askModes(run: Run, step: Modal, open: number | undefined, answers: Answer[] | null): Out {
  const { state, lib, st } = run;
  const steps = effectSteps(state, lib, run.obj);
  const done = (modes: readonly number[]): QStep[] => {
    if (open !== undefined) settleModes(steps, st, open, modes);
    return [...new Set(modes)].sort((x, y) => x - y).flatMap((i) => step.modes[i]?.steps ?? []);
  };
  if (answers) return done(answers[0]?.k === 'modes' ? answers[0].modes : []);
  if (step.modes.length === 0) return done([]);
  // "Choose one at random" that nobody drew for yet: drawn now (random.ts).
  if (step.random) return done(open === undefined ? randomModes(state, lib, run.obj, [step], step) : randomModes(state, lib, run.obj, steps, modalsOf(steps)[open] as Modal));
  const max = modalMax(state, lib, run.obj, step);
  if (max <= 0) return done([]);
  const min = Math.min(step.min, step.modes.length);
  return askFor(run, makePrompt(state, {
    seat: run.you, for: run.obj.id, title: 'choosing modes',
    body: { k: 'modes', min, max, texts: modeTexts(state, lib, run.obj, step) },
    default: { k: 'modes', modes: step.modes.slice(0, min).map((_, i) => i) },
  }));
}

/** A list of modes chosen before (CR 700.2): the instructions of the modes chosen take its place. */
export const chosenModal = (_run: Run, step: StepOf<'_chosen'>): Out => step.steps;

/** What a player does alone, said in full by a verb and a number. */
const OWN_DOING: ReadonlySet<string> = new Set(['draw', 'discard', 'mill', 'gainLife', 'loseLife', 'scry', 'surveil', 'playerSacrifices', 'search', 'shuffle']);

/**
 * What a "you may" offers, in the words the card is explained with. In a few words only when another
 * player is asked about more than their own doing: those sentences speak to the controller ("you", "your").
 */
function offered(run: Run, step: StepOf<'may'>, e: EffectIR): string {
  // ("You may tap any number ...": the question says "You may" before it.)
  if (step.who === 'you' && !step.whoRef) return inWords(run, e, run.you).replace(/^(?:you )?may /i, '');
  return ownDoing(run, e, step.who) ?? describe(e);
}

/** A number of cards or of life that can be said as it stands: a plain one, or a player's whole hand. */
const plainly = (s: StepIR, who: PlayerRef): boolean => OWN_DOING.has(s.op) && 'who' in s && s.who === who
  && (!('n' in s) || typeof s.n === 'number' || (s.op === 'discard' && typeof s.n === 'object' && 'cards' in s.n && s.n.cards === 'hand' && s.n.of === who));
const asYours = (s: StepIR): StepIR => {
  const { whoRef: _w, ...own } = s as StepIR & { whoRef?: unknown };
  return { ...own, who: 'you', ...('n' in s && typeof s.n === 'object' ? { n: { cards: 'hand', of: 'you' } } : {}) } as StepIR;
};

/**
 * What another player does alone ("target opponent may draw a card"): said to them with its numbers, as they do it
 * (CR 608.2d). null when it is anything else.
 */
function ownDoing(run: Run, e: EffectIR, who: PlayerRef): string | null {
  return e.steps.length > 0 && e.steps.every((s) => plainly(s, who)) ? inWords(run, { steps: e.steps.map(asYours) }) : null;
}

/** What comes of a player's yes or no, said to them: their own doing, and what the controller of the effect then does or may do, by who it is. */
export function comesOfIt(run: Run, e: EffectIR, seat: Seat, who: PlayerRef): string {
  const own = ownDoing(run, e, who);
  if (own !== null) return own;
  if (seat === run.you) return inWords(run, e);
  const foe = seatWord(run.you);
  const [s] = e.steps;
  const theirs = s?.op === 'may' && s.who === 'you' && !s.whoRef && !s.ifYouDo && !s.whenYouDo && !s.ifYouDont ? s.body.steps : null;
  if (e.steps.length === 1 && theirs && theirs.length > 0 && theirs.every((x) => plainly(x, 'you'))) return foe + ' may ' + inWords(run, { steps: theirs }).replace(/\byour\b/g, 'their');
  if (e.steps.length > 0 && e.steps.every((x) => plainly(x, 'you'))) return chainText(e.steps.map((x) => ({ ...x, who: 'thatPlayer' }) as StepIR)).replace(/\byour\b/g, 'their').replace(/\bthat player\b/g, foe);
  // "You mill three cards, then ~ deals damage to that player": that player is the one asked.
  const atThem = (x: StepIR): boolean => x.op === 'damage' && x.from === undefined && ((x.to.t === 'bound' && x.to.name === 'player') || (x.to.t === 'player' && x.to.p === 'thatPlayer')) && playersOfRef(run, x.to).includes(seat);
  if (e.steps.length > 0 && e.steps.every((x) => plainly(x, 'you') || atThem(x))) {
    return e.steps.map((x) => (atThem(x) ? inWords(run, { steps: [x] }).replace(/\bthat player\b/g, 'you') : chainText([{ ...x, who: 'thatPlayer' } as StepIR]).replace(/\byour\b/g, 'their').replace(/\bthat player\b/g, foe))).join(', then ');
  }
  return describe(e);
}

/** The one card an effect set aside, when only some players may see it (CR 701.20e): what names it is for them alone. */
function asideInPrivate(run: Run): boolean {
  const aside = objectsOf(run, { t: 'aside' });
  const only = aside.length === 1 ? findObject(run.state, aside[0] as ObjId) : undefined;
  return only !== undefined && only.revealedTo !== 'all';
}

/** "Return it to the battlefield under your control", of a card a library was revealed for: it never was there, and it has a name (CR 608.2d). */
function putThere(run: Run, e: EffectIR, words: string, asked?: Seat): string {
  const [s] = e.steps;
  if (s?.op !== 'move' || s.to !== 'battlefield' || s.what.t !== 'it') return words;
  const blind = run.blind ?? null;
  const [id, ...more] = objectsOf(run, s.what);
  run.blind = blind;
  const card = id === undefined || more.length > 0 ? undefined : findObject(run.state, id);
  if (card?.zone !== 'library') return words;
  const seen = card.revealedTo === 'all' || (asked !== undefined && card.revealedTo.includes(asked));
  return words.replace(/^return it to the battlefield( under your control)?/, () => 'put ' + (seen ? chars(run.state, run.lib, card.id).name : 'that card') + ' onto the battlefield');
}

/** Instructions of an effect in the words of the card, for the player who carries them out. asked: who alone reads them, and so may be told a card only they see. */
export function inWords(run: Run, e: EffectIR, asked?: Seat): string {
  if (e.steps.length === 0) return describe(e);
  // Of a single card set aside ("if it's a land card, you may put it onto the battlefield") the question names it: there is no choice among several.
  const aside = objectsOf(run, { t: 'aside' });
  const only = aside.length === 1 ? findObject(run.state, aside[0] as ObjId) : undefined;
  const named = only && (only.revealedTo === 'all' || (asked !== undefined && only.revealedTo.includes(asked))) && !only.status.faceDown ? chars(run.state, run.lib, only.id).name : only ? 'that card' : null;
  const words = chainText(e.steps);
  const said = named === null ? putThere(run, e, words, asked) : words.replace(/\breturn one of them to the battlefield/g, () => 'put ' + named + ' onto the battlefield').replace(/\bone of them\b/g, () => named);
  return namedWords(bareVerb(said).replace(/^you /, '').replace(/^it connives\b/, 'have it connive').replace(/^(it|~) (become|lose)\b/, 'have $1 $2'), sourceDerived(run)?.name ?? 'this card');
}

/**
 * Amounts everyone at the table can work out: of permanents, graveyards, counters and what the event
 * said. Never of a hand, a library or exile, whose cards the others may not know.
 */
export const openAmount = (q: Quantity): boolean => typeof q === 'object' && ['count', 'countersOn', 'total', 'times', 'bound', 'turned'].some((k) => k in q) && !/"zone":"(?!battlefield|graveyard)/.test(JSON.stringify(q));

/** "Its power", of something everyone sees, or saw as it last was: not of a card in a hand or a library. */
export const openStat = (run: Run, q: Quantity): boolean => typeof q === 'object' && 'stat' in q && ['target', 'it', 'self'].includes(q.of.t)
  && objectsOf(run, q.of).every((id) => { const o = findObject(run.state, id); return o !== undefined && !o.status.faceDown && o.zone !== 'hand' && o.zone !== 'library'; });

/** The choice within an offer, "up to X permanent cards" and "with mana value less than or equal to that many", with what is known put in. */
function pickNumbered(run: Run, s: StepIR): StepIR {
  if (s.op !== 'chooses') return s;
  const known = (q: Quantity): Quantity => (typeof q !== 'number' && openAmount(q) ? whole(quantity(run, q)) ?? q : q);
  const vs = s.filter.manaValueVs;
  return { ...s, n: known(s.n), filter: vs ? { ...s.filter, manaValueVs: { ...vs, n: known(vs.n) } } : s.filter };
}

/**
 * The same offer with its number worked out: "put 4 +1/+1 counters on target creature" and not "X, where X
 * is the number of counters on it", of which the player cannot tell who "it" is. As it stands when the engine cannot tell it yet.
 */
function numbered(run: Run, offer: EffectIR): EffectIR {
  const e = { ...offer, steps: offer.steps.map((x) => pickNumbered(run, x)) };
  const [s] = e.steps;
  if (e.steps.length !== 1 || !s) return e;
  const mine = s.op === 'draw' || s.op === 'mill' || s.op === 'gainLife' || s.op === 'loseLife' ? s.who === 'you' && !s.whoRef : s.op === 'counters' ? s.on.t !== 'each' && !s.like && !s.samePut && !s.own : s.op === 'dig' ? s.who === 'you' : s.op === 'token' && !s.every && !s.eachOpponent;
  if (!mine || !('n' in s) || s.n === undefined || !(openAmount(s.n as Quantity) || openStat(run, s.n as Quantity))) return e;
  const n = whole(quantity(run, s.n as Quantity));
  return n === null ? e : { ...e, steps: [{ ...s, n } as StepIR] };
}

/** An instruction with its number worked out, where everybody could do so; as it stands otherwise. */
function amountKnown(run: Run, s: StepIR): StepIR {
  if (!('n' in s) || typeof s.n !== 'object' || !openAmount(s.n)) return s;
  const n = whole(quantity(run, s.n));
  return n === null ? s : ({ ...s, n } as StepIR);
}

/** The name of an object an instruction speaks of, when everybody can see what it is; else nothing. */
export function openName(run: Run, id: ObjId): string {
  const o = findObject(run.state, id);
  return o && !o.status.faceDown && (o.zone === 'battlefield' || o.zone === 'exile' || o.zone === 'graveyard') ? chars(run.state, run.lib, o.id).name : '';
}

/** The parts of an instruction that are carried out later or belong to something else. */
const NOT_NOW: ReadonlySet<string> = new Set(['body', 'abilities', 'effect', 'ifYouDo', 'whenYouDo', 'ifYouDont', 'modes']);

/** Which one "it" is, after an offer that begins with it ("exile it (Test Ox)"): several such questions follow each other when several creatures die together. */
function whichIt(run: Run, e: EffectIR): string {
  // The targets it names, by name: with only one to choose the game chose it, and the player was never asked (CR 608.2d).
  // "Attach it to target creature": which Equipment as well as which creature.
  const [tie] = e.steps;
  if (tie?.op === 'attach' && e.steps.length === 1 && (tie.what.t === 'it' || tie.to.t === 'it')) {
    const ends = [tie.what, tie.to].map((ref) => (ref.t === 'it' || ref.t === 'target' ? objectsOf(run, ref).map((id) => openName(run, id)) : []));
    if (ends.every((names) => names.length === 1 && names[0] !== '')) return ' (' + ends.map(([name]) => name).join(' to ') + ')';
  }
  const aimed: string[] = [];
  JSON.stringify(e.steps, (k, v: unknown) => {
    if (NOT_NOW.has(k)) return undefined;
    const r = v as { t?: unknown; i?: unknown; req?: { what?: unknown } } | null;
    if (typeof r === 'object' && r !== null && r.t === 'target' && typeof r.i === 'number' && r.req?.what === 'object') for (const x of announcedTargets(run, r.i)) if ('obj' in x) aimed.push(openName(run, x.obj));
    return v;
  });
  if (aimed.length > 0) return aimed.includes('') ? '' : ' (' + [...new Set(aimed)].join(', ') + ')';
  const first = e.steps[0];
  // "The chosen creatures fight each other": both of them.
  if (first?.op === 'fight' && first.pair) {
    const both = objectsOf(run, first.a).map((id) => openName(run, id));
    return both.length === 0 || both.includes('') ? '' : ' (' + both.join(', ') + ')';
  }
  // Connive begins with a card drawn (CR 701.50a): who connives is said at its end.
  const acted = e.steps.find((s) => s.op === 'acted');
  if (acted?.op === 'acted' && (acted.what.t === 'it' || acted.what.t === 'bound')) {
    const who = objectsOf(run, acted.what);
    const actor = who.length === 1 && who[0] !== run.self ? openName(run, who[0] as ObjId) : '';
    return actor === '' ? '' : ' (' + actor + ')';
  }
  const it = first === undefined || NAMES_NEW.has(first.op) || !JSON.stringify(first).includes('"t":"it"') ? [] : objectsOf(run, { t: 'it' });
  const name = it.length === 1 && it[0] !== run.self ? openName(run, it[0] as ObjId) : '';
  return name === '' ? '' : ' (' + name + ')';
}

/** "Lose 2 life." after a colon; what the controller does begins with their name. */
const led = (text: string, you: Seat): string => (text.startsWith(seatWord(you)) ? text : text.replace(/^[A-Z]/, (c) => c.toLowerCase()));

/** What the player is asked. */
export function offerText(run: Run, step: StepOf<'may'>, after: { did: boolean; body: EffectIR } | null = null): string {
  const body = numbered(run, step.body);
  // What comes of a yes belongs to the decision (CR 608.2d): "You may: discard a card. If you do: draw a card."
  const seat = players(run, step.who, step.whoRef)[0];
  const gains = step.ifYouDo ?? step.whenYouDo;
  // (That it was championed is only noted, for what watches for it: nothing to tell.)
  const yes = gains && gains.steps.some((s) => s.op !== 'acted' || s.act === 'connives') && seat !== undefined ? '. If you do: ' + comesOfIt(run, gains, seat, step.who).replace(/\.*\n•/g, ' •').replace(/\.+$/, '') : '';
  const no = step.ifYouDont ? '. If you do not: ' + offered(run, step, step.ifYouDont) : '';
  // "Each opponent who doesn't loses 2 life": said in the next sentence of the card, of the players who chose so.
  if (after && yes + no === '') return 'You may: ' + offered(run, step, body) + whichIt(run, body) + (after.did ? '. If you do: ' : '. If you do not: ') + led(facedWords(run, { steps: after.body.steps.map((s) => amountKnown(run, s)) }), run.you);
  return 'You may: ' + offered(run, step, body) + whichIt(run, body) + yes + no + (yes + no === '' ? '' : '.');
}

/**
 * What becomes of what is chosen, for the question: " to destroy", " to play" (CR 608.2d). Read off the next
 * instruction, when that is about what was chosen and nothing else; else nothing, as before.
 * from: what may be chosen, for whose hand it goes to (CR 400.3); seat: who is asked.
 */
export function purpose(run: Run, many: boolean, from: readonly ObjId[] = [], seat: Seat = run.you): string {
  // "A creature card and/or a land card": both choices are for the instruction after them.
  const next = run.memo.q.slice(1).find((s) => !(s.op === 'chooses' && s.plus));
  if (next?.op === 'counters' && next.on.t === 'it' && next.kind !== undefined && !next.remove && !next.like && !next.samePut && !next.own) {
    // How many, where that is known before the choice; what the engine cannot say yet is asked of nobody here.
    const blind = run.blind;
    const n = typeof next.n === 'number' ? next.n : openAmount(next.n) || 'x' in next.n ? whole(quantity(run, next.n)) : null;
    run.blind = blind;
    return ' to put ' + (n === 1 ? (/^[aeiou]/.test(next.kind) ? 'an ' : 'a ') + next.kind + ' counter' : (n === null ? '' : n + ' ') + next.kind + ' counters') + ' on';
  }
  // "Create a token that's a copy of it" (populate), "each other token you control becomes a copy of that token".
  if ((next?.op === 'token' && next.spec.copyOf?.t === 'it') || (next?.op === 'becomeCopy' && next.of.t === 'it')) return ' to copy';
  if (!next || !('what' in next) || typeof next.what !== 'object' || next.what.t !== 'it') return '';
  switch (next.op) {
    case 'destroy': return ' to destroy';
    case 'exile': return ' to exile';
    case 'sacrifice': return ' to sacrifice';
    case 'phaseOut': return ' to phase out';
    case 'returnToHand': return many ? " to return to their owners' hands" : " to return to its owner's hand";
    case 'mayCast': return next.play === true ? ' to play' : ' to cast';
    case 'move': {
      if (next.to === 'battlefield') return ' to put onto the battlefield';
      if (next.to !== 'hand') return '';
      return from.every((id) => findObject(run.state, id)?.owner === seat) ? ' to put into your hand' : many ? " to put into their owners' hands" : " to put into its owner's hand";
    }
    default: return '';
  }
}

/** Instructions that bring something new to speak of: a card chosen, found or revealed, a token made. */
const NAMES_NEW: ReadonlySet<string> = new Set(['chooses', 'search', 'token', 'revealUntil', 'dig', 'look', 'castNow']);

/** An instruction that was to bring something new to speak of, or that was said of a target: what "it" is once it has been carried out. */
const namesAnother = (s: StepIR): boolean => NAMES_NEW.has(s.op) || [('what' in s ? s.what : undefined), ('on' in s ? s.on : undefined)].some((r) => typeof r === 'object' && 't' in r && r.t === 'target' && r.req.what === 'object');
/**
 * "You may pay {2}. If you do, create a token. Exile that token at the beginning of the next end step": not paid, there is no
 * such token (CR 608.2c), and never the permanent or the event's creature that was "it" before the offer.
 */
export function nothingToSpeakOf(run: Run, skipped: EffectIR | undefined): void {
  if (skipped?.steps.some(namesAnother)) run.memo.them = [];
}

/** What the others read of a "you may" while it is decided. */
export const MAY_TITLE = 'deciding whether to do something optional';

/** The title of "do A or B" while its player chooses. */
const EITHER_TITLE = 'choosing one of several things to do';
/** What "do A or B", "your choice of A, B, or C" offers, in the order of the card. */
const eitherOptions = (step: StepOf<'may'>): EffectIR[] => {
  const rest = step.ifYouDont;
  const more = rest?.steps.length === 1 ? rest.steps[0] : undefined;
  return [step.body, ...(more?.op === 'may' && more.either && more.who === step.who ? eitherOptions(more) : rest ? [rest] : [])];
};
/** "You may put that card onto the battlefield. If you don't, put it into your hand": an Aura with nothing to enchant was not put there, whatever its player wished (CR 303.4g, 608.2c). */
const ifNotPut = (act: StepIR | undefined, rest: EffectIR | undefined): QStep[] => (rest && act?.op === 'move' && act.to === 'battlefield' ? [{ op: 'if', cond: { c: 'couldNot' }, then: rest }] : []);

/** One of several things to do (CR 608.2d): what certainly does nothing cannot be chosen, and with one left nobody is asked. The engine's own answer is the last. */
function oneOf(run: Run, step: StepOf<'may'>, seat: Seat, answers: Answer[] | null): Out {
  const all = eitherOptions(step);
  const able = all.filter((e) => !doesNothing(run, e));
  const open = able.length > 0 ? able : all.slice(-1);
  const last = open.length - 1;
  if (!answers && last > 0) {
    return askFor(run, makePrompt(run.state, {
      seat, for: run.obj.id, title: EITHER_TITLE, ...(asideInPrivate(run) ? { private: true } : {}),
      body: { k: 'modes', min: 1, max: 1, texts: open.map((e) => { const does = numbered(run, e); return (offered(run, step, does) + whichIt(run, does)).replace(/^[a-z]/, (c) => c.toUpperCase()) + '.'; }) }, default: { k: 'modes', modes: [last] },
    }));
  }
  const a = answers?.[0];
  const chosen = open[a?.k === 'modes' ? a.modes[0] ?? last : last] as EffectIR;
  return ofThem(run, step.who, seat, [...chosen.steps, ...(chosen === step.body && chosen.steps.length === 1 ? ifNotPut(chosen.steps[0], step.ifYouDont) : [])]);
}

export function may(run: Run, step: StepOf<'may'>, answers: Answer[] | null): Out {
  const { state } = run;
  const seat = players(run, step.who, step.whoRef)[0];
  if (seat === undefined) return 'next';
  // "Do this only once each turn" (CR 603.2h): kept in the turn's log, for this object of the source,
  // by the id the ability keeps after the source has left (CR 113.7a); a spell has only its own.
  const onceKey = step.once ? (run.st.source ?? run.obj.id) + ':' + run.st.abilityIndex + ':done' : null;
  if (onceKey !== null && doneForAll(state, onceKey, run.st.source, run.st.sourceLki)) return 'next';
  if (step.again !== undefined && zoneList(state, 'graveyard', seat).length < step.again) return 'next';
  // "Put counters on it, or create tokens": with the permanent gone there is nothing to choose (CR 608.2d, 702.123a).
  const lone = step.body.steps.length === 1 ? step.body.steps[0] : undefined;
  if (step.ifYouDont && lone?.op === 'counters' && lone.on.t === 'self' && !objectsOf(run, lone.on).some((id: ObjId) => state.objects[id]?.zone === 'battlefield')) return [...step.ifYouDont.steps];
  // "You may exile up to one other target artifact" with none chosen: there is nothing to say yes to (CR 601.2c, 608.2d).
  if (!step.must && lone && 'what' in lone && typeof lone.what === 'object' && lone.what.t === 'target' && lone.what.req.min === 0 && announcedTargets(run, lone.what.i).length === 0) return [...(step.ifYouDont?.steps ?? [])];
  // "When you do" follows what was done (CR 603.12): not where no counter can be put, nor where what it speaks of has gone.
  const none = (step.must && doesNothing(run, step.body)) || lone?.op === 'counters' && !lone.remove && (whole(quantity(run, lone.n)) === 0
    || (objectsOf(run, lone.on).length > 0 && objectsOf(run, lone.on).every((id: ObjId) => countersForbidden(state, run.lib, { obj: id }, lone.kind, rulesInForce(state, run.lib)))));
  if (step.must) {
    const after: QStep[] = step.whenYouDo && !none ? [{ op: '_reflexive' as const, effect: step.whenYouDo, text: inWords(run, step.whenYouDo), ...(step.tally ? { tally: step.tally } : {}), ...(step.tallyOf ? { tallyOf: step.tallyOf } : {}), ...(lone?.op === 'token' || lone?.op === 'move' || lone?.op === 'dig' || lone?.op === 'control' || (lone?.op === 'exile' && lone.what.t === 'target') ? { ifThem: true as const } : {}) }] : [];
    // "Sacrifice it. When you do": only when it really was sacrificed.
    const [choice, act] = step.body.steps;
    const last = lone ?? (step.body.steps.length === 2 && choice?.op === 'chooses' ? act : undefined);
    const of = doneAs(last);
    return [...step.body.steps, ...(of === undefined || after.length === 0 ? after : [{ op: 'if' as const, cond: { c: 'result' as const, of }, then: { steps: after as StepIR[] } }])];
  }
  if (step.either && step.ifYouDont) return oneOf(run, step, seat, answers);
  // What can only do nothing (the token to exile has ceased to exist, no artifact to sacrifice) cannot be chosen: nobody
  // is asked, and "if you do" does not hold (CR 608.2d). What the asked player alone could know is not told by this.
  if (!answers && doesNothing(run, step.body, (step.ifYouDo ?? step.whenYouDo) !== undefined)) {
    if (step.ifYouDont) return ofThem(run, step.who, seat, step.ifYouDont.steps);
    if (step.body.steps.some((x) => NAMES_NEW.has(x.op))) run.memo.them = [];
    nothingToSpeakOf(run, step.ifYouDo);
    return 'next';
  }
  if (step.said !== undefined) answers = [{ k: 'yesNo', yes: step.said }];
  if (!answers) {
    return askFor(run, makePrompt(state, {
      seat, for: run.obj.id, title: MAY_TITLE, ...(asideInPrivate(run) ? { private: true } : {}),
      body: { k: 'yesNo', text: offerText(run, step) }, default: { k: 'yesNo', yes: false },
    }));
  }
  const a = answers[0];
  if (!a || a.k !== 'yesNo' || !a.yes) {
    // "You may put a creature card from your hand onto the battlefield. It gains haste": declined, there is no "it" (CR 608.2c),
    // and never the permanent or the event's creature that was "it" before the offer. ("If you don't, ..." still speaks of that one.)
    if (step.ifYouDont) return ofThem(run, step.who, seat, step.ifYouDont.steps);
    if (step.body.steps.some((s) => NAMES_NEW.has(s.op))) run.memo.them = [];
    nothingToSpeakOf(run, step.ifYouDo);
    return 'next';
  }
  if (onceKey !== null) noteDone(state, onceKey);
  // "You may discard a card. If you do, ...": what follows happens only when a card really was
  // discarded, a permanent really was sacrificed (CR 118.12, 608.2c): saying yes with nothing to
  // discard does nothing. Other things that may be done are taken as done once chosen.
  const only = step.body.steps.length === 1 ? step.body.steps[0] : undefined;
  // "Sacrifice one of them" is a choice and the instruction itself: that one counts.
  const act = only ?? (step.body.steps.length === 2 && step.body.steps[0]?.op === 'chooses' ? step.body.steps[1] : undefined);
  // "Exile a red card from your hand", "reveal a Dragon card from your hand": whoever holds none has said yes and done nothing (CR 118.3).
  const choice = only === undefined && step.body.steps[0]?.op === 'chooses' ? step.body.steps[0] : undefined;
  const ofHand = choice?.filter.zone === 'hand' && !choice.upTo;
  const done = doneAs(act) ?? (ofHand && act?.op === 'exile' ? 'exiled' : ofHand && act?.op === 'revealCards' ? 'revealed' : undefined);
  const counted = ofHand ? choice : act?.op === 'playerSacrifices' || (act?.op === 'discard' && !act.upTo) ? act : undefined;
  const needs = typeof counted?.n === 'number' && counted.n > 1 ? { n: ['>=', counted.n] as ['>=', number] } : {};
  // "You may put a land card from your hand onto the battlefield. If you do, ...": with no such card, or none chosen, nobody did.
  const moved = only === undefined && act?.op === 'move' && (act.to === 'battlefield' || ofHand) && act.what.t === 'it';
  // Put there together with those of the other players, later (loop.ts): whoever has chosen one does.
  const waits = act !== undefined && heldAt(act) !== undefined;
  const gate = (steps: QStep[]): QStep[] => (moved && steps.length > 0 ? [waits ? { op: 'if', cond: { c: 'is', what: { t: 'it' }, filter: { zone: choice?.filter.zone ?? 'hand' } }, then: { steps: steps as StepIR[] } } : { op: 'if', cond: { c: 'couldNot' }, then: { steps: [] }, otherwise: { steps: steps as StepIR[] } }] : done === undefined || steps.length === 0 ? steps : [{ op: 'if', cond: { c: 'result', of: done, ...needs }, then: { steps: steps as StepIR[] } }]);
  // "You may discard a card. If you do, it deals 1 damage": a discarded card deals no damage, so "it" is
  // the source of the ability (CR 608.2c, 608.2h), not the card the discard left behind as "it".
  const byIt = (s: StepIR): StepIR => (only?.op === 'discard' && s.op === 'damage' && s.from?.t === 'it' ? { ...s, from: { t: 'self' } } : s);
  const then: QStep[] = (step.ifYouDo?.steps ?? []).map(byIt);
  if (step.whenYouDo) then.push({ op: '_reflexive', effect: step.whenYouDo, text: inWords(run, step.whenYouDo), ...(step.tally ? { tally: step.tally } : {}), ...(step.tallyOf ? { tallyOf: step.tallyOf } : {}) });
  return [...byWhoWasOffered(run, step.who, seat, step.body.steps), ...ifNotPut(act, step.ifYouDont), ...ofThem(run, step.who, seat, gate(step.again === undefined ? then : [...then, step]))];
}

/**
 * Up to n of these, chosen by the generator (rng.ts), and said to all. Each token of a swarm is as likely as any
 * other permanent; one that is drawn is taken out of it (swarm.ts), and the others may be drawn next.
 */
export function drawAtRandom(run: Run, from: readonly ObjId[], n: number): ObjId[] {
  const { state } = run;
  const able = [...from];
  const drawn: ObjId[] = [];
  if (n > MAX_SWARM_TRIGGERS) return drawLots(run, from, n);
  while (drawn.length < n && able.length > 0) {
    let at = nextInt(state, tally(able.map((id) => getObject(state, id))));
    const i = able.findIndex((id) => (at -= howMany(getObject(state, id))) < 0);
    const id = able[i] as ObjId;
    const rest = separate(state, id, 1);
    if (rest === null) able.splice(i, 1); else able[i] = rest;
    drawn.push(id);
  }
  for (const id of drawn) emit(state, 'public', { k: 'note', text: chars(state, run.lib, id).name + ' is chosen at random.', chance: true });
  return drawn;
}

/** So many at once: how many come out of each swarm is drawn, and those go on together as one. Past MAX_DRAWS a swarm gives its share, and only the rest is drawn. */
function drawLots(run: Run, from: readonly ObjId[], n: number): ObjId[] {
  const { state } = run;
  const has = from.map((id) => howMany(getObject(state, id)));
  const all = has.reduce((a, b) => a + b, 0);
  const wanted = Math.min(n, all);
  const sure = Math.max(0, wanted - MAX_DRAWS);
  const gets = has.map((x) => Math.floor((x / all) * sure));
  let left = all - gets.reduce((a, b) => a + b, 0);
  for (let k = all - left; k < wanted; k++, left--) {
    let at = nextInt(state, left);
    const i = has.findIndex((x, j) => (at -= x - (gets[j] as number)) < 0);
    gets[i] = (gets[i] as number) + 1;
  }
  const drawn = from.filter((_id, i) => (gets[i] as number) > 0);
  from.forEach((id, i) => { if ((gets[i] as number) > 0) separate(state, id, gets[i] as number); });
  emit(state, 'public', { k: 'note', text: wanted + ' are chosen at random.', chance: true });
  return drawn;
}
/** The most draws of the generator for one choice. */
const MAX_DRAWS = 10_000;

/**
 * "Choose an opponent", "choose a player" (CR 608.2d): the controller chooses among the players
 * still in the game (CR 800.4a), and the choice becomes "that player" for the rest of the effect
 * and for anything it sets up (the 'player' binding travels with reflexive and delayed triggers).
 * With one player to choose there is nothing to ask; with none, nobody is chosen (CR 609.3).
 */
export function choosePlayer(run: Run, step: Extract<StepIR, { op: 'choosePlayer' }>, answers: Answer[] | null): Out {
  const { state } = run;
  if (step.same) {
    const seat = players(run, 'targetPlayer')[0], on = run.self === null ? undefined : findObject(state, run.self);
    if (seat !== undefined && on?.zone === 'battlefield') writeChosen(on, { ...keptChoice(on), player: seat });
    return 'next';
  }
  const host = step.another && run.self !== null ? findObject(state, run.self)?.attachedTo : undefined;
  const seats = (step.from === 'opponent' ? opponentsOf(state, run.you) : apnapOrder(state)).filter((s) => !(host && 'player' in host && host.player === s) && !(step.able && lifeLocked(state, run.lib, s, 'gain')));
  const top = Math.max(...seats.map((s) => state.players[s]?.life ?? 0));
  const spared = (s: Seat): boolean => !(playerOf(state, run.you).lastCombat ?? []).some((a) => a.obj === run.self && a.seat === s);
  const of = step.most;
  const most = of === undefined ? undefined : seats.filter((s) => condition(state, run.lib, { c: 'compare', a: of, cmp: '>=', b: { othersMost: of } }, { controller: run.you, source: run.self, that: s }) === true);
  const options = most ?? (step.mostLife ? seats.filter((s) => state.players[s]?.life === top) : step.notAttacked ? seats.filter(spared) : seats);
  const what = step.from === 'opponent' ? 'an opponent' : 'a player';
  const chance = step.random === true && options.length > 1;
  if (chance) options.splice(0, options.length, options[nextInt(state, options.length)] as Seat);
  if (!answers && options.length > 1) {
    return askFor(run, makePrompt(state, {
      seat: run.you, for: run.obj.id, title: 'choosing ' + what,
      body: { k: 'choosePlayer', options, text: 'Choose ' + what + '.' }, default: { k: 'choosePlayer', seat: options[0] as Seat },
    }));
  }
  const a = answers?.[0];
  const chosen = a && a.k === 'choosePlayer' && options.includes(a.seat) ? a.seat : options[0];
  delete run.memo.nobody;
  if (chosen === undefined) { delete run.st.bindings.player; run.memo.nobody = true; } else {
    run.st.bindings.player = { player: chosen };
    // "The last chosen player" in another ability of the same permanent (CR 607.2d).
    const from = run.self === null ? undefined : state.objects[run.self];
    if (from?.zone === 'battlefield' && (step.kept || JSON.stringify(chars(state, run.lib, from.id).abilities.map((a) => a.ir)).includes('"attackingChosen"'))) writeChosen(from, { ...keptChoice(from), player: chosen });
    emit(state, 'public', { k: 'chosen', seat: run.you, player: chosen, ...(chance ? { chance: true as const } : {}) });
  }
  return 'next';
}

/** Whether an effect has this player looking at cards of a library that not everybody sees (Memo.aside). */
export const lookingAt = (run: Run, seat: Seat): boolean => (run.memo.aside ?? []).some((id) => {
  const o = findObject(run.state, id);
  return o?.zone === 'library' && o.revealedTo !== 'all' && o.revealedTo.includes(seat);
});

/** What a player who is told to choose may choose among, in the zone the instruction names (CR 608.2d). */
export function choiceAmong(run: Run, step: Extract<StepIR, { op: 'chooses' }>, seat: Seat, next?: QStep): ObjId[] {
  const { state, lib } = run;
  const fits = fittingChoice(run, step, seat);
  // Bolster (CR 701.39a).
  const toughness = (id: ObjId): number => chars(state, lib, id).toughness ?? 0;
  const least = step.least ? Math.min(...fits.map(toughness)) : 0;
  const from = step.least ? fits.filter((id) => toughness(id) === least) : fits;
  // "Sacrifice one of them": only a permanent that player still controls and may sacrifice (CR 701.21a), not one that died meanwhile.
  // "Put a -1/-1 counter on a creature you control": not one it can't be put on (CR 608.2d, 614.17).
  if (next?.op === 'counters' && !next.remove && next.on.t === 'it') {
    const force = rulesInForce(state, lib);
    return from.filter((id) => !countersForbidden(state, lib, { obj: id }, next.kind, force));
  }
  // "Remove a counter from a creature you control": not one whose counters can't be removed (CR 608.2d, 101.2).
  if (next?.op === 'takeCounters' && next.from.t === 'it') {
    return from.filter((id) => Object.entries(findObject(state, id)?.counters ?? {}).some(([kind, n]) => n > 0 && (next.kind === undefined || next.kind === kind) && !counterStays(state, lib, id, kind)));
  }
  // "Return target Aura card from your graveyard to the battlefield attached to a creature you control": only one it can enchant (CR 303.4i, 608.2d).
  if (next?.op === 'move' && next.to === 'battlefield' && next.attachTo?.t === 'it' && next.what.t !== 'it') {
    const auras = objectsOf(run, next.what).filter((id) => chars(state, lib, id).subtypes.includes('Aura'));
    return from.filter((id) => auras.every((aura) => auraMayGoOn(run, aura, next.under === 'you' ? run.you : getObject(state, aura).owner, id)));
  }
  if (!forSacrifice(next)) return from;
  return from.filter((id) => findObject(state, id)?.zone === 'battlefield' && chars(state, lib, id).controller === seat && !cantBeMadeToSacrifice(state, lib, id));
}

/** Whether what is chosen is sacrificed by the instruction that follows. */
export const forSacrifice = (next: QStep | undefined): boolean => next !== undefined && next.op === 'sacrifice' && next.what.t === 'it';

function fittingChoice(run: Run, step: Extract<StepIR, { op: 'chooses' }>, seat: Seat): ObjId[] {
  const { state, lib, memo } = run;
  // Among their own permanents, or (filter.zone 'hand') the cards in their hand, which nobody else sees.
  const hand = step.filter.zone === 'hand';
  const zone = step.filter.zone ?? 'battlefield';
  const wide = (): ObjId[] => {
    // Whose they are is what the filter says, as the controller of the ability reads it.
    const seen = spokenOf(run, step.filter);
    if (seen === null) return [];
    return allChars(state, lib, zone).filter((d) => (seen.seat === undefined || d.controller === seen.seat) && matchesObjectFilter(state, seen.filter, d, run.you, run.self, filterEnv(run))).map((d) => d.id);
  };
  // "A nonland card from it" (CR 608.2d): among the cards the reveal before showed, whoever's they are.
  const { zone: _shown, ...said } = step.filter;
  const from = step.aside ? objectsOf(run, { t: 'aside' }).filter((id) => matchBody(state, { ...said, controller: 'any' }, chars(state, lib, id), seat, run.self, filterEnv(run)))
    : step.outOf ? objectsOf(run, step.outOf).filter((id) => findObject(state, id) !== undefined && matchBody(state, { ...said, controller: 'any' }, chars(state, lib, id), seat, run.self, filterEnv(run)))
    : step.among ? memo.them.filter((id) => findObject(state, id) !== undefined && matchBody(state, { ...said, controller: 'any' }, chars(state, lib, id), seat, run.self, filterEnv(run)) && (step.filter.controller !== 'you' || chars(state, lib, id).controller === run.you))
    : step.any && !hand ? wide()
    // "Target player exiles a card from their graveyard": out of their own (CR 404.2).
    : zone === 'graveyard' ? allChars(state, lib, zone).filter((d) => d.owner === seat && matchBody(state, { ...said, controller: 'any' }, d, seat, run.self, filterEnv(run))).map((d) => d.id)
    : allChars(state, lib, hand ? 'hand' : 'battlefield')
      .filter((d) => (hand ? d.owner === seat && matchBody(state, { ...step.filter, controller: 'any' }, d, seat, run.self, filterEnv(run)) : d.controller === seat && matchesObjectFilter(state, { ...step.filter, controller: 'any' }, d, seat, run.self, filterEnv(run)))).map((d) => d.id);
  if (step.among && step.orYard) return [...from, ...players(run, 'thatPlayer').flatMap((p) => allChars(state, lib, 'graveyard').filter((d) => d.owner === p && (step.orYard === 'any' || matchBody(state, { ...said, controller: 'any' }, d, seat, run.self, filterEnv(run)))).map((d) => d.id))];
  if (!hand || (!step.orYard && !step.orBoard)) return from;
  // "A permanent you control or a card from your hand or graveyard": what they control besides.
  const board = step.orBoard ? allChars(state, lib, 'battlefield').filter((d) => d.controller === seat).map((d) => d.id) : [];
  if (!step.orYard) return [...from, ...board];
  // "from your hand or graveyard": their graveyard besides.
  return [...board, ...from, ...allChars(state, lib, 'graveyard').filter((d) => d.owner === seat && matchBody(state, { ...said, controller: 'any' }, d, seat, run.self, filterEnv(run))).map((d) => d.id)];
}

/**
 * "Target opponent chooses a creature they control" (CR 608.2d): that player picks among their
 * own permanents that fit; what they pick is "it" for the instructions that follow. Fewer than
 * asked for: all of them, with nothing to ask (CR 609.3). With any, the choice is among the
 * objects of every player the filter allows ("tap up to two creatures", "exile up to two cards
 * from a graveyard"); with upTo the player may choose fewer, also none. Nothing is targeted
 * (CR 115.1): hexproof and the like do not stop the choice.
 */
export function playerChooses(run: Run, step: Extract<StepIR, { op: 'chooses' }>, answers: Answer[] | null, taken: readonly ObjId[] = []): Out {
  // What was drawn a moment ago is in the turn's log only once that is brought up to date.
  if (step.filter.diedThisTurn === 'drawn') syncTurnLog(run.state, run.lib);
  const { state, lib, memo } = run;
  if (step.plus) {
    const { plus: _plus, ...alone } = step;
    const had = [...memo.them];
    const out = playerChooses(run, alone, answers, had);
    if (out === 'next') memo.them = [...had, ...memo.them];
    return out;
  }
  if (step.kinds) return choosesOfEachKind(run, step, step.kinds, answers);
  const n = whole(quantity(run, step.n));
  // "Each player ..." / "each opponent ...": one after the other in turn order (groupChooses), which also keeps to those of the greatest power or mana value, whoever's they are; one player's choice, also "up to", is below.
  if (n !== null && (step.who === 'eachPlayer' || step.who === 'eachOpponent' || (step.greatest !== undefined && !step.any && !step.among && !step.outOf && !step.aside))) return groupChooses(run, step, n, answers);
  const seat = players(run, step.who, step.whoRef)[0];
  // An X nothing paid for and nothing defined (the text defines it somewhere the reader did not follow): by hand, not zero.
  const noX = step.any === true && typeof step.n === 'object' && 'x' in step.n && (run.st.x === undefined || run.st.x === null);
  if (n === null || noX) {
    // Nothing is chosen, so "it" and "them" in what follows speak of nothing (never of whatever "it" was before).
    memo.them = [];
    return MANUAL('That player chooses, and does to what they chose what the effect says (the engine could not work out how many).');
  }
  if (seat === undefined) {
    memo.them = [];
    return 'next';
  }
  const hand = step.filter.zone === 'hand';
  const zone = step.filter.zone ?? 'battlefield';
  const scr: { yard?: Seat; lot?: ObjId[]; lotOf?: number } = typeof memo.scr === 'object' && memo.scr !== null && !Array.isArray(memo.scr) ? (memo.scr as { yard?: Seat; lot?: ObjId[]; lotOf?: number }) : {};
  let from = choiceAmong(run, step, seat, memo.q[1]);
  if (step.any && zone === 'graveyard' && step.filter.controller === undefined) {
    // "from a graveyard": the cards of one graveyard (CR 404.2), named first when several hold cards that fit.
    const yards = [...new Set(from.map((id) => getObject(state, id).owner))];
    const named = answers?.[0];
    if (named && named.k === 'choosePlayer' && scr.yard === undefined) {
      scr.yard = yards.includes(named.seat) ? named.seat : yards[0];
      memo.scr = scr;
      answers = null;
    } else if (scr.yard === undefined && yards.length > 1 && n > 0) {
      return askFor(run, makePrompt(state, {
        seat, for: run.obj.id, title: 'choosing a graveyard',
        body: { k: 'choosePlayer', options: yards, text: 'Choose whose graveyard the cards come from.' }, default: { k: 'choosePlayer', seat: yards[0] as Seat },
      }));
    }
    const yard = scr.yard ?? yards[0];
    from = from.filter((id) => getObject(state, id).owner === yard);
  }
  if (taken.length > 0) from = from.filter((id) => !taken.includes(id));
  // One out of a swarm is one permanent chosen (swarm.ts); the part of it nobody is asked about is held in the memo.
  let lot = answers ? (scr.lot ?? []).filter((id) => from.includes(id)) : [];
  if (!answers && (zone === 'battlefield' || step.orBoard) && !step.differentNames && from.some((id) => howMany(getObject(state, id)) > 1)) {
    const divide = (): void => {
      if (step.upTo) loosenShared(state, [from], shownOf(n));
      else if (!step.random) lot = readyToChoose(state, from, n);
    };
    // "Choose one of them": what comes off one of them is one of them too.
    if (step.among) memo.them = withParts(state, memo.them, divide); else divide();
    from = choiceAmong(run, step, seat, memo.q[1]).filter((id) => !taken.includes(id));
    if (lot.length > 0) memo.scr = { ...scr, lot, lotOf: tally(lot.map((id) => getObject(state, id))) };
  }
  if (answers && scr.lotOf) lot = refill(state, scr.lot ?? [], scr.lotOf, from, chosenOf(answers, 0));
  from = from.filter((id) => !lot.includes(id));
  const left = n - tally(lot.map((id) => getObject(state, id)));
  // "At random": the generator chooses (rng.ts), and nobody is asked.
  if (step.random) {
    memo.them = [...lot, ...drawAtRandom(run, from, left)];
    notePicked(run, step);
    return 'next';
  }
  const byName = (ids: readonly ObjId[]): ObjId[] => firstOfEachName(ids, (id) => { const d = chars(state, lib, id); const by = step.differentNames; return by === undefined || by === true ? d.name : String(d[by] ?? 0); });
  const max = Math.min(left, step.differentNames ? byName(from).length : tally(from.map((id) => getObject(state, id))));
  const min = step.upTo ? 0 : max;
  // "With total mana value 4 or less": the sum is the limit (CR 608.2d); one the engine cannot work out is nobody's to guess.
  const most = step.atMost ? quantity(run, step.atMost.n) : null;
  if (step.atMost && most === null) { memo.them = []; return MANUAL('Choose cards within the total the card says (the engine could not work it out).'); }
  const limit = step.atMost && most !== null ? { stat: step.atMost.stat, n: most, values: statsOf(run, from, step.atMost.stat) } : null;
  // One that is over it by itself has its place beside those of negative power that make room for it.
  if (limit) {
    const below = from.reduce((sum, id) => sum + Math.min(0, limit.values[id] ?? 0), 0);
    from = from.filter((id) => (limit.values[id] ?? 0) + below - Math.min(0, limit.values[id] ?? 0) <= limit.n);
  }
  // "... then sacrifices the rest": the question says that it is about what stays, and whoever does not answer keeps all they may.
  const keeps = memo.q.some((s) => s.op === 'playerSacrifices' && s.rest === true);
  // "Look at target opponent's hand. You may choose a nonland card from it": what is in it is known to the two of them only.
  const peeked = step.among === true && memo.them.some((id) => { const o = findObject(state, id); return o?.zone === 'hand' && o.revealedTo !== 'all'; });
  const unseen = peeked || step.aside === true && from.some((id) => { const o = getObject(state, id); return o.zone !== 'exile' && o.zone !== 'graveyard' && o.revealedTo !== 'all'; });
  // Of a hand, or of cards the player looks at, how many fit is theirs to know (CR 400.2, hidden.ts): asked also when there is one way only.
  const ofKind = Object.keys(step.filter).some((k) => k !== 'zone' && k !== 'controller');
  const secret = (hand && ofKind && holdsSecret(state, seat)) || (unseen && (peeked || lookingAt(run, seat)));
  if (!answers && max > 0 && from.length > 0 && (from.length > max || min < max || secret || inOrder(run, max) !== '')) {
    return askFor(run, makePrompt(state, {
      // "Gain control of a creature that player controls": of that player's, and you choose it (CR 608.2d).
      seat: step.by === 'you' ? run.you : seat, for: run.obj.id, title: keeps ? 'choosing what is kept' : 'choosing for an effect', ...(hand || unseen || inOrder(run, max) !== '' ? { private: true } : {}),
      body: { k: 'chooseObjects', from, min, max: Math.min(max, from.length), ...(limit ? { atMost: limit } : {}), ...(step.differentNames ? { differentNames: step.differentNames } : {}), ...(step.differentNames !== undefined && step.differentNames !== true ? { numbers: statsOf(run, from, step.differentNames) } : {}), ...(step.whole && max > 1 ? { allOrNone: true as const } : {}), text: 'Choose ' + (step.whole && max > 1 ? max + ' of these or none' : min < max ? 'up to ' + max + ' of these' : max === 1 ? 'one of these' : max + ' of these') + (keeps ? ' to keep' : inOrder(run, max) || purpose(run, max > 1, from, seat)) + (step.differentNames ? ', each with a different ' + (step.differentNames === true ? 'name' : step.differentNames === 'manaValue' ? 'mana value' : step.differentNames) : '') + (limit ? ', with total ' + (limit.stat === 'manaValue' ? 'mana value ' : limit.stat + ' ') + limit.n + ' or less' : '') + '.' },
      default: { k: 'chooseObjects', objs: from.slice(0, keeps && !limit && !step.differentNames ? max : min) },
    }));
  }
  // Asked also when none of them fits: the player is looking at the cards (CR 701.20e), and the others are not told that none did (CR 400.2).
  if (!answers && n > 0 && from.length === 0 && (secret || (step.aside && lookingAt(run, seat)))) {
    return askFor(run, makePrompt(state, {
      seat, for: run.obj.id, title: 'choosing for an effect', private: true,
      body: { k: 'chooseObjects', from: [], min: 0, max: 0, text: (secret && !peeked ? 'No card in your hand can be chosen' + purpose(run, false) : 'You are looking at these cards. None of them can be chosen' + purpose(run, true)) + '.' },
      default: { k: 'chooseObjects', objs: [] },
    }));
  }
  let chosen = [...new Set(chosenOf(answers, 0))].filter((id) => from.includes(id));
  // (What a fix took away meanwhile is made up for, out of a swarm with no more than is missing.)
  if (chosen.length < min) chosen = step.differentNames ? [...chosen, ...from.filter((id) => !chosen.includes(id))] : refill(state, chosen, min, from, []);
  if (step.differentNames) { chosen = byName(chosen); for (const id of chosen) single(state, id); }
  if (limit && totalProblem(limit, limit.values, chosen) !== null) chosen = [];
  memo.them = [...lot, ...chosen.slice(0, answers || !step.upTo ? max : 0)];
  settleOrder(run, max, [memo.them]);
  notePicked(run, step);
  return 'next';
}

/** "Destroy one of them ... and put two +1/+1 counters on the other": which one was chosen, whatever becomes of it. */
function notePicked(run: Run, step: Extract<StepIR, { op: 'chooses' }>): void {
  if (step.among && JSON.stringify(run.memo.q).includes('"unpicked":true')) run.memo.picked = [...run.memo.them];
}

/**
 * "... from your hand on top of your library in any order" (CR 401.4): what is chosen goes there one card after
 * the other, so the question says which will be where. Nothing for one card, or for anything else that follows.
 */
function inOrder(run: Run, n: number): string {
  const next = run.memo.q[1];
  if (n < 2 || next?.op !== 'move' || next.what.t !== 'it' || next.to !== 'library' || (next.pos !== 'top' && next.pos !== 'bottom')) return '';
  return ' to put on ' + (next.pos === 'top' ? 'top' : 'the bottom') + ' of your library, one after the other: the last one you choose will be the ' + next.pos + ' card';
}

/** The order in which they were chosen is the one in which they will lie: nobody is asked again (effects/tuck.ts). */
function settleOrder(run: Run, n: number, lists: readonly ObjId[][]): void {
  if (inOrder(run, n) === '') return;
  const next = run.memo.q[1];
  run.memo.tuck = lists.flatMap((ids) => (next?.op === 'move' && next.pos === 'top' ? [...ids].reverse() : ids));
}

/**
 * "Each player may put a land card from their hand onto the battlefield" (CR 101.4a): what is chosen is
 * hidden, so everybody is asked at the same time and in private, and sees nobody else's choice. Only when
 * all have answered are the cards "it" for the instruction that follows, which moves them all at once.
 */
function chooseFromHands(run: Run, step: Extract<StepIR, { op: 'chooses' }>, seats: readonly Seat[], n: number, answers: Answer[] | null): Out {
  const { state, lib, memo } = run;
  const { zone: _z, controller: _c, ...said } = step.filter;
  // "A card from their hand or a permanent they control": what they control besides.
  const board = (seat: Seat): ObjId[] => (step.orBoard ? allChars(state, lib, 'battlefield').filter((d) => d.controller === seat).map((d) => d.id) : []);
  const options = (seat: Seat): ObjId[] => [...allChars(state, lib, 'hand')
    .filter((d) => d.owner === seat && matchBody(state, { ...said, controller: 'any' }, d, seat, run.self, filterEnv(run))).map((d) => d.id), ...board(seat)];
  if (!answers) {
    // Someone with nothing that fits is asked all the same when others can see that they were not (CR 101.4a: nothing is given away):
    // their prompt offers no card. A player who must choose and holds nothing else has nothing to decide.
    const any = Object.keys(said).length === 0;
    const asked = seats.filter((seat) => { const held = zoneList(state, 'hand', seat).length + board(seat).length; return held > 0 && n > 0 && !(any && !step.upTo && held <= n); });
    memo.scr = asked;
    if (asked.length > 0) {
      return askFor(run, asked.map((seat) => {
        const from = options(seat);
        const max = Math.min(n, from.length);
        return makePrompt(state, {
          seat, for: run.obj.id, title: step.orBoard ? 'choosing a card or a permanent' : 'choosing from their hand', private: true,
          body: { k: 'chooseObjects', from, min: step.upTo ? 0 : max, max, ...(step.whole && max > 1 ? { allOrNone: true as const } : {}), text: from.length === 0 ? 'You hold no card to choose.' : 'Choose ' + (step.whole && max > 1 ? '' : step.upTo ? 'up to ' : '') + (max === 1 ? 'one of these' : max + ' of these') + (step.whole && max > 1 ? ' or none' : '') + (inOrder(run, max) || purpose(run, max > 1, from, seat)) + '.' },
          default: { k: 'chooseObjects', objs: step.upTo ? [] : from.slice(0, max) },
        });
      }), 'parallel');
    }
  }
  const asked = Array.isArray(memo.scr) ? (memo.scr as Seat[]) : [];
  const each = seats.map((seat) => {
    const k = asked.indexOf(seat);
    const from = options(seat);
    const min = step.upTo ? 0 : Math.min(n, from.length);
    let chosen = (k < 0 ? [] : [...new Set(chosenOf(answers, k))]).filter((id) => from.includes(id)).slice(0, n);
    if (chosen.length < min) chosen = [...chosen, ...from.filter((id) => !chosen.includes(id))].slice(0, min);
    return chosen;
  });
  memo.them = each.flat();
  settleOrder(run, n, each);
  return 'next';
}

/**
 * "Each player returns a creature they control ..." (CR 101.4): the players choose one after the
 * other, in turn order starting with the active player, each seeing what was chosen before them
 * (CR 101.4b: the battlefield hides nothing); everything chosen is "it" for the instruction that
 * follows, which happens to all of it at once. With upTo a player may choose fewer, or none.
 */
function groupChooses(run: Run, step: Extract<StepIR, { op: 'chooses' }>, n: number, answers: Answer[] | null): Out {
  const { state, lib, memo } = run;
  const seats = players(run, step.who, step.whoRef);
  if (step.filter.zone === 'hand') return chooseFromHands(run, step, seats, n, answers);
  // lot: what the player who is asked has chosen already, the part of a swarm nobody is asked about (swarm.ts).
  const held = memo.scr as { picked: ObjId[][]; lot: ObjId[]; lotOf?: number } | null;
  const picked: ObjId[][] = answers ? (held?.picked ?? []).map((x) => [...x]) : [];
  const size = (ids: readonly ObjId[]): number => tally(ids.map((id) => getObject(state, id)));
  // "A card from each graveyard": of a graveyard, the cards that lie there (CR 404.2).
  const yard = step.filter.zone === 'graveyard';
  const among = step.among === true;
  // "For each opponent, choose a land card that player owns exiled this way": out of the cards just exiled.
  const theirs = (seat: Seat, f: ObjectFilter): Derived[] => among ? memo.them.filter((id) => findObject(state, id) !== undefined).map((id) => chars(state, lib, id))
    .filter((d) => d.owner === seat && matchBody(state, { ...f, controller: 'any' }, d, seat, run.self, filterEnv(run))) : allChars(state, lib, yard ? 'graveyard' : 'battlefield')
    .filter((d) => (yard ? d.owner : d.controller) === seat && matchesObjectFilter(state, { ...f, controller: 'any' }, d, seat, run.self, filterEnv(run)));
  const options = (seat: Seat): ObjId[] => { const all = theirs(seat, step.filter); return ofGreatest(all, step.greatest, step.greatestOf ? theirs(seat, step.greatestOf) : all).map((d) => d.id); };
  // "Any number of creatures they control with total power 4 or less" (CR 608.2d): each player's own total.
  const most = step.atMost ? quantity(run, step.atMost.n) : null;
  if (step.atMost && most === null) { memo.them = []; return MANUAL('Choose within the total the card says (the engine could not work it out).'); }
  const limitOf = (from: readonly ObjId[]): { stat: TotalStat; n: number; values: Record<ObjId, number> } | null => (step.atMost && most !== null ? { stat: step.atMost.stat, n: most, values: statsOf(run, from, step.atMost.stat) } : null);
  /** As many as fit, the smallest first: what is chosen for a player who does not answer, so that nothing more is lost than must be. */
  const fitting = (from: readonly ObjId[], limit: NonNullable<ReturnType<typeof limitOf>>): ObjId[] => {
    const out: ObjId[] = [];
    for (const id of [...from].sort((a, b) => (limit.values[a] ?? 0) - (limit.values[b] ?? 0))) if (totalProblem(limit, limit.values, [...out, id]) === null) out.push(id);
    return out;
  };
  if (answers) {
    const seat = seats[picked.length];
    const all = seat === undefined ? [] : options(seat);
    const lot = refill(state, held?.lot ?? [], held?.lotOf ?? 0, all, chosenOf(answers, 0));
    const from = all.filter((id) => !lot.includes(id));
    const asked = n - size(lot);
    const least = step.upTo ? 0 : Math.min(asked, size(from));
    let chosen = [...new Set(chosenOf(answers, 0))].filter((id) => from.includes(id)).slice(0, asked);
    if (chosen.length < least) chosen = refill(state, chosen, least, from, []);
    const limit = limitOf(from);
    if (limit && totalProblem(limit, limit.values, chosen) !== null) chosen = fitting(from, limit);
    picked.push([...lot, ...chosen]);
  }
  for (;;) {
    const seat = seats[picked.length];
    if (seat === undefined) break;
    // One out of a swarm is one permanent chosen, not all of it (swarm.ts). An answer that names one takes it out itself.
    const all = options(seat);
    // Nothing to decide: nothing fits, or everything that fits must be chosen (CR 609.3).
    if (n <= 0 || all.length === 0 || (!step.upTo && size(all) <= n)) { picked.push(n <= 0 ? [] : all); continue; }
    let lot: ObjId[] = [];
    if (step.upTo && !yard && !among) loosenShared(state, [all], shownOf(n));
    else if (!yard && !among && !step.random) lot = readyToChoose(state, all, n);
    const from = options(seat).filter((id) => !lot.includes(id));
    const asked = n - size(lot);
    if (step.random) {
      picked.push([...lot, ...drawAtRandom(run, from, asked)]);
      continue;
    }
    memo.scr = { picked, lot, lotOf: size(lot) };
    const max = Math.min(asked, from.length);
    const limit = limitOf(from);
    // "... and sacrifices the rest": the question says that it is about what stays.
    const kept = memo.q.some((s) => s.op === 'playerSacrifices' && s.rest === true) ? ' to keep' : purpose(run, asked > 1, from, step.by === 'you' ? run.you : seat);
    return askFor(run, makePrompt(state, {
      seat: step.by === 'you' ? run.you : seat, for: run.obj.id, title: kept === ' to keep' ? 'choosing what is kept' : 'choosing for an effect',
      body: { k: 'chooseObjects', from, min: step.upTo ? 0 : max, max, ...(limit ? { atMost: limit } : {}),
        text: limit ? 'Choose any number of these with total ' + (limit.stat === 'manaValue' ? 'mana value' : limit.stat) + ' ' + limit.n + ' or less' + kept + '.' : 'Choose ' + (step.upTo ? 'up to ' : '') + (asked === 1 ? 'one of these' : asked + ' of these') + kept + '.' },
      default: { k: 'chooseObjects', objs: limit ? fitting(from, limit) : step.upTo && kept !== ' to keep' ? [] : from.slice(0, max) },
    }));
  }
  memo.them = picked.flat();
  return 'next';
}

/**
 * One permanent of each kind for each of those players (CR 101.4): asked of one player after the
 * other in turn order, all kinds of a player together; everything chosen is "it" for what follows.
 */
function choosesOfEachKind(run: Run, step: Extract<StepIR, { op: 'chooses' }>, kinds: readonly CardType[], answers: Answer[] | null): Out {
  const { state, lib, memo } = run;
  const seats = players(run, step.who, step.whoRef);
  const done = Array.isArray(memo.scr) ? (memo.scr as ObjId[][]).map((x) => [...x]) : [];
  /** What fits each kind for this player; kinds nobody has are left out (CR 609.3). */
  const offers = (seat: Seat): { kind: CardType; from: ObjId[] }[] => {
    const all = allChars(state, lib, 'battlefield').filter((d) => d.controller === seat && matchesObjectFilter(state, { ...step.filter, controller: 'any' }, d, seat, run.self, filterEnv(run)));
    return kinds.map((kind) => ({ kind, from: all.filter((d) => d.types.includes(kind)).map((d) => d.id) })).filter((x) => x.from.length > 0);
  };
  if (answers) {
    const seat = seats[done.length];
    const open = seat === undefined ? [] : offers(seat);
    const asked = open.filter((x) => x.from.length > 1);
    done.push(open.map((x) => {
      const chosen = x.from.length > 1 ? chosenOf(answers, asked.indexOf(x))[0] : undefined;
      const one = chosen !== undefined && x.from.includes(chosen) ? chosen : x.from[0] as ObjId;
      single(state, one);
      return one;
    }));
  }
  for (;;) {
    const seat = seats[done.length];
    if (seat === undefined) break;
    // One of a swarm is kept, not all of it (swarm.ts).
    loosen(state, offers(seat).flatMap((x) => x.from), 1);
    const open = offers(seat);
    const asked = open.filter((x) => x.from.length > 1);
    if (asked.length === 0) { done.push(open.map((x) => x.from[0] as ObjId)); continue; }
    memo.scr = done;
    const asks = step.by === 'you' ? run.you : seat;
    return askFor(run, asked.map((x) => makePrompt(state, {
      seat: asks, for: run.obj.id, title: 'choosing what is kept',
      body: { k: 'chooseObjects', from: x.from, min: 1, max: 1, text: 'Choose one ' + x.kind + (asks === seat ? ' you control' : ' player ' + (seat + 1) + ' controls') + '.' },
      default: { k: 'chooseObjects', objs: x.from.slice(0, 1) },
    })));
  }
  memo.them = [...new Set(done.flat())];
  return 'next';
}

/** One of each name, the first of each, in order. Each name is asked for once: working it out goes through the layers. */
export function firstOfEachName(ids: readonly ObjId[], nameOf: (id: ObjId) => string): ObjId[] {
  const seen = new Set<string>();
  return ids.filter((id) => {
    const name = nameOf(id);
    if (seen.has(name)) return false;
    seen.add(name);
    return true;
  });
}
