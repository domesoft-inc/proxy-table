// Replacement effects in general (CR 614): "instead". Static abilities of permanents, and the
// effects a spell or ability makes for a while.
//
//  - a zone change: "If a creature you control would die, exile it instead", "Once each turn, if a
//    creature you control would die, instead return it to the battlefield tapped" (CR 614.1a, 614.6);
//  - tokens: "If one or more tokens would be created under your control, twice that many of those
//    tokens are created instead", "... those tokens plus an additional 1/1 white Soldier creature
//    token are created instead" (CR 111.1);
//  - counters: "If one or more +1/+1 counters would be put on a creature you control, that many
//    plus one +1/+1 counters are put on it instead" (CR 122.6); of any kind in replacementMore.ts;
//  - damage: "If a red source you control would deal damage to a permanent or player, it deals that
//    much damage plus 1 to that permanent or player instead", "double that damage" (CR 120);
//  - life and cards: "If you would gain life, you gain that much life plus 1 instead", "If you would
//    draw a card, draw two cards instead" (CR 119.9, 121.6);
//  - scry: "If you would scry, you lose 2 life instead";
//  - "If a triggered ability of a creature you control triggers, that ability triggers an
//    additional time" (CR 603.2d; not a replacement effect by the rules, but read here).
//
// Every wording is read whole or not at all. "You may ... instead" (but for untapping a permanent
// instead of drawing) and an "instead" with a target are not read: nobody but a spell or ability on the stack can target (CR 115.1).
import type { Duration, EventFilter, ObjectFilter, Quantity, ReplacementIR, ReplacementOutcome, Ref, StepIR } from '../../ir.js';
import type { P } from './kit.js';
import { ahead, alt, lazy, lit, map, number, opt, punct, seq, tok, word } from './kit.js';
import { duration } from './duration.js';
import { filterPhrase } from './filter.js';
import { objectRef } from './target.js';
import { condition } from './condition.js';
import { quantityPhrase } from './quantity.js';
import type { Changed, Recipient } from './damageInstead.js';
import { aSource, damageReplacements, dealsInstead, preventsAll, recipient } from './damageInstead.js';
import { predefinedList, tokenPhrase } from './token.js';
import { insteadDo, nextDraw, nextLoss } from './insteadDo.js';
import { moreFirst, moreReplacements, wouldEnter } from './replacementMore.js';
import { sweepPairs, sweepReplacements } from './replacementSweep.js';

type Rep = ReplacementIR;
const comma = opt(punct(','));

/** "a creature you control", "another Soldier": one object by description. */
const aThing: P<ObjectFilter> = alt<P<ObjectFilter>[]>(
  map(seq(word('another'), filterPhrase), ([, f]) => (f.plural ? null : { ...f.f, other: true as const })),
  map(seq(opt(word('a', 'an')), filterPhrase), ([, f]) => (f.plural ? null : f.f)),
);
const selfOr = (p: P<ObjectFilter>): P<ObjectFilter | 'self'> => alt<P<ObjectFilter | 'self'>[]>(map(lit('~'), () => 'self' as const), p);
const counterKind: P<string> = tok((tk) => (tk.k === 'pt' ? tk.p + '/' + tk.t : tk.k === 'word' && !['counter', 'counters'].includes(tk.w) && tk.n === undefined ? tk.w : null));
const ONCE = seq(lit('once each turn'), comma);

// --- a zone change ---------------------------------------------------------------------------

type Leaving = Extract<ReplacementOutcome, { k: 'moveInstead' | 'returnInstead' }>;
const goesInstead: P<Leaving> = alt<P<Leaving>[]>(
  map(seq(lit('exile it'), opt(seq(word('with'), alt(map(word('a', 'an'), () => 1), number), counterKind, word('counter', 'counters'), lit('on it')))), ([, c]): Leaving => ({ k: 'moveInstead', to: 'exile', ...(c ? { counters: { kind: c[2], n: c[1] } } : {}) })),
  map(seq(lit('return it to the battlefield'), opt(word('tapped')), opt(seq(word('with'), alt(map(word('a', 'an'), () => 1), number), counterKind, word('counter', 'counters'), lit('on it')))),
    ([, tapped, c]): Leaving => ({ k: 'returnInstead', ...(tapped ? { tapped: true as const } : {}), ...(c ? { counters: { kind: c[2], n: c[1] } } : {}) })),
);
/** "exile it instead" or "instead exile it". */
const insteadOf = <T>(p: P<T>): P<T> => alt<P<T>[]>(map(seq(word('instead'), p), ([, v]) => v), map(seq(p, word('instead')), ([v]) => v));

const wouldDie: P<Rep> = map(seq(opt(ONCE), word('if'), selfOr(aThing), lit('would die'), comma, insteadOf(goesInstead)), ([once, , what, , , apply]): Rep =>
  ({ event: 'zoneChange', match: { what, to: ['graveyard'] }, apply, ...(once ? { limit: 'oncePerTurn' as const } : {}) }));

/** "If a card would be put into an opponent's graveyard from anywhere, instead exile it with a void counter on it" (CR 614.1a, 614.6). */
const yardForExile: P<Rep> = map(seq(lit("if a card would be put into an opponent's graveyard from anywhere"), comma,
  alt(map(lit('exile it instead'), () => undefined), map(seq(lit('instead exile it'), opt(seq(word('with'), alt(map(word('a', 'an'), () => 1), number), counterKind, word('counter', 'counters'), lit('on it')))), ([, c]) => c))), ([, , c]): Rep =>
  ({ event: 'zoneChange', match: { anywhere: 'opponent', to: ['graveyard'] }, apply: { k: 'moveInstead', to: 'exile', ...(c ? { counters: { kind: c[2], n: c[1] } } : {}) } }));

