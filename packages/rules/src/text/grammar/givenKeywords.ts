// Keywords given to what is not on the battlefield (CR 611.3a, 611.2c), as cards write them:
//  - "Instant and sorcery spells you cast have storm", "The first creature spell you cast each turn has
//    demonstrate", "The next spell you cast this turn has cascade": the spell on the stack has it
//    (spellKeywords.ts);
//  - "Each creature card in your graveyard has unearth {2}{B}", "Each land card in your hand has cycling
//    {R}", also with "Its encore cost is equal to its mana cost": the card has it where it is;
//  - "Target creature card in your graveyard gains embalm until end of turn. The embalm cost is equal
//    to its mana cost."
// Only keywords whose work reads what the object has now, never what is printed on the card.
import type { AbilityIR, CostPart, KeywordId, OwnCost, RuleModIR, StaticIR, StepIR } from '../../ir.js';
import { GIVEN_WAYS, YARD_WAYS, keywordAbility } from '../../ir.js';
import { asLongAs, whileFirst } from './condition.js';
import type { ConditionIR } from '../../ir.js';
import { cost } from './cost.js';
import { duration } from './duration.js';
import { filterPhrase, sortFilter } from './filter.js';
import { keywordRead, type KeywordRead } from './keyword.js';
import type { P } from './kit.js';
import { ahead, alt, end, lazy, lit, map, number, opt, punct, seq, tok, word } from './kit.js';
import { objectRef } from './target.js';
import { withoutZone } from './otherPlayers.js';

interface StaticRead { mods: StaticIR[]; cond?: ConditionIR }
interface Given { ability: AbilityIR; own?: OwnCost }

/** What a spell may be given: read off the spell on the stack as it is paid for, cast or resolves. */
const OF_SPELLS: readonly KeywordId[] = ['storm', 'cascade', 'gravestorm', 'demonstrate', 'rebound', 'conspire', 'casualty', 'ripple', 'replicate', 'splitSecond', 'convoke', 'improvise', 'delve', ...GIVEN_WAYS];
/** What a card may be given in a hand, and in a graveyard. */
const IN_HAND: readonly KeywordId[] = ['cycling', 'miracle', 'warp', 'foretell'];
const IN_YARD: readonly KeywordId[] = ['unearth', 'encore', 'embalm', 'eternalize', 'dredge', ...YARD_WAYS];

const whole = (k: KeywordRead): AbilityIR | null => {
  const { kw, ...rest } = k;
  return rest.cost?.parts.some((p) => p.k === 'unread') ? null : keywordAbility(kw, rest);
};
/** A keyword with all it needs said ("unearth {2}"), or "encore {X}, where X is its mana value". */
const said = (allowed: readonly KeywordId[]): P<Given> => alt<P<Given>[]>(
  map(seq(word('encore', 'unearth', 'embalm'), lit('{X}'), punct(','), lit('where X is its mana value')), ([kw]) =>
    (allowed.includes(kw as KeywordId) ? { ability: keywordAbility(kw as KeywordId, { cost: { parts: [] } }), own: { value: true as const } } : null)),
  map(lazy(() => keywordRead), (k) => {
    const ability = allowed.includes(k.kw) && !JSON.stringify(k.cost ?? {}).includes('"kind":"x"') ? whole(k) : null;
    return ability ? { ability } : null;
  }),
);

/** The keywords whose cost another sentence says, by their word. */
const OWN: Readonly<Record<string, KeywordId>> = { encore: 'encore', embalm: 'embalm', eternalize: 'eternalize', unearth: 'unearth', escape: 'escape', flashback: 'flashback', mayhem: 'mayhem', harmonize: 'harmonize', miracle: 'miracle', replicate: 'replicate', blitz: 'blitz', emerge: 'emerge', foretell: 'foretell' };
const ownWord = word(...Object.keys(OWN), 'scavenge');
const reduced: P<number> = map(seq(alt(lit('reduced by'), word('minus')), cost), ([, c]) => (c.parts.length === 0 && c.mana?.length === 1 && c.mana[0]?.kind === 'generic' ? c.mana[0].n : null));
/** "Exile three other cards from your graveyard", on top of the mana cost. */
const others: P<CostPart[]> = map(cost, (c) => (c.mana === undefined && !c.tap && !c.untap && c.parts.length > 0 && !c.parts.some((p) => p.k === 'unread') ? c.parts : null));
/** ". Its encore cost is equal to its mana cost", with what comes off it or on top of it. */
const ownCost: P<{ of: string; own: OwnCost }> = map(seq(punct('.'), word('its', 'the', 'their'), ownWord, lit('cost is equal to'), alt(word('its', 'their'), lit("that card's"), lit("the card's"), lit("that spell's")), lit('mana cost'), opt(alt(
  map(reduced, (less): OwnCost => ({ less })), map(seq(word('plus'), others), ([, plus]): OwnCost => ({ plus }))))), ([, , of, , , , more]) => ({ of, own: more ?? {} }));

