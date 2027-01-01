// More conditions and amounts that cards ask of the board, the graveyards and the turn: "if three or more creatures are
// attacking", "if an opponent cast a blue spell this turn", "for each creature card you own in exile and in your
// graveyard", "the total number of cards in all players' hands" (CR 506.4, 608.2h, 700.5).
import { CLASH_WON } from './chanceWords.js';
import { counterKind } from './counterWords.js';
import type { Comparison, ConditionIR, ObjectFilter, Quantity, Ref, TriggerIR } from '../../ir.js';
import { filterPhrase, sortFilter } from './filter.js';
import type { P } from './kit.js';
import { ahead, alt, lit, map, not, number, opt, punct, seq, tok, word } from './kit.js';
import { colorWord } from './vocab.js';

const thisTurn = lit('this turn');
const noZone = (f: ObjectFilter): ObjectFilter => { const { zone: _zone, ...rest } = f; return sortFilter(rest); };
/** Said of the battlefield and of nobody's in particular. */
const anybodys = (f: ObjectFilter): ObjectFilter | null => ((f.zone === undefined || f.zone === 'battlefield') && f.controller === undefined ? noZone(f) : null);

type Many = { cmp: Comparison; n: number; plural: boolean };
const howMany: P<Many> = alt<P<Many>[]>(
  map(seq(lit('exactly'), number), ([, n]) => ({ cmp: '=' as const, n, plural: n !== 1 })),
  map(seq(number, lit('or more')), ([n]) => ({ cmp: '>=' as const, n, plural: true })),
  map(word('a', 'an'), () => ({ cmp: '>=' as const, n: 1, plural: false })),
);

/** "A white creature is attacking", "three or more creatures are attacking" (CR 506.4, 508.1k). */
const areAttacking: P<ConditionIR> = map(seq(howMany, filterPhrase, word('is', 'are'), lit('attacking'), not(word('you', 'your', 'a', 'that', 'an', 'one'))), ([m, f, verb]) => {
  const what = anybodys(f.f);
  if (what === null || f.plural !== m.plural || (verb === 'are') !== m.plural || !(what.types ?? []).includes('creature')) return null;
  return { c: 'compare' as const, a: { count: sortFilter({ ...what, attacking: true }) }, cmp: m.cmp, b: m.n };
});

/** What the turn's log still knows of a spell or a permanent (turnObjects.ts). */
const KEPT: readonly string[] = ['types', 'allTypes', 'supertypes', 'subtypes', 'colors', 'token', 'manaValue', 'keyword'];
const known = (f: ObjectFilter): boolean => Object.entries(f).every(([k, v]) => KEPT.includes(k) || (k === 'anyOf' && (v as ObjectFilter[]).every(known)));

/** "An opponent cast a blue spell this turn", "an opponent has cast a blue or black spell this turn". */
const theyCast: P<ConditionIR> = map(seq(lit('an opponent'), opt(word('has')), lit('cast a'), alt<P<ObjectFilter | null>[]>(
  map(seq(colorWord, word('or'), colorWord, word('spell')), ([a, , b]) => ({ colors: [a, b] })),
  map(filterPhrase, (f) => (!f.plural && f.f.zone === 'stack' && f.f.controller === undefined ? noZone(f.f) : null))), lit('this turn')), ([, , , f]) =>
  (f === null || !known(f) || Object.keys(f).length === 0 ? null : { c: 'compare' as const, a: { turned: 'cast' as const, filter: f, who: 'opponent' as const }, cmp: '>=' as const, b: 1 }));

