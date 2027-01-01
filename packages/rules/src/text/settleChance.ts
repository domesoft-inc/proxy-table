// Checks on readings about dice, coins, random picks and chosen values, made on the ability as a
// whole before it leaves compile.ts (grammar/chance.ts reads the clauses):
//  - "choose one at random —" above a list of modes makes the modal instruction random (CR 700.2);
//  - "Sacrifice a Blood, Food, or Treasure token:" is one cost, a sacrifice of one permanent of any
//    of those kinds, where the comma-split left three parts (CR 118, 602.1);
//  - "the result", "the chosen number" and "for each flip you won" are read only after the
//    instruction of the same effect that makes them, and a divided amount only where the engine
//    asks for the division; anything else is not guessed: the ability stays unread.
import type { CostIR, CostPart, EffectIR, Ref, StepIR } from '../ir.js';
import type { AbilityBody } from './templates/table.js';
import { AGAINST, VOTES, VOTES_CAST } from './grammar/voting.js';
import { CHOSEN_VALUE, CLASH_WON, FLIPS_WON, HEADS_UP, ROLLED, ROLLED_OTHER } from './grammar/chanceWords.js';
import { titleCase, singular } from './grammar/vocab.js';

const RANDOM_MODES = /^choose (one|two|three) at random\s*[—:.-]?\s*$/i;
const HOW_MANY: Readonly<Record<string, number>> = { one: 1, two: 2, three: 3 };

/** "choose one at random —" kept as words by the reader, then the modes: one random modal instruction. */
function randomModal(steps: readonly StepIR[]): StepIR[] {
  const at = steps.findIndex((s) => s.op === 'manual' && RANDOM_MODES.test(s.text.trim()));
  const head = steps[at];
  const modalAt = steps.findIndex((s) => s.op === 'modal');
  const modal = steps[modalAt];
  if (!head || head.op !== 'manual' || !modal || modal.op !== 'modal' || modalAt < at || modal.costs || modal.maxIf) return [...steps];
  const n = HOW_MANY[(RANDOM_MODES.exec(head.text.trim())?.[1] ?? 'one').toLowerCase()] ?? 1;
  if (n > modal.modes.length || steps.filter((s) => s.op === 'modal').length !== 1) return [...steps];
  return steps.flatMap((s, i): StepIR[] => (i === at ? [] : i === modalAt ? [{ ...modal, min: n, max: n, random: true }] : [s]));
}

/** "Sacrifice a Blood" + "Food" + "or Treasure token" (the cost split at its commas): one sacrifice of a token of any of the kinds. */
function listedSacrifice(cost: CostIR): CostIR {
  const at = cost.parts.findIndex((part) => part.k === 'sacrifice');
  const first = cost.parts[at];
  if (!first || first.k !== 'sacrifice' || first.what.t !== 'choose' || first.n !== 1) return cost;
  const f = first.what.filter;
  if (Object.keys(f).length !== 1 || f.subtypes?.length !== 1) return cost;
  const rest = cost.parts.slice(at + 1);
  if (rest.length < 1 || rest.length !== cost.parts.length - at - 1 || !rest.every((part) => part.k === 'unread')) return cost;
  const names: string[] = [f.subtypes[0] as string];
  let tokens = false;
  for (const [k, part] of rest.entries()) {
    const text = (part as Extract<CostPart, { k: 'unread' }>).text.trim();
    const last = k === rest.length - 1;
    const m = last ? /^or ([A-Z][A-Za-z'-]*)( tokens?)?$/.exec(text) : /^([A-Z][A-Za-z'-]*)$/.exec(text);
    if (!m) return cost;
    names.push(titleCase(singular(m[1] as string).w));
    if (last && m[2] !== undefined) tokens = true;
  }
  if (new Set(names).size !== names.length) return cost;
  const merged: CostPart = { k: 'sacrifice', what: { t: 'choose', filter: { subtypes: names, ...(tokens ? { token: true } : {}) } }, n: 1 };
  return { ...cost, parts: [...cost.parts.slice(0, at), merged] };
}

