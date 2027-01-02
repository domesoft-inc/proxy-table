// Manual corrections (docs/RULES-ENGINE.md sections 0.2 and 5.4): the players' escape hatch.
//
// A fix is never refused for being against the rules. It is refused only when it names something
// the fixer cannot see (an object hidden from them, exactly as view.canSee decides), a seat or a
// zone that does not exist, or when it would show someone a hidden card (looking at another
// player's library, revealing a card that is not yours). Moves go through zones.moveObject, so
// the zone events fire and triggers, the commander rule (CR 903.9b) and state-based actions see
// them; characteristic changes become ContinuousEffects with origin 'fix'. Every fix is logged
// with one public 'fix' event, emitted before its effects so the log reads in order.
import { unattach } from './bestow.js';
import { copiableValuesOf, isCopying, otherFace } from './copyValues.js';
import type { Action, FixOp, FixOf } from './actions.js';
import { dropPending, pushTask } from './agenda.js';
import { endCast } from './casting.js';
import { chars, controllerOf } from './characteristics.js';
import { ENDURING_STORY, setBlessing } from './blessing.js';
import { chosenProblem, writeChosen } from './chosen.js';
import { createEmblem, removeEmblem } from './emblems.js';
import { hasOtherFace, setDayNightByFix, showOtherFace } from './dayNight.js';
import { partTurns, partsOf, splitByHand } from './merged.js';
import { mergeWith } from './mutate.js';
import { DUNGEONS, DUNGEON_NAMES, setCompletedByFix, setDungeonByFix, setInitiativeByFix } from './dungeons.js';
import { setMonarchByFix } from './monarch.js';
import { compileText } from './text/compile.js';
import { clone, findNonJson } from './clone.js';
import { defenderFor, removeFromCombat } from './combat.js';
import { noteController } from './control.js';
import { dropExtraPhases, dropExtraTurns, phaseWords, seatWord } from './turnOrder.js';
import type { FixModule, Outcome, Refusal } from './contracts.js';
import { emit } from './events.js';
import type { KeywordId } from './ir.js';
import { HAND_MARKS, KEYWORD_IDS, keywordAbility } from './ir.js';
import { tapsToAttack } from './keywords.js';
import { isFlipCard } from './halves.js';
import type { CardLibrary } from './library.js';
import { showHidden } from './linked.js';
import { findDef, hasBack } from './library.js';
import { newId } from './rng.js';
import { removeFromStack } from './stack.js';
import { endThisCombat, offsetTableTurn } from './turn.js';
import { phaseIn } from './phasing.js';
import { givePriority } from './priority.js';
import type {
  ContinuousEffect, EffectDuration, GameObject, GameState, Layer, ManaType, Modification, ObjId, Seat, Step, Target, TokenDef, ZoneName } from './state.js';
import { finish as finishPassing } from './passing.js';
import { COLORS, MANA_TYPES, STEPS, ZONE_NAMES, castTaskOf, countTurn, findObject, isPlaying, makeCombat, makeMoveRequest, phaseOf, readTurnLog, stamp, zoneList, howMany } from './state.js';
import { canSee } from './view.js';
import { completeTokenDef } from './tokenDefs.js';
import { createStackAbility, createToken, draw, loyaltyAfterTransform, moveObject, moveObjects, shuffleLibrary } from './zones.js';
import { separate } from './swarm.js';
import { MAX_SPEED, setSpeed } from './speed.js';

/** Bounds on numbers a fix may carry, so a hostile message cannot make the state absurd. */
const MAX_N = 100;
const MAX_TEXT = 2000;

const no = (reason: string): Refusal => ({ ok: false, reason, fix: null });
const OK: Outcome = { ok: true };
const CANNOT_SEE = 'You cannot see that card.';

const isInt = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n);
const inRange = (n: unknown, lo: number, hi: number): n is number => isInt(n) && n >= lo && n <= hi;

/** What a fix may name, checked for one fixer. Each returns a refusal reason, or null when fine. */
interface Checks {
  /** The object exists and the fixer can see it; the same answer for "hidden" and "gone", so refusals tell nothing. */
  obj(id: unknown): string | null;
  onBattlefield(id: unknown): string | null;
  seat(s: unknown): string | null;
  target(t: unknown): string | null;
  zone(z: unknown): string | null;
}

function checksFor(state: GameState, seat: Seat): Checks {
  const visible = (id: unknown): GameObject | null => {
    if (typeof id !== 'string') return null;
    const obj = findObject(state, id);
    return obj && canSee(state, obj, seat) ? obj : null;
  };
  const c: Checks = {
    obj: (id) => (visible(id) ? null : CANNOT_SEE),
    onBattlefield: (id) => {
      const obj = visible(id);
      if (!obj) return CANNOT_SEE;
      return obj.zone === 'battlefield' ? null : 'That is not a permanent on the battlefield.';
    },
    seat: (s) => (inRange(s, 0, state.seats - 1) ? null : 'There is no such player.'),
    target: (t) => {
      if (typeof t !== 'object' || t === null) return 'That is not a player or a card.';
      if ('player' in t) return c.seat((t as { player: unknown }).player);
      if ('obj' in t) return c.obj((t as { obj: unknown }).obj);
      return 'That is not a player or a card.';
    },
    zone: (z) => (typeof z === 'string' && (ZONE_NAMES as readonly string[]).includes(z) ? null : 'There is no such zone.'),
  };
  return c;
}

