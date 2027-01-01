// Wordings of the most played cards that stand in no other file, each read in general, after mostPlayed.ts and playedNext.ts.
import type { PileFate, Quantity, StepIR } from '../../ir.js';
import { filterPhrase, sortFilter } from './filter.js';
import type { P } from './kit.js';
import { ahead, alt, lazy, lit, many, map, number, opt, punct, seq, word } from './kit.js';
import { HELD } from './mostPlayed.js';
import { counterKind } from './counterWords.js';
import { objectRef, target } from './target.js';
import { untilWhat } from './library.js';
import { duration } from './duration.js';

type Steps = StepIR[];
const IT = { t: 'it' as const };
const dot = punct('.');
const comma = opt(punct(','));

const into: P<PileFate> = map(seq(word('into'), word('your'), word('hand', 'graveyard')), ([, , w]) => w as PileFate);
/** "Choose an opponent. They look at the top four cards of your library and separate them into a face-down pile and a face-up pile. Put one pile into your hand and the other into your graveyard" (CR 701.33). */
const theyPile: P<Steps> = map(seq(alt(seq(lit('choose an opponent'), dot, lit('they look')), lit('an opponent looks')), lit('at the top'), number, lit('cards of your library and'), word('separate', 'separates'),
  lit('them into a face-down pile and a face-up pile'), dot, lit('put one pile'), into, lit('and the other'), into), ([, , n, , , , , , one, , other]): Steps | null =>
  (one === other ? null : [{ op: 'choosePlayer', from: 'opponent' }, { op: 'look', who: 'you', zone: 'library', n, by: 'thatPlayer' }, { op: 'piles', secret: true, one, other }]));

/** "Each player exiles all but the bottom six cards of their library face down": nobody may look at them (CR 406.3). */
const allButBottom: P<Steps> = map(seq(alt(map(lit('each player exiles'), () => 'eachPlayer' as const), map(lit('each opponent exiles'), () => 'eachOpponent' as const)), lit('all but the bottom'),
  alt(map(word('card'), () => 1), map(seq(number, word('cards')), ([n]) => n)), lit('of their library'), opt(lit('face down'))), ([who, , n, , down]): Steps =>
  [{ op: 'eachDoes', who, body: { steps: [{ op: 'exile', what: { t: 'top', who: 'thatPlayer', n: { minus: [{ cards: 'library', of: 'thatPlayer' }, n] } }, ...(down ? { faceDown: true as const } : {}) }] } }]);

/** "The owner of target creature shuffles it into their library. Then that player discovers X, where X is its mana value" (CR 701.57a): what it was as it left (CR 608.2h). */
const ownerDiscovers: P<Steps> = map(seq(lit('the owner of'), lazy(() => target), lit('shuffles it into their library'), dot, opt(word('then')), lit('that player discovers'),
  alt(map(seq(word('x'), comma, lit('where x is its mana value')), () => 'mv' as const), number)), ([, what, , , , , n]): Steps | null =>
  (what.t !== 'target' || what.req.what !== 'object' || what.req.max !== 1 || (what.req.filter?.zone ?? 'battlefield') !== 'battlefield' ? null : [{ op: 'aim', what }, { op: 'eachDoes', who: 'ownerOfIt', body: { steps: [
    { op: 'hold', what: IT }, { op: 'shuffleInto', what: IT }, { op: 'discover', n: n === 'mv' ? { stat: 'manaValue', of: { t: 'bound', name: HELD } } : n, who: 'thatPlayer' }] } }]));

