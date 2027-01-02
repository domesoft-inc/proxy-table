// Swarms: one token object that stands for many alike (GameObject.many), so that a loop or a doubling
// can leave two billion tokens on the table while the state, the view and every rule still handle one thing.
//
// Whatever counts permanents adds howMany / tally (state.ts) in place of 1. What happens to a swarm as a
// whole (a sweeper, an anthem, a declared attack) happens to all of it. What speaks of one permanent (a
// target, a cost, a block, a choice) first takes one out of it: single. That one keeps the id, which the
// player's click, the question and the spell already name; the rest goes on under a new id.
//
// Loops keep some tokens apart from the swarm (LOOSE), so that several can block or be sacrificed at once.
import { clone } from './clone.js';
import { freshId } from './freshIds.js';
import type { AbilityIR } from './ir.js';
import { newId } from './rng.js';
import type { ContinuousEffect, DelayedTrigger, GameObject, GameState, ObjId, Target } from './state.js';
import { findObject, howMany, isSummoningSick, MAX_BATTLEFIELD, readTurnLog, stamp, tally, turnLog } from './state.js';

/** The most tokens a table holds, all swarms together: 2^53 - 1, the last whole number that is exact in JavaScript and JSON. */
export const MAX_SWARM = Number.MAX_SAFE_INTEGER;
/** Tokens left on their own beside a new swarm. */
export const LOOSE = 20;
/** So many alike on their own become a swarm (gather). */
export const CROWD = 100;
/** The most tokens of a swarm that are told apart at once: to choose from, to block with, to draw lots for. */
export const MAX_SWARM_TRIGGERS = 100;

/** A token that was just made stands for so many: what was said of its making says so too, for whoever counts tokens. */
export function madeMany(state: GameState, obj: GameObject, n: number): void {
  setMany(obj, n);
  let at = state.events.length - 1;
  for (; at >= 0; at--) { const e = state.events[at]?.e; if (e?.k === 'created' && e.obj === obj.id) break; }
  const ev = state.events[at];
  // (An event is never changed, since copies of the table share it: a new one takes its place.)
  if (ev && ev.e.k === 'created' && obj.many !== undefined) state.events[at] = { ...ev, e: { ...ev.e, many: obj.many } };
}

/** The last of some tokens just made stands for so many, or as many as the table still holds. */
export function standForRest(state: GameState, last: GameObject, n: number): void {
  const there = tally(state.zones.battlefield.map((id) => state.objects[id] ?? {}));
  madeMany(state, last, Math.min(n, MAX_SWARM - there + 1));   // (It is one of those there already.)
}

/** Sets how many an object stands for. 1 is said by saying nothing. */
export function setMany(obj: { many?: number }, n: number): void {
  if (n > 1) obj.many = Math.min(n, MAX_SWARM); else delete obj.many;
}

/** Keywords that say no more when a permanent has them several times (CR 702): what each of a swarm gives with any other counts for each. */
export const ONCE_IS_ENOUGH: ReadonlySet<string> = new Set(['flying', 'reach', 'firstStrike', 'doubleStrike', 'vigilance', 'trample', 'haste', 'lifelink', 'deathtouch', 'menace', 'hexproof', 'shroud', 'indestructible', 'defender', 'flash', 'fear', 'intimidate', 'skulk', 'shadow', 'horsemanship', 'infect', 'wither', 'protection', 'changeling']);

/** Keywords whose ability speaks of the others beside the one that has it (keywordAbilities.ts; swarmEqual.test.ts looks for any that is missing). */
export const FOR_OTHERS: ReadonlySet<string> = new Set(['battleCry', 'evolve', 'soulbond', 'station', 'saddle']);

/**
 * Whether an ability tells the permanent that has it from the others ("whenever another creature dies"), or changes a rule or an
 * event anew for each: one object cannot stand for many of those. (What a static ability adds is counted for each, statics.ts.)
 */
