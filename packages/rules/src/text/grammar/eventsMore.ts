// Still more trigger events (CR 603.2), read beside those of trigger.ts and triggerEvents.ts: cycling
// ("a player cycles a card"), scrying and surveilling told apart, damage told from the player it is
// dealt to or from a source of any kind, mana spent on spells over a turn, a Class becoming a level, abilities
// that are no mana abilities, leaving without dying, and the source together with what it is attached to.
import type { ObjectFilter, TriggerIR } from '../../ir.js';
import type { Token } from '../lexer.js';
import type { P } from './kit.js';
import { alt, lit, map, number, opt, punct, seq, word } from './kit.js';
import { filterPhrase, sortFilter } from './filter.js';
import { kindOf, subject, whoseWord } from './trigger.js';

const SELF: ObjectFilter = { nameIsSelf: true };
type Kind = 'combat' | 'noncombat';
const kind: P<Kind | undefined> = opt(alt(map(word('combat'), () => 'combat' as const), map(word('noncombat'), () => 'noncombat' as const)));
const said = (k: Kind | undefined): { combat?: true; noncombat?: true } => (k === undefined ? {} : k === 'combat' ? { combat: true } : { noncombat: true });
const some = (f: ObjectFilter): { filter?: ObjectFilter } => (Object.keys(f).length > 0 ? { filter: f } : {});
const plainCard = (f: ObjectFilter): ObjectFilter | null => (f.zone !== undefined || f.controller !== undefined ? null : kindOf(f));

/**
 * CR 702.29a, 702.29d: to cycle a card is to pay for its cycling by discarding it. "You cycle or
 * discard a card" is therefore any discard, and once for each.
 */
const cycling: P<TriggerIR> = alt<P<TriggerIR>[]>(
  map(seq(lit('you cycle or discard'), word('a', 'an'), filterPhrase), ([, , f]) => {
    const k = f.plural ? null : plainCard(f.f);
    return k && { ev: 'discards' as const, whose: 'your' as const, ...some(k) };
  }),
  map(seq(whoseWord, word('cycle', 'cycles'), word('a', 'an', 'another'), filterPhrase), ([w, , a, f]) => {
    const k = f.plural ? null : plainCard(f.f);
    return k && { ev: 'discards' as const, whose: w, cycling: true as const, ...some(a === 'another' ? sortFilter({ ...k, other: true }) : k) };
  }),
);

/** CR 701.22, 701.25. ("Scry or surveil" is trigger.ts's.) */
const looking: P<TriggerIR> = map(seq(whoseWord, word('scry', 'scries', 'surveil', 'surveils')), ([w, how]) => ({ ev: 'scries' as const, whose: w, looked: how.startsWith('sur') ? 'surveil' as const : 'scry' as const }));

/** CR 700.14: "you expend eight". */
const expending: P<TriggerIR> = map(seq(whoseWord, word('expend', 'expends'), number), ([w, , n]) => (n < 1 ? null : { ev: 'spendsMana' as const, whose: w, nth: n }));

/** CR 717.2b: "~ becomes level 2". */
const levels: P<TriggerIR> = map(seq(lit('~ becomes level'), number), ([, n]) => ({ ev: 'becomesLevel' as const, filter: SELF, level: n }));

/** CR 120.3: "you're dealt damage", "an opponent is dealt noncombat damage". */
const playerDealt: P<TriggerIR> = map(seq(alt(map(alt(word("you're"), lit('you are')), () => 'your' as const), map(seq(lit('an opponent'), word('is')), () => 'opponent' as const), map(seq(lit('a player'), word('is')), () => 'each' as const)), word('dealt'), kind, word('damage')),
  ([w, , k]) => ({ ev: 'dealtDamage' as const, whose: w, toPlayer: true as const, ...said(k) }));

/** "~ is dealt combat damage", "a creature you control is dealt noncombat damage" (CR 120.2). */
const objectDealt: P<TriggerIR> = map(seq(subject, lit('is dealt'), word('combat', 'noncombat'), word('damage')), ([f, , k]) => ({ ev: 'dealtDamage' as const, filter: f, ...said(k as Kind) }));

/** "A red source you control": a source is any object at all (CR 609.7a), so only its colour and who controls it can be said. */
const source: P<ObjectFilter> = (t, i, c) => {
  const at = word('a', 'an', 'another')(t, i, c);
  if (!at) return null;
  const k = t.findIndex((tk, j) => j >= at.i && j < at.i + 3 && tk.k === 'word' && tk.w === 'source');
  if (k < 0) return null;
  const r = filterPhrase([...t.slice(0, k), { ...(t[k] as Token), w: 'permanent' } as Token, ...t.slice(k + 1)], at.i, c);
  if (!r || r.v.plural || r.i <= k) return null;
  const f = kindOf(r.v.f);
  if (!Object.keys(f).every((x) => x === 'controller' || x === 'colors' || x === 'colorless')) return null;
  return { v: at.v === 'another' ? sortFilter({ ...f, other: true }) : f, i: r.i };
};
const hurt: P<'your' | 'opponent' | 'each'> = alt(map(word('you'), () => 'your' as const), map(alt(lit('an opponent'), lit('one of your opponents')), () => 'opponent' as const), map(lit('a player'), () => 'each' as const));
const sourceDeals: P<TriggerIR> = map(seq(source, word('deals'), kind, lit('damage to'), hurt), ([f, , k, , w]) => ({ ev: 'dealsDamage' as const, ...some(f), whose: w, ...said(k) }));

