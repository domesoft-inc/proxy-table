// What the turn's log keeps beyond the counts of state.ts, and what is counted on a permanent for
// the turn: cards drawn, permanents sacrificed, damage dealt to players and by what, what entered,
// who blocked whom; how often a limited triggered ability triggered (CR 603.2h), how often an
// ability resolved, which modes of "choose one that hasn't been chosen this turn" were chosen.
//
// triggers.collect notes every event here as it reads it (noteMore), next to its own counts. The
// log is of one turn (state.turnLog starts a new one) and the counts about permanents are part of
// it, so nothing here outlives its turn. A permanent that changes zones is a new object (CR 400.7):
// what the log knows by its old id is no longer about it.
import type { GameEvent } from './events.js';
import type { AbilityIR, ObjectFilter, Quantity, Ref, StepIR, TriggerLimitIR, TurnFactIR } from './ir.js';
import type { CardType, Derived, GameState, ObjId, Seat, StackData, Target, ZoneName } from './state.js';
import { clone } from './clone.js';
import { attackedLastTurn, isCommander, findObject, readTurnLog, turnLog, howMany } from './state.js';
import { castHow } from './spellKeywords.js';

// ---------------------------------------------------------------------------------------------
// Noting events
// ---------------------------------------------------------------------------------------------

/** Who controlled the source of damage: as it is, or as it last was when it has left since (a spell that resolved). */
function controllerOfSource(state: GameState, id: ObjId, find: (id: ObjId) => Derived | null): Seat | null {
  const d = find(id);
  if (d) return d.controller;
  for (let i = state.events.length - 1; i >= 0; i--) {
    const b = state.events[i]?.e;
    if (b && b.k === 'zone' && b.old === id) return b.lki.controller;
  }
  return null;
}

/**
 * CR 122.6, 122.6a: a permanent that enters with counters had them put on it, by its controller. No event
 * says so by itself, so what it has now is taken without what was put on it (or removed) after it entered.
 */
function noteEnteredWith(state: GameState, d: Derived, seq: number): void {
  const later = (kind: string): number => state.events.reduce((n, e) => (e.seq > seq && e.e.k === 'counters' && 'obj' in e.e.on && e.e.on.obj === d.id && e.e.kind === kind ? n + e.e.delta : n), 0);
  if (!Object.entries(d.counters).some(([kind, n]) => n - later(kind) > 0)) return;
  const got = (turnLog(state).gotCounters ??= []);
  if (!got.includes(d.id)) got.push(d.id);
  if (!d.types.includes('creature')) return;
  const list = (turnLog(state).countersOnCreatures ??= Array.from({ length: state.seats }, () => 0));
  list[d.controller] = (list[d.controller] ?? 0) + 1;
}

/** An object as it is now, kept for the rest of the turn: what it can do is not asked of it any more. */
/** As it is now, without its abilities. */
export const plain = (d: Derived): Derived => ({ ...clone(d), abilities: [] });

/**
 * Which permanents these events put onto the battlefield (CR 400.7), into the turn's log before anything else of them is: what
 * they have as they trigger something may hang on having entered this turn, and triggers are matched one event after another.
 */
export function noteEntered(state: GameState, events: readonly GameEvent[]): void {
  for (const { e } of events) {
    const id = e.k === 'zone' && e.to === 'battlefield' ? e.new : e.k === 'created' && e.zone === 'battlefield' ? e.obj : null;
    if (id === null) continue;
    const entered = (turnLog(state).entered ??= []);
    if (!entered.includes(id)) entered.push(id);
  }
}

/** CR 110.4. */
const PERMANENT_TYPES: readonly CardType[] = ['artifact', 'battle', 'creature', 'enchantment', 'land', 'planeswalker'];

/** How much mana was spent to cast the spell of a cast event (CR 601.2h). */
const castFor = (state: GameState, id: ObjId): number => findObject(state, id)?.stack?.paid.mana.length ?? 0;

/** The turn a permanent last fought and a player was last dealt combat damage: what is asked of turns before this one. */
function noteSince(state: GameState, b: GameEvent['e']): void {
  const n = state.turn.number;
  const fought = (id: ObjId, as: 'attack' | 'block'): void => { const obj = findObject(state, id); if (obj) (obj.foughtOn ??= {})[as] = n; };
  if (b.k === 'attack') fought(b.obj, 'attack');
  else if (b.k === 'block') { fought(b.obj, 'block'); fought(b.attacker, 'block'); }
  else if (b.k === 'becameBlocked') fought(b.obj, 'block');
  else if (b.k === 'damage' && b.combat && b.n > 0 && 'player' in b.to) { const p = state.players[b.to.player]; if (p) p.hurtOn = n; }
}

/** What later parts of the turn ask of its beginning (CR 500.1): noted before anything untaps. */
export function noteBegan(state: GameState, field: readonly Derived[]): void {
  const untapped = field.filter((d) => !state.objects[d.id]?.status.tapped);
  state.turn.began = {
    hands: state.players.map((p) => state.zones.hand[p.seat]?.length ?? 0), life: state.players.map((p) => p.life), monarch: state.monarch ?? null,
    untappedLands: state.players.map((p) => untapped.filter((d) => d.types.includes('land') && d.controller === p.seat).length), untapped: untapped.map((d) => d.id),
  };
}
/** Of the turn this is. null: nothing was noted (a game taken up in the middle of a turn). */
export const beganNumber = (state: GameState, q: { began: 'life' | 'untappedLands' }, seat: Seat | undefined): number | null => (seat === undefined ? null : state.turn.began?.[q.began][seat] ?? null);