function speaksOfOthers(a: AbilityIR): boolean {
  const tells = (v: unknown): boolean => (JSON.stringify(v) ?? '').includes('"other":true');
  if (a.kind === 'static') return tells(a.cond) || a.mods.some((m) => ('rule' in m ? tells(m) || !('affected' in m.rule) || !('t' in m.rule.affected) || m.rule.affected.t !== 'self' : tells(m.modify) || (m.modify.k === 'addAbilities' && !('t' in m.affected && m.affected.t === 'self') && !m.modify.abilities.every((x) => x.kind === 'keyword' && ONCE_IS_ENOUGH.has(x.kw)))));
  if (tells(a) || (a.kind === 'keyword' && FOR_OTHERS.has(a.kw))) return true;
  return a.kind === 'replacement' && a.rep.match.what !== 'self';
}

/** What a static ability gives others on top of what they have: nearly always the same whichever effect is the newest (only what takes keywords away can tell). */
const ADDS: ReadonlySet<string> = new Set(['addPT', 'addAbilities']);
/**
 * Whether each of these sets something of other permanents ("creatures are blue"): against another such effect the newest counts,
 * so those that came at different times are not one, as a stack has one time stamp. (Those one instruction makes may be.)
 */
const setsOthers = (obj: GameObject): boolean => [obj.copyOf, obj.tokenDef?.values, obj.tokenDef?.back].some((v) => v?.abilities.some((a) =>
  a.kind === 'static' && a.mods.some((m) => 'modify' in m && !('t' in m.affected && m.affected.t === 'self') && !ADDS.has(m.modify.k))));

/** Whether this can stand for many: a token on the battlefield that nothing ties to one other object, that is not legendary (CR 704.5j), and whose abilities are about itself. */
export const canSwarm = (obj: GameObject): boolean =>
  obj.kind === 'token' && obj.zone === 'battlefield' && obj.attachedTo === null && !obj.paired && !obj.linked && !obj.copyOf?.supertypes.includes('legendary')
  && !(obj.tokenDef?.values.supertypes.includes('legendary') ?? false) && !(obj.tokenDef?.values.types.includes('battle') ?? false)
  && ![obj.copyOf, obj.tokenDef?.values, obj.tokenDef?.back].some((v) => v?.abilities.some(speaksOfOthers));

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Wherever a list or a record names one object, names the other beside it. rest: how many of a remembered swarm the other is. */
function nameBeside(v: unknown, from: ObjId, to: ObjId, rest: number): void {
  if (Array.isArray(v)) {
    if (v.includes(from)) { v.push(to); return; }
    for (const x of [...v] as unknown[]) {
      // The turn's log keeps what entered as it then was: that memory is divided too.
      if (isRecord(x) && x.id === from && typeof x.many === 'number') {
        const other = { ...clone(x), id: to };
        // (It may remember fewer than there are now: what it remembers stays as many.)
        const gone = Math.min(rest, x.many - 1);
        setMany(other as { many?: number }, gone);
        setMany(x, x.many - gone);
        v.push(other);
      } else nameBeside(x, from, to, rest);
    }
  } else if (isRecord(v)) {
    for (const x of Object.values(v)) nameBeside(x, from, to, rest);
    if (Object.hasOwn(v, from)) v[to] = clone(v[from]);
    // Counts of the turn about one object are kept under its id and what is counted (turnFacts.ts): what each has done stays done.
    for (const key of Object.keys(v)) if (key.startsWith(from + ':')) v[to + key.slice(from.length)] = clone(v[key]);
  }
}

const bound = (d: DelayedTrigger, id: ObjId): boolean => JSON.stringify(d.bindings).includes('"' + id + '"');
const locks = (e: ContinuousEffect, id: ObjId): boolean => 'locked' in e.affected && e.affected.locked.includes(id);

/** Whether an effect or a delayed trigger ("exile it at the beginning of the next end step") speaks of this very object. */
export const spokenOf = (state: GameState, id: ObjId): boolean => state.delayed.some((d) => bound(d, id)) || state.effects.some((e) => locks(e, id)) || state.ruleEffects.some((r) => r.objs.includes(id));

/** What instructions do, without what they only read: an amount ("equal to its power"), what deals the damage, what is copied. */
export const doing = (v: unknown): string => JSON.stringify(v, function (this: { op?: unknown }, k, x: unknown) {
  return (k === 'n' && typeof x === 'object') || (k === 'from' && this.op === 'damage') || k === 'copyOf' || k === 'like' ? undefined : x;
}) ?? '';
/** Does something to what the event was about ("it"). */
export const OF_SUBJECT = /"t":"(it|bound)"|"bound":/;

