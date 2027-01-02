// More instructions one to five cards print: what a player names and then turns up, a library looked into for its owner's graveyard, one card of a
// graveyard returned without a target or at random, what becomes snow, and what waits for the source to be gone, untapped or another player's.
import type { ObjectFilter, Quantity, Ref, StepIR, TriggerIR } from '../../ir.js';
import { SAME_AIM } from '../../ir.js';
import type { P } from './kit.js';
import { alt, lazy, lit, many, map, number, opt, punct, seq, word } from './kit.js';
import { filterPhrase, sortFilter } from './filter.js';
import { counterKind } from './counterWords.js';
import { duration } from './duration.js';
import { nameSaid } from './searchTheirs.js';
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

/** "Look at the top card and put all with the chosen name into your hand": the name first, then what is turned up (CR 201.4, 701.20). */
const namedOnes: P<StepIR[]> = map(seq(word('choose'), lazy(() => nameSaid), punct('.'), lit('reveal the top'), number, lit('cards of your library and put all of them with that name into your hand'), punct('.'),
  alt(map(lit('exile the rest'), () => 'exile' as const), map(lit('put the rest into your graveyard'), () => 'graveyard' as const))), ([, { kind }, , , n, , , rest]): StepIR[] =>
  [{ op: 'chooseValue', of: 'cardName', ...(kind ? { kind } : {}) }, { op: 'dig', who: 'you', n, take: n, filter: { chosenName: true }, to: 'hand', rest, reveal: true, all: true }]);

/** "Each player may shuffle their hand and graveyard into their library, then each player who does draws seven cards" (CR 101.4, 608.2d). */
const mayStartOver: P<StepIR[]> = map(seq(alt(map(lit('each player'), () => 'eachPlayer' as const), map(lit('each opponent'), () => 'eachOpponent' as const)), lit('may shuffle their hand and graveyard into their library'),
  alt(seq(punct(','), word('then')), punct('.')), alt(lit('each player who does'), lit('each player who did')), word('draws'), number, word('cards')), ([who, , , , , n]): StepIR[] => {
  const all = (zone: 'hand' | 'graveyard'): StepIR => ({ op: 'move', what: { t: 'each', filter: { zone, controller: 'thatPlayer' } }, to: 'library' });
  return [{ op: 'eachDoes', who, body: { steps: [{ op: 'may', who: 'thatPlayer', body: { steps: [all('hand'), all('graveyard'), { op: 'shuffle', who: 'thatPlayer' }] } }] } },
    // (All of them shuffle before any of them draws.)
    { op: 'eachDoes', who, did: true, body: { steps: [{ op: 'draw', who: 'thatPlayer', n }] } }];
});

/** "Each opponent chooses two cards in their graveyard and exiles the rest", "each player chooses up to seven cards in their hand, then shuffles the rest into their library" (CR 608.2d-e). */
const keepsSome: P<StepIR[]> = map(seq(alt(map(lit('each player'), () => 'eachPlayer' as const), map(lit('each opponent'), () => 'eachOpponent' as const)), word('chooses'), opt(lit('up to')), number, word('card', 'cards'), lit('in their'), word('hand', 'graveyard'),
  opt(punct(',')), word('and', 'then'), alt(map(lit('exiles the rest'), () => 'exile' as const), map(lit('shuffles the rest into their library'), () => 'library' as const))), ([who, , upTo, n, , , from, , , to]): StepIR[] | null => {
  const zone = from as 'hand' | 'graveyard';
  const others: Ref = { t: 'each', filter: sortFilter({ zone, controller: 'thatPlayer', notRef: IT }) };
  const gone: StepIR[] = to === 'exile' ? [{ op: 'exile', what: others }] : [{ op: 'move', what: others, to: 'library' }, { op: 'shuffle', who: 'thatPlayer' }];
  return [{ op: 'eachDoes', who, body: { steps: [{ op: 'chooses', who: 'thatPlayer', filter: { zone }, n, ...(upTo ? { upTo: true as const } : {}) }, ...gone] } }];
});

