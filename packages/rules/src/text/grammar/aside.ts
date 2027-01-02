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
import { aimedThere, target } from './target.js';
import { cardOnly, untilWhat } from './library.js';
import { unlikeSpells } from './digs.js';
import { counterKind } from './counterWords.js';
import { assimilated } from './keywordsMore.js';
import { pilesAcross } from './piles.js';
import { player } from './player.js';
import { amount, ptChange, quantityPhrase, whereX } from './quantity.js';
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
  // "Exile the top card of each player's library, then you may cast ...": cards of several libraries.
  map(seq(word('exile'), topN, lit('of each'), alt(map(lit("player's library"), () => 'eachPlayer' as const), map(lit("opponent's library"), () => 'eachOpponent' as const))), ([, n, , who]) =>
    ({ steps: [{ op: 'impulse', who: 'you', n, of: libraryOf(who), dur: 'untilEOT', now: true }], open: true as const, mine: false })),
  // "Exile the top seven cards of that player's library, then put a creature card from among them ...": the player the event is about.
  map(seq(word('exile'), topN, lit('of'), alt(lit("that player's library"), lit('their library')), opt(whereX)), ([, n0, , , x]) => { const n = fill(n0, x); return n === null || n === 1 ? null : { steps: [{ op: 'impulse', who: 'you', n, of: libraryOf('thatPlayer'), dur: 'untilEOT', now: true }], open: true as const, mine: false }; }),
  map(seq(other, word('exiles'), topN, lit('of their library'), opt(whereX)), ([who, , n0, , x]) => { const n = fill(n0, x); return n === null ? null : { steps: [{ op: 'impulse', who: 'you', n, of: libraryOf(who), dur: 'untilEOT', now: true }], ...(n === 1 ? { found: true as const } : {}), open: true as const, mine: false }; }),
);

const EXILES_TOP: readonly PlayerRef[] = [...OWNERS, 'eachPlayer', 'eachOpponent'];
/** "That player exiles the top card of their library", "... of target player's library" (CR 406.1): into exile, face up, and no leave to play them. (Of your own library: effect.ts.) */
export const exilesTop: P<Steps> = alt<P<Steps>[]>(
  map(seq(word('exile'), topN, word('of'), alt<P<PlayerRef>[]>(
    map(lit("that player's library"), () => 'thatPlayer' as const),
    map(lit("target player's library"), () => 'targetPlayer' as const), map(lit("target opponent's library"), () => 'targetOpponent' as const),
    map(lit("each player's library"), () => 'eachPlayer' as const), map(lit("each opponent's library"), () => 'eachOpponent' as const),
  ), opt(whereX)), ([, n0, , who, x]) => { const n = fill(n0, x); return n === null ? null : [{ op: 'impulse', who: 'you', n, of: libraryOf(who), dur: 'untilEOT', now: true }]; }),
  // "Target opponent exiles the top half of their library, rounded up" (CR 107.1a).
  map(seq(other, lit('exiles the top half of their library'), opt(punct(',')), word('rounded'), word('up', 'down')), ([who, , , , way]): Steps =>
    [{ op: 'impulse', who: 'you', n: { half: { cards: 'library', of: who }, ...(way === 'up' ? { up: true as const } : {}) }, of: libraryOf(who), dur: 'untilEOT', now: true }]),
  map(seq(player, word('exiles'), topN, lit('of their library'), opt(whereX)), ([who, , n0, , x]) => { const n = fill(n0, x); return n === null || !EXILES_TOP.includes(who) ? null : [{ op: 'impulse', who: 'you', n, of: libraryOf(who), dur: 'untilEOT', now: true }]; }),
);