/** "If ~ would leave the battlefield, exile it instead of putting it anywhere else" (CR 614.1a), as an ability it has or was given. */
const ownLeaves: P<Rep> = map(seq(lit('if ~ would leave the battlefield'), comma, lit('exile it instead of putting it anywhere else')), (): Rep =>
  ({ event: 'zoneChange', match: { what: 'self', from: ['battlefield'] }, apply: { k: 'moveInstead', to: 'exile' } }));

const fromAnywhere: P<Rep> = map(seq(lit('if a card or token would be put into a graveyard from anywhere'), comma, insteadOf(map(lit('exile it'), () => true))), (): Rep =>
  ({ event: 'zoneChange', match: { anywhere: 'any', to: ['graveyard'] }, apply: { k: 'moveInstead', to: 'exile' } }));

/** "If ~ would be put into a graveyard from anywhere, exile it instead", "If a card would be put into your graveyard from anywhere, exile that card instead". */
const ownFromAnywhere: P<Rep> = map(seq(word('if'), alt(
  map(lit('~ would be put into a graveyard from anywhere'), () => 'self' as const),
  map(lit('a card would be put into your graveyard from anywhere'), () => 'yours' as const),
  map(lit('a card or token would be put into your graveyard from anywhere'), () => 'yoursAll' as const),
), comma, insteadOf(alt(lit('exile it'), lit('exile that card')))), ([, anywhere]): Rep =>
  ({ event: 'zoneChange', match: { anywhere, to: ['graveyard'] }, apply: { k: 'moveInstead', to: 'exile' } }));

/** "If ~ would be put into a graveyard from anywhere, reveal ~ and shuffle it into its owner's library instead" (CR 614.1a, 701.24). */
const ownIntoLibrary: P<Rep> = map(seq(lit('if ~ would be put into a graveyard from anywhere'), comma, insteadOf(alt(lit("reveal ~ and shuffle it into its owner's library"), lit("shuffle it into its owner's library")))), (): Rep =>
  ({ event: 'zoneChange', match: { anywhere: 'self', to: ['graveyard'] }, apply: { k: 'moveInstead', to: 'library', shuffle: true } }));

/** "... instead exile it and you gain 2 life": the life comes with the replaced move (CR 614.6). */
const diesForLife: P<Rep> = map(seq(word('if'), aThing, lit('would die'), comma, lit('instead exile it and you gain'), number, word('life')), ([, what, , , , n]): Rep =>
  ({ event: 'zoneChange', match: { what, to: ['graveyard'] }, apply: { k: 'moveInstead', to: 'exile', life: n } }));

/** "If a nontoken creature an opponent controls would die, instead exile that card and create a 2/2 black Zombie creature token." */
const diesForToken: P<Rep> = map(seq(word('if'), aThing, lit('would die'), comma, lit('instead exile that card and create'), tokenPhrase), ([, what, , , , r]): Rep | null =>
  // (A token of a name alone, "a Lucky Coin token", is looked up as an effect makes it; nothing can be asked or looked up in the middle of a move.)
  (r.tapped || r.attacking || r.attachTo || r.spec.copyOf || r.n !== 1 || r.spec.types.length === 0 ? null : { event: 'zoneChange', match: { what, to: ['graveyard'] }, apply: { k: 'moveInstead', to: 'exile', token: r.spec } }));

// --- tokens ----------------------------------------------------------------------------------

/** "tokens", "creature tokens": which tokens the effect speaks of. */
const whichTokens: P<ObjectFilter | undefined> = alt<P<ObjectFilter | undefined>[]>(
  map(word('tokens'), () => undefined),
  map(filterPhrase, (f) => (f.plural && f.f.token === true ? f.f : null)),
);
/** A token phrase after "an additional": read as the phrase without that word. */
const additionalToken: P<{ token: Extract<ReplacementOutcome, { k: 'also' }>['token']; n: Extract<ReplacementOutcome, { k: 'also' }>['n'] }> = (t, i, c) => {
  const a = t[i];
  const b = t[i + 1];
  const said = a && a.k === 'word' && (a.w === 'a' || a.w === 'an') && b && b.k === 'word' && b.w === 'additional';
  const toks = said ? [...t.slice(0, i + 1), ...t.slice(i + 2)] : t;
  const r = tokenPhrase(toks, i, c);
  if (!r || r.v.tapped || r.v.attacking || r.v.attachTo || r.v.spec.copyOf) return null;
  return { v: { token: r.v.spec, n: r.v.n }, i: r.i + (said ? 1 : 0) };
};
const tokensInstead: P<ReplacementOutcome> = alt<P<ReplacementOutcome>[]>(
  map(alt(lit('twice that many of those tokens are created instead'), lit('twice that many tokens are created instead'), lit('create twice that many of those tokens instead'), lit('create twice that many tokens instead'),
    lit('it creates twice that many of those tokens instead')), (): ReplacementOutcome => ({ k: 'change', by: 0, times: 2 })),
  map(seq(opt(word('create')), lit('those tokens plus'), additionalToken, opt(lit('are created')), word('instead')), ([, , more]): ReplacementOutcome => ({ k: 'also', token: more.token, n: more.n })),
);
const tokensCreated: P<Rep> = alt<P<Rep>[]>(
  map(seq(lit('if one or more'), whichTokens, lit('would be created under your control'), comma, tokenPhrase, lit('are created instead')), ([, what, , , r]): Rep | null =>
    (r.tapped || r.attacking || r.attachTo || r.spec.copyOf || !(typeof r.n === 'object' && 'bound' in r.n && r.n.bound === 'amount') ? null : { event: 'token', match: { player: 'you', ...(what ? { what } : {}) }, apply: { k: 'otherTokens', tokens: [r.spec] } })),
  map(seq(lit('if you would create'), predefinedList, comma, lit('instead create one of each')), ([, specs]): Rep =>
    ({ event: 'token', match: { player: 'you', what: { token: true, subtypes: specs.flatMap((s) => s.subtypes) } }, apply: { k: 'otherTokens', tokens: specs } })),
  map(seq(lit('if one or more'), whichTokens, lit('would be created under your control'), comma, tokensInstead), ([, what, , , apply]): Rep =>
    ({ event: 'token', match: { player: 'you', ...(what ? { what } : {}) }, apply })),
  map(seq(lit('if one or more'), whichTokens, lit('would be created'), comma, tokensInstead), ([, what, , , apply]): Rep =>
    ({ event: 'token', match: { player: 'eachPlayer', ...(what ? { what } : {}) }, apply })),
  map(seq(lit('if an effect would create one or more'), whichTokens, lit('under your control'), comma, tokensInstead), ([, what, , , apply]): Rep =>
    ({ event: 'token', match: { player: 'you', ...(what ? { what } : {}) }, apply })),
);