/** "Each player sacrifices a Plains for each white permanent they control": so many, each player's own number (CR 608.2h). */
const givesUpFor: P<StepIR[]> = map(seq(alt(map(lit('each player'), () => 'eachPlayer' as const), map(lit('each opponent'), () => 'eachOpponent' as const)), word('sacrifices'), word('a', 'an'), filterPhrase, opt(seq(word('or'), word('a', 'an'), filterPhrase)), opt(lit('of their choice')), lit('for each'), filterPhrase, lit('they control')), ([who, , , f, or, , , per]): StepIR[] | null => {
  const own = (x: ObjectFilter): boolean => x.controller === undefined && (x.zone === undefined || x.zone === 'battlefield');
  if (f.plural || per.plural || or?.[2].plural || !own(f.f) || !own(per.f) || (or && !own(or[2].f))) return null;
  return [{ op: 'eachDoes', who, body: { steps: [{ op: 'playerSacrifices', who: 'thatPlayer', filter: or ? { anyOf: [f.f, or[2].f] } : f.f, n: { count: sortFilter({ ...per.f, controller: 'thatPlayer' }) } }] } }];
});

/** "Each player reveals the top five cards of their library, puts all land cards revealed this way onto the battlefield tapped, and exiles the rest." */
const eachTurnsUp: P<StepIR[]> = map(seq(alt(map(lit('each player'), () => 'eachPlayer' as const), map(lit('each opponent'), () => 'eachOpponent' as const)), lit('reveals the top'), number, lit('cards of their library'), punct(','), lit('puts all'), filterPhrase, lit('revealed this way'),
  alt(map(lit('onto the battlefield tapped'), () => ({ to: 'battlefield' as const, tapped: true as const })), map(lit('onto the battlefield'), () => ({ to: 'battlefield' as const })), map(lit('into their hand'), () => ({ to: 'hand' as const }))), opt(punct(',')), word('and'),
  alt(map(lit('exiles the rest'), () => 'exile' as const), map(lit('puts the rest into their graveyard'), () => 'graveyard' as const))), ([who, , n, , , , f, , to, , , rest]): StepIR[] | null =>
  (!f.plural || f.f.controller !== undefined || (f.f.zone !== undefined && f.f.zone !== 'library') ? null : [{ op: 'eachDoes', who, body: { steps: [{ op: 'dig', who: 'thatPlayer', n, take: n, filter: f.f.zone === undefined ? f.f : { ...f.f, zone: 'library' }, ...to, rest, reveal: true, all: true }] } }]));

/** "Target player looks at the top three cards of their library, puts one of them back on top of their library, then exiles the rest" (CR 701.20e). */
const keepsOneOnTop: P<StepIR[]> = map(seq(onePlayer, lit('looks at the top'), number, lit('cards of their library'), punct(','), lit('puts one of them back on top of their library'), punct(','), lit('then exiles the rest')), ([who, , n]): StepIR[] =>
  [{ op: 'aim', what: who }, { op: 'eachDoes', who: named(who), whoRef: { ...who, i: SAME_AIM } as Ref, body: { steps: [{ op: 'dig', who: 'thatPlayer', n, take: 1, to: 'library', rest: 'exile' }] } }]);

/** "Each player returns a permanent they control to its owner's hand unless they pay 2 life" (CR 608.2d): first who pays, then the others choose. */
const backUnless: P<StepIR[]> = map(seq(alt(map(lit('each player'), () => 'eachPlayer' as const), map(lit('each opponent'), () => 'eachOpponent' as const)), lit('returns a'), filterPhrase, lit("they control to its owner's hand unless they pay"), number, word('life')), ([who, , f, , n]): StepIR[] | null =>
  (f.plural || f.f.controller !== undefined || (f.f.zone !== undefined && f.f.zone !== 'battlefield') ? null : [{ op: 'pay', who, each: true, cost: { parts: [{ k: 'life', n }] }, otherwise: { steps: [{ op: 'chooses', who: 'thatPlayer', filter: f.f, n: 1 }, { op: 'returnToHand', what: IT }] } }]));