const sentence = alt(seq(punct('.'), opt(word('then')), opt(punct(','))), seq(punct(','), word('then'), opt(punct(','))));
const thatCard = alt(lit('that card'), word('it'), lit('the exiled card'));
const free = alt(lit('without paying its mana cost'), lit('without paying their mana costs'));
/** "a creature spell", "an Aura spell", "an instant or sorcery spell with mana value less than or equal to ~'s power". */
const spellKind: P<ObjectFilter> = map(filterPhrase, (f) => {
  const { zone, ...rest } = f.f;
  return zone !== 'stack' || rest.controller !== undefined || rest.onStack !== undefined ? null : sortFilter(rest);
});
/** "Those cards" are cards milled only where a mill was spoken of: they may as well be a hand that was looked at. */
const milledSaid: P<true> = (t, i) => {
  // ("Those cards" are the cards spoken of last: not the milled ones once others were shown or moved.)
  const last = t.slice(0, i).flatMap((x) => (x.k === 'word' && OTHER_CARDS.has(x.w) ? [x.w] : [])).at(-1);
  return last === 'mill' || last === 'mills' ? { v: true, i } : null;
};
const OTHER_CARDS: ReadonlySet<string> = new Set(['mill', 'reveal', 'exile', 'look', 'search', 'discard', 'draw', 'return', 'choose'].flatMap((w) => [w, w + 's', w + 'es']));
/** "Exiled this way" where all that was exiled before came off the tops of libraries: each card is then its owner's, who is the player that exiled it. */
const topsExiled: P<'exiled'> = (t, i) => {
  const w = (k: number): string => { const x = t[k]; return x?.k === 'word' ? x.w : ''; };
  if (w(i) !== 'exiled') return null;
  const before = t.slice(0, i).flatMap((_, k) => (w(k) === 'exile' || w(k) === 'exiles' ? [k] : []));
  return before.length > 0 && before.every((k) => { const to = t.findIndex((x, n) => n > k && x.k === 'punct' && x.p === '.'); return t.slice(k, to).some((x) => x.k === 'word' && x.w === 'top'); }) ? { v: 'exiled', i: i + 1 } : null;
};
/** "You may cast an instant or sorcery spell with mana value X or less from among them without paying its mana cost", after cards were milled (CR 608.2g; thisWay.ts keeps it to such an ability). */
export const castMilled: P<Steps> = map(seq(lit('you may cast'), word('a', 'an'), spellKind, alt(lit('from among them'), seq(milledSaid, lit('from among those cards')), lit('from among the milled cards'), lit('from among the cards milled this way')), free), ([, , only]) =>
  [{ op: 'castNow', what: { t: 'result', of: 'milled' }, free: true, optional: true, ...(Object.keys(only).length > 0 ? { only } : {}) }]);
/** "You may cast your commander from the command zone without paying its mana cost" (CR 608.2g, 903.8): the additional {2} for each earlier time is still paid (CR 118.9d). */
export const castCommander: P<Steps> = map(seq(lit('you may cast your commander from the command zone'), free), () =>
  [{ op: 'castNow', what: { t: 'each', filter: { commander: true, owner: 'you', zone: 'command' } }, free: true, optional: true }]);
/**
 * "For each player, you may cast a card that player milled this way without paying its mana cost", after each player milled
 * (CR 608.2g): of each player's own milled cards one, in turn order (CR 101.4). A land is no spell and is never offered (CR 305.9).
 * "A spell that player exiled this way", after the tops of the libraries were exiled: of the exiled cards each player owns.
 */
