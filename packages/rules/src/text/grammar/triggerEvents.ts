// More trigger events, and several events in one ability (CR 603.2): what a player does to their
// own things ("you sacrifice a Treasure", "an opponent discards a card", "you put one or more
// counters on a creature you control", "you activate an ability of an artifact", "you play a land"),
// cards changing zones ("a card is exiled from a graveyard", "a card is put into a graveyard from a
// library", "a card leaves your graveyard"), where something came from ("enters from exile", "cast a
// spell from exile"), attacks counted or told from the defending side ("attack with three or more
// creatures", "an opponent attacks you"), noncombat damage, and "X or Y" lists of events.
//
// trigger here is what compile.ts reads; it falls back to trigger.ts, so whatever that file read is
// read the same. A list is read only when every event in it reads whole; otherwise the first event
// alone is the trigger and the rest stays in the text for the players, as before.
import { countsMoved } from '../../ir.js';
import type { Comparison, ObjectFilter, Ref, TriggerIR } from '../../ir.js';
import type { Step, ZoneName } from '../../state.js';
import type { Token } from '../lexer.js';
import { lex } from '../lexer.js';
import type { P, Res } from './kit.js';
import { alt, lit, longest, map, not, number, opt, punct, seq, word } from './kit.js';
import { counterKind } from './counterWords.js';
import { ORDINAL_WORDS } from './vocab.js';
import { attackYou } from './shields.js';
import { thatRef } from './referents.js';
import { nthEvent } from './triggerLimits.js';
import { becomesMonarchEvent, completesDungeonEvent, dayNightEvent, winsFlipEvent, namedControllerEvent, namedPlayerEvent, namedPlayerStep, ringTemptsEvent } from './designations.js';
import { condition } from './condition.js';
import { eventsMore, selfOrHost } from './eventsMore.js';
import { ofThoseSeen, eventsWide, whenInTurn } from './eventsWide.js';
import { eitherSubject, eventsRare, selfAndGroup } from './eventsRare.js';
import { eventsScarce } from './eventsScarce.js';
import { eventsTail } from './eventsTail.js';
import { filterPhrase, sortFilter } from './filter.js';
import { auraEvents } from './eventsAuras.js';
import { attachedSubject, groupSubject, kindOf, knownEvent, subject, trigger as plainTrigger, whoseWord, youOrYours } from './trigger.js';

const SELF: ObjectFilter = { nameIsSelf: true };
type Whose = 'your' | 'opponent' | 'each';
type From = Pick<TriggerIR, 'from' | 'fromWhose'>;

/** A filter worth keeping: undefined when it says nothing ("a card"). */
const some = (f: ObjectFilter): { filter?: ObjectFilter } => (Object.keys(f).length > 0 ? { filter: f } : {});
/** Something on the battlefield, as a description without its zone; null when the words name another zone. */
const permanent = (f: ObjectFilter): ObjectFilter | null => (f.zone !== undefined && f.zone !== 'battlefield' ? null : kindOf(f));
/** A card wherever it is ("a creature card", "a card"); null when the words name a zone of their own. */
const cardKind = (f: ObjectFilter): ObjectFilter | null => (f.zone !== undefined ? null : kindOf(f));

const atLeast: P<[Comparison, number]> = alt(
  map(seq(word('exactly'), number), ([, n]): [Comparison, number] => ['=', n]),
  map(seq(number, lit('or more')), ([n]): [Comparison, number] => ['>=', n]),
  map(seq(lit('at least'), number), ([, n]): [Comparison, number] => ['>=', n]),
);

/** "from exile", "from your hand": the zone the object left (TriggerIR.from). */
const fromZone: P<From> = alt<P<From>[]>(
  map(lit('from exile'), () => ({ from: ['exile' as ZoneName] })),
  map(lit('from your hand'), () => ({ from: ['hand' as ZoneName], fromWhose: 'your' as const })),
  map(lit('from your graveyard'), () => ({ from: ['graveyard' as ZoneName], fromWhose: 'your' as const })),
  map(lit('from a graveyard'), () => ({ from: ['graveyard' as ZoneName] })),
  map(seq(lit('from your library and'), punct('/'), lit('or your graveyard')), () => ({ from: ['library' as ZoneName, 'graveyard' as ZoneName], fromWhose: 'your' as const })),
  map(lit('from your library'), () => ({ from: ['library' as ZoneName], fromWhose: 'your' as const })),
  map(lit('from a library'), () => ({ from: ['library' as ZoneName] })),
);

/** "a Treasure", "another creature", "~": one permanent a player acts on. */
const onePermanent: P<ObjectFilter> = alt<P<ObjectFilter>[]>(
  map(lit('~'), () => SELF),
  map(seq(word('a', 'an'), filterPhrase), ([, f]) => (f.plural ? null : permanent(f.f))),
  map(seq(word('another'), filterPhrase), ([, f]) => {
    const p = f.plural ? null : permanent(f.f);
    return p ? sortFilter({ ...p, other: true }) : null;
  }),
);

/** CR 701.21: "you sacrifice a Treasure", "an opponent sacrifices one or more creatures". */
const sacrificeEvent: P<TriggerIR> = alt<P<TriggerIR>[]>(
  map(seq(whoseWord, word('sacrifice', 'sacrifices'), lit('one or more'), filterPhrase), ([w, , , f]) => {
    const p = f.plural ? permanent(f.f) : null;
    return p ? { ev: 'sacrificed' as const, whose: w, oneOrMore: true as const, ...some(p) } : null;
  }),
  map(seq(whoseWord, word('sacrifice', 'sacrifices'), onePermanent), ([w, , f]) => ({ ev: 'sacrificed' as const, whose: w, ...some(f) })),
);

/** "You create a token", "you create or sacrifice a Blood token" (CR 111.1): only tokens of your own making. */
const made = (f: ObjectFilter): TriggerIR => ({ ev: 'enters', made: true, filter: sortFilter({ ...f, token: true, controller: 'you' }) });
const createEvent: P<TriggerIR> = alt<P<TriggerIR>[]>(
  map(seq(lit('you create or sacrifice'), onePermanent), ([, f]): TriggerIR | null => (f.token ? { ...made(f), or: [{ ev: 'sacrificed', whose: 'your', ...some(f) }] } : null)),
  map(seq(lit('you create'), onePermanent), ([, f]): TriggerIR | null => (f.token ? made(f) : null)),
);

