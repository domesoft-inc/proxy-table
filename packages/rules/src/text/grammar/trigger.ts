// Trigger conditions: "When ~ enters", "Whenever a creature you control dies", "At the beginning
// of your upkeep" (CR 603.1, 603.2, 603.6, 603.10, 700.4).
import type { Comparison, ObjectFilter, TriggerIR, TriggerMore } from '../../ir.js';
import type { Step } from '../../state.js';
import type { P } from './kit.js';
import { alt, lazy, lit, map, not, number, opt, punct, remembered, seq, word } from './kit.js';
import { filterPhrase, sortFilter } from './filter.js';
import { ordinal } from './condition.js';
import { which } from './castRecord.js';
import { bareCardName } from './named.js';
import { linkedSubject } from './linked.js';
import { nthTime } from './triggerLimits.js';
import { KNOWN_LOWER } from './vocab.js';

export const SELF: ObjectFilter = { nameIsSelf: true };
/** A filter worth keeping, as the field of an event: nothing when it says nothing ("a card"). */
export const some = (f: ObjectFilter): { filter?: ObjectFilter } => (Object.keys(f).length > 0 ? { filter: f } : {});

/** The object a trigger is about: "~", another card of the pool by its name, or "a(nother) <filter>". */
export const subject: P<ObjectFilter> = remembered(alt<P<ObjectFilter>[]>(
  map(lit('~'), () => SELF),
  // "When the chosen creature dies" (linked.ts, CR 607.2d).
  linkedSubject,
  // "When Brass Warden enters": any object with that name, whoever controls it (named.ts).
  map(bareCardName, (name): ObjectFilter => ({ name })),
  // "your commander": one you own; "a commander you control": anybody's (CR 903.3d).
  map(lit('your commander'), (): ObjectFilter => ({ commander: true, owner: 'you' })),
  map(lit('a commander you control'), (): ObjectFilter => ({ controller: 'you', commander: true })),
  map(lit('a commander an opponent controls'), (): ObjectFilter => ({ controller: 'opponent', commander: true })),
  map(seq(word('a', 'an'), filterPhrase), ([, f]) => (f.plural ? null : f.f)),
  map(seq(word('another'), filterPhrase), ([, f]) => (f.plural ? null : sortFilter({ ...f.f, other: true }))),
));

const underYourControl: P<'you' | 'opponent' | undefined> = opt(alt(map(lit('under your control'), () => 'you' as const), map(lit("under an opponent's control"), () => 'opponent' as const)));
/** "Without being played" (CR 305.1): what an effect put there. */
const notPlayed: P<Pick<TriggerIR, 'more'>> = map(opt(alt(map(lit('without being played'), (): TriggerMore => ({ notPlayed: true })),
  // Said of all of them together, as they enter (CR 603.4).
  map(seq(punct(','), lit('if none of them were cast or no mana was spent to cast them')), (): TriggerMore => ({ allAre: { trait: { unpaid: true } } })),
)), (more): Pick<TriggerIR, 'more'> => (more === undefined ? {} : { more }));
const theBattlefield = opt(lit('the battlefield'));

/** "enters tapped", "enters untapped", or neither said (CR 110.5b). */
const tappedOrNot: P<Pick<TriggerIR, 'tapped' | 'untapped'>> = map(opt(word('tapped', 'untapped')), (how) => (how === 'tapped' ? { tapped: true as const } : how === 'untapped' ? { untapped: true as const } : {}));

const withController = (f: ObjectFilter, yours: unknown): ObjectFilter =>
  (yours === undefined ? f : sortFilter({ ...f, controller: yours === 'opponent' ? 'opponent' : 'you' }));

/** What an event is about, as the part of the trigger it fills in. */
export type About = Pick<TriggerIR, 'filter' | 'oneOrMore' | 'subject'>;

/** "equipped creature", "enchanted creature": whatever the source is attached to. */
export const attachedSubject: P<About> = map(alt(lit('equipped creature'), lit('enchanted (creature|permanent|land|artifact)'), lit('the permanent this is attached to')), () => ({ subject: 'attached' as const }));

/** "one or more creatures you control": once however many did it at the same time (CR 603.2c). */
export const groupSubject: P<About> = map(seq(lit('one or more'), filterPhrase), ([, f]) => ({ filter: f.f, oneOrMore: true as const }));

/** A filter as what something is, without the zone its noun implies ("a creature card" is a creature). */
export const kindOf = (f: ObjectFilter): ObjectFilter => sortFilter((({ zone: _z, ...rest }) => rest)(f));

export const IT_WORDS: readonly string[] = ['it', 'its', "it's", 'itself'];
const THAT_NOUNS: readonly string[] = ['creature', 'permanent', 'attacking', 'blocking', 'card'];

/**
 * The creature on the other side of a block (TriggerIR.opposing) makes "that creature" in the
 * effect mean that one. Two things keep the reading honest, and without it the words about the
 * other creature are left for the players as before:
 * - the effect must speak of "that creature" before it says "it": a bare "it" after "blocks a
 *   creature" may be either of the two;
 * - a creature type that is not one of the common ones may be a group's own word for several
 *   types, which is the group's to say.
 */
