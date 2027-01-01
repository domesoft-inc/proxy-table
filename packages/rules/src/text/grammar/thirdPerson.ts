// Instructions told of another player in the third person ("that player searches their library",
// "discards their hand", "sacrifices all creatures they control"), and a subject that carries on
// over a comma ("that player loses 3 life, searches ..., then shuffles"), CR 608.2c.
import type { PlayerRef, Quantity, Ref, StepIR } from '../../ir.js';
import type { Token } from '../lexer.js';
import { lex } from '../lexer.js';
import type { P } from './kit.js';
import { alt, lit, map, opt, punct, seq, word } from './kit.js';
import { anotherOr, bareSearch, filterPhrase } from './filter.js';
import { PLAYER_WORDS, player } from './player.js';
import { amount, count, thatMany, whereLetter } from './quantity.js';

type Steps = StepIR[];

/** One player the engine can find without a target of its own: who may be told to search a library. */
const SEARCHERS: readonly PlayerRef[] = ['you', 'thatPlayer', 'controllerOfIt', 'ownerOfIt', 'defendingPlayer'];
/** One player, never a group: "their hand" is one hand. */
const ONE_PLAYER: readonly PlayerRef[] = ['thatPlayer', 'targetPlayer', 'targetOpponent', 'controllerOfIt', 'ownerOfIt', 'defendingPlayer'];

/** Verbs that go on with the subject of the clause before: "..., searches", "..., then shuffles". */
const CARRIED_VERBS: ReadonlySet<string> = new Set(['searches', 'shuffles', 'discards', 'draws', 'loses', 'gains', 'sacrifices', 'mills', 'creates', 'scries', 'surveils', 'puts', 'returns', 'gets', 'exiles']);

/** "Target player" and "target opponent" as a reference, by the name steps told to a player have for them. */
export const aimedPlayer = (r: Extract<Ref, { t: 'target' }>): 'targetPlayer' | 'targetOpponent' | undefined =>
  (r.req.what !== 'player' ? undefined : r.req.text === 'target player' ? 'targetPlayer' : r.req.text === 'target opponent' ? 'targetOpponent' : undefined);

/**
 * The words of the player a step was told of, as tokens placed at offset at, when the token after
 * them is a verb that carries that subject on; null otherwise. A clause that then reads with them
 * in front reads the same player (a targeted player is one target however often it is named, CR 115.1).
 */
export function carriedSubject(before: StepIR | undefined, verb: Token | undefined, at: number): Token[] | null {
  if (!before || !verb || verb.k !== 'word' || !CARRIED_VERBS.has(verb.w)) return null;
  // "Target creature's controller sacrifices it and draws a card": that player, not you (CR 608.2c).
  if (before.op === 'sacrifice' && before.byController) return lex(PLAYER_WORDS.controllerOfIt).map((tk) => ({ ...tk, from: at, to: at }));
  // "Target opponent creates a Treasure token and loses 1 life": whose token it is.
  if (before.op === 'token') return before.under === undefined || before.under === 'you' ? null : lex(PLAYER_WORDS[before.under]).map((tk) => ({ ...tk, from: at, to: at }));
  // "The owner of target permanent shuffles it into their library, then draws two cards": that owner.
  if (before.op === 'shuffleInto' && (before.what.t === 'target' || before.what.t === 'it')) return lex(PLAYER_WORDS.ownerOfIt).map((tk) => ({ ...tk, from: at, to: at }));
  // "Target opponent gets a poison counter, then mills six cards": the player who got it.
  if (before.op === 'counters') {
    const p = before.on.t === 'player' ? before.on.p : before.on.t === 'target' ? aimedPlayer(before.on) : undefined;
    return p === undefined || p === 'you' ? null : lex(PLAYER_WORDS[p]).map((tk) => ({ ...tk, from: at, to: at }));
  }
  if (!('who' in before) || before.who === undefined || before.who === 'you' || before.op === 'may' || before.op === 'pay') return null;
  return lex(PLAYER_WORDS[before.who]).map((tk) => ({ ...tk, from: at, to: at }));
}

/** "... and loses 1 life", "..., then discards a card": more is told of the player the words before it named. */
export const goesOn: P<unknown> = seq(opt(punct(',')), opt(word('and')), opt(word('then')), word(...CARRIED_VERBS));
/** Verbs only somebody else is told by: an order to you never reads "loses 1 life". */
const OF_OTHERS: ReadonlySet<string> = new Set(['searches', 'shuffles', 'discards', 'draws', 'loses', 'gains', 'mills', 'creates', 'scries', 'surveils', 'sacrifices']);
/** An instruction in the third person with nobody named, read as though you were told. */
export const takenForYou = (verb: Token | undefined, read: readonly StepIR[]): boolean => verb?.k === 'word' && OF_OTHERS.has(verb.w)
  && read.some((s) => (s.op === 'token' ? s.under === undefined || s.under === 'you' : 'who' in s && s.who === 'you'));

