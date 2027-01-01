// Dungeons and the initiative (CR 309, 701.49, 727).
//
// A dungeon card is no card of a deck: which one a player is in, and the room their venture marker is on, are kept on the
// player (PlayerState.dungeon; the dungeons they have completed in PlayerState.dungeons), public both. Nothing in the
// game can touch the card itself, so it is no object. A room ability is triggered by the 'venture' event and controlled
// by that player (triggers.collect asks dungeonTriggers); its binding `run` says from which dungeon it is, so that a
// dungeon is only completed when the ability of its last room has left the stack (CR 309.6, 704.5t; checkDungeons).
//
// The initiative is a designation like the monarch's (monarch.ts), with three triggered abilities of its own (CR 727.2).
import type { GameEvent } from './events.js';
import { emit } from './events.js';
import type { AbilityOf, StepIR, TriggerIR } from './ir.js';
import { dataSpan } from './ir.js';
import type { Derived, GameState, ObjId, PendingTrigger, Seat } from './state.js';
import { findObject, hasType, isPlaying, playerOf } from './state.js';

export interface Room {
  name: string;
  /** What its room ability does, in words and as instructions. */
  text: string;
  steps: readonly StepIR[];
  /** The rooms its arrows point to, by index; none: the bottommost room. */
  to: readonly number[];
}
export type DungeonName = 'Lost Mine of Phandelver' | 'Dungeon of the Mad Mage' | 'Tomb of Annihilation' | 'Undercity';
/** The binding of a room ability that says from which of its player's dungeons it is. */
const ROOM_RUN = 'run';
export const UNDERCITY: DungeonName = 'Undercity';

const CREATURE = { t: 'target' as const, i: 0, req: { what: 'object' as const, filter: { types: ['creature' as const] }, min: 1, max: 1, text: 'target creature' } };
const scry = (n: number): StepIR[] => [{ op: 'scry', who: 'you', n }];
const treasure: StepIR[] = [{ op: 'token', n: 1, spec: { colors: [], supertypes: [], types: ['artifact'], subtypes: ['Treasure'], abilities: [], predefined: 'Treasure' } }];
const creature = (color: 'R' | 'B', subtypes: string[], power: number, toughness: number, n = 1, more: { name?: string; legendary?: true; kw?: 'menace' | 'deathtouch' } = {}): StepIR[] => [{ op: 'token', n, spec: {
  ...(more.name ? { name: more.name } : {}), colors: [color], supertypes: more.legendary ? ['legendary'] : [], types: ['creature'], subtypes, power, toughness,
  abilities: more.kw ? [{ kind: 'keyword', kw: more.kw, conf: 'understood', span: dataSpan(more.kw) }] : [],
} }];
const loses2Unless = (part: Extract<StepIR, { op: 'pay' }>['cost']['parts'][number]): StepIR[] =>
  [{ op: 'pay', who: 'eachPlayer', each: true, cost: { parts: [part] }, otherwise: { steps: [{ op: 'loseLife', who: 'thatPlayer', n: 2 }] } }];
const giveUp = (type: 'artifact' | 'creature' | 'land'): StepIR => ({ op: 'playerSacrifices', who: 'you', filter: { types: [type] }, n: 1 });

