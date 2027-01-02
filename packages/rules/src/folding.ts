// What a loop (loops.ts) leaves on the table besides numbers: a bonus until end of turn, a keyword, a shield, a rule. Every
// round leaves the same again, and everything that is read goes through all of them. Those that are the same are
// made one here: amounts are added up, and of what says no more the second time the newest is kept.
import type { KeywordId } from './ir.js';
import type { ContinuousEffect, GameObject, GameState, PlayerRuleEffect, PlayerState, PreventionShield, RuleEffect } from './state.js';
import { ONCE_IS_ENOUGH } from './swarm.js';

/** The most that may pile up of what cannot be made one: each round goes through all of it. */
export const MAX_PILED = 500;
/** The same times what is on the battlefield: each is asked of every permanent. */
export const MAX_APPLIED = 60_000;

const count = (v: unknown): v is number => typeof v === 'number';
/** Everything of it but what is told apart here: its name, when it was made, and the amounts that are added up. */
const like = (v: object, but: object): string => JSON.stringify({ ...v, id: null, timestamp: null, ...but });

/** What makes two effects one; null: each counts by itself (two of "whenever this attacks, ..." trigger twice). */
function effectKey(e: ContinuousEffect): string | null {
  const m = e.modify;
  if (e.origin !== 'resolved') return null;
  switch (m.k) {
    case 'addPT': return count(m.power) && count(m.toughness) ? like(e, { modify: 'addPT' }) : null;
    case 'setPT': return [m.power, m.toughness].every((x) => x === null || count(x)) ? like(e, {}) : null;
    case 'addAbilities': return m.abilities.every(({ kind, ...a }) => kind === 'keyword' && ONCE_IS_ENOUGH.has((a as { kw: KeywordId }).kw)) ? like(e, {}) : null;
    case 'setTypes': case 'addTypes': case 'removeTypes': case 'everyCreatureType': case 'setColors': case 'addColors': case 'removeAbilities': return like(e, {});
    default: return null;
  }
}

/** A creature goaded again by the same player is goaded once (CR 701.15); each other "attacks if able" is a requirement of its own (CR 508.1d). */
const SAID_ONCE: ReadonlySet<RuleEffect['rule']> = new Set(['cantBlock', 'cantAttack', 'cantBeBlocked', 'doesntUntap', 'cantActivate', 'ignoresDefender']);
const ruleKey = (r: RuleEffect): string | null => (SAID_ONCE.has(r.rule) || (r.rule === 'mustAttack' && r.goad) ? like(r, {}) : null);

const RULES_ONCE: ReadonlySet<PlayerRuleEffect['rule']['k']> = new Set(['playerCant', 'objectCant', 'lifeCantChange', 'damageAsInfect', 'damageAsWither', 'damageUnpreventable', 'flashFor']);
const playerKey = (r: PlayerRuleEffect): string | null => (r.rule.k === 'extraLandDrops' ? like(r, { rule: { ...r.rule, n: null } }) : RULES_ONCE.has(r.rule.k) ? like(r, {}) : null);

/** A shield that something waits on by its name stays what it is, and so does one for the next time only: two of them are for two times. One that gains life gains it by itself (CR 615.5). */
const shieldKey = (state: GameState) => (s: PreventionShield): string | null =>
  (s.nextTime || (s.after && 'life' in s.after) || (s.id !== undefined && state.delayed.some((d) => JSON.stringify(d).includes('"' + s.id + '"'))) ? null : like(s, { left: s.left === undefined ? null : 0 }));

/** Keeps the newest of those with one key, with what add puts into it of each older one. */
function foldList<T>(list: readonly T[], key: (x: T) => string | null, add: (kept: T, older: T) => void): T[] {
  const kept = new Map<string, T>();
  const out: T[] = [];
  for (const x of [...list].reverse()) {
    const k = key(x);
    const newest = k === null ? undefined : kept.get(k);
    if (newest !== undefined) {
      add(newest, x);
      continue;
    }
    if (k !== null) kept.set(k, x);
    out.push(x);
  }
  return out.reverse();
}

/** Makes one of all that is the same, on the state itself. */
export function fold(state: GameState): void {
  // ("Can't have its power increased" leaves out only what came later: then each stays where it is.)
  const held = state.effects.some((e) => e.modify.k === 'noIncrease');
  state.effects = foldList(state.effects, (e) => (held && e.modify.k === 'addPT' ? null : effectKey(e)), (e, older) => {
    if (e.modify.k !== 'addPT' || older.modify.k !== 'addPT') return;
    e.modify = { ...e.modify, power: (e.modify.power as number) + (older.modify.power as number), toughness: (e.modify.toughness as number) + (older.modify.toughness as number) };
  });
  state.ruleEffects = foldList(state.ruleEffects, ruleKey, () => undefined);
  if (state.playerRules) state.playerRules = foldList(state.playerRules, playerKey, (r, older) => {
    if (r.rule.k === 'extraLandDrops' && older.rule.k === 'extraLandDrops') r.rule = { ...r.rule, n: r.rule.n + older.rule.n };
  });
  if (state.shields) state.shields = foldList(state.shields, shieldKey(state), (s, older) => {
    if (s.left !== undefined) s.left += older.left ?? 0;
  });
}