/** A light shape check of a token definition sent by a player (CR 111.4): enough for the engine to read it safely. */
function tokenProblem(lib: CardLibrary, def: unknown): string | null {
  const bad = 'That token is not well formed.';
  if (typeof def !== 'object' || def === null || findNonJson(def) !== null) return bad;
  const d = def as Partial<TokenDef>;
  const v = d.values;
  if (!v || typeof v.name !== 'string' || v.name.length > 200) return bad;
  const lists = [v.manaCost, v.colors, v.supertypes, v.types, v.subtypes, v.abilities];
  if (!lists.every(Array.isArray)) return bad;
  if (!v.colors.every((c) => (COLORS as readonly unknown[]).includes(c))) return bad;
  const stat = (s: unknown): boolean => s === null || (typeof s === 'object' && s !== null && isInt((s as { n: unknown }).n) && typeof (s as { star: unknown }).star === 'boolean');
  if (!stat(v.power) || !stat(v.toughness) || !stat(v.loyalty)) return bad;
  const confs = ['understood', 'partial', 'none'];
  const abilityOk = (a: unknown): boolean => {
    if (typeof a !== 'object' || a === null) return false;
    const ab = a as { kind?: unknown; conf?: unknown; span?: { text?: unknown } };
    return typeof ab.kind === 'string' && confs.includes(ab.conf as string) && typeof ab.span === 'object' && ab.span !== null && typeof ab.span.text === 'string';
  };
  if (!v.abilities.every(abilityOk)) return bad;
  // A def key the library does not have is not a reason to refuse (the token menu names the
  // player's own database entry, which the room may never have been sent): completeTokenDef drops it.
  if (d.def !== null && (typeof d.def !== 'string' || d.def.length > 300)) return bad;
  return null;
}

/**
 * Takes a spell or ability off the stack. A trigger is skipped even in the middle of resolving:
 * whatever it was still asking or doing goes with it, and the active player gets priority again
 * (CR 117.3b). What it had already done stays. A spell it was in the middle of casting ("you may
 * cast it without paying its mana cost", CR 608.2g) had not been cast yet: that cast is taken
 * back first, as its caster could have done (CR 734.1), so no half-cast spell is left behind.
 */
function takeOffStack(state: GameState, lib: CardLibrary, obj: ObjId, to: ZoneName): void {
  const trigger = findObject(state, obj)?.stack?.kind === 'triggered';
  const resolving = (): number => (trigger ? state.agenda.findIndex((t) => t.k === 'resolveTop' && t.memo.obj === obj) : -1);
  let at = resolving();
  const cast = state.casting;
  if (at >= 0 && cast !== null && state.agenda.some((t, i) => i > at && castTaskOf(t) === cast.obj)) {
    endCast(state, 'cancelled');
    at = resolving();
  }
  if (at >= 0) {
    // Everything queued above the resolution is part of it, the open question included.
    state.pending = null;
    state.agenda.length = at;
  }
  removeFromStack(state, lib, obj, 'fix', to);
  if (at >= 0) givePriority(state, state.turn.active);
}