/** Scavenge written out (CR 702.97a), for a mana cost that takes the place of {0} (spellKeywords.ts). */
const SCAVENGE = "{0}, Exile ~ from your graveyard: Put a number of +1/+1 counters equal to ~'s power on target creature. Activate only as a sorcery.";
/** The keyword with the cost the sentence after it gives. The ways to cast a card from a graveyard keep it on the ability itself (castWays.ts), which is asked of every half of a card. */
function owned(kw: string, own: OwnCost, allowed: readonly KeywordId[], c: { compileQuoted: (text: string) => AbilityIR[] }): Given | null {
  if (kw === 'scavenge') {
    const [ability, ...more] = allowed === IN_YARD ? c.compileQuoted(SCAVENGE) : [];
    return ability?.kind === 'activated' && ability.conf === 'understood' && more.length === 0 ? { ability, own } : null;
  }
  const id = OWN[kw] as KeywordId;
  if (!allowed.includes(id)) return null;
  if ((YARD_WAYS as readonly KeywordId[]).includes(id)) return own.less !== undefined ? null : { ability: keywordAbility(id, { ownManaCost: true, ...(own.plus ? { cost: { parts: own.plus } } : {}) }) };
  return { ability: keywordAbility(id, { cost: { parts: [] } }), own };
}
/** "has encore. Its encore cost is equal to its mana cost", after "has". */
const byItsCost = (allowed: readonly KeywordId[]): P<Given> => (t, i, c) => {
  const r = seq(ownWord, ownCost)(t, i, c);
  if (!r || r.v[0] !== r.v[1].of) return null;
  const v = owned(r.v[0], r.v[1].own, allowed, c);
  return v && { v, i: r.i };
};

const given = (g: Given): Pick<Extract<RuleModIR, { k: 'spellsHave' }>, 'ability' | 'own'> => ({ ability: g.ability, ...(g.own ? { own: g.own } : {}) });
const ofSpells: P<Given> = alt(byItsCost(OF_SPELLS), said(OF_SPELLS));
const has = lit('(has|have)');
const over = ahead(alt(punct('.'), end));

/** "Spells you cast", "each instant and sorcery spell you cast", "the first creature spell you cast each turn"; from where, when that is said. */
const spellsCast: P<Omit<Extract<RuleModIR, { k: 'spellsHave' }>, 'k' | 'ability' | 'own'>> = alt(
  map(seq(lit('the first'), filterPhrase, lit('you cast'), alt(map(lit('from exile'), () => 'exile' as const), map(lit('from anywhere other than your hand'), () => 'notHand' as const)), lit('each turn')), ([, f, , from]) =>
    (f.plural || f.f.zone !== 'stack' || f.f.controller !== undefined ? null : { spells: withoutZone(f.f), from, nth: 1 })),
  map(seq(lit('the first'), filterPhrase, lit('you cast each turn that mana from a treasure was spent to cast')), ([, f]) =>
    (f.plural || f.f.zone !== 'stack' || f.f.controller !== undefined ? null : { spells: withoutZone(f.f), manaFrom: 'Treasure' as const, nth: 1 })),
  map(seq(word('each'), filterPhrase, lit("you cast that's exactly"), number, word('colors')), ([, f, , n]) => (f.plural || f.f.zone !== 'stack' || f.f.controller !== undefined || f.f.colorCount !== undefined ? null : { spells: withoutZone({ ...f.f, colorCount: ['=', n] }) })),
  map(seq(lit('the first'), filterPhrase, lit('you cast each turn')), ([, f]) => (f.plural || f.f.zone !== 'stack' || f.f.controller !== undefined ? null : { spells: withoutZone(f.f), nth: 1 })),
  map(lit('commander spells you cast'), () => ({ spells: { commander: true as const } })),
  map(seq(opt(word('each')), filterPhrase, lit('you cast'), opt(alt(map(lit('from your hand'), () => 'hand' as const), map(lit('from exile'), () => 'exile' as const))), opt(seq(lit('with mana value'), number, lit('or greater')))), ([each, f, , from, mv]) =>
    (f.plural === (each !== undefined) || f.f.zone !== 'stack' || f.f.controller !== undefined || (mv !== undefined && f.f.manaValue !== undefined) ? null
      : { spells: sortFilter({ ...withoutZone(f.f), ...(mv !== undefined ? { manaValue: ['>=', mv[1]] as ['>=', number] } : {}) }), ...(from !== undefined ? { from } : {}) })),
  // "Instant and sorcery spells you control have rebound".
  map(filterPhrase, (f) => { const { controller, ...rest } = f.f; return f.plural && rest.zone === 'stack' && controller === 'you' ? { spells: withoutZone(rest) } : null; }),
);

