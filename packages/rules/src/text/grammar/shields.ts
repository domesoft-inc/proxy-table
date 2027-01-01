// Prevention shields that are used up (CR 615.7): "prevent the next 2 damage that would be dealt
// to you this turn", "... to target creature this turn", "... to you and/or permanents you control
// this turn", and what is said of them after: "When damage is prevented this way, ..." (CR 615.13).
// Also the attack wording such a shield is often found behind: "one or more creatures an opponent
// controls attack you". "This turn" must be said: a shield with no end is another thing.
import type { KeywordId, ObjectFilter, PlayerRef, Ref, StepIR, TriggerIR } from '../../ir.js';
import type { CardType } from '../../state.js';
import type { P } from './kit.js';
import { alt, lit, many, map, number, opt, punct, seq, word } from './kit.js';
import { filterPhrase, sortFilter } from './filter.js';
import { colorWord, keywordName } from './vocab.js';
import { amount } from './quantity.js';
import { damageRecipient, itRef, objectRef, target } from './target.js';
import { enchantedRef } from './referents.js';
import { counterKind } from './counterWords.js';
import { tokenPhrase } from './token.js';

type Steps = StepIR[];
type Prevent = Extract<StepIR, { op: 'prevent' }>;
type Whom = Pick<Prevent, 'what' | 'player' | 'andPermanents'>;

const SELF: Ref = { t: 'self' };
const one = (p: PlayerRef): Whom => ({ player: p });

/** "a source of your choice", "a black or red source of your choice", "a creature of your choice with shadow" (CR 609.7a). */
const ofYourChoice = lit('of your choice');
const chosenSource: P<ObjectFilter> = alt<P<ObjectFilter>[]>(
  map(seq(word('a', 'an'), many(colorWord, word('or')), word('source'), ofYourChoice, opt(lit('of the chosen color'))),
    ([, colors, , , chosen]): ObjectFilter => ({ ...(colors.length > 0 ? { colors } : {}), ...(chosen !== undefined ? { chosenColor: true as const } : {}) })),
  map(seq(word('a', 'an'), word('artifact', 'land', 'creature', 'enchantment'), word('source'), ofYourChoice), ([, type]): ObjectFilter => ({ types: [type as CardType] })),
  map(seq(word('a', 'an'), filterPhrase, ofYourChoice, opt(seq(word('with'), keywordName))), ([, f, , kw]): ObjectFilter | null =>
    (f.plural || f.f.zone !== undefined || (kw && f.f.keyword) ? null : { ...f.f, ...(kw ? { keyword: kw[1] as KeywordId } : {}) })),
);

/** Whose damage the shield stops: a player, a player and their permanents, a target, the source itself. */
const whom: P<Whom> = alt<P<Whom>[]>(
  // ("and/or" is three tokens.)
  map(seq(word('you'), alt(seq(word('and'), punct('/'), word('or')), word('and'), word('or')), alt(lit('permanents you control'), lit('a permanent you control'))),
    (): Whom => ({ player: 'you', andPermanents: true })),
  map(seq(word('you'), word('and'), punct('/'), word('or'), lit('creatures you control')), (): Whom => ({ player: 'you', andPermanents: 'creatures' })),
  map(lit('you and planeswalkers you control'), (): Whom => ({ player: 'you', andPermanents: 'planeswalkers' })),
  map(seq(lit('~ and'), punct('/'), lit('or you')), (): Whom => ({ what: SELF, player: 'you' })),
  map(target, (r): Whom => ({ what: r })),
  map(lit('target player'), () => one('targetPlayer')),
  map(lit('target opponent'), () => one('targetOpponent')),
  map(word('you'), () => one('you')),
  map(lit('~'), (): Whom => ({ what: SELF })),
  map(word('it'), (): Whom => ({ what: { t: 'it' } })),
  map(enchantedRef('creature', 'permanent', 'land', 'artifact'), (r): Whom => ({ what: r })),
);