export function opposingEvent(p: P<TriggerIR>): P<TriggerIR> {
  return (t, i, c) => {
    const r = p(t, i, c);
    const o = r?.v.opposing;
    if (!r || !o) return r;
    const subs = [...(o.subtypes ?? []), ...(o.allSubtypes ?? []), ...(o.not?.subtypes ?? [])];
    if (subs.some((s) => !KNOWN_LOWER.has(s.toLowerCase()))) return null;
    for (let k = r.i; k < t.length; k++) {
      const tk = t[k];
      if (tk?.k !== 'word') continue;
      const next = t[k + 1];
      if (tk.w === 'that' && next?.k === 'word' && THAT_NOUNS.includes(next.w)) break;
      // "Return ~ to its owner's hand": the owner of the permanent just named, nobody else's.
      if (tk.w === 'its' && t[k - 2]?.k === 'self' && next?.k === 'word' && next.w === "owner's") continue;
      if (IT_WORDS.includes(tk.w)) return null;
    }
    return r;
  };
}

/** "an opponent controls", "you control": who controls the spell or ability that targets (CR 115.1). */
export const controlledBy: P<'your' | 'opponent'> = alt(
  map(lit('(an|each) opponent controls'), () => 'opponent' as const),
  map(lit('your opponents control'), () => 'opponent' as const),
  map(lit('you control'), () => 'your' as const),
);

/**
 * "a spell or ability an opponent controls targets a permanent you control": the same event as
 * "becomes the target" told from the other side, so it triggers once for each spell or ability
 * however many such permanents it targets (CR 603.2c).
 */
const targetingEvent: P<TriggerIR> = map(
  seq(lit('a spell or'), opt(word('an')), word('ability'), opt(controlledBy), word('targets'), alt(map(lit('~'), () => SELF), map(seq(word('a', 'an'), filterPhrase), ([, f]) => (f.plural ? null : f.f)))),
  ([, , , by, , filter]) => ({ ev: 'becomesTarget' as const, filter, ...(by ? { whose: by } : {}), oneOrMore: true as const }),
);

/** "You or a planeswalker you control"; "you and/or one or more planeswalkers you control" is one attack on either too (CR 508.1b). */
export const youOrYours: P<unknown> = alt<P<unknown>[]>(
  lit('you or a planeswalker you control'),
  seq(lit('you and'), punct('/'), lit('or one or more planeswalkers you control')),
);

/**
 * Who is attacked, after "attacks" (CR 506.2, 508.1b): the longest wording first, so that "attacks
 * you or a planeswalker you control" is never read as "attacks you".
 */
export const attacked: P<NonNullable<TriggerIR['defender']>> = alt<P<NonNullable<TriggerIR['defender']>>[]>(
  map(youOrYours, () => 'youOrYours' as const),
  map(seq(alt(lit('one of your opponents'), lit('an opponent')), lit('or a planeswalker'), alt(lit('an opponent controls'), lit('they control'), lit('that player controls'))), () => 'notYouOrTheirs' as const),
  map(alt(lit('one of your opponents'), lit('an opponent'), lit('a player other than you'), lit('another player')), () => 'notYou' as const),
  map(lit('a player'), () => 'player' as const),
  map(lit('enchanted player'), () => 'enchanted' as const),
  // (Not "attacks you may ...": a comma left out before "you may".)
  map(seq(word('you'), not(word('may'))), () => 'you' as const),
);

/** Whom damage is dealt to, after "deals (combat) damage to" (CR 120.1): the player the event is about. */
export const damaged: P<'your' | 'opponent' | 'each'> = alt(
  map(word('you'), () => 'your' as const),
  map(alt(lit('an opponent'), lit('one of your opponents')), () => 'opponent' as const),
  map(lit('a player'), () => 'each' as const),
);