/** How many times a player lost life with one event: once for each of a swarm that dealt them damage (swarm.ts). */
const timesLost = (b: { shares?: [n: number, tokens: number][] }): number => b.shares?.reduce((n, [x, k]) => n + (x > 0 ? k : 0), 0) ?? 1;

/** Counts an event into the parts of the turn's log this file keeps. find: an object as it is or last was. */
export function noteMore(state: GameState, e: GameEvent, find: (id: ObjId) => Derived | null, asks: { drawnCards: boolean; colorDealt: boolean; since: boolean; hitInCombat: boolean }): void {
  const b = e.e;
  if (asks.since) noteSince(state, b);
  if (asks.hitInCombat && b.k === 'damage' && b.combat && b.n > 0 && 'obj' in b.to && find(b.to.obj)?.types.includes('creature')) { const hit = (turnLog(state).hitInCombat ??= []); if (!hit.includes(b.src)) hit.push(b.src); }
  if (asks.drawnCards && b.k === 'zone' && b.to === 'hand' && b.cause === 'draw' && b.new !== null) (turnLog(state).cameBy ??= {})[b.new] = 'draw';
  if (asks.colorDealt && b.k === 'damage' && !b.combat && b.n > 0) {
    const seat = controllerOfSource(state, b.src, find);
    const left = find(b.src) ? undefined : [...state.events].reverse().find((x) => x.e.k === 'zone' && x.e.old === b.src);
    const by = find(b.src) ?? (left?.e.k === 'zone' ? left.e.lki : null);
    if (seat !== null) (turnLog(state).noncombatBy ??= []).push({ seat, colors: by ? [...by.colors] : null, n: b.n });
  }
  const zeros = (): number[] => Array.from({ length: state.seats }, () => 0);
  const inRange = (seat: Seat): boolean => seat >= 0 && seat < state.seats;
  if ((b.k === 'zone' && b.from === 'battlefield' && b.to !== 'battlefield' && !b.lki.types.includes('land')) || (b.k === 'cast' && findObject(state, b.obj)?.stack?.way?.tag === 'warp')) { const log = turnLog(state); log.voided = (log.voided ?? 0) + 1; }
  switch (b.k) {
    case 'draw': {
      if (b.n <= 0 || !inRange(b.seat)) return;
      const list = (turnLog(state).cardsDrawn ??= zeros());
      list[b.seat] = (list[b.seat] ?? 0) + b.n;
      return;
    }
    case 'life': {
      if (b.cause === 'fix' || b.delta >= 0 || !inRange(b.seat)) return;
      const list = (turnLog(state).lifeLossTimes ??= zeros());
      list[b.seat] = (list[b.seat] ?? 0) + timesLost(b);
      return;
    }
    case 'tap': {
      const times = (turnLog(state).tappedTimes ??= {});
      times[b.obj] = (times[b.obj] ?? 0) + 1;
      return;
    }
    case 'scried': {
      if (!inRange(b.seat)) return;
      const log = turnLog(state);
      const row = b.surveil ? (log.surveilled ??= zeros()) : (log.scried ??= zeros());
      row[b.seat] = (row[b.seat] ?? 0) + 1;
      return;
    }
    case 'target': {
      if (!inRange(b.controller)) return;
      if (crimeAgainst(state, b.targets, find, b.controller)) {
        const crimes = (turnLog(state).crimes ??= zeros());
        crimes[b.controller] = (crimes[b.controller] ?? 0) + 1;
      }
      const all = (turnLog(state).targeted ??= {});
      for (const key of targetKeys(b.targets)) {
        const mine = (all[key] ??= zeros());
        mine[b.controller] = (mine[b.controller] ?? 0) + 1;
      }
      if (findObject(state, b.obj)?.stack?.kind === 'activated') {
        (turnLog(state).aimedAbilities ??= []).push({ seat: b.controller, at: b.targets.flatMap((t) => { const d = 'obj' in t ? find(t.obj) : null; return d ? [plain(d)] : []; }) });
      }
      return;
    }
    case 'roll': if (inRange(b.seat)) (turnLog(state).rolls ??= []).push({ seat: b.seat, result: b.result }); return;
    case 'coin': if (inRange(b.seat)) (turnLog(state).flips ??= []).push(b.seat); return;
    case 'counters': {
      const grown = b.delta > 0 && b.kind === '+1/+1' && 'obj' in b.on ? find(b.on.obj) : null;
      if (grown && inRange(grown.controller)) (turnLog(state).plusPut ??= []).push({ by: b.by ?? null, on: grown.controller, creature: grown.types.includes('creature'), n: b.delta * (b.many ?? 1), at: grown.id });
      if (b.delta > 0 && 'obj' in b.on) {
        const got = (turnLog(state).gotCounters ??= []);
        if (!got.includes(b.on.obj)) got.push(b.on.obj);
      }
      if (b.delta < 0 && b.kind === 'energy' && 'player' in b.on && inRange(b.on.player)) { const spent = (turnLog(state).energySpent ??= zeros()); spent[b.on.player] = (spent[b.on.player] ?? 0) - b.delta; }
      const on = 'obj' in b.on ? find(b.on.obj) : null;
      if (b.delta <= 0 || b.by === undefined || !inRange(b.by) || !on || !on.types.includes('creature')) return;
      const list = (turnLog(state).countersOnCreatures ??= zeros());
      list[b.by] = (list[b.by] ?? 0) + 1;
      return;
    }
    case 'cast': {
      const d = find(b.obj);
      if (d) (turnLog(state).asCast ??= []).push(plain(d));
      const how = castHow(state, b.obj);
      if (how && ((how.from !== null && how.from !== 'hand') || how.treasure)) (turnLog(state).castHow ??= {})[b.obj] = { from: how.from, ...(how.treasure ? { treasure: true } : {}) };
      const from = findObject(state, b.obj)?.stack?.castFrom;
      if (from && inRange(b.controller)) ((turnLog(state).castFrom ??= Array.from({ length: state.seats }, () => []))[b.controller] ??= []).push(from);
      const paid = castFor(state, b.obj);
      if (paid > 0 && inRange(b.controller)) {
        const list = (turnLog(state).manaOnSpells ??= zeros());
        list[b.controller] = (list[b.controller] ?? 0) + paid;
      }
      return;
    }
    case 'zone': {
      if ((b.from === 'hand' || b.from === 'library') && b.to === 'graveyard' && inRange(b.seat)) {
        const list = (turnLog(state).buriedUnplayed ??= zeros());
        list[b.seat] = (list[b.seat] ?? 0) + 1;
      }
      if (b.to === 'exile' && b.from !== 'exile' && b.lki.kind === 'card' && inRange(b.seat)) {
        const list = (turnLog(state).exiledCards ??= zeros());
        list[b.seat] = (list[b.seat] ?? 0) + 1;
      }
      if (b.to !== b.from && (b.to === 'graveyard' || b.to === 'exile') && b.new !== null && b.lki.kind === 'card') {
        const how = (turnLog(state).cameBy ??= {});
        // (A surveil says so itself, effects/cards.ts.)
        how[b.new] ??= b.part || b.from === 'battlefield' ? 'battlefield' : b.from !== 'library' ? 'other' : b.cause === 'mill' ? 'mill' : 'library';
      }
      // (The seat of the event is the owner, whose graveyard it was: CR 404.2.)
      if (b.from === 'graveyard' && b.to !== 'graveyard' && inRange(b.seat)) {
        const list = (turnLog(state).leftGraveyard ??= zeros());
        list[b.seat] = (list[b.seat] ?? 0) + 1;
      }
      // (An ability that leaves the stack is no card: CR 113.1, 608.2n.)
      if (b.from !== 'graveyard' && b.to === 'graveyard' && b.lki.kind !== 'ability') (turnLog(state).intoGraveyard ??= []).push({ seq: e.seq, seat: b.seat, types: [...b.lki.types], token: b.lki.kind === 'token', ...(b.lki.kind !== 'token' && ((b.new === null ? null : find(b.new)) ?? b.lki).types.includes('creature') ? { creatureCard: true as const } : {}) });
      if (b.from !== 'graveyard' && b.to === 'graveyard' && b.lki.kind !== 'token' && inRange(b.seat)) {
        // The card as it is there: one that was face down or a copy on the battlefield is itself again.
        const card = b.new === null ? null : find(b.new);
        if ((card ?? b.lki).types.some((x) => PERMANENT_TYPES.includes(x))) {
          const list = (turnLog(state).descended ??= zeros());
          list[b.seat] = (list[b.seat] ?? 0) + 1;
        }
      }
      if (b.from === 'battlefield' && b.to !== 'battlefield' && inRange(b.lki.controller)) {
        const list = (turnLog(state).leftBattlefield ??= zeros());
        list[b.lki.controller] = (list[b.lki.controller] ?? 0) + 1;
      }
      if (b.from === 'battlefield' && b.to !== 'battlefield' && b.to !== 'graveyard') (turnLog(state).asGone ??= []).push({ to: b.to, d: plain(b.lki) });
      if (b.from === 'battlefield' && b.to === 'graveyard') (turnLog(state).asDied ??= []).push(plain(b.lki));
      if (b.to === 'battlefield' && b.new !== null) {
        const d = find(b.new);
        if (d) { (turnLog(state).asEntered ??= []).push(plain(d)); noteEnteredWith(state, d, e.seq); }
        const entered = (turnLog(state).entered ??= []);
        if (!entered.includes(b.new)) entered.push(b.new);
      }
      if (b.from === 'battlefield' && b.cause === 'sacrifice' && inRange(b.lki.controller)) {
        // CR 701.21a: the player who controlled it sacrificed it.
        const all = (turnLog(state).sacrificed ??= Array.from({ length: state.seats }, () => ({} as Record<string, number>)));
        const mine = (all[b.lki.controller] ??= {});
        for (const key of ['*', ...(b.lki.kind === 'token' ? [] : ['nontoken']), ...b.lki.types, ...b.lki.subtypes, ...(b.lki.types.includes('artifact') || b.lki.types.includes('creature') ? ['artifact|creature'] : [])]) mine[key] = (mine[key] ?? 0) + howMany(b.lki);
      }
      if (b.from === 'battlefield' && b.to === 'graveyard' && inRange(b.lki.controller)) {
        const gone = (turnLog(state).permanentsDied ??= zeros());
        gone[b.lki.controller] = (gone[b.lki.controller] ?? 0) + howMany(b.lki);
      }
      if (b.from === 'hand' && (b.cause === 'discard' || b.cause === 'cycle') && inRange(b.seat)) {
        const list = (turnLog(state).discards ??= zeros());
        list[b.seat] = (list[b.seat] ?? 0) + 1;
      }
      if (b.from === 'hand' && b.to === 'graveyard' && (b.cause === 'discard' || b.cause === 'cycle') && b.new !== null) (turnLog(state).discardedCards ??= []).push(b.new);
      if ((b.from === 'battlefield' || b.part) && b.to === 'graveyard' && b.new !== null) (turnLog(state).died ??= []).push(b.new);
      return;
    }
    case 'created': {
      if (b.zone !== 'battlefield') return;
      const made0 = find(b.obj);
      if (made0) { (turnLog(state).asEntered ??= []).push(plain(made0)); noteEnteredWith(state, made0, e.seq); }
      const entered = (turnLog(state).entered ??= []);
      if (!entered.includes(b.obj)) entered.push(b.obj);
      if (inRange(b.controller) && !b.copied) {
        const made = (turnLog(state).tokensCreated ??= zeros());
        made[b.controller] = (made[b.controller] ?? 0) + (b.many ?? 1);   // (It may be gone again already.)
      }
      return;
    }
    case 'damage': {
      noteHurt(state, b.src, b.to, b.n, find);
      noteDealt(state, b.src, b.n, b.combat === true, find);
      const whose = b.n > 0 ? controllerOfSource(state, b.src, find) : null;
      if (whose !== null && inRange(whose)) { const dealt = ((turnLog(state).bySource ??= {})[b.src] ??= {}); dealt[whose] = (dealt[whose] ?? 0) + b.n; }
      if (!('player' in b.to) || b.n <= 0 || !inRange(b.to.player)) return;
      const log = turnLog(state);
      const to = b.to.player;
      const add = (rec: Record<ObjId, Seat[]>): void => {
        const seats = (rec[b.src] ??= []);
        if (!seats.includes(to)) seats.push(to);
      };
      add((log.dealtToPlayers ??= {}));
      if (b.combat) add((log.combatDealtToPlayers ??= {}));
      if (!b.combat && inRange(to)) { const taken = (log.noncombatTaken ??= zeros()); taken[to] = (taken[to] ?? 0) + b.n; }
      const dealer = find(b.src);
      if (dealer) {
        // Kept once for each thing it was as it dealt damage: a creature may change between two times.
        const dealing = findObject(state, b.src);
        const now = { by: plain(dealer), to, combat: b.combat === true, ...(dealing && isCommander(state, dealing) ? { commander: true as const } : {}) };
        const same = JSON.stringify(now);
        if (!(log.asDealt ?? []).some((x) => x.by.id === b.src && JSON.stringify(x) === same)) (log.asDealt ??= []).push(now);
      }
      const by = controllerOfSource(state, b.src, find);
      if (by === null || !inRange(by)) return;
      const table = (log.damageToPlayers ??= Array.from({ length: state.seats }, zeros));
      const row = (table[by] ??= zeros());
      row[to] = (row[to] ?? 0) + b.n;
      return;
    }
    case 'landPlayed': {
      const from = cameFrom(state, b.obj);
      if (from !== null && from !== 'hand' && inRange(b.seat)) ((turnLog(state).landsFrom ??= {})[b.seat] ??= []).push(from);
      return;
    }
    case 'block': {
      const log = turnLog(state);
      for (const rec of [(log.blocks ??= {}), (log.combatBlocks ??= {})]) {
        const by = (rec[b.attacker] ??= []);
        if (!by.includes(b.obj)) by.push(b.obj);
      }
      return;
    }
    case 'becameBlocked': {
      // CR 509.1h: blocked, with no creature blocking it.
      const log = turnLog(state);
      (log.blocks ??= {})[b.obj] ??= [];
      (log.combatBlocks ??= {})[b.obj] ??= [];
      return;
    }
    case 'step': {
      // CR 506.1: another combat phase starts with nothing blocked.
      const log = readTurnLog(state);
      if (b.step === 'beginCombat' && log?.combatBlocks) delete log.combatBlocks;
      return;
    }
    default:
  }
}

