// Later times and other zones (CR 603.7, 113.6, 400.7): a permanent that comes back "at the
// beginning of its controller's next end step", "until end of turn, whenever ...", and a card that
// returns itself "from your graveyard", which is where such an ability works from.
import type { CostIR, EffectIR, PlayerRef, StepIR, TriggerIR } from '../../ir.js';
import type { Step, ZoneName } from '../../state.js';
import type { P } from './kit.js';
import { alt, lit, map, opt, punct, seq, word } from './kit.js';
import { itRef } from './target.js';
import { trigger } from './trigger.js';
import { arrive, how } from './zoneMove.js';

type Steps = StepIR[];
type Move = Extract<StepIR, { op: 'move' }>;

const stepWord: P<Step> = alt(map(lit('end step'), () => 'end' as const), map(word('upkeep'), () => 'upkeep' as const));

/** A player named by a possessive, in words that leave no doubt who. */
const whoseNext: P<PlayerRef> = alt<P<PlayerRef>[]>(
  map(alt(lit("that player's"), lit("that opponent's")), () => 'thatPlayer' as const),
  map(alt(lit("its controller's"), lit("that creature's controller's"), lit("that permanent's controller's")), () => 'controllerOfIt' as const),
  map(alt(lit("its owner's"), lit("that creature's owner's"), lit("that card's owner's")), () => 'ownerOfIt' as const),
);

/**
 * "at the beginning of that player's next end step", "... its controller's next upkeep" (CR 603.7):
 * a moment of one player's turn; the instruction that makes the delayed trigger works out whose (TriggerIR of).
 */
export const laterDelayedWhen: P<TriggerIR> = map(seq(lit('at the beginning of'), whoseNext, word('next'), stepWord), ([, of, , step]) => ({ ev: 'step' as const, step, of }));

/** "their", after a permanent was exiled: the player who controlled it. */
const theirs = alt(word('their'), lit("that player's"), lit("that opponent's"), lit("its controller's"));
const underTheirs = seq(word('under'), theirs, word('control'));
const whenTheirs: P<Step> = map(seq(lit('at the beginning of'), theirs, word('next'), stepWord), ([, , , step]) => step);

const comeBack = (step: Step, tapped: boolean, may: boolean): Steps => {
  const move: Move = { op: 'move', what: { t: 'it' }, to: 'battlefield', ...(tapped ? { tapped: true as const } : {}), under: 'thatPlayer' };
  const body: EffectIR = { steps: may ? [{ op: 'may', who: 'thatPlayer', body: { steps: [move] } }] : [move] };
  return [{ op: 'delayed', when: { ev: 'step', step, of: 'controllerOfIt' }, body }];
};

/**
 * After "Exile target creature.": "Return it to the battlefield under that opponent's control at
 * the beginning of their next end step." and "Its controller may return it to the battlefield
 * under their control at the beginning of their next end step." (CR 603.7, 610.3). The player is
 * the one who controlled the permanent as it left (CR 608.2h), and "that player" in the body.
 */
export const comesBackLater: P<Steps> = alt<P<Steps>[]>(
  map(seq(word('return'), itRef, lit('to the battlefield'), opt(word('tapped')), underTheirs, opt(word('tapped')), whenTheirs), ([, , , t1, , t2, step]) =>
    (t1 && t2 ? null : comeBack(step, t1 !== undefined || t2 !== undefined, false))),
  map(seq(alt(lit('its controller'), lit('that player'), lit('that opponent'), lit("that creature's controller"), word('they')), word('may'), word('return'), itRef,
    lit('to the battlefield'), opt(word('tapped')), underTheirs, opt(word('tapped')), whenTheirs), ([, , , , , t1, , t2, step]) =>
    (t1 && t2 ? null : comeBack(step, t1 !== undefined || t2 !== undefined, true))),
  // "... under its owner's control at the beginning of that player's next end step": the owner's step.
  map(seq(word('return'), itRef, lit('to the battlefield'), opt(word('tapped')), lit("under its owner's control"), lit("at the beginning of that player's next"), stepWord), ([, , , tapped, , , step]): Steps =>
    [{ op: 'delayed', when: { ev: 'step', step, of: 'ownerOfIt' }, body: { steps: [{ op: 'move', what: { t: 'it' }, to: 'battlefield', ...(tapped ? { tapped: true as const } : {}), under: 'owner' }] } }]),
);