/** Events whose subject is the attached permanent or a group; the verbs may be plural. */
const aboutEvent: P<TriggerIR> = alt<P<TriggerIR>[]>(
  map(seq(alt(attachedSubject, groupSubject), word('enters', 'enter'), theBattlefield, tappedOrNot, underYourControl, notPlayed), ([a, , , how, y, more]) =>
    (a.subject || (y === 'opponent' && a.filter?.controller !== undefined) ? null : { ev: 'enters' as const, ...a, ...(y === undefined || !a.filter ? {} : { filter: withController(a.filter, y) }), ...how, ...more })),
  map(seq(alt(attachedSubject, groupSubject), word('dies', 'die')), ([a]) => ({ ev: 'dies' as const, ...a })),
  map(seq(attachedSubject, lit('leaves the battlefield')), ([a]) => ({ ev: 'leaves' as const, ...a })),
  map(seq(alt(attachedSubject, groupSubject), lit('(attacks|attack) alone')), ([a]) => (a.oneOrMore ? null : { ev: 'attacks' as const, ...a, alone: true as const })),
  map(seq(alt(attachedSubject, groupSubject), word('attacks', 'attack'), lazy(() => which)), ([a, , as]) => ({ ev: 'attacks' as const, ...a, defender: 'player' as const, defenderIs: as })),
  // "Attacks (you) and isn't blocked", "attack you and aren't blocked" (CR 509.3g).
  map(seq(alt(attachedSubject, groupSubject, map(subject, (f) => ({ filter: f }))), word('attacks', 'attack'), opt(attacked), word('and'), word("isn't", "aren't"), word('blocked')), ([a, , d]) => ({ ev: 'unblocked' as const, ...a, ...(d === undefined ? {} : { defender: d }), ...('oneOrMore' in a && a.oneOrMore && a.filter?.controller === 'opponent' ? { whose: 'opponent' as const } : {}) })),
  map(seq(alt(attachedSubject, groupSubject), word('attacks', 'attack'), attacked), ([a, , d]) => ({ ev: 'attacks' as const, ...a, defender: d })),
  map(seq(alt(attachedSubject, groupSubject), word('attacks', 'attack')), ([a]) => ({ ev: 'attacks' as const, ...a })),
  // "blocks alone": the only creature declared as a blocker (CR 506.5).
  map(seq(alt(attachedSubject, groupSubject), lit('(blocks|block) alone')), ([a]) => (a.oneOrMore ? null : { ev: 'blocks' as const, ...a, alone: true as const })),
  map(seq(alt(attachedSubject, groupSubject), word('blocks', 'block')), ([a]) => ({ ev: 'blocks' as const, ...a })),
  map(seq(alt(attachedSubject, groupSubject), lit('(becomes|become) blocked')), ([a]) => ({ ev: 'becomesBlocked' as const, ...a })),
  map(seq(alt(attachedSubject, groupSubject), lit('(becomes|become) tapped')), ([a]) => ({ ev: 'tapped' as const, ...a })),
  // "... to a player or planeswalker" (CR 120.3): the event is either.
  map(seq(alt<P<Omit<TriggerIR, 'ev'>>[]>(attachedSubject, groupSubject, map(subject, (filter) => ({ filter }))), lit('(deals|deal)'), alt(map(lit('combat damage to'), () => true), map(lit('damage to'), () => false)), lit('a player or planeswalker')), ([a, , combat]): TriggerIR => {
    const hit = { ev: 'dealsDamage' as const, ...a, ...(combat ? { combat: true as const } : {}) };
    return { ...hit, whose: 'each' as const, or: [{ ...hit, victim: { types: ['planeswalker'] } }] };
  }),
  map(seq(alt(attachedSubject, groupSubject), lit('(deals|deal) combat damage to'), damaged), ([a, , w]) => ({ ev: 'dealsDamage' as const, ...a, whose: w, combat: true as const })),
  map(seq(alt(attachedSubject, groupSubject), lit('(deals|deal) damage to'), damaged), ([a, , w]) => ({ ev: 'dealsDamage' as const, ...a, whose: w })),
  map(seq(alt(attachedSubject, groupSubject), lit('(deals|deal) combat damage')), ([a]) => ({ ev: 'dealsDamage' as const, ...a, combat: true as const })),
  map(seq(alt(attachedSubject, groupSubject), lit('(deals|deal) damage')), ([a]) => ({ ev: 'dealsDamage' as const, ...a })),
  map(seq(alt(attachedSubject, groupSubject), lit('is dealt damage')), ([a]) => ({ ev: 'dealtDamage' as const, ...a })),
  // "Whenever you attack with ~ and/or your commander": once, when either or both do (CR 508.3).
  map(seq(lit('you attack with ~ and'), punct('/'), lit('or your commander')), () => ({ ev: 'attacks' as const, filter: { controller: 'you' as const, anyOf: [{ nameIsSelf: true as const }, { commander: true, owner: 'you' as const }] }, oneOrMore: true as const })),
  // "Whenever you attack": one or more creatures you control attack (CR 508.1).
  // "Whenever you attack a player": once for each player attacked (triggers.ts).
  map(seq(lit('you attack'), alt(map(lit('a player'), () => 'player' as const), map(alt(lit('an opponent'), lit('one of your opponents')), () => 'notYou' as const))), ([, d]) => ({ ev: 'attacks' as const, filter: { types: ['creature' as const], controller: 'you' as const }, oneOrMore: true as const, defender: d })),
  map(lit('you attack with your commander'), () => ({ ev: 'attacks' as const, filter: { controller: 'you' as const, commander: true, owner: 'you' as const }, oneOrMore: true as const })),
  map(alt(lit('you attack with one or more creatures'), lit('you attack')), () => ({ ev: 'attacks' as const, filter: { types: ['creature' as const], controller: 'you' as const }, oneOrMore: true as const })),
);