/** Whether a player who aims at these commits a crime (CR 700.13): an opponent, what an opponent controls, or a card in an opponent's graveyard. */
export function crimeAgainst(state: GameState, targets: readonly Target[], find: (id: ObjId) => Derived | null, seat: Seat): boolean {
  return targets.some((t) => {
    if ('player' in t) return t.player !== seat;
    const d = find(t.obj);
    if (!d) return false;
    if (d.zone === 'battlefield' || d.zone === 'stack') return d.controller !== seat;
    return d.zone === 'graveyard' && (findObject(state, d.id)?.owner ?? d.owner) !== seat;
  });
}

/** Notes that a permanent has dealt damage, for its own ability that asks (TurnFactIR dealtEver); no other permanent keeps it. */
function noteDealt(state: GameState, src: ObjId, n: number, combat: boolean, find: (id: ObjId) => Derived | null): void {
  const obj = findObject(state, src);
  if (n <= 0 || !obj || obj.dealt === 'combat' || !JSON.stringify(find(src)?.abilities ?? []).includes('"k":"dealtEver"')) return;
  obj.dealt = combat ? 'combat' : 'any';
}

/** The zone a land just played was played from (CR 305.1): the move before its event says it. */
function cameFrom(state: GameState, land: ObjId): ZoneName | null {
  for (let i = state.events.length - 1; i >= 0; i--) { const x = state.events[i]?.e; if (x?.k === 'zone' && x.new === land) return x.from; }
  return null;
}
const asks = (d: Derived | null, what: string): boolean => d !== null && JSON.stringify(d.abilities).includes('"' + what + '"');
/** Notes how much damage a permanent was dealt, and which creatures one dealt damage to, for their own abilities that ask; no others keep it. */
function noteHurt(state: GameState, src: ObjId, to: Target, n: number, find: (id: ObjId) => Derived | null): void {
  if (n <= 0 || !('obj' in to)) return;
  const hurt = find(to.obj);
  if (asks(hurt, 'damageOn')) { const taken = (turnLog(state).taken ??= {}); taken[to.obj] = (taken[to.obj] ?? 0) + n; }
  if (hurt?.types.includes('creature') && asks(find(src), 'hitCreature')) {
    const hit = ((turnLog(state).hitCreatures ??= {})[src] ??= []);
    if (!hit.includes(to.obj)) hit.push(to.obj);
  }
}

