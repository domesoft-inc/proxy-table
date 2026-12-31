// "Look at the top five cards of your library. You may reveal ... from among them and put ... into your
// hand. Put the rest on the bottom ..." in the wordings the shorter readings of effect.ts leave out
// (CR 701.20, 608.2d):
//  - cards of unlike kinds: "a land or legendary Turtle card", "a Knight, Aura, or legendary artifact card";
//  - "up to two creature cards", "any number of Elf cards and put the revealed cards into your hand";
//  - one of each of several kinds: "a creature card and/or a land card" (StepIR dig oneOf);
//  - "look at that many cards from the top of your library", "the top X cards ..., where X is ...".
import type { ObjectFilter, Quantity, StepIR } from '../../ir.js';
import type { Token } from '../lexer.js';
import type { P } from './kit.js';
import { alt, lit, map, number, opt, punct, seq, word } from './kit.js';
import { filterPhrase, sortFilter } from './filter.js';
import { thatMany, whereX } from './quantity.js';

type Dig = Extract<StepIR, { op: 'dig' }>;
type Kind = { f: ObjectFilter; plural: boolean };

const bare = (f: ObjectFilter): ObjectFilter | null => {
  const { zone: _zone, ...rest } = f;
  return rest.controller !== undefined || rest.linkedTo !== undefined || Object.keys(rest).length === 0 ? null : sortFilter(rest);
};

/** "land or legendary Turtle card", "Knight, Aura, Equipment, or legendary artifact card": each word group is a kind of its own, said of a card. */
export const unlikeKinds: P<Kind> = (t, i, c) => {
  let end = i;
  while (end < i + 16 && t[end] && !(t[end]?.k === 'word' && ['card', 'cards'].includes((t[end] as { w: string }).w))) {
    const tk = t[end] as Token;
    if (tk.k === 'punct' && tk.p !== ',') return null;
    end += 1;
  }
  const noun = t[end];
  if (noun?.k !== 'word' || !['card', 'cards'].includes(noun.w)) return null;
  const items: Token[][] = [[]];
  for (const tk of t.slice(i, end)) {
    if ((tk.k === 'punct' && tk.p === ',') || (tk.k === 'word' && tk.w === 'or')) { if ((items[items.length - 1] as Token[]).length > 0) items.push([]); } else (items[items.length - 1] as Token[]).push(tk);
  }
  if (items.length < 2 || items.some((x) => x.length === 0)) return null;
  const anyOf: ObjectFilter[] = [];
  for (const item of items) {
    const r = filterPhrase([...item, noun], 0, c);
    const f = r && r.i === item.length + 1 && r.v.plural === (noun.w === 'cards') ? bare(r.v.f) : null;
    if (!f) return null;
    anyOf.push(f);
  }
  return { v: { f: { anyOf }, plural: noun.w === 'cards' }, i: end + 1 };
};

const among = alt(lit('from among them'), lit('from among those cards'), lit('from among the revealed cards'));
/** A description that goes right up to "from among them". */
const described: P<Kind> = (t, i, c) => {
  for (const p of [map(filterPhrase, (k) => { const f = bare(k.f); return f && { f, plural: k.plural }; }), unlikeKinds]) {
    const r = p(t, i, c);
    if (r && among(t, r.i, c)) return r;
  }
  return null;
};

const andOr = alt(seq(punct(','), opt(alt(seq(word('and'), punct('/'), word('or')), word('and')))), seq(word('and'), punct('/'), word('or')));
/** "a creature card and/or a land card", "an Angel card, a Demon card, and/or a Dragon card": up to one of each. */
export const oneOfEach: P<ObjectFilter[]> = (t, i, c) => {
  const item = map(seq(word('a', 'an'), filterPhrase), ([, k]) => (k.plural ? null : bare(k.f)));
  const out: ObjectFilter[] = [];
  let at = i;
  let last = false;
  for (;;) {
    const r = item(t, at, c);
    if (!r) return null;
    out.push(r.v);
    at = r.i;
    const sep = andOr(t, at, c);
    if (!sep) return out.length > 1 && last ? { v: out, i: at } : null;
    last = t.slice(at, sep.i).some((x) => x.k === 'word' && x.w === 'or');
    at = sep.i;
  }
};

type Which = { take: Quantity | 'n'; f: ObjectFilter; oneOf?: ObjectFilter[]; one?: true };
const which: P<Which> = alt<P<Which>[]>(
  map(oneOfEach, (oneOf) => ({ take: oneOf.length, f: { anyOf: oneOf }, oneOf })),
  map(seq(word('a', 'an'), described), ([, k]) => (k.plural ? null : { take: 1, f: k.f, one: true as const })),
  map(seq(lit('up to'), number, described), ([, n, k]) => (k.plural !== (n !== 1) || n < 1 ? null : { take: n, f: k.f })),
  map(seq(lit('any number of'), described), ([, k]) => (k.plural ? { take: 'n' as const, f: k.f } : null)),
);

export interface DigWords {
  topCards: P<Quantity>;
  breakWord: P<unknown>;
  takeTo: P<'hand' | 'battlefield'>;
  theRest: P<unknown>;
  restWhere: P<'bottom' | 'top' | 'graveyard' | 'hand'>;
  defineX: (steps: StepIR[], q: Quantity) => StepIR[];
}

/** The whole of it, from "look at" to where the rest goes; its order on the bottom is the caller's to add. */
export function digWide(w: DigWords): P<StepIR[]> {
  const many: P<Quantity> = alt(w.topCards, map(seq(thatMany, lit('cards from the top of your library')), ([n]) => n));
  const taken = alt(lit('the revealed cards'), lit('those cards'), lit('that card'), word('it', 'them'));
  const act: P<{ shown: boolean; k: Which; to: 'hand' | 'battlefield'; may: boolean }> = alt(
    map(seq(opt(lit('you may')), word('reveal'), which, among, opt(punct(',')), opt(word('and', 'then')), word('put'), taken, w.takeTo), ([may, , k, , , , , , to]) => ({ shown: true, k, to, may: may !== undefined })),
    map(seq(opt(lit('you may')), word('put'), which, among, w.takeTo), ([may, , k, , to]) => ({ shown: false, k, to, may: may !== undefined })),
  );
  return map(seq(alt(lit('look at'), word('reveal')), many, opt(seq(opt(punct(',')), whereX)), w.breakWord, act, opt(word('tapped')), opt(lit('and attacking')), alt(seq(punct('.'), word('then'), word('put'), lit('the rest')), w.theRest), w.restWhere),
    ([head, n, x, , { shown, k, to, may }, tapped, attacking, , rest]): StepIR[] | null => {
      // "Put a land card from among them ..." with no "you may": one must be taken, which effect.ts reads.
      if ((!may && k.take !== 'n' && (k.one || k.oneOf)) || to === rest || (tapped !== undefined && to !== 'battlefield') || (attacking !== undefined && tapped === undefined)) return null;
      const reveal = head === 'reveal';
      if (reveal && shown) return null;
      const count = x === undefined ? n : typeof n === 'object' && 'x' in n ? x[1] : null;
      if (count === null) return null;
      const step: Dig = { op: 'dig', who: 'you', n, take: k.take === 'n' ? n : k.take, filter: k.f, ...(k.oneOf ? { oneOf: k.oneOf } : {}), to, rest, ...(reveal ? { reveal: true as const } : {}), ...(shown ? { revealTaken: true as const } : {}),
        ...(tapped !== undefined ? { tapped: true as const } : {}), ...(attacking !== undefined ? { attacking: true as const } : {}) };
      return x === undefined ? [step] : w.defineX([step], x[1]);
    });
}
