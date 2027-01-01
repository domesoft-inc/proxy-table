// Subjects the plain clauses do not take: "~ also gains trample until end of turn" (the word adds
// nothing) and "They gain haste until end of turn" (the objects the instruction before was about,
// CR 608.2c). Each is read by the clause it becomes once the word is out of the way; effect.ts
// lists them among its clauses.
import type { StepIR } from '../../ir.js';
import type { Token } from '../lexer.js';
import type { P } from './kit.js';
import { lit } from './kit.js';
import { becomeAcross } from './become.js';
import { clause } from './effect.js';

type Steps = StepIR[];

/** "<subject> also gains ...", "<subject> also gets ...": read without the "also". */
const alsoClause: P<Steps> = (t, i, c) => {
  for (let k = i + 1; k < Math.min(t.length, i + 6); k++) {
    const tk = t[k];
    if (!tk || tk.k !== 'word' || tk.w !== 'also') continue;
    const verb = t[k + 1];
    if (!verb || verb.k !== 'word' || !['gains', 'gain', 'gets', 'get', 'has', 'have'].includes(verb.w)) return null;
    const r = clause([...t.slice(0, k), ...t.slice(k + 1)], i, c);
    return r && r.i > k ? { v: r.v, i: r.i + 1 } : null;
  }
  return null;
};

/** What "they" may be said of here: only things done to objects, never to players ("they gain 2 life" is somebody). */
const OF_OBJECTS: readonly string[] = ['pump', 'grant', 'rule', 'become'];

/** Verbs a sentence begins with when it is an instruction about objects, which "They" in the next sentence then are. */
const OBJECT_VERBS: ReadonlySet<string> = new Set(['untap', 'tap', 'create', 'return', 'put']);

/**
 * Whether the sentence before position i is such an instruction, begun right after a full stop or
 * a cost's colon. After a trigger's event ("Whenever one or more creatures attack, they gain ...")
 * "they" are the things of the event, of which the engine knows one: not read.
 */
function afterObjects(t: readonly Token[], i: number): boolean {
  // Or in the same sentence: "put a +1/+1 counter on each creature you control and they gain vigilance until end of turn".
  const stop = t[i - 1];
  if (!stop || !((stop.k === 'punct' && stop.p === '.') || (stop.k === 'word' && stop.w === 'and'))) return false;
  let j = i - 2;
  while (j >= 0) {
    const tk = t[j] as Token;
    if (tk.k === 'punct' && (tk.p === '.' || tk.p === ':')) break;
    j -= 1;
  }
  // "Whenever you cast a white spell, put a +1/+1 counter on each legendary creature you control. They gain ...": the instruction is what follows the event.
  const opens = t[j + 1];
  if (opens && opens.k === 'word' && ['when', 'whenever', 'at'].includes(opens.w)) {
    const comma = t.findIndex((x, k) => k > j && k < i && x.k === 'punct' && x.p === ',');
    if (comma < 0) return false;
    j = comma;
  }
  const first = t[j + 1];
  if (!first || first.k !== 'word') return false;
  if (OBJECT_VERBS.has(first.w)) return true;
  const second = t[j + 2];
  return first.w === 'gain' && second !== undefined && second.k === 'word' && second.w === 'control';
}

/** "They gain haste until end of turn", "they get +1/+1 until end of turn": "they" is "it" of more than one. */
const theyClause: P<Steps> = (t, i, c) => {
  const tk = t[i];
  if (!tk || tk.k !== 'word' || tk.w !== 'they' || !afterObjects(t, i)) return null;
  const it: Token = { k: 'word', w: 'them', raw: 'them', from: tk.from, to: tk.to };
  const r = clause([...t.slice(0, i), it, ...t.slice(i + 1)], i, c);
  if (!r || r.v.length === 0 || !r.v.every((s) => OF_OBJECTS.includes(s.op) && 'what' in s && typeof s.what === 'object' && s.what.t === 'it')) return null;
  return r;
};

export const subjectClauses: P<Steps>[] = [alsoClause, theyClause];

const thoseLands = lit('those lands');
/** "Untap up to two target lands. They become 5/5 Elemental creatures. They're still lands." (CR 205.1b): "they", and "those lands", also right after a search that put them there. */
export const theyBecomeAcross: P<Steps> = (t, i, c) => {
  const tk = t[i];
  if (!tk || tk.k !== 'word' || (tk.w !== 'they' && tk.w !== 'those')) return null;
  const words = tk.w === 'they' ? 1 : thoseLands(t, i, c) ? 2 : 0;
  if (words === 0 || !(afterObjects(t, i) || (words === 2 && afterFound(t, i)))) return null;
  const it: Token = { k: 'word', w: 'them', raw: 'them', from: tk.from, to: tk.to };
  const r = becomeAcross([...t.slice(0, i), it, ...t.slice(i + words)], i, c);
  return r && r.v.every((s) => s.op === 'become' && s.what.t === 'it') ? { v: r.v, i: r.i + words - 1 } : null;
};
/** "Search your library for any number of basic land cards, put them onto the battlefield, then shuffle." right before. */
function afterFound(t: readonly Token[], i: number): boolean {
  let j = i - 2;
  while (j >= 0) { const x = t[j] as Token; if (x.k === 'punct' && (x.p === '.' || x.p === ':')) break; j -= 1; }
  const first = t[j + 1];
  return first?.k === 'word' && first.w === 'search' && t.slice(j + 1, i).some((x) => x.k === 'word' && x.w === 'battlefield');
}