/** What a target event is about, each once however often the spell or ability names it: the log's keys. */
const targetKeys = (targets: readonly Target[]): string[] => [...new Set(targets.map(targetKey))];
export const targetKey = (t: Target): string => ('player' in t ? 'p' + t.player : t.obj);

/**
 * How often each player's spells and abilities had targeted this permanent or player this turn,
 * this event included. later: as in nthRange, the events after this one that were counted already.
 */
export function timesTargeted(state: GameState, t: Target, later: readonly GameEvent[] = []): number[] {
  const key = targetKey(t);
  const now = [...(readTurnLog(state)?.targeted?.[key] ?? [])];
  for (const x of later) if (x.e.k === 'target' && targetKeys(x.e.targets).includes(key)) now[x.e.controller] = (now[x.e.controller] ?? 0) - 1;
  return now;
}

/**
 * For "the nth time each turn" (TriggerIR.nth): the event took that player's count for the turn
 * from above the first number up to the second, or null for an event that is not counted so. Read
 * after the event was noted. later: the events after this one that the log has counted too (a
 * resolving effect that asked about the turn counted all it had done, syncTurnLog): they are taken
 * off again, so that each event keeps its own place in the count.
 */
export function nthRange(state: GameState, e: GameEvent, later: readonly GameEvent[] = []): [number, number] | null {
  const b = e.e;
  const log = readTurnLog(state);
  const after = (each: (x: GameEvent['e']) => number): number => later.reduce((sum, x) => sum + each(x.e), 0);
  if (b.k === 'draw' && b.n > 0) {
    const now = (log?.cardsDrawn?.[b.seat] ?? b.n) - after((x) => (x.k === 'draw' && x.seat === b.seat && x.n > 0 ? x.n : 0));
    return [now - b.n, now];
  }
  if (b.k === 'cast') {
    const now = (log?.manaOnSpells?.[b.controller] ?? 0) - after((x) => (x.k === 'cast' && x.controller === b.controller ? castFor(state, x.obj) : 0));
    return [now - castFor(state, b.obj), now];
  }
  if (b.k === 'life' && b.delta < 0 && b.cause !== 'fix') {
    const now = (log?.lifeLossTimes?.[b.seat] ?? timesLost(b)) - after((x) => (x.k === 'life' && x.seat === b.seat && x.delta < 0 && x.cause !== 'fix' ? timesLost(x) : 0));
    return [now - timesLost(b), now];
  }
  if (b.k === 'life' && b.delta > 0 && b.cause !== 'fix') {
    // The log keeps how much life was gained, not how often (CR 119.3): only the first time can be
    // told, by none having been gained before. A later time is in no range a reader may ask for.
    const before = (log?.lifeGained[b.seat] ?? b.delta) - b.delta - after((x) => (x.k === 'life' && x.seat === b.seat && x.delta > 0 && x.cause !== 'fix' ? x.delta : 0));
    return before <= 0 ? [0, 1] : [1, 1];
  }
  return null;
}

