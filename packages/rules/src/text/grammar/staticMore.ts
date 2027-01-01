// A static change of power and toughness by an amount the game works out (CR 613.4c, 611.3a):
// "Enchanted creature gets +X/+X, where X is the greatest power among creature cards in your
// graveyard". static.ts lists it among the static abilities.
//
// Only amounts statics.ts can work out without running the layers are read (it counts from
// copiable values): anything else would be a static ability that silently does nothing.
import type { ObjectFilter, Quantity, StaticIR } from '../../ir.js';
import type { P } from './kit.js';
import { alt, lit, map, punct, seq, tok, word } from './kit.js';
import { whereX } from './quantity.js';
import { affected } from './static.js';
import type { StaticRead } from './static.js';

/** "+X/+X", "+X/+0", "-X/-X": 'X', '-X' or a number for each side; at least one X. */
const xChange: P<[string | number, string | number]> = tok((tk) => {
  if (tk.k !== 'pt') return null;
  const side = (s: string): string | number | null => (s === '+X' ? 'X' : s === '-X' ? '-X' : /^[+-]\d+$/.test(s) ? Number(s) + 0 : null);
  const p = side(tk.p);
  const t = side(tk.t);
  return p === null || t === null || (typeof p === 'number' && typeof t === 'number') ? null : [p, t];
});

/** The filter fields statics.ts judges from copiable values and the permanents themselves (statics.ts matchesPrinted); power and toughness there are the printed ones, so they are left out. */
const PRINTED: ReadonlySet<string> = new Set([
  'types', 'allTypes', 'subtypes', 'allSubtypes', 'supertypes', 'colors', 'colorless', 'controller', 'tapped', 'other', 'nameIsSelf', 'namedAsSelf', 'onSource', 'token', 'name',
  // baseEither: base values are set below the layer this counts for (CR 613.4).
  'keyword', 'zone', 'not', 'counters', 'damaged', 'colorCount', 'attached', 'attachedBy', 'attachedTo', 'anyOf', 'baseEither', 'owner', 'commander', 'xCost', 'faceDown', 'nameOfExiled',
]);
/** The traits statics.ts tells from copiable values. */
const SEEN_TRAITS: ReadonlySet<string> = new Set(['transformed', 'nameless', 'colorsAll', 'symbol', 'notYours', 'adventure']);
const printed = (f: ObjectFilter): boolean =>
  Object.keys(f).every((k) => PRINTED.has(k) || (k === 'trait' && Object.keys(f.trait ?? {}).every((x) => SEEN_TRAITS.has(x)))) && (f.not === undefined || printed(f.not)) && (f.anyOf ?? []).every(printed) && f.controller !== 'defendingPlayer';

/** How many cards somebody has in hand is known to all (CR 402.3); how many of a kind is not, and a size would tell. */
const handSize = (f: ObjectFilter): boolean => f.zone === 'hand' && Object.keys(f).every((k) => k === 'zone' || k === 'controller');

