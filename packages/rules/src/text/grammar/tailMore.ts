// More instructions one to five cards print: what a player names and then turns up, a library looked into for its owner's graveyard, one card of a
// graveyard returned without a target or at random, what becomes snow, and what waits for the source to be gone, untapped or another player's.
import type { ObjectFilter, Ref, StepIR, TriggerIR } from '../../ir.js';
import { SAME_AIM } from '../../ir.js';
import type { P } from './kit.js';
import { alt, lazy, lit, map, number, opt, punct, seq, word } from './kit.js';
import { filterPhrase, sortFilter } from './filter.js';
import { duration } from './duration.js';
import { target } from './target.js';
import { arrive, how } from './zoneMove.js';

const IT: Ref = { t: 'it' };
const onePlayer: P<Ref> = alt(
  map(lit('target player'), (): Ref => ({ t: 'target', i: 0, req: { what: 'player', players: 'any', min: 1, max: 1, text: 'target player' } })),
  map(lit('target opponent'), (): Ref => ({ t: 'target', i: 0, req: { what: 'player', players: 'opponent', min: 1, max: 1, text: 'target opponent' } })),
);
const onePlayers: P<Ref> = alt(
  map(lit("target player's"), (): Ref => ({ t: 'target', i: 0, req: { what: 'player', players: 'any', min: 1, max: 1, text: 'target player' } })),
  map(lit("target opponent's"), (): Ref => ({ t: 'target', i: 0, req: { what: 'player', players: 'opponent', min: 1, max: 1, text: 'target opponent' } })),
);
const named = (of: Ref): 'targetPlayer' | 'targetOpponent' => (of.t === 'target' && of.req.players === 'opponent' ? 'targetOpponent' : 'targetPlayer');

/** "Target player chooses a card name, then reveals the top card of their library. If that card has the chosen name, that player puts it into their hand. Otherwise, ..." (CR 201.4, 608.2d). */
const namesAndReveals: P<StepIR[]> = map(seq(onePlayer, lit('chooses a card name'), punct(','), lit('then reveals the top card of their library'), punct('.'), lit('if that card has the chosen name'), punct(','), lit('that player puts it into their hand'), punct('.'),
  alt(seq(word('otherwise'), punct(',')), seq(lit("if it doesn't"), punct(','))), alt(word('they'), lit('the player'), lit('that player')), word('put', 'puts'), lit('it into their graveyard'),
  opt(map(seq(lit('and ~ deals'), number, lit('damage to them')), ([, n]) => n))), ([who, , , , , , , , , , , , , hurt]): StepIR[] => {
  const they = { op: 'eachDoes' as const, who: named(who), whoRef: { ...who, i: SAME_AIM } as Ref };
  return [{ op: 'aim', what: who }, { ...they, body: { steps: [{ op: 'chooseValue', of: 'cardName', who: 'thatPlayer' }, { op: 'look', who: 'thatPlayer', zone: 'library', n: 1, reveal: true },
    { op: 'if', cond: { c: 'is', what: IT, filter: { chosenName: true } }, then: { steps: [{ op: 'move', what: IT, to: 'hand' }] },
      otherwise: { steps: [{ op: 'move', what: IT, to: 'graveyard' }, ...(hurt === undefined ? [] : [{ op: 'damage' as const, n: hurt, to: { t: 'bound' as const, name: 'player' } }])] } }] } }];
});

/** "Look at the top three cards of target player's library. Put one back and the rest into that player's graveyard" (CR 701.20e). */
const oneStays: P<StepIR[]> = map(seq(lit('look at the top'), number, lit('cards of'), onePlayers, word('library'), punct('.'), lit('put one'), opt(lit('of them')), lit("back and the rest into that player's graveyard")), ([, n, , of]): StepIR[] =>
  [{ op: 'dig', who: 'you', n, take: 1, must: true, to: 'library', rest: 'graveyard', of }]);
/** "Target player reveals the top four cards of their library. You choose two of those cards and put them into that player's graveyard. Put the rest on top of their library in any order." */
const someGo: P<StepIR[]> = map(seq(onePlayer, lit('reveals the top'), number, lit('cards of their library'), punct('.'), lit('you choose'), number, lit("of those cards and put them into that player's graveyard"), punct('.'), lit('put the rest on top of their library in any order')), ([of, , n, , , , take]): StepIR[] =>
  [{ op: 'dig', who: 'you', n, take, must: true, to: 'graveyard', rest: 'top', order: true, reveal: true, of }]);

/** "Return a creature card from your graveyard to the battlefield with a +1/+1 counter on it": chosen as it is done, no target (CR 115.1, 608.2d). */
const oneBack: P<StepIR[]> = map(seq(word('return'), word('a', 'an'), filterPhrase, lit('to the battlefield'), how), ([, , f, , h]): StepIR[] | null =>
  (f.plural || f.f.zone !== 'graveyard' || f.f.controller !== 'you' || f.f.linkedTo ? null : [{ op: 'chooses', who: 'you', filter: f.f, n: 1, any: true }, arrive(IT, h)]));
