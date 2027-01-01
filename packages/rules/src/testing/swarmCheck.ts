// The automatic check of stacks (swarm.ts, docs/RULES-ENGINE.md section 2.7): a card's words are played on a table where
// each side's tokens are a stack with some beside it, and on one where the same tokens stand one by one.
// The same things are done on both, with the same choices, and what came of it is compared. It knows nothing of what
// the words should do: that the result of the single tokens is right is for the other tests to say.
import type { Action } from '../actions.js';
import { validateAnswer } from '../answers.js';
import { chars } from '../characteristics.js';
import { clone } from '../clone.js';
import { apply, defaultAnswer, waitingOn } from '../engine.js';
import type { AbilityIR } from '../ir.js';
import type { CardLibrary } from '../library.js';
import { printedName } from '../library.js';
import type { Answer, Prompt } from '../prompts.js';
import type { GameState, ObjId, Seat, Target } from '../state.js';
import { findObject, howMany, invariants, isSummoningSick } from '../state.js';
import { canSwarm, loosen, setMany, spokenOf } from '../swarm.js';
import { viewFor } from '../view.js';
import { everyoneStopsEverywhere, stopNowhere } from './harness.js';
import { readCard } from './play.js';
import { basic, creature, scenario, token, type CardSpec } from './scenario.js';

/** A card of a test: its type line, its words, its size. */
export interface Wording { type: string; text: string; pt?: string }

const STRING = /'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"/.source;
const unquote = (s: string): string => s.slice(1, -1).replace(/\\(?:u\{([0-9a-fA-F]+)\}|u([0-9a-fA-F]{4})|(.))/g, (_m, a?: string, b?: string, c?: string) => (a ?? b ? String.fromCodePoint(parseInt((a ?? b) as string, 16)) : c === 'n' ? '\n' : c ?? ''));

