// More trigger events that one to three cards print (CR 603.2): who turned a permanent face up, damage to the owner of what deals it, a spell
// countered, a Case solved, a Mount saddled, spells and abilities by what they are aimed at, which time it is for one player or one creature.
import type { Comparison, ObjectFilter, TriggerIR } from '../../ir.js';
import type { P } from './kit.js';
import { alt, lit, map, number, opt, punct, seq, word } from './kit.js';
import { filterPhrase } from './filter.js';
import { attachedSubject, kindOf, subject, whoseWord } from './trigger.js';

const SELF: ObjectFilter = { nameIsSelf: true };
const FIRST: [Comparison, number] = ['=', 1];
type Said = { f: ObjectFilter; plural?: boolean };
/** One permanent, without its zone; null when the words name another. */
const permanent = (f: Said): ObjectFilter | null => (f.plural || (f.f.zone !== undefined && f.f.zone !== 'battlefield') ? null : kindOf(f.f));
/** What a spell is, without the stack it is on. */
const spell = (f: Said): ObjectFilter | null => (f.plural || (f.f.zone !== undefined && f.f.zone !== 'stack') || f.f.controller !== undefined ? null : kindOf(f.f));
const some = (f: ObjectFilter): { filter?: ObjectFilter } => (Object.keys(f).length > 0 ? { filter: f } : {});

const deeds: P<TriggerIR> = alt<P<TriggerIR>[]>(
  // CR 116.2b, 708.7: you do it, or a spell or ability of yours does.
  map(seq(lit('you turn a'), filterPhrase, lit('face up')), ([, f]) => { const { faceDown: _d, ...what } = permanent(f) ?? { faceDown: false }; return _d === false ? null : { ev: 'turnedFaceUp' as const, ...some(what), more: { byYou: true as const } }; }),
  map(seq(subject, word('deals'), opt(word('combat')), lit('damage to its owner')), ([f, , combat]) => ({ ev: 'dealsDamage' as const, filter: f, whose: 'each' as const, ...(combat ? { combat: true as const } : {}), more: { toOwner: true as const } })),
  map(seq(lit('a spell or ability you control counters a'), filterPhrase), ([, f]) => { const k = spell(f); return f.f.zone !== 'stack' || !k ? null : { ev: 'spellCountered' as const, ...some(k), more: { byYou: true as const } }; }),
  map(alt(lit("a spell you've cast is countered"), lit('a spell you cast is countered')), () => ({ ev: 'spellCountered' as const, whose: 'your' as const, filter: { not: { trait: { uncast: true as const } } } })),
  map(lit('you solve a case'), () => ({ ev: 'solvesCase' as const, whose: 'your' as const })),
  // "Becomes crewed for the first time each turn, if it was crewed by exactly two creatures": a fact of that crew ability, the same as it triggers and as it resolves.
  map(seq(subject, lit('becomes crewed'), opt(lit('for the first time each turn')), punct(','), lit('if it was crewed by'), alt(map(seq(word('exactly'), number), ([, n]): [Comparison, number] => ['=', n]), map(seq(number, lit('or more')), ([n]): [Comparison, number] => ['>=', n])), word('creatures')), ([f, , first, , , n]) =>
    ({ ev: 'crewed' as const, filter: f, more: { crewers: n, ...(first ? { time: FIRST } : {}) } })),
  map(seq(subject, lit('becomes saddled'), opt(lit('for the first time each turn'))), ([f, , first]) => ({ ev: 'saddled' as const, filter: f, ...(first ? { more: { time: FIRST } } : {}) })),
  // CR 712.8: it entered with its back face up.
  map(seq(subject, lit('enters transformed')), ([f]) => ({ ev: 'enters' as const, filter: f, toBack: true as const })),
  map(seq(subject, lit('exploits a'), filterPhrase), ([f, , x]) => { const what = permanent(x); return what === null || what.controller !== undefined || Object.keys(what).join() === 'types' ? null : { ev: 'exploits' as const, filter: f, more: { exploited: what } }; }),
  map(lit('one or more opponents each lose exactly 1 life'), () => ({ ev: 'losesLife' as const, whose: 'opponent' as const, oneOrMore: true as const, more: { amount: FIRST } })),
);