/** CR 701.9: "an opponent discards a card", once for each card; "one or more cards", once for those discarded together. */
const discardEvent: P<TriggerIR> = alt<P<TriggerIR>[]>(
  // "When you cycle ~" (CR 702.29c).
  map(alt(lit('you cycle ~'), lit('you cycle this card')), () => ({ ev: 'discards' as const, whose: 'your' as const, cycled: true as const })),
  // "A spell or ability an opponent controls causes you to discard ~": one player's doing, another's discard.
  map(seq(lit('a spell or ability an opponent controls causes you to discard'), alt(map(alt(lit('~'), lit('this card')), () => 'itself' as const), map(seq(word('a', 'an'), filterPhrase), ([, f]) => f))), ([, f]) => {
    const k = f === 'itself' ? {} : f.plural ? null : cardKind(f.f);
    return k ? { ev: 'discards' as const, whose: 'your' as const, causedBy: 'opponent' as const, ...(f === 'itself' ? { itself: true as const } : some(k)) } : null;
  }),
  // "You cycle or discard another card": to cycle a card is to discard it (CR 702.29a), so it is one event.
  map(seq(opt(lit('you cycle or')), alt(lit('you discard another'), lit('discard another')), filterPhrase), ([, , f]) => {
    const k = f.plural ? null : cardKind(f.f);
    return k ? { ev: 'discards' as const, whose: 'your' as const, filter: sortFilter({ ...k, other: true }) } : null;
  }),
  map(seq(whoseWord, word('discard', 'discards'), lit('one or more'), filterPhrase), ([w, , , f]) => {
    const k = f.plural ? cardKind(f.f) : null;
    return k ? { ev: 'discards' as const, whose: w, oneOrMore: true as const, ...some(k) } : null;
  }),
  map(seq(whoseWord, word('discard', 'discards'), word('a', 'an'), filterPhrase), ([w, , , f]) => {
    const k = f.plural ? null : cardKind(f.f);
    return k ? { ev: 'discards' as const, whose: w, ...some(k) } : null;
  }),
);

const IN_EXILE: ObjectFilter = { nameIsSelf: true, zone: 'exile' };
/** "+1/+1 counter", "time counters", or counters of any kind. */
const counterWords: P<{ counter?: string }> = alt(
  map(seq(counterKind, word('counter', 'counters')), ([kind]) => ({ counter: kind })),
  map(word('counter', 'counters'), () => ({})),
);
const many: P<boolean> = alt(map(lit('one or more'), () => true), map(word('a', 'an'), () => false));
const group = (yes: boolean): { oneOrMore?: true } => (yes ? { oneOrMore: true as const } : {});

const anyOrdinal: P<number> = map(word(...ORDINAL_WORDS), (w) => ORDINAL_WORDS.indexOf(w) + 1);
/**
 * CR 122.1, 122.6: counters put on a permanent or removed from one. "You put", "you remove": the
 * player who does it. "a counter": once for each counter; "one or more counters": once for each
 * permanent they go on.
 */
const counterEvent: P<TriggerIR> = alt<P<TriggerIR>[]>(
  map(seq(whoseWord, word('get', 'gets'), lit('one or more'), alt(map(lit('{E}'), () => 'energy'), map(seq(word('poison', 'rad', 'experience', 'energy'), word('counters')), ([k]) => k))), ([w, , , counter]) => ({ ev: 'getsCounters' as const, whose: w, oneOrMore: true as const, counter })),
  // "When the tenth +1/+1 counter is put on ~": the event that brings it to ten or past it.
  map(seq(word('the'), anyOrdinal, counterKind, lit('counter is put on ~')), ([, n, kind]) => (n > 1 ? { ev: 'countersPut' as const, oneOrMore: true as const, counter: kind, reaches: n, filter: { nameIsSelf: true as const } } : null)),
  map(seq(whoseWord, word('put', 'puts'), many, counterWords, word('on'), onePermanent), ([w, , n, k, , f]) => ({ ev: 'countersPut' as const, whose: w, ...group(n), ...k, filter: f })),
  map(seq(many, counterWords, alt(lit('is put on'), lit('are put on')), onePermanent), ([n, k, , f]) => ({ ev: 'countersPut' as const, ...group(n), ...k, filter: f })),
  // "Whenever a time counter is removed from this card while it's exiled" (CR 702.62): it triggers there (compile.ts gives it its zone).
  map(seq(whoseWord, word('remove', 'removes'), many, counterWords, lit("from ~ while it's exiled")), ([w, , n, k]) => ({ ev: 'counterRemoved' as const, whose: w, ...group(n), ...k, filter: IN_EXILE })),
  map(seq(many, counterWords, alt(lit('is removed from'), lit('are removed from')), lit("~ while it's exiled")), ([n, k]) => ({ ev: 'counterRemoved' as const, ...group(n), ...k, filter: IN_EXILE })),
  map(lit("the last time counter is removed from ~ while it's exiled"), () => ({ ev: 'counterRemoved' as const, counter: 'time', last: true as const, filter: IN_EXILE })),
  map(seq(whoseWord, word('remove', 'removes'), many, counterWords, word('from'), onePermanent), ([w, , n, k, , f]) => ({ ev: 'counterRemoved' as const, whose: w, ...group(n), ...k, filter: f })),
  map(seq(many, counterWords, alt(lit('is removed from'), lit('are removed from')), onePermanent), ([n, k, , f]) => ({ ev: 'counterRemoved' as const, ...group(n), ...k, filter: f })),
);

/** Whether the words from..to speak of a card ("a creature card"), which a token is not (CR 108.2). */
const saysCard = (t: readonly Token[], from: number, to: number): boolean => t.slice(from, to).some((tk) => tk.k === 'word' && (tk.w === 'card' || tk.w === 'cards'));

/** "a card", "a creature card", "one or more cards", with whether it is a group. */
const cards: P<{ kind: ObjectFilter; group: boolean; card: boolean }> = (t, i, c) => {
  const head = many(t, i, c);
  const f = head ? filterPhrase(t, head.i, c) : null;
  if (!head || !f || f.v.plural !== head.v) return null;
  const kind = cardKind(f.v.f);
  return kind ? { v: { kind, group: head.v, card: saysCard(t, head.i, f.i) }, i: f.i } : null;
};

