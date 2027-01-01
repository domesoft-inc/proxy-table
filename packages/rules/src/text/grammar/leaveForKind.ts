// Leave to cast or play for a while (CR 601.2a, 611.2) that is said of a kind of spell or of so many cards rather than of
// the very cards: "you may cast a creature spell from your graveyard this turn", "until end of turn, you may cast an
// instant or sorcery spell from among them", "you may play one of those cards this turn".
import type { ObjectFilter, PlayerRuleIR, RuleModIR, StepIR } from '../../ir.js';
import { kindRider, manyKinds, oneKind, sameZone } from './castFromMore.js';
import { duration } from './duration.js';
import { filterPhrase, sortFilter } from './filter.js';
import type { P } from './kit.js';
import { alt, lit, map, number, opt, punct, seq, word } from './kit.js';

type Leave = Extract<RuleModIR, { k: 'castFrom' }>;
export interface Narrow { only?: ObjectFilter; uses?: number }

/** What can be asked of a card about to be cast from its own values (castWays.ts fits). */
const TOLD = new Set(['types', 'subtypes', 'allTypes', 'allSubtypes', 'supertypes', 'colors', 'colorless', 'colorCount', 'not', 'keyword', 'power', 'toughness', 'manaValue']);
const told = (f: ObjectFilter): boolean => Object.entries(f).every(([k, v]) => v === undefined || (TOLD.has(k) && (!Array.isArray(v) || typeof v[1] !== 'object'))) && (f.not === undefined || told(f.not));

/** "Red spells", "a creature spell": what the leave is narrowed to; {} for "spells". */
const kind: P<Narrow> = alt<P<Narrow>[]>(
  map(seq(word('a', 'an'), filterPhrase), ([, f]) => (f.plural ? null : narrowed(f.f, 1))),
  map(filterPhrase, (f) => (f.plural ? narrowed(f.f) : null)),
);
function narrowed(f: ObjectFilter, uses?: number): Narrow | null {
  const { zone, ...rest } = f;
  if (zone !== 'stack' || !told(rest)) return null;
  return { ...(Object.keys(rest).length > 0 ? { only: sortFilter(rest) } : {}), ...(uses === undefined ? {} : { uses }) };
}
/** "Cast red spells from among" those: before what names the cards. */
export const castAmong: P<Narrow> = map(seq(word('cast'), kind, lit('from among')), ([, k]) => k);
/** "One of" those cards, "up to two of" them. */
export const soMany: P<Narrow> = map(alt(map(lit('one of'), () => 1), map(seq(lit('up to'), number, word('of')), ([, n]) => n)), (n) => (n > 0 ? { uses: n } : null));

const ENDS: ReadonlySet<string> = new Set(['untilEOT', 'untilYourNextTurn', 'untilEndOfYourNextTurn', 'untilYourNextEndStep']);
const yard = alt(manyKinds, oneKind);
/** From one's own graveyard, whatever is there then: a rule for that long, good for one spell when it says "a". */
const fromYard: P<StepIR[]> = map(alt(
  map(seq(duration, opt(punct(',')), lit('you may'), yard, opt(kindRider)), ([dur, , , kinds, more]) => ({ dur, kinds, more })),
  map(seq(lit('you may'), yard, duration, opt(kindRider)), ([, kinds, dur, more]) => ({ dur, kinds, more })),
), ({ dur, kinds, more }): StepIR[] | null => {
  if (!ENDS.has(dur)) return null;
  const read = sameZone(kinds.whats, { ...(more ?? {}), ...(kinds.one ? { oncePerTurn: true as const } : {}) });
  const rules = (read?.mods ?? []).flatMap((m) => ('rule' in m && m.rule.k === 'castFrom' && m.rule.zone === 'graveyard' ? [m.rule as Leave] : []));
  return rules.length === 0 || !rules.every((r) => told(r.cards)) ? null : rules.map((r) => ({ op: 'playerRule', who: 'you', rule: r as PlayerRuleIR, dur }));
});

const unpaid = lit('without paying (its|their) mana (cost|costs)');
/** "Until end of turn, you may cast a creature spell from among cards exiled with ~ without paying its mana cost" (CR 607.2a). */
const fromExiled: P<StepIR[]> = map(alt(
  map(seq(duration, opt(punct(',')), lit('you may'), castAmong, lit('cards exiled with ~'), opt(unpaid)), ([dur, , , k, , free]) => ({ dur, k, free })),
  // "You may play cards you own exiled with ~": whoever's cards it has exiled besides (CR 108.3).
  map(seq(duration, opt(punct(',')), lit('you may play cards you own exiled with ~')), ([dur]) => ({ dur, k: { play: true as const, only: { owner: 'you' as const } }, free: undefined })),
  map(seq(lit('you may'), castAmong, lit('cards exiled with ~'), duration, opt(unpaid)), ([, k, , dur, free]) => ({ dur, k, free })),
), ({ dur, k, free }): StepIR[] | null => (dur !== 'untilEOT' ? null
  : [{ op: 'mayCast', what: { t: 'linked', key: 'exiled', all: true }, dur, ...k, ...(free ? { free: true as const } : {}) }]));

export const leaveForKind: P<StepIR[]> = alt(fromYard, fromExiled);