export const castEachMilled: P<Steps> = map(seq(lit('for each'), word('player', 'opponent'), opt(punct(',')), lit('you may cast'), word('a', 'an'), filterPhrase, lit('that player'), alt(word('milled'), topsExiled), lit('this way'), free), ([, who, , , , f, , did]): Steps | null => {
  // ("A spell" says no more than "a card" does.)
  const { zone, ...only } = f.f;
  if (f.plural || (zone !== undefined && zone !== 'stack') || Object.keys(only).some((k) => !['types', 'subtypes', 'colors', 'supertypes', 'manaValue', 'not'].includes(k))) return null;
  return [{ op: 'eachDoes', who: who === 'player' ? 'eachPlayer' : 'eachOpponent', body: { steps: [{ op: 'castNow', what: { t: 'result', of: did === 'milled' ? 'milled' : 'exiled' }, whose: 'thatPlayer', free: true, optional: true, ...(Object.keys(only).length > 0 ? { only } : {}) }] } }];
});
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
const ifCheap: P<{ cmp: '<=' | '<' | '='; n: Quantity }> = alt(
  // Of a trigger on a spell cast, in the words sameWords.ts puts it in: "if it's a spell with lesser mana value", "if the two spells have the same mana value".
  map(seq(lit('if its mana value is'), alt(map(lit('less than'), () => '<' as const), map(lit('the same as'), () => '=' as const)), lit('that of the spell just cast')), ([, cmp]) => ({ cmp, n: { stat: 'manaValue' as const, of: { t: 'bound' as const, name: 'it' } } })),
  map(seq(alt(lit("if (that|the) spell's mana value is"), lit("if it's a spell with mana value")), alt<P<{ cmp: '<=' | '<'; n: Quantity }>[]>(
  map(seq(lit('less than'), not(lit('or equal')), quantityPhrase), ([, , n]) => ({ cmp: '<' as const, n })),
  map(alt(
  map(seq(number, lit('or less')), ([n]): Quantity => n),
  map(seq(alt(lit('less than or equal to'), lit('equal to or less than')), quantityPhrase), ([, n]) => n),
), (n) => ({ cmp: '<=' as const, n })))), ([, mv]) => mv));

type Part = { steps: Steps; /** The same said of the only card there is. */ alone?: Steps; /** Only of cards that were exiled. */ exiled?: true; /** Only right after a card was put onto the battlefield; found: with nothing asked about the card before. */ after?: 'put' | 'found'; /** The description the card looked for is called by. */ which?: string; /** It asks about the one card looked for. */ one?: true; /** Nothing of the cards is said after it. */ last?: true; /** Said of the player whose library it was, who is not you. */ theirs?: true; open?: true; done?: 'cast' | 'put' | 'offered' };
const howMany: P<{ any?: true; max?: number }> = alt<P<{ any?: true; max?: number }>[]>(
  map(word('a', 'an'), () => ({})), map(lit('any number of'), () => ({ any: true as const })), map(seq(lit('up to'), number), ([, max]) => (max < 1 ? null : { any: true as const, max })));