/** "Exile the bottom card of each opponent's library face down. For as long as those cards remain exiled, you may look at them, you may cast permanent spells from among them, and you may spend mana as though ..." (CR 406.3, 609.4b). */
const bottomsToCast: P<Steps> = map(seq(lit("exile the bottom card of each opponent's library face down"), dot, lit('for as long as those cards remain exiled'), comma, lit('you may look at them'), comma, lit('you may cast'), filterPhrase,
  lit('from among them'), comma, lit('and you may spend mana as though it were mana of any color to cast those spells')), ([, , , , , , , f]): Steps | null =>
  (f.f.zone !== undefined && f.f.zone !== 'stack' ? null : [{ op: 'impulse', who: 'you', n: 1, of: { t: 'player', p: 'eachOpponent' }, end: 'bottom', dur: 'permanent', faceDown: true, castOnly: true, anyMana: 'color',
    only: sortFilter((({ zone: _z, ...rest }) => rest)(f.f)) }]));

/** "They exile the top card of their library. They may play it this turn": the player spoken of, with their own cards. */
const theirTop = alt(map(lit('the top card'), () => 1), map(seq(lit('the top'), number, word('cards')), ([, n]) => n));
const theyMay = seq(lit('they may play'), alt(word('it', 'them'), lit('that card'), lit('those cards')), lit('this turn'));
const they = alt(word('they'), lit('that player'));
const impulseOfTheirs = (n: number): StepIR => ({ op: 'impulse', who: 'thatPlayer', n, dur: 'untilEOT' });
const theyPlay: P<Steps> = map(seq(they, word('exile', 'exiles'), theirTop, lit('of their library'), dot, theyMay), ([, , n]): Steps => [impulseOfTheirs(n)]);
/** "The next time they would draw a card this turn, instead they exile the top card of their library. They may play it this turn" (CR 614.1a, 614.11): one draw of that player's. */
const nextDrawn: P<Steps> = map(seq(lit('the next time'), they, lit('would draw a card this turn'), comma, opt(word('instead')), they, word('exile', 'exiles'), theirTop, lit('of their library'), opt(word('instead')), dot, theyMay), ([, , , , a, , , n, , b]): Steps | null =>
  ((a === undefined) === (b === undefined) ? null : [{ op: 'replace', rep: { event: 'draw', match: { drawer: 'thatPlayer' }, apply: { k: 'instead', effect: { steps: [impulseOfTheirs(n)] } } }, dur: 'untilEOT', once: true }]));

/** "Destroy one of them chosen at random" (CR 608.2d): of those just chosen; the generator picks. */
const oneAtRandom: P<Steps> = map(seq(word('destroy', 'exile', 'sacrifice'), alt(lit('one of them chosen at random'), lit('one of them at random'), lit('one of those permanents chosen at random'))), ([verb]): Steps =>
  [{ op: 'chooses', who: 'you', filter: {}, n: 1, outOf: IT, random: true }, { op: verb as 'destroy', what: IT }]);

/** "That player exiles that many cards from the top of their library. You may play lands from among those cards for as long as they remain exiled" (CR 406.1, 611.2a). */
const theirsToPlay: P<Steps> = map(seq(lit('that player exiles'), alt<P<Quantity>[]>(map(lit('that many cards from the top'), (): Quantity => ({ bound: 'amount' })), map(seq(lit('the top'), number, word('cards')), ([, n]): Quantity => n)), lit('of their library'), dot,
  lit('you may'), word('play', 'cast'), filterPhrase, lit('from among those cards for as long as they remain exiled')), ([, n, , , , verb, f]): Steps | null => {
  const { zone, ...only } = f.f;
  const lands = JSON.stringify(only) === '{"types":["land"]}';
  if (!f.plural || (zone !== undefined && zone !== 'stack' && zone !== 'battlefield') || only.controller !== undefined || (verb === 'play') !== lands) return null;
  return [{ op: 'impulse', who: 'you', of: { t: 'player', p: 'thatPlayer' }, n, dur: 'permanent', only, ...(lands ? {} : { castOnly: true as const }) }];
});