/** Everything wrong with a fix for this seat, before anything is changed. */
function problem(state: GameState, lib: CardLibrary, seat: Seat, op: FixOp): string | null {
  const c = checksFor(state, seat);
  switch (op.op) {
    case 'move':
      return c.obj(op.obj) ?? c.zone(op.to) ?? (op.pos === 'top' || op.pos === 'bottom' ? null : 'That is not a library position.')
        ?? (op.controller === null ? null : c.seat(op.controller));
    case 'tap': return c.onBattlefield(op.obj);
    case 'counters':
      if (typeof op.kind !== 'string' || op.kind === '' || op.kind.length > 40 || !inRange(op.delta, -MAX_N, MAX_N)) return 'That is not a number of counters.';
      return c.target(op.on);
    case 'damage': return c.onBattlefield(op.obj) ?? (inRange(op.set, 0, 1000) ? null : 'That is not an amount of damage.');
    case 'choice': return c.onBattlefield(op.obj) ?? chosenProblem(op.chosen, state.seats);
    case 'encode': return c.obj(op.obj) ?? (findObject(state, op.obj)?.zone !== 'exile' ? 'Only a card in exile can be encoded on a creature.' : op.on === null ? null : c.onBattlefield(op.on));
    case 'haunt': return c.obj(op.obj) ?? (findObject(state, op.obj)?.zone !== 'exile' ? 'Only a card in exile can haunt a creature.' : op.on === null ? null : c.onBattlefield(op.on));
    case 'mark': return c.onBattlefield(op.obj) ?? ((HAND_MARKS as readonly string[]).includes(op.as) ? null : 'There is no such mark.');
    case 'pt':
      return c.obj(op.obj) ?? (inRange(op.power, -1000, 1000) && inRange(op.toughness, -1000, 1000) ? null : 'That is not a power and toughness.');
    case 'keyword': return c.obj(op.obj) ?? ((KEYWORD_IDS as readonly string[]).includes(op.kw) ? null : 'There is no such keyword.');
    case 'control': {
      const where = c.obj(op.obj) ?? c.seat(op.to);
      if (where) return where;
      const zone = findObject(state, op.obj)?.zone;
      return zone === 'battlefield' || zone === 'stack' ? null : 'Only a permanent or a spell has a controller.';
    }
    case 'attach':
      if (c.onBattlefield(op.obj)) return c.onBattlefield(op.obj);
      if (op.to === null) return null;
      if ('obj' in op.to && op.to.obj === op.obj) return 'Nothing can be attached to itself.';
      return 'obj' in op.to ? c.onBattlefield(op.to.obj) : c.target(op.to);
    case 'duplicateToken': {
      const where = c.onBattlefield(op.obj);
      if (where) return where;
      const obj = findObject(state, op.obj) as GameObject;
      if (obj.kind !== 'token') return 'That is not a token.';
      return copiableValuesOf(state, lib, obj) ? null : 'A face-down token cannot be copied here.';
    }
    case 'separate': {
      // (Of a pile of triggers those taken out resolve first, piles.ts.)
      const where = findObject(state, op.obj)?.zone === 'stack' ? null : c.onBattlefield(op.obj);
      if (where) return where;
      const many = howMany(findObject(state, op.obj));
      if (many < 2) return 'That is only one, not a stack of many.';
      return inRange(op.n, 1, many - 1) ? null : 'Take out 1 to ' + (many - 1) + ' of them.';
    }
    case 'merge': {
      const where = c.obj(op.obj) ?? c.onBattlefield(op.onto);
      if (where) return where;
      const [part, host] = [findObject(state, op.obj) as GameObject, findObject(state, op.onto) as GameObject];
      if (typeof op.over !== 'boolean') return 'Say whether it goes on top or underneath.';
      if (part.id === host.id) return 'A permanent cannot merge with itself.';
      if (part.kind !== 'card' && part.kind !== 'token') return 'Only a card or a token can merge with a permanent.';
      if (part.zone === 'stack') return 'Take the spell off the stack first.';
      if (part.zone === 'phased') return 'That permanent is phased out.';
      return part.owner === host.owner ? null : 'Only cards with the same owner can be one permanent.';
    }
    case 'split': return c.onBattlefield(op.obj) ?? (findObject(state, op.obj)?.pile ? null : 'Nothing lies under that permanent.');
    case 'transform': {
      const where = c.obj(op.obj);
      if (where) return where;
      const obj = findObject(state, op.obj) as GameObject;
      const card = obj.card === null ? undefined : state.cards[obj.card];
      const def = card ? findDef(lib, card.def) : undefined;
      if (obj.pile?.some((p) => partTurns(state, lib, p))) return null;
      if (obj.tokenDef) return hasOtherFace(state, lib, obj) ? null : 'That token has only one face.';
      return def && (hasBack(def) || isFlipCard(def)) ? null : 'That card has only one face.';
    }
    case 'removeFromCombat': return c.onBattlefield(op.obj);
    case 'addAttacker':
      // A player or a permanent (CR 508.1b): combat may only name what is on the battlefield.
      return c.onBattlefield(op.obj) ?? (typeof op.target === 'object' && op.target !== null && 'obj' in op.target ? c.onBattlefield(op.target.obj) : c.target(op.target));
    case 'addBlocker':
      return c.onBattlefield(op.obj) ?? c.onBattlefield(op.blocking)
        ?? (state.turn.combat?.attackers.some((a) => a.id === op.blocking) ? null : 'That creature is not attacking.');
    case 'removeStackItem': {
      const where = c.obj(op.obj) ?? c.zone(op.to);
      if (where) return where;
      return findObject(state, op.obj)?.zone === 'stack' ? null : 'That is not on the stack.';
    }
    case 'addStackItem':
      if (typeof op.text !== 'string' || op.text.length > MAX_TEXT) return 'That text is too long.';
      return op.source === null ? null : c.obj(op.source);
    case 'token': return c.seat(op.controller) ?? (inRange(op.n, 1, MAX_N) ? null : 'That is not a number of tokens.') ?? tokenProblem(lib, op.def);
    case 'life': return c.seat(op.seat) ?? (inRange(op.set, -1_000_000, 1_000_000) ? null : 'That is not a life total.');
    case 'commanderDamage':
      return c.seat(op.seat) ?? (state.cards[op.card]?.commander ? null : 'That is not a commander.') ?? (inRange(op.set, 0, 1000) ? null : 'That is not an amount of damage.');
    case 'commanderCasts':
      return (state.cards[op.card]?.commander ? null : 'That is not a commander.') ?? (inRange(op.set, 0, 1000) ? null : 'That is not a number of casts.');
    case 'addMana':
      return c.seat(op.seat) ?? (Array.isArray(op.mana) && op.mana.length <= MAX_N && op.mana.every((m) => (MANA_TYPES as readonly string[]).includes(m)) ? null : 'That is not mana.');
    case 'draw': case 'mill': return c.seat(op.seat) ?? (inRange(op.n, 0, MAX_N) ? null : 'That is not a number of cards.');
    case 'shuffle': return c.seat(op.seat);
    case 'reveal': {
      if (!(op.to === 'all' || (Array.isArray(op.to) && op.to.every((s) => c.seat(s) === null)))) return 'There is no such player.';
      if (!Array.isArray(op.objs) || op.objs.length === 0 || op.objs.length > MAX_N) return 'Choose the cards to reveal.';
      for (const id of op.objs) {
        const where = c.obj(id);
        if (where) return where;
        const obj = findObject(state, id) as GameObject;
        // Your own cards, or what everyone may see already: showing anything else would reveal it (CR 701.20a).
        if (obj.owner !== seat && obj.controller !== seat && !canSee(state, obj, null)) return 'You can only reveal your own cards.';
      }
      return null;
    }
    case 'look': {
      const where = c.seat(op.seat) ?? (inRange(op.n, 1, MAX_N) ? null : 'That is not a number of cards.');
      if (where) return where;
      if (op.seat === seat) return null;
      const top = topOf(state, op.seat, op.n);
      // CR 701.20e: looking at another player's library shows hidden cards, unless everyone may see them anyway.
      return top.every((id) => findObject(state, id)?.revealedTo === 'all') ? null : 'You may only look at your own library.';
    }
    case 'setStep':
      return ((STEPS as readonly string[]).includes(op.step) ? null : 'There is no such step.') ?? (op.active === null ? null : c.seat(op.active));
    case 'setPriority':
      if (op.seat === null) return null;
      return c.seat(op.seat) ?? (isPlaying(state, op.seat) ? null : 'That player is out of the game.');
    case 'initiative': return op.seat === null ? null : c.seat(op.seat);
    case 'dungeonDone': return c.seat(op.seat) ?? (DUNGEON_NAMES.includes(op.name) ? null : 'There is no such dungeon.');
    case 'dungeon': {
      if (op.name === null) return c.seat(op.seat);
      if (!DUNGEON_NAMES.includes(op.name)) return 'There is no such dungeon.';
      const rooms = DUNGEONS[op.name].length;
      return c.seat(op.seat) ?? (Number.isInteger(op.room) && op.room >= 1 && op.room <= rooms ? null : op.name + ' has rooms 1 to ' + rooms + '.');
    }
    case 'speed': return c.seat(op.seat) ?? (Number.isInteger(op.set) && op.set >= 0 && op.set <= MAX_SPEED ? null : 'Speed is a number from 0 to 4.');
    case 'dayNight': return op.is === null || op.is === 'day' || op.is === 'night' ? null : 'Say day, night or neither.';
    case 'monarch': return op.seat === null ? null : c.seat(op.seat);
    case 'blessing': case 'story': return c.seat(op.seat) ?? (typeof op.has === 'boolean' ? null : 'Say whether they have it.');
    case 'emblem': return c.seat(op.seat) ?? (typeof op.text === 'string' && op.text.trim() !== '' && op.text.length <= MAX_TEXT ? null : 'Type what the emblem says.');
    case 'removeEmblem': return typeof op.obj === 'string' && state.objects[op.obj]?.kind === 'emblem' ? null : 'That is not an emblem.';
    case 'reaskPrompt': return state.pending ? null : 'No question is waiting.';
    case 'undoVerdict': return state.verdict?.applied && state.verdict.checkpoint ? null : 'There is no win or loss by an effect to take back (it can be taken back only until the game goes on).';
    case 'endGame':
      return Array.isArray(op.winners) && op.winners.every((s) => c.seat(s) === null) && new Set(op.winners).size === op.winners.length
        ? null : 'There is no such player.';
    default: return 'That is not a fix the engine knows.';
  }
}

