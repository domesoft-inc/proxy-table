// Permissions to cast or play from a graveyard, exile or the top of a library (castWays.ts), beyond the plain
// ones of casts.ts: with a cost on top, good for one a turn, lands of a kind and spells of a kind together, and
// what becomes of a spell cast this way ("exile it instead", "enters with a finality counter on it").
// Every part is read or the line is not.
import type { ConditionIR, CostIR, ObjectFilter, RuleModIR, StaticIR } from '../../ir.js';
import type { Token } from '../lexer.js';
import { condition, whileFirst } from './condition.js';
import { cost } from './cost.js';
import { subtype } from './vocab.js';
import { counterKind } from './counterWords.js';
import { filterPhrase, sortFilter } from './filter.js';
import type { P } from './kit.js';
import { alt, lazy, lit, longest, map, number, opt, punct, seq, word } from './kit.js';

type CastFrom = Extract<RuleModIR, { k: 'castFrom' }>;
interface Read { mods: StaticIR[]; cond?: ConditionIR; zone?: 'graveyard' | 'exile' }
type Zone = 'graveyard' | 'library';
/** What may be cast or played, and from where when the description took the zone with it. */
interface What { cards: ObjectFilter; play?: true; zone?: Zone; anyYard?: true }

const LAND_TYPES: readonly string[] = ['Plains', 'Island', 'Swamp', 'Mountain', 'Forest', 'Desert', 'Gate', 'Cave', 'Town', 'Sphere', 'Locus'];
const GERUNDS: Readonly<Record<string, string>> = { sacrificing: 'sacrifice', exiling: 'exile', discarding: 'discard', tapping: 'tap', returning: 'return', removing: 'remove' };
/** "Paying {3}{R} and exiling four other cards from your graveyard": the costs named, as a cost is written (CR 118.8, 118.9). */
const byCost: P<CostIR> = (t, i, c) => {
  const said: Token[] = [...t];
  let k = i;
  for (; k < t.length; k++) {
    const tk = t[k] as Token;
    if (tk.k !== 'word') continue;
    if (tk.w === 'in' || tk.w === 'rather') break;
    const next = t[k + 1];
    // "Paying {B}{B}": the mana alone is the cost; "paying 3 life" keeps its verb.
    const verb = tk.w === 'paying' ? 'pay' : GERUNDS[tk.w];
    if (verb === undefined) continue;
    if (tk.w === 'paying' && next?.k === 'sym' && k !== i) return null;
    said[k] = { ...tk, w: verb, raw: verb };
  }
  const first = t[i];
  if (first?.k !== 'word' || (first.w !== 'paying' && GERUNDS[first.w] === undefined)) return null;
  const from = first.w === 'paying' && t[i + 1]?.k === 'sym' ? i + 1 : i;
  // The mana and what comes with it are two parts of one cost: "{3}{R} and exile ..." is written "{3}{R}, exile ...".
  const r = cost(said, from, c);
  return r && r.i === k && r.v.parts.every((p) => p.k !== 'unread') ? r : null;
};

/** The spells or cards of a description, and the graveyard it may have named itself. */
function whatOf(f: ObjectFilter, playing: boolean): What | null {
  const { zone, controller, ...rest } = f;
  if (zone === 'graveyard' ? controller !== 'you' : controller !== undefined) return null;
  const cards = sortFilter(rest);
  const land = (rest.types ?? []).includes('land') || (rest.subtypes !== undefined && rest.subtypes.length > 0 && rest.subtypes.every((s) => LAND_TYPES.includes(s)));
  if (playing ? zone === 'stack' || !land : zone !== 'stack' && zone !== 'graveyard') return null;
  return { cards, ...(playing ? { play: true as const } : {}), ...(zone === 'graveyard' ? { zone } : {}) };
}
const castList: P<What> = map(filterPhrase, (f) => (f.plural ? whatOf(f.f, false) : null));
const landList: P<What> = map(filterPhrase, (f) => (f.plural ? whatOf(f.f, true) : null));
const everyCard: P<What> = alt<P<What>[]>(map(lit('cards from your graveyard'), () => ({ cards: {}, play: true as const, zone: 'graveyard' as const })), map(word('cards'), () => ({ cards: {}, play: true as const })));