/** "An opponent had two or more lands enter under their control this turn": the same opponent all of them. */
const theyHadEnter: P<ConditionIR> = map(seq(lit('an opponent had'), howMany, filterPhrase, word('enter'), opt(lit('the battlefield')), lit('under their control this turn')), ([, m, f]) => {
  const what = anybodys(f.f);
  if (what === null || !known(what) || f.plural !== m.plural || m.cmp !== '>=') return null;
  return m.n === 1 ? { c: 'compare' as const, a: { turned: 'entered' as const, filter: what, who: 'opponent' as const }, cmp: '>=' as const, b: 1 }
    : { c: 'forPlayer' as const, who: 'anOpponent' as const, cond: { c: 'compare' as const, a: { turned: 'entered' as const, filter: what, who: 'thatPlayer' as const }, cmp: '>=' as const, b: m.n } };
});

/** "There are ten or more creature cards total in all graveyards". */
const inAllYards: P<ConditionIR> = map(seq(lit('there are'), number, lit('or more'), filterPhrase, opt(word('total')), lit('in all graveyards')), ([, n, , f]) => {
  const what = f.plural && f.f.zone === undefined && f.f.controller === undefined ? sortFilter({ ...f.f, zone: 'graveyard' }) : null;
  return what === null ? null : { c: 'compare' as const, a: { count: what }, cmp: '>=' as const, b: n };
});

/** "You've cast a creature spell this turn", "... a historic spell ..." (CR 601.2i, 700.6). */
const youCast: P<ConditionIR> = map(seq(alt(lit("you've cast"), lit('you have cast')), word('a', 'an'), filterPhrase, thisTurn), ([, , f]) => {
  const what = f.plural || f.f.zone !== 'stack' || f.f.controller !== undefined ? null : noZone(f.f);
  return what === null || !known(what) || Object.keys(what).length === 0 ? null : { c: 'compare' as const, a: { turned: 'cast' as const, filter: what, who: 'you' as const }, cmp: '>=' as const, b: 1 };
});

/** "Defending player controls three or more artifacts", "... has a rad counter", "... is poisoned", "... controls the most creatures or is tied for the most" (CR 508.5). */
const ofDefender: P<ConditionIR> = map(seq(lit('defending player'), alt<P<ConditionIR>[]>(
  map(seq(word('controls'), number, lit('or more'), filterPhrase), ([, n, , f]) => {
    const what = f.plural ? anybodys(f.f) : null;
    return what === null ? null : { c: 'compare' as const, a: { count: sortFilter({ ...what, controller: 'thatPlayer' }) }, cmp: '>=' as const, b: n };
  }),
  map(seq(word('has'), word('a', 'an'), counterKind, word('counter')), ([, , kind]) => ({ c: 'compare' as const, a: { playerCounters: kind, of: 'thatPlayer' as const }, cmp: '>=' as const, b: 1 })),
  map(lit('is poisoned'), () => ({ c: 'compare' as const, a: { playerCounters: 'poison', of: 'thatPlayer' as const }, cmp: '>=' as const, b: 1 })))), ([, cond]) => ({ c: 'forPlayer' as const, who: 'defendingPlayer' as const, cond }));

/** "You control more creatures than attacking player" (CR 506.2): the player whose turn it is; there is one while creatures block. */
const thanAttacker: P<ConditionIR> = map(seq(lit('you control more'), filterPhrase, lit('than attacking player')), ([, f]) => {
  const what = f.plural ? anybodys(f.f) : null;
  return what === null ? null : { c: 'forPlayer' as const, who: 'activePlayer' as const, cond: { c: 'compare' as const, a: { count: sortFilter({ ...what, controller: 'you' }) }, cmp: '>' as const, b: { count: sortFilter({ ...what, controller: 'thatPlayer' }) } } };
});