/** The ids of the top n cards of a library, top first. */
function topOf(state: GameState, seat: Seat, n: number): ObjId[] {
  return zoneList(state, 'library', seat).slice(-n).reverse();
}

/** A continuous effect from a fix (CR 611.2): locked to this object, timestamped now (CR 613.7). */
function addEffect(state: GameState, seat: Seat, obj: ObjId, layer: Layer, modify: Modification, until: 'endOfTurn' | 'permanent'): void {
  const duration: EffectDuration = until === 'endOfTurn' ? 'untilEOT' : 'permanent';
  const effect: ContinuousEffect = {
    id: newId(state, 'e', (id) => state.effects.some((e) => e.id === id)),
    layer,
    timestamp: stamp(state),
    source: null,
    controller: seat,
    affected: { locked: [obj] },
    modify,
    cda: false,
    duration,
    createdTurn: state.turn.number,
    origin: 'fix',
  };
  state.effects.push(effect);
}

function setCounters(state: GameState, on: Target, kind: string, delta: number): void {
  let applied = 0;
  if ('player' in on) {
    const p = state.players[on.player];
    if (!p) return;
    if (kind === 'poison') {
      // CR 122.1f: poison counters are a player's; state.poison holds them.
      const next = Math.max(0, p.poison + delta);
      applied = next - p.poison;
      p.poison = next;
    } else {
      const cur = p.counters[kind] ?? 0;
      const next = Math.max(0, cur + delta);
      applied = next - cur;
      if (next === 0) delete p.counters[kind];
      else p.counters[kind] = next;
    }
  } else {
    const obj = findObject(state, on.obj);
    if (!obj) return;
    const cur = obj.counters[kind] ?? 0;
    const next = Math.max(0, cur + delta);
    applied = next - cur;
    if (next === 0) delete obj.counters[kind];
    else obj.counters[kind] = next;
  }
  if (applied !== 0) emit(state, 'public', { k: 'counters', on: clone(on), kind, delta: applied });
}

function addAttacker(state: GameState, lib: CardLibrary, op: FixOf<'addAttacker'>): void {
  const defender = defenderFor(state, lib, op.target);
  if (defender === null) return;
  if (!state.turn.combat) {
    state.turn.combat = { ...makeCombat(), attackersDeclared: true };
  }
  const combat = state.turn.combat;
  const existing = combat.attackers.find((a) => a.id === op.obj);
  if (existing) {
    existing.target = clone(op.target);
    existing.defender = defender;
  }
  else {
    // A blocker made to attack stops blocking: a creature is one or the other here.
    removeFromCombat(state, op.obj);
    combat.attackers.push({ id: op.obj, target: clone(op.target), defender, blockedBy: [], blocked: false });
  }
  emit(state, 'public', { k: 'attack', obj: op.obj, target: clone(op.target) });
}

function addBlocker(state: GameState, op: FixOf<'addBlocker'>): void {
  const combat = state.turn.combat;
  const attacker = combat?.attackers.find((a) => a.id === op.blocking);
  if (!combat || !attacker) return;
  if (combat.attackers.some((a) => a.id === op.obj)) removeFromCombat(state, op.obj);
  let blocker = combat.blockers.find((b) => b.id === op.obj);
  if (!blocker) {
    blocker = { id: op.obj, blocking: [] };
    combat.blockers.push(blocker);
  }
  if (!blocker.blocking.includes(op.blocking)) blocker.blocking.push(op.blocking);
  if (!attacker.blockedBy.includes(op.obj)) attacker.blockedBy.push(op.obj);
  // CR 509.1h: an attacker stays blocked once it has been blocked.
  attacker.blocked = true;
  emit(state, 'public', { k: 'block', obj: op.obj, attacker: op.blocking });
}

/** The tasks that are the work of one step (turn.ts, combat.ts): they go when a fix leaves the step. */
const STEP_TASKS: readonly string[] = ['turnBasedAction', 'declareAttackers', 'declareBlockers', 'combatDamage', 'cleanup', 'endStep'];

/** The steps whose beginning does something once a turn: untap (CR 502.3), draw (CR 504.1), a Saga's lore counter (CR 715.3c). */
const ONCE_A_TURN: readonly Step[] = ['untap', 'draw', 'main1'];

/** The attacks made earlier this turn, outside a combat that is still going on. */
function forgetAttacks(state: GameState, lib: CardLibrary): void {
  const log = readTurnLog(state);
  if (!log) return;
  const fighting = new Set(state.turn.combat?.attackers.map((a) => a.id) ?? []);
  for (const id of log.attacked) {
    const obj = findObject(state, id);
    // A creature still in combat is dealt with below, with the combat itself.
    if (fighting.has(id) || !obj || obj.zone !== 'battlefield' || !obj.status.tapped || !tapsToAttack(chars(state, lib, id).keywords)) continue;
    obj.status.tapped = false;
    emit(state, 'public', { k: 'untap', obj: id });
  }
  log.attacked = [];
  log.attackedWith = log.attackedWith.map(() => 0);
  delete log.blocks;
  delete log.combatBlocks;
}