/** "a", "two", "up to two". */
const searchCount: P<{ n: Quantity; upTo?: true }> = alt<P<{ n: Quantity; upTo?: true }>[]>(map(seq(lit('up to'), amount), ([, n]) => ({ n, upTo: true as const })), map(count, (n) => ({ n })));

const putWhere = alt(
  map(seq(lit('onto the battlefield'), opt(word('tapped'))), ([, tapped]) => ({ to: 'battlefield' as const, tapped: tapped !== undefined })),
  map(lit('into (your|their) hand'), () => ({ to: 'hand' as const, tapped: false })),
);

/** "Search your library for a basic land card, reveal it, put it into your hand" and the same told of one other player (CR 701.23). */
export const search: P<Steps> = map(
  seq(opt(player), word('search', 'searches'), lit('(your|their) library for'), searchCount, filterPhrase, opt(whereLetter),
    opt(seq(opt(punct(',')), opt(word('and')), word('reveal', 'reveals'), word('it', 'them', 'that'))), opt(punct(',')), opt(word('and')),
    word('put', 'puts'), word('it', 'them', 'that', 'those'), opt(word('card', 'cards')), putWhere),
  ([p, verb, , said, f, letter, reveal, , , , , , where]): Steps | null => {
    const who = p ?? 'you';
    const n0 = said.n;
    // "for up to X basic land cards, where X is ..., put them": the X is what was said here.
    const isX = typeof n0 === 'object' && 'x' in n0;
    if (letter && !(isX && letter.letter === 'x')) return null;
    const n = letter ? letter.q : n0;
    // "you search", "that player searches": the verb agrees with who is told.
    if (!SEARCHERS.includes(who) || (who === 'you') !== (verb === 'search')) return null;
    const filter = { ...f.f };
    if (filter.zone === undefined || filter.zone === 'library') delete filter.zone;
    else return null;
    return [{ op: 'search', who, filter, to: where.to, n, ...(reveal ? { reveal: true as const } : {}), ...(where.tapped ? { tapped: true as const } : {}), ...bareSearch(filter, said.upTo) }];
  },
);

export const shuffle: P<Steps> = alt<P<Steps>[]>(
  // "You may have that player shuffle": the choice is yours, the library theirs.
  map(seq(lit('have that player'), word('shuffle', 'shuffles'), opt(alt(lit('that library'), lit('their library')))), (): Steps => [{ op: 'shuffle', who: 'thatPlayer' }]),
  // "You may have that player shuffle", once "you may have" is read.
  map(lit('that player shuffle'), (): Steps => [{ op: 'shuffle', who: 'thatPlayer' }]),
  map(seq(player, word('shuffles'), opt(lit('their library'))), ([p]): Steps | null => (p === 'you' ? null : [{ op: 'shuffle', who: p }])),
  map(alt(lit('shuffle your library'), lit('shuffle')), (): Steps => [{ op: 'shuffle', who: 'you' }]),
);

/** "That player discards their hand": every card in it, counted as the instruction runs (CR 608.2h). */
export const discardsHand: P<Steps> = map(seq(player, word('discards'), lit('their hand')), ([p]): Steps | null =>
  // Of several players each discards every card of their own hand.
  (ONE_PLAYER.includes(p) ? [{ op: 'discard', who: p, n: { cards: 'hand', of: p } }] : p === 'eachPlayer' || p === 'eachOpponent' ? [{ op: 'discard', who: p, n: 0, all: true }] : null));

type Sacrifice = Extract<StepIR, { op: 'playerSacrifices' }>;
type Given = Pick<Sacrifice, 'filter' | 'n' | 'all' | 'greatest' | 'greatestOf' | 'share'>;
const SHARES: Readonly<Record<string, number>> = { half: 2, third: 3, quarter: 4, fourth: 4, fifth: 5, tenth: 10 };