const THIS_TURN = lit('this turn');
const kindOfDamage = map(seq(opt(word('combat')), word('damage')), ([combat]): { combat?: true } => (combat ? { combat: true } : {}));
/** "The next time a red source of your choice would deal damage to you this turn, prevent that damage" and "prevent all damage a source of your choice would deal this turn" (CR 609.7, 615.8, 615.9). */
export const preventChosen: P<Steps> = alt<P<Steps>[]>(
  map(seq(lit('the next time'), chosenSource, lit('would deal'), kindOfDamage, opt(seq(word('to'), whom)), THIS_TURN, punct(','), lit('prevent that damage')),
    ([, source, , kind, to]): Steps => [{ op: 'prevent', side: 'to', ...kind, ...(to ? to[1] : {}), chosenSource: source, nextTime: true }]),
  map(seq(lit('prevent all'), kindOfDamage, chosenSource, lit('would deal'), opt(seq(word('to'), whom)), THIS_TURN),
    ([, kind, source, , to]): Steps => [{ op: 'prevent', side: 'to', ...kind, ...(to ? to[1] : {}), chosenSource: source }]),
  map(seq(lit('prevent all'), kindOfDamage, lit('that would be dealt'), opt(seq(word('to'), whom)), THIS_TURN, word('by'), chosenSource),
    ([, kind, , to, , , source]): Steps => [{ op: 'prevent', side: 'to', ...kind, ...(to ? to[1] : {}), chosenSource: source }]),
  // "The next time target creature would deal damage this turn, prevent that damage": all of it, to anything (CR 615.8).
  map(seq(lit('the next time'), alt(target, map(lit('that creature'), (): Ref => ({ t: 'it' }))), lit('would deal'), kindOfDamage, THIS_TURN, punct(','), lit('prevent that damage')), ([, what, , kind]): Steps => [{ op: 'prevent', side: 'by', ...kind, what, nextTime: true }]),
  // "Prevent all combat damage target creature would deal this turn": all it deals, to anything.
  map(seq(lit('prevent all'), kindOfDamage, target, lit('would deal'), THIS_TURN), ([, kind, what]): Steps => [{ op: 'prevent', side: 'by', ...kind, what }]),
);
const DEALT_INSTEAD: P<Ref> = alt<P<Ref>[]>(map(lit('is dealt to that (creature|permanent) instead'), (): Ref => ({ t: 'it' })), map(seq(lit('is dealt to'), alt(lit('its controller'), lit("that spell's controller"), lit("that source's controller")), word('instead')), (): Ref => ({ t: 'player', p: 'controllerOfIt' })), map(seq(lit('is dealt to'), damageRecipient, word('instead')), ([, to]) =>
  (to.t === 'self' || (to.t === 'target' && to.req.max === 1 && to.req.min === 1) || (to.t === 'player' && to.p === 'you') ? to : null)));