/** Names one more object of a family of bindings: also1, also2, ... */
function nameNext(bindings: DelayedTrigger['bindings'], kind: string, to: ObjId): void {
  let k = 1;
  while (kind + String(k) in bindings) k += 1;
  bindings[kind + String(k)] = { obj: to };
}

/**
 * Of a trigger that speaks of several ("put a counter on them": it with also1, also2, ...; those1, those2, ...; self1, self2, ...), names the other
 * among them, so that it still happens once. false: it speaks of this one alone, or of two in different parts.
 * all: "it" alone is a whole swarm here.
 */
function takeIn(bindings: DelayedTrigger['bindings'], from: ObjId, to: ObjId, all = false): boolean {
  const names = Object.entries(bindings).flatMap(([name, b]) => (b && 'obj' in b && b.obj === from ? [name] : []));
  const family = (name: string): string | null => (/^(those|self)\d+$/.test(name) ? name.replace(/\d+$/, '') : /^also\d+$/.test(name) || (name === 'it' && (all || 'also1' in bindings)) ? 'also' : null);
  const kinds = new Set(names.map(family));
  if (names.length === 0 || kinds.has(null)) return false;
  for (const kind of kinds) nameNext(bindings, kind as string, to);
  return true;
}

/** Everything that speaks of one object and lasts, for another just like it: an effect on that one alone is made again, one on several takes it in. whole: it was a swarm until now, and the other is the rest of it. */
export function speakAlso(state: GameState, from: ObjId, to: ObjId, whole = false): void {
  for (const e of [...state.effects]) {
    if (!('locked' in e.affected) || !locks(e, from)) continue;
    if (e.affected.locked.length > 1) e.affected.locked.push(to);
    else state.effects.push({ ...clone(e), id: newId(state, 'e', (id) => state.effects.some((x) => x.id === id)), affected: { locked: [to] } });
  }
  // Goaded, "can't block this turn", "doesn't untap" (RuleEffect).
  for (const r of state.ruleEffects) if (r.objs.includes(from)) r.objs.push(to);
  // "Put a counter on them", on the stack or being carried out: the other is one of them. What names one alone goes on naming one.
  // A trigger that does something to a swarm does it to each (triggers.ts): where one alone is meant, it was taken out before.
  for (const t of [...state.pendingTriggers, ...state.zones.stack.flatMap((id) => findObject(state, id)?.stack ?? [])]) {
    const { ability, bindings, source } = t;
    takeIn(bindings, from, to, whole && ability?.kind === 'triggered' && OF_SUBJECT.test(doing(ability.effect)));
    // (self1, self2, ...: with "this creature", effects/context.ts.)
    if (whole && source === from && ability?.kind === 'triggered') nameNext(bindings, 'self', to);
  }
  for (const t of state.agenda) {
    const them = 'memo' in t ? (t.memo as { them?: unknown }).them : undefined;
    if (Array.isArray(them) && (whole || them.length > 1) && them.includes(from) && !them.includes(to)) them.push(to);
  }
  for (const d of [...state.delayed]) {
    if (!bound(d, from)) continue;
    if (takeIn(d.bindings, from, to)) continue;
    const bindings = JSON.parse(JSON.stringify(d.bindings).split('"' + from + '"').join('"' + to + '"')) as DelayedTrigger['bindings'];
    state.delayed.push({ ...clone(d), id: newId(state, 'd', (id) => state.delayed.some((x) => x.id === id)), bindings });
  }
}