/** "~ enters", "a creature dies", "another Soldier you control attacks" and the like. */
const objectEvent: P<TriggerIR> = alt<P<TriggerIR>[]>(
  map(seq(subject, lit('attacks alone')), ([f]) => ({ ev: 'attacks' as const, filter: f, alone: true as const })),
  // "becomes blocked by a creature": once for each creature that blocks it (CR 509.3d).
  opposingEvent(map(seq(subject, lit('becomes blocked by'), word('a', 'an'), filterPhrase), ([f, , , o]) => (o.plural ? null : { ev: 'becomesBlocked' as const, filter: f, opposing: kindOf(o.f) }))),
  // "Whenever a creature blocks ~": the same event, said of the other side.
  opposingEvent(map(seq(word('a', 'an'), filterPhrase, word('blocks'), lit('~')), ([, o]) => (o.plural ? null : { ev: 'becomesBlocked' as const, filter: { nameIsSelf: true }, opposing: kindOf(o.f) }))),
  map(seq(subject, lit('becomes blocked')), ([f]) => ({ ev: 'becomesBlocked' as const, filter: f })),
  map(seq(subject, lit('blocks alone')), ([f]) => ({ ev: 'blocks' as const, filter: f, alone: true as const })),
  // "blocks a creature": once for each attacking creature it blocks (CR 509.3b). "blocks by a
  // creature" is what the reader hands on from "blocks or becomes blocked by a creature", whose
  // two events it reads one at a time (compile.ts): the same creature on the other side.
  opposingEvent(map(seq(subject, word('blocks'), opt(word('by')), word('a', 'an'), filterPhrase), ([f, , , , o]) => (o.plural ? null : { ev: 'blocks' as const, filter: f, opposing: kindOf(o.f) }))),
  // "untaps" is "becomes untapped" (CR 701.26b, 603.2e).
  map(seq(subject, alt(lit('becomes untapped'), word('untaps'))), ([f]) => ({ ev: 'untapped' as const, filter: f })),
  map(seq(subject, lit('exploits a creature')), ([f]) => ({ ev: 'exploits' as const, filter: f })),   // CR 702.110b
  map(seq(subject, word('explores', 'connives', 'mutates')), ([f, ev]) => ({ ev: ev as 'explores' | 'connives' | 'mutates', filter: f })),   // CR 701.44, 701.50, 702.140d
  // "Whenever you exert a creature" (CR 701.43): only its controller exerts a permanent.
  map(seq(lit('you exert'), subject), ([, f]) => ({ ev: 'exerted' as const, filter: f.nameIsSelf ? f : withController(f, 'you') })),
  map(seq(subject, lit('enlists a creature')), ([f]) => ({ ev: 'enlists' as const, filter: f })),   // CR 702.154
  map(lit('~ becomes plotted'), () => ({ ev: 'becomesPlotted' as const, filter: SELF })),   // CR 702.170c: in exile (compile.ts)
  map(seq(subject, lit('becomes monstrous')), ([f]) => ({ ev: 'becomesMonstrous' as const, filter: f })),   // CR 701.37b
  // CR 708.8. ("A face-down permanent" that is turned up lies so no more when that is looked at.)
  map(seq(attachedSubject, lit('is turned face up')), ([a]) => ({ ev: 'turnedFaceUp' as const, ...a })),
  map(seq(subject, lit('is turned face up')), ([{ faceDown, ...f }]) => (faceDown === false ? null : { ev: 'turnedFaceUp' as const, filter: f })),
  map(seq(subject, lit('becomes unattached from a permanent')), ([f]) => ({ ev: 'unattached' as const, filter: f })),
  map(seq(subject, word('transforms'), lit('to its back face')), ([f]) => ({ ev: 'transforms' as const, filter: f, toBack: true as const })),
  map(seq(subject, word('transforms')), ([f]) => ({ ev: 'transforms' as const, filter: f })),
  map(seq(subject, word('enters'), theBattlefield, tappedOrNot, underYourControl, notPlayed), ([f, , , how, y, more]) => (y === 'opponent' && f.controller !== undefined ? null : { ev: 'enters' as const, filter: withController(f, y), ...how, ...more })),
  map(seq(subject, lit('dies or is put into exile from the battlefield')), ([f]): TriggerIR => ({ ev: 'leaves', filter: f, to: ['graveyard', 'exile'] })),
  map(seq(subject, word('dies'), punct(','), lit("if it wasn't sacrificed")), ([f]) => ({ ev: 'dies' as const, filter: f, unsacrificed: true as const })),
  map(lit('the creature ~ haunts dies'), () => ({ ev: 'dies' as const, subject: 'haunted' as const })),
  map(seq(subject, word('dies')), ([f]) => ({ ev: 'dies' as const, filter: f })),
  // "a creature dealt damage by ~ this turn dies" (CR 603.10a looks back at the turn).
  // "dealt combat damage by": only the damage of the combat damage step counts (CR 510.2).
  map(seq(word('a', 'an'), filterPhrase, word('dealt'), opt(word('combat')), lit('damage by'), alt(map(lit('~'), () => 'self' as const), map(lit('(equipped|enchanted) creature'), () => 'attached' as const)), lit('this turn dies')),
    ([, f, , combat, , by]) => (f.plural ? null : { ev: 'dies' as const, filter: kindOf(f.f), damagedBy: by, ...(combat ? { damagedInCombat: true as const } : {}) })),
  map(seq(subject, lit('is put into exile from the battlefield')), ([f]): TriggerIR => ({ ev: 'leaves', filter: f, to: ['exile'] })),
  map(seq(subject, lit('is put into a graveyard from anywhere')), ([f]) => ({ ev: 'putIntoGraveyard' as const, filter: f })),
  map(seq(subject, lit('is put into a graveyard from the battlefield')), ([f]) => ({ ev: 'dies' as const, filter: f })),
  // "your graveyard": only a card, or a token, you own (CR 404.2), whoever controlled it. Not "dies": that is any graveyard.
  map(seq(subject, lit('is put into your graveyard from the battlefield')), ([f]) => ({ ev: 'putIntoGraveyard' as const, filter: f, whose: 'your' as const, from: ['battlefield' as const] })),
  map(seq(subject, lit("is put into an opponent's graveyard from the battlefield")), ([f]) => ({ ev: 'putIntoGraveyard' as const, filter: f, whose: 'opponent' as const, from: ['battlefield' as const] })),
  map(seq(subject, lit('leaves the battlefield')), ([f]) => ({ ev: 'leaves' as const, filter: f })),
  // "attacks the player with the most life or tied for most life", "attacks the monarch" (CR 702.105a, 726.1).
  map(seq(subject, word('attacks'), alt(lit('a player'), lit('an opponent')), lit('who has more life than you')), ([f]) => ({ ev: 'attacks' as const, filter: f, defender: 'player' as const, defenderIs: 'moreLife' as const })),
  map(seq(subject, lit('attacks (a|an) (player|opponent) who controls'), number, lit('or more'), filterPhrase), ([f, , n, , p]) => (!p.plural || p.f.controller !== undefined || (p.f.zone !== undefined && p.f.zone !== 'battlefield') ? null
    : { ev: 'attacks' as const, filter: f, defender: 'player' as const, defenderHas: { filter: p.f, n: ['>=', n] as [Comparison, number] } })),
  map(seq(subject, word('attacks'), lazy(() => which)), ([f, , as]) => ({ ev: 'attacks' as const, filter: f, defender: 'player' as const, defenderIs: as })),
  map(seq(subject, word('attacks'), attacked), ([f, , d]) => ({ ev: 'attacks' as const, filter: f, defender: d })),
  map(seq(subject, word('attacks')), ([f]) => ({ ev: 'attacks' as const, filter: f })),
  map(seq(subject, word('blocks')), ([f]) => ({ ev: 'blocks' as const, filter: f })),
  map(seq(subject, lit('deals combat damage to'), damaged), ([f, , w]) => ({ ev: 'dealsDamage' as const, filter: f, whose: w, combat: true as const })),
  map(seq(subject, lit('deals damage to'), damaged), ([f, , w]) => ({ ev: 'dealsDamage' as const, filter: f, whose: w })),
  // "deals (combat) damage to a creature": what was dealt the damage.
  map(seq(subject, lit('deals'), opt(word('combat')), lit('damage to'), word('a', 'an'), filterPhrase), ([f, , combat, , , v]) => {
    if (v.plural) return null;
    const { zone: _z, ...victim } = v.f;
    return { ev: 'dealsDamage' as const, filter: f, ...(combat ? { combat: true as const } : {}), victim: sortFilter(victim) };
  }),
  // "Whenever a creature deals combat damage to ~": a planeswalker, a battle or a creature (CR 120.1).
  map(seq(subject, lit('deals'), opt(word('combat')), lit('damage to ~')), ([filter, , combat]) => ({ ev: 'dealsDamage' as const, filter, ...(combat ? { combat: true as const } : {}), victim: SELF })),
  map(seq(subject, lit('deals combat damage to an opponent')), ([f]) => ({ ev: 'dealsDamage' as const, filter: f, whose: 'opponent' as const, combat: true as const })),
  map(seq(subject, lit('deals combat damage')), ([f]) => ({ ev: 'dealsDamage' as const, filter: f, combat: true as const })),
  map(seq(subject, lit('deals damage to a player')), ([f]) => ({ ev: 'dealsDamage' as const, filter: f, whose: 'each' as const })),
  map(seq(subject, lit('deals damage to an opponent')), ([f]) => ({ ev: 'dealsDamage' as const, filter: f, whose: 'opponent' as const })),
  map(seq(subject, lit('deals damage')), ([f]) => ({ ev: 'dealsDamage' as const, filter: f })),
  map(seq(subject, lit('is dealt damage')), ([f]) => ({ ev: 'dealtDamage' as const, filter: f })),
  // "... of a spell or ability an opponent controls": whose is who controls what targets it.
  map(seq(subject, lit('becomes the target of a spell or'), opt(word('an')), word('ability'), opt(controlledBy), opt(nthTime)), ([f, , , , by, nth]) =>
    ({ ev: 'becomesTarget' as const, filter: f, ...(by ? { whose: by } : {}), ...(nth !== undefined ? { nth } : {}) })),
  // "When enchanted creature becomes the target of a spell or ability": "it" and "that creature" are that one.
  map(seq(attachedSubject, lit('becomes the target of a spell'), opt(seq(word('or'), opt(word('an')), word('ability'))), opt(controlledBy)), ([a, , ability, by]) =>
    ({ ev: 'becomesTarget' as const, ...a, ...(ability ? {} : { bySpell: true as const }), ...(by ? { whose: by } : {}) })),
  map(seq(subject, lit('becomes the target of a spell'), opt(controlledBy)), ([f, , by]) => ({ ev: 'becomesTarget' as const, filter: f, bySpell: true as const, ...(by ? { whose: by } : {}) })),
  // "One or more creatures you control become the target of an activated ability": once for each such ability (CR 603.2c).
  map(seq(lit('one or more'), filterPhrase, lit('become the target of an activated ability'), opt(controlledBy)), ([, f, , by]) => (!f.plural || f.f.zone !== undefined ? null : { ev: 'becomesTarget' as const, filter: f.f, oneOrMore: true as const, byActivated: true as const, ...(by ? { whose: by } : {}) })),
  // "You become the target", "you or a creature you control becomes the target" (CR 115.1).
  map(seq(word('you'), opt(seq(word('or'), subject)), word('become', 'becomes'), lit('the target of a spell or'), opt(word('an')), word('ability'), opt(controlledBy), opt(nthTime)), ([, or, , , , , by, nth]) =>
    ({ ev: 'becomesTarget' as const, you: or ? 'also' as const : 'only' as const, ...(or ? { filter: or[1] } : {}), ...(by ? { whose: by } : {}), ...(nth !== undefined ? { nth } : {}) })),
  // CR 709.5i, 709.5h.
  map(lit('you fully unlock a room'), () => ({ ev: 'unlocks' as const, filter: { subtypes: ['Room'], controller: 'you' as const }, full: true as const })),
  map(lit('you unlock a door'), () => ({ ev: 'unlocks' as const, filter: { controller: 'you' as const } })),
  map(lit('you unlock this door'), () => ({ ev: 'unlocks' as const, filter: SELF })),
  map(seq(word('a', 'an'), filterPhrase, lit("entering under an opponent's control causes a triggered ability of that creature to trigger")), ([, f]) =>
    (f.plural || (f.f.zone ?? 'battlefield') !== 'battlefield' || f.f.controller !== undefined || !f.f.types?.includes('creature') ? null : { ev: 'entryTriggers' as const, filter: { ...f.f, controller: 'opponent' as const } })),
  map(lit('an attacking ability of a creature you control triggers'), () => ({ ev: 'attackTriggers' as const, filter: { types: ['creature' as const], controller: 'you' as const } })),
  // Who loses control of it also does as it leaves the battlefield (CR 400.7).
  map(lit('you lose control of ~'), () => ({ ev: 'losesControl' as const, filter: SELF, whose: 'your' as const, or: [{ ev: 'leaves' as const, filter: SELF }] })),
  map(seq(subject, lit('becomes crewed')), ([f]) => ({ ev: 'crewed' as const, filter: f })),
  map(seq(subject, lit('becomes tapped')), ([f]) => ({ ev: 'tapped' as const, filter: f })),
);