/** "Target player returns a creature they control to its owner's hand, then repeats this process for an artifact, an enchantment, and a land": one after the other (CR 608.2c). */
const aKind = map(seq(word('a', 'an'), filterPhrase), ([, f]) => (f.plural || Object.keys(f.f).some((k) => k !== 'types') ? null : f.f));
const backByKinds: P<StepIR[]> = map(seq(onePlayer, word('returns'), aKind, lit("they control to its owner's hand"), punct(','), lit('then repeats this process for'), many(aKind, seq(punct(','), opt(word('and'))), 2)), ([who, , first, , , , rest]): StepIR[] =>
  [{ op: 'aim', what: who }, { op: 'eachDoes', who: named(who), whoRef: { ...who, i: SAME_AIM } as Ref, body: { steps: [first, ...rest].flatMap((filter): StepIR[] => [{ op: 'chooses', who: 'thatPlayer', filter, n: 1 }, { op: 'returnToHand', what: IT }]) } }]);

/** "You may put a card you own in exile with a study counter on it into your hand": chosen as it is done (CR 608.2d). */
const outOfExile: P<StepIR[]> = map(seq(lit('put a card you own in exile with a'), counterKind, lit('counter on it into your hand')), ([, kind]): StepIR[] => [{ op: 'chooses', who: 'you', filter: { zone: 'exile', owner: 'you', counters: { kind, n: ['>=', 1] } }, n: 1, any: true }, { op: 'move', what: IT, to: 'hand' }]);

/** "Each player chooses a number of lands they control equal to the number of lands controlled by the player who controls the fewest, then sacrifices the rest. Players discard cards and sacrifice creatures the same way" (CR 101.4, 608.2e). */
const evens: P<StepIR[]> = map(seq(lit('each player chooses a number of'), filterPhrase, lit('they control equal to the number of'), filterPhrase, lit('controlled by the player who controls the fewest'), opt(punct(',')), lit('then sacrifices the rest'), punct('.'), alt(word('players'), lit('each player')),
  alt(map(lit('discard cards and sacrifice creatures'), () => ['cards', 'creatures']), map(lit('sacrifice creatures and discard cards'), () => ['creatures', 'cards']), map(lit('(discard|discards) cards'), () => ['cards'])), lit('the same way')), ([, f, , g, , , , , , also]): StepIR[] | null => {
  if (!f.plural || JSON.stringify(f.f) !== JSON.stringify(g.f) || f.f.controller !== undefined || (f.f.zone !== undefined && f.f.zone !== 'battlefield')) return null;
  const least = (of: ObjectFilter): Quantity => ({ mostOfOpponent: of, all: true, fewest: true });
  const keep = (filter: ObjectFilter): StepIR[] => [{ op: 'chooses', who: 'eachPlayer', filter, n: least(filter) }, { op: 'playerSacrifices', who: 'eachPlayer', filter, n: 0, all: true, rest: true }];
  const discard: StepIR = { op: 'eachDoes', who: 'eachPlayer', body: { steps: [{ op: 'discard', who: 'thatPlayer', n: { minus: [{ cards: 'hand', of: 'thatPlayer' }, least({ zone: 'hand' })] } }] } };
  return [...keep(f.f), ...also.flatMap((x) => (x === 'cards' ? [discard] : keep({ types: ['creature'] })))];
});