// --- counters --------------------------------------------------------------------------------

const more: P<{ by: number; times: number }> = alt<P<{ by: number; times: number }>[]>(
  map(lit('twice that many'), () => ({ by: 0, times: 2 })),
  map(seq(lit('that many plus'), number), ([, n]) => ({ by: n, times: 1 })),
);
const countersPut: P<Rep> = map(
  seq(lit('if one or more'), counterKind, lit('counters would be put on'), selfOr(aThing), comma, more, counterKind, lit('counters are put on'),
    alt(word('it'), lit('that creature'), lit('that permanent'), lit('~')), word('instead')),
  ([, kind, , what, , m, kind2]): Rep | null => (kind !== kind2 ? null : { event: 'counters', match: { what, counter: kind }, apply: { k: 'change', by: m.by, ...(m.times !== 1 ? { times: m.times } : {}) } }));

/** "If an effect would put one or more counters on a permanent you control, it puts twice that many of those counters on that permanent instead." Any kind; costs and turn-based actions are no effect (CR 614.1a, 122.6). */
const anyCountersPut: P<Rep> = map(
  seq(lit('if an effect would put one or more counters on'), aThing, comma, lit('it puts twice that many of those counters on'), alt(lit('that permanent'), lit('that creature')), word('instead')),
  ([, what]): Rep => ({ event: 'counters', match: { what, effect: true }, apply: { k: 'change', by: 0, times: 2 } }));

/** "If you would put ... put twice that many ... instead", and the opponent's half (CR 122.6, 614.1a). */
const playerPuts: P<Rep> = alt(
  map(seq(lit('if you would put one or more counters on a permanent or player'), punct(','), lit('put twice that many of each of those kinds of counters on that permanent or player instead')), (): Rep => ({ event: 'counters', match: { by: 'you' }, apply: { k: 'change', by: 0, times: 2 } })),
  map(seq(lit('if an opponent would put one or more counters on a permanent or player'), punct(','), lit('they put half that many of each of those kinds of counters on that permanent or player instead'), punct(','), lit('rounded down')), (): Rep => ({ event: 'counters', match: { by: 'opponent' }, apply: { k: 'change', by: 0, times: 0.5 } })));

const takesCounters: P<Rep> = map(seq(lit('as ~ enters'), punct(','), lit('remove all counters from all permanents'), punct('.'), lit('~ enters with a +1/+1 counter on it for each counter removed this way')), (): Rep =>
  ({ event: 'enter', match: { what: 'self' }, apply: { k: 'takesCounters', kind: '+1/+1' } }));


// --- damage ----------------------------------------------------------------------------------

const kindOfDamage: P<boolean | undefined> = map(opt(word('combat', 'noncombat')), (w) => (w === undefined ? undefined : w === 'combat'));
const damageRep = (source: EventFilter['source'] | undefined, combat: boolean | undefined, to: Recipient | undefined, m: Changed): Rep =>
  ({ event: 'damage', match: { ...(source !== undefined ? { source } : {}), ...(combat !== undefined ? { combat } : {}), ...(to ?? {}) }, apply: { k: 'change', by: m.by, ...(m.times !== 1 ? { times: m.times } : {}) } });

const wouldDeal: P<Rep> = map(
  seq(word('if'), selfOr(alt(aSource, aThing)), lit('would deal'), kindOfDamage, word('damage'), opt(seq(word('to'), recipient)), opt(seq(word('while'), condition)), comma, dealsInstead),
  // "... while there are four or more card types among cards in your graveyard": asked as the damage would be dealt.
  ([, source, , combat, , to, held, , m]): Rep => ({ ...damageRep(source, combat, to?.[1], m), ...(held ? { unless: { c: 'not', cond: held[1] } } : {}) }));