/** The dungeons, topmost room first. */
export const DUNGEONS: Readonly<Record<DungeonName, readonly Room[]>> = {
  'Lost Mine of Phandelver': [
    { name: 'Cave Entrance', text: 'Scry 1.', steps: scry(1), to: [1, 2] },
    { name: 'Goblin Lair', text: 'Create a 1/1 red Goblin creature token.', steps: creature('R', ['Goblin'], 1, 1), to: [3, 4] },
    { name: 'Mine Tunnels', text: 'Create a Treasure token.', steps: treasure, to: [4, 5] },
    { name: 'Storeroom', text: 'Put a +1/+1 counter on target creature.', steps: [{ op: 'counters', kind: '+1/+1', n: 1, on: CREATURE }], to: [6] },
    { name: 'Dark Pool', text: 'Each opponent loses 1 life and you gain 1 life.', steps: [{ op: 'loseLife', who: 'eachOpponent', n: 1 }, { op: 'gainLife', who: 'you', n: 1 }], to: [6] },
    { name: 'Fungi Cavern', text: 'Target creature gets -4/-0 until your next turn.', steps: [{ op: 'pump', what: CREATURE, p: -4, t: 0, dur: 'untilYourNextTurn' }], to: [6] },
    { name: 'Temple of Dumathoin', text: 'Draw a card.', steps: [{ op: 'draw', who: 'you', n: 1 }], to: [] },
  ],
  'Dungeon of the Mad Mage': [
    { name: 'Yawning Portal', text: 'You gain 1 life.', steps: [{ op: 'gainLife', who: 'you', n: 1 }], to: [1] },
    { name: 'Dungeon Level', text: 'Scry 1.', steps: scry(1), to: [2, 3] },
    { name: 'Goblin Bazaar', text: 'Create a Treasure token.', steps: treasure, to: [4] },
    { name: 'Twisted Caverns', text: "Target creature can't attack until your next turn.", steps: [{ op: 'rule', what: CREATURE, rule: 'cantAttack', dur: 'untilYourNextTurn' }], to: [4] },
    { name: 'Lost Level', text: 'Scry 2.', steps: scry(2), to: [5, 6] },
    { name: 'Runestone Caverns', text: 'Exile the top two cards of your library. You may play them.', steps: [{ op: 'impulse', who: 'you', n: 2, dur: 'permanent' }], to: [7] },
    { name: "Muiral's Graveyard", text: 'Create two 1/1 black Skeleton creature tokens.', steps: creature('B', ['Skeleton'], 1, 1, 2), to: [7] },
    { name: 'Deep Mines', text: 'Scry 3.', steps: scry(3), to: [8] },
    { name: "Mad Wizard's Lair", text: 'Draw three cards and reveal them. You may cast one of them without paying its mana cost.',
      steps: [{ op: '_drawn', at: 'before' }, { op: 'draw', who: 'you', n: 3 }, { op: '_drawn', at: 'after' }, { op: 'castNow', what: { t: 'it' }, optional: true, free: true }], to: [] },
  ],
  'Tomb of Annihilation': [
    { name: 'Trapped Entry', text: 'Each player loses 1 life.', steps: [{ op: 'loseLife', who: 'eachPlayer', n: 1 }], to: [1, 2] },
    { name: 'Veils of Fear', text: 'Each player loses 2 life unless they discard a card.', steps: loses2Unless({ k: 'discard', what: { t: 'choose', filter: { zone: 'hand' } }, n: 1 }), to: [3] },
    { name: 'Oubliette', text: 'Discard a card and sacrifice an artifact, a creature, and a land.', steps: [{ op: 'discard', who: 'you', n: 1 }, giveUp('artifact'), giveUp('creature'), giveUp('land')], to: [4] },
    { name: 'Sandfall Cell', text: 'Each player loses 2 life unless they sacrifice an artifact, a creature, or a land.', steps: loses2Unless({ k: 'sacrifice', what: { t: 'choose', filter: { types: ['artifact', 'creature', 'land'], controller: 'you' } }, n: 1 }), to: [4] },
    { name: 'Cradle of the Death God', text: 'Create The Atropal, a legendary 4/4 black God Horror creature token with deathtouch.', steps: creature('B', ['God', 'Horror'], 4, 4, 1, { name: 'The Atropal', legendary: true, kw: 'deathtouch' }), to: [] },
  ],
  Undercity: [
    { name: 'Secret Entrance', text: 'Search your library for a basic land card, reveal it, put it into your hand, then shuffle.',
      steps: [{ op: 'search', who: 'you', filter: { types: ['land'], supertypes: ['basic'] }, to: 'hand', n: 1, reveal: true }, { op: 'shuffle', who: 'you' }], to: [1, 2] },
    { name: 'Forge', text: 'Put two +1/+1 counters on target creature.', steps: [{ op: 'counters', kind: '+1/+1', n: 2, on: CREATURE }], to: [3, 4] },
    { name: 'Lost Well', text: 'Scry 2.', steps: scry(2), to: [4, 5] },
    { name: 'Trap!', text: 'Target player loses 5 life.', steps: [{ op: 'loseLife', who: 'targetPlayer', n: 5, whoRef: { t: 'target', i: 0, req: { what: 'player', players: 'any', min: 1, max: 1, text: 'target player' } } }], to: [6] },
    { name: 'Arena', text: 'Goad target creature.', steps: [{ op: 'goad', what: CREATURE }], to: [6, 7] },
    { name: 'Stash', text: 'Create a Treasure token.', steps: treasure, to: [7] },
    { name: 'Archives', text: 'Draw a card.', steps: [{ op: 'draw', who: 'you', n: 1 }], to: [8] },
    { name: 'Catacombs', text: 'Create a 4/1 black Skeleton creature token with menace.', steps: creature('B', ['Skeleton'], 4, 1, 1, { kw: 'menace' }), to: [8] },
    { name: 'Throne of the Dead Three', text: 'Reveal the top ten cards of your library. Put a creature card from among them onto the battlefield with three +1/+1 counters on it. It gains hexproof until your next turn. Then shuffle.',
      steps: [
        { op: 'dig', who: 'you', n: 10, take: 1, filter: { types: ['creature'] }, to: 'battlefield', rest: 'top', reveal: true, must: true, counters: { '+1/+1': 3 } },
        { op: 'grant', what: { t: 'it' }, abilities: [{ kind: 'keyword', kw: 'hexproof', conf: 'understood', span: dataSpan('hexproof') }], dur: 'untilYourNextTurn' }, { op: 'shuffle', who: 'you' },
      ], to: [] },
  ],
};
export const DUNGEON_NAMES = Object.keys(DUNGEONS) as DungeonName[];