export const whoseWord: P<'your' | 'opponent' | 'each'> = alt(
  map(word('you'), () => 'your' as const),
  map(lit('an opponent'), () => 'opponent' as const),
  map(lit('another player'), () => 'opponent' as const),
  map(lit('a player'), () => 'each' as const),
);

/** "you cast an instant or sorcery spell", "an opponent draws a card", "you gain life". */
const playerEvent: P<TriggerIR> = alt<P<TriggerIR>[]>(
  map(lit('you cast ~'), () => ({ ev: 'cast' as const, filter: SELF, whose: 'your' as const })),
  // Magecraft: "you cast or copy an instant or sorcery spell" (CR 707.10: a copy is not cast).
  map(seq(whoseWord, alt(lit('cast or copy'), lit('casts or copies')), word('a', 'an'), filterPhrase), ([w, , , f]) => {
    const { zone, ...rest } = f.f;
    if (zone !== 'stack' || f.plural) return null;
    const what = Object.keys(rest).length === 0 ? {} : { filter: sortFilter(rest) };
    return { ev: 'cast' as const, ...what, whose: w, or: [{ ev: 'copies' as const, ...what, whose: w }] };
  }),
  // "your first noncreature spell each turn", "their first instant, sorcery, or Villain spell each turn".
  map(seq(whoseWord, word('cast', 'casts'), word('your', 'their'), ordinal, filterPhrase, lit('each turn')), ([w, , , nth, f]) => {
    const { zone, ...rest } = f.f;
    return zone !== 'stack' || f.plural || Object.keys(rest).length === 0 ? null : { ev: 'cast' as const, filter: sortFilter(rest), whose: w, nth };
  }),
  // "a player casts a spell from a graveyard" (CR 601.2a): any graveyard.
  map(seq(whoseWord, word('cast', 'casts'), word('a', 'an'), filterPhrase), ([w, , , f]) => {
    const { zone, ...rest } = f.f;
    return zone !== 'graveyard' || f.plural || rest.controller !== undefined ? null : { ev: 'cast' as const, ...(Object.keys(rest).length === 0 ? {} : { filter: sortFilter(rest) }), whose: w, from: ['graveyard' as const] };
  }),
  map(seq(whoseWord, word('create', 'creates'), alt(map(lit('one or more'), () => true), map(word('a', 'an'), () => false)), filterPhrase), ([w, , many, f]) => {
    if (f.f.token !== true || f.plural !== many || f.f.controller !== undefined || f.f.zone !== undefined) return null;
    const { token: _token, ...rest } = f.f;
    return { ev: 'createsToken' as const, whose: w, ...(many ? { oneOrMore: true as const } : {}), ...(Object.keys(rest).length === 0 ? {} : { filter: rest }) };
  }),
  map(seq(whoseWord, alt(lit('commit a crime'), lit('commits a crime'))), ([w]) => ({ ev: 'crime' as const, whose: w })),
  map(seq(whoseWord, word('cast', 'casts'), lit("a spell they don't own")), ([w]) => ({ ev: 'cast' as const, whose: w, notOwned: true as const })),
  map(lit('a nonland permanent an opponent owns enters under your control'), () => ({ ev: 'enters' as const, filter: { controller: 'you' as const, not: { types: ['land' as const] } }, notOwned: true as const })),
  // "casts a spell from their hand" (CR 601.2a): only its owner has it there.
  map(seq(whoseWord, word('casts'), lit('a spell from their hand')), ([w]) => ({ ev: 'cast' as const, whose: w, from: ['hand' as const] })),
  // "casts a spell from anywhere other than their hand" (CR 601.2a).
  map(seq(whoseWord, word('cast', 'casts'), lit('a spell from anywhere other than'), word('your', 'their'), word('hand')), ([w]) => ({ ev: 'cast' as const, whose: w, notFromHand: true as const })),
  // "you cast a spell that targets this creature" (heroic), "... an Aura spell that targets a modified creature you control".
  map(seq(whoseWord, word('cast', 'casts'), word('a', 'an'), filterPhrase, lit('that targets'), alt(map(alt(lit('~'), lit('this creature')), () => ({ nameIsSelf: true as const })), map(seq(word('a', 'an'), filterPhrase), ([, t]) => t.f))), ([w, , , f, , aim]) => {
    const { zone, ...filter } = f.f;
    if (zone !== 'stack') return null;
    return { ev: 'cast' as const, whose: w, targets: aim, ...(Object.keys(filter).length === 0 ? {} : { filter: sortFilter(filter) }) };
  }),
  map(seq(whoseWord, word('cast', 'casts'), word('a', 'an'), filterPhrase), ([w, , , f]) => {
    const filter: ObjectFilter = { ...f.f };
    // ("an instant or sorcery" without "spell": what is cast is a spell, and only a spell is either, CR 304.1, 307.1.)
    const bare = filter.zone === undefined && Object.keys(filter).length === 1 && (filter.types ?? []).length > 0 && (filter.types ?? []).every((x) => x === 'instant' || x === 'sorcery');
    if (filter.zone !== 'stack' && !bare) return null;
    delete filter.zone;
    return Object.keys(filter).length === 0 ? { ev: 'cast' as const, whose: w } : { ev: 'cast' as const, filter: sortFilter(filter), whose: w };
  }),
  // "you cast your second spell each turn", "an opponent casts their first spell each turn".
  map(seq(whoseWord, word('cast', 'casts', 'play', 'plays'), word('your', 'their'), ordinal, word('spell'), alt(lit('each turn'), lit('in a turn'), lit('of a turn'), lit('of the turn'), lit('this turn'))),
    ([w, , , nth]) => ({ ev: 'cast' as const, whose: w, nth })),
  map(seq(whoseWord, word('draw', 'draws'), lit('a card')), ([w]) => ({ ev: 'draws' as const, whose: w })),
  map(seq(whoseWord, word('collect', 'collects'), word('evidence')), ([w]) => ({ ev: 'collectsEvidence' as const, whose: w })),
  map(seq(whoseWord, lit('(foretell|foretells) a card')), ([w]) => ({ ev: 'foretells' as const, whose: w })),   // CR 702.143c
  map(seq(whoseWord, lit('waterbend'), punct(','), lit('earthbend'), punct(','), lit('firebend'), punct(','), lit('or airbend')), ([w]) => ({ ev: 'bends' as const, whose: w })),
  map(seq(whoseWord, lit('scry or surveil')), ([w]) => ({ ev: 'scries' as const, whose: w })),
  map(seq(whoseWord, word('proliferate', 'proliferates')), ([w]) => ({ ev: 'proliferates' as const, whose: w })),
  // "you mill one or more land cards": once for the cards milled together (CR 603.2c, 701.17).
  map(seq(whoseWord, word('mill', 'mills'), lit('one or more'), filterPhrase), ([w, , , f]) => {
    if (!f.plural) return null;
    const { zone: _zone, ...kind } = f.f;
    return { ev: 'mills' as const, whose: w, oneOrMore: true as const, ...(Object.keys(kind).length > 0 ? { filter: kind } : {}) };
  }),
  // "you mill a creature card with power 4 or greater": once for each such card milled (CR 701.17a, 603.2c).
  map(seq(whoseWord, word('mill', 'mills'), word('a', 'an'), filterPhrase), ([w, , , f]) => {
    if (f.plural) return null;
    const kind = kindOf(f.f);
    return { ev: 'mills' as const, whose: w, ...(Object.keys(kind).length > 0 ? { filter: kind } : {}) };
  }),
  map(seq(whoseWord, word('gain', 'gains'), word('life')), ([w]) => ({ ev: 'gainsLife' as const, whose: w })),
);