/**
 * Whether a creature in this combat blocked, or was blocked by, a permanent that has since left
 * the battlefield (CR 608.2h: "blocking or blocked by" it as it last was). gone: its id while it
 * was there. Only during the combat it happened in; a creature removed from combat is no longer
 * blocking or blocked (CR 506.4).
 */
export function foughtTheGone(state: GameState, here: ObjId, gone: ObjId): boolean {
  const combat = state.turn.combat;
  const blocks = readTurnLog(state)?.combatBlocks;
  if (!combat || !blocks || findObject(state, gone)?.zone === 'battlefield') return false;
  if (combat.blockers.some((x) => x.id === here) && (blocks[gone] ?? []).includes(here)) return true;
  return combat.attackers.some((x) => x.id === here) && (blocks[here] ?? []).includes(gone);
}

// ---------------------------------------------------------------------------------------------
// Counts on a permanent
// ---------------------------------------------------------------------------------------------

/** A count kept for the turn about one object, by the id it has (or had) on the battlefield. */
const countOf = (state: GameState, id: ObjId, key: string): number => readTurnLog(state)?.counts?.[id + ':' + key] ?? 0;
function bump(state: GameState, id: ObjId, key: string, by = 1): void {
  const counts = (turnLog(state).counts ??= {});
  counts[id + ':' + key] = (counts[id + ':' + key] ?? 0) + by;
}

/** Whether no card of these types was put into the seat's graveyard this turn before the event seq ("for the first time each turn"). */
export const firstIntoGraveyard = (state: GameState, seat: Seat, types: readonly CardType[], seq: number): boolean =>
  !(readTurnLog(state)?.intoGraveyard ?? []).some((x) => x.seq < seq && x.seat === seat && !x.token && (types.length === 0 || types.some((t) => x.types.includes(t))));