/** How much there is of all that each round goes through. */
export const piled = (s: GameState): number => s.effects.length + s.delayed.length + s.ruleEffects.length + s.replacements.length
  + (s.shields?.length ?? 0) + (s.playerRules?.length ?? 0) + (s.redirects?.length ?? 0) + (s.combatRules?.length ?? 0);

/** What is left behind, by what it is: the amounts that fold adds up. undefined: none. Of the same key only after fold are they one. */
export function amounts(s: GameState): Map<string, { on: Record<string, unknown>; keys: string[] }> {
  const out = new Map<string, { on: Record<string, unknown>; keys: string[] }>();
  const put = (key: string, on: unknown, keys: string[]): void => void out.set(key, { on: on as Record<string, unknown>, keys });
  for (const e of s.effects) { const k = effectKey(e); if (k !== null) put('effect ' + k, e.modify, e.modify.k === 'addPT' ? ['power', 'toughness'] : []); }
  for (const r of s.playerRules ?? []) { const k = playerKey(r); if (k !== null) put('player ' + k, r.rule, r.rule.k === 'extraLandDrops' ? ['n'] : []); }
  for (const x of s.shields ?? []) { const k = shieldKey(s)(x); if (k !== null) put('shield ' + k, x, x.left === undefined ? [] : ['left']); }
  for (const id of s.zones.battlefield) { const r = s.objects[id]?.regeneration; if (r) put('regeneration ' + id + ' ' + r.turn, r, ['n']); }
  return out;
}

/** What of the game and of a player is counted elsewhere (loops.ts), or is no part of what the table looks like. All else, also what is added to the state later, has to stay as it is. */
const COUNTED: ReadonlySet<string> = new Set<keyof GameState>(['v', 'rng', 'players', 'cards', 'objects', 'zones', 'turn', 'effects', 'replacements', 'usedReplacements', 'ruleEffects', 'shields', 'redirects', 'playerRules', 'loops', 'piles', 'pileRun', 'untilMonarch', 'combatRules',
  'leftLinks', 'leftValues', 'leftSpells', 'saves', 'delayed', 'pendingTriggers', 'agenda', 'pending', 'casting', 'events', 'eventSeq', 'triggerCursor', 'nextTimestamp']);
const OF_PLAYER: ReadonlySet<string> = new Set<keyof PlayerState>(['life', 'poison', 'counters', 'pool', 'castNames', 'stops', 'yields', 'passing', 'passStop']);
const others = (v: object, but: ReadonlySet<string>): unknown[] => Object.entries(v).filter(([k, x]) => !but.has(k) && x !== undefined).sort(([a], [b]) => (a < b ? -1 : 1));
/** What stays with a permanent besides counters and damage: a door unlocked, a mode used up. (Of tokens the counts tell which are alike.) */
const marksOf = (o: GameObject): unknown[] => [o.face, o.status, o.designations, o.modesChosen, o.exhausted, o.unlocked, o.adaptsFresh, o.chosen, o.pile?.length, o.paired !== undefined];

/** What is left behind without those amounts: a round that changes more than them cannot be counted. effects: with the continuous effects. */
export const shapeOf = (s: GameState, effects: boolean): string => JSON.stringify([
  effects ? s.effects.map((e) => effectKey(e) ?? JSON.stringify(e)) : null,
  s.ruleEffects.map((r) => ruleKey(r) ?? JSON.stringify(r)), (s.playerRules ?? []).map((r) => playerKey(r) ?? JSON.stringify(r)),
  (s.shields ?? []).map((x) => shieldKey(s)(x) ?? JSON.stringify(x)), s.redirects, s.replacements, s.usedReplacements, s.combatRules, s.untilMonarch,
  s.zones.battlefield.flatMap((id) => { const r = s.objects[id]?.regeneration; return r ? [[id, r.turn]] : []; }),
  others(s, COUNTED), s.players.map((p) => others(p, OF_PLAYER)),
  s.zones.battlefield.flatMap((id) => { const o = s.objects[id]; return o && o.kind !== 'token' ? [JSON.stringify([o.card, marksOf(o)])] : []; }).sort(),
]);