/** Divides a swarm: the object keeps its id and stands for n; the others go on as a new object, whose id is returned. null: it stands for no more than n. */
export function separate(state: GameState, id: ObjId, n: number): ObjId | null {
  const obj = findObject(state, id);
  if (!obj || n < 1 || howMany(obj) <= n) return null;
  const rest = howMany(obj) - n;
  const to = freshId(state);
  const other = { ...clone(obj), id: to };
  setMany(other, rest);
  setMany(obj, n);
  state.objects[to] = other;
  // A pile of triggers (piles.ts): the others are next to resolve after it.
  if (obj.zone === 'stack') {
    const at = state.zones.stack.indexOf(id);
    state.zones.stack.splice(at, 0, to);
    for (const above of state.zones.stack.slice(at + 1)) (state.objects[above] as GameObject).timestamp = stamp(state);
    return to;
  }
  state.zones.battlefield.splice(state.zones.battlefield.indexOf(id) + 1, 0, to);
  speakAlso(state, id, to, true);
  for (const part of [state.combatRules, state.shields, state.turn.log]) nameBeside(part, id, to, rest);
  divideDone(state, id, to, n);
  // "Once each turn" of a replacement effect (replace.ts): each of them had its own, and so many of those are used.
  const used = state.usedReplacements;
  if (used) for (const key of new Set(used.keys.filter((k) => k.startsWith(id + '#')))) {
    let kept = 0;
    used.keys = used.keys.map((k) => (k === key && ++kept > n ? to + key.slice(id.length) : k));
  }
  // Attacks that were said and wait for an answer (exert, enlist, a cost): all of them still attack (combat.ts).
  for (const t of state.agenda) if (t.k === 'declareAttackers' && 'memo' in t) {
    const { attacks, exert, exclude } = t.memo as { attacks?: { id: ObjId }[]; exert?: ObjId[]; exclude?: ObjId[] };
    const at = attacks?.findIndex((a) => a.id === id) ?? -1;
    if (attacks && at >= 0) attacks.splice(at + 1, 0, { ...clone(attacks[at] as { id: ObjId }), id: to });
    for (const list of [exert, exclude]) if (list?.includes(id)) list.push(to);
  }
  const combat = state.turn.combat;
  if (combat) {
    // Attacking, blocked or not, the same as before; who blocks it blocks the one that kept the id.
    const { attackers, blockers, ...lists } = combat;
    nameBeside(lists, id, to, rest);
    for (const list of [attackers, blockers] as { id: ObjId }[][]) {
      const at = list.findIndex((x) => x.id === id);
      if (at >= 0) list.splice(at + 1, 0, { ...clone(list[at] as { id: ObjId }), id: to });
    }
    const said = combat.declared?.find((x) => x.obj === id);
    if (said) combat.declared?.push({ ...said, obj: to });
  }
  return to;
}

/** "Do this only once each turn": whether it was done as often as there are of the one the ability is of (turnFacts.ts counts it). */
export const doneForAll = (state: GameState, key: string, source: ObjId | null, was: { many?: number } | null = null): boolean =>
  (readTurnLog(state)?.counts?.[key] ?? 0) >= howMany((source === null ? undefined : findObject(state, source)) ?? was);
export function noteDone(state: GameState, key: string): void { const counts = (turnLog(state).counts ??= {}); counts[key] = (counts[key] ?? 0) + 1; }

const DONE = ':done';
/** A swarm was divided: what it did of "only once each turn" is one use of one token each, so the uses are divided too, and not had twice. */
function divideDone(state: GameState, id: ObjId, to: ObjId, n: number): void {
  const counts = state.turn.log?.counts;
  if (!counts) return;
  const put = (key: string, used: number): void => { if (used > 0) counts[key] = used; else delete counts[key]; };
  for (const [key, used] of Object.entries(counts)) {
    if (!key.startsWith(id + ':') || !key.endsWith(DONE)) continue;
    put(key, Math.min(used, n));
    put(to + key.slice(id.length), used - Math.min(used, n));
  }
}

/** From here on the id is one permanent: the others of its swarm go on under another. */
export function single(state: GameState, id: ObjId): void {
  if (howMany(findObject(state, id)) > 1) separate(state, id, 1);
}

/** These, each followed by the tokens that dividing takes out of it: a list of what an effect speaks of keeps them all. */
export function withParts(state: GameState, ids: readonly ObjId[], divide: () => void): ObjId[] {
  const before = new Set(state.zones.battlefield);
  divide();
  // (A part is put right behind what it came off: separate.)
  const parts = new Map<ObjId, ObjId[]>();
  let of: ObjId | null = null;
  for (const id of state.zones.battlefield) {
    if (before.has(id)) of = id;
    else if (of !== null) parts.set(of, [...(parts.get(of) ?? []), id]);
  }
  return ids.flatMap((id) => [id, ...(parts.get(id) ?? [])]);
}