/** The dungeons that may be entered: Undercity only where the words say so (its own first line), and then nothing else (CR 701.49d). */
export const dungeonsFor = (undercity: boolean): DungeonName[] => (undercity ? [UNDERCITY] : DUNGEON_NAMES.filter((n) => n !== UNDERCITY));

/** Whether this player has completed a dungeon, or the one of that name (CR 309.7). */
export const hasCompleted = (state: GameState, seat: Seat, name?: string): boolean => {
  const done = state.players[seat]?.dungeons ?? [];
  return name === undefined ? done.length > 0 : done.some((d) => d.toLowerCase() === name.toLowerCase());
};

const roomsOf = (state: GameState, seat: Seat): readonly Room[] => { const at = state.players[seat]?.dungeon; return at ? DUNGEONS[at.name] : []; };
/** The room the player's venture marker is on. */
export const roomOf = (state: GameState, seat: Seat): Room | null => roomsOf(state, seat)[state.players[seat]?.dungeon?.room ?? -1] ?? null;

/** Puts the marker on a room, which triggers its ability (CR 309.4c). */
export function moveMarker(state: GameState, seat: Seat, room: number): void {
  const at = playerOf(state, seat).dungeon;
  if (!at) return;
  at.room = room;
  emit(state, 'public', { k: 'venture', seat, dungeon: at.name, room, run: at.run });
}

/** A dungeon comes into the command zone with the marker on its topmost room (CR 309.4a). */
export function enterDungeon(state: GameState, seat: Seat, name: DungeonName): void {
  const p = playerOf(state, seat);
  p.dungeonRuns = (p.dungeonRuns ?? 0) + 1;
  p.dungeon = { name, room: 0, run: p.dungeonRuns };
  moveMarker(state, seat, 0);
}

/** The dungeon leaves the game, which completes it (CR 309.7). */
export function completeDungeon(state: GameState, seat: Seat): void {
  const p = playerOf(state, seat);
  if (!p.dungeon) return;
  const { name } = p.dungeon;
  delete p.dungeon;
  p.dungeons = [...(p.dungeons ?? []), name];
  emit(state, 'public', { k: 'dungeonDone', seat, dungeon: name });
}

/** Whether a player's marker is on the last room of a dungeon. */
export const dungeonsEnding = (state: GameState): boolean => state.players.some((p) => p.dungeon !== undefined && roomOf(state, p.seat)?.to.length === 0);

/** CR 704.5t: a dungeon whose last room has been reached is completed once that room's ability is neither waiting nor on the stack. What happened must have triggered already (sba.ts). */
export function checkDungeons(state: GameState): void {
  for (const p of state.players) {
    if (!p.dungeon || roomOf(state, p.seat)?.to.length !== 0) continue;
    const { run } = p.dungeon;
    const its = (x: { controller: Seat; bindings: Record<string, unknown> }): boolean => x.controller === p.seat && JSON.stringify(x.bindings[ROOM_RUN]) === JSON.stringify({ n: run });
    if (state.pendingTriggers.some(its) || state.zones.stack.some((id) => { const o = findObject(state, id); return o?.stack ? its({ controller: o.controller, bindings: o.stack.bindings }) : false; })) continue;
    completeDungeon(state, p.seat);
  }
}

// ---------------------------------------------------------------------------------------------
// The initiative (CR 727)
// ---------------------------------------------------------------------------------------------

/** Who has the initiative, or null. */
export function initiativeOf(state: GameState): Seat | null {
  const seat = state.initiative;
  return seat !== undefined && isPlaying(state, seat) ? seat : null;
}

/** A player takes the initiative, also one who has it already, which triggers all the same (CR 727.3, 727.5). */
export function takeInitiative(state: GameState, seat: Seat): void {
  if (!isPlaying(state, seat)) return;
  state.initiative = seat;
  emit(state, 'public', { k: 'designation', as: 'initiative', seat });
}