/** Exert (CR 701.43): "if this creature hasn't been exerted this turn" looks back at it. */
export const noteExerted = (state: GameState, id: ObjId): void => bump(state, id, 'exerted');

const limitKey = (index: number, limit: TriggerLimitIR, player: Seat | null): string => 't' + index + (limit.perOpponent ? '/' + (player ?? 'x') : '');

/**
 * How many more times a limited triggered ability may trigger this turn (CR 603.2h), for the
 * player the event is about when the limit is for each opponent. source: the id of the permanent
 * on the battlefield, also when it has just left (an ability that sees itself leave).
 */
export function limitLeft(state: GameState, source: ObjId, index: number, limit: TriggerLimitIR, player: Seat | null): number {
  return Math.max(0, limit.perTurn - countOf(state, source, limitKey(index, limit, player)));
}

/** Remembers that the ability triggered n more times. */
export function noteTriggered(state: GameState, source: ObjId, index: number, limit: TriggerLimitIR, player: Seat | null, n: number): void {
  if (n > 0) bump(state, source, limitKey(index, limit, player), n);
}

const asksResolved = (ability: AbilityIR): boolean => JSON.stringify(ability).includes('"k":"resolved"');

/**
 * Called once as an ability starts to resolve (stack.ts): an ability that asks how often it has
 * resolved this turn is counted for its source. Others are not counted at all.
 */
export function noteResolving(state: GameState, st: StackData): void {
  if (!st.ability || st.abilityIndex === null || st.source === null || !asksResolved(st.ability)) return;
  bump(state, st.source, 'r' + st.abilityIndex);
}

/** Called once an ability is activated: one that asks how often it has been activated this turn is counted for its source. */
export function noteActivated(state: GameState, st: StackData): void {
  if (st.ability && st.abilityIndex !== null && st.source !== null && JSON.stringify(st.ability).includes('"k":"activated"')) bump(state, st.source, 'a' + st.abilityIndex);
}
export function activatedTimes(state: GameState, st: StackData): number | null {
  return st.abilityIndex === null || st.source === null ? null : countOf(state, st.source, 'a' + st.abilityIndex);
}

/** Which resolution of the turn this one is, for the ability on the stack; null when it cannot be told (no source, no place among its abilities). */
export function resolvedTimes(state: GameState, st: StackData): number | null {
  if (st.abilityIndex === null || st.source === null) return null;
  return countOf(state, st.source, 'r' + st.abilityIndex);
}

type Modal = Extract<StepIR, { op: 'modal' }>;
const EVER = (index: number, mode: number): string => index + '/' + mode;
const unchosenModal = (ability: AbilityIR | null | undefined): Modal | null => {
  if (!ability || (ability.kind !== 'activated' && ability.kind !== 'triggered')) return null;
  const m = ability.effect.steps.find((s): s is Modal => s.op === 'modal');
  return m && m.unchosenThisTurn ? m : null;
};

/** The modes of "choose one that hasn't been chosen this turn" already chosen this turn for this ability of the source (CR 700.2); none for any other ability. */
export function chosenModes(state: GameState, source: ObjId | null, index: number | null, ability: AbilityIR | null | undefined): number[] {
  const modal = unchosenModal(ability);
  if (!modal || source === null || index === null) return [];
  if (modal.unchosenEver) return modal.modes.map((_, i) => i).filter((i) => findObject(state, source)?.modesChosen?.includes(EVER(index, i)) ?? false);
  return modal.modes.map((_, i) => i).filter((i) => countOf(state, source, 'm' + index + '/' + i) > 0);
}

/** True when no mode is left to choose: the ability cannot be activated (CR 700.2, 602.2). */
export function noModeLeft(state: GameState, source: ObjId, index: number, ability: AbilityIR): boolean {
  const modal = unchosenModal(ability);
  return modal !== null && chosenModes(state, source, index, ability).length >= modal.modes.length;
}

/** Remembers the modes chosen as the ability became activated (CR 602.2b). */
export function noteModes(state: GameState, st: StackData): void {
  const modal = unchosenModal(st.ability);
  if (!modal || st.source === null || st.abilityIndex === null) return;
  if (modal.unchosenEver) {
    const on = findObject(state, st.source);
    if (on) for (const m of st.modes) (on.modesChosen ??= []).push(EVER(st.abilityIndex, m));
    return;
  }
  for (const m of st.modes) bump(state, st.source, 'm' + st.abilityIndex + '/' + m);
}

// ---------------------------------------------------------------------------------------------
// Conditions
// ---------------------------------------------------------------------------------------------

/** How many players this player attacked this combat (CR 508.1): as the attackers were declared, whatever has become of them since. */
export const attackedThisCombat = (state: GameState, seat: Seat): number => (state.turn.active !== seat ? 0 : new Set((state.turn.combat?.declared ?? []).map((a) => a.seat)).size);

/** Whether a number is a prime one. */
export function isPrime(n: number): boolean {
  // Without a list of the divisors: after a loop (loops.ts) a number can have sixteen digits.
  for (let d = 2; d * d <= n; d++) if (n % d === 0) return false;
  return n >= 2;
}