/** Takes up to n single tokens out of each swarm among these, so that a player who has to choose n has them to choose. */
export function loosen(state: GameState, ids: readonly ObjId[], n: number, most = MAX_SWARM_TRIGGERS): boolean {
  let any = false;
  for (const id of ids) {
    let at: ObjId | null = id;
    for (let i = 0; at !== null && i < Math.min(n, most); i++) {
      at = separate(state, at, 1);
      any ||= at !== null;
    }
  }
  return any;
}

/**
 * The same where there may be many swarms, and n may be large: the swarms share MAX_BATTLEFIELD between them, so that a question
 * never fills the table. Where a swarm is too small for its share the others give more, until each of these lists has n to
 * choose from, or all it stands for: then there are also enough for several choices of n together, whatever they have in common.
 */
export function loosenShared(state: GameState, lists: readonly (readonly ObjId[])[], n: number): void {
  const want = Math.min(n, MAX_BATTLEFIELD);
  /** Of each swarm: the part that is still together, and how many were taken out of it. */
  const swarms = new Map(lists.flat().filter((id) => howMany(findObject(state, id)) > 1).map((id) => [id, { rest: id, out: 0 }]));
  const take = (s: { rest: ObjId; out: number }, k: number): void => {
    for (let i = 0; i < k; i++) {
      const rest = separate(state, s.rest, 1);
      if (rest === null) return;
      s.rest = rest;
      s.out += 1;
    }
  };
  const share = Math.min(want, Math.max(1, Math.floor(MAX_BATTLEFIELD / Math.max(1, swarms.size))));
  for (const s of swarms.values()) take(s, share);
  const left = (s: { rest: ObjId }): number => howMany(findObject(state, s.rest)) - 1;
  for (const list of lists) {
    const its = list.flatMap((id) => swarms.get(id) ?? []).sort((a, b) => left(b) - left(a));
    let short = want - list.length - its.reduce((sum, s) => sum + s.out, 0);
    for (const s of its) {
      if (short <= 0) break;
      const k = Math.min(short, left(s));
      take(s, k);
      short -= k;
    }
  }
}

/**
 * Makes ready the permanents a player must choose n of. Up to MAX_SWARM_TRIGGERS of them are chosen one
 * by one, so that many are taken out of each swarm. Of more than that the rest is not asked about: it
 * comes off the biggest swarms, whose tokens are all alike. Returns those parts, which are chosen already.
 */
export function readyToChoose(state: GameState, ids: readonly ObjId[], n: number): ObjId[] {
  const swarms = ids.map((id) => findObject(state, id)).filter((o): o is GameObject => howMany(o) > 1).sort((a, b) => howMany(b) - howMany(a));
  // Every one of them has to be chosen: there is nothing to divide.
  if (swarms.length === 0 || tally(ids.map((id) => findObject(state, id) ?? {})) <= n) return [];
  const lots: ObjId[] = [];
  const left: ObjId[] = [];
  let over = n - MAX_SWARM_TRIGGERS;
  for (const { id, many } of swarms) {
    if (over <= 0) { left.push(id); continue; }
    const rest = separate(state, id, over);
    lots.push(id);
    if (rest !== null) left.push(rest);
    over -= Math.min(over, many ?? 1);
  }
  loosenShared(state, [left], Math.min(n, MAX_SWARM_TRIGGERS));
  return lots;
}

/**
 * What was chosen already (readyToChoose), once the player has answered: still want of them, also when a fix divided
 * one of them meanwhile. What is missing comes off the others, which are alike; spare: what the player chose themself.
 */
export function refill(state: GameState, lot: readonly ObjId[], want: number, among: readonly ObjId[], spare: readonly ObjId[]): ObjId[] {
  const out = lot.filter((id) => among.includes(id));
  const size = (id: ObjId): number => howMany(findObject(state, id));
  let short = want - out.reduce((n, id) => n + size(id), 0);
  for (const id of among.filter((x) => !out.includes(x) && !spare.includes(x)).sort((a, b) => size(b) - size(a))) {
    if (short <= 0) break;
    separate(state, id, short);
    out.push(id);
    short -= size(id);
  }
  return out;
}