/** "The next 1 damage that would be dealt to ~ this turn is dealt to target creature you control instead", "The next time damage would be dealt to ~ this turn, that damage is dealt to any target instead" (CR 614.9). */
export const redirectNext: P<Steps> = alt<P<Steps>[]>(
  // "The next time ~ would deal combat damage to an opponent this turn, it deals that damage to target creature instead", "... target attacking creature
  // would deal combat damage to ~ this turn, that creature deals that damage to itself instead" (CR 614.9): of what that one deals.
  map(seq(lit('the next time'), alt(target, map(lit('~'), () => SELF)), lit('would deal'), kindOfDamage, word('to'), alt(map(lit('an opponent'), (): Whom => one('eachOpponent')), whom), THIS_TURN, punct(','), alt(word('it'), lit('that creature')), lit('deals that damage to'),
    alt(map(word('itself'), (): Ref => ({ t: 'it' })), target), word('instead')), ([, by, , kind, , w, , , , , to]): Steps => [{ op: 'redirect', to, next: { ...kind, ...w, by } }]),
  // "... is dealt to its owner instead", on a creature's own ability.
  map(seq(lit('the next'), amount, lit('damage that would be dealt to ~ this turn is dealt to its owner instead')), ([, n]): Steps => [{ op: 'redirect', to: { t: 'player', p: 'sourceOwner' }, next: { n, what: SELF } }]),
  map(seq(lit('the next'), amount, opt(word('combat')), lit('damage that would be dealt'), alt(map(seq(word('to'), whom, THIS_TURN), ([, w]) => w), map(seq(THIS_TURN, word('to'), whom), ([, , w]) => w)), DEALT_INSTEAD),
    ([, n, combat, , w, to]): Steps => [{ op: 'redirect', to, next: { n, ...(combat ? { combat: true as const } : {}), ...w } }]),
  map(seq(lit('the next time'), chosenSource, lit('would deal'), kindOfDamage, opt(seq(word('to'), whom)), THIS_TURN, punct(','), lit('that damage'), DEALT_INSTEAD),
    ([, source, , kind, w, , , , to]): Steps => [{ op: 'redirect', to, next: { ...kind, ...(w ? w[1] : {}), chosenSource: source } }]),
  // "The next 2 damage that a source of your choice would deal to you and/or permanents you control this turn is dealt to any target instead."
  map(seq(lit('the next'), amount, kindOfDamage, word('that'), chosenSource, lit('would deal to'), whom, THIS_TURN, DEALT_INSTEAD), ([, n, kind, , source, , w, , to]): Steps => [{ op: 'redirect', to, next: { n, ...kind, ...w, chosenSource: source } }]),
  // "All damage that would be dealt to target creature this turn is dealt to you instead", "All combat damage that would be dealt to you this turn by target unblocked creature is dealt to its controller instead": until the turn ends.
  map(seq(word('all'), kindOfDamage, lit('that would be dealt'), opt(alt(map(seq(word('to'), whom, THIS_TURN), ([, w]) => w), map(seq(THIS_TURN, word('to'), whom), ([, , w]) => w), map(THIS_TURN, (): Whom => ({})))),
    opt(seq(word('by'), alt<P<{ by: Ref } | { chosenSource: ObjectFilter }>[]>(map(chosenSource, (source) => ({ chosenSource: source })), map(target, (by) => ({ by }))))), DEALT_INSTEAD),
  ([, kind, , w, by, to]): Steps | null => (w === undefined || (by === undefined && Object.keys(w).length === 0) || (to.t === 'player' && to.p === 'controllerOfIt' && by === undefined) ? null : [{ op: 'redirect', to, next: { ...kind, ...w, ...(by ? by[1] : {}), allTurn: true } }])),
  map(seq(lit('the next time'), kindOfDamage, lit('would be dealt to'), whom, THIS_TURN, punct(','), lit('that damage'), DEALT_INSTEAD),
    ([, kind, , w, , , , to]): Steps => [{ op: 'redirect', to, next: { ...kind, ...w } }]),
);
const head = seq(lit('prevent the'), word('next', 'first'), amount, opt(word('combat')), lit('damage that would be dealt'));

/** "Prevent the next 3 damage that would be dealt to any target this turn", "... that a source of your choice would deal to you this turn" (CR 615.7, 609.7a). */
export const preventNext: P<Steps> = alt<P<Steps>[]>(
  // "... to each creature you control this turn", "... to each creature and each player this turn": that much for every one of them.
  map(seq(lit('prevent the next'), amount, kindOfDamage, lit('that would be dealt to'), word('each'), filterPhrase, opt(lit('and each player')), THIS_TURN), ([, n, kind, , , f, all]): Steps | null =>
    (f.plural || (f.f.zone ?? 'battlefield') !== 'battlefield' ? null : [{ op: 'prevent', n, side: 'to', ...kind, what: { t: 'each', filter: sortFilter(f.f) }, apiece: true }, ...(all ? [{ op: 'prevent' as const, n, side: 'to' as const, ...kind, player: 'eachPlayer' as const, apiece: true as const }] : [])])),
  // "The next time a red creature would deal damage to you this turn, prevent that damage": any such source, and nobody chooses one (CR 615.8).
  map(seq(lit('the next time'), alt(map(seq(word('a', 'an'), filterPhrase), ([, f]) => (f.plural || (f.f.zone ?? 'battlefield') !== 'battlefield' || Object.keys(f.f).length === 0 ? null : f.f)), map(lit('~'), (): ObjectFilter => ({ nameIsSelf: true }))), lit('would deal'), kindOfDamage, word('to'), whom, THIS_TURN, punct(','), lit('prevent that damage')),
    ([, sources, , kind, , to]): Steps | null => (sources === null ? null : [{ op: 'prevent', side: 'to', ...kind, ...to, sources, nextTime: true }])),
  map(seq(lit('prevent the next'), amount, kindOfDamage, word('that'), chosenSource, lit('would deal to'), whom, THIS_TURN), ([, n, kind, , source, , w]): Steps => [{ op: 'prevent', n, side: 'to', ...kind, ...w, chosenSource: source }]),
  map(seq(head, word('to'), whom, THIS_TURN), ([[, , n, combat], , w]): Steps => [{ op: 'prevent', n, side: 'to', ...(combat ? { combat: true as const } : {}), ...w }]),
  map(seq(head, THIS_TURN, word('to'), whom), ([[, , n, combat], , , w]): Steps => [{ op: 'prevent', n, side: 'to', ...(combat ? { combat: true as const } : {}), ...w }]),
);

