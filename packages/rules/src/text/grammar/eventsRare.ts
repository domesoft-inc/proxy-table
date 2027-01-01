// The rarest trigger events (CR 603.2), read beside those of eventsWide.ts: searches and shuffles, a
// dilemma faced, creatures that fight, evolve or become renowned, life paid, attacks counted for one
// player, and one event said of two descriptions ("an artifact creature or Vehicle you control").
import type { Comparison, ObjectFilter, TriggerIR } from '../../ir.js';
import type { Token } from '../lexer.js';
import type { P } from './kit.js';
import { ahead, alt, lit, map, not, number, opt, punct, seq, word } from './kit.js';
import { filterPhrase, sortFilter } from './filter.js';
import { attachedSubject, groupSubject, kindOf, knownEvent, opposingEvent, subject, whoseWord } from './trigger.js';
import { ORDINAL_WORDS } from './vocab.js';

const SELF: ObjectFilter = { nameIsSelf: true };
const onField = (f: ObjectFilter): ObjectFilter | null => (f.zone === undefined || f.zone === 'battlefield' ? kindOf(f) : null);
const ordinal: P<number> = map(word(...ORDINAL_WORDS), (w) => ORDINAL_WORDS.indexOf(w) + 1);

/** CR 701.23f, 701.24, 700.17, 119.4. */
const deed: P<TriggerIR> = alt<P<TriggerIR>[]>(
  map(seq(whoseWord, lit('(search|searches) (your|their) library')), ([w]) => ({ ev: 'searches' as const, whose: w })),
  map(seq(whoseWord, lit('(shuffle|shuffles) (your|their) library')), ([w]) => ({ ev: 'shuffles' as const, whose: w })),
  map(lit('a spell or ability causes a player to shuffle their library'), () => ({ ev: 'shuffles' as const, whose: 'each' as const })),
  map(seq(whoseWord, lit('(face|faces) a dilemma')), ([w]) => ({ ev: 'facesDilemma' as const, whose: w })),
  map(seq(whoseWord, word('discover', 'discovers')), ([w]) => ({ ev: 'discovers' as const, whose: w })),
  map(seq(whoseWord, lit('(manifest|manifests) dread')), ([w]) => ({ ev: 'manifestsDread' as const, whose: w })),
  map(seq(whoseWord, word('draw', 'draws'), lit('(your|their) first card during each of (your|their) draw steps')), ([w]) => ({ ev: 'draws' as const, whose: w, more: { drawStepFirst: true as const } })),
  map(seq(whoseWord, lit('(pay|pays) life')), ([w]) => ({ ev: 'paysLife' as const, whose: w })),
  // CR 701.54a: a creature is chosen each time the Ring tempts them, if they control one.
  map(lit('you choose a creature as your ring-bearer'), () => ({ ev: 'ringTempts' as const, whose: 'your' as const, more: { chosen: true as const } })),
);

/** "Draws their second card during their turn", "casts their second spell during their turn": counted over that turn (CR 603.2h). */
const inTheirTurn: P<TriggerIR> = alt<P<TriggerIR>[]>(
  map(seq(whoseWord, word('cast', 'casts'), word('your', 'their'), ordinal, lit('spell during (your|their) turn')), ([w, , , nth]) => ({ ev: 'cast' as const, whose: w, nth, turn: 'theirs' as const })),
  map(seq(whoseWord, word('draw', 'draws'), word('your', 'their'), ordinal, lit('card during (your|their) turn')), ([w, , , nth]) => ({ ev: 'draws' as const, whose: w, nth, turn: 'theirs' as const })),
  map(seq(whoseWord, alt(map(lit('(draw|draws) a card'), () => 'draws' as const), map(lit('(gain|gains) life'), () => 'gainsLife' as const)), lit('during their turn')), ([w, ev]) => (w === 'your' ? null : { ev, whose: w, turn: 'theirs' as const })),
  // "Your first or second card each turn": either of the two.
  map(seq(whoseWord, word('draw', 'draws'), word('your', 'their'), ordinal, word('or'), ordinal, lit('card each turn')), ([w, , , a, , b]) => (a === b ? null : { ev: 'draws' as const, whose: w, nth: a, or: [{ ev: 'draws' as const, whose: w, nth: b }] })),
);