/** How many a player who may choose up to n is shown one by one: n, or a good many where there is no such number ("any number of"). */
export const shownOf = (n: number): number => (n <= MAX_BATTLEFIELD ? n : MAX_SWARM_TRIGGERS);

/** The swarms an answer or an action names, wherever in it. */
export function singleAll(state: GameState, v: unknown): void {
  if (typeof v === 'string') single(state, v);
  else if (Array.isArray(v)) for (const x of v) singleAll(state, x);
  else if (isRecord(v)) for (const x of Object.values(v)) singleAll(state, x);
}

/**
 * What the turn has counted about each object (turnFacts.ts), as words to compare: two that did different things are not alike.
 * pooled: also the uses a swarm has of "only once each turn", which say nothing of one token of it.
 */
export function countedOf(state: GameState, pooled = true): Map<ObjId, string> {
  const out = new Map<ObjId, string>();
  for (const [key, n] of Object.entries(state.turn.log?.counts ?? {}).sort(([a], [b]) => (a < b ? -1 : 1))) {
    const at = key.indexOf(':');
    if (at > 0 && (pooled || !key.endsWith(DONE))) out.set(key.slice(0, at), (out.get(key.slice(0, at)) ?? '') + key.slice(at) + '=' + n);
  }
  return out;
}

/** Every id something speaks of, but for the object itself, its place on the battlefield, and what is only remembered. */
function idsSpokenOf(state: GameState): Set<string> {
  const found = new Set<string>();
  const walk = (v: unknown): void => {
    if (typeof v === 'string') found.add(v);
    else if (Array.isArray(v)) for (const x of v) walk(x);
    else if (isRecord(v)) for (const [k, x] of Object.entries(v)) { found.add(k); walk(x); }
  };
  const { objects, zones, events: _events, loops: _loops, turn, ...rest } = state;
  walk(rest);
  walk(Object.values(objects).map(({ id: _id, ...obj }) => obj));
  walk({ ...zones, battlefield: [] });
  // That it entered this turn is told apart in gather; anything else the turn knows of one of them is its own.
  const { log, ...now } = turn;
  walk(now);
  if (log) {
    const { entered: _entered, asEntered: _asEntered, ...more } = log;
    walk(more);
  }
  return found;
}

/** Nothing is being asked, cast, resolved or fought that could name one of the tokens. */
const atRest = (state: GameState, onStack = false): boolean => state.stage === 'playing' && state.pending === null && state.casting === null && state.agenda.length === 0 && state.pendingTriggers.length === 0
  && (onStack || state.zones.stack.length === 0) && state.turn.combat === null && state.loops?.run === undefined;

/** All that tells a token from another but its id, its time stamp and how many it stands for (gather). */
function lookOf(state: GameState, o: GameObject, entered: ReadonlySet<ObjId>, counted: ReadonlyMap<ObjId, string>): string {
  const { echoTurn, many: _many, ...rest } = o;   // (Of an earlier turn it says nothing any more.)
  return JSON.stringify({ ...rest, id: '', timestamp: 0, controlSinceTurn: isSummoningSick(state, o) ? o.controlSinceTurn : 0 }) + entered.has(o.id) + (echoTurn === state.turn.number) + (counted.get(o.id) ?? '');
}

/** How many stay on their own beside a swarm of these, by whether they make mana. */
const looseOf = (o: GameObject, mana: MakesMana): number => (mana(o.id) ? CROWD : LOOSE);
export type MakesMana = (id: ObjId) => boolean;

/**
 * Makes one swarm of tokens that came one by one, once more than CROWD are alike: a table with hundreds
 * of them stays as quick as any. LOOSE stay on their own. Alike is alike in everything but id, time stamp
 * and, past summoning sickness (CR 302.6), the turn it came; and nothing on the table may speak of one of
 * them. Only for a table at rest: a question, a spell or a combat may name any of them. since: between two of a pile of
 * triggers (piles.ts), where what waits on the stack is looked through for names like all the rest; a swarm that came since this
 * time stamp takes in those that come after it.
 */