/**
 * CR 406: "a card is exiled from a graveyard"; "a creature you control is exiled" is a permanent
 * leaving the battlefield for exile (CR 603.10a looks back). A token is no card.
 */
const attachedExile: P<TriggerIR> = map(seq(attachedSubject, lit('is exiled')), ([a]) => ({ ev: 'exiled' as const, ...a, from: ['battlefield' as ZoneName] }));
const exileEvent: P<TriggerIR> = map(seq(alt(map(lit('~'), () => ({ kind: SELF, group: false, card: false })), cards), alt(lit('is exiled'), lit('are exiled')), opt(fromZone)), ([s, , z]) => {
  if (s.card && !z) return { ev: 'exiled' as const, ...group(s.group), filter: sortFilter({ ...s.kind, token: false }) };
  if (!s.card && z) return null;
  return { ev: 'exiled' as const, ...group(s.group), ...some(s.kind), ...(z ?? { from: ['battlefield' as ZoneName] }) };
});

const graveyard: P<{ whose?: Whose }> = alt(
  map(lit('your graveyard'), () => ({ whose: 'your' as const })),
  map(lit("an opponent's graveyard"), () => ({ whose: 'opponent' as const })),
  map(lit('a graveyard'), () => ({})),
);

/** CR 404: "a card leaves your graveyard", "a card is put into a graveyard from a library" (from anywhere when it says so). */
const graveyardEvent: P<TriggerIR> = alt<P<TriggerIR>[]>(
  map(lit('another card is put into your graveyard from anywhere'), () => ({ ev: 'putIntoGraveyard' as const, filter: { other: true, token: false }, whose: 'your' as const })),
  map(seq(cards, word('leaves', 'leave'), graveyard), ([s, , g]) => (s.card ? { ev: 'leavesGraveyard' as const, ...group(s.group), ...some(s.kind), ...g } : null)),
  map(seq(cards, alt(lit('is put into exile'), lit('are put into exile')), fromZone), ([s, , z]) => (s.card ? { ev: 'exiled' as const, ...group(s.group), ...some(s.kind), ...z } : null)),
  map(seq(cards, alt(lit('is put into'), lit('are put into')), graveyard, alt(map(lit('from anywhere'), () => ({})), map(alt(lit('from a library'), lit('from your library'), lit('from their library')), () => ({ from: ['library' as ZoneName] })))),
    ([s, , g, z]) => (s.card ? { ev: 'putIntoGraveyard' as const, ...group(s.group), filter: sortFilter({ ...s.kind, token: false }), ...g, ...z } : null)),
);

/** CR 119.3. */
const lifeEvent: P<TriggerIR> = alt<P<TriggerIR>[]>(
  map(lit('one or more opponents lose life'), () => ({ ev: 'losesLife' as const, whose: 'opponent' as const, oneOrMore: true as const })),
  map(seq(whoseWord, word('lose', 'loses'), word('life')), ([w]) => ({ ev: 'losesLife' as const, whose: w })),
  // "Whenever one or more opponents each lose exactly 1 life": of those who lose it at once, the ones who lose that much.
  map(seq(lit('one or more opponents each lose exactly'), number, word('life')), ([, n]) => ({ ev: 'losesLife' as const, whose: 'opponent' as const, oneOrMore: true as const, more: { amount: ['=', n] as [Comparison, number] } })),
  map(seq(whoseWord, lit('(lose|loses) exactly'), number, word('life')), ([w, , n]) => ({ ev: 'losesLife' as const, whose: w, more: { amount: ['=', n] as [Comparison, number] } })),
);

/** CR 602.2: "you activate an ability of an artifact"; mana abilities are abilities too (CR 605.1a). */
const activateEvent: P<TriggerIR> = alt<P<TriggerIR>[]>(
  map(seq(lit('an opponent activates an ability of'), onePermanent, lit('they control')), ([, f]) => (f.controller === undefined ? { ev: 'activates' as const, whose: 'opponent' as const, filter: sortFilter({ ...f, controller: 'opponent' }) } : null)),
  map(seq(whoseWord, word('activate', 'activates'), lit('an ability of'), onePermanent), ([w, , , f]) => ({ ev: 'activates' as const, whose: w, filter: f })),
  // "You roll a 1 or 2": a die shows no less than 1.
  map(seq(whoseWord, word('roll', 'rolls'), lit('a 1 or 2')), ([w]) => ({ ev: 'rolls' as const, whose: w, result: ['<=', 2] as [Comparison, number] })),
  // "You roll a 4 or higher", "you roll a die": once for each die (CR 706.2).
  map(seq(whoseWord, word('roll', 'rolls'), word('a', 'an'), alt(map(word('die'), () => undefined), map(seq(number, opt(alt(map(lit('or (higher|greater|more)'), () => '>=' as const), map(lit('or (lower|less)'), () => '<=' as const)))), ([n, cmp]): [Comparison, number] => [cmp ?? '=', n]))), ([w, , , result]) =>
    ({ ev: 'rolls' as const, whose: w, ...(result ? { result } : {}) })),
  // "An opponent taps an artifact for mana" (CR 106.12). One that adds mana is a mana ability itself (CR 605.1b; RuleModIR tapBonus).
  map(seq(whoseWord, word('tap', 'taps'), onePermanent, lit('for mana'), not(seq(punct(','), alt(word('add'), lit('you add'), lit('that player adds'))))), ([w, , f]) => ({ ev: 'tapsForMana' as const, whose: w, filter: f })),
  // CR 605.3b: mana abilities resolve as they are activated.
  map(lit('a mana ability of ~ resolves'), () => ({ ev: 'manaResolves' as const, filter: { nameIsSelf: true as const } })),
  map(seq(whoseWord, word('activate', 'activates'), lit('an ability')), ([w]) => ({ ev: 'activates' as const, whose: w })),
);

/** What a "cast" trigger says of the spell: a spell, or a card that is cast. */
const spellKind = (f: ObjectFilter): { filter?: ObjectFilter } | null => (f.zone !== undefined && f.zone !== 'stack' ? null : some(kindOf(f)));