/** "An opponent who controls an artifact named ~ draws a card during their turn" (CR 603.2): asked as the event happens. */
const controlling: P<TriggerIR> = map(seq(alt(map(lit('an opponent'), () => 'opponent' as const), map(lit('a player'), () => 'each' as const)), lit('who controls'), word('a', 'an'), filterPhrase,
  alt(map(lit('draws a card'), () => 'draws' as const), map(lit('gains life'), () => 'gainsLife' as const)), opt(lit('during their turn'))), ([whose, , , f, ev, theirs]) => {
  const what = f.plural ? null : onField(f.f);
  return !what || what.controller !== undefined ? null : { ev, whose, ...(theirs ? { turn: 'theirs' as const } : {}), more: { who: what } };
});

/** "The fourth spell of a turn is cast": of all players' spells together (CR 603.2h). */
const spellOfTurn: P<TriggerIR> = map(seq(word('the'), ordinal, lit('spell of a turn is cast')), ([, n]) => ({ ev: 'cast' as const, whose: 'each' as const, more: { spellOfTurn: n } }));

/** What a creature does or becomes: CR 701.14, 702.100b, 702.112b. */
const creatureDeed: P<TriggerIR> = map(
  seq(alt(attachedSubject, groupSubject, map(subject, (f) => ({ filter: f }))), alt<P<'fights' | 'evolves' | 'trains' | 'becomesRenowned'>[]>(map(word('trains'), () => 'trains'), map(word('fights', 'fight'), () => 'fights'), map(word('evolves'), () => 'evolves'), map(lit('becomes renowned'), () => 'becomesRenowned'))),
  ([a, ev]) => ({ ev, ...a }),
);

/** "You attack a player with one or more equipped creatures": once for each player attacked that way (CR 508.1, 603.2c). */
const attackPlayer: P<TriggerIR> = alt<P<TriggerIR>[]>(
  map(seq(lit('you attack a player with one or more'), opt(word('equipped')), filterPhrase), ([, equipped, f]) => {
    const what = f.plural ? onField(f.f) : null;
    return !what || what.controller !== undefined || (equipped !== undefined && what.attached !== undefined) ? null : { ev: 'attacks' as const, filter: sortFilter({ ...what, controller: 'you', ...(equipped === undefined ? {} : { attached: 'equipped' as const }) }), oneOrMore: true as const, defender: 'player' as const };
  }),
  // "Attacks a player alone": nothing else attacks that player.
  map(seq(alt(attachedSubject, map(subject, (f) => ({ filter: f }))), lit('attacks a player alone')), ([a]) => ({ ev: 'attacks' as const, ...a, defender: 'player' as const, more: { onlyThere: true as const } })),
  map(seq(alt(attachedSubject, map(subject, (f) => ({ filter: f }))), lit('attacks a player'), punct(','), lit('if no other creatures are attacking that player')), ([a]) => ({ ev: 'attacks' as const, ...a, defender: 'player' as const, more: { onlyThere: true as const } })),
);

/** "~ blocks or becomes blocked by one or more black creatures": once however many there are; each of the two events is said apart (compile.ts, CR 509.3). */
const manyOpposed: P<TriggerIR> = map(
  seq(alt(attachedSubject, map(lit('~'), () => ({ filter: SELF }))), alt(map(lit('becomes blocked by'), () => 'becomesBlocked' as const), map(seq(word('blocks'), opt(word('by'))), () => 'blocks' as const)), lit('one or more'), filterPhrase, not(word('or'))),
  ([a, ev, , o]) => { const f = o.plural ? onField(o.f) : null; return f ? { ev, ...a, opposing: f, oneOrMore: true as const } : null; },
);

/** Several players at one time (CR 603.2c). */
const anyPlayers: P<TriggerIR> = alt<P<TriggerIR>[]>(
  map(seq(lit('one or more players sacrifice one or more'), filterPhrase), ([, f]) => { const k = f.plural ? onField(f.f) : null; return k && k.controller === undefined ? { ev: 'sacrificed' as const, whose: 'each' as const, oneOrMore: true as const, more: { asOne: true as const }, ...(Object.keys(k).length > 0 ? { filter: k } : {}) } : null; }),
  map(lit('one or more players discard one or more cards'), () => ({ ev: 'discards' as const, whose: 'each' as const, oneOrMore: true as const, more: { asOne: true as const } })),
);