/** "Cast Insect spells", "play Forests", "play lands and cast Insect spells", "cast Spider spells and noncreature spells". */
const many: P<What[]> = alt<P<What[]>[]>(
  // "Cast instant and sorcery spells from any graveyard": whoever owns them (CR 601.2a, 404.2).
  map(seq(word('cast'), castList, lit('from any graveyard')), ([, w]) => (w.zone !== undefined || w.play ? null : [{ ...w, zone: 'graveyard' as const, anyYard: true as const }])),
  map(seq(word('play'), landList, word('and'), word('cast'), castList), ([, l, , , s]) => [l, s]),
  map(seq(word('cast'), castList, word('and'), castList), ([, a, , b]) => [a, b]),
  map(seq(word('cast'), castList), ([, s]) => [s]),
  map(seq(word('play'), alt(everyCard, landList)), ([, l]) => [l]),
);
const single: P<What[]> = map(seq(word('cast'), word('a', 'an'), filterPhrase), ([, , f]) => {
  const w = f.plural ? null : whatOf(f.f, false);
  return w === null ? null : [w];
});

/** What becomes of a spell cast this way (CR 614.1a, 614.1c). */
export const rider: P<Pick<CastFrom, 'after' | 'enterWith'>> = alt<P<Pick<CastFrom, 'after' | 'enterWith'>>[]>(
  map(seq(punct('.'), alt(lit('if a spell cast this way would be put into (your|a) graveyard'), seq(lit('if you cast'), alt(lit('a spell'), lit('it'), lit('~')), lit('this way and it would be put into your graveyard'))), punct(','), lit('exile it instead')),
    () => ({ after: 'exile' as const })),
  map(seq(punct('.'), alt(lit('if you do'), seq(lit('if you cast'), alt(lit('a spell'), lit('it'), lit('~')), lit('this way'))), punct(','),
    alt<P<unknown>[]>(word('it'), lit('~'), lit('that artifact creature'), lit('that (artifact|creature|permanent)')), lit('enters with'), alt(map(word('a', 'an'), () => 1), number), counterKind, word('counter', 'counters'), lit('on it'), opt(seq(lit('and is a'), subtype, lit('in addition to its other types')))),
  ([, , , , , n, kind, , , also]) => ({ enterWith: { kind, n, ...(also ? { also: [also[1].subtype] } : {}) } })),
);
export const onTop: P<CostIR> = map(seq(word('by'), byCost, lit('in addition to'), opt(word('paying')), alt(lit('its other costs'), lit('their other costs'))), ([, c]) => (c.mana || c.tap || c.untap ? null : c));

export const HOW_OFTEN: P<Pick<CastFrom, 'oncePerTurn' | 'yourTurn'>> = map(seq(alt(map(lit('once during each of your turns'), () => true), map(lit('once each turn'), () => false)), opt(punct(','))),
  ([yours]) => ({ oncePerTurn: true as const, ...(yours ? { yourTurn: true as const } : {}) }));
/** The same for a leave of a while (leaveForKind.ts). */
export const manyKinds: P<{ whats: What[]; one?: true }> = map(many, (whats) => ({ whats }));
export const oneKind: P<{ whats: What[]; one?: true }> = map(single, (whats) => ({ whats, one: true as const }));
export { rider as kindRider };
export const sameZone = (whats: What[], more: Partial<CastFrom>): Read | null => build(whats, false, more);

const TOP = lit('from the top of your library');

const build = (whats: What[], top: boolean, more: Partial<CastFrom>, cond?: ConditionIR): Read | null => {
  // The zone is said once, at the end, of everything named before it.
  const last = whats[whats.length - 1] as What;
  const zone: Zone | undefined = top ? 'library' : last.zone;
  if (zone === undefined || (top && whats.some((w) => w.zone !== undefined)) || whats.slice(0, -1).some((w) => w.zone !== undefined)) return null;
  // One spell a turn by either of two permissions, or a rider said of the spells alone, is not told apart.
  if (whats.length > 1 && (more.oncePerTurn || more.extra || more.after || more.enterWith)) return null;
  // What becomes of a spell is said of spells: beside lands too it would need words of its own.
  if (whats.some((w) => w.play) && (more.extra || more.after || more.enterWith)) return null;
  return { mods: whats.map((w) => ({ rule: { k: 'castFrom' as const, zone, cards: w.cards, who: 'you' as const, ...(w.play ? { play: true as const } : {}), ...(w.anyYard ? { anyYard: true as const } : {}), ...more } })), ...(cond ? { cond } : {}) };
};