/** "Exile the top card of your library. You may play that card this turn. You may cast Equipment spells this way without paying their mana costs" (CR 118.9): a second leave, for spells of that kind only. */
const freeOfKind: P<Steps> = map(seq(lit('exile the top card of your library'), alt(dot, punct(',')), lit('you may play'), alt(lit('that card'), word('it')), lit('this turn'), dot, lit('you may cast'), filterPhrase, lit('this way without paying their mana costs')), ([, , , , , , , f]): Steps | null => {
  const { zone, ...only } = f.f;
  return !f.plural || zone !== 'stack' || only.controller !== undefined ? null : [{ op: 'impulse', who: 'you', n: 1, dur: 'untilEOT' }, { op: 'mayCast', what: IT, dur: 'untilEOT', free: true, only: sortFilter(only) }];
});

/** "Exile cards from the top of your library until you exile X permanent cards, where X is .... Put those permanent cards onto the battlefield" (CR 406.3). */
const exilesUntilPuts: P<Steps> = map(seq(lit('exile cards from the top of your library until you exile'), lazy(() => untilWhat), dot, word('put'), alt(map(lit('those cards'), () => null), map(seq(word('those'), filterPhrase), ([, f]) => f)), lit('onto the battlefield')), ([, u, , , f]): Steps | null => {
  if (u.n === undefined) return null;
  if (f) { const { zone: _z, ...only } = f.f; if (!f.plural || JSON.stringify(sortFilter(only)) !== JSON.stringify(sortFilter(u.until))) return null; }
  return [{ op: 'revealUntil', who: 'you', until: u.until, n: u.n, exiles: true, to: 'exile', rest: 'aside' }, { op: 'move', what: IT, to: 'battlefield' }];
});

/** "Each player exiles the top card of their library. Until your next end step, each player may play the card they exiled this way": each their own. */
const eachOwnToPlay: P<Steps> = map(seq(lit('each player exiles the top card of their library'), dot, duration, comma, lit('each player may play the card they exiled this way')), ([, , dur]): Steps | null =>
  (!['untilEOT', 'untilYourNextTurn', 'untilEndOfYourNextTurn', 'untilYourNextEndStep'].includes(dur) ? null
    : [{ op: 'impulse', who: 'you', n: 1, of: { t: 'player', p: 'eachPlayer' }, dur: 'untilEOT', now: true }, { op: 'mayCast', what: IT, dur: dur as 'untilEOT', play: true, owners: true }]));

/** "That creature's controller may have ~ deal 1 damage to it" (CR 608.2d): the one spoken of before it, asked of whoever controls it. */
const theirsMayHurt: P<Steps> = map(seq(lit("that creature's controller may have ~ deal"), number, lit('damage to it')), ([, n]): Steps =>
  [{ op: 'may', who: 'controllerOfIt', body: { steps: [{ op: 'damage', n, to: IT }] } }]);