/**
 * One event about several of your opponents (TriggerMore.players): "one or more Pirates you control deal damage to
 * your opponents", "a source you control deals noncombat damage to one or more of your opponents", "a player attacks
 * one or more of your opponents". "Another one of your opponents": nobody attacks themself (CR 506.2), so it is any of them.
 */
const someOfThem = alt(lit('one or more of your opponents'), lit('one or more opponents'));
const harm: P<{ combat?: true; noncombat?: true }> = map(opt(word('combat', 'noncombat')), (k) => (k === undefined ? {} : k === 'combat' ? { combat: true as const } : { noncombat: true as const }));
const ATTACKERS: ObjectFilter = { types: ['creature'] };
const manyOpponents: P<TriggerIR> = alt<P<TriggerIR>[]>(
  map(seq(lit('one or more'), filterPhrase, word('deal'), harm, lit('damage to'), alt(someOfThem, lit('your opponents'))), ([, f, , k]) => {
    const what = f.plural ? onField(f.f) : null;
    return what && { ev: 'dealsDamage' as const, filter: what, oneOrMore: true as const, whose: 'opponent' as const, ...k, more: { players: true as const } };
  }),
  map(seq(alt<P<ObjectFilter>[]>(map(lit('~'), () => SELF), map(lit('a source you control'), () => ({ controller: 'you' as const }))), word('deals'), harm, lit('damage to'), someOfThem), ([f, , k]) => ({ ev: 'dealsDamage' as const, filter: f, whose: 'opponent' as const, ...k, more: { players: true as const } })),
  map(seq(lit('a player attacks'), someOfThem), () => ({ ev: 'attacks' as const, whose: 'each' as const, oneOrMore: true as const, filter: ATTACKERS, defender: 'notYou' as const, more: { players: true as const } })),
  map(seq(someOfThem, lit('are attacked')), () => ({ ev: 'attacks' as const, oneOrMore: true as const, filter: ATTACKERS, defender: 'notYou' as const, more: { players: true as const } })),
  map(alt(lit('an opponent attacks another one of your opponents'), lit('an opponent attacks another opponent')), () => ({ ev: 'attacks' as const, whose: 'opponent' as const, oneOrMore: true as const, filter: { ...ATTACKERS, controller: 'opponent' as const }, defender: 'notYou' as const })),
);

/** Cards of the source itself that move without the battlefield (CR 400.7, 603.6). */
const ownMove: P<TriggerIR> = map(lit('~ is put into your graveyard from your library'), () => ({ ev: 'putIntoGraveyard' as const, filter: SELF, whose: 'your' as const, from: ['library' as const] }));

/** "A creature with a coin counter on it dies or is put into exile": a permanent is put there only from the battlefield. */
const gone: P<TriggerIR> = map(seq(subject, lit('dies or is put into exile')), ([f]): TriggerIR | null => f.nameIsSelf ? null : ({ ev: 'leaves', filter: f, to: ['graveyard', 'exile'] }));

