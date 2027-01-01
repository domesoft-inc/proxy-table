// Linked abilities in words (CR 607, 610.3): an exile "until ~ leaves the battlefield" or "for as
// long as ~ remains on the battlefield", cards "exiled with ~", "the exiled card", "the chosen
// creature", and an exile "face down" (CR 406.3). What these link to is settled for the whole card
// in text/links.ts: the words are only read here.
//
// The words (the suffix, the references, the subject) depend on the kit alone, so filter.ts,
// target.ts and trigger.ts can hook them in; the clauses are built from those files by linkClauses,
// which effect.ts calls.
import type { Comparison, ObjectFilter, Ref, StepIR } from '../../ir.js';
import type { P } from './kit.js';
import { alt, lit, map, opt, seq, word } from './kit.js';
import { counterKind } from './counterWords.js';

type Steps = StepIR[];
type Move = Extract<StepIR, { op: 'move' }>;

const withIt = alt(lit('exiled with ~'), lit('exiled with it'), lit('exiled by ~'));

/** A suffix of a description: "creature card exiled with ~" (filter.ts). */
export const linkedSuffix: P<Partial<ObjectFilter>> = map(seq(opt(lit('you own')), withIt), ([own]): Partial<ObjectFilter> => ({ zone: 'exile', linkedTo: 'exiled', ...(own === undefined ? {} : { owner: 'you' as const }) }));

/** The same of the cards used to craft it (CR 702.167c), as sameWords.ts writes them. */
export const craftedSuffix: P<Partial<ObjectFilter>> = map(lit('used to craft ~'), (): Partial<ObjectFilter> => ({ zone: 'exile', linkedTo: 'crafted' }));

/** "the exiled card", "the exiled creatures", "the chosen creature": what a linked ability of the same card exiled or chose (target.ts objectRef). */
export const linkedRef: P<Ref> = alt<P<Ref>[]>(
  // "The Borg assimilated with ~" (CR 701.72c; keywordsMore.ts assimilate).
  map(lit('the borg assimilated with ~'), (): Ref => ({ t: 'linked', key: 'chosen' })),
  map(lit('the card used to craft ~'), (): Ref => ({ t: 'linked', key: 'crafted' })),
  map(seq(word('the'), word('exiled'), word('card', 'cards', 'creature', 'creatures', 'permanent', 'permanents')), (): Ref => ({ t: 'linked', key: 'exiled' })),
  map(seq(word('the'), word('chosen'), word('creature', 'permanent')), (): Ref => ({ t: 'linked', key: 'chosen' })),
);

/** "a creature card exiled with ~" as the one thing an instruction is about: the controller picks it (CR 608.2d; effects/pick.ts). */
export const oneExiled = (filterPhrase: P<{ f: ObjectFilter; plural: boolean }>): P<Ref> => map(seq(word('a', 'an'), filterPhrase), ([, f]): Ref | null => {
  if (f.plural || f.f.linkedTo !== 'exiled') return null;
  const { zone: _z, linkedTo: _l, ...only } = f.f;
  return { t: 'oneOf', of: { t: 'linked', key: 'exiled', ...(Object.keys(only).length > 0 ? { only } : {}) } };
});

/** "When the chosen creature dies": the subject of a trigger (trigger.ts). */
export const linkedSubject: P<ObjectFilter> = map(seq(word('the'), word('chosen'), word('creature', 'permanent')), (): ObjectFilter => ({ linkedTo: 'chosen' }));

/** "until ~ leaves the battlefield", "for as long as ~ remains on the battlefield" (CR 610.3). */
export const untilLeaves = alt(lit('until ~ leaves the battlefield'), lit('for as long as ~ remains on the battlefield'), lit('for as long as ~ is on the battlefield'));
const faceDown = lit('face down');

const mvX: P<Comparison> = alt<P<Comparison>[]>(
  map(lit('with mana value x or less'), (): Comparison => '<='),
  map(lit('with mana value x or greater'), (): Comparison => '>='),
  map(lit('with mana value x'), (): Comparison => '='),
);