/**
 * "Go to a step": to any step of the turn, forwards or backwards, from any state, and to
 * another player's turn when asked. What it does, so that the game really is where the players
 * put it and not half in the step it left:
 *
 *  - The step being left stops. Its unfinished work (declaring attackers or blockers, assigning
 *    or dealing combat damage, the cleanup) is dropped, and so is a question that work was asking.
 *    Any other question stays open (a spell being cast or paid for, a resolving ability's choice,
 *    the order of triggers): it is not the step's.
 *  - The stack stays as it is. So do "until end of turn" effects, damage, mana pools and
 *    everything else on the table: only the cleanup step ends those (CR 514.2).
 *  - Combat (CR 506.4). Going to a step outside the combat phase, or to the beginning of combat
 *    or the declare attackers step, removes every attacker and blocker from combat; attackers
 *    are then declared anew. Going BACK there also untaps the attackers that are tapped and have
 *    no vigilance (they tapped to attack, CR 508.1f), since the attack is being taken back; going
 *    forward leaves them tapped, as after a combat. Going to the declare blockers step keeps the attackers and removes the
 *    blockers, who are declared anew. Going to a damage step or the end of combat keeps both.
 *    Going back to before the attack also takes back one whose combat is already over: what tapped
 *    to attack is untapped and may attack again. Damage already dealt stays.
 *  - It stays there: the player who chose it does not pass by itself until they move on (held).
 *  - The new step begins: its turn-based actions run and the active player gets priority
 *    (CR 500.2, 703.4), once whatever was still going on has finished (priority.advance). The
 *    exception is going back to a step this turn has already been through: the untap, the draw
 *    and the Sagas' lore counters happen once a turn and are not repeated.
 *
 * The log says what was removed, untapped, dropped or not repeated.
 */
function setStep(state: GameState, lib: CardLibrary, seat: Seat, op: FixOf<'setStep'>): void {
  const turn = state.turn;
  turn.held = seat;
  const from = turn.step;
  const sameTurn = op.active === null || op.active === turn.active;
  const back = sameTurn && STEPS.indexOf(op.step) <= STEPS.indexOf(from);
  const notes: string[] = [];

  // The step being left: its own work and its own question.
  const waitingTask = state.pending ? state.agenda[state.agenda.length - 1] : undefined;
  if (state.pending && waitingTask && STEP_TASKS.includes(waitingTask.k)) {
    const titles = [...new Set(state.pending.prompts.map((p) => p.title))];
    dropPending(state);
    notes.push('The question that was open (' + titles.join(', ') + ') is dropped.');
  }
  state.agenda = state.agenda.filter((t) => !STEP_TASKS.includes(t.k));

  // A request to keep passing was made for the turn as it was going; it would run past what follows.
  for (const p of state.players) if (p.stops.passUntil !== null) finishPassing(p, { k: 'moved' });

  // Going back to before the attack takes it back, also after the combat is over (CR 508.1f): what
  // tapped to attack is untapped, and the turn's record of the attack is forgotten.
  if (back && STEPS.indexOf(op.step) <= STEPS.indexOf('declareAttackers')) forgetAttacks(state, lib);

  // Combat (CR 506.1, 506.4).
  const combat = turn.combat;
  const restart = phaseOf(op.step) !== 'combat' || op.step === 'beginCombat' || op.step === 'declareAttackers';
  if (combat && restart) {
    const untapped: ObjId[] = [];
    // CR 508.1f: an attacker that is tapped and has no vigilance tapped to attack (a tapped
    // creature cannot be declared as an attacker). Nothing in the state says so itself.
    const tappedToAttack = combat.attackers.map((a) => findObject(state, a.id))
      .filter((o): o is GameObject => o !== undefined && o.zone === 'battlefield' && o.status.tapped && tapsToAttack(chars(state, lib, o.id).keywords));
    if (back) {
      for (const obj of tappedToAttack) {
        obj.status.tapped = false;
        untapped.push(obj.id);
        emit(state, 'public', { k: 'untap', obj: obj.id });
      }
    }
    const n = combat.attackers.length;
    const m = combat.blockers.length;
    if (n + m > 0) {
      const what = [n > 0 ? n + (n === 1 ? ' attacking creature' : ' attacking creatures') : '', m > 0 ? m + (m === 1 ? ' blocking creature' : ' blocking creatures') : ''].filter((s) => s !== '').join(' and ');
      const tapped = tappedToAttack.length;
      notes.push(capital(what) + (n + m === 1 ? ' is' : ' are') + ' removed from combat'
        + (untapped.length > 0 ? ', and what tapped to attack is untapped.' : tapped > 0 ? '; what tapped to attack stays tapped.' : '.'));
    }
    turn.combat = null;
    endThisCombat(state);
  } else if (combat && op.step === 'declareBlockers') {
    if (combat.blockers.length > 0) notes.push(combat.blockers.length === 1 ? 'The blocking creature is removed from combat: blockers are declared again.' : 'The ' + combat.blockers.length + ' blocking creatures are removed from combat: blockers are declared again.');
    combat.blockers = [];
    for (const a of combat.attackers) { a.blockedBy = []; a.blocked = false; }
    combat.blockersDeclared = false;
    combat.firstStrikeStep = false;
    combat.dealtFirstStrike = [];
  } else if (combat && op.step === 'firstStrikeDamage') {
    combat.dealtFirstStrike = [];
  }

  // Extra phases (CR 500.8) were made "after this phase": once the players move the turn by hand
  // none of them comes by itself any more, and the turn goes on from the new step as usual.
  const inExtraPhase = turn.extraPhase !== undefined;
  const waitingPhases = dropExtraPhases(state);
  if (waitingPhases.length > 0) notes.push('Dropped: ' + phaseWords(waitingPhases) + ' that had not begun yet.');
  if (inExtraPhase) notes.push('The game was in an extra phase; from here the turn goes on as a normal one.');

  turn.step = op.step;
  if (op.active !== null && op.active !== turn.active) {
    // Extra turns (CR 500.7) were made "after this one", the turn the players are now leaving:
    // the turn stops being an extra one, the turns still waiting are dropped, and the turn order
    // goes on from the player the turn is given to.
    const before = turn.extra?.after ?? turn.active;
    if (turn.extra) {
      delete turn.extra;
      notes.push('This was an extra turn of ' + seatWord(turn.active) + '; the turn order now goes on from ' + seatWord(op.active) + '.');
    }
    const waitingTurns = dropExtraTurns(state);
    if (waitingTurns.length > 0) {
      notes.push('Dropped: the extra ' + (waitingTurns.length === 1 ? 'turn' : 'turns') + ' waiting for ' + waitingTurns.map(seatWord).join(', ')
        + '. To have one played after all, go to that player\'s turn by hand when it should come.');
    }
    // The count of table turns goes along: to that player's place in this round, or in the next one
    // when that is the shorter way (from the last player on to the first).
    const place = (seat: Seat): number => (seat - turn.startingPlayer + state.seats) % state.seats;
    const moved = place(op.active) - place(before);
    offsetTableTurn(state, moved < 0 && moved + state.seats < -moved ? moved + state.seats : moved);
    turn.active = op.active;
    // CR 302.6: this is that player's turn now, so what they already control can attack and tap.
    if (state.players[op.active]) countTurn(state, op.active, turn.number);
  }
  // The step begins again: its turn-based actions run, then priority (CR 500.2, 703.4).
  turn.tbaDone = false;
  turn.priority = null;
  turn.passes = [];
  turn.extraCleanup = false;
  if (back && op.step !== from && ONCE_A_TURN.includes(op.step)) {
    turn.tbaDone = true;
    const sagas = op.step === 'main1' && zoneList(state, 'battlefield').some((id) => {
      const d = chars(state, lib, id);
      return d.controller === turn.active && d.subtypes.includes('Saga');
    });
    if (op.step === 'untap') notes.push('Nothing untaps again: this turn has had its untap step.');
    else if (op.step === 'draw') notes.push('No card is drawn again: this turn has had its draw.');
    else if (sagas) notes.push('This turn has had its first main phase begin: Sagas get no second lore counter.');
  }
  emit(state, 'public', { k: 'step', step: op.step, turn: turn.number, active: turn.active });
  for (const text of notes) emit(state, 'public', { k: 'note', text });
}