const casts: P<Part> = alt<P<Part>[]>(
  // "Its controller exiles cards ... until they exile a nonland card, then they may cast that card without paying its mana cost": the player whose library it was.
  map(seq(lit('they may cast'), thatCard, free), (): Part => ({ steps: [{ op: 'castNow', what: IT, free: true, optional: true, by: 'ownerOfIt' }], one: true as const, theirs: true as const, done: 'cast' as const })),
  map(seq(lit('you may cast'), thatCard, free, lit('if its mana value is'), word('odd', 'even')), ([, , , , is]) => ({ steps: [{ op: 'castNow', what: IT, free: true, optional: true, only: { manaValueIs: is as 'odd' } }], one: true as const, done: 'cast' as const })),
  map(seq(lit('you may cast'), thatCard, free, opt(ifCheap)), ([, , , mv]) => ({ steps: [{ op: 'castNow', what: IT, free: true, optional: true, ...(mv ? { mv } : {}) }], one: true as const, done: 'cast' as const })),
  // "If it's a nonland card, you may cast it without paying its mana cost."
  map(seq(lit("if it's"), word('a', 'an'), filterPhrase, punct(','), lit('you may cast'), thatCard, free), ([, , f]): Part | null => {
    const only = f.plural ? null : cardOnly(f.f);
    return only === null ? null : { steps: [{ op: 'castNow', what: ASIDE, free: true, optional: true, only }], one: true, done: 'cast' };
  }),
  // "Until end of turn, for each nonland card type, you may cast a spell of that type from among the exiled cards without paying its mana cost" (CR 611.2a).
  map(seq(lit('until end of turn'), punct(','), lit('for each nonland card type'), punct(','), lit('you may cast a spell of that type from among'), alt(word('them'), lit('the exiled cards'), lit('those cards')), opt(free)), ([, , , , , , unpaid]): Part =>
    ({ exiled: true, steps: [{ op: 'mayCast', what: ASIDE, dur: 'untilEOT', eachType: true, ...(unpaid === undefined ? {} : { free: true as const }) }] })),
  // "You may cast up to two spells from among the exiled cards ...", "any number of ... from among those cards" (CR 608.2g).
  map(seq(lit('you may cast'), howMany, alt(map(ahead(lit('(spell|spells) from')), () => ({}) as ObjectFilter), spellKind, unlikeSpells), opt(word('spell', 'spells')), lit('from among'), alt(
    map(alt(word('them'), lit('those cards')), () => false), map(alt(lit('the exiled cards'), lit('(the|those) cards exiled this way'), lit('cards exiled this way')), () => true),
    map(alt(lit('the revealed cards'), lit('(the|those) cards revealed this way'), lit('cards revealed this way')), () => 'open' as const)),
    // "..., with mana value less than or equal to the greatest power among ...": asked of each as it is cast. Without "without paying" its cost is paid now (CR 601.2h).
    opt(map(seq(lit('with mana value less than or equal to'), quantityPhrase), ([, n]) => n)), opt(free)),
  ([, n, only, , , from, most, unpaid]): Part => ({ ...(from === true ? { exiled: true as const } : from === 'open' ? { open: true as const } : {}),
    steps: [{ op: 'castNow', what: ASIDE, ...(unpaid === undefined ? {} : { free: true as const }), optional: true, ...n, ...(most === undefined ? {} : { mv: { cmp: '<=' as const, n: most } }), ...(Object.keys(only).length > 0 ? { only } : {}) }] })),
);
const ontoField = seq(lit('onto the battlefield'), opt(lit('under your control')), opt(word('tapped')), opt(map(seq(word('with'), word('a', 'an'), counterKind, lit('counter on it')), ([, , kind]) => kind)));
/** "a permanent card", "any number of nonland permanent cards with total mana value 4 or less", "from among them". */
const among: P<{ filter: ObjectFilter; many: boolean; atMost?: { stat: 'power' | 'toughness' | 'manaValue'; n: Quantity } }> = (t, i, c) => {
  // "Any number of those permanent cards": those looked for.
  const those = map(seq(lit('any number of those'), filterPhrase), ([, f]) => { const filter = cardOnly(f.f); return filter === null || !f.plural ? null : { filter, many: true }; })(t, i, c);
  if (those) return those;
  const kind: P<{ filter: ObjectFilter; many: boolean }> = map(seq(alt(map(lit('any number of'), () => true), map(word('a', 'an'), () => false)), filterPhrase, lit('from among'), alt(word('them'), lit('those cards'))), ([many, f]) => {
    const filter = cardOnly(f.f);
    return filter === null || f.plural !== many ? null : { filter, many };
  });
  const limited = withTogether(kind, t, i, c);
  if (limited) {
    const most = limited.limit.atMost;
    // The limit of a choice is an amount; that of a target has what is worked out beside its number (TargetReq.atMost).
    return limited.v.many && most ? { v: { ...limited.v, atMost: { stat: most.stat, n: most.by ?? most.n } }, i: limited.i } : null;
  }
  return kind(t, i, c);
};
const puts: P<Part> = alt<P<Part>[]>(
  // "If it's a land card, you may put it onto the battlefield tapped."
  map(seq(lit("if it's"), word('a', 'an'), filterPhrase, punct(','), lit('you may put it'), ontoField), ([, , f, , , [, , tapped, kind]]): Part | null => {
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
  // "... onto the battlefield tapped. If you don't, put a card from among them into your hand": seen by nobody else, so which it is stays with the player.
  map(seq(lit('you may put'), among, ontoField, punct('.'), lit("if you don't"), opt(punct(',')), lit('put a card from among them into your hand')), ([, g, [, , tapped, kind]]): Part | null => (g.many || kind ? null : { steps: [
    { op: 'chooses', who: 'you', filter: g.filter, n: 1, upTo: true, aside: true }, { op: 'move', what: IT, to: 'battlefield', under: 'you', ...(tapped ? { tapped: true as const } : {}) },
    { op: 'if', cond: { c: 'not', cond: { c: 'result', of: 'entered' } }, then: { steps: [{ op: 'chooses', who: 'you', filter: {}, n: 1, aside: true }, { op: 'move', what: IT, to: 'hand' }] } }] })),
  // "If that card has mana value 3 or less, it enters with three additional +1/+1 counters on it" (CR 614.1c).
  map(seq(lit('you may put'), among, ontoField, punct('.'), lit('if that card has mana value'), number, lit('or less'), punct(','), lit('it enters with'), number, word('additional'), counterKind, lit('counters on it')), ([, g, [, , tapped, kind], , , mv, , , , n, , more]): Part | null => (g.many || kind ? null : { steps: [
    { op: 'chooses', who: 'you', filter: g.filter, n: 1, upTo: true, aside: true },
    { op: 'move', what: IT, to: 'battlefield', under: 'you', ...(tapped ? { tapped: true as const } : {}), counters: { kind: more, n }, countersIf: { manaValue: ['<=', mv] } }] })),
  map(seq(alt(map(lit('you may put'), () => true), map(word('put'), () => false)), among, ontoField), ([may, g, [, , tapped, kind]]): Part | null => ({
    // One that must be put there: only told from cards everyone sees.
    ...(!may && !g.many ? { open: true as const } : {}),
    steps: [{ op: 'chooses', who: 'you', filter: g.filter, n: g.many ? 99 : 1, ...(!may && !g.many ? {} : { upTo: true as const }), aside: true, ...(g.atMost ? { atMost: g.atMost } : {}) },
      { op: 'move', what: IT, to: 'battlefield', under: 'you', ...(tapped ? { tapped: true as const } : {}), ...(kind ? { counters: { kind, n: 1 } } : {}) }],
  })),
  // Into the hand without a word on showing them: only of cards everyone has seen already.
  map(seq(lit('you may put'), among, lit('into your hand')), ([, g]): Part => ({ steps: [{ op: 'chooses', who: 'you', filter: g.filter, n: g.many ? 99 : 1, upTo: true, aside: true, ...(g.atMost ? { atMost: g.atMost } : {}) }, { op: 'move', what: IT, to: 'hand' }], open: true })),
);
/** "If you don't cast it, put it into your hand", "... put it on the bottom of your library", "... draw a card" with the card left where it is. */
const oneTo: P<Extract<StepIR, { op: 'putRest' }>['to']> = alt(map(lit('into your hand'), () => 'hand' as const), map(lit('into your graveyard'), () => 'graveyard' as const), map(lit('on the bottom of your library'), () => 'bottom' as const));
const notCast = seq(alt(seq(lit("if you don't cast"), thatCard, opt(lit('this way'))), lit("if you don't"), word('otherwise')), opt(punct(',')));
const ifNot: P<Part> = alt<P<Part>[]>(
  map(seq(notCast, word('put'), thatCard, oneTo), ([, , , to]) => ({ steps: [{ op: 'putRest', to, hits: true }], one: true as const })),
  // (Never "otherwise": after "if it's a land card, you may put it onto the battlefield" that is said of the card, not of a casting.)
  map(seq(lit("if you don't cast"), thatCard, opt(lit('this way')), opt(punct(',')), lit('draw a card')), () => ({ steps: [{ op: 'if', cond: { c: 'not', cond: { c: 'result', of: 'cast' } }, then: { steps: [{ op: 'draw', who: 'you', n: 1 }] } }], one: true as const, last: true as const })),
);
/** "If you don't put it onto the battlefield, put it into your hand": it was no such card, or was not wanted there. */
const notPut: P<Part> = map(seq(lit("if you don't put"), alt(word('it'), lit('(the|that) card')), lit('onto the battlefield , put'), thatCard, lit('into your hand')), () => ({ steps: [{ op: 'putRest', to: 'hand', hits: true }], one: true as const, after: 'put' as const, last: true as const }));
/** "If you don't put the card onto the battlefield, you may put it on the bottom of your library": when it is still where it was. */
const notPutMay: P<Part> = map(seq(lit("if you don't put"), alt(word('it'), lit('(the|that) card')), lit('onto the battlefield , you may put'), thatCard, oneTo), ([, , , , to]) =>
  ({ steps: [{ op: 'if', cond: { c: 'stillThere' }, then: { steps: [{ op: 'may', who: 'you', body: { steps: [{ op: 'putRest', to, hits: true }] } }] } }], one: true as const, after: 'put' as const, last: true as const }));
const suspended: P<Part> = map(suspendsThat, (steps) => ({ steps, one: true as const, exiled: true as const, last: true as const }));
/** "If that card is still on top of your library, draw a card." */
const stillOnTop: P<Part> = map(lit('if that card is still on top of your library , draw a card'), () => ({ steps: [{ op: 'if', cond: { c: 'stillThere' }, then: { steps: [{ op: 'draw', who: 'you', n: 1 }] } }], one: true as const, last: true as const }));
const theRest = alt(
  // All that are still where they were left: a card cast or put somewhere else is not one of them.
  lit("all cards revealed this way that weren't put onto the battlefield"), lit('all revealed cards not cast this way'), lit('the exiled cards not cast this way'), lit('the revealed cards'), lit('all cards revealed this way'),
  seq(alt(lit('the rest'), lit('the others'), lit('the other cards')), opt(alt(lit('of those cards'), lit('of the revealed cards'), lit('of the exiled cards')))),
  lit("the exiled cards that weren't cast this way"), lit("all cards exiled this way that weren't cast"), lit('all exiled cards not cast this way'),
);
const restTo: P<Extract<StepIR, { op: 'putRest' }>['to']> = alt(
  map(seq(lit('on the bottom'), opt(lit('of (your|their|that) library')), lit('in a random order')), () => 'bottomRandom' as const),
  map(seq(lit('on the bottom'), opt(lit('of (your|their) library')), opt(lit('in any order'))), () => 'bottom' as const),
  map(lit('into (your|their) graveyard'), () => 'graveyard' as const),
  map(lit('into (your|their) hand'), () => 'hand' as const),
);
const rest: P<Part> = map(seq(opt(alt(lit('that player'), word('they'))), word('put', 'puts'), theRest, restTo), ([, , , to]) => ({ steps: [{ op: 'putRest', to }], last: true as const }));

/** "~ deals damage equal to that card's mana value to any target", "~ gets +X/+0 until end of turn, where X is that card's mana value": of the card looked for, which stays where it is. */
const itsValue = seq(alt(lit("that card's"), word('its')), lit('mana value'));
const VALUE: Quantity = { stat: 'manaValue', of: IT };
const measured: P<Part> = alt<P<Part>[]>(
  map(seq(alt(lit('~'), word('it')), word('deals'), lit('damage equal to'), itsValue, word('to'), alt(aimedThere, target)), ([, , , , , to]): Part => ({ steps: [{ op: 'damage', n: VALUE, to }], one: true })),
  map(seq(alt(map(lit('~'), (): Ref => ({ t: 'self' })), aimedThere), word('gets'), ptChange, lit('until end of turn'), punct(','), lit('where x is'), itsValue), ([what, , [p, t]]): Part | null => {
    const of = (q: Quantity): Quantity | null => (typeof q === 'number' ? q : JSON.stringify(q) === '{"x":true}' ? VALUE : JSON.stringify(q) === '{"times":-1,"of":{"x":true}}' ? { times: -1, of: VALUE } : null);
    const [a, b] = [of(p), of(t)];
    return a === null || b === null ? null : { steps: [{ op: 'pump', what, p: a, t: b, dur: 'untilEOT' }], one: true };
  }),
);
/** "Put the nonland card into your hand and the rest ...": the one looked for (the description is checked against it where it is read). */
const toHand: P<Part> = map(seq(word('put'), alt(thatCard, map(seq(word('the'), filterPhrase), ([, f]) => { const g = f.plural ? null : cardOnly(f.f); return g === null ? null : JSON.stringify(g); })), lit('into your hand')), ([, which]): Part => ({ steps: [{ op: 'putRest', to: 'hand', hits: true }], one: true, after: 'found', ...(typeof which === 'string' ? { which } : {}) }));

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
    const r = seq(sentence, longest(casts, puts, ifNot, notPut, notPutMay, stillOnTop, suspended, measured, toHand, rest))(t, at, c) ?? (parts > 0 ? seq(word('and'), map(seq(theRest, restTo), ([, to]): Part => ({ steps: [{ op: 'putRest', to }], last: true })))(t, at, c) : null);
    if (!r) break;
    const part = r.v[1];
    // "That card" is the one looked for, and "if you don't" answers what was offered just before.
    if (part.one && !head.v.found) break;
    if (part.open && !head.v.open) break;
    if (part.theirs && head.v.mine !== false) break;
    if (part.exiled && !exiled) break;
    if (part.after === 'found' && (before !== undefined || head.v.stays || (part.which !== undefined && !(steps[0]?.op === 'revealUntil' && JSON.stringify(steps[0].until) === part.which)))) break;
    if (part.after === 'put' && before !== 'offered' && !putOne(steps[steps.length - 1])) break;
    const said = part.steps[0];
    if (said?.op === 'castNow' && said.only?.manaValueX !== undefined) {
      // "With mana value X or less", where X is how many cards were taken off the library.
      const first = steps[0];
      const x = first?.op === 'impulse' || first?.op === 'look' ? first.n : undefined;
      if (x === undefined || typeof x === 'number' || said.mv) break;
      const { manaValueX: cmp, ...only } = said.only;
      const { only: _only, ...cast } = said;
      // What X is was settled as the cards were taken (CR 608.2h): the library it may count is another one afterwards.
      // (A count made from the announced X, "twice X", "X plus two", leaves X what it is: CR 107.3a.)
      const live = !JSON.stringify(x).includes('{"x":true}');
      if (live) steps[0] = { ...(first as Extract<StepIR, { op: 'impulse' | 'look' }>), keepsX: true };
      part.steps = [{ ...cast, mv: { cmp, n: live ? { bound: 'takenX' } : 'x' in x ? x : { x: true } }, ...(Object.keys(only).length > 0 ? { only } : {}) }];
    }
    const answers = part.steps[0]?.op === 'putRest' && part.steps[0].hits === true && part.after === undefined;
    if (answers !== (before === 'cast') && answers) break;
    if (part.steps[0]?.op === 'if' && JSON.stringify(part.steps[0].cond) === '{"c":"not","cond":{"c":"result","of":"cast"}}' && before !== 'cast') break;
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
const piles: P<Steps> = map(seq(lit('reveal the top'), amount, lit('cards of your library'), opt(seq(opt(punct(',')), whereX)), sentence, lit('an opponent separates those cards into two piles'), sentence, lit('put one pile into your hand and the other into your graveyard')),
  ([, n, , x]) => (x === undefined ? true : typeof n === 'object' && 'x' in n) ? [{ op: 'look', who: 'you', zone: 'library', n: x ? x[1] : n, reveal: true }, { op: 'choosePlayer', from: 'opponent' }, { op: 'piles', one: 'hand', other: 'graveyard' }] : null);

/** "You may reveal the top card of your library. If you do, you may cast that card ...": all of it only when it was revealed. */
const mayReveal: P<Steps> = (t, i, c) => {
  const said = seq(lit('you may'), ahead(seq(lit('reveal the top card of your library'), punct('.'), lit('if you do'), punct(','))))(t, i, c);
  if (!said) return null;
  const stop = t.findIndex((tk, k) => k > said.i && tk.k === 'punct' && tk.p === '.');
  const r = taken([...t.slice(0, stop + 1), ...t.slice(stop + 5)], said.i, c);
  return r && r.i > stop + 1 ? { v: [{ op: 'may', who: 'you', body: { steps: r.v } }], i: r.i + 4 } : null;
};

/** Instructions of several sentences (effect.ts acrossSentences tries them after the shorter wordings). */
export const asideAcross: P<Steps> = alt(taken, mayReveal, untilAlone, piles, pilesAcross);