/** CR 727.4: it goes to the active player, or to the next one in turn order, as the player who has it leaves. */
export function initiativeLeft(state: GameState, leaving: readonly Seat[]): void {
  if (state.initiative === undefined || !leaving.includes(state.initiative)) return;
  for (let i = 0; i < state.seats; i++) {
    const seat = (state.turn.active + i) % state.seats;
    if (isPlaying(state, seat)) return takeInitiative(state, seat);
  }
  delete state.initiative;
}

/** The 'initiative' fix: who has it, or nobody; nothing triggers. */
export function setInitiativeByFix(state: GameState, seat: Seat | null): void {
  if (seat === null) delete state.initiative; else state.initiative = seat;
}

/** The 'dungeon' fix: the marker is on this room, or the player is in no dungeon. */
export function setDungeonByFix(state: GameState, seat: Seat, name: DungeonName | null, room: number): void {
  const p = playerOf(state, seat);
  if (name === null) { delete p.dungeon; return; }
  p.dungeonRuns = (p.dungeonRuns ?? 0) + 1;
  p.dungeon = { name, room, run: p.dungeonRuns };
}
/** The 'dungeonDone' fix. */
export function setCompletedByFix(state: GameState, seat: Seat, name: DungeonName, done: boolean): void {
  const p = playerOf(state, seat);
  const others = (p.dungeons ?? []).filter((d) => d !== name);
  const now = done ? [...others, name] : others;
  if (now.length > 0) p.dungeons = now; else delete p.dungeons;
}

const INITIATIVE_TEXT = {
  upkeep: 'At the beginning of the upkeep of the player who has the initiative, that player ventures into Undercity.',
  damage: 'Creatures dealt combat damage to the player who has the initiative: their controller takes the initiative.',
  taken: 'Whenever a player takes the initiative, that player ventures into Undercity.',
} as const;

// ---------------------------------------------------------------------------------------------
// Their triggered abilities, none of which has a source among the objects
// ---------------------------------------------------------------------------------------------

const ability = (text: string, when: TriggerIR, steps: readonly StepIR[]): AbilityOf<'triggered'> =>
  ({ kind: 'triggered', conf: 'understood', span: dataSpan(text), optional: false, when, effect: { steps: JSON.parse(JSON.stringify(steps)) as StepIR[] } });

/**
 * A room ability (CR 309.4c), and those of the initiative (CR 727.2). seen: what this pass over the
 * events has already triggered: all combat damage of one step is in one pass, and "one or more creatures" of one player trigger once.
 */
export function dungeonTriggers(state: GameState, e: GameEvent, find: (id: ObjId) => Derived | null, seen: Set<string>): Omit<PendingTrigger, 'id'>[] {
  const b = e.e;
  const base = { source: null, sourceLki: null, abilityIndex: null, delayed: null, event: e.seq, confidence: 'understood' as const, bindings: {} };
  if (b.k === 'venture') {
    const room = DUNGEONS[b.dungeon][b.room];
    if (!room || !isPlaying(state, b.seat)) return [];
    const text = room.name + ': ' + room.text;
    return [{ ...base, controller: b.seat, builtin: 'room', bindings: { [ROOM_RUN]: { n: b.run } }, text, ability: ability(text, { ev: 'state' }, room.steps) }];
  }
  const venture: StepIR[] = [{ op: 'venture', undercity: true }];
  if (b.k === 'designation' && b.as === 'initiative' && b.seat !== null) {
    return [{ ...base, controller: b.seat, builtin: 'initiative', text: INITIATIVE_TEXT.taken, ability: ability(INITIATIVE_TEXT.taken, { ev: 'state' }, venture) }];
  }
  const holder = initiativeOf(state);
  if (holder === null) return [];
  if (b.k === 'step' && b.step === 'upkeep' && b.active === holder) {
    return [{ ...base, controller: holder, builtin: 'initiative', text: INITIATIVE_TEXT.upkeep, ability: ability(INITIATIVE_TEXT.upkeep, { ev: 'step', step: 'upkeep' }, venture) }];
  }
  if (b.k === 'damage' && b.combat && b.n > 0 && 'player' in b.to && b.to.player === holder) {
    const src = find(b.src);
    if (!src || !hasType(src, 'creature')) return [];
    const key = 'initiative/' + src.controller;
    if (seen.has(key)) return [];
    seen.add(key);
    return [{ ...base, controller: holder, builtin: 'initiative', bindings: { player: { player: src.controller } }, text: INITIATIVE_TEXT.damage, ability: ability(INITIATIVE_TEXT.damage, { ev: 'dealsDamage', combat: true }, [{ op: 'takeInitiative', who: 'thatPlayer' }]) }];
  }
  return [];
}
