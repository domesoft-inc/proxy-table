// The rarer trigger events (CR 603.2), read beside those of trigger.ts, triggerEvents.ts and
// eventsMore.ts: damage of a certain amount or from a kind of source, what is attached, crewed or
// phased, what a spell is aimed at and which mana paid for it, permanents returned to a hand or leaving
// in groups, cards put into graveyards from other places, dice, clashes, a player who loses the game.
import type { Comparison, ObjectFilter, TriggerIR, TriggerMore } from '../../ir.js';
import { countsMoved } from '../../ir.js';
import type { Step, ZoneName } from '../../state.js';
import type { Token } from '../lexer.js';
import { counterKind } from './counterWords.js';
import type { P } from './kit.js';
import { alt, lit, map, number, opt, punct, seq, word } from './kit.js';
import { filterPhrase, sortFilter } from './filter.js';
import { attachedSubject, groupSubject, kindOf, opposingEvent, subject, whoseWord } from './trigger.js';
import { ORDINAL_WORDS } from './vocab.js';

const SELF: ObjectFilter = { nameIsSelf: true };
type Whose = 'your' | 'opponent' | 'each';
type About = Pick<TriggerIR, 'filter' | 'oneOrMore' | 'subject'>;

const some = (f: ObjectFilter): { filter?: ObjectFilter } => (Object.keys(f).length > 0 ? { filter: f } : {});
/** "a creature", "another Vampire", "~": one permanent, without its zone; null when the words name another zone. */
const onePermanent: P<ObjectFilter> = alt<P<ObjectFilter>[]>(
  map(lit('~'), () => SELF),
  map(seq(word('a', 'an', 'another'), filterPhrase), ([a, f]) => {
    if (f.plural || (f.f.zone !== undefined && f.f.zone !== 'battlefield')) return null;
    return a === 'another' ? sortFilter({ ...kindOf(f.f), other: true }) : kindOf(f.f);
  }),
);
const permanents: P<ObjectFilter> = map(filterPhrase, (f) => (f.plural && (f.f.zone === undefined || f.f.zone === 'battlefield') ? kindOf(f.f) : null));
const about: P<About> = alt<P<About>[]>(attachedSubject, groupSubject, map(subject, (f) => ({ filter: f })));
const kind: P<{ combat?: true; noncombat?: true }> = map(opt(word('combat', 'noncombat')), (k) => (k === undefined ? {} : k === 'combat' ? { combat: true as const } : { noncombat: true as const }));
const hurt: P<Whose> = alt(
  map(word('you'), () => 'your' as const),
  map(alt(lit('an opponent'), lit('one of your opponents'), lit('another player')), () => 'opponent' as const),
  map(lit('a player'), () => 'each' as const),
);

/** "A source you control other than ~", "a noncreature source": any object (CR 609.7a), so nothing that only a permanent has. */
const SOURCE_FIELDS: readonly string[] = ['controller', 'colors', 'colorless', 'types', 'not', 'other'];
const source: P<ObjectFilter> = (t, i, c) => {
  const at = word('a', 'an', 'another')(t, i, c);
  if (!at) return null;
  const k = t.findIndex((tk, j) => j >= at.i && j < at.i + 3 && tk.k === 'word' && tk.w === 'source');
  if (k < 0) return null;
  const r = filterPhrase([...t.slice(0, k), { ...(t[k] as Token), w: 'permanent' } as Token, ...t.slice(k + 1)], at.i, c);
  if (!r || r.v.plural || r.i <= k) return null;
  const f = kindOf(r.v.f);
  if (!Object.keys(f).every((x) => SOURCE_FIELDS.includes(x)) || !Object.keys(f.not ?? {}).every((x) => x === 'types')) return null;
  const but = f.other ? null : lit('other than ~')(t, r.i, c);
  return { v: at.v === 'another' || but ? sortFilter({ ...f, other: true }) : f, i: but ? but.i : r.i };
};
const amount: P<TriggerMore> = alt<P<TriggerMore>[]>(
  map(seq(number, lit('or more')), ([n]) => ({ amount: ['>=', n] as [Comparison, number] })),
  map(seq(word('exactly'), number), ([, n]) => ({ amount: ['=', n] as [Comparison, number] })),
);
const withMore = (m: TriggerMore | undefined): { more?: TriggerMore } => (m === undefined ? {} : { more: m });