/**
 * CR 305.1, 601.2a: "you play a land", and where a spell or a land came from: "you cast a spell
 * from exile", "you play a card from exile" (to play a card is to play it as a land or to cast it,
 * CR 701.18b: two events of one ability).
 */
const playEvent: P<TriggerIR> = alt<P<TriggerIR>[]>(
  map(seq(whoseWord, word('play', 'plays'), lit('a land'), opt(fromZone)), ([w, , , z]) => ({ ev: 'playsLand' as const, whose: w, ...(z ?? {}) })),
  map(seq(whoseWord, word('play', 'plays'), lit('a card'), fromZone), ([w, , , z]) => ({ ev: 'cast' as const, whose: w, ...z, or: [{ ev: 'playsLand' as const, whose: w, ...z }] })),
  map(seq(whoseWord, word('cast', 'casts'), word('a', 'an'), filterPhrase, fromZone), ([w, , , f, z]) => {
    const k = f.plural ? null : spellKind(f.f);
    return k ? { ev: 'cast' as const, whose: w, ...k, ...z } : null;
  }),
  // "a creature spell from your graveyard": the filter grammar reads the zone into the description.
  map(seq(whoseWord, word('cast', 'casts'), word('a', 'an'), filterPhrase), ([w, , , f]) => {
    if (f.plural || (f.f.zone !== 'graveyard' && f.f.zone !== 'hand') || f.f.controller !== 'you') return null;
    const { controller: _c, ...rest } = f.f;
    return { ev: 'cast' as const, whose: w, ...some(kindOf(rest)), from: [f.f.zone], fromWhose: 'your' as const };
  }),
  // "a spell with one or more targets" (CR 115.1).
  map(seq(whoseWord, word('cast', 'casts'), word('a', 'an'), filterPhrase, lit('with one or more targets')), ([w, , , f]) => {
    const k = f.plural ? null : spellKind(f.f);
    return k ? { ev: 'cast' as const, whose: w, ...k, aimed: true as const } : null;
  }),
  // "an Aura spell that targets a modified permanent you control" (CR 115.1): one such permanent among its targets is enough.
  map(seq(whoseWord, word('cast', 'casts'), word('a', 'an'), filterPhrase, lit('that targets'), word('a', 'an'), filterPhrase), ([w, , , f, , , at]) => {
    const k = f.plural || at.plural || (at.f.zone !== undefined && at.f.zone !== 'battlefield') ? null : spellKind(f.f);
    return k ? { ev: 'cast' as const, whose: w, ...k, targets: at.f } : null;
  }),
);

const CREATURE: ObjectFilter = { types: ['creature'] };
const controlledBy = (f: ObjectFilter, w: Whose): ObjectFilter => sortFilter(w === 'each' ? f : { ...f, controller: w === 'your' ? 'you' : 'opponent' });

/**
 * Attacks and blocks that are counted or told from the defending side (CR 508.1, 509.1, 506.2):
 * "you attack with three or more Athletes", "an opponent attacks you with three or more
 * creatures", "an opponent attacks a player other than you" (once for each such player),
 * "~ and at least two other creatures attack", "you block with three or more creatures".
 */
const combatEvent: P<TriggerIR> = alt<P<TriggerIR>[]>(
  map(lit('the final chapter ability of a saga you control resolves'), () => ({ ev: 'chapterResolved' as const, filter: { subtypes: ['Saga'], controller: 'you' as const } })),
  map(seq(whoseWord, word('attack', 'attacks'), opt(word('you')), word('with'), atLeast, filterPhrase), ([w, , you, , n, f]) => {
    const p = f.plural ? permanent(f.f) : null;
    if (!p || p.controller !== undefined || (you !== undefined && w === 'your')) return null;
    return { ev: 'attacks' as const, whose: w, oneOrMore: true as const, filter: controlledBy(p, w), attackers: n, ...(you !== undefined ? { defender: 'you' as const } : {}) };
  }),
  map(lit('you untap one or more permanents during your untap step'), () => ({ ev: 'untapped' as const, oneOrMore: true as const, filter: { controller: 'you' as const }, turn: 'your' as const, during: ['untap' as const] })),
  // "Another player attacks with two or more creatures": of the players there are, an opponent (CR 102.2).
  map(seq(lit('another player attacks with'), atLeast, filterPhrase), ([, n, f]) => {
    const p = f.plural ? permanent(f.f) : null;
    return p && p.controller === undefined ? { ev: 'attacks' as const, whose: 'opponent' as const, oneOrMore: true as const, filter: controlledBy(p, 'opponent'), attackers: n } : null;
  }),
  map(seq(whoseWord, word('attack', 'attacks'), lit('with creatures')), ([w]) => ({ ev: 'attacks' as const, whose: w, oneOrMore: true as const, filter: controlledBy(CREATURE, w) })),
  map(seq(alt(map(lit('an opponent'), () => 'opponent' as const), map(lit('a player'), () => 'each' as const)), word('attacks'), alt(map(youOrYours, () => 'youOrYours' as const), map(word('you'), () => 'you' as const), map(alt(lit('a player other than you'), lit('one of your opponents')), () => 'notYou' as const))),
    ([w, , d]) => ({ ev: 'attacks' as const, whose: w, oneOrMore: true as const, filter: controlledBy(CREATURE, w), defender: d })),
  // Auras on players (CR 303.4m): "you attack enchanted player [with one or more creatures]", "enchanted player is attacked".
  map(seq(whoseWord, word('attack', 'attacks'), lit('enchanted player or a planeswalker they control')), ([w]) => ({ ev: 'attacks' as const, whose: w, oneOrMore: true as const, filter: controlledBy(CREATURE, w), defender: 'enchantedOrTheirs' as const })),
  map(seq(whoseWord, word('attack', 'attacks'), lit('enchanted player'), opt(seq(word('with'), atLeast, filterPhrase))), ([w, , , n]) => {
    const p = n === undefined ? CREATURE : n[2].plural ? permanent(n[2].f) : null;
    if (!p || p.controller !== undefined) return null;
    return { ev: 'attacks' as const, whose: w, oneOrMore: true as const, filter: controlledBy(p, w), ...(n === undefined ? {} : { attackers: n[1] }), defender: 'enchanted' as const };
  }),
  map(lit('enchanted player is attacked'), () => ({ ev: 'attacks' as const, oneOrMore: true as const, filter: CREATURE, defender: 'enchanted' as const })),
  map(seq(lit('~ and at least'), number, lit('other creatures attack')), ([, n]) => ({ ev: 'attacks' as const, filter: SELF, alongside: ['>=', n] as [Comparison, number] })),
  map(seq(lit('you block with'), atLeast, filterPhrase), ([, n, f]) => {
    const p = f.plural ? permanent(f.f) : null;
    return p && p.controller === undefined ? { ev: 'blocks' as const, oneOrMore: true as const, filter: controlledBy(p, 'your'), attackers: n } : null;
  }),
);