const everyOne = alt(map(lit('each player'), () => 'eachPlayer' as const), map(lit('each opponent'), () => 'eachOpponent' as const));
/** "Each player may exile any number of cards from their graveyard" (CR 608.2d). */
const clearsYard: P<StepIR[]> = map(seq(everyOne, lit('may exile any number of'), alt(filterPhrase, map(word('cards'), () => ({ f: {} as ObjectFilter, plural: true }))), lit('from their graveyard')), ([who, , f]): StepIR[] | null => {
  const { zone, controller, ...rest } = f.f;
  return !f.plural || zone !== undefined || controller !== undefined ? null : [{ op: 'eachDoes', who, body: { steps: [{ op: 'chooses', who: 'thatPlayer', filter: sortFilter({ ...rest, zone: 'graveyard' }), n: 99, upTo: true }, { op: 'exile', what: IT }] } }];
});
/** "Each opponent returns a nonland permanent they control with the greatest mana value among permanents they control to its owner's hand, then discards a card". */
const biggestBack: P<StepIR[]> = map(seq(everyOne, lit('returns a'), filterPhrase, lit('they control with the greatest mana value among permanents they control to its'), lit("owner's hand"), opt(map(seq(opt(punct(',')), lit('then discards a card')), () => true))), ([who, , f, , , also]): StepIR[] | null =>
  (f.plural || f.f.controller !== undefined || (f.f.zone !== undefined && f.f.zone !== 'battlefield') ? null
    : [{ op: 'eachDoes', who, body: { steps: [{ op: 'chooses', who: 'thatPlayer', filter: f.f, n: 1, greatest: 'manaValue', greatestOf: { zone: 'battlefield' } }, { op: 'returnToHand', what: IT }, ...(also ? [{ op: 'discard' as const, who: 'thatPlayer' as const, n: 1 }] : [])] } }]));
/** "Each player sacrifices all artifacts, enchantments, and nonbasic lands they control". */
const allThese: P<StepIR[]> = map(seq(everyOne, lit('sacrifices all artifacts , enchantments , and nonbasic lands they control')), ([who]): StepIR[] => [{ op: 'playerSacrifices', who, filter: { anyOf: [{ types: ['artifact'] }, { types: ['enchantment'] }, { types: ['land'], not: { supertypes: ['basic'] } }] }, n: 0, all: true }]);
/** "You gain 1 life for each creature card in its controller's hand" (CR 608.2h). */
const lifeForHand: P<StepIR[]> = map(seq(lit('you gain'), number, lit('life for each'), filterPhrase, lit("in its controller's hand")), ([, n, , f]): StepIR[] | null =>
  (n !== 1 || f.plural || (f.f.zone !== undefined && f.f.zone !== 'battlefield') || f.f.controller !== undefined ? null : [{ op: 'eachDoes', who: 'controllerOfIt', body: { steps: [{ op: 'gainLife', who: 'you', n: { count: sortFilter({ ...f.f, zone: 'hand', controller: 'thatPlayer' }) } }] } }]));
/** "Your maximum hand size is reduced by three for the rest of the game" (CR 402.2). */
const smallerHand: P<StepIR[]> = map(seq(lit('your maximum hand size is'), word('reduced', 'increased'), word('by'), number, lit('for the rest of the game')), ([, way, , n]): StepIR[] => [{ op: 'playerRule', who: 'you', rule: { k: 'maxHandSize', who: 'you', n: 0, by: way === 'reduced' ? -n : n }, dur: 'permanent' }]);

const SELF_REF: Ref = { t: 'self' };
/** "Choose a color. ~ gains hexproof from that color until end of turn and can't be blocked by creatures of that color this turn"; "until end of turn, ~ becomes the color of your choice and gains hexproof from that color" (CR 702.11d). */
const colorGuard: P<StepIR[]> = alt<P<StepIR[]>[]>(
  map(lit("choose a color . ~ gains hexproof from that color until end of turn and can't be blocked by creatures of that color this turn"), (): StepIR[] => [{ op: 'colorShield', what: SELF_REF, plain: true }]),
  map(lit('until end of turn , ~ becomes the color of your choice and gains hexproof from that color'), (): StepIR[] => [{ op: 'colorShield', what: SELF_REF, plain: true, becomes: true, blocks: false }]),
);

/** Those that run over a full stop (effect.ts acrossSentences). */
export const moreAcross: P<StepIR[]> = alt<P<StepIR[]>[]>(namedOnes, evens, mayStartOver, colorGuard, namesAndReveals, oneStays, someGo, oneAtRandom);

export const tailMore: P<StepIR[]>[] = [oneBack, drawsRest, snow, allBlocked, noBlockNow, ownersYard, handAndYard, mayStartOver, keepsSome, givesUpFor, colorGuard, eachTurnsUp, keepsOneOnTop, backUnless, backByKinds, outOfExile, clearsYard, biggestBack, allThese, lifeForHand, smallerHand];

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