/** CR 120: what deals damage, how much of it, and what to. The victim is "that creature" of the effect, so a bare "it" is not read (opposingEvent's own care). */
const damageEvent: P<TriggerIR> = alt<P<TriggerIR>[]>(
  // "... to a permanent or player": whatever it is (CR 120.1).
  map(seq(alt(about, map(source, (f) => some(f))), lit('(deals|deal)'), amount, kind, lit('damage to a permanent or player')), ([a, , n, k]) => ({ ev: 'dealsDamage' as const, ...a, ...k, ...withMore(n) })),
  map(seq(about, lit('(deals|deal)'), opt(amount), kind, lit('damage to'), hurt, lit('who controls more lands than you')), ([a, , n, k, , w]) => (w === 'your' ? null : { ev: 'dealsDamage' as const, ...a, whose: w, ...k, ...withMore(n), hurtHas: 'moreLands' as const })),
  map(seq(alt(about, map(source, (f) => some(f))), lit('(deals|deal)'), opt(amount), kind, lit('damage to'), hurt), ([a, , n, k, , w]) => ({ ev: 'dealsDamage' as const, ...a, whose: w, ...k, ...withMore(n) })),
  map(seq(alt(about, map(source, (f) => some(f))), lit('(deals|deal)'), opt(amount), kind, word('damage')), ([a, , n, k]) => ({ ev: 'dealsDamage' as const, ...a, ...k, ...withMore(n) })),
  map(lit('damage is dealt to one of the chosen players'), () => ({ ev: 'dealtDamage' as const, whose: 'each' as const, toPlayer: true as const, player: 'eitherChosen' as const })),
  // "~ is dealt 3 or more damage".
  map(seq(subject, lit('is dealt'), amount, word('damage')), ([f, , n]) => ({ ev: 'dealtDamage' as const, filter: f, more: n })),
  map(seq(alt(map(alt(lit("you're"), lit('you are')), () => 'your' as const), map(seq(lit('an opponent'), word('is')), () => 'opponent' as const), map(seq(lit('a player'), word('is')), () => 'each' as const)), word('dealt'), amount, lit('damage by a single source')),
    ([w, , n]) => ({ ev: 'dealtDamage' as const, whose: w, toPlayer: true as const, more: n })),
);
/** "Equipped creature deals combat damage to a creature", "a source deals damage to ~". */
const damageToThing: P<TriggerIR> = alt<P<TriggerIR>[]>(
  saidOther(map(seq(attachedSubject, word('deals'), kind, lit('damage to'), onePermanent), ([a, , k, , v]) => ({ ev: 'dealsDamage' as const, ...a, ...k, victim: v }))),
  map(seq(source, word('deals'), kind, lit('damage to ~')), ([f, , k]) => (Object.keys(f).length > 0 ? null : { ev: 'dealtDamage' as const, filter: SELF, ...k })),
);

const IT_WORDS: readonly string[] = ['it', 'its', "it's", 'itself'];
/** The event is about two permanents, of which "it" is the other one: read only when the effect says "that creature" before any "it". */
// ("Each other creature": than which of the two is not said.)
function saidOther(p: P<TriggerIR>): P<TriggerIR> {
  return (t, i, c) => {
    const r = p(t, i, c);
    if (!r || t.slice(r.i).some((tk, k, rest) => tk.k === 'word' && tk.w === 'each' && rest[k + 1]?.k === 'word' && (rest[k + 1] as { w: string }).w === 'other')) return null;
    for (let k = r.i; k < t.length; k++) {
      const tk = t[k];
      if (tk?.k !== 'word') continue;
      if (tk.w === 'that') break;
      if (IT_WORDS.includes(tk.w)) return null;
    }
    return r;
  };
}

/** Two permanents at once (TriggerIR.opposing): equipped creatures in a block (CR 509.3), what becomes attached (CR 701.3a), who crews (CR 702.122d). */
const pairEvent: P<TriggerIR> = alt<P<TriggerIR>[]>(
  opposingEvent(map(seq(attachedSubject, lit('becomes blocked by'), onePermanent), ([a, , o]) => ({ ev: 'becomesBlocked' as const, ...a, opposing: o }))),
  opposingEvent(map(seq(attachedSubject, word('blocks'), onePermanent), ([a, , o]) => ({ ev: 'blocks' as const, ...a, opposing: o }))),
  saidOther(map(seq(subject, lit('becomes attached to'), onePermanent), ([f, , o]) => ({ ev: 'attachedTo' as const, filter: f, opposing: o }))),
  saidOther(map(seq(subject, lit('crews a vehicle')), ([f]) => ({ ev: 'crews' as const, filter: f, opposing: { subtypes: ['Vehicle'] } }))),
);

