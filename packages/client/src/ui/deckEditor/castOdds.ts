// The chance of having both the lands and the colors to cast a card in time, found by dealing the
// deck many times. Lands only: mana rocks and creatures are not counted. Pure, and seeded, so a deck
// always shows the same numbers.
import { isLand, parseManaCost, parseManaSource, type Color, type CostSymbol } from '@proxytable/shared';
import { TURNS, frontType, type ReportRow } from './deckReport.js';
import { tappedKind } from './playSim.js';
import { seeded } from '../../set/worlds/scene.js';
import { shuffle, work } from './deckReport.js';

const DEALS = 4000;
const LETTERS = ['W', 'U', 'B', 'R', 'G', 'C'];
const bit = (letter: string): number => 1 << LETTERS.indexOf(letter);
/** Set as well on the mana of a snow land: the only mana that pays {S}. */
const SNOW = 1 << LETTERS.length;

export interface CastOdds {
  /** For turns 1..TURNS on the play. */
  commanders: { name: string; chances: number[] }[];
  /** Nonland cards, least likely first: the chance, holding the card, of casting it on its turn. */
  hardest: { name: string; turn: number; chance: number; copies: number }[];
}

/** What a cost asks of lands: how many, and which colors each colored symbol may be paid with. */
interface Need {
  lands: number;
  pips: number[];
  /** Symbols such as {2/W}: one land of the colour, or `generic` of any. Counted in `lands` the generic way. */
  either: { mask: number; generic: number }[];
}

export function needOf(raw: string): Need | null {
  // A split or two-faced card is judged by its first half.
  const cost = (raw.split(' // ')[0] ?? '').trim();
  const symbols: CostSymbol[] | null = cost === '' ? null : parseManaCost(cost);
  if (!symbols) return null;
  const need: Need = { lands: 0, pips: [], either: [] };
  for (const s of symbols) {
    if (s.kind === 'generic') need.lands += s.n;
    else if (s.kind === 'snow') need.pips.push(SNOW);
    else if (s.kind === 'color' || s.kind === 'colorless') need.pips.push(bit(s.kind === 'color' ? s.c : 'C'));
    else if (s.kind === 'hybrid') {
      const generic = s.options.find((o): o is number => typeof o === 'number');
      if (generic !== undefined) {
        need.lands += generic;
        need.either.push({ mask: bit(String(s.options.find((o) => typeof o !== 'number'))), generic });
      }
      else need.pips.push(s.options.reduce<number>((mask, o) => mask | bit(String(o)), 0));
    }
    // X is taken as 0, and a Phyrexian symbol as paid with life.
  }
  need.lands += need.pips.length;
  return need;
}

/** Whether each colored symbol can have a land of its own (augmenting paths). */
function colorsPaid(pips: readonly number[], lands: readonly number[]): boolean {
  const taken: number[] = [];
  const place = (pip: number, tried: Set<number>): boolean => {
    for (let i = 0; i < lands.length; i++) {
      if (((lands[i] as number) & (pips[pip] as number)) === 0 || tried.has(i)) continue;
      tried.add(i);
      if (taken[i] === undefined || place(taken[i] as number, tried)) {
        taken[i] = pip;
        return true;
      }
    }
    return false;
  };
  return pips.every((_, pip) => place(pip, new Set()));
}

/** One way of tapping a land: what each mana made can pay, as color bits. */
type Bundle = readonly number[];

interface Land {
  ways: readonly Bundle[];
  /** Always enters tapped. */
  tapped: boolean;
  /** The turn it is first in hand. */
  drawn: number;
}

/**
 * Whether these lands can all be played in time, one a turn: a tapped one before `turn`, on or after
 * the turn it is drawn. Drops those that cannot, the earliest drawn first.
 */
function inTime(lands: readonly Land[], turn: number): Land[] {
  let waiting = 0;
  return [...lands].sort((a, b) => b.drawn - a.drawn).filter((l) => !l.tapped || (waiting < turn - l.drawn && ++waiting > 0));
}