const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/** Carries out a fix already checked. */
function carryOut(state: GameState, lib: CardLibrary, seat: Seat, op: FixOp): void {
  switch (op.op) {
    case 'move': {
      // Putting a phased-out permanent anywhere brings it back first; onto the battlefield, that is all it takes.
      if (findObject(state, op.obj)?.zone === 'phased') {
        phaseIn(state, [op.obj]);
        if (op.to === 'battlefield') {
          // The same permanent, under whom and tapped as was asked for.
          if (op.controller !== null && findObject(state, op.obj)?.controller !== op.controller) carryOut(state, lib, seat, { op: 'control', obj: op.obj, to: op.controller, until: 'permanent' });
          if (op.tapped && findObject(state, op.obj)?.status.tapped === false) carryOut(state, lib, seat, { op: 'tap', obj: op.obj, tapped: true });
          return;
        }
      }
      const from = findObject(state, op.obj)?.zone ?? null;
      // The spell being cast is taken off the stack: its cast is over now, as for 'removeStackItem'
      // (stack.removeFromStack), also when the move itself waits for a commander's owner
      // (CR 903.9b). Otherwise its caster would go on paying for a spell that is then taken away.
      if (from === 'stack' && op.to !== 'stack' && state.casting?.obj === op.obj) endCast(state, 'abandoned');
      const result = moveObject(state, lib, makeMoveRequest(op.obj, op.to, 'fix', { pos: op.pos, controller: op.controller, tapped: op.tapped }));
      if (result.k === 'moved' && result.obj !== null && result.to === 'stack') {
        // Put on the stack by hand: a spell nobody cast through the rules, resolved by hand (docs 2.6).
        const obj = findObject(state, result.obj);
        if (obj?.stack) {
          obj.stack.complete = true;
          obj.stack.confidence = 'none';
          obj.stack.castFrom = from;
        }
      }
      return;
    }
    case 'tap': {
      const obj = findObject(state, op.obj) as GameObject;
      if (obj.status.tapped === op.tapped) return;
      obj.status.tapped = op.tapped;
      emit(state, 'public', { k: op.tapped ? 'tap' : 'untap', obj: obj.id });
      return;
    }
    case 'counters': setCounters(state, op.on, op.kind, op.delta); return;
    // Setting marked damage is bookkeeping, not damage being dealt (CR 120.3): no 'damage' event.
    case 'damage': (findObject(state, op.obj) as GameObject).damage = op.set; return;
    // The choice made as it entered (CR 614.12): what its other abilities read from then on.
    case 'choice': writeChosen(findObject(state, op.obj) as GameObject, op.chosen); return;
    case 'encode': {
      for (const id of state.zones.battlefield) {
        const o = findObject(state, id) as GameObject;
        const rest = (o.encoded ?? []).filter((x) => x !== op.obj);
        if (id === op.on) o.encoded = [...rest, op.obj]; else if (rest.length > 0) o.encoded = rest; else delete o.encoded;
      }
      stamp(state);
      return;
    }
    case 'haunt': {
      const card = findObject(state, op.obj) as GameObject;
      if (op.on === null) delete card.haunting; else card.haunting = op.on;
      return;
    }
    case 'mark': {
      const o = findObject(state, op.obj) as GameObject;
      const others = (o.designations ?? []).filter((x) => x !== op.as);
      if (op.on || others.length > 0) o.designations = op.on ? [...others, op.as] : others; else delete o.designations;
      stamp(state);
      return;
    }
    case 'pt':
      // CR 613.4b (set, layer 7b) and 613.4c (add, layer 7c).
      if (op.mode === 'add') addEffect(state, seat, op.obj, '7c', { k: 'addPT', power: op.power, toughness: op.toughness }, op.until);
      else addEffect(state, seat, op.obj, '7b', { k: 'setPT', power: op.power, toughness: op.toughness }, op.until);
      return;
    case 'keyword':
      // CR 613.1f: layer 6.
      addEffect(state, seat, op.obj, '6', op.grant ? { k: 'addAbilities', abilities: [keywordAbility(op.kw as KeywordId)] } : { k: 'removeAbilities', which: [op.kw] }, op.until);
      return;
    case 'control': {
      const obj = findObject(state, op.obj) as GameObject;
      const from = controllerOf(state, lib, obj);
      if (op.until === 'permanent') {
        // Control is not a characteristic (CR 109.3): a lasting change is the object's own controller.
        obj.controller = op.to;
      } else {
        // CR 613.1b: layer 2, ending with the turn (CR 514.2).
        addEffect(state, seat, op.obj, '2', { k: 'control', to: op.to }, op.until);
      }
      if (obj.zone === 'battlefield') {
        // CR 302.6 summoning sickness under the new controller; CR 506.4 out of combat.
        obj.controlSinceTurn = state.turn.number;
        removeFromCombat(state, obj.id);
      }
      if (from !== op.to) emit(state, 'public', { k: 'control', obj: obj.id, from, to: op.to });
      noteController(state, lib, obj);   // said and done here: control.settleControl has nothing to add
      if (from !== op.to) showHidden(state, obj, op.to);
      return;
    }
    case 'attach': {
      const obj = findObject(state, op.obj) as GameObject;
      if (op.to === null) unattach(obj); else obj.attachedTo = clone(op.to);
      emit(state, 'public', { k: 'attach', obj: obj.id, to: op.to === null ? null : clone(op.to) });
      return;
    }
    case 'duplicateToken': {
      const obj = findObject(state, op.obj) as GameObject;
      const values = copiableValuesOf(state, lib, obj);
      // CR 707.2: a token that became a copy of something is copied as that; its own entry then no longer names it.
      if (values) createToken(state, lib, { values: clone(values), def: isCopying(state, obj) ? null : obj.tokenDef?.def ?? null, ...otherFace(state, lib, obj) }, controllerOf(state, lib, obj), { n: 1, tapped: false, attacking: null });
      return;
    }
    case 'separate': separate(state, op.obj, op.n); return;
    case 'transform': {
      // CR 701.27: a permanent that transforms stays the same object; only the face up changes.
      const obj = findObject(state, op.obj) as GameObject;
      // CR 731.2i; a token's faces are kept with it (CR 111.10i).
      if (obj.pile || obj.tokenDef) { showOtherFace(state, lib, obj.id); return; }
      const card = obj.card === null ? undefined : state.cards[obj.card];
      const def = card ? findDef(lib, card.def) : undefined;
      // A flip card: flipped by hand, or put right again.
      if (def && isFlipCard(def)) { if (obj.status.flipped) delete obj.status.flipped; else obj.status.flipped = true; return; }
      obj.face = obj.face === 'front' ? 'back' : 'front';
      loyaltyAfterTransform(state, lib, obj.id);
      return;
    }
    case 'merge': {
      const [part, host] = [findObject(state, op.obj) as GameObject, findObject(state, op.onto) as GameObject];
      if (part.zone === 'battlefield') {
        removeFromCombat(state, part.id);
        for (const o of Object.values(state.objects)) if (o.attachedTo && 'obj' in o.attachedTo && o.attachedTo.obj === part.id) unattach(o);
      }
      const list = zoneList(state, part.zone, part.owner);
      const at = list.indexOf(part.id);
      if (at >= 0) list.splice(at, 1);
      delete state.objects[part.id];
      mergeWith(state, lib, host, partsOf(part), op.over);
      return;
    }
    case 'split': splitByHand(state, findObject(state, op.obj) as GameObject); return;
    case 'removeFromCombat': removeFromCombat(state, op.obj); return;
    case 'addAttacker': addAttacker(state, lib, op); return;
    case 'addBlocker': addBlocker(state, op); return;
    case 'removeStackItem': takeOffStack(state, lib, op.obj, op.to); return;
    case 'addStackItem':
      createStackAbility(state, lib, {
        kind: 'manual', controller: seat, source: op.source, ability: null, abilityIndex: null, text: op.text, confidence: 'none', bindings: {}, sourceLki: null,
      });
      return;
    case 'token': createToken(state, lib, completeTokenDef(lib, op.def, op.controller), op.controller, { n: op.n, tapped: op.tapped, attacking: null }); return;
    case 'life': {
      const p = state.players[op.seat];
      if (!p || p.life === op.set) return;
      const delta = op.set - p.life;
      p.life = op.set;
      emit(state, 'public', { k: 'life', seat: op.seat, delta, cause: 'fix' });
      return;
    }
    case 'commanderDamage': {
      const p = state.players[op.seat];
      if (!p) return;
      if (op.set === 0) delete p.commanderDamage[op.card];
      else p.commanderDamage[op.card] = op.set;
      return;
    }
    case 'commanderCasts': {
      const card = state.cards[op.card];
      if (card) card.castsFromCommand = op.set;
      return;
    }
    case 'addMana': {
      const p = state.players[op.seat];
      if (!p || op.mana.length === 0) return;
      for (const type of op.mana) p.pool.push({ type: type as ManaType, snow: false, source: null, restriction: null });
      emit(state, 'public', { k: 'mana', seat: op.seat, source: null, added: [...op.mana] });
      return;
    }
    case 'draw': draw(state, lib, op.seat, op.n); return;
    case 'mill': {
      // CR 701.17a: the top cards, all at once.
      const ids = topOf(state, op.seat, op.n);
      moveObjects(state, lib, ids.map((id) => makeMoveRequest(id, 'graveyard', 'mill')));
      return;
    }
    case 'shuffle': shuffleLibrary(state, lib, op.seat); return;
    case 'reveal': {
      for (const id of op.objs) {
        const obj = findObject(state, id) as GameObject;
        // Shown by hand it stays shown, whatever an effect showed it for.
        if (obj.shownFor !== undefined && op.to !== 'all') obj.shownBefore = [...new Set([...(obj.shownBefore ?? []), ...op.to])].sort((a, b) => a - b);
        if (op.to === 'all') { delete obj.shownFor; delete obj.shownBefore; }
        if (op.to === 'all' || obj.revealedTo === 'all') obj.revealedTo = 'all';
        else obj.revealedTo = [...new Set([...obj.revealedTo, ...op.to])].sort((a, b) => a - b);
      }
      emit(state, 'public', { k: 'reveal', to: op.to === 'all' ? 'all' : [...op.to], objs: [...op.objs] });
      return;
    }
    case 'look': {
      const ids = topOf(state, op.seat, op.n);
      for (const id of ids) {
        const obj = findObject(state, id) as GameObject;
        if (obj.revealedTo !== 'all' && !obj.revealedTo.includes(seat)) obj.revealedTo = [...obj.revealedTo, seat].sort((a, b) => a - b);
      }
      // CR 701.20e: looking shows the cards to the looker only.
      if (ids.length > 0) emit(state, [seat], { k: 'reveal', to: [seat], objs: ids });
      return;
    }
    case 'setStep': setStep(state, lib, seat, op); return;
    case 'setPriority':
      state.turn.priority = op.seat;
      state.turn.passes = [];
      if (op.seat !== null) emit(state, 'public', { k: 'priority', seat: op.seat });
      return;
    case 'reaskPrompt': {
      // Each task that asks pushes itself back one stage on (agenda.ts): a stage back asks again.
      const waiting = dropPending(state);
      if (waiting) pushTask(state, { ...waiting, stage: Math.max(0, waiting.stage - 1) });
      return;
    }
    // The designations of players and emblems (CR 726, 702.131, 114): as the table says, no rule asked.
    case 'initiative': setInitiativeByFix(state, op.seat); return;
    case 'dungeon': setDungeonByFix(state, op.seat, op.name, op.room - 1); return;
    case 'dungeonDone': setCompletedByFix(state, op.seat, op.name, op.done); return;
    case 'speed': setSpeed(state, op.seat, op.set); return;
    case 'dayNight': setDayNightByFix(state, lib, op.is); return;
    case 'monarch': setMonarchByFix(state, op.seat); return;
    case 'blessing': setBlessing(state, op.seat, op.has); return;
    case 'story': setBlessing(state, op.seat, op.has, ENDURING_STORY); return;
    case 'emblem': createEmblem(state, op.seat, compileText(op.text, {})); return;
    case 'removeEmblem': removeEmblem(state, op.obj); return;
    case 'undoVerdict': undoVerdict(state); return;
    case 'endGame':
      // CR 104.4a: no winner is a draw.
      state.result = { winners: [...op.winners].sort((a, b) => a - b), draw: op.winners.length === 0 };
      state.stage = 'over';
      emit(state, 'public', { k: 'gameOver', winners: [...state.result.winners], draw: state.result.draw });
      return;
  }
}