const THAT_MANY = seq(lit('put that many'), counterKind, lit('counters on'), alt(word('it'), lit('that creature')));
const ONE_EACH = seq(word('for'), word('each'), map(number, (n) => (n === 1 ? n : null)), lit('damage prevented this way'));
/** "... to that creature this turn, prevent that damage and put that many +1/+1 counters on it" and "For each 1 damage prevented this way, create a ... token" (CR 615.5). */
export const preventThen: P<Steps> = alt<P<Steps>[]>(
  map(seq(lit('if damage would be dealt to'), itRef, lit('this turn'), punct(','), lit('prevent that damage and'), THAT_MANY),
    ([, what, , , , [, kind]]): Steps => [{ op: 'prevent', what, side: 'to', after: { counters: kind } }]),
  map(seq(lit('prevent all'), opt(word('combat')), lit('damage that would be dealt to you this turn'), punct('.'), ONE_EACH, opt(punct(',')), lit('create'), tokenPhrase), ([, combat, , , , , , r]): Steps | null => {
    const { spec, n, ...rest } = r;
    return n !== 1 || Object.keys(rest).length > 0 || JSON.stringify(spec).includes('"t":') ? null : [{ op: 'prevent', player: 'you', side: 'to', ...(combat ? { combat: true as const } : {}), after: { tokens: spec } }];
  }),
  // "Until end of turn, all damage that would be dealt to you and creatures you control is dealt to that creature instead" (CR 614.9).
  map(seq(lit('until end of turn'), opt(punct(',')), lit('all damage that would be dealt to you and'), opt(word('other')), lit('creatures you control is dealt to'), objectRef, word('instead')),
    ([, , , , , to]): Steps | null => (to.t === 'target' || to.t === 'it' || to.t === 'self' ? [{ op: 'redirect', to }] : null)),
);

/** "You gain life equal to the damage prevented this way", "you gain 1 life for each 1 damage prevented this way": said of the shield just made, and gained as it prevents (CR 615.5). */
export const lifeForPrevented: P<unknown> = alt<P<unknown>[]>(lit('you gain life equal to the damage prevented this way'), seq(lit('you gain 1 life'), ONE_EACH));
type After = NonNullable<Prevent['after']>;
/** "Damage from a black or red source". */
const ofSource: P<ObjectFilter> = map(seq(lit('from a'), many(colorWord, word('or'), 1), word('source')), ([, colors]) => ({ colors }));
/**
 * "If damage is prevented this way, ~ deals that much damage to that source's controller", "If damage from a red source is
 * prevented this way, you gain that much life", "For each 1 damage prevented this way, put a +1/+1 counter on that creature".
 */