const SELF: Ref = { t: 'self' };
/** What a condition of its own static ability says of "it": "its power is 6 or greater", "it's attacking alone" (CR 506.5). */
export const ofItself: P<ConditionIR> = alt<P<ConditionIR>[]>(
  map(seq(word('its', 'his', 'her'), word('power', 'toughness'), word('is'), number, alt(map(alt(lit('or greater'), lit('or more')), () => '>=' as const), map(alt(lit('or less'), lit('or fewer')), () => '<=' as const))), ([, s, , n, cmp]) =>
    ({ c: 'compare' as const, a: { stat: s as 'power' | 'toughness', of: SELF }, cmp, b: n })),
  map(alt(lit("it's attacking alone"), lit('it is attacking alone'), lit('~ is attacking alone')), () => ({ c: 'all' as const, conds: [
    { c: 'is' as const, what: SELF, filter: { attacking: true } }, { c: 'compare' as const, a: { count: { types: ['creature' as const], attacking: true } }, cmp: '=' as const, b: 1 }] })),
);

/** Something you did this turn, by the events of the turn (ir.ts turnEvents; CR 608.2h). */
const atLeast = (when: TriggerIR, n: number): ConditionIR => ({ c: 'compare', a: { turnEvents: when }, cmp: '>=', b: n });
const thingsDone: P<ConditionIR> = alt<P<ConditionIR>[]>(
  // Of the clash the ability triggers on (eventsWide.ts clashes): nothing else says "you won" of itself.
  map(seq(lit('you won'), ahead(punct(','))), () => ({ c: 'compare' as const, a: { bound: CLASH_WON }, cmp: '=' as const, b: 1 })),
  map(seq(lit('you cycled'), alt(map(lit('a card'), () => 1), map(seq(number, lit('or more cards')), ([n]) => n)), thisTurn), ([, n]) => atLeast({ ev: 'discards', whose: 'your', cycling: true }, n)),
  map(seq(alt(lit('you put'), lit("you've put")), alt(lit('a counter on ~'), lit('one or more counters on ~')), thisTurn), () => atLeast({ ev: 'countersPut', whose: 'your', oneOrMore: true, filter: { nameIsSelf: true } }, 1)),
  map(seq(lit('you faced a dilemma'), thisTurn), () => atLeast({ ev: 'facesDilemma', whose: 'your' }, 1)),
  // ("Sacrifice it" after this is the creature or the Equipment, and the text does not say which: that is left to the players.)
  map(seq(lit("equipped creature didn't deal combat damage to a creature"), thisTurn, not(seq(punct(','), lit('sacrifice it')))), () => ({ c: 'compare' as const, a: { turnEvents: { ev: 'dealsDamage' as const, subject: 'attached' as const, combat: true as const, victim: { types: ['creature' as const] } } }, cmp: '=' as const, b: 0 })),
);

export const countCondition: P<ConditionIR> = alt<P<ConditionIR>[]>(thingsDone, areAttacking, theyCast, theyHadEnter, inAllYards, youCast, ofDefender, thanAttacker,
  map(seq(lit('an opponent was dealt noncombat damage'), thisTurn), () => ({ c: 'happened' as const, what: 'noncombatTaken' as const, who: 'opponent' as const })),
  map(seq(lit('an opponent has been dealt damage'), thisTurn), () => ({ c: 'happened' as const, what: 'damageTaken' as const, who: 'opponent' as const })));

const THAT_ARE = lit('that are');
const ofTwoKinds = seq(THAT_ARE, filterPhrase);
/** "Permanents you control that are Spirits and/or enchantments": the description up to "that are", then the two kinds. */
export const thatAreEither: P<ObjectFilter> = (t, i, c) => {
  let at = i;
  while (at < t.length && at < i + 8 && !THAT_ARE(t, at, c)) at++;
  const kinds = at > i ? ofTwoKinds(t, at, c) : null;
  const all = kinds ? filterPhrase(t.slice(0, at), i, c) : null;
  if (!kinds || !all || all.i !== at || !all.v.plural || all.v.f.anyOf !== undefined) return null;
  const of = anybodys(kinds.v[1].f);
  return !kinds.v[1].plural || of === null || of.anyOf === undefined || Object.keys(of).length !== 1 ? null : { v: sortFilter({ ...all.v.f, anyOf: of.anyOf }), i: kinds.i };
};