/**
 * Goes back to the question of the last game-ending effect that was applied (the 'undoVerdict'
 * fix): everything is as it was when the table was asked, and the question waits again. As with a
 * cancelled cast (casting.rollbackCast), v and the event history are not put back.
 */
function undoVerdict(state: GameState): boolean {
  const verdict = state.verdict;
  if (!verdict || !verdict.applied || !verdict.checkpoint) return false;
  const { v, events, eventSeq } = state;
  const target = state as unknown as Record<string, unknown>;
  for (const key of Object.keys(target)) delete target[key];
  Object.assign(target, clone(verdict.checkpoint));
  state.v = v;
  state.events = events;
  state.eventSeq = eventSeq;
  state.triggerCursor = state.eventSeq;
  // The question is open again.
  state.verdict = { text: verdict.text, applied: false };
  return true;
}

export const applyFix: FixModule['applyFix'] = (state, lib, seat, op) => {
  if (!inRange(seat, 0, state.seats - 1)) return no('Only a player at the table can fix the game.');
  if (typeof op !== 'object' || op === null || findNonJson(op) !== null) return no('That is not a fix the engine knows.');
  const why = problem(state, lib, seat, op);
  if (why !== null) return no(why);
  emit(state, 'public', { k: 'fix', seat, op: clone(op) });
  carryOut(state, lib, seat, op);
  return OK;
};