/** CR 120.2: "a permanent you control deals noncombat damage (to a player / to an opponent)". */
const noncombatEvent: P<TriggerIR> = map(
  seq(alt(attachedSubject, groupSubject, map(subject, (f) => ({ filter: f }))), lit('(deals|deal) noncombat damage'), opt(alt(map(lit('to a player'), () => 'each' as const), map(lit('to an opponent'), () => 'opponent' as const)))),
  ([a, , w]) => ({ ev: 'dealsDamage' as const, ...a, noncombat: true as const, ...(w ? { whose: w } : {}) }),
);

const allMore: P<TriggerIR> = alt(auraEvents, createEvent, sacrificeEvent, discardEvent, counterEvent, exileEvent, attachedExile, graveyardEvent, lifeEvent, activateEvent, playEvent, combatEvent, noncombatEvent);

const CARDS_MOVED: readonly string[] = ['discards', 'leavesGraveyard', 'putIntoGraveyard'];
/** Words that speak of the things of a group event ("sacrifice one or more Foods ... exile them"). */
const OF_THE_GROUP: ReadonlySet<string> = new Set(['it', 'its', "it's", 'itself', 'them', 'those', 'that']);

/**
 * A group event ("one or more cards", "three or more creatures") triggers once for all of them,
 * and the engine then knows of one of them only: when the effect speaks of "them", "those
 * creatures", "it" or "that much", the event is not read. ("That player" is known. Counters go on
 * one permanent, which is "it".)
 */
const ofGroup = (events: P<TriggerIR>): P<TriggerIR> => (t, i, c) => {
  const r = events(t, i, c);
  if (!r || !r.v.oneOrMore || r.v.ev === 'countersPut' || r.v.ev === 'counterRemoved' || r.v.ev === 'getsCounters') return r;
  const refers = t.slice(r.i).some((tk, k, rest) => {
    if (tk.k !== 'word' || !OF_THE_GROUP.has(tk.w)) return false;
    // Of an event about several opponents (TriggerMore.players) those players are known, and who controls "those creatures": the player attacking.
    if (r.v.more?.players && (r.v.ev === 'dealsDamage' || r.v.whose === undefined) && tk.w === 'those' && (lit("those (opponents|opponents'|players|players'|cards|spells)")(rest, k, c) !== null || lit('the controller of those creatures')(rest, k - 3, c) !== null)) return false;
    // "You may draw cards ... If you do, discard that many cards": as many as were drawn.
    if (r.v.more?.players && tk.w === 'that' && lit('discard that many')(rest, k - 1, c) !== null) return false;
    // "~ becomes blocked by one or more Walls, it gets ...": the one, not the group on the other side.
    if (r.v.opposing && ['it', 'its', 'itself'].includes(tk.w)) return false;
    // Creatures declared together are all known ("those creatures", "each of them"; triggers.ts), but not one of them.
    if (r.v.ev === 'attacks' && !r.v.or && (tk.w === 'them' || (tk.w === 'those' && rest[k + 1]?.k === 'word' && (rest[k + 1] as { w: string }).w === 'creatures'))) return false;
    // "Whenever either of those creatures deals combat damage ..., put a counter on it": the one that did.
    if (r.v.ev === 'attacks' && tk.w === 'it' && rest.slice(0, k).some((_, j) => lit('whenever (any|either|one) of those creatures')(rest, j, c) !== null)) return false;
    const next = rest[k + 1];
    const says = (at: number, ...ws: string[]): boolean => { const x = rest[at]; return x?.k === 'word' && ws.includes(x.w); };
    // "Tokens that are tapped": no thing of the group. "That token": the one this effect made.
    if (tk.w === 'that' && says(k + 1, 'are', 'is')) return false;
    if (tk.w === 'that' && says(k + 1, 'token') && rest.slice(0, k).some((_, j) => says(j, 'create'))) return false;
    // How many were declared together is known (triggers.ts declaredTogether).
    if (tk.w === 'that' && says(k + 1, 'many', 'much') && r.v.ev === 'attacks' && !r.v.or) return false;
    // So is how many moved at one time ("whenever you discard one or more cards, ... that many ..."; triggers.ts movedTogether).
    if (tk.w === 'that' && says(k + 1, 'many', 'much') && countsMoved(r.v) && !r.v.or) return false;
    // "Whenever you discard one or more cards, target creature gets ... Whenever that creature deals combat damage": the target; cards discarded or milled are none.
    if ((r.v.ev === 'discards' || r.v.ev === 'mills') && !r.v.or && tk.w === 'that' && says(k + 1, 'creature') && rest.slice(0, k).some((_, j) => says(j, 'target') && says(j + 1, 'creature'))) return false;
    // "Shuffle ~ into its owner's library": the source's owner. "If your library has no cards in it": in the library.
    if (tk.w === 'its' && lit("~ into its owner's library")(rest, k - 2, c) !== null) return false;
    if (tk.w === 'it' && lit('your library has no cards in it')(rest, k - 6, c) !== null) return false;
    // "Return ~ ... with a +1/+1 counter on it": what enters.
    if (tk.w === 'it' && says(k - 1, 'on') && says(k - 2, 'counter', 'counters') && rest.slice(Math.max(0, k - 6), k - 2).some((x) => x.k === 'word' && x.w === 'with')) return false;
    // "One or more opponents lose life, you may cast target ... card ...; if that spell ..., exile it": players are no "it"; it is the target.
    // "An opponent attacks you, choose target creature attacking you. Put a stun counter on that creature": the target as well.
    if ((r.v.ev === 'losesLife' || (r.v.ev === 'attacks' && r.v.whose === 'opponent')) && !r.v.or && (tk.w === 'it' || (tk.w === 'that' && next?.k === 'word' && ['spell', 'card', 'creature'].includes(next.w))) && rest.slice(0, k).some((x) => x.k === 'word' && x.w === 'target')) return false;
    // Cards that moved together are found again by "one of them" (effects/pick.ts); what is done to that one afterwards is "it".
    if (!r.v.or && CARDS_MOVED.includes(r.v.ev)) {
      // "Put them onto the battlefield", "exile them": every card that moved with the first is known (triggers.ts, the "also" bindings).
      if (tk.w === 'them' && r.v.ev !== 'leavesGraveyard' && says(k - 1, 'put', 'exile')) return false;
      const before = rest.slice(0, k);
      const picked = (at: number): boolean => at >= 1 && [['one', 'of', 'them'], ['among', 'those', 'cards']].some((ws) => ws.every((w, j) => { const x = rest[at - 1 + j]; return x?.k === 'word' && x.w === w; }));
      if ((tk.w === 'them' && picked(k - 1)) || (tk.w === 'those' && picked(k)) || (tk.w === 'it' && before.some((_, j) => picked(j)))) return false;
      // "Choose one that hasn't been chosen this turn".
      if (tk.w === 'that' && next?.k === 'word' && next.w === "hasn't") return false;
    }
    // "Look at the top five cards ... You may reveal a creature card from among them and put it into your hand": the cards looked at.
    if (ofThoseSeen(rest, k, c)) return false;
    // "That player's library" is the player; "that card" after "exile the top card of" is that card.
    if (tk.w === 'that' && next?.k === 'word' && (next.w === 'player' || next.w === "player's")) return false;
    // "Look at the top five cards of your library. You may reveal a creature card from among them and put it into your hand": the cards looked at.
    if ((tk.w === 'them' || tk.w === 'it') && rest.slice(0, k).some((_, j) => seq(lit('look at the top'), number, lit('cards of your library'))(rest, j, c) !== null)) return false;
    // After "exile the top card of ... library", "that card" and "that spell" are the card exiled.
    const about = tk.w === 'it' || (tk.w === 'that' && next?.k === 'word' && (next.w === 'card' || next.w === 'spell'));
    return !(about && rest.slice(0, k).some((_, j) => lit('the top card of')(rest, j, c) !== null));
  });
  return refers ? null : r;
};
const moreEvents = ofGroup(allMore);
const rareEvents = ofGroup(eventsRare);
const scarceEvents = ofGroup(alt(eventsScarce, eventsTail));
const withGroup = ofGroup(selfAndGroup);