/**
 * Whose, after a kind of things, when it is one player told in the sentence for the first time or chosen before:
 * a target (CR 115.1), or the player chosen as the source entered. Until the targets are numbered, i says which
 * printed phrase it is (quantity.ts).
 */
const oneSide: P<Ref> = (t, i, c) => {
  for (const [w, players] of [['target player', 'any'], ['target opponent', 'opponent']] as const) {
    for (const own of [' controls', "'s"]) {
      const r = lit(w + own)(t, i, c);
      if (r) return { v: { t: 'target', i: -i, req: { what: 'player', players, min: 1, max: 1, text: w } }, i: r.i };
    }
  }
  const its = lit("its controller's")(t, i, c) ?? lit('its controller controls')(t, i, c);
  if (its) return { v: { t: 'it' }, i: its.i };
  const chosen = lit("the chosen (player|opponent) controls")(t, i, c) ?? lit("the chosen (player's|opponent's)")(t, i, c);
  return chosen && { v: { t: 'player', p: 'chosenPlayer' }, i: chosen.i };
};
const saysControls = (t: Parameters<P<unknown>>[0], i: number): boolean => { const tk = t[i - 1]; return tk?.k === 'word' && tk.w === 'controls'; };
/** "Tapped creatures target opponent controls", "creature cards in target player's graveyard", "cards in the chosen player's hand", of one or of many. */
const ofOneSide = (plural: boolean): P<Quantity> => (t, i, c) => {
  const f = filterPhrase(t, i, c);
  if (!f || f.v.plural !== plural || f.v.f.controller !== undefined) return null;
  const inside = word('in')(t, f.i, c);
  const of = oneSide(t, inside ? inside.i : f.i, c);
  if (!of || saysControls(t, of.i) !== (inside === null)) return null;
  if (inside === null) return (f.v.f.zone ?? 'battlefield') === 'battlefield' ? { v: { count: noZone(f.v.f), of: of.v }, i: of.i } : null;
  const zone = word('hand', 'graveyard')(t, of.i, c);
  if (!zone || (f.v.f.zone !== undefined && f.v.f.zone !== zone.v)) return null;
  const what = noZone(f.v.f);
  // How many cards are in a hand anybody may know, what they are only their owner (CR 402.3).
  return zone.v === 'hand' && Object.keys(what).length > 0 ? null : { v: { count: sortFilter({ ...what, zone: zone.v as 'hand' | 'graveyard' }), of: of.v }, i: zone.i };
};
/** "The total amount of life your opponents lost this turn", "each 1 life your opponents have lost this turn" (CR 119.3). */
const theyLost: P<Quantity> = map(seq(lit('your opponents'), opt(word('have')), word('lost')), () => ({ happened: 'lifeLost' as const, who: 'opponents' as const }));
const lostByThem: P<Quantity> = alt<P<Quantity>[]>(
  map(seq(opt(word('the')), opt(word('total')), opt(lit('amount of')), word('life'), theyLost, thisTurn), ([, , , , q]) => q),
  map(seq(opt(word('the')), opt(word('total')), opt(lit('amount of')), lit('life lost by your opponents'), thisTurn), () => ({ happened: 'lifeLost' as const, who: 'opponents' as const })),
);
const lastKind: P<string> = (t, i, c) => { const r = counterKind(t, i, c); return r && r.v !== 'counter' ? r : null; };