const stepName: P<Step> = alt<P<Step>[]>(
  map(word('upkeep'), () => 'upkeep' as const),
  map(lit('draw step'), () => 'draw' as const),
  map(lit('end step'), () => 'end' as const),
  map(lit('precombat main phase'), () => 'main1' as const),
  map(lit('first main phase'), () => 'main1' as const),
  map(lit('postcombat main phase'), () => 'main2' as const),
);

const whoseStep: P<'your' | 'each' | 'opponent'> = alt(
  map(lit("each player's"), () => 'each' as const),
  map(lit("each opponent's"), () => 'opponent' as const),
  map(lit('each opponent'), () => 'opponent' as const),
  map(lit("an opponent's"), () => 'opponent' as const),
  map(word('your'), () => 'your' as const),
  map(word('each'), () => 'each' as const),
  map(word('the'), () => 'each' as const),
);

/** "the beginning of your upkeep", "the beginning of combat on your turn", "the end of combat". */
const stepEvent: P<TriggerIR> = alt<P<TriggerIR>[]>(
  // "the beginning of each of your main phases": the precombat one and each postcombat one (CR 505.1a).
  map(lit('the beginning of each of your main phases'), () => ({ ev: 'step' as const, step: 'main1' as const, whose: 'your' as const, or: [{ ev: 'step' as const, step: 'main2' as const, whose: 'your' as const }] })),
  map(lit('the beginning of each of your postcombat main phases'), () => ({ ev: 'step' as const, step: 'main2' as const, whose: 'your' as const })),
  map(alt(lit("the beginning of combat on each opponent's turn"), lit("the beginning of each opponent's combat step")), () => ({ ev: 'step' as const, step: 'beginCombat' as const, whose: 'opponent' as const })),
  map(seq(lit("the beginning of each other player's"), stepName), ([, s]) => ({ ev: 'step' as const, step: s, whose: 'opponent' as const })),
  map(seq(lit("the beginning of the chosen player's"), stepName), ([, s]) => ({ ev: 'step' as const, step: s, whose: 'each' as const, player: 'chosen' as const })),
  // "Each player's first upkeep each turn": another one that follows it is not (CR 500.9).
  map(seq(lit('the beginning of'), whoseStep, lit('first upkeep each turn')), ([, w]) => ({ ev: 'step' as const, step: 'upkeep' as const, whose: w, more: { time: ['=', 1] as [Comparison, number] } })),
  map(seq(lit('the beginning of'), whoseStep, stepName), ([, w, s]) => ({ ev: 'step' as const, step: s, whose: w })),
  map(alt(lit('the beginning of combat on your turn'), lit('the beginning of your combat on your turn')), () => ({ ev: 'step' as const, step: 'beginCombat' as const, whose: 'your' as const })),
  // (On each player's turn: every combat there is, CR 507.1; "that player" is whose turn it is, CR 603.2b.)
  map(alt(lit('the beginning of each combat'), lit("the beginning of combat on each player's turn")), () => ({ ev: 'step' as const, step: 'beginCombat' as const, whose: 'each' as const })),
  map(lit('end of combat on your turn'), () => ({ ev: 'step' as const, step: 'endCombat' as const, whose: 'your' as const })),
  map(lit('the end of combat'), () => ({ ev: 'step' as const, step: 'endCombat' as const, whose: 'each' as const })),
);

/**
 * "~ or another Dragon you control enters", "~ or another creature you control dies": the event of
 * the permanent itself or of another object that fits, as two events of one ability (CR 603.2).
 */
const selfOrAnother: P<TriggerIR> = (t, i, c) => {
  const head = lit('~ or')(t, i, c);
  const rest = head ? objectEvent(t, head.i, c) : null;
  if (!rest || rest.v.or !== undefined || rest.v.filter?.other !== true) return null;
  const { filter: _filter, ...event } = rest.v;
  return { v: { ...event, filter: SELF, or: [rest.v] } as TriggerIR, i: rest.i };
};

/** One event after "when" or "whenever"; grammar/triggerEvents.ts adds more events and lists of them. */
export const knownEvent: P<TriggerIR> = alt(targetingEvent, aboutEvent, selfOrAnother, objectEvent, playerEvent);

/** The whole trigger: "When/Whenever <event>" or "At <step>", without the comma. */
export const trigger: P<TriggerIR> = alt<P<TriggerIR>[]>(
  map(seq(word('when', 'whenever'), knownEvent), ([, e]) => e),
  map(seq(word('at'), stepEvent), ([, e]) => e),
);