/** "Flip two coins. If both come up heads, ...": of flips whose heads are counted nobody wins or loses one (CR 705.2). */
export function headsCounted<B extends AbilityBody>(body: B): B {
  if (!('effect' in body)) return body;
  const words = JSON.stringify(body.effect);
  if (!words.includes('"bound":"' + HEADS_UP + '"')) return body;
  const mark = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(mark);
    if (typeof v !== 'object' || v === null) return v;
    const rec = Object.fromEntries(Object.entries(v).map(([k, x]) => [k, mark(x)]));
    return rec['op'] === 'flip' && rec['n'] !== undefined ? { ...rec, faces: true } : rec;
  };
  return { ...body, effect: mark(body.effect) as EffectIR };
}

/** The effects inside one instruction, in the order they are carried out; abilities it hands out are not its own. */
const INNER = ['body', 'ifYouDo', 'whenYouDo', 'ifYouDont', 'win', 'lose', 'then', 'otherwise'] as const;

const EITHER = [['then', 'otherwise'], ['ifYouDo', 'ifYouDont']] as const;

/**
 * Whether every number an instruction speaks of was made by an instruction before it (in reading
 * order, branches included), and every divided amount is one the engine asks to be divided: an
 * instruction of the ability itself (or of the "when you do", "if you do" in it), on a target, with a number or X to divide.
 */