/** "Choose a land you control. Search your library for up to two basic land cards with the same name as that land, put them onto the battlefield tapped, then shuffle" (CR 201.2a), also after "if you do". */
export const chosenNamesakes = (clause: P<Steps>): P<Steps> => map(seq(lit('choose (a|an)'), filterPhrase, dot, ahead(word('search')), clause, comma, lit('then shuffle')), ([, f, , , found]): Steps | null => {
  const { controller: _whose, zone: _where, ...rest } = f.f;   // ("Chooses" alone is from what you control.)
  const only = sortFilter(rest);
  return f.plural || f.f.controller !== 'you' || (f.f.zone !== undefined && f.f.zone !== 'battlefield') || !/"(?:sameName|sharesNameWith)":\{"t":"it"/.test(JSON.stringify(found)) ? null
    : [{ op: 'chooses', who: 'you', filter: only, n: 1 }, ...found, { op: 'shuffle', who: 'you' }];
});

/** "Look at that many cards from the top of your library. You may put one of them into your hand. Then put any number of land cards from among them onto the battlefield tapped and the rest into your graveyard": the cards left are looked at again where they lie. */
const oneThenLands: P<Steps> = map(seq(alt(map(lit('look at that many cards from the top of your library'), (): Quantity => ({ bound: 'amount' })), map(seq(lit('look at the top'), number, lit('cards of your library')), ([, n]): Quantity => n)), dot,
  lit('you may put one of them into your hand'), dot, lit('then put any number of'), filterPhrase, lit('from among them onto the battlefield'), opt(word('tapped')), lit('and the rest into your graveyard')), ([n, , , , , f, , tapped]): Steps | null => {
  const { zone, ...only } = f.f;
  if (!f.plural || (zone !== undefined && zone !== 'library') || only.controller !== undefined) return null;
  const left: Quantity = { minus: [n, { result: 'returned' }] };
  return [{ op: 'dig', who: 'you', n, take: 1, filter: {}, to: 'hand', rest: 'top' }, { op: 'dig', who: 'you', n: left, take: left, filter: sortFilter(only), to: 'battlefield', rest: 'graveyard', ...(tapped ? { tapped: true as const } : {}) }];
});

/** "Reveal target face-down permanent. If it's a creature card, you may turn it face up" (CR 701.20a, 708.2): what the card is, whatever it is as it lies there. */
const showsDown: P<Steps> = map(seq(word('reveal'), objectRef, dot, lit("if it's a"), word('creature', 'permanent'), word('card'), comma, opt(lit('you may')), lit('turn it face up')), ([, what, , , kind, , , may]): Steps | null => {
  if (what.t !== 'target' || what.req.filter?.faceDown !== true || what.req.max !== 1 || kind !== 'creature') return null;
  const up: StepIR = { op: 'turnFace', what: IT, up: true };
  return [{ op: 'peek', what, all: true }, { op: 'if', cond: { c: 'is', what: IT, filter: { trait: { cardIs: 'creature' } } }, then: { steps: [may ? { op: 'may', who: 'you', body: { steps: [up] } } : up] } }];
});

/** "Look at the top card of your library. You may reveal that card if it has three or more colored mana symbols in its mana cost. If you do, add three mana in any combination of its colors and put it into your hand. If you don't reveal it, put it into your hand" (CR 107.4, 105.2). */
const showsForMana: P<Steps> = map(seq(lit('look at the top card of your library'), dot, lit('you may reveal that card if it has'), number, lit('or more colored mana symbols in its mana cost'), dot,
  lit('if you do'), comma, word('add'), number, lit('mana in any combination of its colors and put it into your hand'), dot, lit("if you don't reveal it"), comma, lit('put it into your hand')), ([, , , least, , , , , , n]): Steps => {
  const take: StepIR = { op: 'move', what: IT, to: 'hand' };
  return [{ op: 'look', who: 'you', zone: 'library', n: 1 }, { op: 'if', cond: { c: 'is', what: IT, filter: { trait: { symbolsIn: least } } },
    then: { steps: [{ op: 'may', who: 'you', body: { steps: [{ op: 'look', who: 'you', zone: 'library', n: 1, reveal: true }, { op: 'addMana', choices: { colorsOf: {}, ofIt: true }, n, combination: true }, take] }, ifYouDont: { steps: [take] } }] }, otherwise: { steps: [take] } }];
});

/** "Remove a loyalty counter from each of any number of permanents you control. Exile that many cards ..." (CR 122.1): "that many" is how many counters came off. */
export const offEachOf = (clause: P<Steps>): P<Steps> => map(seq(lit('remove a'), counterKind, lit('counter from each of any number of'), filterPhrase, dot, clause), ([, kind, , f, , then]): Steps | null => {
  const { zone, ...only } = f.f;
  const said = JSON.stringify(then);
  if (!f.plural || (zone !== undefined && zone !== 'battlefield') || only.counters !== undefined || then.some((s: StepIR) => s.op === 'manual') || !said.includes('{"bound":"amount"}')) return null;
  const filter = sortFilter({ ...only, zone: 'battlefield', counters: { kind } });
  return [{ op: 'chooses', who: 'you', filter, n: { count: filter }, upTo: true }, { op: 'counters', kind, n: 1, on: IT, remove: true }, ...JSON.parse(said.replaceAll('{"bound":"amount"}', '{"result":"countersRemoved"}')) as Steps];
});

/** "You may play them for as long as they remain exiled if you control a Wizard" (CR 611.2a): the leave lasts, and can be used while you do. */
const playWhile: P<Steps> = map(seq(lit('you may play them for as long as they remain exiled if you control a'), filterPhrase), ([, f]): Steps | null => {
  const { zone: _z, ...only } = f.f;
  return f.plural || only.controller !== undefined ? null : [{ op: 'mayCast', what: IT, dur: 'permanent', play: true, whileYou: sortFilter(only) }];
});

/** "Each player may put a land card from their hand onto the battlefield, then each opponent who didn't draws a card" (CR 101.4, 608.2e). */
const putsOrElse: P<Steps> = map(seq(alt(map(lit('each player may'), () => 'eachPlayer' as const), map(lit('each opponent may'), () => 'eachOpponent' as const)), lit('put a'), filterPhrase, lit('from their hand onto the battlefield'), opt(word('tapped')), alt(dot, punct(',')), opt(word('then')),
  alt(map(lit('each player who'), () => 'eachPlayer' as const), map(lit('each opponent who'), () => 'eachOpponent' as const)), word("didn't", "doesn't"), word('draws', 'loses'), alt(word('a'), number), word('card', 'cards', 'life')), ([who, , f, , tapped, , , whom, , verb, n, what]): Steps | null => {
  const { zone: _z, ...filter } = f.f;
  if (f.plural || filter.controller !== undefined || (who === 'eachOpponent' && whom === 'eachPlayer') || (verb === 'loses') !== (what === 'life')) return null;
  const many = typeof n === 'number' ? n : 1;
  return [
    { op: 'eachDoes', who, body: { steps: [{ op: 'may', who: 'thatPlayer', body: { steps: [{ op: 'chooses', who: 'thatPlayer', filter: sortFilter({ ...filter, zone: 'hand' }), n: 1 }, { op: 'move', what: IT, to: 'battlefield', under: 'owner', ...(tapped ? { tapped: true as const } : {}) }] } }] } },
    { op: 'eachDoes', who: whom, did: false, body: { steps: [{ op: verb === 'draws' ? 'draw' : 'loseLife', who: 'thatPlayer', n: many }] } },
  ];
});

/** "Sacrifice it and attach ~ to a creature you control. If you do, untap all creatures you control and ..." (CR 608.2c): only when both were done. */
export const sacrificesAndAttaches = (clause: P<Steps>): P<Steps> => {
  const inner: P<Steps> = map(seq(clause, many(seq(word('and'), clause))), ([a, more]) => [...a, ...more.flatMap((m) => m[1])]);
  return map(seq(lit('sacrifice it and attach ~ to a creature you control'), dot, lit('if you do'), comma, inner), ([, , , , then]): Steps | null => (then.some((s) => s.op === 'manual') ? null : [
    { op: 'sacrifice', what: IT }, { op: 'attach', what: { t: 'self' }, to: { t: 'each', filter: { types: ['creature'], controller: 'you' } }, pick: 'to' },
    { op: 'if', cond: { c: 'all', conds: [{ c: 'result', of: 'sacrificed' }, { c: 'is', what: { t: 'enchanted' }, filter: { types: ['creature'], controller: 'you' } }] }, then: { steps: then } },
  ]));
};

export const nextMost: P<Steps> = alt<P<Steps>[]>(theyPile, allButBottom, ownerDiscovers, bottomsToCast, theyPlay, nextDrawn, oneAtRandom, theirsToPlay, freeOfKind, putsOrElse, playWhile, theirsMayHurt, oneThenLands, exilesUntilPuts, eachOwnToPlay, showsDown, showsForMana);