/** CR 508.1: attackers counted without a player who attacks, and the source among others. */
const attackEvent: P<TriggerIR> = alt<P<TriggerIR>[]>(
  map(seq(number, lit('or more'), permanents, word('attack'), opt(lit('a player'))), ([n, , f, , d]) => (n < 2 ? null
    : { ev: 'attacks' as const, whose: f.controller === 'you' ? 'your' as const : f.controller === 'opponent' ? 'opponent' as const : 'each' as const, oneOrMore: true as const, filter: f, attackers: ['>=', n] as [Comparison, number], ...(d === undefined ? {} : { defender: 'player' as const }) })),
  map(seq(alt(map(lit('~'), () => ({ filter: SELF })), attachedSubject), lit('and at least'), number, opt(word('other')), filterPhrase, word('attack')), ([a, , n, , f]) => {
    const { zone, ...rest } = f.f;
    return zone !== undefined && zone !== 'battlefield' ? null : { ev: 'attacks' as const, ...a, more: { withOthers: ['>=', n, sortFilter(rest)] as [Comparison, number, ObjectFilter] } };
  }),
  map(seq(subject, lit('attacks a battle')), ([f]) => ({ ev: 'attacks' as const, filter: f, more: { atBattle: true as const } })),
);

const controlledBy: P<'your' | 'opponent'> = alt(map(lit('(an|each) opponent controls'), () => 'opponent' as const), map(lit('your opponents control'), () => 'opponent' as const), map(lit('you control'), () => 'your' as const));
/** CR 115.1, 603.2: becoming the target of a certain kind of spell, or of an ability. */
const targetEvent: P<TriggerIR> = alt<P<TriggerIR>[]>(
  map(seq(subject, lit('becomes the target of'), word('a', 'an'), filterPhrase), ([f, , , by]) => {
    const { zone, controller, ...rest } = by.f;
    // Whose spell it is, the event tells only of "you" and "an opponent".
    return zone !== 'stack' || by.plural || Object.keys(rest).length === 0 || (controller !== undefined && controller !== 'you' && controller !== 'opponent') ? null
      : { ev: 'becomesTarget' as const, filter: f, more: { by: sortFilter(rest) }, ...(controller === undefined ? {} : { whose: controller === 'you' ? 'your' as const : 'opponent' as const }) };
  }),
  map(seq(subject, lit('becomes the target of an ability'), opt(controlledBy)), ([f, , w]) => ({ ev: 'becomesTarget' as const, filter: f, more: { byAbility: true as const }, ...(w ? { whose: w } : {}) })),
  map(seq(lit('you become the target of a spell'), opt(controlledBy)), ([, w]) => ({ ev: 'becomesTarget' as const, you: 'only' as const, bySpell: true as const, ...(w ? { whose: w } : {}) })),
);

/** What a spell is, without its zone; null when the words are not of a spell. */
const spell = (f: { f: ObjectFilter; plural: boolean }): ObjectFilter | null => (f.plural || (f.f.zone !== undefined && f.f.zone !== 'stack') || f.f.controller !== undefined ? null : kindOf(f.f));
const COMBAT: Step[] = ['beginCombat', 'declareAttackers', 'declareBlockers', 'firstStrikeDamage', 'combatDamage', 'endCombat'];