/** "If equipped creature would deal combat damage (to a player), it deals double that damage instead", "double all damage equipped creature would deal" (CR 614.1a, 701.10g). */
const attachedDeals: P<Rep> = alt<P<Rep>[]>(
  map(seq(alt(lit('if (equipped|enchanted) creature would deal'), lit('if the permanent ~ is attached to would deal')), kindOfDamage, word('damage'), opt(seq(word('to'), recipient)), comma, dealsInstead), ([, combat, , to, , m]): Rep => {
    const rep = damageRep(undefined, combat, to?.[1], m);
    return { ...rep, match: { ...rep.match, byAttached: true } };
  }),
  map(seq(word('double'), word('all'), kindOfDamage, lit('damage (equipped|enchanted) creature would deal')), ([, , combat]): Rep => ({ event: 'damage', match: { byAttached: true, ...(combat !== undefined ? { combat } : {}) }, apply: { k: 'change', by: 0, times: 2 } })),
);

/** "If a source an opponent controls would deal damage to you, prevent 1 of that damage" (CR 615.1, 615.7). */
const preventSome: P<Rep> = map(
  seq(word('if'), selfOr(alt(aSource, aThing)), lit('would deal'), kindOfDamage, word('damage'), opt(seq(word('to'), recipient)), comma, word('prevent'), alt<P<Quantity>[]>(map(seq(number, lit('of that damage')), ([n]) => n), map(seq(lit('x of that damage'), comma, lit('where x is'), lazy(() => quantityPhrase)), ([, , , n]) => n))),
  ([, source, , combat, , to, , , n]): Rep => ({ event: 'damage', match: { ...(source !== undefined ? { source } : {}), ...(combat !== undefined ? { combat } : {}), ...(to?.[1] ?? {}) }, apply: { k: 'prevent', n } }));

// --- life, cards, scry, triggers -------------------------------------------------------------

const lifeGained: P<Rep> = map(
  seq(lit('if you would gain life'), comma, lit('you gain'), alt<P<{ by: number; times: number }>[]>(
    map(seq(lit('that much life plus'), number), ([, n]) => ({ by: n, times: 1 })),
    map(lit('twice that much life'), () => ({ by: 0, times: 2 })),
  ), word('instead')),
  ([, , , m]): Rep => ({ event: 'life', match: { player: 'you', life: 'gain' }, apply: { k: 'change', by: m.by, ...(m.times !== 1 ? { times: m.times } : {}) } }));

const gainIsLoss: P<Rep> = map(seq(lit('if an opponent would gain life'), comma, lit('that player loses that much life instead')), (): Rep =>
  ({ event: 'life', match: { player: 'eachOpponent', life: 'gain' }, apply: { k: 'loseInstead' } }));

const toEnchanted: P<Rep> = map(seq(lit('all damage that would be dealt to you is dealt to (enchanted|equipped) creature instead')), (): Rep =>
  ({ event: 'damage', match: { recipient: 'player', player: 'you' }, apply: { k: 'redirect' } }));
const cardDrawn: P<Rep> = map(seq(lit('if you would draw a card'), comma, opt(word('you')), word('draw'), number, lit('cards instead')), ([, , , , n]): Rep | null =>
  // Each of those cards is a draw the other such effects still apply to (CR 614.5, 616.1e): n times as many, not n - 1 more.
  (n < 2 ? null : { event: 'draw', match: { player: 'you' }, apply: { k: 'change', by: 0, times: n } }));
/** "If an opponent would mill one or more cards, they mill twice that many cards instead." */
const millTwice: P<Rep> = map(seq(lit('if an opponent would mill one or more cards'), comma, lit('they mill twice that many cards instead')),
  (): Rep => ({ event: 'mill', match: { player: 'eachOpponent' }, apply: { k: 'change', by: 0, times: 2 } }));

/** "If you would draw a card except the first one you draw in each of your draw steps, draw two cards instead" (CR 504.1, 614.1a). */
const drawnBesides: P<Rep> = map(seq(lit('if you would draw a card except the first one you draw in each of your draw steps'), comma, opt(word('you')), word('draw'), number, lit('cards instead')), ([, , , , n]): Rep | null =>
  (n < 2 ? null : { event: 'draw', match: { player: 'you', notStepDraw: true }, apply: { k: 'change', by: 0, times: n } }));

/** "If an opponent would draw a card except the first one they draw in each of their draw steps, instead that player skips that draw and you draw a card" (CR 504.1, 614.11). */
const drawnByYou: P<Rep> = map(seq(lit('if an opponent would draw a card'), opt(lit('except the first one they draw in each of their draw steps')), comma, alt(lit('instead that player skips that draw and you draw a card'), lit('that player skips that draw and you draw a card instead'), lit('instead you draw a card'), lit('you draw a card instead'))), ([, besides]): Rep =>
  ({ event: 'draw', match: { player: 'eachOpponent', ...(besides !== undefined ? { notStepDraw: true as const } : {}) }, apply: { k: 'drawInstead' } }));

/** "If you would draw a card, you may untap a permanent instead" (CR 121.6): the player is asked for each draw (replaceTasks.ts). */
const untapNotDraw: P<Rep> = map(seq(lit('if you would draw a card'), comma, lit('you may untap'), word('a', 'an'), filterPhrase, word('instead')), ([, , , , f]): Rep | null =>
  (f.plural || f.f.zone !== undefined && f.f.zone !== 'battlefield' ? null : { event: 'draw', match: { player: 'you' }, apply: { k: 'untapInstead', filter: f.f }, optional: true }));