/** The same with the moment first: "At the beginning of its controller's next end step, that player may return it to the battlefield under their control." */
export const comesBackThen: P<Steps> = map(seq(whenTheirs, punct(','), alt(lit('that player'), lit('that opponent'), word('they')), word('may'), word('return'), itRef,
  lit('to the battlefield'), opt(word('tapped')), underTheirs), ([step, , , , , , , tapped]) => comeBack(step, tapped !== undefined, true));

/** Whether "it" after this instruction is one permanent that was just exiled, so "its controller" is one player. */
export function exiledOne(last: StepIR | undefined): boolean {
  return last !== undefined && last.op === 'exile' && last.what.t === 'target' && last.what.req.max === 1 && last.what.req.what === 'object'
    && (last.what.req.filter?.zone ?? 'battlefield') === 'battlefield';
}

/** "Until your next turn, whenever a creature attacks you, ...": every time until then (CR 603.7b). */
export const untilNextWhenever: P<TriggerIR> = map(seq(lit('until your next turn'), punct(','), trigger), ([, , when]) => when);
/** The same, with the whole of that turn. */
export const untilNextTurnWhenever: P<TriggerIR> = map(seq(lit('until the end of your next turn'), punct(','), trigger), ([, , when]) => when);

/** "Until end of turn, whenever a player casts a spell, ...": a delayed trigger that lasts the turn (CR 603.7b). */
export const untilEotWhenever: P<TriggerIR> = map(seq(alt(lit('until end of turn'), lit('this turn')), punct(','), trigger), ([, , when]) => when);

const fromGraveyard = (m: Move): Steps => [{ ...m, from: 'graveyard' as ZoneName }];
const SELF = { t: 'self' as const };

/**
 * "Return ~ from your graveyard to the battlefield tapped", "... to your hand" (CR 400.7): the card
 * itself, and only while it is in the graveyard (StepIR move from).
 */
export const laterClauses: P<Steps>[] = [
  map(seq(word('return'), lit('~'), lit('from your graveyard'), lit('to the battlefield'), how), ([, , , , h]) => fromGraveyard(arrive(SELF, h))),
  map(seq(word('return'), lit('~'), lit('to the battlefield'), how, lit('from your graveyard')), ([, , , h]) => fromGraveyard(arrive(SELF, h))),
  map(seq(word('put'), lit('~'), lit('from your graveyard'), lit('onto the battlefield'), how), ([, , , , h]) => fromGraveyard(arrive(SELF, h))),
  map(seq(lit('put ~ from your graveyard'), alt(map(lit('on top of your library'), () => 'top' as const), map(lit('on the bottom of your library'), () => 'bottom' as const), map(seq(lit('into your library'), word('second', 'third'), lit('from the top')), ([, n]) => (n === 'second' ? 1 : 2)))), ([, pos]) => fromGraveyard({ op: 'move', what: SELF, to: 'library', pos })),
  map(lit('exile ~ from your graveyard'), () => fromGraveyard({ op: 'move', what: SELF, to: 'exile' })),
  map(seq(word('return'), lit('~'), lit('from your graveyard'), alt(lit('to your hand'), lit("to its owner's hand"))), () => fromGraveyard({ op: 'move', what: SELF, to: 'hand' })),
];

