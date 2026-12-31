// Cards taken off a library and what is done with them over several sentences (CR 608.2c): "Exile
// cards from the top of your library until you exile a nonland card. You may cast it without paying
// its mana cost if that spell's mana value is 8 or less. If you don't, put that card into your
// hand.", "Look at the top seven cards of your library. You may cast an instant or sorcery spell
// from among them without paying its mana cost. Put the rest on the bottom ...". The first sentence
// sets the cards aside (Ref aside); each of the others takes some of them or puts the rest away.
import type { ConditionIR, ObjectFilter, PlayerRef, Quantity, Ref, StepIR } from '../../ir.js';
import { filterPhrase, sortFilter } from './filter.js';
import type { P } from './kit.js';
import { lazy, alt, ahead, lit, longest, map, not, number, opt, punct, seq, word } from './kit.js';
import { exiledTop } from './exiledPlay.js';
import { cardOnly, untilWhat } from './library.js';
import { counterKind } from './counterWords.js';
import { assimilated } from './keywordsMore.js';
import { player } from './player.js';
import { amount, quantityPhrase, whereX } from './quantity.js';
import { suspendsThat } from './suspend.js';
import { withTogether } from './together.js';

type Steps = StepIR[];
const IT: Ref = { t: 'it' };
const ASIDE: Ref = { t: 'aside' };

/** "If you cast a creature spell this way," (StepIR castNow just before). */
export const castThisWay: P<ConditionIR> = map(seq(lit('if you cast'), word('a', 'an'), alt(map(ahead(lit('spell this')), (): ObjectFilter => ({})), (t, i, c) => spellKind(t, i, c)), opt(word('spell')), lit('this way'), opt(punct(','))), ([, , filter]) =>
  ({ c: 'castThisWay' as const, ...(Object.keys(filter).length > 0 ? { filter } : {}) }));
/** "When you reveal a creature card this way," (CR 603.12). */
export const whenTurnedUp: P<{ verb: string; filter: ObjectFilter }> = map(seq(lit('when you'), word('reveal', 'exile'), word('a', 'an'), filterPhrase, lit('this way'), opt(punct(','))), ([, verb, , f]) => {
  const filter = f.plural ? null : cardOnly(f.f);
  return filter === null ? null : { verb, filter };
});

/** One other player whose library it is; compile.ts gives a targeted one its target. */
const OWNERS: readonly PlayerRef[] = ['thatPlayer', 'targetPlayer', 'targetOpponent', 'defendingPlayer', 'controllerOfIt', 'ownerOfIt'];
const other: P<PlayerRef> = map(player, (p) => (OWNERS.includes(p) ? p : null));
const libraryOf = (p: PlayerRef): Ref => (p === 'targetPlayer' || p === 'targetOpponent'
  ? { t: 'target', i: 0, req: { what: 'player', players: p === 'targetOpponent' ? 'opponent' : 'any', min: 1, max: 1, text: p === 'targetOpponent' ? 'target opponent' : 'target player' } }
  : { t: 'player', p });

const duration = alt(lit('this turn'), word('until'), lit('for as long'));
type Head = { steps: Steps; /** One card on top of a library, where it stays when nothing is done with it. */ stays?: true; /** Cards were looked for: "that card" is the one found. */ found?: true; /** Everyone sees them. */ open?: true; mine: boolean };
/** "the top seven cards", "the top X cards ..., where X is ...". */
const topN: P<Quantity> = alt<P<Quantity>[]>(map(lit('the top card'), () => 1 as Quantity), map(seq(lit('the top'), amount, word('cards')), ([, n]) => n));
const fill = (n: Quantity, x: Quantity | undefined): Quantity | null => (x === undefined ? n : typeof n === 'object' && 'x' in n ? x : null);

const until = (who: PlayerRef, u: { until: ObjectFilter; n?: Quantity }, exiles: boolean): StepIR =>
  ({ op: 'revealUntil', who, until: u.until, ...(u.n === undefined ? {} : { n: u.n }), ...(exiles ? { exiles: true as const, to: 'exile' as const } : { to: 'aside' as const }), rest: 'aside' });