/**
 * "~ or another Dragon you control enters": one event said of the source and of every other such
 * object (CR 603.2). It is read as two events of the one ability, the first about the source; what
 * the event was about ("it") is the object that did it, whichever of them that was.
 */
const selfOrAnother = (one: P<TriggerIR>): P<TriggerIR> => (t, i, c) => {
  const head = lit('~ or')(t, i, c);
  const next = head ? t[head.i] : undefined;
  if (!head || next?.k !== 'word' || next.w !== 'another') return null;
  const r = one(t, head.i, c);
  if (!r || r.v.or || r.v.subject || r.v.oneOrMore || r.v.filter?.other !== true) return null;
  return { v: { ...r.v, filter: SELF, or: [r.v] }, i: r.i };
};

/** One event: what trigger.ts reads, or one of the above when it reads further; then "from exile" after "enters". */
const oneEvent: P<TriggerIR> = (t, i, c) => {
  const both = selfOrAnother(plainEvent)(t, i, c) ?? selfOrHost(plainEvent)(t, i, c);
  return both ?? longest(plainEvent, withGroup, eitherSubject(plainEvent))(t, i, c);
};
const plainEvent: P<TriggerIR> = (t, i, c) => {
  // (attackYou: grammar/shields.ts, with its own care about "them".)
  const base = longest(knownEvent, moreEvents, nthEvent, attackYou, becomesMonarchEvent, completesDungeonEvent, dayNightEvent, winsFlipEvent, ringTemptsEvent, eventsMore, eventsWide, rareEvents, scarceEvents);
  // "enchanted player casts a spell", "the monarch draws a card" (designations.ts).
  const r = longest(base, namedPlayerEvent(base), namedControllerEvent(base))(t, i, c);
  if (!r) return null;
  const late = whenInTurn(r.v)(t, r.i, c);
  if (late) return late;
  if (r.v.ev === 'enters' && r.v.from === undefined && r.v.subject === undefined) {
    // Not "enters from your hand": a creature that is cast enters from the stack (CR 608.3), and
    // whether the card means that one too is its author's to say. The words stay unread.
    const z = fromZone(t, r.i, c);
    // (Attacking as it enters, it was not cast.)
    if (z && (!z.v.from?.includes('hand') || seq(punct(','), lit("if it's attacking"))(t, z.i, c))) return { v: { ...r.v, ...z.v }, i: z.i };
    const step = duringStep(t, r.i, c);
    if (step) return { v: { ...r.v, during: [step.v] }, i: step.i };
  }
  // "Whenever ~ attacks while saddled" (CR 702.171b): said of the permanent the event is about, as it happens.
  const ridden = r.v.filter?.nameIsSelf === true && r.v.filter.designation === undefined ? lit('while saddled')(t, r.i, c) : null;
  if (ridden) return { v: { ...r.v, filter: { ...r.v.filter, designation: 'saddled' } }, i: ridden.i };
  // "... while you don't control another Dinosaur": only a condition about you and what you control, and only of one event.
  const meanwhile = r.v.or || r.v.while ? null : seq(word('while'), condition)(t, r.i, c);
  if (meanwhile && !/"it"|thatPlayer|"bound"|"target"/.test(JSON.stringify(meanwhile.v[1]))) return { v: { ...r.v, while: meanwhile.v[1] }, i: meanwhile.i };
  return r;
};

/** "Enters during the declare attackers step" (CR 508, 509). */
const duringStep: P<Step> = alt(map(lit('during the declare attackers step'), () => 'declareAttackers' as const), map(lit('during the declare blockers step'), () => 'declareBlockers' as const));

