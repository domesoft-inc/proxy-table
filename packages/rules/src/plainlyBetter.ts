// The cases in which nobody is asked for the order of two or more replacement effects (CR 616.1), though the order
// matters: the owners' ruling 9b (issue #213). The affected player is asked everywhere else. Keep this list narrow: a case
// belongs here only when one order is plainly better for that player and nothing else depends on it. When unsure, ask.
//
//  (1) A permanent that one effect has enter tapped and another untapped enters untapped (entersUntapped).
//  (2) Effects that all only raise the same amount for the affected player are applied in the order that gives the most
//      (largerFirst, moreIsBetter): beneficial counters on their permanent or on them, tokens they create, cards they
//      draw, life they gain.
//
// Both ask all the same when a triggered ability in play would see the difference and make something of it against them.
import { allChars } from './characteristics.js';
import { emblemChars } from './emblems.js';
import type { AbilityIR, AbilityOf, TriggerIR } from './ir.js';
import type { CardLibrary } from './library.js';
import type { Applicable } from './replace.js';
import type { Derived, GameState, Seat } from './state.js';

/** An amount of which more is better for the player it is about. */
export type Amount = { k: 'counters'; kind: string; on: 'permanent' | 'player' } | { k: 'token'; /** Lands may be among them. */ lands?: boolean; /** The abilities of the tokens themselves, which see their own entering (CR 603.6a). */ own?: readonly AbilityIR[] } | { k: 'draw' } | { k: 'life' };

/** Counters of which a player never wants fewer. Any other kind is asked about: -1/-1, poison, time and lore, and charge counters, where the exact number may matter. */
const wanted = (kind: string, on: 'permanent' | 'player'): boolean =>
  (on === 'player' ? kind === 'energy' || kind === 'experience' : kind === 'loyalty' || kind === 'shield' || /^\+\d+\/\+\d+$/.test(kind));

const WATCHES: Record<Amount['k'], readonly TriggerIR['ev'][]> = { counters: ['countersPut'], token: ['createsToken', 'enters'], draw: ['draws'], life: ['gainsLife'] };

/** Whether an ability does something its own controller would rather not have happen ("whenever you draw a card, you lose 1 life"). */
function hurtsItsPlayer(a: AbilityOf<'triggered'>): boolean {
  const said = JSON.stringify(a.effect);
  return /"op":"(loseLife|discard|mill|playerSacrifices)","who":"(you|eachPlayer|thatPlayer)"/.test(said) || /"op":"damage"[^}]*"to":\{"t":("player","p":"(you|eachPlayer)"|"bound","name":"player")/.test(said);
}

/** Whether what one trigger waits for can be an event of this seat; mine: the seat controls the ability. lands: what is counted may be lands. itself: the ability is on what comes, so its own coming is meant too. */
function about(w: TriggerIR, mine: boolean, lands: boolean, itself = false): boolean {
  const { whose, filter } = w as { whose?: string; filter?: { nameIsSelf?: true; controller?: string; types?: string[] } };
  if (whose !== undefined && (mine ? whose === 'opponent' : whose === 'your')) return false;
  if ((filter?.nameIsSelf && !itself) || (!lands && (filter?.types ?? []).join() === 'land')) return false;
  return filter?.controller === undefined || filter.controller === (mine ? 'you' : 'opponent') || (filter.controller !== 'you' && filter.controller !== 'opponent');
}

/** The triggered abilities in play, each with what it waits for taken apart ("whenever you gain life or draw a card"). */
function* triggersOn(board: readonly Derived[]): Generator<{ a: AbilityOf<'triggered'>; when: TriggerIR; controller: Seat }> {
  for (const d of board) for (const { ir } of d.abilities) for (const x of whensOf(ir)) yield { ...x, controller: d.controller };
}
const whensOf = (ir: AbilityIR): { a: AbilityOf<'triggered'>; when: TriggerIR }[] => (ir.kind !== 'triggered' ? [] : [ir.when, ...((ir.when as { or?: TriggerIR[] }).or ?? [])].map((when) => ({ a: ir, when })));

/** Ruling 9b (2): whether more of this is plainly better for this player, with nothing in play that would make something of it against them. */
export function moreIsBetter(state: GameState, lib: CardLibrary, seat: Seat, of: Amount): boolean {
  if (of.k === 'counters' && !wanted(of.kind, of.on)) return false;
  for (const { a, when, controller } of triggersOn([...allChars(state, lib, 'battlefield'), ...emblemChars(state, lib)])) {
    if (WATCHES[of.k].includes(when.ev) && about(when, controller === seat, of.k === 'token' && of.lands === true) && (controller !== seat || hurtsItsPlayer(a))) return false;
  }
  // "When this token enters, you lose 1 life": each token more brings that as well.
  if (of.k === 'token') for (const { a, when } of (of.own ?? []).flatMap(whensOf)) if (when.ev === 'enters' && about(when, true, of.lands === true, true) && hurtsItsPlayer(a)) return false;
  return true;
}

/** Ruling 9b (1): whether entering untapped is plainly better. An ability that waits for a permanent to enter tapped may make it better not to be. */
export function entersUntapped(board: readonly Derived[], own: readonly Derived['abilities'][number]['ir'][]): boolean {
  const tapped = (when: TriggerIR): boolean => (when as { tapped?: true }).tapped === true || ((when as { or?: TriggerIR[] }).or ?? []).some(tapped);
  return !board.some((d) => d.abilities.some((x) => x.ir.kind === 'triggered' && tapped(x.ir.when))) && !own.some((ir) => ir.kind === 'triggered' && tapped(ir.when));
}

/** How early an effect that only raises the amount comes for the most of it: another token, then as many more as there are, then "plus one", then "twice that many". null: it does something else, or may not apply. */
function rank(c: Applicable): number | null {
  if (c.rep.limit !== undefined || c.rep.optional !== undefined || c.rep.unless !== undefined) return null;
  const a = c.rep.apply;
  if (a.k === 'also') return typeof a.n === 'number' ? 0 : typeof a.n === 'object' && 'bound' in a.n && a.n.bound === 'amount' ? 1 : null;
  if (a.k !== 'change' || a.then !== undefined || (a.by !== undefined && typeof a.by !== 'number')) return null;
  const [times, by] = [a.times ?? 1, a.by ?? 0];
  if (!Number.isInteger(times) || times < 1 || by < 0) return null;
  // ("Twice that many plus one" among others: which comes first is not plain.)
  return times === 1 ? 2 : by === 0 ? 3 : null;
}

/** Ruling 9b (2): the effect to apply next for the largest amount, when all of them only raise it; else null, and the player is asked. */
export function largerFirst<T extends Applicable>(pool: readonly T[]): T | null {
  const ranks = pool.map(rank);
  // Two that each add as many tokens as there are count each other's, one way or the other.
  if (ranks.includes(null) || ranks.filter((r) => r === 1).length > 1) return null;
  // As many more as there are, beside a change of some tokens only: that change first may give more of the added ones.
  if (ranks.includes(1) && pool.some((c) => c.rep.apply.k === 'change' && c.rep.match.what !== undefined)) return null;
  return pool[ranks.indexOf(Math.min(...(ranks as number[])))] as T;
}