/** Lands that make two or more at once, or enter tapped: every choice of land per turn and way of tapping it is tried. */
function payWithBundles(need: Need, turn: number, lands: readonly Land[]): boolean {
  /**
   * Symbols alike are one kind, and only how many of each are paid is kept: the digits of one number,
   * each in its own base.
   */
  const kinds: { mask: number; saves: number; must: boolean; n: number; step: number }[] = [];
  const count = (mask: number, saves: number, must: boolean): void => {
    const known = kinds.find((k) => k.mask === mask && k.saves === saves && k.must === must);
    if (known) known.n++;
    else kinds.push({ mask, saves, must, n: 1, step: 1 });
  };
  for (const mask of need.pips) count(mask, 0, true);
  for (const e of need.either) count(e.mask, e.generic - 1, false);
  for (let i = 1; i < kinds.length; i++) kinds[i]!.step = kinds[i - 1]!.step * (kinds[i - 1]!.n + 1);
  const paidOf = (paid: number, k: (typeof kinds)[number]): number => Math.floor(paid / k.step) % (k.n + 1);

  /** best[n]: with n lands, the most mana made, by the symbols paid and how many of those lands enter tapped. */
  const span = turn + 1;
  const best: Map<number, number>[] = [new Map([[0, 0]])];
  // Latest drawn first, so that the lands already counted are those drawn no earlier than this one.
  for (const land of [...lands].sort((a, b) => b.drawn - a.drawn)) {
    for (let n = Math.min(best.length, turn) - 1; n >= 0; n--) {
      const next = (best[n + 1] ??= new Map());
      for (const [state, mana] of best[n]!) {
        const paid = Math.floor(state / span);
        const waiting = (state % span) + (land.tapped ? 1 : 0);
        // One land a turn: the tapped ones drawn from then on need a turn each before `turn`.
        if (land.tapped && waiting > turn - land.drawn) continue;
        for (const bundle of land.ways) {
          let sets = new Set([paid]);
          for (const unit of bundle) {
            const more = new Set(sets);
            for (const set of sets) for (const k of kinds) if ((unit & k.mask) !== 0 && paidOf(set, k) < k.n) more.add(set + k.step);
            sets = more;
          }
          for (const set of sets) next.set(set * span + waiting, Math.max(next.get(set * span + waiting) ?? 0, mana + bundle.length));
        }
      }
    }
  }
  return best.some((states) => [...states].some(([state, mana]) => {
    const paid = Math.floor(state / span);
    if (kinds.some((k) => k.must && paidOf(paid, k) < k.n)) return false;
    return mana >= need.lands - kinds.reduce((sum, k) => sum + paidOf(paid, k) * k.saves, 0);
  }));
}

/**
 * Deals repeat the same few lands, so what was worked out once is kept, per cost. `codes`: a land's
 * ways written out with only the colors this cost asks for, since the others make no difference to it.
 */
const worked = new WeakMap<Need, { asked: number; codes: Map<readonly Bundle[], string>; answers: Map<string, boolean> }>();

/** Whether these lands, one more a turn, can pay the cost by this turn. Their order does not matter, nor when an untapped one was drawn. */
function castable(need: Need, turn: number, lands: readonly Land[]): boolean {
  let known = worked.get(need);
  if (!known) {
    const asked = [...need.pips, ...need.either.map((e) => e.mask)].reduce((all, mask) => all | mask, 0);
    worked.set(need, (known = { asked, codes: new Map(), answers: new Map() }));
  }
  const { asked, codes, answers } = known;
  const key = turn + ':' + lands.map(({ ways, tapped, drawn }) => {
    let code = codes.get(ways);
    if (code === undefined) codes.set(ways, (code = [...new Set(ways.map((w) => w.map((unit) => unit & asked).join(',')))].sort().join('/')));
    return tapped ? 't' + drawn + ':' + code : code;
  }).sort().join(';');
  let can = answers.get(key);
  if (can === undefined) answers.set(key, (can = workOut(need, turn, lands)));
  return can;
}

function workOut(need: Need, turn: number, lands: readonly Land[]): boolean {
  const merged = lands.map(({ ways }) => Array.from({ length: Math.max(0, ...ways.map((w) => w.length)) }, (_, i) => ways.reduce((mask, w) => mask | (w[i] ?? 0), 0)));
  const units = merged.flat();
  // A land a turn: the most mana that many of these lands can make.
  const most = merged.map((l) => l.length).sort((a, b) => b - a).slice(0, turn).reduce((n, x) => n + x, 0);
  // With the color wherever that is cheaper: the dearest symbols first, each kept if it still fits.
  const pips = [...need.pips];
  let count = need.lands;
  if (!colorsPaid(pips, units)) return false;
  for (const e of [...need.either].sort((a, b) => b.generic - a.generic)) {
    if (colorsPaid([...pips, e.mask], units)) {
      pips.push(e.mask);
      count -= e.generic - 1;
    }
  }
  if (count > most) return false;
  // One mana a land: the check above is already exact.
  // Enough untapped lands for it, or every tapped one has its turn and one land fewer than turns is needed.
  if (merged.every((l) => l.length <= 1)) {
    const open = lands.filter((l) => !l.tapped);
    const enough = open.length >= count && colorsPaid(pips, open.flatMap((l) => l.ways.reduce((mask, w) => mask | (w[0] ?? 0), 0)));
    if (enough || (count < turn && inTime(lands, turn).length === lands.length)) return true;
  }
  return payWithBundles(need, turn, lands);
}