/** "Slivercycling {3}" (CR 702.29e), of the kind the sentence has named. */
const kindCycling: P<Given & { kind: string }> = map(seq(tok((tk) => (tk.k === 'word' && /.cycling$/.test(tk.w) ? tk.w.slice(0, -'cycling'.length) : null)), cost), ([kind, c]) =>
  (c.parts.length > 0 ? null : { kind, ability: keywordAbility('cycling', { cost: c, arg: kind }) }));

export const givenStatics: P<StaticRead>[] = [
  // "Each Sliver card in each player's hand has slivercycling {3}".
  map(seq(opt(word('each')), filterPhrase, lit("in each player's hand"), has, alt(said(IN_HAND), kindCycling), over), ([each, f, , , g]): StaticRead | null =>
    (f.plural === (each !== undefined) || f.f.zone !== undefined || f.f.controller !== undefined || ('kind' in g && g.kind !== f.f.subtypes?.[0]?.toLowerCase()) ? null : { mods: [{ rule: { k: 'cardsHave', zone: 'hand', cards: withoutZone(f.f), ...given(g), everyone: true } }] })),
  // "Each Vampire creature card you own that isn't on the battlefield has madness. The madness cost is equal to its mana cost" (CR 702.35a): discarded from a hand, cast from exile.
  map(seq(word('each'), filterPhrase, lit("you own that isn't on the battlefield has madness"), punct('.'), lit('(the|its) madness cost is equal to its mana cost')), ([, f]): StaticRead | null => {
    const madness = { ability: keywordAbility('madness', { cost: { parts: [] } }), own: {} };
    return f.plural || f.f.zone !== undefined || f.f.controller !== undefined ? null
      : { mods: (['hand', 'exile'] as const).map((zone): StaticIR => ({ rule: { k: 'cardsHave', zone, cards: withoutZone(f.f), ...given(madness) } })) };
  }),
  // "The first spell you cast during each of your turns with mana value 2 or greater has cascade": the same as "during your turn, the first such spell you cast each turn".
  map(seq(lit('the first'), filterPhrase, lit('you cast during each of your turns'), opt(seq(lit('with mana value'), number, lit('or greater'))), has, ofSpells, over), ([, f, , mv, , g]): StaticRead | null =>
    (f.plural || f.f.zone !== 'stack' || f.f.controller !== undefined || (mv !== undefined && f.f.manaValue !== undefined) ? null
      : { mods: [{ rule: { k: 'spellsHave', spells: sortFilter({ ...withoutZone(f.f), ...(mv !== undefined ? { manaValue: ['>=', mv[1]] as ['>=', number] } : {}) }), nth: 1, ...given(g) } }], cond: { c: 'yourTurn' } })),
  // "Each spell you cast has split second if mana from an artifact was spent to cast it" (CR 106.4, 601.2h, 702.61).
  map(seq(spellsCast, has, ofSpells, lit('if mana from an artifact was spent to cast (it|them)'), over), ([s, , g]): StaticRead | null =>
    (s.nth !== undefined || s.manaFrom !== undefined ? null : { mods: [{ rule: { k: 'spellsHave', ...s, manaFrom: 'artifact', ...given(g) } }] })),
  map(seq(opt(lazy(() => whileFirst)), spellsCast, has, ofSpells, opt(lazy(() => asLongAs)), over), ([first, s, , g, last]) => {
    const cond = first ?? last;
    return first && last ? null : ({ mods: [{ rule: { k: 'spellsHave', ...s, ...given(g) } }], ...(cond ? { cond } : {}) });
  }),
  map(seq(opt(lazy(() => whileFirst)), opt(word('each')), filterPhrase, has, alt(byItsCost(IN_YARD), said(IN_YARD), byItsCost(IN_HAND), said(IN_HAND)), over), ([cond, each, f, , g]): StaticRead | null => {
    const { zone, controller, ...cards } = f.f;
    if (f.plural === (each !== undefined) || controller !== 'you' || (zone !== 'hand' && zone !== 'graveyard')) return null;
    // (Which of the two lists read it is not known here: the zone decides.)
    const fits = g.ability.kind === 'activated' ? zone === 'graveyard' : g.ability.kind === 'keyword' && (zone === 'hand' ? IN_HAND : IN_YARD).includes(g.ability.kw);
    return fits ? { mods: [{ rule: { k: 'cardsHave', zone, cards: sortFilter(cards), ...given(g) } }], ...(cond ? { cond } : {}) } : null;
  }),
];