export function gather(state: GameState, mana: MakesMana = () => false, since?: number): void {
  if (!atRest(state, since !== undefined) || state.zones.battlefield.length <= CROWD) return;
  const alone = state.zones.battlefield.map((id) => state.objects[id] as GameObject).filter((o) => (o.many === undefined || (since !== undefined && o.timestamp >= since)) && canSwarm(o) && !setsOthers(o));
  if (alone.length <= CROWD) return;
  const named = idsSpokenOf(state);
  const entered = new Set(state.turn.log?.entered ?? []);
  const counted = countedOf(state);
  const alike = new Map<string, GameObject[]>();
  for (const o of alone) {
    if (named.has(o.id)) continue;
    // (A swarm has the uses of all its tokens together: with any it stays as it is.)
    if (o.many !== undefined && counted.has(o.id)) continue;
    const { echoTurn, many: _many, ...rest } = o;   // (Of an earlier turn it says nothing any more.)
    const key = JSON.stringify({ ...rest, id: '', timestamp: 0, controlSinceTurn: isSummoningSick(state, o) ? o.controlSinceTurn : 0 }) + entered.has(o.id) + (echoTurn === state.turn.number) + (counted.get(o.id) ?? '');
    const same = alike.get(key);
    if (same) same.push(o); else alike.set(key, [o]);
  }
  const gone = new Set<ObjId>();
  for (const same of alike.values()) {
    if (same.length <= CROWD) continue;
    const rest = [...same.filter((o) => o.many === undefined).slice(looseOf(same[0] as GameObject, mana)), ...same.filter((o) => o.many !== undefined)];
    const one = since === undefined ? rest[0] : rest.find((o) => o.many !== undefined) ?? rest.at(-1);
    if (!one) continue;
    const others = rest.filter((o) => o !== one);
    setMany(one, tally(rest));
    // (Each of them had its own use of "only once each turn": the swarm has all of those.)
    const counts = state.turn.log?.counts ?? {};
    for (const key of Object.keys(counts)) if (key.startsWith(one.id + ':') && key.endsWith(DONE)) counts[key] = (counts[key] as number) * (1 + others.length);
    for (const o of others) { delete state.objects[o.id]; gone.add(o.id); }
  }
  // (What the turn remembers of those that entered stays as it is: it counts the same, one by one.)
  if (gone.size > 0) state.zones.battlefield = state.zones.battlefield.filter((id) => !gone.has(id));
}

/**
 * Before targets are chosen (CR 601.2c, 603.3d): takes as many out of each swarm among what is legal as could be chosen, less those like it that stand
 * alone and that nothing targets yet. Several triggers at once each take some, with no rest between them for topUp. true: what is legal has changed.
 */
export function loosenTargets(state: GameState, reqs: readonly { max: number }[], legal: readonly (readonly Target[])[]): boolean {
  const want = Math.min(CROWD, reqs.reduce((n, r) => n + r.max, 0));
  const ids = [...new Set(legal.flatMap((list) => list.flatMap((t) => ('obj' in t ? [t.obj] : []))))];
  const swarms = ids.filter((id) => findObject(state, id)?.zone === 'battlefield' && howMany(findObject(state, id)) > 1);
  if (want < 2 || swarms.length === 0) return false;
  const entered = new Set(state.turn.log?.entered ?? []);
  const counted = countedOf(state, false);
  const aimed = new Set(state.zones.stack.flatMap((s) => (state.objects[s]?.stack?.targets ?? []).flat().flatMap((t) => ('obj' in t ? [t.obj] : []))));
  const look = (id: ObjId): string => lookOf(state, state.objects[id] as GameObject, entered, counted);
  const free = new Map<string, number>();
  for (const id of ids) if (!swarms.includes(id) && !aimed.has(id) && findObject(state, id)?.kind === 'token') free.set(look(id), (free.get(look(id)) ?? 0) + 1);
  let any = false;
  // (What is left of it can be chosen too, and is one more.)
  for (const id of swarms) any = loosen(state, [id], Math.min(want - (free.get(look(id)) ?? 0) - 1, MAX_BATTLEFIELD - state.zones.battlefield.length), CROWD) || any;
  return any;
}

