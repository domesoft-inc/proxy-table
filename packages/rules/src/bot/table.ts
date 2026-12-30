// What the computer player sees, in the terms it thinks in. Everything here reads a SeatView, the
// same thing a person's screen is drawn from, so the computer player cannot know more than a person
// in its chair: no other hand, no library, no face-down card.
import type { ObjectView, SeatView } from '../contracts.js';
import type { KeywordId } from '../ir.js';
import type { ObjId, Seat, Target } from '../state.js';

/** What the computer player knows of a card in its OWN deck: the words printed on it. */
export interface OwnCard { manaCost: string; typeLine: string; text: string; layout?: string }

/** One way of looking at a card or permanent: its printed numbers and words. */
export interface Table {
  view: SeatView;
  me: Seat;
  /** Players still in the game, besides me. */
  foes: Seat[];
  own(name: string): OwnCard | undefined;
}

export function tableOf(view: SeatView, me: Seat, own: Table['own']): Table {
  return { view, me, own, foes: view.players.filter((p) => p.seat !== me && p.status === 'playing').map((p) => p.seat) };
}

export const isObj = (t: Target): t is { obj: ObjId } => 'obj' in t;
export const has = (o: ObjectView, kw: KeywordId): boolean => o.rules?.keywords.includes(kw) ?? false;
export const is = (o: ObjectView, type: string): boolean => o.rules?.types.some((t) => t.toLowerCase() === type) ?? false;
export const power = (o: ObjectView): number => Math.max(0, o.rules?.pt?.[0] ?? 0);
/** Toughness left after damage. */
export const left = (o: ObjectView): number => (o.rules?.pt?.[1] ?? 0) - (o.rules?.damage ?? 0);
export const name = (o: ObjectView): string => o.def?.name ?? 'a face-down card';

export const lifeOf = (t: Table, seat: Seat): number => t.view.players.find((p) => p.seat === seat)?.life ?? 0;
export const boardOf = (t: Table, seat: Seat): ObjectView[] => t.view.battlefield.filter((o) => o.controller === seat);
export const creaturesOf = (t: Table, seat: Seat): ObjectView[] => boardOf(t, seat).filter((o) => is(o, 'creature'));

/** Any object the view shows, wherever it is. */
export function find(t: Table, id: ObjId): ObjectView | undefined {
  const v = t.view;
  for (const zone of [v.battlefield, v.hand, v.revealed, v.command, v.exile, ...v.graveyards]) {
    const o = zone.find((x) => x.id === id);
    if (o) return o;
  }
  return undefined;
}

/** Mana value of a printed cost; X counts as nothing. */
export function manaValue(cost: string): number {
  let n = 0;
  for (const [, s = ''] of cost.matchAll(/\{([^}]+)\}/g)) n += /^\d+$/.test(s) ? Number(s) : /^x$/i.test(s) ? 0 : 1;
  return n;
}

/** Card words without reminder text, in lower case. */
export const plain = (text: string): string => text.replace(/\([^)]*\)/g, ' ').replace(/[’]/g, "'").replace(/[−–]/g, '-').toLowerCase();

/** The words on an object: my own card's printed text, or the abilities the table can read on it. */
export function wordsOn(t: Table, o: ObjectView): string {
  const mine = o.def && o.owner === t.me ? t.own(o.def.name) : undefined;
  return plain(mine?.text ?? o.rules?.abilities.map((a) => a.text).join('\n') ?? '');
}

const KEYWORD_WORTH: Partial<Record<KeywordId, number>> = {
  flying: 1.5, deathtouch: 1.5, lifelink: 1.2, trample: 0.7, menace: 0.7, vigilance: 0.5, reach: 0.4, firstStrike: 0.9, haste: 0.3,
  indestructible: 2, hexproof: 1, shroud: 0.6, ward: 0.8, infect: 1.5, undying: 1, persist: 1, prowess: 0.5, defender: -1,
};

/** How much a permanent matters, on a scale where a plain 2/2 is about 3 and a land about 2. */
export function worthOf(o: ObjectView): number {
  const r = o.rules;
  if (!r) return 2;
  const words = r.abilities.filter((a) => a.text.length > 14).length;
  const counters = Object.entries(o.counters).reduce((n, [, c]) => n + Math.min(6, c), 0);
  let w = 0;
  if (is(o, 'creature')) {
    const p = power(o);
    w = p + Math.max(0, r.pt?.[1] ?? 0) * 0.55 + Math.min(3, words * 0.8) + (has(o, 'doubleStrike') ? p * 0.8 : 0);
    for (const k of r.keywords) w += KEYWORD_WORTH[k] ?? 0;
  } else if (is(o, 'planeswalker')) w = 4 + (r.loyalty ?? 3) * 0.5;
  else if (is(o, 'land')) w = 2 + (words > 1 ? 0.5 : 0);
  else w = 2 + Math.min(3, words) + counters * 0.2;
  return w + (r.commander ? 2.5 : 0) - (r.token ? 0.4 : 0);
}

/** How well a player's side of the table stands. */
export const boardWorth = (t: Table, seat: Seat): number => boardOf(t, seat).filter((o) => !is(o, 'land')).reduce((n, o) => n + worthOf(o), 0);

/** The opponent to worry about: the strongest board, with a thumb on the scale for whoever is nearly dead. */
export function threat(t: Table): Seat | null {
  let best: Seat | null = null;
  let most = -Infinity;
  for (const s of t.foes) {
    const score = boardWorth(t, s) + (t.view.players.find((p) => p.seat === s)?.handCount ?? 0) * 0.5 + Math.max(0, 15 - lifeOf(t, s)) * 0.6;
    if (score > most) [best, most] = [s, score];
  }
  return best;
}