const excessDamage = alt(map(lit('excess damage'), () => ({})), map(lit('excess noncombat damage'), () => ({ noncombat: true as const })), map(lit('excess combat damage'), () => ({ combat: true as const })));
/** Things done to a permanent or with creatures, as few cards say them. */
const seldom: P<TriggerIR> = alt<P<TriggerIR>[]>(
  map(seq(subject, lit('becomes tapped'), punct(','), lit("if it isn't being declared as an attacker")), ([f]) => ({ ev: 'tapped' as const, filter: f, more: { notDeclared: true as const } })),
  // CR 120.10.
  map(seq(subject, lit('is dealt'), excessDamage), ([f, , k]) => ({ ev: 'dealtExcess' as const, filter: f, ...k })),
  map(seq(lit('one or more'), filterPhrase, lit('are dealt'), excessDamage), ([, f, , k]) => { const what = f.plural ? onField(f.f) : null; return what && { ev: 'dealtExcess' as const, filter: what, oneOrMore: true as const, ...k }; }),
  map(seq(alt(attachedSubject, map(subject, (f) => ({ filter: f }))), lit('becomes blocked by'), number, lit('or more creatures')), ([a, , n]) => ({ ev: 'becomesBlocked' as const, ...a, more: { blockers: ['>=', n] as [Comparison, number] } })),
  map(alt(lit('one or more cards are put into a library from anywhere')), () => ({ ev: 'putIntoLibrary' as const, whose: 'each' as const, oneOrMore: true as const, filter: { token: false } })),
  map(alt(lit('one or more cards are put into your library from anywhere')), () => ({ ev: 'putIntoLibrary' as const, whose: 'your' as const, oneOrMore: true as const, filter: { token: false } })),
  // CR 702.171c, 702.122d.
  map(seq(subject, alt(map(lit('saddles a mount or crews a vehicle'), () => ['Mount', 'Vehicle']), map(lit('saddles a mount'), () => ['Mount']))), ([f, subtypes]) => ({ ev: 'crews' as const, filter: f, opposing: { subtypes } })),
  map(seq(subject, lit('deals damage to a creature or opponent')), ([f]) => ({ ev: 'dealsDamage' as const, filter: f, victim: { types: ['creature' as const] }, or: [{ ev: 'dealsDamage' as const, filter: f, whose: 'opponent' as const }] })),
  // CR 702.95: the source itself, and what it is paired with while it is.
  map(lit("~ or a creature it's paired with is dealt damage"), () => ({ ev: 'dealtDamage' as const, filter: SELF, or: [{ ev: 'dealtDamage' as const, filter: { pairedWithSource: true as const, other: true as const } }] })),
  map(seq(lit('you tap an untapped'), filterPhrase), ([, f]) => { const what = f.plural ? null : onField(f.f); return what?.controller === 'opponent' ? { ev: 'tapped' as const, filter: what, more: { byYou: true as const } } : null; }),
  map(seq(subject, word('explores'), alt(map(lit('a land card'), () => 'land' as const), map(lit('a nonland card'), () => 'nonland' as const))), ([f, , explored]) => ({ ev: 'explores' as const, filter: f, more: { explored } })),
  map(seq(alt(lit('a player attacks'), lit('any player attacks')), ahead(punct(','))), () => ({ ev: 'attacks' as const, whose: 'each' as const, oneOrMore: true as const, filter: ATTACKERS })),
  map(seq(whoseWord, lit('(attack|attacks) with creatures with total power'), number, lit('or (greater|more)')), ([w, , n]) => ({ ev: 'attacks' as const, whose: w, oneOrMore: true as const, filter: w === 'each' ? ATTACKERS : { ...ATTACKERS, controller: w === 'your' ? 'you' as const : 'opponent' as const }, more: { totalPower: ['>=', n] as ['>=', number] } })),
  map(seq(lit('one or more'), filterPhrase, lit('attack one or more players')), ([, f]) => { const what = f.plural ? onField(f.f) : null; return what && { ev: 'attacks' as const, filter: what, oneOrMore: true as const, defender: 'player' as const, more: { players: true as const } }; }),
  map(seq(attachedSubject, lit('becomes untapped')), ([a]) => ({ ev: 'untapped' as const, ...a })),
  map(seq(attachedSubject, word('transforms')), ([a]) => ({ ev: 'transforms' as const, ...a })),
);

/** Every event of this file that is about one description. */
export const eventsRare: P<TriggerIR> = alt<P<TriggerIR>[]>(deed, inTheirTurn, controlling, map(seq(lit('damage that would be dealt to'), alt(map(word('you'), () => 'your' as const), map(lit('an opponent'), () => 'opponent' as const)), lit('is prevented')), ([, w]): TriggerIR => ({ ev: 'prevented', whose: w })), spellOfTurn, creatureDeed, attackPlayer, opposingEvent(manyOpposed), anyPlayers, manyOpponents, seldom, ownMove, gone);