const revealNotDraw: P<Rep> = map(seq(lit('if you would draw a card'), comma, lit('you may instead choose land or nonland and reveal cards from the top of your library until you reveal a card of the chosen kind'), punct('.'),
  lit('put that card into your hand and put all other cards revealed this way on the bottom of your library in'), alt(map(lit('any order'), () => false), map(lit('a random order'), () => true))),
  ([, , , , , random]): Rep => ({ event: 'draw', match: { player: 'you' }, apply: { k: 'revealKindInstead', ...(random ? { random: true as const } : {}) }, optional: true }));
/** "If you would proliferate, proliferate twice instead" (CR 701.34, 614.1a). */
const wouldProliferate: P<Rep> = map(seq(lit('if you would proliferate'), comma, alt(lit('proliferate twice instead'), seq(word('proliferate'), punct(','), lit('then proliferate instead')))), (): Rep => ({ event: 'proliferate', match: { player: 'you' }, apply: { k: 'change', by: 0, times: 2 } }));

const loses = (n: number): ReplacementOutcome => ({ k: 'instead', effect: { steps: [{ op: 'loseLife', who: 'thatPlayer', n }] } });
const wouldScry: P<Rep> = alt<P<Rep>[]>(
  map(seq(lit('if you would scry a number of cards'), comma, lit('scry that many cards plus one instead')), (): Rep => ({ event: 'scry', match: { player: 'you' }, apply: { k: 'change', by: 1 } })),
  // The amount is the engine's to fill in: what they would have looked at (effects/replace.ts).
  map(seq(lit('if you would scry a number of cards'), comma, lit('draw that many cards instead')), (): Rep => ({ event: 'scry', match: { player: 'you' }, apply: { k: 'instead', effect: { steps: [{ op: 'draw', who: 'you', n: 1 }] } } })),
  // "May" is asked only where something counts the cards looked at (effects/cards.ts): whoever looks at more can put it all back as it was.
  map(seq(lit('you may look at an additional'), number, word('card', 'cards'), lit('each time you surveil')), ([, n]): Rep => ({ event: 'surveil', match: { player: 'you' }, apply: { k: 'change', by: n } })),
  map(seq(lit('if a creature you control would explore'), comma, alt<P<ReplacementOutcome>[]>(
    map(seq(lit('instead it explores'), punct(','), lit('then it explores again')), () => ({ k: 'change' as const, by: 0, times: 2 })),
    map(seq(lit('instead you scry'), number, punct(','), lit('then that creature explores')), ([, n]) => (n !== 1 ? null : { k: 'instead' as const, effect: { steps: [{ op: 'scry' as const, who: 'you' as const, n: 1 }] } })))),
  ([, , apply]): Rep => ({ event: 'explore', match: { what: { types: ['creature'], controller: 'you' } }, apply })),
  map(seq(word('if', 'whenever'), lit("enchanted creature's controller would scry"), comma,
    alt(map(seq(lit('that player instead loses'), number, word('life')), ([, n]) => n), map(seq(lit('that player loses'), number, lit('life instead')), ([, n]) => n))),
  ([, , , n]): Rep => ({ event: 'scry', match: { attachedController: true }, apply: loses(n) })),
  map(seq(lit('if you would scry'), comma, alt(map(seq(lit('you lose'), number, lit('life instead')), ([, n]) => n), map(seq(lit('instead you lose'), number, word('life')), ([, n]) => n))),
    ([, , n]): Rep => ({ event: 'scry', match: { player: 'you' }, apply: loses(n) })),
);

/** "a Shaman or another Wizard you control": either description, said of the same player's permanents. */
const eitherThing: P<ObjectFilter> = map(seq(word('a', 'an'), filterPhrase, word('or'), word('another'), filterPhrase), ([, a, , , b]) =>
  (a.plural || b.plural || a.f.controller !== undefined || b.f.controller === undefined ? null : { anyOf: [{ ...a.f, controller: b.f.controller }, { ...b.f, other: true as const }] }));
const triggersAgain: P<Rep> = map(seq(lit('if a triggered ability of'), alt<P<ObjectFilter | 'self'>[]>(eitherThing, selfOr(aThing)), word('triggers'), comma, alt(lit('that ability triggers an additional time'), lit('it triggers an additional time'))), ([, source]): Rep =>
  ({ event: 'triggerFires', match: { source }, apply: { k: 'change', by: 1 } }));

/** "Double all damage that creatures you control with counters on them would deal" (CR 614.1a). */
const doubleAll: P<Rep> = map(seq(lit('double all damage that'), filterPhrase, lit('would deal')), ([, f]): Rep | null =>
  (f.f.zone !== undefined ? null : damageRep(f.f, undefined, undefined, { by: 0, times: 2 })));

/** "If damage would be dealt to another creature you control, prevent that damage. Put a +1/+1 counter on that creature for each 1 damage prevented this way." (CR 615.1, 615.5) */
const preventForCounters: P<Rep> = map(
  seq(lit('if damage would be dealt to'), filterPhrase, comma, lit('prevent that damage'), punct('.'), lit('put a +1/+1 counter on that creature for each 1 damage prevented this way')),
  ([, f]): Rep | null => (f.plural || f.f.zone !== undefined ? null : { event: 'damage', match: { what: f.f }, apply: { k: 'prevent', n: 'all', countersOnIt: '+1/+1' } }));