const untilHead: P<Head> = alt<P<Head>[]>(
  map(seq(word('exile', 'reveal'), lit('cards from the top of your library until you'), word('exile', 'reveal'), untilWhat), ([verb, , again, u]) =>
    (verb !== again ? null : { steps: [until('you', u, verb === 'exile')], found: true as const, open: true as const, mine: true })),
  map(seq(other, word('exiles', 'reveals'), lit('cards from the top of their library until they'), word('exile', 'reveal'), untilWhat), ([who, verb, , again, u]) =>
    (verb !== again + 's' ? null : { steps: [until(who, u, again === 'exile')], found: true as const, open: true as const, mine: false })),
);
const topHead: P<Head> = alt<P<Head>[]>(
  map(seq(lit('look at'), topN, lit('of your library'), opt(whereX)), ([, n0, , x]) => { const n = fill(n0, x); return n === null ? null : { steps: [{ op: 'look', who: 'you', zone: 'library', n }], ...(n === 1 ? { found: true as const, stays: true as const } : {}), mine: true }; }),
  map(seq(word('reveal'), topN, lit('of your library'), opt(whereX)), ([, n0, , x]) => { const n = fill(n0, x); return n === null ? null : { steps: [{ op: 'look', who: 'you', zone: 'library', n, reveal: true }], ...(n === 1 ? { found: true as const, stays: true as const } : {}), open: true as const, mine: true }; }),
  map(seq(word('exile'), topN, lit('of your library'), opt(whereX)), ([, n0, , x]) => { const n = fill(n0, x); return n === null ? null : { steps: [{ op: 'impulse', who: 'you', n, dur: 'untilEOT', now: true }], ...(n === 1 ? { found: true as const } : {}), open: true as const, mine: true }; }),
  map(seq(other, word('exiles'), topN, lit('of their library'), opt(whereX)), ([who, , n0, , x]) => { const n = fill(n0, x); return n === null ? null : { steps: [{ op: 'impulse', who: 'you', n, of: libraryOf(who), dur: 'untilEOT', now: true }], ...(n === 1 ? { found: true as const } : {}), open: true as const, mine: false }; }),
);

const sentence = alt(seq(punct('.'), opt(word('then')), opt(punct(','))), seq(punct(','), word('then'), opt(punct(','))));
const thatCard = alt(lit('that card'), word('it'), lit('the exiled card'));
const free = alt(lit('without paying its mana cost'), lit('without paying their mana costs'));
/** "a creature spell", "an Aura spell", "an instant or sorcery spell with mana value less than or equal to ~'s power". */
const spellKind: P<ObjectFilter> = map(filterPhrase, (f) => {
  const { zone, ...rest } = f.f;
  return zone !== 'stack' || rest.controller !== undefined || rest.onStack !== undefined ? null : sortFilter(rest);
});
/** "You may cast an instant or sorcery spell with mana value X or less from among them without paying its mana cost", after cards were milled (CR 608.2g; thisWay.ts keeps it to such an ability). */
export const castMilled: P<Steps> = map(seq(lit('you may cast'), word('a', 'an'), spellKind, alt(lit('from among them'), lit('from among the milled cards'), lit('from among those cards'), lit('from among the cards milled this way')), free), ([, , only]) =>
  [{ op: 'castNow', what: { t: 'result', of: 'milled' }, free: true, optional: true, ...(Object.keys(only).length > 0 ? { only } : {}) }]);
/** "For each player, you may cast a card that player milled this way without paying its mana cost": one of each player's (CR 608.2c, 608.2g). */
export const castOfEach: P<Steps> = map(seq(lit('for each'), word('player', 'opponent'), punct(','), lit('you may cast'), word('a', 'an'), alt(map(word('card'), (): ObjectFilter => ({})), spellKind), lit('that player'), word('milled', 'exiled'), lit('this way'), free), ([, who, , , , only, , did]): Steps =>
  [{ op: 'eachDoes', who: who === 'player' ? 'eachPlayer' : 'eachOpponent', body: { steps: [{ op: 'castNow', what: { t: 'result', of: did as 'milled' | 'exiled' }, free: true, optional: true, theirs: true, ...(Object.keys(only).length > 0 ? { only } : {}) }] } }]);