/**
 * A mass exile that could take the source with it ("exile all creatures until ~ leaves") is not read: the author's meaning is the group's to say.
 * One with a bound ("with mana value 2 or less") says which it means; should the source fit after all, everything comes straight back (CR 610.3, effects/linked.ts).
 */
const mayTakeSource = (r: Ref): boolean => r.t === 'each' && !(r.filter.manaValue !== undefined || r.filter.power !== undefined || r.filter.other || r.filter.controller === 'opponent' || (r.filter.zone !== undefined && r.filter.zone !== 'battlefield'));

/** What linkClauses needs from the grammar files that this one must not import (they import it). */
export interface LinkTools {
  objectRef: P<Ref>;
  filterPhrase: P<{ f: ObjectFilter; plural: boolean }>;
  how: P<Pick<Move, 'tapped' | 'transformed' | 'attacking' | 'under' | 'counters'>>;
  /** grammar/library.ts: "a creature an opponent controls" as a choice made on resolution, and how many. */
  howMany: P<{ n: import('../../ir.js').Quantity; upTo?: true }>;
  chosen: (f: ObjectFilter, n: { n: import('../../ir.js').Quantity; upTo?: true }, zones: readonly string[]) => Extract<StepIR, { op: 'chooses' }> | null;
}

export function linkClauses(t: LinkTools): P<Steps>[] {
  const exileMore = (until: unknown, down: unknown): { until?: 'sourceLeaves'; faceDown?: true } =>
    ({ ...(until !== undefined ? { until: 'sourceLeaves' as const } : {}), ...(down !== undefined ? { faceDown: true as const } : {}) });
  return [
    // "... until target enchantment you control leaves the battlefield": another permanent is waited for.
    map(seq(word('exile'), t.objectRef, word('until'), t.objectRef, lit('leaves the battlefield')), ([, what, , holder]): Steps | null =>
      (holder.t !== 'target' || mayTakeSource(what) ? null : [{ op: 'exile', what, until: 'sourceLeaves', holder }])),
    map(seq(word('exile'), t.objectRef, lit('until an opponent becomes the monarch')), ([, what]): Steps => [{ op: 'exile', what, until: 'opponentMonarch' }]),
    // "exile target creature an opponent controls until ~ leaves the battlefield", "exile it face down".
    map(seq(word('exile'), t.objectRef, opt(faceDown), opt(untilLeaves)), ([, what, down, until]): Steps | null => {
      if (down === undefined && until === undefined) return null;
      if (until !== undefined && mayTakeSource(what)) return null;
      return [{ op: 'exile', what, ...exileMore(until, down) }];
    }),
    // "exile any number of other nonland permanents you control until ~ leaves the battlefield": the same, face up.
    map(seq(word('exile'), t.howMany, t.filterPhrase, untilLeaves), ([, n, f, until]): Steps | null => {
      const c = t.chosen(f.f, n, ['battlefield', 'graveyard', 'hand']);
      return c === null ? null : [c, { op: 'exile', what: { t: 'it' }, ...exileMore(until, undefined) }];
    }),
    // "exile a card from your hand face down": chosen as the effect resolves (CR 608.2d).
    map(seq(word('exile'), t.howMany, t.filterPhrase, faceDown, opt(untilLeaves)), ([, n, f, , until]): Steps | null => {
      const c = t.chosen(f.f, n, ['battlefield', 'graveyard', 'hand']);
      return c === null ? null : [c, { op: 'exile', what: { t: 'it' }, ...exileMore(until, true) }];
    }),
    // "choose an exiled card an opponent owns with a void counter on it": nobody controls a card in exile (CR 109.4), whose it is is its owner.
    map(seq(lit('choose an exiled card an opponent owns with a'), counterKind, lit('counter on it')), ([, kind]): Steps =>
      [{ op: 'chooses', who: 'you', filter: { controller: 'opponent', counters: { kind }, zone: 'exile' }, n: 1, any: true }]),
    // "choose a creature an opponent controls", on a card that speaks of "the chosen creature" (CR 607.2d).
    map(seq(opt(word('you')), word('choose'), t.howMany, t.filterPhrase), ([, , n, f], c): Steps | null => {
      if (!c.links?.chosen || n.n !== 1 || n.upTo || (f.f.zone !== undefined && f.f.zone !== 'battlefield')) return null;
      const made = t.chosen(f.f, n, ['battlefield']);
      return made === null ? null : [made, { op: 'link', what: { t: 'it' }, as: 'chosen' }];
    }),
    // "put a card exiled with ~ into its owner's graveyard" (CR 607.2a), one of them chosen the same way.
    map(seq(word('put'), word('a', 'an'), t.filterPhrase, opt(withIt), lit("into its owner's graveyard")), ([, , f, w]): Steps | null => {
      if (f.plural || (f.f.linkedTo !== 'exiled' && w === undefined)) return null;
      const { zone: _z, linkedTo: _l, ...only } = f.f;
      return [{ op: 'move', what: { t: 'linked', key: 'exiled', ...(Object.keys(only).length > 0 ? { only } : {}) }, to: 'graveyard', pick: { n: 1 } }];
    }),
    // "Put target card with mana value X exiled with ~ into its owner's graveyard."
    map(seq(word('put'), t.objectRef, lit("into its owner's graveyard")), ([, what]): Steps | null =>
      (what.t === 'target' && what.req.what === 'object' && what.req.filter?.linkedTo === 'exiled' && what.req.max === 1 ? [{ op: 'move', what, to: 'graveyard' }] : null)),
    // "put all cards exiled with ~ into their owners' graveyards", "put the cards exiled with ~ into their owner's hand".
    map(seq(word('put'), word('all', 'the'), t.filterPhrase, alt(lit("into their owner's"), lit("into their owners'")), word('graveyard', 'graveyards', 'hand', 'hands')), ([, , f, , to]): Steps | null => {
      if (!f.plural || f.f.linkedTo !== 'exiled') return null;
      const { zone: _z, linkedTo: _l, ...only } = f.f;
      const what: Ref = { t: 'linked', key: 'exiled', ...(Object.keys(only).length > 0 ? { only } : {}) };
      return [to.startsWith('hand') ? { op: 'returnToHand', what } : { op: 'move', what, to: 'graveyard' }];
    }),
    // "return a card exiled with it at random to its owner's hand".
    map(seq(word('return', 'put'), word('a', 'an'), t.filterPhrase, opt(withIt), opt(lit('at random')), alt(lit("to its owner's hand"), lit("into its owner's hand"))), ([, , f, w, random]): Steps | null => {
      if (f.plural || (f.f.linkedTo !== 'exiled' && w === undefined)) return null;
      const { zone: _z, linkedTo: _l, ...only } = f.f;
      return [{ op: 'move', what: { t: 'linked', key: 'exiled', ...(Object.keys(only).length > 0 ? { only } : {}) }, to: 'hand', pick: { n: 1, ...(random !== undefined ? { random: true as const } : {}) } }];
    }),
    // "put a creature card with mana value X or less exiled with ~ onto the battlefield": one of them,
    // chosen as the effect resolves (CR 608.2d), under your control unless it says otherwise (CR 110.2a).
    map(seq(word('put', 'return'), word('a', 'an'), t.filterPhrase, opt(mvX), opt(withIt), opt(lit('at random')), alt(lit('onto the battlefield'), lit('to the battlefield')), t.how), ([, , f, mv, w, random, , h]): Steps | null => {
      const key = f.f.linkedTo === 'crafted' ? 'crafted' as const : 'exiled' as const;
      if (f.plural || (f.f.linkedTo !== key && w === undefined)) return null;
      // (The description itself may have taken "with mana value X or less".)
      const { zone: _z, linkedTo: _l, manaValueX: x, ...only } = f.f;
      const mvx = mv ?? x;
      const what: Ref = { t: 'linked', key, ...(Object.keys(only).length > 0 ? { only } : {}), ...(mvx !== undefined ? { mvX: mvx } : {}) };
      return [{
        op: 'move', what, to: 'battlefield', ...(h.tapped ? { tapped: true as const } : {}), ...(h.transformed ? { transformed: true as const } : {}),
        under: h.under ?? 'you', ...(h.counters ? { counters: h.counters } : {}), ...(h.attacking ? { attacking: true as const } : {}), pick: { n: 1, ...(random !== undefined ? { random: true as const } : {}) },
      }];
    }),
  ];
}