/** Whether statics.ts works the amount out by itself (statics.ts quantityPrinted). */
export function staticAmount(q: Quantity): boolean {
  if (typeof q === 'number') return true;
  // The cards used to craft it (linked.ts linkedValues), whatever is asked of them.
  const of = 'colorsAmong' in q ? q.colorsAmong : 'total' in q && !q.also && q.total !== 'counters' ? q.of : undefined;
  if (of?.linkedTo === 'crafted' || (of?.linkedTo === 'exiled' && 'total' in q)) return Object.keys(of).every((k) => k === 'linkedTo' || k === 'zone' || k === 'types' || k === 'subtypes');
  if ('count' in q && q.count.linkedTo === 'exiled') return q.of === undefined && Object.keys(q.count).every((k) => k === 'linkedTo' || k === 'zone' || k === 'types' || k === 'subtypes');
  // Cards in exile are open to all but those face down, and those have no owner's word to count by (CR 406.3).
  if ('count' in q && q.count.zone === 'exile') return q.of === undefined && Object.keys(q.count).every((k) => k === 'zone' || (k === 'not' && JSON.stringify(q.count.not) === '{"owner":"you"}')) || (q.of === undefined && q.count.controller === 'you' && printed(q.count));
  if ('countersAmong' in q) return printed(q.countersAmong);
  // "For each graveyard with seven or more cards in it": how many cards lie there is open to all (CR 404.2).
  if ('playersWho' in q) { const w = q.playersWho; return w.c === 'compare' && typeof w.b === 'number' && typeof w.a === 'object' && 'cards' in w.a && w.a.cards === 'graveyard'; }
  // Of one player only when it is the one chosen for the source (chosen.ts); nothing else can be told without the stack.
  if ('count' in q && q.of !== undefined && !(((q.of.t === 'player' && q.of.p === 'chosenPlayer') || q.of.t === 'enchanted') && !q.counters)) return false;
  if ('count' in q) return (q.count.zone === undefined || q.count.zone === 'battlefield' || q.count.zone === 'graveyard' || handSize(q.count)) && printed(q.count);
  if ('colorsAmong' in q) return !q.cast && (q.colorsAmong.zone === undefined || q.colorsAmong.zone === 'battlefield') && printed(q.colorsAmong);
  if ('kindsAmong' in q) return q.kind !== 'power' && printed(q.kindsAmong);
  if ('party' in q || ('yours' in q && (q.yours === 'speed' || q.yours === 'dungeons'))) return true;
  if ('playerCounters' in q || 'commandersValue' in q) return true;
  if ('devotion' in q || 'commanderCasts' in q || 'players' in q && q.players === 'opponents') return true;
  if ('total' in q && q.total === 'counters') return (q.of.zone === undefined || q.of.zone === 'battlefield') && printed(q.of);
  if ('ofEach' in q || 'opponentsLife' in q) return true;
  if ('half' in q) return staticAmount(q.half);
  if ('unspentMana' in q || 'timesAttacked' in q) return true;
  // Mana value is printed: no layer has to run first (CR 202.3).
  if ('total' in q && q.also) { const { also, ...one } = q; return staticAmount(one) && staticAmount({ ...one, of: also }); }
  if ('total' in q && q.total === 'manaValue' && (q.of.zone === undefined || q.of.zone === 'battlefield')) return printed(q.of);
  if ('mostOfOpponent' in q) return printed(q.mostOfOpponent);
  if ('distinctNames' in q) return printed(q.distinctNames);
  if ('cardTypesIn' in q || 'poisonOnOpponents' in q) return true;
  if ('total' in q && q.of.zone === 'exile') return q.of.faceDown === false && q.of.controller === undefined;
  if ('total' in q) return (q.of.zone === 'graveyard' || q.of.zone === 'hand') && q.of.controller === 'you' && printed(Object.fromEntries(Object.entries(q.of).filter(([k]) => k !== 'power' && k !== 'toughness' && k !== 'manaValue')) as ObjectFilter) && !q.of.counters && !q.of.damaged && !q.of.attached;
  if ('cards' in q) return q.of === 'you';
  if ('lifeOf' in q) return q.lifeOf === 'you';
  if ('countersOn' in q) return q.countersOn.t === 'self';
  if ('happened' in q || 'startingLife' in q) return true;
  // "The number of creatures that entered under your control this turn": by what each was as it entered (statics.ts).
  if ('turned' in q) return q.turned === 'entered' && (q.who === 'you' || q.who === 'anyone') && q.greatest === undefined && Object.keys(q.filter).every((k) => ['types', 'allTypes', 'supertypes', 'subtypes'].includes(k));
  if ('times' in q) return staticAmount(q.of);
  if ('minus' in q) return staticAmount(q.minus[0]) && staticAmount(q.minus[1]);
  return false;
}

/** "The number of lands defending player controls": known of the creature that says it, as it attacks (statics.ts; CR 508.5). */
export const ofItsDefender = (who: { t?: string } | object, q: Quantity): Quantity =>
  ('t' in who && who.t === 'self' && typeof q === 'object' && 'count' in q && q.of === undefined && q.count.controller === 'defendingPlayer' && staticAmount({ count: { ...q.count, controller: 'opponent' } }) ? 0 : q);

/** "Equipped creature gets +X/+X, where X is its mana value": that creature's (CR 202.3). */
const itsManaValue: P<Quantity> = map(seq(punct(','), lit('where x is its mana value')), () => ({ ofEach: 'manaValue' }));

export const xPump: P<StaticRead> = (t, i, c) => map(seq(affected, word('get', 'gets'), xChange, alt(itsManaValue, whereX)), ([who, , [p, tg], said]): StaticRead | null => {
  // "Its controller's graveyard": of what the Aura is on.
  const x: Quantity = 't' in who && who.t === 'enchanted' && typeof said === 'object' && 'count' in said && said.of?.t === 'it' ? { ...said, of: { t: 'enchanted' } } : said;
  if (typeof x === 'object' && 'ofEach' in x && 't' in who && who.t === 'self') return null;
  if (!staticAmount(ofItsDefender(who, x))) return null;
  const side = (s: string | number): Quantity => (s === 'X' ? x : s === '-X' ? { times: -1, of: x } : s as number);
  const mod: StaticIR = { layer: '7c', affected: who, modify: { k: 'addPT', power: side(p), toughness: side(tg) } };
  return { mods: [mod] };
})(t, i, c);