/** Permissions a permanent gives (CR 601.2a, 305.1, 611.3a). */
export const castFromMore: P<Read> = longest<P<Read>[]>(
  // "From your hand or the top of your library": one spell a turn, from whichever of the two (CR 118.9, 601.2a).
  map(seq(lit('once during each of your turns'), punct(','), lit('you may cast a'), alt(map(word('spell'), (): ObjectFilter => ({})), map(seq(word('creature', 'artifact', 'enchantment', 'instant', 'sorcery'), word('spell')), ([t]): ObjectFilter => ({ types: [t as 'creature'] }))), lit('from your hand or the top of your library without paying its mana cost')), ([, , , spells]) => {
    return { mods: [
      { rule: { k: 'altCostOf', who: 'you', spells, cost: { parts: [] }, once: true, ownTurn: true, from: ['hand'], shared: true } },
      { rule: { k: 'castFrom', zone: 'library', cards: spells, who: 'you', oncePerTurn: true, yourTurn: true, free: true, shared: true } },
    ] };
  }),
  map(seq(opt(lazy(() => whileFirst)), lit('you may'), many, opt(TOP), opt(onTop), opt(rider)), ([cond, , w, top, c, more]) =>
    build(w, top !== undefined, { ...(c ? { extra: c.parts } : {}), ...(more ?? {}) }, cond ?? undefined)),
  // "If you cast a spell this way, you may cast it as though it had flash" (CR 702.8a): those from there alone.
  map(seq(lit('you may'), many, TOP, punct('.'), lit('if you cast a spell this way'), punct(','), lit('you may cast it as though it had flash')), ([, w]) => {
    const r = w.some((x) => x.play) ? null : build(w, true, {});
    return r && { ...r, mods: [...r.mods, ...w.map((x) => ({ rule: { k: 'flashFor' as const, spells: x.cards, who: 'you' as const, from: 'library' as const } }))] };
  }),
  map(seq(HOW_OFTEN, lit('you may'), single, opt(TOP), opt(onTop), opt(rider)), ([often, , w, top, c, more]) =>
    build(w, top !== undefined, { ...often, ...(c ? { extra: c.parts } : {}), ...(more ?? {}) })),
  // "If you cast a spell this way, pay life equal to its mana value rather than pay its mana cost" (CR 118.9); a land is only played.
  map(seq(lit('you may play lands and cast spells from the top of your library'), punct('.'), lit('if you cast a spell this way'), punct(','), lit('pay life equal to its mana value rather than pay its mana cost')), () =>
    ({ mods: [{ rule: { k: 'castFrom', zone: 'library', cards: {}, who: 'you', play: true, payLife: true } }] })),
);

const thisCard = alt(lit('~'), lit('this card'), lit('this spell'));
const self = (zone: 'graveyard' | 'exile', more: Partial<CastFrom>, cond?: ConditionIR): Read =>
  ({ mods: [{ rule: { k: 'castFrom', zone, cards: { nameIsSelf: true }, who: 'you', ...more } }], zone, ...(cond ? { cond } : {}) });

/** What a card says of casting itself from its owner's graveyard or from exile (CR 113.6b, 113.6m). */
export const castSelfFrom: P<Read> = map(
  seq(opt(lazy(() => whileFirst)), lit('you may cast'), thisCard, alt(map(lit('from your graveyard'), () => 'graveyard' as const), map(lit('from exile'), () => 'exile' as const)),
    opt(alt<P<Partial<CastFrom>>[]>(
      map(onTop, (c) => ({ extra: c.parts })),
      map(seq(word('by'), byCost, lit('rather than paying its mana cost')), ([, c]) => (c.tap || c.untap ? null : { instead: c })))),
    opt(map(seq(alt(word('if'), lit('as long as')), lazy(() => condition)), ([, k]) => k)), opt(rider)),
  ([first, , , zone, c, then, more]) => (first && then ? null : self(zone, { ...(c ?? {}), ...(more ?? {}) }, first ?? then)));