/** "If equipped creature would be dealt damage, prevent that damage and put that many +1/+1 counters on it.", also said of ~ itself (CR 615.1, 615.5). */
const preventForItsCounters: P<Rep> = map(
  seq(alt(map(alt(lit('if equipped creature would be dealt damage'), lit('if enchanted creature would be dealt damage')), () => ({ toAttached: true as const })), map(alt(lit('if ~ would be dealt damage'), lit('if damage would be dealt to ~')), () => ({ what: 'self' as const }))),
    comma, lit('prevent that damage and put that many +1/+1 counters on'), alt(word('it'), lit('that creature'), map(lit('~'), () => 'self' as const))),
  // (On the Equipment itself, for damage to the creature it is on: not what this does.)
  ([match, , , on]): Rep | null => (on === 'self' && 'toAttached' in match ? null : { event: 'damage', match, apply: { k: 'prevent', n: 'all', countersOnIt: '+1/+1' } }));

/** "If noncombat damage would be dealt to ~, prevent that damage. Put a -1/-1 counter on ~ for each 1 damage prevented this way." (CR 615.1, 615.5) */
const preventForOwnCounters: P<Rep> = map(
  seq(word('if'), opt(word('combat', 'noncombat')), lit('damage would be dealt to ~'), comma, lit('prevent that damage'), punct('.'), lit('put a'), counterKind, lit('counter on ~ for each 1 damage prevented this way')),
  ([, kind, , , , , , counters]): Rep => ({ event: 'damage', match: { what: 'self', ...(kind ? { combat: kind === 'combat' } : {}) }, apply: { k: 'prevent', n: 'all', countersOnIt: counters, eachPrevented: true } }));

/** "If a player drawing a card causes a triggered ability of a permanent you control to trigger ..." (CR 603.2d). */
/** "Creatures entering or dying don't cause abilities to trigger", "... to trigger" of an opponent's permanents. */
const noTrigger: P<Rep> = map(
  seq(alt<P<ObjectFilter>[]>(map(word('permanents'), () => ({})), map(lit('artifacts and creatures'), (): ObjectFilter => ({ types: ['artifact', 'creature'] })), map(filterPhrase, (f) => (f.f.zone !== undefined ? null : f.f))), alt(map(lit('entering or dying'), () => ['enters' as const, 'dies' as const]), map(seq(word('entering'), opt(lit('the battlefield'))), () => ['enters' as const]), map(word('dying'), () => ['dies' as const])), alt(lit("don't cause abilities"), lit('do not cause abilities')),
    opt(alt<P<ObjectFilter>[]>(map(lit('of permanents your opponents control'), () => ({ controller: 'opponent' as const })), map(seq(word('of'), filterPhrase), ([, f]) => f.f))), lit('to trigger')),
  ([filter, evs, , of]): Rep => ({ event: 'triggerFires', match: { cause: { ev: evs[0] as 'enters' | 'dies', ...(evs[1] ? { orEv: evs[1] } : {}), what: filter }, ...(of ? { source: of } : {}) }, apply: { k: 'change', by: 0, times: 0 } }));

/** "Room abilities of dungeons you own trigger an additional time" (CR 309.4c, 603.2d). */
const roomsAgain: P<Rep> = map(lit('room abilities of dungeons you own trigger an additional time'), (): Rep => ({ event: 'triggerFires', match: { rooms: true }, apply: { k: 'change', by: 1 } }));
const drawnAgain: P<Rep> = map(seq(lit('if a player drawing a card causes a triggered ability of'), aThing, lit('to trigger'), comma, lit('that ability triggers an additional time')), ([, source]): Rep =>
  ({ event: 'triggerFires', match: { source, drawn: true }, apply: { k: 'change', by: 1 } }));

/** "If a land entering causes a triggered ability of a permanent you control to trigger ..." (CR 603.2d). */
const causedAgain: P<Rep> = map(
  seq(word('if'), alt(aThing, map(seq(word('a', 'an'), filterPhrase, word('or'), filterPhrase), ([, a, , b]) => (a.plural || b.plural ? null : { anyOf: [a.f, b.f] }))), alt(map(lit('entering the battlefield'), () => 'entering'), word('entering', 'attacking', 'dying')), lit('causes a triggered ability of'), selfOr(aThing), lit('to trigger'), comma, lit('that ability triggers an additional time')),
  ([, what, verb, , source]): Rep => ({ event: 'triggerFires', match: { source, cause: { ev: verb === 'entering' ? 'enters' : verb === 'attacking' ? 'attacks' : 'dies', what } }, apply: { k: 'change', by: 1 } }));

/** "If you casting or copying an instant or sorcery spell causes a triggered ability of a permanent you control to trigger ..." (CR 603.2d, 707.10). */
const castAgain: P<Rep> = map(
  seq(lit('if you casting or copying'), word('a', 'an'), filterPhrase, lit('causes a triggered ability of'), selfOr(aThing), lit('to trigger'), comma, lit('that ability triggers an additional time')),
  ([, , f, , source]): Rep | null => {
    const { zone, ...what } = f.f;
    return f.plural || zone !== 'stack' || what.controller !== undefined ? null : { event: 'triggerFires', match: { source, cause: { ev: 'cast', what: { ...what, controller: 'you' } } }, apply: { k: 'change', by: 1 } };
  });