const duringTurn: P<'your' | 'notYours'> = alt(
  map(lit('during your turn'), () => 'your' as const),
  map(alt(lit("during an opponent's turn"), lit("during each opponent's turn"), lit("during your opponents' turns")), () => 'notYours' as const),
);

/** Words that speak of what the event was about: after a list of different events they could mean different things. */
const REFERS: ReadonlySet<string> = new Set(['it', 'its', "it's", 'itself', 'they', 'them', 'their', 'that', 'those']);

/**
 * The event after "or". It may leave out its subject ("you cast a spell or activate an ability",
 * "a creature you control dies or is exiled"): then it is read with the words the first event
 * began with, the most of them that make an event with what follows.
 */
function nextEvent(t: readonly Token[], start: number, firstEnd: number, at: number, c: Parameters<P<TriggerIR>>[2]): (Res<TriggerIR> & { shared?: true }) | null {
  const full = oneEvent(t, at, c);
  if (full) return full;
  for (let k = firstEnd - 1; k > start; k--) {
    const lead = k - start;
    const r = oneEvent([...t.slice(start, k), ...t.slice(at)], 0, c);
    if (r && r.i > lead) return { v: r.v, i: at + (r.i - lead), shared: true };
  }
  return null;
}

/** "Search your library for a basic land card, reveal it, put it into your hand, then shuffle": "it" is the card found (CR 701.23), whatever the ability triggered on. */
function withoutSearch(t: readonly Token[]): readonly Token[] {
  const from = t.findIndex((tk) => tk.k === 'word' && tk.w === 'search');
  const to = t.findIndex((tk, i) => i > from && tk.k === 'word' && tk.w === 'shuffle');
  return from < 0 || to < 0 ? t : [...t.slice(0, from), ...t.slice(to)];
}

/**
 * "When/Whenever <event>" with more events and "<event> or <event>" (TriggerIR.or), or what
 * trigger.ts reads. A list is not read, and the first event stands alone as before, when:
 *  - an event of it does not read whole;
 *  - the effect speaks of "it", "that creature", "they", "that much": the events are about
 *    different things, and which is meant is the players' to say;
 *  - "during your turn" follows the last event: it may belong to that one or to all.
 * "during an opponent's turn" between two events belongs to the event before it (TriggerIR.turn).
 */
export const trigger: P<TriggerIR> = (t, i, c) => {
  const w = word('when', 'whenever')(t, i, c);
  const first = w ? oneEvent(t, w.i, c) : null;
  if (!w || !first) return namedPlayerStep(plainTrigger)(t, i, c) ?? plainTrigger(t, i, c);
  const alone: Res<TriggerIR> = { v: first.v, i: first.i };
  const events: TriggerIR[] = [first.v];
  let at = first.i;
  let shared = false;
  for (;;) {
    const turn = duringTurn(t, at, c);
    // "Whenever you cast a noncreature spell and whenever you draw your third card each turn": either of them, as "or".
    const or = alt(seq(word('or', 'and'), word('when', 'whenever')), word('or'))(t, turn ? turn.i : at, c);
    const next = or ? nextEvent(t, w.i, first.i, or.i, c) : null;
    if (!next) break;
    if (turn) {
      // Said of the whole event before it: of both halves of "~ or another creature you control dies".
      const last = events[events.length - 1] as TriggerIR;
      events[events.length - 1] = { ...last, turn: turn.v, ...(last.or ? { or: last.or.map((e) => ({ ...e, turn: turn.v })) } : {}) };
    }
    events.push(next.v);
    shared = shared || next.shared === true;
    at = next.i;
  }
  if (events.length === 1) return alone;
  if (duringTurn(t, at, c)) return alone;
  // (Of the one permanent the source is attached to, whichever way it left, "it" is that permanent.)
  // (And of ~ itself: whatever happened to it, "it" is ~.)
  const same = (shared && events.every((e) => e.subject === 'attached' && (e.ev === 'dies' || e.ev === 'exiled')))
    || events.every((e) => ['enters', 'dies'].includes(e.ev) && !e.or && e.filter?.nameIsSelf === true && Object.keys(e.filter).length === 1);
  // "Copy that spell or ability": whichever set it off (effects/copies.ts).
  const either = events.every((e) => e.ev === 'cast' || e.ev === 'activates') && lit('copy that spell or ability')(t, t[at]?.k === 'punct' ? at + 1 : at, c) !== null;
  if (!same && !either && withoutSearch(t.slice(at)).some((tk) => tk.k === 'word' && REFERS.has(tk.w))) return alone;
  const [a, b] = events;
  // "you attack or block with three or more creatures": the number is said of both.
  if (events.length === 2 && shared && a && b && a.ev === 'attacks' && a.oneOrMore && !a.attackers && !a.whose && b.ev === 'blocks' && b.attackers) events[0] = { ...a, whose: 'your', attackers: b.attackers };
  const flat = events.flatMap(({ or: more, ...e }) => [e, ...(more ?? [])]);
  return { v: { ...(flat[0] as TriggerIR), or: flat.slice(1) }, i: at };
};

/**
 * "When you sacrifice a Food this turn, ...": inside an effect, a delayed triggered ability that
 * lasts until the turn ends (CR 603.7b).
 */
const eventThisTurn: P<TriggerIR> = map(seq(word('when', 'whenever'), oneEvent, lit('this turn')), ([, e]) => (e.or && !(e.ev === 'dealsDamage' && e.or.length === 1 && e.or[0]?.victim?.types?.join() === 'planeswalker') ? null : e));
export const delayedThisTurn: P<TriggerIR> = (t, i, c) => {
  const plain = eventThisTurn(t, i, c);
  if (plain) return plain;
  // "Choose target opponent. Whenever a creature you control deals combat damage to that player this turn, ...": to the player spoken of, settled as it is set up (CR 603.7c).
  const at = t.findIndex((tk, k) => k > i && tk.k === 'word' && tk.w === 'that' && lit('that player this turn')(t, k, c) !== null && lit('damage to')(t, k - 2, c) !== null);
  const that = t[at];
  if (that?.k !== 'word') return null;
  const r = eventThisTurn([...t.slice(0, at), { ...that, w: 'a' }, ...t.slice(at + 1)], i, c);
  return r && r.i === at + 4 && r.v.ev === 'dealsDamage' && r.v.whose === 'each' && r.v.of === undefined ? { v: { ...r.v, of: 'thatPlayer' }, i: r.i } : null;
};