/** A card's mana value: as its file says, or counted from its cost where the file says nothing. */
export const manaValueOf = (card: { cmc: number; manaCost: string }): number => Math.max(0, Math.trunc(card.cmc) || costValue(card.manaCost));

/** The mana value of a cost's first half. Unlike what it asks of lands, symbols that life can pay count. */
function costValue(raw: string): number {
  const need = needOf(raw);
  if (!need) return 0;
  const life = parseManaCost((raw.split(' // ')[0] ?? '').trim())!.reduce((sum, s) => sum + (s.kind === 'phyrexian' ? (s.options?.find((o): o is number => typeof o === 'number') ?? 1) : 0), 0);
  return need.lands + life;
}

/** `deals`: fewer for a test whose cards are all alike, where every deal is the same. */
export function buildCastOdds(rows: readonly ReportRow[], identity?: readonly Color[], deals = DEALS): CastOdds {
  work.games += 1;
  /** One entry per card that can be drawn: its name, and for a land the colors it makes. */
  const library: { name: string; land: Omit<Land, 'drawn'> | null; spare?: boolean }[] = [];
  const spells = new Map<string, { need: Need; turn: number; copies: number; hits: number }>();
  const commanders: { name: string; need: Need; hits: number[] }[] = [];
  for (const { card, name, count, commander } of rows) {
    if (!card) {
      if (!commander) for (let i = 0; i < count; i++) library.push({ name: name ?? '', land: null });
      continue;
    }
    const land = isLand(card);
    const need = land ? null : needOf(card.manaCost);
    if (commander) {
      if (need) commanders.push({ name: card.name, need, hits: Array.from({ length: TURNS }, () => 0) });
      continue;
    }
    let makes: Omit<Land, 'drawn'> | null = null;
    if (land) {
      const source = parseManaSource(card, identity);
      const choices = source.kind === 'known' ? source.choices : [];
      // A land whose mana cannot be read is still a land: one mana of no color.
      const snow = /\bSnow\b/.test(frontType(card.typeLine)) ? SNOW : 0;
      makes = { ways: choices.length > 0 ? choices.map((c) => c.map((x) => bit(x) | snow)) : [[snow]], tapped: tappedKind(card) === 'always' };
    }
    // One copy of each spell is the one in hand when its own chance is worked out.
    const spare = need !== null && !spells.has(card.name);
    for (let i = 0; i < count; i++) library.push({ name: card.name, land: makes, ...(spare && i === 0 ? { spare: true } : {}) });
    if (need && count > 0) {
      const listed = spells.get(card.name);
      if (listed) listed.copies += count;
      else spells.set(card.name, { need, turn: Math.max(1, need.lands), copies: count, hits: 0 });
    }
  }

  const random = seeded(1);
  /** Where the held card sits among those seen; its own source, so that the deals stay as they were. */
  const slots = seeded(3);
  /** The lands among the first `n` cards, not counting `held`'s copy, which has one of the `n + 1` slots. */
  const landsSeen = (n: number, held?: string): Land[] => {
    const lands: Land[] = [];
    const at = held === undefined ? Infinity : Math.floor(slots() * (n + 1));
    for (let i = 0, seen = 0; i < library.length && seen < n; i++) {
      const c = library[i]!;
      if (c.spare && c.name === held) continue;
      seen++;
      // Seven in hand on turn 1, then one a turn.
      if (c.land !== null) lands.push({ ...c.land, drawn: Math.max(1, seen + (seen > at ? 1 : 0) - 6) });
    }
    return lands;
  };
  for (let deal = 0; deal < deals; deal++) {
    shuffle(library, random);
    for (const c of commanders) for (let turn = 1; turn <= TURNS; turn++) if (castable(c.need, turn, landsSeen(7 + turn - 1))) c.hits[turn - 1]!++;
    // Holding the card: it is one of the cards seen, so one fewer of the others.
    for (const [name, s] of spells) if (castable(s.need, s.turn, landsSeen(7 + s.turn - 2, name))) s.hits++;
  }

  return {
    commanders: commanders.map((c) => ({ name: c.name, chances: c.hits.map((n) => n / deals) })),
    hardest: [...spells]
      .map(([name, s]) => ({ name, turn: s.turn, chance: s.hits / deals, copies: s.copies }))
      .sort((a, b) => a.chance - b.chance || a.name.localeCompare(b.name, 'en')),
  };
}