function asIt(e: EffectIR): EffectIR {
  return { ...e, steps: e.steps.map((s): StepIR => {
    switch (s.op) {
      case 'castNow': return s.what.t === 'self' ? { ...s, what: { t: 'bound', name: 'it' } } : s;
      case 'move': return s.from === 'graveyard' && s.what.t === 'self' ? { ...s, what: { t: 'bound', name: 'it' } } : s;
      case 'may': return { ...s, body: asIt(s.body), ...(s.ifYouDo ? { ifYouDo: asIt(s.ifYouDo) } : {}) };
      case 'pay': return { ...s, ...(s.then ? { then: asIt(s.then) } : {}), ...(s.otherwise ? { otherwise: asIt(s.otherwise) } : {}) };
      case 'if': return { ...s, then: asIt(s.then), ...(s.otherwise ? { otherwise: asIt(s.otherwise) } : {}) };
      default: return s;
    }
  }) };
}

/** Whether an effect moves the card itself out of the graveyard, at any depth an instruction of its own can sit. */
function returnsItself(e: EffectIR | undefined): boolean {
  if (!e) return false;
  return e.steps.some((s) => {
    switch (s.op) {
      case 'move': return s.from === 'graveyard' && s.what.t === 'self';
      case 'castNow': return s.what.t === 'self';
      case 'may': return returnsItself(s.body) || returnsItself(s.ifYouDo);
      case 'pay': case 'if': return returnsItself(s.then) || returnsItself(s.otherwise);
      // "Return this card from your graveyard to the battlefield at the beginning of the next end step."
      case 'delayed': return returnsItself(s.body);
      default: return false;
    }
  });
}

/** Whether an effect moves the card itself out of exile, also where that is offered ("you may put ~ from exile onto the battlefield") or hangs on something. */
function leavesExile(e: EffectIR | undefined): boolean {
  return e?.steps.some((s) => {
    switch (s.op) {
      case 'move': return s.from === 'exile' && s.what.t === 'self';
      case 'may': return leavesExile(s.body) || leavesExile(s.ifYouDo);
      case 'pay': case 'if': return leavesExile(s.then) || leavesExile(s.otherwise);
      default: return false;
    }
  }) ?? false;
}

/**
 * An ability that returns its own card from the graveyard works from there (CR 113.6): an activated
 * one always, a triggered one when its event is not about the card itself ("When ~ dies" is seen
 * from the battlefield, CR 603.10a). Anything else is left as it is.
 */
export function inferZone<T extends { kind: string }>(body: T): T {
  const b = body as unknown as { kind: string; zone?: ZoneName; effect?: EffectIR; when?: TriggerIR; cost?: CostIR };
  // "Exile ~ from your graveyard:" is paid from there, so the ability works from there (CR 113.6m).
  const paidFrom = b.cost?.parts.find((p) => p.k === 'exile' && p.from !== undefined);
  if (b.kind === 'activated' && b.zone === undefined && paidFrom?.k === 'exile') return b.cost?.tap || b.cost?.untap ? body : { ...body, zone: paidFrom.from };
  // "Put this card from exile onto the battlefield tapped": as said, it works from there (CR 113.6m).
  if (b.kind === 'activated' && b.zone === undefined && !b.cost?.tap && !b.cost?.untap && leavesExile(b.effect)) return { ...body, zone: 'exile' };
  if (b.zone !== undefined || !returnsItself(b.effect)) return body;
  if (b.kind === 'activated') return b.cost?.tap || b.cost?.untap ? body : { ...body, zone: 'graveyard' };
  if (b.kind !== 'triggered' || !b.when) return body;
  const about = (w: TriggerIR): boolean => w.filter?.nameIsSelf === true || w.subject === 'attached' || w.ev === 'chapter';
  if (![b.when, ...(b.when.or ?? [])].some(about)) return { ...body, zone: 'graveyard' };
  // "When ~ dies, ... exile ~ from your graveyard": the card it has become there, which the event calls "it" (CR 400.7d).
  // (When what it was attached to dies, "it" is that: the card itself is found as the ability resolves.)
  return b.when.ev === 'dies' && !b.when.or && b.when.subject !== 'attached' && b.effect ? { ...body, effect: asIt(b.effect) } : body;
}