function wellFounded(effect: EffectIR, given: readonly string[] = [], settled: (n: object) => boolean = () => false): boolean {
  let have = new Set<string>(given);
  let ok = true;
  const visit = (steps: readonly StepIR[], top: 'own' | 'inIt' | false): void => {
    for (const s of steps) {
      const rec = s as unknown as Record<string, unknown>;
      const own = JSON.stringify(Object.fromEntries(Object.entries(rec).filter(([k]) => !(INNER as readonly string[]).includes(k) && k !== 'modes' && k !== 'abilities' && k !== 'spec')));
      if (own.includes('"bound":"flipsLost"') && !have.has(FLIPS_WON)) ok = false;
      for (const name of [ROLLED, ROLLED_OTHER, CHOSEN_VALUE, FLIPS_WON, HEADS_UP, CLASH_WON]) if (own.includes('"bound":"' + name + '"') && !have.has(name)) ok = false;
      // Votes are counted only after the vote, for the options it had; what got the most only after a vote for objects.
      for (const m of own.matchAll(/"bound":"((?:votes:|against:)[^"]*|votesCast)(?::[a-z]+)?"/g)) if (!have.has(m[1] as string)) ok = false;
      if (own.includes('"bound":"votesCast:') && !have.has('voted')) ok = false;
      // "For each even result", "if you rolled 6 exactly seven times": of several dice.
      if (/"bound":"rolled(?:Even|Odd|Kinds|:\d+)"/.test(own) && !have.has('dice')) ok = false;
      // "Of the chosen quality": only of the choice between odd and even.
      if (own.includes('"parity":') && !have.has('odd')) ok = false;
      if (own.includes('"said":') && !have.has('said')) ok = false;
      if (own.includes('"t":"voted"') && !have.has('voted')) ok = false;
      if ((s.op === 'damage' || s.op === 'counters' || s.op === 'prevent') && s.divide) {
        const ref = s.op === 'damage' ? s.to : s.op === 'prevent' ? s.what : s.on;
        // (An X paid only as the ability resolves is not there to divide when it is announced.)
        const known = typeof s.n === 'number' || (top === 'own' && typeof s.n === 'object' && ('x' in s.n || 'xFrom' in s.n || 'asCast' in s.n || ('minus' in s.n && typeof s.n.minus[0] === 'object' && 'x' in s.n.minus[0] && typeof s.n.minus[1] === 'number') || ('stat' in s.n && s.op === 'damage' && s.n.stat === 'power' && s.n.of.t === 'self') || settled(s.n)));
        if (!top || ref?.t !== 'target' || !known) ok = false;
      }
      if (s.op === 'vote' || s.op === 'secretly') have.add('said');
      if (s.op === 'vote') { for (const n of [...have]) if (n.startsWith(VOTES) || n.startsWith(AGAINST) || n === 'voted') have.delete(n); have.add(VOTES_CAST); if (!s.options) have.add('voted'); for (const o of s.options ?? []) { have.add(VOTES + o); have.add(AGAINST + o); } }
      if (s.op === 'roll') { if (s.keep === 'choose') have.add(ROLLED_OTHER); else have.delete(ROLLED_OTHER); if (s.n === undefined || s.keep || s.total) { have.add(ROLLED); have.delete('dice'); } else { have.delete(ROLLED); have.add('dice'); } }
      if (s.op === 'chooseValue') { have.add(CHOSEN_VALUE); if (s.options?.join() === 'odd,even') have.add('odd'); else have.delete('odd'); }
      if (s.op === 'clash') have.add(CLASH_WON);
      if (s.op === 'flip') have.add(s.faces ? HEADS_UP : FLIPS_WON);
      // Of two branches only one is carried out: each starts from what there was, and what both leave stays (CR 608.2c).
      const apart = EITHER.find(([a, b]) => rec[a] !== undefined && rec[b] !== undefined);
      for (const key of INNER) {
        const inner = rec[key] as EffectIR | undefined;
        if (!inner || key === apart?.[1]) continue;
        const before = new Set(have);
        // "When you do" is an ability of its own, divided as it is put on the stack (CR 603.12a); "If you do" is announced with this one (division.ts).
        visit(inner.steps, key === 'whenYouDo' && s.op === 'may' ? 'own' : key === 'body' && s.op === 'may' ? top : top && ((key === 'ifYouDo' && s.op === 'may') || (key === 'then' && s.op === 'pay')) ? 'inIt' : false);
        if (key !== apart?.[0]) continue;
        const one = have;
        have = before;
        visit((rec[apart[1]] as EffectIR).steps, false);
        have = new Set([...have].filter((x) => one.has(x)));
      }
      // A mode is on the same footing as the instructions around the list (CR 700.2).
      if (s.op === 'modal') for (const m of s.modes) visit(m.steps, top);
    }
  };
  visit(effect.steps, 'own');
  // One divided amount at most, and one target phrase when a condition speaks of a target (it is
  // read before the targets have their numbers).
  const words = JSON.stringify(effect);
  if ((words.match(/"divide":true/g) ?? []).length > 1) return false;
  if (/"cond":\{[^{}]*\{[^{}]*"of":\{"t":"target"/.test(words) && (words.match(/"t":"target"/g) ?? []).length !== 2) return false;
  return ok;
}

/**
 * An amount of a triggered ability that is what it is before anybody divides it (CR 601.2d, 603.3d): "that many", an
 * amount of the event, and what a permanent that died was as it died (CR 603.10a, 608.2h).
 */
const settledBy = (when: Extract<AbilityBody, { kind: 'triggered' }>['when']) => (n: object): boolean => {
  if (when.or) return false;
  if ('bound' in n && n.bound === 'amount') return Object.keys(n).length === 1;
  // What has happened this turn is known as the ability goes on the stack.
  if ('happened' in n) return (n as { who?: unknown }).who === 'you';
  // What is there, and how big ~ is, as the ability goes on the stack: the division is of that much, whatever changes since (CR 601.2d, 603.3d).
  if ('count' in n && Object.keys(n).length === 1 && !/"(?:it|target|bound|linked|result)"|"thatPlayer"/.test(JSON.stringify(n))) return true;
  const of = 'countersOn' in n ? n.countersOn as Ref : 'stat' in n && 'of' in n ? n.of as Ref : null;
  if (when.ev !== 'dies' && (of?.t === 'self' || (of?.t === 'it' && !('noun' in of) && when.filter?.nameIsSelf === true))) return true;
  return when.ev === 'dies' && !when.oneOrMore && (of?.t === 'self' ? when.filter?.nameIsSelf === true : of?.t === 'it');
};

/** Runs the checks; null when a reading has nothing to stand on (the caller leaves the ability unread). */
export function settleChance(body: AbilityBody): AbilityBody | null {
  if (body.kind !== 'spell' && body.kind !== 'activated' && body.kind !== 'triggered') return body;
  const effect: EffectIR = { steps: randomModal(body.effect.steps) };
  // "Whenever you roll a 4 or higher, ... the result": the die the event was about.
  if (!wellFounded(effect, body.kind === 'triggered' && (body.when.ev === 'rolls' || body.when.ev === 'clashes') && !body.when.or ? [body.when.ev === 'rolls' ? ROLLED : CLASH_WON] : [], body.kind === 'triggered' ? settledBy(body.when) : undefined)) return null;
  const out = { ...body, effect } as AbilityBody;
  return out.kind === 'activated' ? { ...out, cost: listedSacrifice(out.cost) } : out;
}