/** "An Artificer or artifact spell": two descriptions with the one noun; each is read with it. */
const eitherSpell: P<ObjectFilter> = (t, i, c) => {
  const a = word('a', 'an')(t, i, c);
  if (!a) return null;
  const or = t.findIndex((tk, j) => j > a.i && j < a.i + 4 && tk.k === 'word' && tk.w === 'or');
  const noun = or < 0 ? -1 : t.findIndex((tk, j) => j > or && j < or + 4 && tk.k === 'word' && tk.w === 'spell');
  if (noun < 0) return null;
  const spoken = t[noun] as Token;
  const one = filterPhrase([...t.slice(a.i, or), spoken], 0, c);
  const two = filterPhrase(t.slice(or + 1, noun + 1), 0, c);
  if (!one || !two || one.i !== or - a.i + 1 || two.i !== noun - or) return null;
  const [x, y] = [spell(one.v), spell(two.v)];
  return x && y && Object.keys(x).length > 0 && Object.keys(y).length > 0 && !x.anyOf && !y.anyOf ? { v: { anyOf: [x, y] }, i: noun + 1 } : null;
};
const spellSaid: P<ObjectFilter> = alt<P<ObjectFilter>[]>(
  map(seq(word('a', 'an'), filterPhrase), ([, f]) => spell(f)),
  map(seq(word('another'), filterPhrase), ([, f]) => { const k = spell(f); return k && f.f.zone === 'stack' ? sortFilter({ ...k, other: true }) : null; }),
);

/** CR 601.2: more of what a spell that is cast can be. */
const castEvent: P<TriggerIR> = alt<P<TriggerIR>[]>(
  map(seq(whoseWord, word('cast', 'casts'), spellSaid, lit('that targets only'), alt(map(alt(lit('~'), lit('this creature')), () => SELF), map(seq(lit('a single'), filterPhrase), ([, f]) => (f.plural || (f.f.zone !== undefined && f.f.zone !== 'battlefield') ? null : kindOf(f.f))))),
    ([w, , f, , at]) => ({ ev: 'cast' as const, whose: w, ...some(f), more: { targetsOnly: at } })),
  map(seq(whoseWord, word('cast', 'casts'), spellSaid, lit('that targets one or more'), permanents), ([w, , f, , at]) => ({ ev: 'cast' as const, whose: w, ...some(f), targets: Object.keys(at).length > 0 ? at : { controller: 'any' as const } })),
  map(seq(whoseWord, word('cast', 'casts'), spellSaid, lit('with a single target')), ([w, , f]) => ({ ev: 'cast' as const, whose: w, ...some(f), more: { singleTarget: true as const } })),
  map(seq(whoseWord, word('cast', 'casts'), spellSaid, lit('using mana produced by ~')), ([w, , f]) => ({ ev: 'cast' as const, whose: w, ...some(f), more: { manaFromSource: true as const } })),
  map(seq(whoseWord, word('cast', 'casts'), lit("a spell that's one or more colors")), ([w]) => ({ ev: 'cast' as const, whose: w, filter: { not: { colorless: true as const } } })),
  map(seq(whoseWord, word('cast', 'casts'), lit('a spell other than'), word('your', 'their'), lit('first spell each turn')), ([w]) => ({ ev: 'cast' as const, whose: w, more: { time: ['>', 1] as [Comparison, number] } })),
  map(seq(whoseWord, word('cast', 'casts'), lit('a spell during'), lit('your turn other than your first spell that turn')), ([w]) => (w !== 'your' ? null : { ev: 'cast' as const, whose: w, turn: 'your' as const, more: { time: ['>', 1] as [Comparison, number] } })),
  map(seq(whoseWord, word('cast', 'casts'), eitherSpell), ([w, , f]) => ({ ev: 'cast' as const, whose: w, filter: f })),
  map(seq(whoseWord, word('cast', 'casts'), spellSaid), ([w, , f]) => (f.other ? { ev: 'cast' as const, whose: w, filter: f } : null)),
  map(lit('you cast your commander'), () => ({ ev: 'cast' as const, whose: 'your' as const, filter: { commander: true, owner: 'you' as const } })),
  map(seq(whoseWord, lit('(kick|kicks) a spell')), ([w]) => ({ ev: 'cast' as const, whose: w, filter: { trait: { kicked: true as const } } })),
  map(seq(whoseWord, word('copy', 'copies'), word('a', 'an'), filterPhrase), ([w, , , f]) => { const k = f.f.zone === 'stack' ? spell(f) : null; return k ? { ev: 'copies' as const, whose: w, ...some(k) } : null; }),
);