/** A replacement ability of a permanent, read whole (static.ts hooks it in beside "~ enters tapped"). */
const oneReplacement: P<Rep[]> = alt<P<Rep[]>[]>(map(moreFirst, (r) => [r]), preventsAll, sweepPairs, map(alt<P<Rep>[]>(...sweepReplacements, roomsAgain, damageReplacements, diesForLife, wouldDie, ownLeaves, fromAnywhere, ownFromAnywhere, ownIntoLibrary, yardForExile, diesForToken, tokensCreated, countersPut, anyCountersPut, playerPuts, takesCounters, wouldDeal, attachedDeals, preventSome, doubleAll, preventForCounters, preventForItsCounters, preventForOwnCounters, drawnBesides, drawnByYou, lifeGained, gainIsLoss, toEnchanted, cardDrawn, millTwice, untapNotDraw, revealNotDraw, wouldScry, wouldProliferate, triggersAgain, drawnAgain, castAgain, causedAgain, noTrigger, moreReplacements, lazy(() => insteadDo)), (r) => [r]));
/** "As long as ~ is equipped, if ..., ...": off while that is not so (CR 611.3a, 614.1). */
const heldReplacement: P<Rep[]> = map(seq(lit('as long as'), condition, comma, ahead(word('if')), oneReplacement), ([, cond, , , reps]): Rep[] | null =>
  (reps.some((r) => r.unless !== undefined || r.event === 'enter') ? null : reps.map((r) => ({ ...r, unless: { c: 'not' as const, cond } }))));
export const generalReplacement: P<Rep[]> = alt<P<Rep[]>[]>(oneReplacement, heldReplacement);

// --- made by a spell or ability for a while --------------------------------------------------

type Steps = StepIR[];
const THIS_TURN = lit('this turn');
/** References to one object, or to the objects an instruction just spoke of: what an effect made now can be fixed on (CR 611.2c). */
const ONE: readonly Ref['t'][] = ['it', 'target', 'self', 'enchanted', 'equipped'];
const forNow = (rep: Rep, dur: Duration, more: { what?: Ref; from?: Ref; creature?: true } = {}): Steps => [{ op: 'replace', rep, dur, ...more }];

/** "If it would leave the battlefield, exile it instead of putting it anywhere else" (unearth, CR 702.84a). */
const leavesInstead: P<Steps> = map(seq(word('if'), objectRef, lit('would leave the battlefield'), comma, lit('exile it instead of putting it anywhere else')), ([, what]): Steps | null =>
  (!ONE.includes(what.t) ? null : forNow({ event: 'zoneChange', match: { from: ['battlefield'] }, apply: { k: 'moveInstead', to: 'exile' } }, 'permanent', { what })));

/** "a creature dealt damage this way": settled by thisWay.ts, which asks for one instruction before it that deals damage. */
export const dealtThisWay: P<Ref> = map(seq(opt(word('a', 'each')), word('creature', 'creatures', 'permanent', 'permanents'), lit('dealt damage this way')), ([, w]) => ({ t: 'dealt' as const, ...(w.startsWith('creature') ? { creature: true as const } : {}) }));
const oneOrDealt: P<Ref> = alt(dealtThisWay, map(objectRef, (what) => (ONE.includes(what.t) ? what : null)));
/** The same, and whether it is called "that creature": of "target creature or planeswalker" that is not the planeswalker. */
const thatOne: P<{ what: Ref; creature?: true }> = (t, i, c) => {
  const r = oneOrDealt(t, i, c);
  return r && { i: r.i, v: { what: r.v, ...(r.v.t === 'it' && lit('that creature')(t, i, c)?.i === r.i ? { creature: true as const } : {}) } };
};
/** "It can't be regenerated this turn" (CR 701.19c). */
const noRegeneration: P<Steps> = map(seq(oneOrDealt, lit("can't be regenerated this turn")), ([what]): Steps => [{ op: 'regenerate', what, cant: true }]);

/** "If that creature would die this turn, exile it instead" (CR 614.1a): the creature the instruction before spoke of, or a target; also after "it can't be regenerated this turn, and". */
const diesThisTurn: P<Steps> = map(seq(opt(seq(noRegeneration, opt(punct(',')), word('and'))), word('if'), thatOne, lit('would die this turn'), comma, insteadOf(map(lit('exile it'), () => true))), ([no, , { what, creature }]): Steps =>
  [...(no?.[0] ?? []), ...forNow({ event: 'zoneChange', match: { to: ['graveyard'] }, apply: { k: 'moveInstead', to: 'exile' } }, 'untilEOT', { what, ...(creature ? { creature } : {}) })]);

/** "If a creature would die this turn, exile it instead": whichever fits as it would die, also one that comes later (CR 611.2c: no characteristic is changed). */
const anyDiesThisTurn: P<Steps> = map(seq(word('if'), aThing, alt(lit('would die this turn'), lit('would be put into a graveyard from the battlefield this turn')), comma, insteadOf(map(lit('exile it'), () => true))), ([, what]): Steps =>
  // ("Return it to the battlefield ..." after this speaks of what was exiled, which nothing keeps: effects/automatic.ts leaves those by hand.)
  forNow({ event: 'zoneChange', match: { what, from: ['battlefield'], to: ['graveyard'] }, apply: { k: 'moveInstead', to: 'exile' } }, 'untilEOT'));

/** "If a card would be put into your graveyard from anywhere this turn, exile that card instead" (CR 614.1a): each card of one's own, tokens aside; this very spell as well. */
const yardThisTurn: P<Steps> = map(seq(lit('if a card would be put into your graveyard from anywhere this turn'), comma, insteadOf(map(lit('exile that card'), () => true))), (): Steps =>
  forNow({ event: 'zoneChange', match: { anywhere: 'yours', to: ['graveyard'] }, apply: { k: 'moveInstead', to: 'exile' } }, 'untilEOT'));