const SWAPPED = ['echoPaid', 'upkeepPaid'] as const;
/** What a player or a permanent did, called by a keyword (CR 701.16, 701.61, 702.24a, 702.30a, 702.72c, 702.134c, 702.174c, 702.194). */
const byKeyword: P<TriggerIR> = alt<P<TriggerIR>[]>(
  map(seq(whoseWord, alt(map(word('forage', 'forages'), () => 'forages' as const), map(word('investigate', 'investigates'), () => 'investigates' as const), map(lit('(give|gives) a gift'), () => 'givesGift' as const)), opt(lit('for the first time each turn'))),
    ([w, ev, first]) => ({ ev, whose: w, ...(first ? { more: { time: FIRST } } : {}) })),
  map(alt(map(lit("~ 's echo cost is paid"), () => SWAPPED[0]), map(alt(lit("~ 's cumulative upkeep is paid"), lit("you pay ~ 's cumulative upkeep")), () => SWAPPED[1])), (ev) => ({ ev, filter: SELF })),
  map(seq(subject, lit('becomes tapped to pay a teamwork cost')), ([f]) => ({ ev: 'teamsUp' as const, filter: f })),
  map(seq(whoseWord, lit('(cast|casts) a spell using teamwork')), ([w]) => ({ ev: 'cast' as const, whose: w, filter: { trait: { teamwork: true as const } } })),
  map(seq(alt(attachedSubject, map(subject, (f) => ({ filter: f }))), lit('mentors a creature')), ([a]) => ({ ev: 'mentors' as const, ...a })),
  map(seq(word('a', 'an'), filterPhrase, lit('is championed with ~')), ([, f]) => { const what = permanent(f); return what === null || what.controller !== undefined || Object.keys(what).length === 0 ? null : { ev: 'champions' as const, filter: SELF, more: { exploited: what } }; }),
);

const anAbility = seq(whoseWord, word('activate', 'activates'), lit('an ability'));
const aimed: P<TriggerIR> = alt<P<TriggerIR>[]>(
  map(seq(whoseWord, word('cast', 'casts'), word('a', 'an'), filterPhrase, lit('that targets an opponent'), opt(seq(lit('or a'), filterPhrase))), ([w, , , f, , also]) => {
    const k = spell(f);
    const or = also ? permanent(also[1]) : undefined;
    return !k || or === null ? null : { ev: 'cast' as const, whose: w, ...some(k), more: { aims: { opponent: true as const, ...(or ? { filter: or } : {}) } } };
  }),
  map(seq(anAbility, lit('that targets a'), filterPhrase, lit('or player')), ([[w], , f]) => { const or = permanent(f); return or && { ev: 'activates' as const, whose: w, activated: 'notMana' as const, more: { aims: { player: true as const, filter: or } } }; }),
  map(seq(anAbility, lit('that targets only ~')), ([[w]]) => ({ ev: 'activates' as const, whose: w, activated: 'notMana' as const, more: { targetsOnly: SELF } })),
  // "... is a card in your graveyard": what it is as it is activated, wherever its cost has put it since (CR 602.2a).
  map(seq(whoseWord, word('activate', 'activates'), lit('an ability of a card in your graveyard')), ([w]) => ({ ev: 'activates' as const, whose: w, filter: { zone: 'graveyard' as const, owner: 'you' as const } })),
  // CR 602.1a.
  map(seq(whoseWord, word('activate', 'activates'), lit("an artifact's ability without {T} in its activation cost")), ([w]) => ({ ev: 'activates' as const, whose: w, filter: { types: ['artifact' as const] }, more: { noTap: true as const } })),
  map(seq(lit('a player or permanent becomes the target of an ability'), alt(map(lit('you control'), () => 'your' as const), map(lit('an opponent controls'), () => 'opponent' as const))), ([, w]) => ({ ev: 'becomesTarget' as const, whose: w, more: { byAbility: true as const, anyPlayer: true as const } })),
  // Once for each spell or ability, however much of yours it is aimed at (CR 603.2c).
  map(seq(lit('you and'), punct('/'), lit('or at least one'), filterPhrase, lit('becomes the target of a spell or ability an opponent controls')), ([, , , f]) => { const what = permanent(f); return what && { ev: 'becomesTarget' as const, filter: what, you: 'also' as const, whose: 'opponent' as const, oneOrMore: true as const }; }),
);