/** CR 305.1, 701.18b: to play a card is to play it as a land or to cast it. */
const playEvent: P<TriggerIR> = alt<P<TriggerIR>[]>(
  map(seq(whoseWord, word('play', 'plays'), lit('a card')), ([w]) => ({ ev: 'cast' as const, whose: w, or: [{ ev: 'playsLand' as const, whose: w }] })),
  map(seq(whoseWord, word('play', 'plays'), word('a', 'an', 'another'), filterPhrase), ([w, , a, f]) => {
    const land = f.f.types?.join() === 'land' || (f.f.types === undefined && f.f.subtypes?.length === 1 && ['Plains', 'Island', 'Swamp', 'Mountain', 'Forest'].includes(f.f.subtypes[0] as string));
    return f.plural || !land || f.f.zone !== undefined || f.f.controller !== undefined ? null : { ev: 'playsLand' as const, whose: w, filter: a === 'another' ? sortFilter({ ...f.f, other: true }) : f.f };
  }),
);

const ELSEWHERE: ZoneName[] = ['library', 'hand', 'exile', 'stack', 'command'];
const yard: P<{ whose?: Whose }> = alt(map(lit('your graveyard'), () => ({ whose: 'your' as const })), map(lit("an opponent's graveyard"), () => ({ whose: 'opponent' as const })), map(lit('a graveyard'), () => ({})), map(lit('graveyards'), () => ({})));
/** "a creature card", "one or more land cards": cards, never tokens (CR 108.2). */
const cards: P<About> = (t, i, c) => {
  const head = alt(map(lit('one or more'), () => true), map(word('a', 'an'), () => false))(t, i, c);
  const f = head ? filterPhrase(t, head.i, c) : null;
  if (!head || !f || f.v.plural !== head.v || f.v.f.zone !== undefined || f.v.f.controller !== undefined || !t.slice(head.i, f.i).some((tk) => tk.k === 'word' && (tk.w === 'card' || tk.w === 'cards'))) return null;
  return { v: { filter: sortFilter({ ...f.v.f, token: false }), ...(head.v ? { oneOrMore: true as const } : {}) }, i: f.i };
};
/** CR 400.7, 603.6c: groups that leave, permanents returned to a hand, cards from anywhere but the battlefield, cards milled whoever mills. */
const zoneEvent: P<TriggerIR> = alt<P<TriggerIR>[]>(
  map(seq(groupSubject, lit('leave the battlefield')), ([a]) => ({ ev: 'leaves' as const, ...a })),
  map(seq(groupSubject, lit('are put into a graveyard from the battlefield')), ([a]) => ({ ev: 'dies' as const, ...a })),
  // A permanent is put into a graveyard only from the battlefield (CR 110.1).
  map(seq(onePermanent, lit('is put into a graveyard')), ([f]) => (f.nameIsSelf || f.controller === undefined ? null : { ev: 'dies' as const, filter: f })),
  map(seq(subject, lit('dies or is put into the command zone')), ([f]) => ({ ev: 'leaves' as const, filter: f, to: ['graveyard' as ZoneName, 'command' as ZoneName] })),
  map(seq(subject, alt(lit("is returned to its owner's hand"), lit("is returned to a player's hand")), opt(lit('from the battlefield'))), ([f]) => ({ ev: 'leaves' as const, filter: f, to: ['hand' as ZoneName] })),
  map(seq(subject, lit('is returned to your hand'), opt(lit('from the battlefield'))), ([f]) => (f.owner !== undefined ? null : { ev: 'leaves' as const, filter: f.nameIsSelf ? f : sortFilter({ ...f, owner: 'you' }), to: ['hand' as ZoneName] })),
  map(seq(cards, lit('(is|are) put into'), yard, lit('from anywhere other than the battlefield')), ([a, , g]) => ({ ev: 'putIntoGraveyard' as const, ...a, ...g, from: ELSEWHERE })),
  map(seq(cards, lit('(is|are) put into'), yard, lit('from anywhere')), ([a, , g]) => ({ ev: 'putIntoGraveyard' as const, ...a, ...g })),
  map(seq(lit('the last'), counterKind, lit('counter is removed from ~')), ([, counter]) => ({ ev: 'counterRemoved' as const, last: true as const, counter, filter: SELF })),
  map(seq(cards, lit('are milled')), ([a]) => { const { token: _t, ...f } = a.filter ?? {}; return { ev: 'mills' as const, whose: 'each' as const, oneOrMore: true as const, ...some(f), more: { asOne: true as const } }; }),
  map(seq(cards, lit('(is|are) put into exile')), ([a]) => ({ ev: 'exiled' as const, ...a })),
);