/** "The next instant or sorcery spell you cast this turn has storm": counted from the spells cast before it (effects/gameEnd.ts). */
export const nextSpellHas: P<StepIR[]> = map(seq(lit('the next'), filterPhrase, alt(map(lit('you cast this turn (has|gains)'), () => 'you' as const), map(lit('that player casts this turn (has|gains)'), () => 'thatPlayer' as const)), ofSpells), ([, f, who, g]) =>
  (f.plural || f.f.zone !== 'stack' || f.f.controller !== undefined ? null : [{ op: 'playerRule', who, rule: { k: 'spellsHave', spells: withoutZone(f.f), next: true, ...given(g) }, dur: 'untilEOT' }]));

/** "The next noncreature spell you cast this turn has affinity for artifacts" (CR 702.41a): it costs {1} less for each. */
export const nextAffinity: P<StepIR[]> = map(seq(lit('the next'), filterPhrase, lit('you cast this turn has affinity for'), filterPhrase), ([, f, , per]) =>
  (f.plural || f.f.zone !== 'stack' || f.f.controller !== undefined || !per.plural || (per.f.zone !== undefined && per.f.zone !== 'battlefield') || per.f.controller !== undefined ? null
    : [{ op: 'playerRule', who: 'you', rule: { k: 'costChange', spells: withoutZone(f.f), who: 'you', delta: [{ kind: 'generic', n: 1 }], reduce: true, per: { count: sortFilter({ ...per.f, zone: 'battlefield', controller: 'you' }) }, next: true }, dur: 'untilEOT' }]));

/** "Target creature card in your graveyard gains embalm until end of turn. The embalm cost is equal to its mana cost": two sentences. */
const yardOnly = (what: Extract<StepIR, { op: 'grant' }>['what']): boolean => (what.t === 'each' ? what.filter.zone === 'graveyard' : what.t === 'target' && what.req.or === undefined && what.req.filter?.zone === 'graveyard');
const granting = (what: Extract<StepIR, { op: 'grant' }>['what'], g: Given, dur: Extract<StepIR, { op: 'grant' }>['dur']): StepIR[] | null =>
  // (What comes off the cost, or stands in for it, only a rule says; a written-out ability has its cost already.)
  (yardOnly(what) && g.ability.kind === 'keyword' && g.own?.less === undefined && !g.own?.value ? [{ op: 'grant', what, abilities: [g.own ? { ...g.ability, ownManaCost: true, ...(g.own.plus ? { cost: { parts: g.own.plus } } : {}) } : g.ability], dur }] : null);
export const gainsByItsCost: P<StepIR[]> = (t, i, c) => {
  const r = seq(objectRef, word('gain', 'gains'), ownWord, duration, ownCost)(t, i, c);
  if (!r) return null;
  const [what, , kw, dur, { of, own }] = r.v;
  const g = kw === of && kw !== 'scavenge' ? owned(kw, own, IN_YARD, c) : null;
  const v = g && granting(what, g, dur as Extract<StepIR, { op: 'grant' }>['dur']);
  return v && { v, i: r.i };
};
export const gainsInYard: P<StepIR[]> = map(seq(objectRef, word('gain', 'gains'), said(IN_YARD), duration), ([what, , g, dur]) => granting(what, g, dur as Extract<StepIR, { op: 'grant' }>['dur']));