/** What a caller knows about the game around a condition. */
export interface FactEnv {
  controller: Seat;
  /** The object a reference names, by its id on the battlefield; null: nothing; undefined: the caller cannot tell. */
  idOf: (ref: Ref) => ObjId | null | undefined;
  /** Whether a permanent on the battlefield fits a filter, for the ability's controller; absent: the caller cannot judge filters. */
  fits?: (f: ObjectFilter, id: ObjId) => boolean;
  /** The same of an object as it was. */
  fitted?: (f: ObjectFilter, d: Derived) => boolean;
  /** "That player", where one of several is asked about. */
  that?: Seat;
}

/** The players the object dealt damage to this turn, as the fact asks: combat only, opponents only. */
function dealtTo(state: GameState, id: ObjId, fact: Extract<TurnFactIR, { k: 'dealtDamage' }>, you: Seat): Seat[] {
  const log = readTurnLog(state);
  const seats = (fact.combat ? log?.combatDealtToPlayers : log?.dealtToPlayers)?.[id] ?? [];
  return fact.to === 'opponent' ? seats.filter((s) => s !== you) : seats;
}

/** The objects a Quantity turned is about, as they were then, of the whole turn so far. */
export function turnedObjects(state: GameState, turned: Extract<Quantity, { turned: unknown }>['turned']): Derived[] {
  const log = readTurnLog(state);
  if (turned === 'died') return log?.asDied ?? [];
  if (turned === 'cast') return log?.asCast ?? [];
  if (turned === 'entered') return log?.asEntered ?? [];
  if (turned === 'attacked') return log?.asAttacked ?? [];
  const gone = (log?.asGone ?? []).filter((x) => turned === 'left' || x.to === (turned === 'exiled' ? 'exile' : 'hand')).map((x) => x.d);
  return turned === 'left' ? [...(log?.asDied ?? []), ...gone] : gone;
}

/** Whether the object dealt damage this turn to anything at all (permanents are in the log state.ts keeps). */
export function dealtAny(state: GameState, id: ObjId, combat: boolean): boolean {
  const log = readTurnLog(state);
  if (!log) return false;
  if (((combat ? log.combatDealtToPlayers : log.dealtToPlayers)?.[id] ?? []).length > 0) return true;
  return Object.values((combat ? log.combatDamagedBy : log.damagedBy) ?? {}).some((by) => by.includes(id));
}

/**
 * The sources a dealtDamage fact is about that did deal such damage, with the players they dealt
 * it to; unknown: a source that dealt damage to players has left the battlefield and a filter
 * cannot be asked of it any more.
 */
function dealers(state: GameState, fact: Extract<TurnFactIR, { k: 'dealtDamage' }>, env: FactEnv): { seats: Seat[]; any: boolean; unknown: boolean } | null {
  const out = { seats: [] as Seat[], any: false, unknown: false };
  const take = (id: ObjId): void => {
    const seats = dealtTo(state, id, fact, env.controller);
    if (fact.to !== undefined ? seats.length > 0 : dealtAny(state, id, fact.combat === true)) out.any = true;
    for (const s of seats) if (!out.seats.includes(s)) out.seats.push(s);
  };
  if (!('filter' in fact.by)) {
    const id = env.idOf(fact.by);
    if (id === undefined) return null;
    if (id !== null) take(id);
    return out;
  }
  const fits = env.fits;
  if (!fits) return null;
  const log = readTurnLog(state);
  const ids = new Set<ObjId>(Object.keys((fact.combat ? log?.combatDealtToPlayers : log?.dealtToPlayers) ?? {}));
  if (fact.to === undefined) for (const by of Object.values((fact.combat ? log?.combatDamagedBy : log?.damagedBy) ?? {})) for (const id of by) ids.add(id);
  for (const id of ids) {
    const here = findObject(state, id);
    if (!here || here.zone !== 'battlefield') {
      // It left: what it was cannot be asked. It only matters when it did deal such damage.
      if (fact.to === undefined || dealtTo(state, id, fact, env.controller).length > 0) out.unknown = true;
      continue;
    }
    if (fits(fact.by.filter, id)) take(id);
  }
  return out;
}