/** "Choose a creature card at random from target opponent's graveyard. Put that card onto the battlefield under your control" (CR 608.2d). */
const oneAtRandom: P<StepIR[]> = map(seq(lit('choose a'), filterPhrase, lit('at random from'), onePlayers, word('graveyard'), punct('.'), lit('put that card onto the battlefield'), how), ([, f, , of, , , , h]): StepIR[] | null =>
  (f.plural || (f.f.zone !== undefined && f.f.zone !== 'battlefield') || f.f.controller !== undefined ? null
    : [{ op: 'aim', what: of }, { op: 'eachDoes', who: named(of), whoRef: { ...of, i: SAME_AIM } as Ref, body: { steps: [{ op: 'chooses', who: 'thatPlayer', filter: sortFilter({ ...f.f, zone: 'graveyard' }), n: 1, random: true }, arrive(IT, h)] } }]));

/** "If fewer than two cards were discarded this way, you draw cards equal to the difference" (CR 608.2h). */
const drawsRest: P<StepIR[]> = map(seq(lit('if fewer than'), number, lit('cards were discarded this way'), punct(','), lit('you draw cards equal to the difference')), ([, n]): StepIR[] => [{ op: 'draw', who: 'you', n: { minus: [n, { result: 'discarded' }] } }]);

/** "Target permanent becomes snow until end of turn", "... isn't snow ..." (CR 205.4). */
const snow: P<StepIR[]> = map(seq(lazy(() => target), alt(map(lit('becomes snow'), () => true), map(lit("isn't snow"), () => false)), duration), ([what, on, dur]): StepIR[] | null =>
  (what.t !== 'target' || what.req.what !== 'object' ? null : [{ op: 'become', what, mods: [{ layer: '4', modify: { k: on ? 'addTypes' : 'removeTypes', supertypes: ['snow'], types: [], subtypes: [] } }], dur }]));

/** "X target attacking creatures become blocked": each that is not (CR 509.1h). */
const allBlocked: P<StepIR[]> = map(seq(lazy(() => target), lit('become blocked')), ([what]): StepIR[] | null => (what.t !== 'target' || what.req.filter?.attacking !== true ? null : [{ op: 'becomeBlocked', what }]));

/** "That creature can't block this combat": over with the combat phase (CR 511.3). */
const noBlockNow: P<StepIR[]> = map(seq(alt<P<Ref>[]>(map(alt(lit('that creature'), word('it')), () => IT), lazy(() => target)), lit("can't block this combat")), ([what]): StepIR[] => [{ op: 'rule', what, rule: 'cantBlock', dur: 'untilEOT', thisCombat: true }]);

/** "... then exile that player's graveyard", after a card was taken out of it: its owner's (CR 404.2). */
const ownersYard: P<StepIR[]> = map(seq(lit('exile its'), lit("owner's graveyard")), (): StepIR[] => [{ op: 'eachDoes', who: 'ownerOfIt', body: { steps: [{ op: 'exile', what: { t: 'each', filter: { zone: 'graveyard', controller: 'thatPlayer' } } }] } }]);

/** "Exile all noncreature, nonland cards from that player's hand and graveyard", of a hand just shown: all at once. */
const handAndYard: P<StepIR[]> = map(seq(lit('exile all'), filterPhrase, lit("from that player's hand and graveyard")), ([, f]): StepIR[] | null => {
  const { zone, ...rest } = f.f;
  return !f.plural || (zone !== undefined && zone !== 'battlefield') || rest.controller !== undefined ? null
    : [{ op: 'exile', what: { t: 'each', filter: sortFilter({ ...rest, zone: 'hand', controller: 'thatPlayer' }) } }, { op: 'exile', what: { t: 'each', filter: sortFilter({ ...rest, zone: 'graveyard', controller: 'thatPlayer' }) } }];
});

/** Those that run over a full stop (effect.ts acrossSentences). */
export const moreAcross: P<StepIR[]> = alt<P<StepIR[]>[]>(namesAndReveals, oneStays, someGo, oneAtRandom);

export const tailMore: P<StepIR[]>[] = [oneBack, drawsRest, snow, allBlocked, noBlockNow, ownersYard, handAndYard];

// --- what waits for the source itself ---
const SELF: ObjectFilter = { nameIsSelf: true };
const goes: P<TriggerIR> = alt<P<TriggerIR>[]>(
  map(lit('~ leaves the battlefield'), (): TriggerIR => ({ ev: 'leaves', filter: SELF })),
  map(alt(lit('~ becomes untapped'), lit('becomes untapped')), (): TriggerIR => ({ ev: 'untapped', filter: SELF })),
  map(lit('you lose control of ~'), (): TriggerIR => ({ ev: 'losesControl', filter: SELF, whose: 'your' })),
);
/** "When ~ leaves the battlefield or becomes untapped, destroy that creature" after an instruction about one (CR 603.7a): "that creature" stays the one spoken of, not the source the event is about. */
export const whenSourceGoes: P<{ when: TriggerIR; turn: boolean }> = map(seq(word('when'), goes, opt(map(seq(word('or'), alt(goes, map(lit('leaves the battlefield'), (): TriggerIR => ({ ev: 'leaves', filter: SELF })))), ([, g]) => g)), opt(lit('this turn')), punct(',')), ([, a, b, turn]) => {
  // Who loses control of it also does as it leaves the battlefield (CR 400.7).
  const all = [a, ...(b ? [b] : [])];
  if (all.some((x) => x.ev === 'losesControl') && !all.some((x) => x.ev === 'leaves')) all.push({ ev: 'leaves', filter: SELF });
  const [first, ...rest] = all.map((x): TriggerIR => ({ ...x, keepsIt: true }));
  return { when: { ...(first as TriggerIR), ...(rest.length > 0 ? { or: rest } : {}) }, turn: turn !== undefined };
});