export const whatFollows: P<After> = alt<P<After>[]>(
  map(lifeForPrevented, () => ({ life: true as const })),
  // ("Whenever damage from a red source is prevented this way" would be a triggered ability, CR 615.13.)
  map(seq(word('if'), word('damage'), opt(ofSource), lit('is prevented this way'), punct(','), alt<P<Pick<Extract<After, { life: true }>, 'life'> | { strikes: 'sourceController' | Ref }>[]>(
    map(lit('you gain that much life'), () => ({ life: true as const })),
    map(seq(lit('~ deals that much damage to'), alt(map(lit("(that|the) source's controller"), () => 'sourceController' as const), target)), ([, strikes]) => ({ strikes })),
  )), ([, , from, , , does]): After => ({ ...does, ...(from ? { from } : {}) })),
  map(seq(ONE_EACH, opt(punct(',')), lit('put a'), counterKind, lit('counter on that creature')), ([, , , counters]) => ({ counters, eachPrevented: true as const })),
);
export const shieldGives = (last: StepIR | undefined, after: After): boolean => {
  if (last?.op !== 'prevent' || last.after || last.told || last.avenge || (last.side === 'by' && !('life' in after))) return false;
  // Dealt back by a shield that never runs out, two of them could answer each other without end.
  if ('strikes' in after && last.n === undefined && !last.nextTime) return false;
  if ('strikes' in after && after.strikes !== 'sourceController' && !(after.strikes.t === 'target' && after.strikes.req.max === 1 && after.strikes.req.min === 1)) return false;
  // "That creature": the one creature the shield is over.
  if ('counters' in after && !(last.what?.t === 'target' && last.what.req.what === 'object' && last.what.req.max === 1 && !last.player)) return false;
  last.after = after;
  return true;
};

/** "When damage is prevented this way, ...": each time the shield of the sentence before prevents damage (CR 615.13, 603.7). */
export const whenPrevented: P<unknown> = seq(word('when', 'whenever'), lit('damage is prevented this way'), opt(punct(',')));

/** The delayed trigger for a shield just made, or null when the instruction before made none. */
export function shieldTrigger(last: StepIR | undefined, body: { steps: StepIR[] }): StepIR | null {
  if (!last || last.op !== 'prevent') return null;
  // One that stops everything says what it stopped only when marked so, and only over players.
  if (last.n === undefined) {
    if (!last.player || last.what || last.sources) return null;
    last.told = true;
  }
  return { op: 'delayed', when: { ev: 'prevented' }, body, watch: 'shield', dur: 'untilEOT' };
}

/** "When it regenerates this way, ..." (CR 701.19a, 603.7c): said of the one shield the sentence before made. */
export const whenRegenerated: P<unknown> = seq(word('when'), alt(word('it', '~'), lit('that creature')), lit('regenerates this way'), opt(punct(',')));
export function regeneratedTrigger(last: StepIR | undefined, body: { steps: StepIR[] }): StepIR | null {
  if (last?.op !== 'regenerate' || last.cant || !(last.what.t === 'self' || last.what.t === 'it' || (last.what.t === 'target' && last.what.req.max === 1))) return null;
  last.told = true;
  return { op: 'delayed', when: { ev: 'regenerates' }, body, watch: 'shield', dur: 'untilEOT' };
}

/** "one or more creatures an opponent controls attack you": once for each such attack on you (CR 508.1, 603.2c), as "an opponent attacks you". */
const attackYouWords: P<TriggerIR> = map(
  seq(lit('one or more creatures'), alt(lit('an opponent controls'), lit('your opponents control')), word('attack', 'attacks'), word('you')),
  (): TriggerIR => ({ ev: 'attacks', whose: 'opponent', oneOrMore: true, filter: { types: ['creature'], controller: 'opponent' }, defender: 'you' }),
);
const OF_THE_GROUP: ReadonlySet<string> = new Set(['it', 'its', "it's", 'itself', 'them', 'those', 'they']);
/**
 * Not read when the effect speaks of "them" or "it" with no target said before: that would be the
 * attackers, of which the engine knows one only (as triggerEvents.ts holds for every group event).
 */
export const attackYou: P<TriggerIR> = (t, i, c) => {
  const r = attackYouWords(t, i, c);
  if (!r) return null;
  let targeted = false;
  for (const tk of t.slice(r.i)) {
    if (tk.k !== 'word') continue;
    if (tk.w === 'target') targeted = true;
    else if (OF_THE_GROUP.has(tk.w) && !targeted) return null;
  }
  return r;
};
