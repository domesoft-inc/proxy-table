// What "that creature", "that land", "that card" can refer to (CR 608.2c: the words of the text
// decide, in order). The reader notes the noun on the reference as it reads ("noun" of Ref 'it');
// settleThat.ts then decides which earlier thing of the ability the words mean and takes the note
// off again. A finished ability never carries it.
import type { ObjectFilter, Ref } from '../../ir.js';
import type { P } from './kit.js';
import { alt, map, seq, word } from './kit.js';

/** What was spoken of last ("it"), the card itself ("~"), and a card set aside. */
export const IT: Ref = { t: 'it' };
export const SELF: Ref = { t: 'self' };
export const ASIDE: Ref = { t: 'aside' };
/** What the event was about, whatever was chosen or spoken of since (text/settleSubject.ts). */
export const EVENT_IT: Ref = { t: 'bound', name: 'it' };
/** What was exiled this way, as it last was where it came from. */
export const GONE: Ref = { t: 'result', of: 'exiled' };

export type ThatNoun = 'creature' | 'artifact' | 'enchantment' | 'land' | 'planeswalker' | 'permanent' | 'card' | 'spell' | 'token';
const NOUNS: readonly ThatNoun[] = ['creature', 'artifact', 'enchantment', 'land', 'planeswalker', 'permanent', 'card', 'spell', 'token'];

export const that = (noun: string): Ref => ((NOUNS as readonly string[]).includes(noun) ? { t: 'it', noun: noun as ThatNoun } : { t: 'it' });

/** "that creature", "that land": the reference with its noun noted. only: the nouns a place accepts. */
export function thatRef(...only: ThatNoun[]): P<Ref> {
  return map(seq(word('that'), word(...(only.length > 0 ? only : NOUNS))), ([, n]) => that(n));
}
/** "that creature's", "that spell's". */
export function thatRefs(...only: ThatNoun[]): P<Ref> {
  return map(seq(word('that'), word(...(only.length > 0 ? only : NOUNS).map((n) => n + "'s"))), ([, n]) => that(n.slice(0, -2)));
}

/** "that card", "those cards", "it" or "them", after a verb: what was just found or named. */
export const them = alt(seq(word('that', 'those'), word('card', 'cards')), word('it', 'them'));

/** What a thing the text spoke of can be called; null when the words do not say (a "Dragon", "it"). */
export type Kinds = ReadonlySet<string> | null;

const PERMANENT_TYPES: readonly string[] = ['creature', 'artifact', 'enchantment', 'land', 'planeswalker', 'battle'];

export function kindsOfFilter(f: ObjectFilter | undefined, on: 'battlefield' | 'stack' = 'battlefield'): Kinds {
  if (f === undefined) return null;
  const zone = f.zone ?? on;
  if (zone === 'stack') return new Set(['spell']);
  const types: string[] = [...(f.types ?? []), ...(f.allTypes ?? [])];
  if (types.length === 0) return f.token === true ? new Set(['token', 'permanent', ...PERMANENT_TYPES]) : null;
  const out = new Set<string>(types);
  if (types.some((t) => PERMANENT_TYPES.includes(t))) out.add('permanent');
  if (zone !== 'battlefield') out.add('card');
  if (f.token === true) out.add('token');
  return out;
}

/** Whether "that <noun>" can mean a thing of these kinds: yes, no, or (the words do not say) maybe. */
export function fits(noun: ThatNoun, kinds: Kinds): 'yes' | 'no' | 'maybe' {
  // A card is what anything but a token or a spell is once it has moved: never decided by the word.
  if (noun === 'card' || kinds === null) return 'maybe';
  return kinds.has(noun) ? 'yes' : 'no';
}

/** The kinds of what a reference names; undefined for a reference that names no object the words describe. */
export function kindsOfRef(r: Ref): Kinds | undefined {
  if (r.t === 'target') {
    if (r.req.what === 'player') return undefined;
    if (r.req.what === 'any') return new Set(['creature', 'planeswalker', 'battle', 'permanent']);
    return kindsOfFilter(r.req.filter);
  }
  if (r.t === 'each') return kindsOfFilter(r.filter);
  return undefined;
}

/** "enchanted creature", "enchanted land": what the Aura is attached to, with the card's word for it kept when it is not a creature. */
export function enchantedRef(...nouns: ('creature' | 'permanent' | 'land' | 'artifact' | 'planeswalker')[]): P<{ t: 'enchanted'; noun?: 'permanent' | 'land' | 'artifact' | 'planeswalker' }> {
  return map(seq(word('enchanted'), word(...nouns)), ([, n]) => (n === 'creature' ? { t: 'enchanted' as const } : { t: 'enchanted' as const, noun: n as 'permanent' | 'land' | 'artifact' | 'planeswalker' }));
}