const times: P<TriggerIR> = alt<P<TriggerIR>[]>(
  // Each opponent's first is left out, each player's own (CR 603.2h).
  map(seq(whoseWord, word('cast', 'casts'), word('a', 'an'), filterPhrase, lit('other than the first'), filterPhrase, lit('that player casts each turn')), ([w, , , f, , g]) => {
    const k = spell(f);
    return !k || Object.keys(k).length === 0 || JSON.stringify(f.f) !== JSON.stringify(g.f) ? null : { ev: 'cast' as const, whose: w, filter: k, more: { time: ['>', 1] as [Comparison, number], timeOf: 'player' as const } };
  }),
  map(seq(lit('one or more counters are put on a'), filterPhrase, punct(','), lit("if it's the first time counters have been put on that creature this turn")), ([, f]) => { const what = permanent(f); return what && { ev: 'countersPut' as const, oneOrMore: true as const, filter: what, more: { time: FIRST, timeOf: 'object' as const } }; }),
);

const CHOSEN: ObjectFilter = { chosenName: true };
const untapped = { more: { noTap: true as const } };
const others: P<TriggerIR> = alt<P<TriggerIR>[]>(
  // Used in any way: by its {T} it becomes tapped, by another cost an ability of it is activated (CR 602.1a).
  map(lit("an artifact becomes tapped or a player activates an artifact's ability without {T} in its activation cost"), () => ({ ev: 'tapped' as const, filter: { types: ['artifact' as const] }, or: [{ ev: 'activates' as const, whose: 'each' as const, filter: { types: ['artifact' as const] }, ...untapped }] })),
  map(alt(lit('enchanted artifact becomes tapped or a player activates an ability of enchanted artifact without {T} in its activation cost'), lit('the permanent this is attached to becomes tapped or a player activates an ability of the permanent this is attached to without {T} in its activation cost')), () => ({ ev: 'tapped' as const, subject: 'attached' as const, or: [{ ev: 'activates' as const, whose: 'each' as const, subject: 'attached' as const, ...untapped }] })),
  map(lit("you cast a doctor spell or creature spell with doctor's companion"), () => ({ ev: 'cast' as const, whose: 'your' as const, filter: { anyOf: [{ subtypes: ['Doctor'] }, { types: ['creature' as const], trait: { companion: true as const } }] } })),
  // Four kinds of permanent, one of which it is.
  map(seq(word('a'), word('swamp', 'mountain', 'plains', 'island', 'forest'), punct(','), word('swamp', 'mountain', 'plains', 'island', 'forest'), punct(','), filterPhrase, punct(','), word('or'), filterPhrase, lit('becomes tapped')), ([, a, , b, , f, , , g]) => {
    const [x, y] = [permanent(f), permanent(g)];
    const land = (w: string): ObjectFilter => ({ subtypes: [w.charAt(0).toUpperCase() + w.slice(1)] });
    return x && y && { ev: 'tapped' as const, filter: { anyOf: [land(a), land(b), x, y] } };
  }),
  map(seq(whoseWord, word('cast', 'casts'), lit('a spell with the chosen name or'), word('activate', 'activates'), lit('an ability of a source with the chosen name')), ([w]) => ({ ev: 'cast' as const, whose: w, filter: CHOSEN, or: [{ ev: 'activates' as const, whose: w, filter: CHOSEN }] })),
  map(lit('~ or another creature with the same name deals combat damage to a player'), () => ({ ev: 'dealsDamage' as const, filter: { types: ['creature' as const], sameNameAsSource: true as const }, whose: 'each' as const, combat: true as const })),
  map(lit('a source of the chosen color deals damage to you'), () => ({ ev: 'dealsDamage' as const, filter: { chosenColor: true as const }, whose: 'your' as const })),
);

export const eventsTail: P<TriggerIR> = alt<P<TriggerIR>[]>(deeds, byKeyword, aimed, times, others);