/**
 * "Exile the top card of each player's library, then you may cast any number of spells from among those cards without
 * paying their mana costs", and the same of cards exiled until one is found (CR 608.2g). A land is no spell, so of
 * "the nonland cards exiled this way" nothing more is to be asked.
 */
const everyones: P<Steps> = alt<P<Steps>[]>(
  map(lazy(() => exiledTop), (h): Steps => [{ op: 'impulse', who: 'you', ...h, dur: 'untilEOT', now: true }]),
  map(seq(alt(map(lit('each player exiles'), () => 'eachPlayer' as const), map(lit('each opponent exiles'), () => 'eachOpponent' as const)), lit('cards from the top of their library until they exile'), untilWhat),
    ([who, , u]): Steps => [{ op: 'eachDoes', who, body: { steps: [until('thatPlayer', u, true)] } }]),
);
const amongExiled = seq(lit('from among'), alt(word('them'), lit('those cards'), lit('those nonland cards'), seq(opt(word('the')), opt(word('nonland')), lit('cards exiled this way'))));
export const castFromAll: P<Steps> = map(seq(everyones, sentence, opt(word('then')), lit('you may cast'),
  alt(map(lit('any number of'), () => ({ any: true as const })), map(word('a', 'an'), () => ({}))), alt(map(ahead(lit('spells from')), (): ObjectFilter => ({})), spellKind), opt(word('spells')), amongExiled, opt(free), not(duration)),
  ([head, , , , many, only, , , paid]): Steps => [...head, { op: 'castNow', what: { t: 'result', of: 'exiled' }, optional: true, ...many, ...(paid ? { free: true as const } : {}), ...(Object.keys(only).length > 0 ? { only } : {}) }]);
/**
 * "Target opponent [whose turn it is] may cast a spell from their hand without paying its mana cost" (CR 608.2g),
 * with what you do when they did and when they did not.
 */
export const castTheirs: P<Steps> = map(
  seq(lit('target opponent'), opt(lit('whose turn it is')), lit('may cast'), word('a', 'an'), spellKind, lit('from their hand'), free,
    opt(map(seq(punct('.'), lit('if they do'), punct(','), lit('you copy that spell'), opt(seq(punct('.'), lit('you may choose new targets for the copy')))), ([, , , , fresh]) => fresh !== undefined)),
    opt(map(seq(punct('.'), lit("if they don't"), punct(','), lit('you draw a card')), () => true))),
  ([, turn, , , only, , , copied, drawn]) => {
    const IT_IS = { t: 'it' as const };
    const yes: Steps = copied === undefined ? [] : [{ op: 'copySpell', what: IT_IS, ...(copied ? { newTargets: true as const } : {}) }];
    const no: Steps = drawn === undefined ? [] : [{ op: 'draw', who: 'you', n: 1 }];
    return [
      { op: 'castNow', what: { t: 'each', filter: { controller: 'you', zone: 'hand' } }, by: 'targetOpponent', optional: true, free: true, ...(Object.keys(only).length > 0 ? { only } : {}),
        byRef: { t: 'target', i: 0, req: { what: 'player', players: 'opponent', ...(turn !== undefined ? { onTurn: true as const } : {}), min: 1, max: 1, text: 'target opponent' + (turn !== undefined ? ' whose turn it is' : '') } } },
      ...(yes.length + no.length === 0 ? [] : [{ op: 'if' as const, cond: { c: 'result' as const, of: 'cast' as const }, then: { steps: yes }, ...(no.length > 0 ? { otherwise: { steps: no } } : {}) }]),
    ];
  });
/** "if that spell's mana value is 8 or less", "... is less than or equal to its power". */
const ifCheap: P<{ cmp: '<='; n: Quantity }> = map(seq(lit("if that spell's mana value is"), alt(
  map(seq(number, lit('or less')), ([n]): Quantity => n),
  map(seq(alt(lit('less than or equal to'), lit('equal to or less than')), quantityPhrase), ([, n]) => n),
)), ([, n]) => ({ cmp: '<=' as const, n }));