/** The words an event of either description may be about. */
const EITHER_EVENTS: readonly TriggerIR['ev'][] = ['enters', 'dies', 'leaves', 'attacks', 'blocks', 'dealsDamage', 'tapped', 'untapped', 'becomesTarget', 'transforms', 'sacrificed'];
/**
 * One event said of two descriptions: "another nontoken artifact creature or Vehicle you control enters",
 * "~ or a commander you control attacks alone", "a creature you control or a creature spell you control
 * becomes the target of ...". The filter is either of them (ObjectFilter.anyOf). one reads the event about
 * the second. What the first noun leaves out ("... or Vehicle you control") is the second's to say; when
 * what leads the first ("nontoken") may be said of both, it is of both only as the words before one noun.
 */
export const eitherSubject = (one: P<TriggerIR>): P<TriggerIR> => (t, i, c) => {
  const self = lit('~ or')(t, i, c);
  const head = self ? null : word('a', 'an', 'another')(t, i, c);
  if (!self && !head) return null;
  let or = self ? self.i - 1 : -1;
  if (!self) for (let k = i + 2; k < Math.min(t.length, i + 9); k++) { const tk = t[k]; if (tk?.k === 'punct') break; if (tk?.k === 'word' && tk.w === 'or') { or = k; break; } }
  if (or < 0) return null;
  const article = word('a', 'an', 'another')(t, or + 1, c);
  if (self && !article) return null;
  const second = one([...(article ? [] : [{ ...(t[i] as Token), k: 'word', w: 'a' } as Token]), ...t.slice(or + 1)], 0, c);
  const e = second?.v;
  if (!second || !e || !EITHER_EVENTS.includes(e.ev) || e.or || e.oneOrMore || e.subject || e.opposing || !e.filter || e.filter.nameIsSelf || e.filter.anyOf) return null;
  const end = article ? or + 1 + second.i : or + second.i;
  let a: ObjectFilter | null = SELF;
  let b: ObjectFilter = e.filter;
  if (self) { if (b.other) return null; }   // "~ or another ..." is two events of one ability (selfOrAnother).
  else {
    const first = filterPhrase(t.slice(0, or), (head as { i: number }).i, c);
    if (!first || first.i !== or || first.v.plural || (first.v.f.zone !== undefined && first.v.f.zone !== 'battlefield' && first.v.f.zone !== 'stack') || first.v.f.anyOf) return null;
    a = first.v.f.zone === 'stack' ? first.v.f : kindOf(first.v.f);
    const other = head?.v === 'another';
    if (!article) {
      // One article for both: what leads is said of both, and so is what follows the second.
      if (a.controller !== undefined || a.other || b.other) return null;
      if (b.controller !== undefined) a = { ...a, controller: b.controller };
      if (a.token !== undefined && b.token === undefined) b = { ...b, token: a.token };
      const led = ['colors', 'supertypes', 'not', 'power', 'toughness', 'manaValue', 'tapped', 'attacking', 'keyword', 'counters'];
      if (Object.keys(a).some((k) => led.includes(k)) || Object.keys(b).some((k) => led.includes(k))) return null;
      if (other) { a = { ...a, other: true }; b = { ...b, other: true }; }
    } else {
      if (other) a = { ...a, other: true };
      if (a.controller === undefined && b.controller !== undefined) return null;   // Whose the first is, is not said.
    }
  }
  // "It" is whichever of them it was; a permanent and a spell are not one "it" to every effect.
  return { v: { ...e, filter: { anyOf: [sortFilter(a), sortFilter(b)] } }, i: end };
};

/** "~ and/or one or more other Vampires you control enter": once for all of them together (CR 603.2c). */
export const selfAndGroup: P<TriggerIR> = (t, i, c) => {
  const head = seq(lit('~ and'), punct('/'), word('or'), ahead1)(t, i, c);
  const r = head ? knownEvent(t, head.i, c) : null;
  if (!r || !r.v.oneOrMore || r.v.or || r.v.filter?.other !== true || r.v.filter.anyOf || !['enters', 'dies', 'attacks'].includes(r.v.ev)) return null;
  return { v: { ...r.v, filter: { anyOf: [SELF, r.v.filter] } }, i: r.i };
};
const ahead1: P<true> = (t, i, c) => (lit('one or more')(t, i, c) ? { v: true, i } : null);