/**
 * Keeps LOOSE of a swarm's tokens beside it, also once those there were are used up: a spell with several targets, convoke, crew
 * and a payment take tokens that are on their own. Of those that make mana a whole CROWD, for the big payments. At rest only, as gather.
 */
export function topUp(state: GameState, mana: MakesMana): void {
  if (!atRest(state)) return;
  const swarms = state.zones.battlefield.map((id) => state.objects[id] as GameObject).filter((o) => o.many !== undefined)
    .sort((a, b) => howMany(b) - howMany(a));   // (Out of the biggest: one a player divided off stays as they made it.)
  if (swarms.length === 0) return;
  const entered = new Set(state.turn.log?.entered ?? []);
  const counted = countedOf(state, false);
  const beside = new Map<string, number>();
  for (const id of state.zones.battlefield) {
    const o = state.objects[id] as GameObject;
    if (o.kind === 'token' && o.many === undefined) { const key = lookOf(state, o, entered, counted); beside.set(key, (beside.get(key) ?? 0) + 1); }
  }
  for (const o of swarms) {
    const key = lookOf(state, o, entered, counted);
    const there = beside.get(key) ?? 0;
    const room = MAX_BATTLEFIELD - state.zones.battlefield.length;
    const more = Math.min(looseOf(o, mana) - there, room);
    if (more <= 0) continue;
    // The swarm keeps its id.
    const part = howMany(o) > more ? separate(state, o.id, howMany(o) - more) : o.id;
    if (part !== null) loosen(state, [part], more, CROWD);
    beside.set(key, there + more);
  }
}

/** So many of a swarm's tokens, one after the other, that each dealt n. */
export type Share = [n: number, tokens: number];

export const sumOf = (shares: readonly Share[]): number => shares.reduce((sum, [n, k]) => sum + n * k, 0);

/** n dealt by so many between them, each the same. */
export const evenly = (n: number, tokens: number): Share[] => divided(0, n, Math.ceil(n / tokens)).shares;

/** Only what those of them dealt that are allowed for: runs of so many tokens each, from the first. */
export function onlyThose(shares: readonly Share[], allowed: readonly (readonly [boolean, number])[]): Share[] {
  let at = 0;
  const off = allowed.flatMap(([yes, k]): Share[] => { const start = at; at += k; return yes ? [] : [[start, k]]; });
  let from = 0;
  return shares.flatMap(([n, k]): Share[] => {
    const out: Share[] = [];
    const end = from + k;
    for (const [start, many] of off) {
      const a = Math.max(from, start);
      const b = Math.min(end, start + many);
      if (a >= b) continue;
      if (a > from) out.push([n, a - from]);
      out.push([0, b - a]);
      from = b;
    }
    if (end > from) out.push([n, end - from]);
    from = end;
    return out;
  });
}

/** What some of a swarm's tokens dealt (the first of them at place at), added to what each dealt before. */
export function addShares(had: readonly Share[], at: number, more: readonly Share[]): Share[] {
  const out: Share[] = [];
  const a = had.map((x): Share => [...x]);
  const b: Share[] = [[0, at], ...more.map((x): Share => [...x])];
  while (a[0] || b[0]) {
    const x: Share = a[0] ?? [0, Infinity];
    const y: Share = b[0] ?? [0, Infinity];
    const k = Math.min(x[1], y[1]);
    if (k > 0) out.push([x[0] + y[0], k]);
    for (const list of [a, b]) if (list[0] && (list[0][1] -= k) <= 0) list.shift();
  }
  return out;
}

/** Tokens that deal each apiece divide it: who deals the n that come after the first start of it, and how much each. */
export function divided(start: number, n: number, each: number): { at: number; shares: Share[]; sources: number } {
  const first = Math.min(n, each - (start % each));
  const full = Math.floor((n - first) / each);
  const shares = ([[first, 1], [each, full], [n - first - full * each, 1]] as Share[]).filter(([x, k]) => x > 0 && k > 0);
  return { at: Math.floor(start / each), shares, sources: shares.reduce((sum, [, k]) => sum + k, 0) };
}

/** An amount for each of so many, kept to what is exact. */
export const forEach = (n: number, d: { many?: number } | null | undefined): number => Math.min(Number.MAX_SAFE_INTEGER, n * howMany(d));