const everyTurn = alt(lit('each turn'), lit('of each turn'));
const ordinal: P<number> = map(word(...ORDINAL_WORDS), (w) => ORDINAL_WORDS.indexOf(w) + 1);
/** Events that are about players alone, dice, and permanents that phase. */
const playerEvent: P<TriggerIR> = alt<P<TriggerIR>[]>(
  map(seq(whoseWord, lit('(lose|loses) the game')), ([w]) => ({ ev: 'losesGame' as const, whose: w })),
  map(seq(whoseWord, lit('(clash|clashes)'), opt(lit('and (win|wins)'))), ([w, , won]) => ({ ev: 'clashes' as const, whose: w, ...(won === undefined ? {} : { more: { won: true as const } }) })),
  map(seq(whoseWord, lit('(roll|rolls) one or more dice')), ([w]) => ({ ev: 'rolls' as const, whose: w, oneOrMore: true as const })),
  map(seq(whoseWord, lit('(roll|rolls) a natural'), number), ([w, , n]) => ({ ev: 'rolls' as const, whose: w, result: ['=', n] as [Comparison, number], more: { natural: true as const } })),
  map(seq(whoseWord, lit("(roll|rolls) a die's highest natural result")), ([w]) => ({ ev: 'rolls' as const, whose: w, more: { highest: true as const } })),
  map(seq(whoseWord, lit('(roll|rolls) (your|their)'), ordinal, word('die'), everyTurn), ([w, , n]) => ({ ev: 'rolls' as const, whose: w, more: { time: ['=', n] as [Comparison, number] } })),
  map(lit('you gain or lose life'), () => ({ ev: 'gainsLife' as const, whose: 'your' as const, or: [{ ev: 'losesLife' as const, whose: 'your' as const }] })),
  map(seq(subject, lit('phases'), word('in', 'out')), ([f, , how]) => ({ ev: how === 'in' ? 'phasesIn' as const : 'phasesOut' as const, filter: f })),
  map(seq(lit('an ability of (equipped|enchanted) creature is activated'), opt(punct(',')), lit("if it isn't a mana ability")), () => ({ ev: 'activates' as const, subject: 'attached' as const, activated: 'notMana' as const })),
  map(seq(alt(lit('you discard ~'), lit('you discard this card'))), () => ({ ev: 'discards' as const, whose: 'your' as const, itself: true as const })),
);

/** "Look at the top five cards ... You may reveal a creature card from among them and put it into your hand": whether the word at k is one of the cards looked at. */
export const ofThoseSeen = (rest: readonly Token[], k: number, c: Parameters<P<TriggerIR>>[2]): boolean => {
  const says = (at: number, w: string): boolean => { const x = rest[at]; return x?.k === 'word' && x.w === w; };
  const among = (at: number): boolean => says(at - 2, 'from') && says(at - 1, 'among') && says(at, 'them') && rest.slice(0, at).some((_, j) => lit('the top')(rest, j, c) !== null);
  return among(k) || (says(k, 'it') && rest.slice(0, k).some((_, j) => among(j)));
};
/** What the group did and how much of it is not known one by one: "it", "that many" and "the result" of several is nobody's. */
const OF_THE_GROUP: readonly string[] = ['it', 'its', "it's", 'itself', 'them', 'those', 'that', 'result', 'results'];
const plainGroup = (p: P<TriggerIR>): P<TriggerIR> => (t, i, c) => {
  const r = p(t, i, c);
  // ("That many" of cards that moved together is known: ir.ts countsMoved.)
  const many = (k: number): boolean => { const [a, b] = [t[k], t[k + 1]]; return r !== null && countsMoved(r.v) && a?.k === 'word' && a.w === 'that' && b?.k === 'word' && (b.w === 'many' || b.w === 'much'); };
  // "The result" of one or more dice is their total: triggers.ts adds them up.
  const group = r?.v.ev === 'rolls' ? OF_THE_GROUP.filter((w) => w !== 'result') : OF_THE_GROUP;
  return r && r.v.oneOrMore && t.some((tk, k) => k >= r.i && tk.k === 'word' && group.includes(tk.w) && !many(k) && !ofThoseSeen(t, k, c)
    // (Of the cards just looked at.)
    && !((tk.w === 'it' || tk.w === 'them') && t.slice(r.i, k).some((_, j, rest) => seq(lit('look at the top'), number, lit('cards of your library'))(rest, j, c) !== null))
    // "You may have ~ deal 1 damage to itself": the source.
    && !(tk.w === 'itself' && lit('damage to itself')(t, k - 2, c) !== null && t.slice(Math.max(r.i, k - 5), k).some((x) => x.k === 'self'))) ? null : r;
};