type Part = { steps: Steps; /** The same said of the only card there is. */ alone?: Steps; /** Only of cards that were exiled. */ exiled?: true; /** Only right after a card was put onto the battlefield. */ after?: 'put'; /** It asks about the one card looked for. */ one?: true; /** Nothing of the cards is said after it. */ last?: true; /** Said of the player whose library it was, who is not you. */ theirs?: true; open?: true; done?: 'cast' | 'put' | 'offered' };
const casts: P<Part> = alt<P<Part>[]>(
  // "Its controller exiles cards ... until they exile a nonland card, then they may cast that card without paying its mana cost": the player whose library it was.
  map(seq(lit('they may cast'), thatCard, free), (): Part => ({ steps: [{ op: 'castNow', what: IT, free: true, optional: true, by: 'ownerOfIt' }], one: true as const, theirs: true as const, done: 'cast' as const })),
  map(seq(lit('you may cast'), thatCard, free, opt(ifCheap)), ([, , , mv]) => ({ steps: [{ op: 'castNow', what: IT, free: true, optional: true, ...(mv ? { mv } : {}) }], one: true as const, done: 'cast' as const })),
  // "If it's a nonland card, you may cast it without paying its mana cost."
  map(seq(lit("if it's"), word('a', 'an'), filterPhrase, punct(','), lit('you may cast'), thatCard, free), ([, , f]): Part | null => {
    const only = f.plural ? null : cardOnly(f.f);
    return only === null ? null : { steps: [{ op: 'castNow', what: ASIDE, free: true, optional: true, only }], one: true, done: 'cast' };
  }),
  map(seq(lit('you may cast'), word('a', 'an'), spellKind, lit('from among them'), free), ([, , only]) => ({ steps: [{ op: 'castNow', what: ASIDE, free: true, optional: true, ...(Object.keys(only).length > 0 ? { only } : {}) }] })),
  map(seq(lit('you may cast any number of'), alt(map(ahead(lit('spells from')), () => ({}) as ObjectFilter), spellKind), opt(word('spells')), lit('from among'), alt(word('them'), lit('those cards')), free),
    ([, only]) => ({ steps: [{ op: 'castNow', what: ASIDE, free: true, optional: true, any: true, ...(Object.keys(only).length > 0 ? { only } : {}) }] })),
);
const ontoField = seq(lit('onto the battlefield'), opt(word('tapped')), opt(map(seq(word('with'), word('a', 'an'), counterKind, lit('counter on it')), ([, , kind]) => kind)));
/** "a permanent card", "any number of nonland permanent cards with total mana value 4 or less", "from among them". */
const among: P<{ filter: ObjectFilter; many: boolean; atMost?: { stat: 'power' | 'toughness' | 'manaValue'; n: number } }> = (t, i, c) => {
  const kind: P<{ filter: ObjectFilter; many: boolean }> = map(seq(alt(map(lit('any number of'), () => true), map(word('a', 'an'), () => false)), filterPhrase, lit('from among'), alt(word('them'), lit('those cards'))), ([many, f]) => {
    const filter = cardOnly(f.f);
    return filter === null || f.plural !== many ? null : { filter, many };
  });
  const limited = withTogether(kind, t, i, c);
  if (limited) return limited.v.many && limited.limit.atMost ? { v: { ...limited.v, atMost: limited.limit.atMost }, i: limited.i } : null;
  return kind(t, i, c);
};
const puts: P<Part> = alt<P<Part>[]>(
  // "If it's a land card, you may put it onto the battlefield tapped."
  map(seq(lit("if it's"), word('a', 'an'), filterPhrase, punct(','), lit('you may put it'), ontoField), ([, , f, , , [, tapped, kind]]): Part | null => {
    const filter = f.plural ? null : cardOnly(f.f);
    if (filter === null) return null;
    const put = (what: Ref): StepIR => ({ op: 'move', what, to: 'battlefield', under: 'you', ...(tapped ? { tapped: true as const } : {}), ...(kind ? { counters: { kind, n: 1 } } : {}) });
    // Of the one card on top it is a yes or a no.
    const alone: Steps = [{ op: 'if', cond: { c: 'is', what: ASIDE, filter }, then: { steps: [{ op: 'may', who: 'you', body: { steps: [put(ASIDE)] } }] } }];
    return { steps: [{ op: 'chooses', who: 'you', filter, n: 1, upTo: true, aside: true }, put(IT)], alone, one: true, done: 'offered' };
  }),
  // "You put that card onto the battlefield under your control and lose life equal to that permanent's mana value."
  map(seq(opt(word('you')), word('put'), thatCard, lit('onto the battlefield under your control'), opt(seq(word('and'), opt(word('you')), lit('lose life equal to'), alt(word('its'), lit("that permanent's"), lit("that card's")), lit('mana value')))), ([, , , , lose]): Part =>
    ({ steps: [{ op: 'move', what: IT, to: 'battlefield', under: 'you' }, ...(lose ? [{ op: 'loseLife', who: 'you', n: { stat: 'manaValue', of: IT } } as StepIR] : [])], one: true, done: 'put' })),
  // "Assimilate that card." (CR 701.72b)
  map(seq(word('assimilate'), thatCard), () => ({ steps: assimilated(IT), one: true as const, done: 'put' as const })),
  // "If an Equipment is put onto the battlefield this way, you may attach it to a creature you control."
  map(seq(word('if'), word('a', 'an'), filterPhrase, lit('is put onto the battlefield this way'), punct(','), lit('you may attach it to'), word('a', 'an'), filterPhrase), ([, , f, , , , , g]): Part | null =>
    (f.plural || g.plural || (g.f.zone ?? 'battlefield') !== 'battlefield' ? null : { steps: [{ op: 'if', cond: { c: 'is', what: IT, filter: f.f }, then: { steps: [{ op: 'may', who: 'you', body: { steps: [{ op: 'attach', what: IT, to: { t: 'each', filter: g.f }, pick: 'to' }] } }] } }], after: 'put' })),
  // "You may put that card onto the battlefield. If you don't, put it into your hand."
  map(seq(lit('you may put'), thatCard, lit('onto the battlefield'), opt(word('tapped')), opt(seq(punct('.'), lit("if you don't"), opt(punct(',')), word('put'), thatCard, lit('into your hand')))), ([, , , tapped, hand]) =>
    ({ steps: [{ op: 'may', who: 'you', body: { steps: [{ op: 'move', what: IT, to: 'battlefield', under: 'you', ...(tapped ? { tapped: true as const } : {}) }] }, ...(hand ? { ifYouDont: { steps: [{ op: 'putRest', to: 'hand', hits: true } as StepIR] } } : {}) }], one: true as const, done: 'put' as const })),
  map(seq(alt(map(lit('you may put'), () => true), map(word('put'), () => false)), among, ontoField), ([may, g, [, tapped, kind]]): Part | null => (!may && !g.many ? null : {
    steps: [{ op: 'chooses', who: 'you', filter: g.filter, n: g.many ? 99 : 1, upTo: true, aside: true, ...(g.atMost ? { atMost: g.atMost } : {}) },
      { op: 'move', what: IT, to: 'battlefield', under: 'you', ...(tapped ? { tapped: true as const } : {}), ...(kind ? { counters: { kind, n: 1 } } : {}) }],
  })),
  // Into the hand without a word on showing them: only of cards everyone has seen already.
  map(seq(lit('you may put'), among, lit('into your hand')), ([, g]): Part => ({ steps: [{ op: 'chooses', who: 'you', filter: g.filter, n: g.many ? 99 : 1, upTo: true, aside: true, ...(g.atMost ? { atMost: g.atMost } : {}) }, { op: 'move', what: IT, to: 'hand' }], open: true })),
);
const ifNot: P<Part> = map(seq(lit("if you don't"), opt(punct(',')), word('put'), thatCard, lit('into your hand')), () => ({ steps: [{ op: 'putRest', to: 'hand', hits: true }], one: true as const }));
/** "If you don't put it onto the battlefield, put it into your hand": it was no such card, or was not wanted there. */
const notPut: P<Part> = map(seq(lit("if you don't put"), alt(word('it'), lit('(the|that) card')), lit('onto the battlefield , put'), thatCard, lit('into your hand')), () => ({ steps: [{ op: 'putRest', to: 'hand', hits: true }], one: true as const, after: 'put' as const, last: true as const }));
const suspended: P<Part> = map(suspendsThat, (steps) => ({ steps, one: true as const, exiled: true as const, last: true as const }));
/** "If that card is still on top of your library, draw a card." */
const stillOnTop: P<Part> = map(lit('if that card is still on top of your library , draw a card'), () => ({ steps: [{ op: 'if', cond: { c: 'stillThere' }, then: { steps: [{ op: 'draw', who: 'you', n: 1 }] } }], one: true as const, last: true as const }));
const theRest = alt(
  seq(alt(lit('the rest'), lit('the others'), lit('the other cards')), opt(alt(lit('of those cards'), lit('of the revealed cards'), lit('of the exiled cards')))),
  lit("the exiled cards that weren't cast this way"), lit("all cards exiled this way that weren't cast"), lit('all exiled cards not cast this way'),
);
const restTo: P<Extract<StepIR, { op: 'putRest' }>['to']> = alt(
  map(seq(lit('on the bottom'), opt(lit('of (your|their) library')), lit('in a random order')), () => 'bottomRandom' as const),
  map(seq(lit('on the bottom'), opt(lit('of (your|their) library')), opt(lit('in any order'))), () => 'bottom' as const),
  map(lit('into (your|their) graveyard'), () => 'graveyard' as const),
  map(lit('into (your|their) hand'), () => 'hand' as const),
);
const rest: P<Part> = map(seq(opt(alt(lit('that player'), word('they'))), word('put', 'puts'), theRest, restTo), ([, , , to]) => ({ steps: [{ op: 'putRest', to }], last: true as const }));