/** The mana a mana ability makes for a given choice, when it says plainly (CR 106.1, 605.1a). */
function manaOf(state: GameState, lib: CardLibrary, obj: ObjId, ability: number, choice: number | null): ManaType[] | null {
  const ab = chars(state, lib, obj).abilities[ability]?.ir;
  if (!ab || ab.kind !== 'activated') return null;
  const add = ab.effect.steps.find((s) => s.op === 'addMana');
  if (!add || add.op !== 'addMana' || !Array.isArray(add.choices)) return null;
  const pick = add.choices[choice ?? 0];
  const n = typeof add.n === 'number' ? add.n : 1;
  if (!pick || n < 1) return null;
  return Array.from({ length: n }, () => pick as ManaType[]).flat();
}

export const fixFor: FixModule['fixFor'] = (state, lib, seat, action) => {
  const visible = (id: ObjId): GameObject | null => {
    const obj = findObject(state, id);
    return obj && canSee(state, obj, seat) ? obj : null;
  };
  switch ((action as Action).t) {
    case 'cast': {
      const a = action as Extract<Action, { t: 'cast' }>;
      // A refused cast: the card goes on the stack anyway, under the caster, to resolve by hand.
      return visible(a.obj) ? { op: 'move', obj: a.obj, to: 'stack', pos: 'top', controller: seat, tapped: false } : null;
    }
    case 'playLand': {
      const a = action as Extract<Action, { t: 'playLand' }>;
      return visible(a.obj) ? { op: 'move', obj: a.obj, to: 'battlefield', pos: 'top', controller: seat, tapped: false } : null;
    }
    case 'activate': {
      const a = action as Extract<Action, { t: 'activate' }>;
      const obj = visible(a.obj);
      if (!obj) return null;
      const text = chars(state, lib, obj.id).abilities[a.ability]?.ir.span.text ?? 'An ability';
      return { op: 'addStackItem', source: obj.id, text };
    }
    case 'manaAbility': {
      const a = action as Extract<Action, { t: 'manaAbility' }>;
      if (!visible(a.obj)) return null;
      const mana = manaOf(state, lib, a.obj, a.ability, a.choice);
      return mana ? { op: 'addMana', seat, mana } : null;
    }
    default:
      return null;
  }
};