/** Every event of this file; triggerEvents.ts takes the longest of all it knows. */
export const eventsWide: P<TriggerIR> = plainGroup(alt<P<TriggerIR>[]>(damageToThing, damageEvent, pairEvent, attackEvent, targetEvent, castEvent, playEvent, zoneEvent, playerEvent));

/** Events of which the engine can look back over the turn and count the ones before (triggers.ts earlierThisTurn). */
const COUNTED: readonly TriggerIR['ev'][] = ['discards', 'createsToken', 'scries', 'tapped', 'sacrificed', 'mills', 'leavesGraveyard', 'untapped'];
/** "for the first time each turn", "for the first time during each of your turns", "during combat": said after any event. */
export const whenInTurn = (w: TriggerIR): P<TriggerIR> => alt<P<TriggerIR>[]>(
  map(lit('during combat'), () => (w.or || w.during || w.ev === 'step' ? null : { ...w, during: COMBAT })),
  map(seq(lit('for the first time'), alt(map(everyTurn, () => undefined), map(lit('during each of your turns'), () => 'your' as const))), ([, turn]) => {
    if (w.or || w.more || w.nth !== undefined || w.turn) return null;
    if (w.ev === 'gainsLife' && w.whose === 'your') return { ...w, nth: 1, ...(turn ? { turn } : {}) };
    return COUNTED.includes(w.ev) ? { ...w, more: { time: ['=', 1] as [Comparison, number] }, ...(turn ? { turn } : {}) } : null;
  }),
);

const PERMANENTS: readonly string[] = ['creature', "creature's", 'permanent', "permanent's", 'artifact', 'land', 'planeswalker'];
/**
 * "Whenever you cast a spell that targets a creature, tap that creature": what it targets, not the
 * spell (TriggerMore.aboutTarget). null: the effect speaks of both, or says "it" first, and which is meant is not read.
 */
export function aboutTarget(heard: TriggerIR, rest: readonly Token[]): TriggerIR | null {
  const { targets, ...what } = heard.filter ?? {};
  const { filter: _f, ...event } = heard;
  // (The description of the spell may say it: ObjectFilter.targets.)
  const w = heard.ev === 'cast' && targets && !heard.targets ? { ...event, ...some(what), targets } : heard;
  if (w.ev !== 'cast' || (!w.targets && !w.more?.targetsOnly)) return heard;
  const said = (k: number): string => { const x = rest[k]; return x?.k === 'word' ? x.w : ''; };
  // "Those creatures": all it targets. ("A different one of those creatures" is said of copies of the spell.)
  const at = rest.findIndex((_, k) => (said(k) === 'that' && PERMANENTS.includes(said(k + 1))) || (said(k) === 'those' && said(k - 1) !== 'of' && PERMANENTS.includes(said(k + 1).replace(/s$/, ''))));
  if (at < 0) {
    // "Whenever you cast a spell that targets this creature, put a +1/+1 counter on it": no card counts anything on a spell it did not say so of.
    const on = rest.findIndex((_, k) => said(k).startsWith('counter') && said(k + 1) === 'on' && said(k + 2) === 'it');
    return on >= 0 && rest.slice(0, on).every((_, k) => said(k) !== 'on' && said(k) !== 'target' && said(k) !== 'copy') && (w.targets ?? w.more?.targetsOnly)?.nameIsSelf ? { ...w, more: { ...w.more, aboutTarget: true } } : heard;
  }
  // "Gain control of another target creature. Untap that creature": the ability's own target.
  if (rest.slice(0, at).some((_, k) => said(k) === 'target')) return heard;
  const before = rest.slice(0, at).some((_, k) => [...IT_WORDS, 'they', 'them'].includes(said(k)));
  const spellToo = rest.some((_, k) => (said(k) === 'copy' && !(said(k + 1) === 'of' && said(k + 2) === 'that' && PERMANENTS.includes(said(k + 3)))) || (said(k) === 'that' && said(k + 1).startsWith('spell')));
  return before || spellToo ? null : { ...w, more: { ...w.more, aboutTarget: true } };
}