const putOne = (s: StepIR | undefined): boolean => s?.op === 'move' && s.to === 'battlefield';

/**
 * The head and at least one sentence about the cards. "The rest" must be said, but for cards that
 * were exiled: those stay in exile when nothing more is said of them.
 */
const taken: P<Steps> = (t, i, c) => {
  const head = alt(untilHead, topHead)(t, i, c);
  if (!head) return null;
  const steps = [...head.v.steps];
  const exiled = JSON.stringify(steps).includes('"exiles":true') || steps[0]?.op === 'impulse';
  let at = head.i;
  let parts = 0;
  let before: Part['done'];
  let ended = false;
  while (!ended) {
    const r = seq(sentence, longest(casts, puts, ifNot, notPut, stillOnTop, suspended, rest))(t, at, c);
    if (!r) break;
    const part = r.v[1];
    // "That card" is the one looked for, and "if you don't" answers what was offered just before.
    if (part.one && !head.v.found) break;
    if (part.open && !head.v.open) break;
    if (part.theirs && head.v.mine !== false) break;
    if (part.exiled && !exiled) break;
    if (part.after === 'put' && before !== 'offered' && !putOne(steps[steps.length - 1])) break;
    const answers = part.steps[0]?.op === 'putRest' && part.steps[0].hits === true && part.after === undefined;
    if (answers !== (before === 'cast') && answers) break;
    steps.push(...(head.v.stays && part.alone ? part.alone : part.steps));
    before = part.done;
    ended = part.last === true;
    at = r.i;
    parts++;
  }
  return parts === 0 || (!ended && !exiled && !head.v.stays) || (ended && parts === 1 && !exiled && !head.v.found) ? null : { v: steps, i: at };
};

/** "Exile cards from the top of your library until you exile a nonland card." alone: the next sentence speaks of that card. */
const untilAlone: P<Steps> = map(seq(untilHead, ahead(punct('.'))), ([h]) => (h.steps[0]?.op === 'revealUntil' && h.steps[0].exiles ? h.steps : null));

/** "Reveal the top five cards of your library. An opponent separates those cards into two piles. Put one pile into your hand and the other into your graveyard." (CR 701.33). */
const piles: P<Steps> = map(seq(lit('reveal the top'), number, lit('cards of your library'), sentence, lit('an opponent separates those cards into two piles'), sentence, lit('put one pile into your hand and the other into your graveyard')),
  ([, n]) => [{ op: 'look', who: 'you', zone: 'library', n, reveal: true }, { op: 'choosePlayer', from: 'opponent' }, { op: 'piles', one: 'hand', other: 'graveyard' }]);

/** Instructions of several sentences (effect.ts acrossSentences tries them after the shorter wordings). */
export const asideAcross: P<Steps> = alt(taken, untilAlone, piles);