/** What one player gives up: "a land", "two creatures", "all legendary creatures", each with an optional "they control". */
export const given: P<Given> = alt<P<Given>[]>(
  // "a creature with the greatest power among creatures they control": one of those tied for it.
  map(seq(count, filterPhrase, alt(lit('with the greatest power among creatures they control'), lit('with the greatest power among creatures that player controls'))), ([n, f]): Given => ({ filter: f.f, n, greatest: 'power' })),
  // "... among permanents they control": one that is no creature may have the greatest, and then no creature has it.
  map(seq(count, filterPhrase, lit('with the greatest mana value among'), word('creatures', 'permanents'), lit('they control')), ([n, f, , among]): Given | null =>
    (JSON.stringify(f.f) === '{"types":["creature"]}' ? { filter: f.f, n, greatest: 'manaValue', ...(among === 'permanents' ? { greatestOf: {} } : {}) } : null)),
  // "half the creatures they control of their choice, rounded up", "a tenth of ..." (CR 107.1a).
  map(seq(alt(word('half'), map(seq(word('a'), word('third', 'quarter', 'fourth', 'fifth', 'tenth')), ([, w]) => w)), opt(word('of')), word('the'), filterPhrase, opt(lit('they control')), opt(lit('of their choice')), punct(','), word('rounded'), word('up', 'down')), ([w, , , f, , , , , way]): Given | null =>
    (f.plural ? { filter: f.f, n: 0, share: { of: SHARES[w] as number, up: way === 'up' } } : null)),
  map(seq(word('all'), filterPhrase, lit('they control that are one or more colors')), ([, f]): Given | null => (f.f.not || f.f.colorless ? null : { filter: { ...f.f, not: { colorless: true } }, n: 0, all: true })),
  // (Of a creature alone too: a planeswalker may have the greatest, and then no creature has it.)
  map(seq(count, filterPhrase, lit('with the greatest mana value among creatures and planeswalkers they control')), ([n, f]): Given =>
    ({ filter: f.f, n, greatest: 'manaValue', ...(JSON.stringify(f.f) === '{"types":["creature","planeswalker"]}' ? {} : { greatestOf: { types: ['creature', 'planeswalker'] } }) })),
  map(seq(word('all'), filterPhrase, opt(lit('they control'))), ([, f]): Given => ({ filter: f.f, n: 0, all: true })),
  // "a permanent of their choice that shares a card type with it": with what you sacrificed just before, as it last was
  // (quantity.ts SACRIFICED); text/settleMore.ts leaves it by hand where nothing was.
  map(seq(count, filterPhrase, lit('of their choice that (share|shares) a'), word('card', 'creature'), lit('type with it')), ([n, f, , kind]): Given | null =>
    (f.f.sharesTypeWith ? null : { filter: { ...f.f, sharesTypeWith: { t: 'bound', name: 'sacrificed' }, ...(kind === 'card' ? { cardTypes: true as const } : {}) }, n })),
  map(seq(count, filterPhrase, opt(alt(lit('they control'), lit('of their choice')))), ([n, f]): Given => ({ filter: f.f, n })),
  // "Sacrifices that many permanents of their choice": as many as the event, or what was just done, says (compile.ts settleAmount).
  map(seq(thatMany, filterPhrase, opt(alt(lit('they control'), lit('of their choice')))), ([n, f]): Given | null => (f.plural ? { filter: f.f, n } : null)),
  map(anotherOr, (filter): Given => ({ filter, n: 1 })),
  map(seq(word('another'), filterPhrase), ([, f]): Given | null => (f.plural ? null : { filter: { ...f.f, other: true }, n: 1 })),
);

/**
 * "Each opponent sacrifices a creature", "sacrifice two lands", "that player sacrifices a land and
 * a nonland permanent they control", "target opponent sacrifices all legendary creatures they
 * control": the player chooses which (CR 701.21); with "all" there is nothing to choose.
 */
export const playerSacrifices: P<Steps> = map(
  seq(opt(alt(player, map(lit('each other player'), () => 'eachOpponent' as const))), word('sacrifice', 'sacrifices'), given, opt(seq(word('and'), given))),
  ([p, verb, first, more]): Steps | null => {
    const who = p ?? 'you';
    // With nobody named it is an order to you: "sacrifice a creature".
    if (p === undefined && verb !== 'sacrifice') return null;
    const out: Steps = [];
    for (const g of [first, ...(more ? [more[1]] : [])]) {
      // "all" of yourself only where it says whose: "sacrifice all creatures you control".
      if (g.all && who === 'you' && g.filter.controller !== 'you') return null;
      if (g.all || g.share || more) {
        // Their own permanents only (CR 701.21a): a filter that names anybody else's is not read.
        const c = g.filter.controller;
        if (c !== undefined && !(who === 'you' ? c === 'you' : c === 'thatPlayer')) return null;
        if (g.filter.zone !== undefined && g.filter.zone !== 'battlefield') return null;
      }
      const { controller: _mine, ...bare } = g.filter;
      out.push({ op: 'playerSacrifices', who, filter: g.all && who === 'you' ? bare : g.filter, n: g.n, ...(g.all ? { all: true as const } : {}), ...(g.greatest ? { greatest: g.greatest } : {}), ...(g.greatestOf ? { greatestOf: g.greatestOf } : {}), ...(g.share ? { share: g.share } : {}) });
    }
    return out;
  },
);