const two = (f: ObjectFilter): Quantity => ({ minus: [{ count: { ...f, controller: 'you', zone: 'exile' } }, { times: -1, of: { count: { ...f, controller: 'you', zone: 'graveyard' } } }] });
/** "The number of cards you own in exile and in your graveyard that are instant cards, are sorcery cards, and/or have an Adventure" (CR 715.2). */
const ownedInBoth: P<Quantity> = alt<P<Quantity>[]>(
  map(seq(lit('the number of cards you own in exile and in your graveyard that are instant cards , are sorcery cards ,'), word('and'), punct('/'), lit('or have an adventure')), () => two({ anyOf: [{ types: ['instant', 'sorcery'] }, { trait: { adventure: true } }] })),
  map(seq(lit('the number of cards in your graveyard that are instant cards , sorcery cards ,'), word('and'), punct('/'), lit('or have an adventure')), () => ({ count: { anyOf: [{ types: ['instant' as const, 'sorcery' as const] }, { trait: { adventure: true as const } }], controller: 'you' as const, zone: 'graveyard' as const } })),
  map(seq(lit('the total number of cards you own in exile and in your graveyard that are'), filterPhrase, lit('or are named ~')), ([, f]) => (f.plural ? two({ anyOf: [f.f, { namedAsSelf: true }] }) : null)),
);
/** Amounts written "the number of ...", "the total number of ...". */
export const countAmount: P<Quantity> = alt<P<Quantity>[]>(
  ownedInBoth,
  map(alt(lit("the total number of cards in all players' hands"), lit("the number of cards in all players' hands")), () => ({ count: { zone: 'hand' as const } })),
  // Each such symbol among the costs of your permanents is what devotion counts (CR 700.5).
  // "The total life lost by your opponents this turn", "the damage dealt to your opponents this turn" (CR 119.3, 120.3).
  map(alt(lit('the total life lost by your opponents this turn'), lit('the total amount of life your opponents have lost this turn'), lit('the total life your opponents have lost this turn'), lit('the amount of life your opponents have lost this turn')), () => ({ happened: 'lifeLost' as const, who: 'opponents' as const })),
  map(alt(lit('the damage dealt to your opponents this turn'), lit('the total damage dealt to your opponents this turn'), lit('the total amount of damage dealt to your opponents this turn')), () => ({ happened: 'damageTaken' as const, who: 'opponents' as const })),
  map(seq(lit('the number of'), colorWord, lit('mana symbols in the mana costs of permanents you control')), ([, c]) => ({ devotion: c })),
  map(seq(lit('the number of'), ofOneSide(true)), ([, q]) => q),
  // "The total number of instant and sorcery cards you own in exile and in your graveyard": both added up.
  map(seq(alt(lit('the number of'), lit('the total number of')), filterPhrase, lit('and in your graveyard')), ([, f]) => {
    const { controller, zone, ...what } = f.f;
    return f.plural && zone === 'exile' && controller === 'you' ? { minus: [{ count: f.f }, { times: -1, of: { count: sortFilter({ ...what, controller: 'you' as const, zone: 'graveyard' as const }) } }] as [Quantity, Quantity] } : null;
  }),
  map(seq(lit('the number of cards'), alt(lit('that player has'), lit("they've"), lit('they have')), lit('drawn this turn')), () => ({ happened: 'cardDrawn' as const, who: 'thatPlayer' as const })),
  map(seq(lit('the number of cards'), alt(lit('that player has'), lit("they've"), lit('they have'), lit('that player')), lit('discarded this turn')), () => ({ happened: 'cardDiscarded' as const, who: 'thatPlayer' as const })),
  lostByThem,
  map(alt(lit('the damage dealt to you this turn'), lit("the amount of damage you've been dealt this turn"), lit('the amount of damage dealt to you this turn')), () => ({ happened: 'damageTaken' as const, who: 'you' as const })),
  map(seq(lit('the number of counters on'), filterPhrase), ([, f]) => (f.plural && (f.f.zone ?? 'battlefield') === 'battlefield' ? { total: 'counters' as const, of: f.f } : null)),
  map(seq(lit('the number of'), lastKind, lit('counters (on|among)'), filterPhrase), ([, kind, , f]) => (f.plural && (f.f.zone ?? 'battlefield') === 'battlefield' ? { countersAmong: f.f, kind } : null)),
  // "The number of permanents you control that are Spirits and/or enchantments": each of them once.
  map(seq(lit('the number of'), thatAreEither), ([, count]) => ({ count })),
);