/** CR 602.2, 605.1a: "you activate an ability that isn't a mana ability", "... a loyalty ability", "... an exhaust ability". */
const activating: P<TriggerIR> = alt<P<TriggerIR>[]>(
  // "... a loyalty ability of enchanted planeswalker", "... of a Nissa planeswalker": whose ability it is (CR 113.7, 606.1).
  map(seq(whoseWord, word('activate', 'activates'), lit('a loyalty ability of'), alt(map(lit('enchanted planeswalker'), () => 'attached' as const), map(seq(word('a', 'an'), filterPhrase), ([, f]) => f))), ([w, , , of]): TriggerIR | null => {
    if (of === 'attached') return { ev: 'activates' as const, whose: w, subject: 'attached' as const, activated: 'loyalty' as const };
    return of.plural || (of.f.zone !== undefined && of.f.zone !== 'battlefield') ? null : { ev: 'activates' as const, whose: w, filter: kindOf(of.f), activated: 'loyalty' as const };
  }),
  map(seq(whoseWord, word('activate', 'activates'), lit('an ability with {X} in its activation cost')), ([w]) => ({ ev: 'activates' as const, whose: w, activated: 'withX' as const })),
  map(seq(whoseWord, word('activate', 'activates'), word('a', 'an'), word('loyalty', 'exhaust', 'power-up'), word('ability')), ([w, , , k]) => ({ ev: 'activates' as const, whose: w, activated: k === 'power-up' ? 'powerUp' as const : k as 'loyalty' | 'exhaust' })),
  map(seq(whoseWord, word('activate', 'activates'), lit('an ability'), opt(seq(word('of'), word('a', 'an'), filterPhrase)), alt(lit("that isn't a mana ability"), seq(punct(','), lit("if it isn't a mana ability")))), ([w, , , of]) => {
    if (of === undefined) return { ev: 'activates' as const, whose: w, activated: 'notMana' as const };
    const f = of[2];
    return f.plural || (f.f.zone !== undefined && f.f.zone !== 'battlefield') ? null : { ev: 'activates' as const, whose: w, filter: kindOf(f.f), activated: 'notMana' as const };
  }),
);

/** CR 700.4: "~ leaves the battlefield without dying"; "one or more" as anywhere (CR 603.2c). */
const undying: P<TriggerIR> = map(seq(alt(map(subject, (f) => ({ filter: f })), map(seq(lit('one or more'), filterPhrase), ([, f]) => (f.plural ? { filter: f.f, oneOrMore: true as const } : null))), word('leaves', 'leave'), lit('the battlefield without dying')),
  ([a]) => ({ ev: 'leaves' as const, ...a, undying: true as const }));

/** "An opponent draws a card except the first one they draw in each of their draw steps" (CR 504.1). */
const drawsPast: P<TriggerIR> = map(seq(whoseWord, word('draw', 'draws'), lit('a card except the first one'), alt(lit('they draw'), lit('you draw')), lit('in each of'), word('their', 'your'), lit('draw steps')), ([w]) => ({ ev: 'draws' as const, whose: w, pastDrawStep: true as const }));

/** "You cast your first spell during each opponent's turn": counted over that turn (CR 603.2h). */
const castInTheirs: P<TriggerIR> = map(seq(lit('you cast your'), word('first', 'second', 'third'), lit('spell during each'), alt(map(lit("opponent's turn"), () => 'notYours' as const), map(lit("of your turns"), () => 'your' as const))),
  ([, n, , turn]) => ({ ev: 'cast' as const, whose: 'your' as const, nth: ['first', 'second', 'third'].indexOf(n) + 1, turn }));

/** "~ transforms into ~": the ability is on the face it turns to, which has the name. "... into a Phyrexian": what it is then (CR 712.9). */
const turnsInto: P<TriggerIR> = map(seq(subject, lit('transforms into'), alt(map(lit('~'), () => SELF), map(seq(word('a', 'an'), filterPhrase), ([, f]) => (f.plural ? null : kindOf(f.f))))), ([f, , into]) => {
  if (into.nameIsSelf) return f.nameIsSelf ? { ev: 'transforms' as const, filter: SELF } : null;
  if (into.controller !== undefined || into.zone !== undefined || f.nameIsSelf || Object.keys(into).some((k) => k !== 'controller' && k in f)) return null;
  return { ev: 'transforms' as const, filter: sortFilter({ ...f, ...into }) };
});

/** Every event of this file; triggerEvents.ts takes the longest of them and its own. */
export const eventsMore: P<TriggerIR> = alt<P<TriggerIR>[]>(cycling, looking, expending, levels, playerDealt, objectDealt, sourceDeals, activating, undying, drawsPast, castInTheirs, turnsInto);

/**
 * "~ or equipped creature deals combat damage to a player": one event said of the source and of what
 * it is attached to, two events of the one ability (CR 603.2). one reads an event about "equipped creature".
 */
export const selfOrHost = (one: P<TriggerIR>): P<TriggerIR> => (t, i, c) => {
  const head = seq(lit('~ or'), lit('(equipped|enchanted) creature'))(t, i, c);
  const r = head ? one(t, head.i - 2, c) : null;
  if (!r || r.v.subject !== 'attached' || r.v.or || r.v.oneOrMore) return null;
  const { subject: _s, ...event } = r.v;
  return { v: { ...event, filter: SELF, or: [r.v] }, i: r.i };
};