/** A fact of this turn: true, false, or null when the engine cannot tell. 'resolved' is the resolving effect's to answer (effects/flow.ts). */
export function turnFact(state: GameState, fact: TurnFactIR, env: FactEnv): boolean | null {
  switch (fact.k) {
    case 'dealtDamage': {
      const d = dealers(state, fact, env);
      if (d === null) return null;
      return d.any ? true : d.unknown ? null : false;
    }
    case 'wasDealtBy': {
      const { that, fitted } = env;
      if (that === undefined || !fitted) return null;
      return (readTurnLog(state)?.asDealt ?? []).some((x) => x.to === that && (x.combat || !fact.combat) && fact.by.some((f) => fitted(f, x.by)));
    }
    case 'dealtEver': {
      const id = env.idOf(fact.by);
      if (id === undefined) return null;
      const dealt = id === null ? undefined : findObject(state, id)?.dealt;
      return fact.combat ? dealt === 'combat' : dealt !== undefined;
    }
    case 'gotCounter': {
      const id = env.idOf(fact.what);
      if (fact.plusByYou) return id === undefined ? null : (readTurnLog(state)?.plusPut ?? []).some((x) => x.at === id && x.by === env.controller);
      return id === undefined ? null : id !== null && (readTurnLog(state)?.gotCounters ?? []).includes(id);
    }
    case 'inCombat': {
      const id = env.idOf(fact.what);
      if (id === undefined) return null;
      if (id === null) return false;
      const blocks = readTurnLog(state)?.blocks ?? {};
      const blocked = blocks[id] !== undefined;
      const blocker = Object.values(blocks).some((by) => by.includes(id));
      return fact.as === 'blocked' ? blocked : fact.as === 'blocker' ? blocker : blocked || blocker;
    }
    case 'fought': {
      const id = env.idOf(fact.what);
      if (id === undefined) return null;
      if (id === null) return false;
      const { combat } = state.turn;
      const log = readTurnLog(state);
      // The log says who attacked this turn; in a later combat phase of it only that combat's own lists do.
      // (And as the attackers are declared the log has not noted all of them yet.)
      const attacked = ((state.turn.combats ?? 1) === 1 && log?.attacked.includes(id)) || (combat?.attackers.some((a) => a.id === id) ?? false) || (combat?.declared?.some((a) => a.obj === id) ?? false);
      return attacked || (fact.as !== 'attacker' && Object.values(log?.combatBlocks ?? {}).some((by) => by.includes(id)));
    }
    case 'sourceDealt': return Object.values(readTurnLog(state)?.bySource ?? {}).some((dealt) => (dealt[env.controller] ?? 0) >= fact.n);
    case 'colorDealt': {
      const mine = (readTurnLog(state)?.noncombatBy ?? []).filter((x) => x.seat === env.controller);
      const total = (of: typeof mine): number => of.reduce((sum, x) => sum + x.n, 0);
      if (total(mine.filter((x) => x.colors?.includes(fact.color))) >= fact.n) return true;
      return total(mine.filter((x) => x.colors === null || x.colors.includes(fact.color))) >= fact.n ? null : false;
    }
    case 'addedMana': {
      const id = env.idOf(fact.by);
      return id === undefined ? null : id !== null && (readTurnLog(state)?.counts?.[id + ':mana'] ?? 0) > 0;
    }
    case 'began': {
      const { began } = state.turn;
      if (!began) return null;
      if (fact.was !== 'untapped') return fact.was === 'monarch' ? began.monarch === env.controller : began.hands[env.controller] === 0;
      const id = env.idOf(fact.what);
      return id === undefined ? null : id !== null && began.untapped.includes(id);
    }
    case 'hurtSince': case 'foughtSince': {
      // The turn of yours before this one: what came after its upkeep, or after it ended, is in that turn or later (CR 500.1).
      const p = state.players[env.controller];
      if (!p) return null;
      const mine = (state.turn.active === env.controller ? p.prevTurn : p.lastTurn) ?? 0;
      if (fact.k === 'hurtSince') return (p.hurtOn ?? 0) > mine;
      const id = env.idOf(fact.what);
      if (id === undefined) return null;
      const on = id === null ? undefined : state.objects[id]?.foughtOn;
      return Math.max(on?.block ?? 0, fact.as === 'any' ? on?.attack ?? 0 : 0) >= Math.max(1, mine);
    }
    case 'hitCreature': {
      const id = env.idOf(fact.by);
      if (fact.combat) return id === undefined ? null : id !== null && (readTurnLog(state)?.hitInCombat ?? []).includes(id);
      return id === undefined ? null : id !== null && (readTurnLog(state)?.hitCreatures?.[id] ?? []).some((x) => x !== id);
    }
    case 'attackedOrBlocked': {
      const id = env.idOf(fact.what);
      if (id === undefined) return null;
      const log = readTurnLog(state);
      return id !== null && ((log?.attacked.includes(id) ?? false) || Object.values(log?.blocks ?? {}).some((by) => by.includes(id)));
    }
    case 'attackedLastTurn': {
      const id = env.idOf(fact.what);
      return id === undefined ? null : id !== null && attackedLastTurn(state, id);
    }
    case 'wasHurt': {
      const id = env.idOf(fact.what);
      return id === undefined ? null : id !== null && (readTurnLog(state)?.damagedBy[id] ?? []).length > 0;
    }
    case 'exerted': {
      const id = env.idOf(fact.what);
      return id === undefined ? null : id !== null && countOf(state, id, 'exerted') > 0;
    }
    case 'enlisted': {
      const id = env.idOf(fact.what);
      return id === undefined ? null : id !== null && (state.turn.combat?.enlisted ?? []).includes(id);
    }
    case 'damagedIt': {
      const [by, what] = [env.idOf(fact.by), env.idOf(fact.what)];
      if (by === undefined || what === undefined) return null;
      return by !== null && what !== null && (readTurnLog(state)?.damagedBy[what] ?? []).includes(by);
    }
    case 'resolved': case 'activated': return null;
    // CR 120.10: noted by damage.ts as the damage was dealt, with who controlled the permanent then.
    case 'excessDamage':
      if (fact.of) { const id = env.idOf(fact.of); return id === undefined ? null : (readTurnLog(state)?.excess ?? []).some((x) => x.obj === id); }
      return (readTurnLog(state)?.excess ?? []).some((x) => (fact.types === undefined || fact.types.some((t) => x.types.includes(t)))
        && (fact.controller === undefined || (x.controller === env.controller) === (fact.controller === 'you')));
  }
}

/**
 * "... dealt combat damage to a player this turn, ... that player ...": the players a dealtDamage
 * fact that names players is about, for the ability to speak of. null: the condition is no such
 * fact, or the players cannot be told.
 */
export function factPlayers(state: GameState, fact: TurnFactIR, env: FactEnv): Seat[] | null {
  if (fact.k !== 'dealtDamage' || fact.to === undefined) return null;
  const d = dealers(state, fact, env);
  return d === null || d.unknown ? null : d.seats;
}