/** "If it would leave the battlefield, exile it instead of putting it anywhere else" (CR 614.1a), of what was just returned: for as long as it stays. */
const leavesForExile: P<Steps> = map(seq(word('if'), objectRef, lit('would leave the battlefield'), comma, lit('exile it instead'), opt(lit('of putting it anywhere else'))), ([, what]): Steps | null =>
  (!ONE.includes(what.t) ? null : forNow({ event: 'zoneChange', match: {}, apply: { k: 'moveInstead', to: 'exile' } }, 'permanent', { what })));

/** "If that creature would deal combat damage to a player this turn, it deals that much damage plus 2 instead." */
const dealsThisTurn: P<Steps> = alt<P<Steps>[]>(
  map(seq(word('if'), objectRef, lit('would deal'), kindOfDamage, word('damage'), opt(seq(word('to'), recipient)), THIS_TURN, comma, dealsInstead), ([, from, , combat, , to, , , m]): Steps | null =>
    (!ONE.includes(from.t) ? null : forNow(damageRep(undefined, combat, to?.[1], m), 'untilEOT', { from }))),
  map(seq(word('if'), alt(aSource, aThing), lit('would deal'), kindOfDamage, word('damage'), opt(seq(word('to'), recipient)), THIS_TURN, comma, dealsInstead), ([, source, , combat, , to, , , m]): Steps =>
    forNow(damageRep(source, combat, to?.[1], m), 'untilEOT')),
  // "Until your next upkeep, if another red source you control would deal damage ..., it deals that much damage plus 1 ... instead."
  map(seq(duration, comma, word('if'), alt(aSource, aThing), lit('would deal'), kindOfDamage, word('damage'), opt(seq(word('to'), recipient)), comma, dealsInstead), ([dur, , , source, , combat, , to, , m]): Steps | null =>
    (dur === 'whileSource' || dur === 'permanent' ? null : forNow(damageRep(source, combat, to?.[1], m), dur))),
);

/** The clauses effect.ts adds to its list. */
/** "Until end of turn, if one or more tokens would be created under your control, twice that many ... instead." */
const tokensForNow: P<Steps> = map(seq(lit('until end of turn'), comma, lazy(() => tokensCreated)), ([, , rep]): Steps => forNow(rep, 'untilEOT'));

/** "Until end of turn, if a creature would enter and it wasn't cast, exile it instead" (CR 614.12). */
const uncastForNow: P<Steps> = map(seq(lit('until end of turn'), comma, lazy(() => wouldEnter)), ([, , rep]): Steps | null => (rep.match.notCast ? forNow(rep, 'untilEOT') : null));

const aThings: P<ObjectFilter> = map(filterPhrase, (f) => { const { zone, ...rest } = f.f; return f.plural && (zone === undefined || zone === 'battlefield') ? rest : null; });
/** "Lands you control enter tapped this turn": also those that come later in it (CR 611.2c: no characteristic is changed). */
/** "Until your next turn, creatures your opponents control enter tapped": the same for longer. */
const entersTappedLonger: P<Steps> = map(seq(lit('until your next turn'), punct(','), aThings, lit('enter tapped')), ([, , what]): Steps => forNow({ event: 'enter', match: { what }, apply: { k: 'entersTapped' } }, 'untilYourNextTurn'));
const entersTappedNow: P<Steps> = map(seq(aThings, lit('enter tapped this turn')), ([what]): Steps => forNow({ event: 'enter', match: { what }, apply: { k: 'entersTapped' } }, 'untilEOT'));
/** "This turn, each creature you control enters with an additional +1/+1 counter on it": those that enter later in it (CR 611.2c, 614.1c). */
const entersWithNow: P<Steps> = map(seq(lit('this turn'), comma, word('each'), filterPhrase, lit('enters with'), word('a', 'an'), opt(word('additional')), counterKind, lit('counter on it')), ([, , , { f: { zone, ...what }, plural }, , , , kind]): Steps | null =>
  (plural || (zone !== undefined && zone !== 'battlefield') ? null : forNow({ event: 'enter', match: { what }, apply: { k: 'entersWithCounters', kind, n: 1 } }, 'untilEOT')));
/** "Until your next turn, if that creature would deal combat damage to one of your opponents, it deals triple that damage to that player instead." */
const dealsUntil: P<Steps> = map(seq(duration, comma, word('if'), objectRef, lit('would deal'), kindOfDamage, word('damage'), opt(seq(word('to'), recipient)), comma, dealsInstead), ([dur, , , from, , combat, , to, , m]): Steps | null =>
  (dur === 'whileSource' || dur === 'permanent' || !ONE.includes(from.t) ? null : forNow(damageRep(undefined, combat, to?.[1], m), dur, { from })));

/** "If any source would deal 1 or more damage to a permanent or player this turn, it deals 2 damage to that permanent or player instead" (CR 614.1a): that much, whatever it was. */
const thatMuchOnly: P<Steps> = map(seq(lit('if any source would deal 1 or more damage to a permanent or player this turn'), comma, lit('it deals'), number, lit('damage to that permanent or player instead')), ([, , , by]): Steps | null =>
  forNow({ event: 'damage', match: { source: {} }, apply: { k: 'change', by, times: 0 } }, 'untilEOT'));

export const replacementClauses: P<Steps>[] = [thatMuchOnly, entersTappedNow, entersTappedLonger, entersWithNow, dealsUntil, tokensForNow, uncastForNow, diesThisTurn, noRegeneration, anyDiesThisTurn, yardThisTurn, lazy(() => nextDraw), lazy(() => nextLoss), leavesForExile, leavesInstead, dealsThisTurn];