/** "When you next cast an instant or sorcery spell this turn": the first such event only (CR 603.7b). */
export const nextCastThisTurn: P<TriggerIR> = (t, i, c) => {
  const at = lit('when you next cast')(t, i, c);
  const r = at ? delayedThisTurn([...t.slice(0, i + 2), ...t.slice(i + 3)], i, c) : null;
  return r && r.v.ev === 'cast' && !r.v.oneOrMore && r.v.nth === undefined ? { v: r.v, i: r.i + 1 } : null;
};

/**
 * "When that creature dies this turn, ...", "When it becomes tapped this turn, ...": one permanent the
 * instructions before spoke of is watched until the turn ends (CR 603.7b-c). on: what is meant.
 */
export const watchedThisTurn: P<{ when: TriggerIR; on: Ref; dur?: 'endOfCombat' }> = alt(map(
  seq(word('when', 'whenever'), alt(thatRef('creature', 'permanent', 'planeswalker', 'artifact', 'land', 'token'), map(word('it'), (): Ref => ({ t: 'it', noun: 'permanent' }))),
    alt(map(word('dies'), () => 'dies' as const), map(lit('leaves the battlefield'), () => 'leaves' as const), map(lit('becomes tapped'), () => 'tapped' as const)), lit('this turn')),
  ([, on, ev]) => ({ when: { ev }, on })),
  // "When it dies under your control this turn": only if you still control it then (CR 603.10a).
  map(seq(word('when', 'whenever'), alt(thatRef('creature', 'permanent'), map(word('it'), (): Ref => ({ t: 'it', noun: 'permanent' }))), lit('dies under your control this turn')), ([, on]) => ({ when: { ev: 'dies' as const, filter: { controller: 'you' as const } }, on })),
  // "Whenever either of those creatures deals combat damage to a player this combat": of a group, whichever did.
  map(seq(word('whenever'), lit('(any|either|one) of those creatures deals combat damage to a player this'), word('turn', 'combat')),
    ([, , span]) => ({ when: { ev: 'dealsDamage' as const, whose: 'each' as const, combat: true as const }, on: { t: 'it' as const }, ...(span === 'combat' ? { dur: 'endOfCombat' as const } : {}) })),
  // "Whenever that creature deals combat damage to a player this combat", "... this turn" (CR 510.2).
  map(seq(word('whenever'), alt(thatRef('creature'), map(word('it'), (): Ref => ({ t: 'it', noun: 'permanent' }))), lit('deals combat damage to a player'), opt(lit('or planeswalker')), word('this'), word('turn', 'combat')),
    ([, on, , walker, , span]) => ({ when: { ev: 'dealsDamage' as const, whose: 'each' as const, combat: true as const, ...(walker ? { or: [{ ev: 'dealsDamage' as const, combat: true as const, victim: { types: ['planeswalker' as const] } }] } : {}) }, on, ...(span === 'combat' ? { dur: 'endOfCombat' as const } : {}) })),
);

/** "that creature", "any of those creatures", "a creature that fought this way": what the instructions before spoke of. */
const watchedOnes: P<{ on: Ref; fought?: true }> = alt<P<{ on: Ref; fought?: true }>[]>(
  map(lit('(any|either|one) of those creatures'), () => ({ on: { t: 'it' as const } })),
  map(lit('a creature that fought this way'), () => ({ on: { t: 'it' as const }, fought: true as const })),
  map(thatRef('creature'), (on) => ({ on })),
);
const A_CREATURE = lex('a creature');
/**
 * "Until your next turn, whenever any of those creatures deals combat damage to a player, ...",
 * "whenever that creature attacks the monarch this turn, ...": any event a creature can be the
 * subject of, watched on those permanents alone for that long (CR 603.7b-c).
 */
export const watchedFor: P<{ when: TriggerIR; on: Ref; dur: 'untilEOT' | 'untilYourNextTurn'; fought?: true; once?: true }> = (t, i, c) => {
  const first = seq(alt(map(lit('until your next turn'), () => 'untilYourNextTurn' as const), map(lit('until end of turn'), () => 'untilEOT' as const)), opt(punct(',')))(t, i, c);
  const head = seq(word('whenever', 'when'), watchedOnes)(t, first?.i ?? i, c);
  if (!head) return null;
  const said = [...A_CREATURE, ...t.slice(head.i)];
  const r = oneEvent(said, 0, c);
  if (!r || r.v.or || r.v.oneOrMore) return null;
  const { filter: _f, ...when } = r.v;
  let i2 = head.i + r.i - A_CREATURE.length;
  if (!first) {
    const end = lit('this turn')(t, i2, c);
    if (!end) return null;
    i2 = end.i;
  }
  return { v: { when, on: head.v[1].on, dur: first?.v[0] ?? 'untilEOT', ...(head.v[0] === 'when' ? { once: true as const } : {}), ...(head.v[1].fought ? { fought: true as const } : {}) }, i: i2 };
};

/** The attacked ones that are one player: "that player" is who is attacked ("whenever equipped creature attacks a player, ... that player ..."). */
const ONE_ATTACKED: readonly NonNullable<TriggerIR['defender']>[] = ['player', 'notYou'];
/** Events that say who "that player" is in the effect (triggers.ts binds 'player'): the player who did it. */
export function namesPlayer(w: TriggerIR): boolean {
  if (w.ev === 'dealtDamage' && w.toPlayer) return w.whose !== 'your';
  return ['getsCounters', 'spendsMana', 'scries', 'sacrificed', 'discards', 'losesLife', 'activates', 'tapsForMana', 'rolls', 'playsLand', 'losesGame', 'clashes', 'searches', 'shuffles', 'facesDilemma', 'paysLife', 'becomesMonarch', 'investigates', 'forages', 'givesGift'].includes(w.ev) || (w.ev === 'unblocked' && w.whose !== undefined) || (w.ev === 'attacks' && (w.whose !== undefined || (w.defender !== undefined && ONE_ATTACKED.includes(w.defender))));
}