/** The words of every card a test file writes: readCard(name, type, cost, text, size), and any sentence that is a card's text by itself. */
export function wordingsIn(source: string): Wording[] {
  const call = new RegExp('(?:readCard|written)\\(\\s*(' + STRING + ')\\s*,\\s*(' + STRING + ')\\s*,\\s*(' + STRING + ')\\s*,\\s*(' + STRING + ')(?:\\s*,\\s*(?:\\{ pt: )?(' + STRING + '))?', 'g');
  const out: Wording[] = [];
  for (const m of source.matchAll(call)) {
    const [name, type, , text, pt] = m.slice(1).map((s) => (s === undefined ? '' : unquote(s))) as [string, string, string, string, string];
    // (Its own name is said as "this ...": the words are also given to other things.)
    const noun = type.split(' \u{2014} ')[0]!.split(' ').pop()!.toLowerCase();
    if (text !== '') out.push({ type, text: text.split(name).join('this ' + (/instant|sorcery/.test(noun) ? 'spell' : noun)).replace(/(^|\n|[.:"] )this /g, (_x, a: string) => a + 'This '), ...(pt ? { pt } : {}) });
  }
  const said = new Set(out.map((w) => w.text));
  for (const m of source.matchAll(new RegExp(STRING, 'g'))) {
    const text = unquote(m[0]);
    if (said.has(text) || !/^[A-Z{].* .*[.")]$/s.test(text) || text.length > 600) continue;
    said.add(text);
    out.push({ type: 'Artifact', text });
  }
  return out;
}

/** What happens to the tables after the words are there. */
export const HAPPENS: Record<string, string> = {
  tap: '{0}: Tap all creatures. Untap all creatures you control.',
  ping: '{0}: Each creature you control deals 1 damage to each opponent.',
  hurt: '{0}: This artifact deals 1 damage to each creature.',
  counter: '{0}: Put a +1/+1 counter on each creature.',
  make: '{0}: Create two 1/1 green Frog creature tokens.',
  die: '{0}: Destroy all creatures.',
  exile: '{0}: Exile all creatures.',
  bounce: "{0}: Return all creatures to their owners' hands.",
  sacrifice: '{0}: Each player sacrifices three creatures.',
  target: '{0}: Two target creatures you control each get +1/+1 until end of turn.',
  life: '{0}: Each player gains 2 life. Each player loses 1 life.',
  draw: '{0}: Each player draws a card. Each player discards a card.',
};
/** charge: an attack from the beginning of combat on, before anything makes more of a stack stand alone. */
export const DEEDS = ['use', 'cast', 'attack', 'charge', 'defend', 'turn', ...Object.keys(HAPPENS)] as const;
export type Deed = (typeof DEEDS)[number];
/** beside: a card next to the tokens has the words. own: each token has them printed. given: a card gives them to each token. spell: they are cast. */
export type Way = 'beside' | 'own' | 'given' | 'spell';

/** So many stand alone beside each stack as it starts. (An action that leaves the table at rest makes that swarm.ts LOOSE: for a fight a stack needs more than those.) */
const LOOSE_HERE = 4;

const made = new Map<string, CardSpec | null>();
function card(name: string, type: string, cost: string, text: string, pt?: string): CardSpec | null {
  const key = [name, type, text, pt].join('|');
  let c = made.get(key);
  if (c === undefined) {
    try { c = readCard(name, type, cost, text, pt); } catch { c = null; }
    made.set(key, c);
  }
  return c;
}

/** The card that stands for the words used this way, or null where that makes no card the engine reads. */
function hostOf(w: Wording, way: Way): { host: CardSpec | null; own?: AbilityIR[] } | null {
  const spell = /Instant|Sorcery/.test(w.type);
  if (way === 'spell') {
    const host = card('Host', spell ? w.type : 'Sorcery', '{0}', w.text);
    return host && host.extra.some((a) => a.kind === 'spell') ? { host } : null;
  }
  if (spell) return null;
  const size = /Creature/.test(w.type) ? w.pt ?? '2/2' : undefined;
  if (way === 'beside') { const host = card('Host', w.type, '{0}', w.text, size); return host && host.extra.every((a) => a.kind !== 'spell') ? { host } : null; }
  if (way === 'own') { const host = card('Host', 'Creature', '{0}', w.text.replace(/\bthis (artifact|enchantment|land|permanent)\b/gi, 'this creature'), '1/1'); return host && host.extra.every((a) => a.kind !== 'spell') ? { host: null, own: host.extra } : null; }
  if (/["\n]/.test(w.text)) return null;
  const host = card('Host', 'Enchantment', '{0}', 'Creatures you control have "' + w.text.replace(/\bthis (artifact|enchantment|land|permanent)\b/gi, 'this creature') + '"');
  return host ? { host } : null;
}

export interface Played { sum: Record<string, unknown>; notes: string[]; stopped: string | null }
interface Table { state: GameState; lib: CardLibrary; stopped: string | null; notes: string[] }

/** All that tells one object from another to a player who looks at the table. */
function look(t: Table, id: ObjId): string {
  const o = findObject(t.state, id);
  if (!o) return 'gone';
  const d = chars(t.state, t.lib, id);
  const combat = t.state.turn.combat;
  return [o.kind === 'token' ? '1' : '2', d.name, o.zone, d.controller, d.power + '/' + d.toughness, d.types.join(' '), d.subtypes.join(' '), d.colors.join(''), [...d.keywords].sort().join(' '), d.abilities.filter((a) => a.ir.kind !== 'keyword').length, d.tapped ? 'tapped' : '', JSON.stringify(Object.entries(d.counters).filter(([, n]) => n > 0).sort()), d.damage,
    combat?.attackers.some((a) => a.id === id) ? 'attacking' : '', combat?.blockers.some((a) => a.id === id) ? 'blocking' : ''].join('|');
}
/** The same order on both tables: by looks, then what something speaks of after what nothing does, then the single ones first. */
const order = (t: Table, ids: readonly ObjId[], by: ObjId | null = null): ObjId[] => {
  const source = by === null ? null : findObject(t.state, by)?.stack?.source ?? by;
  const hit = new Set(t.state.turn.combat?.blockers.flatMap((b) => b.blocking));
  // (How often and, by place, as which target.)
  const aims = t.state.zones.stack.flatMap((s) => (t.state.objects[s]?.stack?.targets ?? []).flatMap((list, i) => list.flatMap((x) => ('obj' in x ? [x.obj + ':' + i] : []))));
  const aimed = (id: ObjId): string => { const at = aims.filter((a) => a.startsWith(id + ':')).map((a) => a.slice(id.length + 1)).sort(); return String(at.length).padStart(3, '0') + at.join(''); };
  const keys = new Map(ids.map((id) => [id, [look(t, id) + '|' + [id === source && howMany(t.state.objects[id]) === 1, spokenOf(t.state, id), hit.has(id), isSummoningSick(t.state, t.state.objects[id]!)].map(Number).join('') + aimed(id), howMany(findObject(t.state, id))] as const]));
  return [...ids].sort((a, b) => { const [x, n] = keys.get(a)!; const [y, m] = keys.get(b)!; return x < y ? -1 : x > y ? 1 : n - m; });
};

/** The same choice on both tables: by what the things are, never by where they stand. */
function choose(t: Table, p: Prompt): Answer {
  const b = p.body;
  let a: Answer | null = null;
  if (b.k === 'chooseObjects') {
    const n = b.whole || b.min === b.max || b.max === b.from.length ? b.max : Math.min(b.max, Math.max(b.min, 3));
    // (All where all may be taken. Else so many tokens: a stack that is too many is passed over.)
    let left = n;
    const objs = order(t, b.from, p.for);
    a = { k: 'chooseObjects', objs: b.whole || b.min === b.max || b.max === b.from.length ? objs.slice(0, n) : objs.filter((id) => { const k = howMany(findObject(t.state, id)); if (k > left) return false; left -= k; return true; }) };
  } else if (b.k === 'targets') {
    const taken = new Set<string>();
    a = { k: 'targets', chosen: b.reqs.map((r, i) => {
      const objs = (b.legal[i] ?? []).flatMap((x) => ('obj' in x ? [x.obj] : []));
      const all: Target[] = [...order(t, objs).map((obj) => ({ obj })), ...(b.legal[i] ?? []).filter((x) => 'player' in x).sort((x, y) => ('player' in x && 'player' in y ? y.player - x.player : 0))];
      const free = all.filter((x) => !taken.has(JSON.stringify(x)));
      const mine = free.slice(0, Math.max(r.min, Math.min(r.max, 3)));
      for (const x of mine) taken.add(JSON.stringify(x));
      return mine;
    }) };
  } else if (b.k === 'yesNo') a = { k: 'yesNo', yes: true };
  else if (b.k === 'x') a = { k: 'x', x: Math.max(b.min ?? 0, Math.min(b.max ?? 2, 2)) };
  else if (b.k === 'chooseNumber') a = { k: 'chooseNumber', n: b.max <= 20 ? b.max : Math.max(b.min, 2) };
  else if (b.k === 'attackers') a = { k: 'attackers', attacks: b.options.flatMap((o) => { const target = o.targets.find((x, i) => 'player' in x && !o.costs?.[i]); return target ? [{ id: o.id, target }] : []; }) };
  else if (b.k === 'blockers') {
    // Up to three of them block one each, and two more the first again.
    const one = (ids: readonly ObjId[]): ObjId[] => order(t, ids).filter((id) => howMany(findObject(t.state, id)) === 1);
    const who = one(b.options.filter((o) => o.cost === undefined).map((o) => o.id));
    const met = one([...new Set(b.options.flatMap((o) => o.canBlock))]);
    const blocks = who.slice(0, 5).flatMap((id, i) => { const x = met[i < 3 ? i : 0]; return x !== undefined && b.options.find((o) => o.id === id)?.canBlock.includes(x) ? [{ id, attackers: [x] }] : []; });
    a = { k: 'blockers', blocks };
  }
  return a && validateAnswer(t.state, t.lib, p, a) === null ? a : p.default;
}

const MOST = 1500;
function act(t: Table, seat: Seat, action: Action): void {
  const from = t.state.eventSeq;
  const r = apply(t.state, t.lib, seat, action, t.state.v);
  if (!r.ok) { t.stopped = 'refused ' + action.t + (action.t === 'answer' ? ' ' + action.answer.k : '') + ': ' + r.reason; return; }
  t.state = r.state;
  for (const e of r.events) if (e.seq >= from && e.e.k === 'note') t.notes.push(e.e.text);
  const bad = invariants(t.state, t.lib);
  if (bad.length > 0) t.stopped = 'broken: ' + bad[0]!.replace(/\b[a-z]\w*\d\w*\b/g, '#');
}
/** Answers and passes until the table is at rest, or done() holds. */
function settle(t: Table, done: (s: GameState) => boolean = (s) => s.zones.stack.length === 0 && s.agenda.length === 0): void {
  for (let i = 0; t.stopped === null; i++) {
    if (i > MOST || t.state.zones.battlefield.length > 400) { t.stopped = 'too long'; return; }
    const s = t.state;
    if (s.stage !== 'playing') return;
    if (s.pending) {
      const k = s.pending.answers.findIndex((a) => a === null);
      const p = s.pending.prompts[k]!;
      if (p.body.k === 'resolveByHand') { t.stopped = 'by hand'; return; }
      act(t, p.seat, { t: 'answer', prompt: p.id, answer: choose(t, p) });
      continue;
    }
    if (done(s)) return;
    const w = waitingOn(s)[0];
    const a = w && defaultAnswer(s, t.lib, w.seat);
    if (!w || !a) { t.stopped = 'nobody to wait for'; return; }
    act(t, w.seat, a);
  }
}

/** What each player can do, by what the thing looks like. */
const offers = (t: Table): string[] => [...new Set([0, 1].flatMap((seat) => viewFor(t.state, t.lib, seat).myActions.filter((h) => h.obj).map((h) => seat + ' ' + h.action.t + ('ability' in h.action ? h.action.ability : '') + ' ' + look(t, h.obj!))))].sort();

function sum(t: Table): Record<string, unknown> {
  const s = t.state;
  const table: Record<string, number> = {};
  for (const id of s.zones.battlefield) { const k = look(t, id); table[k] = (table[k] ?? 0) + howMany(s.objects[id]); }
  const names = (ids: readonly ObjId[]): string => ids.map((id) => printedName(s, t.lib, s.objects[id]!) ?? '?').sort().join(',');
  return {
    table: Object.entries(table).sort(([a], [b]) => (a < b ? -1 : 1)),
    players: s.players.map((p) => [p.life, JSON.stringify(Object.entries(p.counters).sort()), p.pool.map((u) => u.type).sort().join(''), p.status]),
    hands: s.zones.hand.map(names), yards: s.zones.graveyard.map(names), exile: names(s.zones.exile), libraries: s.zones.library.map((l) => l.length),
    stage: s.stage, step: s.turn.step, offers: s.stage === 'playing' && !s.pending ? offers(t) : [],
  };
}

/** One table: n tokens for each side, as a stack (the loose ones beside it) or one by one. null: these words cannot be used this way. */
function lay(w: Wording, way: Way, deed: Deed, n: number, stacked: boolean, life: [number, number]): Table | null {
  const h = hostOf(w, way);
  if (!h) return null;
  const libraries = [0, 1].map(() => Array.from({ length: 20 }, (_, i) => (i % 2 ? basic('Forest') : creature('Elk', '{G}', 3, 3))));
  const helper = HAPPENS[deed];
  const sc = scenario({
    libraries,
    battlefield: [
      [{ spec: token('Frog', 1, 1, { colors: ['G'] }), counters: { '+1/+1': 1 } }, creature('Bear', '{1}', 2, 2), basic('Forest'), basic('Plains'), ...(h.host && way !== 'spell' ? [h.host] : []), ...(helper ? [readCard('Helper', 'Artifact', '{0}', helper)] : [])],
      [token('Toad', 2, 2, { colors: ['B'] }), creature('Ox', '{1}', 3, 3), basic('Swamp'), readCard('Bell', 'Artifact', '{1}', '{T}: You gain 1 life.')],
    ],
    hands: [[creature('Elf', '{G}', 1, 1), ...(way === 'spell' && h.host ? [h.host] : []), basic('Island'), readCard('Hymn', 'Sorcery', '{G}', 'You gain 1 life.')], [creature('Orc', '{1}', 1, 1), basic('Swamp')]],
    graveyards: [[creature('Newt', '{1}', 1, 1), basic('Forest'), readCard('Ode', 'Instant', '{1}', 'You gain 1 life.')], [creature('Rat', '{1}', 1, 1)]],
    life, pools: ['WWUUBBRRGGGGCC', ''], turn: { active: deed === 'defend' ? 1 : 0, priority: deed === 'defend' ? 1 : 0, ...(deed === 'charge' ? { step: 'beginCombat' as const } : {}) },
  });
  everyoneStopsEverywhere(sc.state);
  // Straight to the attack: nobody gets priority in between, or the table would be at rest and the stack made ready (topUp).
  if (deed === 'charge') sc.state.players[1]!.stops = stopNowhere();
  const t: Table = { state: sc.state, lib: sc.lib, stopped: null, notes: [] };
  for (const name of ['Frog', 'Toad']) {
    const first = sc.find(name);
    if (h.own && name === 'Frog') {
      first.tokenDef!.values.abilities = clone(h.own);
      if (!canSwarm(first)) return null;
    }
    if (stacked) { setMany(first, n); loosen(t.state, [first.id], Math.min(LOOSE_HERE, n >> 1)); continue; }
    const copies = Array.from({ length: n - 1 }, (_, i) => ({ ...clone(first), id: name.toLowerCase() + 'x' + i }));
    for (const o of copies) t.state.objects[o.id] = o;
    t.state.zones.battlefield.splice(t.state.zones.battlefield.indexOf(first.id) + 1, 0, ...copies.map((o) => o.id));
  }
  return t;
}

/** Plays the words on one table. null: they cannot be used this way, or there is nothing to do with them. */
export function play(w: Wording, way: Way, deed: Deed, n: number, stacked: boolean, life: [number, number] = [200, 300]): Played | null {
  const t = lay(w, way, deed, n, stacked, life);
  if (!t) return null;
  const before = offers(t);
  const use = (name: string, kind: 'activate' | 'cast' | 'manaAbility'): boolean => {
    const ours = viewFor(t.state, t.lib, 0).myActions.filter((x) => x.action.t === kind && x.obj !== undefined && printedName(t.state, t.lib, t.state.objects[x.obj!]!) === name);
    const first = ours.find((x) => howMany(t.state.objects[x.obj!]) === 1) ?? ours[0];
    if (first) act(t, 0, first.action as Action);
    return first !== undefined;
  };
  if (deed === 'use') {
    // Each ability of it once, one after the other.
    const name = way === 'beside' ? 'Host' : 'Frog';
    const abilities = [...new Set(viewFor(t.state, t.lib, 0).myActions.flatMap((x) => ('ability' in x.action && x.obj && printedName(t.state, t.lib, t.state.objects[x.obj]!) === name ? [x.action.ability] : [])))];
    if (way === 'spell' || abilities.length === 0) return null;
    let used: ObjId | null = null;   // (The same one again: what it did may hang on what it did before.)
    for (const ability of abilities) {
      const all = viewFor(t.state, t.lib, 0).myActions.filter((y) => 'ability' in y.action && y.action.ability === ability && y.obj && printedName(t.state, t.lib, t.state.objects[y.obj]!) === name)
        .sort((p, q): number => { const [a, b] = [look(t, p.obj!), look(t, q.obj!)]; return a < b ? -1 : a > b ? 1 : howMany(t.state.objects[p.obj!]) - howMany(t.state.objects[q.obj!]); });
      const x = all.find((y) => y.obj === used) ?? all[0];
      if (x) { used = x.obj!; act(t, 0, x.action as Action); settle(t); }
    }
  } else if (deed === 'cast') {
    if (way === 'spell') { if (!use('Host', 'cast')) return null; } else if (!use('Elf', 'cast')) return null;
    settle(t);
  } else if (way === 'spell') return null;
  else if (deed === 'attack' || deed === 'charge' || deed === 'defend') settle(t, (s) => s.turn.step === 'main2' || s.turn.step === 'end');
  else if (deed === 'turn') { const from = t.state.turn.number; settle(t, (s) => s.turn.number === from + 2 && s.turn.step === 'main1' && s.zones.stack.length === 0); } else {
    if (!use('Helper', 'activate')) return null;
    settle(t);
  }
  return { sum: { before, ...sum(t) }, notes: t.notes, stopped: t.stopped };
}

/** Words whose result hangs on chance: the two tables draw different lots. */
export const byChance = (text: string): boolean => /at random|random order|shuffl|flip|\broll|\bd\d+\b|exiles? cards from the top|reveal(s|ed)? cards from the top/i.test(text);

/** Where the check itself gives up: what a player does by hand, and a game that goes on and on. Any other stop is a bug, on both tables too. */
const GIVEN_UP: readonly string[] = ['by hand', 'too long'];

/** The first part of the result that is not the same on both tables, or null. */
export function differs(a: Played, b: Played): string | null {
  if (a.stopped !== b.stopped) return 'stopped: ' + a.stopped + ' / ' + b.stopped;
  if (a.stopped !== null) return GIVEN_UP.includes(a.stopped) ? null : 'both stopped: ' + a.stopped;
  for (const k of Object.keys(a.sum)) {
    const [x, y] = [a.sum[k], b.sum[k]].map((v) => JSON.stringify(v));
    if (x === y) continue;
    if (!Array.isArray(a.sum[k])) return k + ': ' + x + ' / ' + y;
    const [p, q] = [a.sum[k], b.sum[k]].map((v) => (v as unknown[]).map((i) => JSON.stringify(i)));
    return k + ': ' + p!.filter((i) => !q!.includes(i)).slice(0, 4).join(' ') + ' / ' + q!.filter((i) => !p!.includes(i)).slice(0, 4).join(' ');
  }
  return null;
}