/** ... and "for each ...". */
export const countEach: P<Quantity> = alt<P<Quantity>[]>(
  map(seq(lit("for each dilemma you've faced"), thisTurn), () => ({ turnEvents: { ev: 'facesDilemma' as const, whose: 'your' as const } })),
  map(seq(alt(lit('for each permanent sacrificed'), lit('for each permanent players have sacrificed')), thisTurn), () => ({ happened: 'sacrificed' as const, who: 'anyone' as const })),
  map(seq(alt(lit("for each permanent you've sacrificed"), lit('for each permanent you sacrificed')), thisTurn), () => ({ happened: 'sacrificed' as const, who: 'you' as const })),
  map(seq(alt(lit("for each artifact or creature you've sacrificed"), lit('for each artifact or creature you sacrificed')), thisTurn), () => ({ happened: 'artifactOrCreatureSacrificed' as const, who: 'you' as const })),
  map(seq(lit('for each'), ofOneSide(false)), ([, q]) => q),
  map(seq(lit('for each'), opt(number), word('life'), theyLost, thisTurn), ([, n, , q]) => (n === undefined || n === 1 ? q : null)),
  map(seq(lit('for each 1 damage dealt to you'), thisTurn), () => ({ happened: 'damageTaken' as const, who: 'you' as const })),
  map(lit('for each creature put into your graveyard from the battlefield this turn'), () => ({ happened: 'toYourYard' as const, who: 'you' as const })),
  map(seq(lit("for each spell you've cast"), alt(seq(thisTurn, lit('from anywhere other than your hand')), seq(lit('from anywhere other than your hand'), thisTurn))), () => ({ happened: 'spellFromElsewhere' as const, who: 'you' as const })),
  map(seq(lit('for each'), lastKind, lit('counter (on|among)'), filterPhrase), ([, kind, , f]) => (f.plural && (f.f.zone ?? 'battlefield') === 'battlefield' ? { countersAmong: f.f, kind } : null)),
  // Cycling a card discards it (CR 702.29a), so each is counted once.
  map(seq(alt(lit("for each card you've cycled or discarded"), lit("for each card you've discarded or cycled")), thisTurn), () => ({ happened: 'cardDiscarded' as const, who: 'you' as const })),
  map(seq(lit('for each graveyard with'), number, lit('or more cards in it')), ([, n]) => ({ playersWho: { c: 'compare' as const, a: { cards: 'graveyard' as const, of: 'thatPlayer' as const }, cmp: '>=' as const, b: n }, among: 'all' as const })),
  map(seq(lit('for each opponent who was dealt damage'), thisTurn), () => ({ playersWho: { c: 'happened' as const, what: 'damageTaken' as const, who: 'thatPlayer' as const }, among: 'opponents' as const })),
  // (Off the battlefield a card's controller is its owner here, filter.ts.)
  map(seq(lit("for each card you own in exile and in your graveyard that's an instant card , a sorcery card , or a card that has an adventure")), () => two({ anyOf: [{ types: ['instant', 'sorcery'] }, { trait: { adventure: true } }] })),
  map(seq(lit('for each'), filterPhrase, lit('and in your graveyard')), ([, f]) => {
    if (f.plural || f.f.zone !== 'exile' || f.f.controller !== 'you') return null;
    return { minus: [{ count: sortFilter({ ...f.f, zone: 'graveyard' }) }, { times: -1, of: { count: f.f } }] as [Quantity, Quantity] };
  }),
  // "For each +1/+1 counter among other creatures you control".
  map(seq(lit('for each'), tok((tk) => (tk.k === 'pt' && tk.p === '+1' && tk.t === '+1' ? true : null)), lit('counter among'), filterPhrase), ([, , , f]) => (f.plural && f.f.controller === 'you' && (f.f.zone === undefined || f.f.zone === 'battlefield') ? { countersAmong: f.f, kind: '+1/+1' } : null)),
);
