// Public log lines from events.
//
// describe() is, with view.viewFor, the only way information leaves the engine, so it follows the
// server's label() rule (packages/server/src/game/cards.ts): a card is named only when everyone
// can see it, "a face-down card" when it is face down, and "a card" otherwise. It only ever
// describes public events (events.visibleTo(event, null)); an event only some seats may know
// about has no line at all.
//
// Whose card: several seats can have a card of the same name in sight (the same deck twice, a
// common token), and "X blocks X" then tells nobody anything. A permanent, a spell or an ability
// is said with whose it is ("Ann's X", "an ability of Ann's X") when another seat has something
// of that name where everyone can see it, and the sentence does not already say who acts.
import { DUNGEONS } from './dungeons.js';
import { chosenWords, hasChoice, readChosen } from './chosen.js';
import { emblemText } from './emblems.js';
import type { FixOp } from './actions.js';
import type { LogModule } from './contracts.js';
import type { EventDetail, EventOf, GameEvent } from './events.js';
import { visibleTo } from './events.js';
import type { CardLibrary } from './library.js';
import { findDef, printedName } from './library.js';
import type { GameObject, GameState, LossReason, ObjId, Seat, Step, Target, ZoneName } from './state.js';
import { findObject, isPlayerZone, objectsIn } from './state.js';
import { controllerOf } from './characteristics.js';
import { canSee, knownSource } from './view.js';

const STEP_NAMES: Readonly<Record<Step, string>> = {
  untap: 'untap step', upkeep: 'upkeep', draw: 'draw step', main1: 'first main phase', beginCombat: 'beginning of combat',
  declareAttackers: 'declare attackers step', declareBlockers: 'declare blockers step', firstStrikeDamage: 'first-strike damage step',
  combatDamage: 'combat damage step', endCombat: 'end of combat step', main2: 'second main phase', end: 'end step', cleanup: 'cleanup step',
};

const LOSS: Readonly<Record<LossReason, string>> = {
  life: 'at 0 life', drewFromEmpty: 'drawing from an empty library', poison: 'with ten poison counters',
  commanderDamage: 'to commander damage', conceded: 'by conceding', effect: 'to an effect', left: 'by leaving',
};

const NUMBERS = ['no', 'a', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
function count(n: number, one: string, many: string = one + 's'): string {
  const word = n >= 0 && n < NUMBERS.length ? NUMBERS[n] as string : String(n);
  return word + ' ' + (n === 1 ? one : many);
}

const FACE_DOWN = 'a face-down card';
const HIDDEN = 'a card';
/** The zones whose objects everyone sees: only these are asked whether a name could mean another seat's card. */
const OPEN_ZONES: readonly ZoneName[] = ['battlefield', 'stack', 'graveyard', 'exile', 'command', 'phased'];

/**
 * An object as the log speaks of it: its name as everyone may know it ("a face-down card", "a
 * card"), and the seat it is spoken of as belonging to when that is public: the controller of a
 * permanent, a spell or an ability, the owner of a card in a graveyard, in exile or in the command
 * zone; null when the table does not know which card it is. ability: name is its source's ('' when
 * that is not known).
 */
interface Ref { name: string; seat: Seat | null; ability: boolean }

/** The seat a public object belongs to, as the table sees it. */
function seatOf(state: GameState, lib: CardLibrary, obj: GameObject): Seat {
  return obj.zone === 'battlefield' ? controllerOf(state, lib, obj) : obj.zone === 'stack' ? obj.controller : obj.owner;
}

function refOf(state: GameState, lib: CardLibrary, id: ObjId): Ref {
  const obj = findObject(state, id);
  if (obj) {
    if (obj.kind === 'ability') return { name: knownSource(state, obj, null)?.name ?? '', seat: obj.controller, ability: true };
    if (canSee(state, obj, null)) {
      const name = printedName(state, lib, obj);
      return name === null ? { name: HIDDEN, seat: null, ability: false } : { name, seat: seatOf(state, lib, obj), ability: false };
    }
    const open = obj.zone === 'battlefield' || obj.zone === 'stack';
    return obj.status.faceDown ? { name: FACE_DOWN, seat: open ? seatOf(state, lib, obj) : null, ability: false } : { name: HIDDEN, seat: null, ability: false };
  }
  // The object has moved on: its public zone change still says what it was (CR 400.7).
  for (let i = state.events.length - 1; i >= 0; i--) {
    const ev = state.events[i] as GameEvent;
    if (ev.e.k === 'zone' && (ev.e.old === id || ev.e.new === id)) {
      if (ev.vis !== 'public') break;
      const name = zoneName(state, lib, ev.e);
      // An ability's last known name is its source's, which the table may never have seen; who controlled it, everyone saw.
      if (ev.e.lki.kind === 'ability') return { name: '', seat: ev.e.old === id ? ev.e.lki.controller : null, ability: true };
      // Whose it was where it left from: its controller's on the battlefield or the stack, else its owner's.
      const seat = name === HIDDEN ? null : ev.e.old === id && (ev.e.from === 'battlefield' || ev.e.from === 'stack') ? ev.e.lki.controller : ev.e.seat;
      return { name, seat, ability: false };
    }
    if (ev.e.k === 'created' && ev.e.obj === id) break;
  }
  return { name: HIDDEN, seat: null, ability: false };
}

/**
 * The names that everyone can see on things of each seat (permanents, spells, cards in graveyards,
 * in exile and in the command zone), so that a line can say whose card it means when another seat
 * has one of the same name in sight. Only what is public is counted: a card in a hand or a library,
 * or one that is face down, never changes how a line is worded.
 */
function namesInSight(state: GameState, lib: CardLibrary): Map<string, Set<Seat>> {
  const seen = new Map<string, Set<Seat>>();
  for (const zone of OPEN_ZONES) {
    for (const id of objectsIn(state, zone).map((o) => o.id)) {
      const obj = state.objects[id];
      if (!obj || obj.kind === 'ability') continue;
      const name = canSee(state, obj, null) ? printedName(state, lib, obj) : obj.status.faceDown && (zone === 'battlefield' || zone === 'stack') ? FACE_DOWN : null;
      if (name === null) continue;
      let seats = seen.get(name);
      if (!seats) seen.set(name, seats = new Set());
      seats.add(seatOf(state, lib, obj));
    }
  }
  return seen;
}

/** The name a public zone change gives its card: the last known name, else the card's own. */
function zoneName(state: GameState, lib: CardLibrary, e: EventOf<'zone'>): string {
  // An ability's last known name is its source's, which the table may never have seen.
  if (e.lki.kind === 'ability') return 'an ability';
  if (!e.lki.faceDown && e.lki.name !== '') return e.lki.name;
  if (e.new !== null) {
    const now = findObject(state, e.new);
    if (now && canSee(state, now, null)) return printedName(state, lib, now) ?? 'a card';
  }
  // Face down before and hidden now: the table never learned which card it is (CR 708.5).
  return e.lki.faceDown ? 'a face-down card' : 'a card';
}

export const COLOR_WORDS: Readonly<Record<string, string>> = { W: 'white', U: 'blue', B: 'black', R: 'red', G: 'green', C: 'colorless' };

/** Longest stretch of rules text a line repeats. */
const TEXT_MAX = 240;

function quoted(text: string): string {
  const one = text.replace(/\s*\n\s*/g, ' / ').trim();
  return '“' + (one.length > TEXT_MAX ? one.slice(0, TEXT_MAX - 1) + '…' : one) + '”';
}

/** The last event before this one that passes the test. */
function earlier(state: GameState, from: GameEvent, test: (ev: GameEvent) => boolean): GameEvent | undefined {
  for (let i = state.events.length - 1; i >= 0; i--) {
    const ev = state.events[i] as GameEvent;
    if (ev.seq < from.seq && test(ev)) return ev;
  }
  return undefined;
}

export const describe: LogModule['describe'] = (state, lib, event, names) => {
  if (!visibleTo(event, null)) return null;
  const who = (seat: Seat): string => names[seat] ?? 'Seat ' + (seat + 1);
  const whose = (seat: Seat): string => who(seat) + "'s";
  let sight: Map<string, Set<Seat>> | null = null;
  /** Whether another seat than this one has, in everyone's sight, something of this name. */
  const shared = (name: string, seat: Seat): boolean => {
    sight ??= namesInSight(state, lib);
    const seats = sight.get(name);
    return seats !== undefined && [...seats].some((s) => s !== seat);
  };
  /**
   * A name, with whose it is in front ("Ann's Test Bear", "Ann's face-down card") when another
   * seat's card could be meant. said: the seat the sentence already names as the one acting.
   */
  const ours = (name: string, seat: Seat | null, said?: Seat): string => {
    if (seat === null || seat === said || name === HIDDEN || !shared(name, seat)) return name;
    return name === FACE_DOWN ? whose(seat) + ' face-down card' : whose(seat) + ' ' + name;
  };
  const words = (r: Ref, said?: Seat): string => {
    if (!r.ability) return ours(r.name, r.seat, said);
    if (r.name !== '') return 'an ability of ' + ours(r.name, r.seat, said);
    // An ability whose source the table does not know: whose it is, is all there is to say.
    return r.seat === null || r.seat === said ? 'an ability' : whose(r.seat) + ' ability';
  };
  const obj = (id: ObjId, said?: Seat): string => words(refOf(state, lib, id), said);
  const target = (t: Target): string => ('player' in t ? who(t.player) : obj(t.obj));
  /** The event that put this object on the stack, which holds what it was. */
  const putOn = (id: ObjId): GameEvent | undefined =>
    earlier(state, event, (ev) => (ev.e.k === 'cast' || ev.e.k === 'activate' || ev.e.k === 'trigger') && ev.e.obj === id);
  const targetsOf = (id: ObjId): string => {
    const found = earlier(state, event, (ev) => ev.e.k === 'target' && ev.e.obj === id);
    return found && found.e.k === 'target' ? ', targeting ' + list(found.e.targets.map(target)) : '';
  };
  /** A spell or ability on the stack, named with its controller. */
  const stacked = (id: ObjId): string => {
    const first = putOn(id);
    if (!first || first.e.k === 'cast' || !('controller' in first.e)) return obj(id);
    const name = first.was?.name;
    return name === undefined ? obj(id) : ours(name, first.e.controller) + ' ability';
  };
  const wording = (was: EventDetail | undefined): string => (was?.text === undefined ? '.' : ': ' + quoted(was.text));
  /** How a spell was cast: from where, by what way, with what X. */
  const howCast = (seat: Seat, was: EventDetail | undefined): string => {
    if (!was) return '';
    const from = was.from === undefined ? '' : ' from ' + (was.from === 'hand' || was.from === 'graveyard' || was.from === 'library' ? 'their ' + was.from : zone(was.from, seat));
    return from + (was.way === undefined ? '' : ' (' + was.way + ')') + (was.kicked ? ', kicked' : '') + (was.x === undefined ? '' : ', with X = ' + was.x);
  };
  const zone = (z: ZoneName, seat: Seat): string => {
    switch (z) {
      case 'library': case 'hand': case 'graveyard': return whose(seat) + ' ' + z;
      case 'battlefield': return 'the battlefield';
      case 'stack': return 'the stack';
      case 'exile': return 'exile';
      case 'command': return 'the command zone';
      case 'phased': return 'the battlefield, phased out';
    }
  };
  const e = event.e;
  // The card that did it, when the table may know it and it is not the thing it happened to.
  const doerRef = (to?: ObjId): Ref | null => {
    if (event.source === undefined || event.source === to) return null;
    const r = refOf(state, lib, event.source);
    return r.name === HIDDEN || (r.ability && r.name === '') ? null : r;
  };
  const doer = (to?: ObjId): string | null => { const r = doerRef(to); return r === null ? null : words(r); };
  /** "... (Card)." after a sentence that would not say who. */
  const because = (sentence: string, to?: ObjId): string => {
    const name = doer(to);
    return name === null ? sentence : sentence.slice(0, -1) + ' (' + name + ').';
  };
  const list = (items: readonly string[]): string => (items.length < 2 ? items.join('') : items.slice(0, -1).join(', ') + ' and ' + items[items.length - 1]);
  switch (e.k) {
    case 'crewed': return null;
    case 'crew': return who(e.seat) + (e.saddle ? ' saddles ' : ' crews ') + obj(e.obj, e.seat) + ' with ' + list(e.crew.map((id) => obj(id, e.seat))) + '.';
    // The trigger's own line says it.
    case 'attackTriggered': return null;
    case 'unlocked': return obj(e.obj) + ': a door is unlocked.';
    case 'zone': {
      // These have their own, better line (cast, play, resolve, countered, the draw count).
      if (e.cause === 'cast' || e.cause === 'play' || e.cause === 'countered' || (e.cause === 'draw' && e.to === 'hand')) return null;
      if (e.from === 'stack' && e.lki.kind === 'ability') return null;
      if (e.cause === 'resolve' && e.from === 'stack') return null;
      const name = zoneName(state, lib, e);
      const route = ' (from ' + zone(e.from, e.seat) + ' to ' + zone(e.to, e.seat) + ').';
      // Whose it was where it left from (its controller's on the battlefield or the stack), said when another seat's could be meant.
      const mine = name === HIDDEN || e.lki.kind === 'ability' ? name : ours(name, e.from === 'battlefield' || e.from === 'stack' ? e.lki.controller : e.seat);
      const cause = doerRef(e.old);
      const by = cause === null || (!cause.ability && cause.name === name) ? null : words(cause);
      if (by !== null && e.from === 'battlefield' && e.cause !== 'sacrifice' && e.cause !== 'commander') {
        if (e.cause === 'destroy') return by + ' destroys ' + mine + route;
        if (e.to === 'exile') return by + ' exiles ' + mine + route;
        if (e.to === 'hand') return by + ' returns ' + mine + ' to ' + zone(e.to, e.seat) + ' from ' + zone(e.from, e.seat) + '.';
      }
      switch (e.cause) {
        case 'discard': return who(e.seat) + ' discards ' + name + route;
        case 'mill': return who(e.seat) + ' mills ' + name + route;
        case 'sacrifice': return who(e.lki.controller) + ' sacrifices ' + name + route;
        case 'destroy': return capital(mine) + ' is destroyed' + route;
        case 'commander': return capital(mine) + ' goes to the command zone from ' + zone(e.from, e.seat) + '.';
        default:
          if (e.from === 'battlefield' && e.to === 'graveyard') return because(capital(mine) + ' is put into ' + zone(e.to, e.seat) + ' from the battlefield.', e.old);
          // (A zone of a player's says whose card it is already.)
          return because((isPlayerZone(e.from) || isPlayerZone(e.to) ? name : capital(mine)) + ' moves from ' + zone(e.from, e.seat) + ' to ' + zone(e.to, e.seat) + (e.new === null ? ' and ceases to exist' : '') + '.', e.old);
      }
    }
    // On the stack: a copy of a spell (CR 707.10), which is not cast.
    case 'created': return e.zone === 'stack' ? who(e.controller) + ' copies ' + obj(e.obj, e.controller) + '.' : because(who(e.controller) + ' creates ' + obj(e.obj, e.controller) + '.', e.obj);
    case 'cast': return who(e.controller) + ' casts ' + obj(e.obj, e.controller) + howCast(e.controller, event.was) + targetsOf(e.obj) + wording(event.was);
    case 'activate': {
      const name = event.was?.name ?? obj(e.obj, e.controller).replace(/^an ability of /, '');
      return who(e.controller) + ' activates ' + (name === 'an ability' || name === 'a card' ? 'an ability' : 'an ability of ' + name) + targetsOf(e.obj) + wording(event.was);
    }
    case 'trigger': {
      const name = event.was?.name;
      return capital(name === undefined ? obj(e.obj) : ours(name, e.controller)) + ' triggers' + (e.k === 'trigger' && e.many !== undefined ? ' ' + String(e.many).replace(/\B(?=(\d{3})+$)/g, ',') + ' times' : '') + targetsOf(e.obj) + wording(event.was);
    }
    case 'chapterResolved': return null;
    case 'resolve': return capital(stacked(e.obj)) + ' resolves' + targetsOf(e.obj) + wording(putOn(e.obj)?.was);
    case 'countered': {
      const by = doer(e.obj);
      return capital(stacked(e.obj)) + ' is countered' + (by === null ? '' : ' by ' + by) + '.';
    }
    case 'fizzled': return capital(stacked(e.obj)) + ' is removed from the stack: its targets are gone.';
    case 'damage': return capital(obj(e.src)) + ' deals ' + e.n + ' ' + (e.combat ? 'combat ' : '') + 'damage to ' + target(e.to) + '.';
    case 'life': {
      const total = event.was?.total ?? state.players[e.seat]?.life ?? '?';
      if (e.cause === 'fix') return whose(e.seat) + ' life is set to ' + total + '.';
      const now = ' (now ' + total + ').';
      if (e.cause === 'payment') return who(e.seat) + ' pays ' + Math.abs(e.delta) + ' life' + now;
      const change = who(e.seat) + (e.delta >= 0 ? ' gains ' + e.delta : ' loses ' + -e.delta) + ' life';
      // The damage line before it has already named its source.
      const by = e.cause === 'damage' ? null : doer();
      return change + (by === null ? '' : ' from ' + by) + now;
    }
    case 'draw': {
      if (e.n === 0) return null;
      const left = event.was?.hand === undefined ? '' : ' (hand: ' + event.was.hand + ', library: ' + event.was.library + ')';
      return who(e.seat) + ' draws ' + count(e.n, 'card') + left + '.';
    }
    case 'foretold': return who(e.seat) + ' foretells a card.';
    case 'bent': return who(e.seat) + ' ' + e.kind + 'bends.';
    case 'scried': return who(e.seat) + (e.surveil ? ' surveils.' : ' scries.');
    case 'evidence': return who(e.seat) + ' collects evidence.';
    case 'proliferated': return who(e.seat) + ' proliferates.';
    case 'tap': { const by = doer(e.obj); return by === null ? capital(obj(e.obj)) + ' becomes tapped.' : by + ' taps ' + obj(e.obj) + '.'; }
    case 'untap': { const by = doer(e.obj); return by === null ? capital(obj(e.obj)) + ' becomes untapped.' : by + ' untaps ' + obj(e.obj) + '.'; }
    case 'phase': return capital(obj(e.obj)) + (e.out ? ' phases out.' : ' phases in.');
    case 'counters': {
      const what = count(Math.abs(e.delta), e.kind + ' counter');
      const by = doer('obj' in e.on ? e.on.obj : undefined);
      const from = by === null ? '' : (e.delta >= 0 ? ' from ' : ' by ') + by;
      const total = event.was?.total === undefined ? '' : ' (now ' + event.was.total + ')';
      return (e.delta >= 0 ? capital(target(e.on)) + ' gets ' + what : capital(what) + (Math.abs(e.delta) === 1 ? ' is' : ' are') + ' removed from ' + target(e.on)) + from + total + '.';
    }
    case 'mana': {
      if (e.added.length === 0) return null;
      const symbols = e.added.map((m) => (m.startsWith('{') ? m : '{' + m + '}'));
      const colors = [...new Set(symbols.map((m) => COLOR_WORDS[m.slice(1, -1)]).filter((c) => c !== undefined))];
      const source = e.source === null ? null : obj(e.source);
      return who(e.seat) + ' adds ' + symbols.join('') + (colors.length > 0 ? ' (' + colors.join(', ') + ')' : '') + (source === null || source === 'a card' ? '' : ' from ' + source) + '.';
    }
    case 'attack': return capital(obj(e.obj)) + ' attacks ' + target(e.target) + '.';
    case 'unblocked': return null;
    case 'block': return capital(obj(e.obj)) + ' blocks ' + obj(e.attacker) + '.';
    case 'prevented': return e.n + ' damage to ' + target(e.to) + ' is prevented.';
    case 'regenerated': return capital(obj(e.obj)) + ' regenerates.';
    case 'attach': return e.to === null ? capital(obj(e.obj)) + ' becomes unattached.' : because(capital(obj(e.obj)) + ' is attached to ' + target(e.to) + '.', e.obj);
    case 'control': return who(e.to) + ' gains control of ' + obj(e.obj, e.to) + ' from ' + who(e.from) + '.';
    case 'step': return 'Turn ' + e.turn + ' (' + who(e.active) + '): ' + STEP_NAMES[e.step] + '.';
    case 'priority': case 'pass': return null;
    case 'cancelled': return who(e.seat) + ' takes back what they were casting.';
    case 'landPlayed': return who(e.seat) + ' plays ' + obj(e.obj, e.seat) + '.';
    case 'mulligan': return e.keep ? who(e.seat) + ' keeps ' + count(e.handSize, 'card') + '.' : who(e.seat) + ' takes a mulligan.';
    case 'lost': return who(e.seat) + ' loses the game ' + LOSS[e.why] + '.';
    case 'left': return who(e.seat) + ' leaves the game.';
    case 'gameOver':
      if (e.draw || e.winners.length === 0) return 'The game is a draw.';
      return e.winners.map(who).join(' and ') + (e.winners.length === 1 ? ' wins' : ' win') + ' the game.';
    case 'shuffle': return who(e.seat) + ' shuffles their library.';
    case 'chosen': return who(e.seat) + ' chooses ' + (e.player === e.seat ? 'themself' : who(e.player)) + '.';
    case 'roll': return who(e.seat) + ' rolls a d' + e.sides + ': ' + e.result + '.';
    case 'random':
      if (e.what === 'discard') return who(e.seat) + ' discards ' + count(e.n ?? 1, 'card') + ' at random.';
      if (e.what === 'reveal') return who(e.seat) + ' reveals ' + count(e.n ?? 1, 'card') + ' at random.';
      return 'Chosen at random' + (e.obj === null ? '' : ' for ' + obj(e.obj)) + ': ' + (e.text ?? 'a mode') + '.';
    case 'choice': return who(e.seat) + ' chooses ' + e.text + '.';
    case 'divided': return capital(obj(e.obj)) + ' is divided: ' + e.among.map((t, i) => (e.amounts[i] ?? 0) + ' to ' + target(t)).join(', ') + '.';
    case 'clash': return e.seats.map(who).join(' and ') + ' clashed. ' + (e.won === null ? 'Nobody' : who(e.won)) + ' won the clash.';
    case 'coin':
      if (e.won === null) return who(e.seat) + ' flips the coins.';
      if (e.heads !== undefined) return who(e.seat) + ' flips a coin and it comes up ' + (e.heads ? 'heads' : 'tails') + (e.won ? ': they win the flip.' : '.');
      return who(e.seat) + ' flips a coin and ' + (e.won ? 'wins' : 'loses') + ' the flip.';
    case 'reveal': {
      const what = e.to === 'all' ? e.objs.map((id, i) => { const r = refOf(state, lib, id); const def = event.was?.shown?.[i]; return r.ability ? 'an ability' : r.name === HIDDEN && def ? lib.defs[def]?.faces[0]?.name ?? HIDDEN : r.name; }).join(', ') : count(e.objs.length, 'card');
      return 'Revealed ' + (e.to === 'all' ? 'to everyone' : 'to ' + e.to.map(who).join(' and ')) + ': ' + what + '.';
    }
    case 'target': {
      // A spell or ability being cast or activated names its targets in that line.
      const told = state.events.some((ev) => ev.seq > event.seq && (ev.e.k === 'cast' || ev.e.k === 'activate') && ev.e.obj === e.obj);
      return e.targets.length === 0 || told ? null : capital(stacked(e.obj)) + ' targets ' + list(e.targets.map(target)) + '.';
    }
    case 'transform': return e.flipped ? capital(obj(e.obj)) + ' is flipped.' : capital(obj(e.obj)) + ' transforms.';
    case 'reselected': return capital(obj(e.obj)) + ' now attacks ' + target(e.target) + '.';
    case 'ringTempts': return 'The Ring tempts ' + who(e.seat) + (e.bearer === null ? '.' : '; ' + obj(e.bearer, e.seat) + ' is their Ring-bearer.');
    case 'acted': return ['dealtExcess', 'mentors', 'champions', 'echoPaid', 'upkeepPaid', 'teamsUp'].includes(e.act) ? null : e.act === 'enlists' ? capital(obj(e.obj)) + ' enlists ' + obj(e.tapped) + '.' : capital(obj(e.obj)) + ' ' + (e.act === 'exerted' ? 'is exerted' : e.act === 'turnedFaceUp' ? 'is turned face up' : e.act === 'becomesRenowned' ? 'becomes renowned' : e.act) + '.';
    case 'did': return e.act === 'searches' ? who(e.seat) + ' searches their library.' : null;
    case 'miracle': return capital(obj(e.obj)) + ' is revealed for its miracle.';
    case 'spellBuried': case 'shownDrawn': return null;
    case 'madness': return capital(obj(e.obj)) + ' is exiled by its madness.';
    case 'venture': return who(e.seat) + ' ventures into ' + DUNGEONS[e.dungeon][e.room]?.name + ' (' + e.dungeon + ').';
    case 'dungeonDone': return who(e.seat) + ' completes ' + e.dungeon + '.';
    case 'speed': return e.n === 0 ? who(e.seat) + ' has no speed.' : 'The speed of ' + who(e.seat) + ' is ' + e.n + (e.n >= 4 ? ' (max speed).' : '.');
    case 'dayNight': return e.is === null ? 'It is neither day nor night.' : 'It becomes ' + e.is + '.';
    case 'plotted': return capital(obj(e.obj)) + ' becomes plotted.';
    case 'monstrous': return capital(obj(e.obj)) + ' becomes monstrous.';
    case 'loop': return 'The engine stopped a loop: fix the board by hand, or end the game.';
    // A note written by the engine knows a player only as "Seat 2": the table reads the name.
    case 'designation':
      if (e.as === 'initiative') return e.seat === null ? 'Nobody has the initiative any more.' : who(e.seat) + ' takes the initiative.';
      if (e.as === 'monarch') return e.seat === null ? 'There is no monarch any more.' : who(e.seat) + ' becomes the monarch.';
      if (e.as === 'enduringStory') return e.seat === null ? (e.from === undefined ? null : who(e.from) + ' no longer has an enduring story.') : who(e.seat) + ' has an enduring story for the rest of the game.';
      return e.seat === null ? (e.from === undefined ? null : who(e.from) + " no longer has the city's blessing.") : who(e.seat) + " gets the city's blessing for the rest of the game.";
    case 'note': return e.text.replace(/\bSeat (\d+)\b/g, (seat: string, n: string) => names[Number(n) - 1] ?? seat);
    case 'noEffect': return capital(obj(e.obj)) + ' changes nothing as it resolves. If it should have, use a fix.';
    case 'requirement': return capital(obj(e.obj)) + (e.what === 'attack' ? ' had to attack' : ' had to block') + ' if able and was left out. The game did not check whether it could have: use a fix if it should be in combat.';
    case 'becameBlocked': return capital(obj(e.obj)) + ' becomes blocked.';
    case 'fix': return who(e.seat) + ' fixes the game: ' + fixText(state, lib, e.op, who, obj, target) + '.';
  }
};

export function capital(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** A short public description of a fix; objects are named only as describe() names them. */
function fixText(state: GameState, lib: CardLibrary, op: FixOp, who: (s: Seat) => string, obj: (id: ObjId) => string, target: (t: Target) => string): string {
  switch (op.op) {
    case 'move': return 'moves ' + obj(op.obj) + ' to ' + (op.to === 'battlefield' || op.to === 'stack' || op.to === 'command' ? 'the ' + op.to : op.to === 'exile' ? 'exile' : 'its owner\'s ' + op.to);
    case 'tap': return (op.tapped ? 'taps ' : 'untaps ') + obj(op.obj);
    case 'counters': return (op.delta >= 0 ? 'puts ' : 'removes ') + count(Math.abs(op.delta), op.kind + ' counter') + (op.delta >= 0 ? ' on ' : ' from ') + target(op.on);
    case 'damage': return 'sets the damage on ' + obj(op.obj) + ' to ' + op.set;
    case 'choice': return hasChoice(readChosen(op.chosen)) ? 'sets what was chosen for ' + obj(op.obj) + ' to ' + chosenWords(readChosen(op.chosen), who) : 'clears what was chosen for ' + obj(op.obj);
    case 'pt': return (op.mode === 'add' ? 'gives ' + obj(op.obj) + ' ' + signed(op.power) + '/' + signed(op.toughness) : 'makes ' + obj(op.obj) + ' ' + op.power + '/' + op.toughness) + until(op.until);
    case 'encode': return op.on === null ? 'says ' + obj(op.obj) + ' is encoded on nothing' : 'says ' + obj(op.obj) + ' is encoded on ' + obj(op.on);
    case 'haunt': return op.on === null ? 'says ' + obj(op.obj) + ' haunts nothing' : 'says ' + obj(op.obj) + ' haunts ' + obj(op.on);
    case 'mark': return op.on ? 'says ' + obj(op.obj) + ' is ' + op.as : 'says ' + obj(op.obj) + ' is not ' + op.as;
    case 'keyword': return (op.grant ? 'gives ' + obj(op.obj) + ' ' : 'takes ' + op.kw + ' from ' + obj(op.obj)) + (op.grant ? op.kw : '') + until(op.until);
    case 'control': return 'gives ' + who(op.to) + ' control of ' + obj(op.obj) + until(op.until);
    case 'attach': return op.to === null ? 'unattaches ' + obj(op.obj) : 'attaches ' + obj(op.obj) + ' to ' + target(op.to);
    case 'separate': return 'takes ' + count(op.n, 'token') + ' out of the stack of ' + obj(op.obj);
    case 'duplicateToken': return 'creates another ' + obj(op.obj);
    case 'merge': return 'puts ' + obj(op.obj) + (op.over ? ' on top of ' : ' under ') + obj(op.onto) + ': they are one permanent';
    case 'split': return 'takes the cards from under ' + obj(op.obj);
    case 'transform': return 'turns ' + obj(op.obj) + ' over';
    case 'removeFromCombat': return 'removes ' + obj(op.obj) + ' from combat';
    case 'addAttacker': return 'makes ' + obj(op.obj) + ' attack ' + target(op.target);
    case 'addBlocker': return 'makes ' + obj(op.obj) + ' block ' + obj(op.blocking);
    case 'removeStackItem': return 'takes ' + obj(op.obj) + ' off the stack';
    case 'addStackItem': return 'puts an ability on the stack' + (op.source === null ? '' : ' for ' + obj(op.source));
    case 'token': return 'creates ' + count(op.n, 'token') + ' named ' + op.def.values.name + ' for ' + who(op.controller);
    case 'life': return 'sets ' + who(op.seat) + "'s life to " + op.set;
    case 'commanderDamage': return 'sets the commander damage ' + who(op.seat) + ' has taken from ' + commanderName(state, lib, op.card) + ' to ' + op.set;
    case 'commanderCasts': return 'sets the times ' + commanderName(state, lib, op.card) + ' was cast from the command zone to ' + op.set;
    case 'addMana': return 'adds ' + op.mana.map((m) => '{' + m + '}').join('') + ' to ' + who(op.seat) + "'s pool";
    case 'draw': return 'has ' + who(op.seat) + ' draw ' + count(op.n, 'card');
    case 'mill': return 'has ' + who(op.seat) + ' mill ' + count(op.n, 'card');
    case 'shuffle': return 'shuffles ' + who(op.seat) + "'s library";
    case 'reveal': return 'reveals ' + count(op.objs.length, 'card');
    case 'look': return 'looks at the top ' + count(op.n, 'card') + ' of ' + who(op.seat) + "'s library";
    case 'setStep': return 'moves the game to the ' + STEP_NAMES[op.step] + (op.active === null ? '' : ' of ' + who(op.active) + "'s turn");
    case 'setPriority': return op.seat === null ? 'takes priority from everyone' : 'gives ' + who(op.seat) + ' priority';
    case 'initiative': return op.seat === null ? 'says nobody has the initiative' : 'gives ' + who(op.seat) + ' the initiative';
    case 'dungeon': return op.name === null ? 'takes ' + who(op.seat) + ' out of their dungeon' : 'puts ' + who(op.seat) + ' in ' + op.name + ', ' + (DUNGEONS[op.name][op.room - 1]?.name ?? 'room ' + op.room);
    case 'dungeonDone': return op.done ? 'says ' + who(op.seat) + ' has completed ' + op.name : 'says ' + who(op.seat) + ' has not completed ' + op.name;
    case 'speed': return 'sets the speed of ' + who(op.seat) + ' to ' + op.set;
    case 'dayNight': return op.is === null ? 'says it is neither day nor night' : 'makes it ' + op.is;
    case 'monarch': return op.seat === null ? 'says nobody is the monarch' : 'makes ' + who(op.seat) + ' the monarch';
    case 'blessing': return (op.has ? 'gives ' + who(op.seat) : 'takes from ' + who(op.seat)) + " the city's blessing";
    case 'story': return (op.has ? 'gives ' + who(op.seat) : 'takes from ' + who(op.seat)) + ' an enduring story';
    case 'emblem': return 'gives ' + who(op.seat) + ' an emblem: ' + op.text;
    case 'removeEmblem': return 'removes an emblem' + (state.objects[op.obj] ? ' of ' + who((state.objects[op.obj] as GameObject).owner) + ': ' + emblemText(state.objects[op.obj] as GameObject).join(' ') : '');
    case 'reaskPrompt': return 'asks the waiting question again';
    case 'undoVerdict': return 'takes back the win or loss an effect gave: the question is open again';
    case 'endGame': return op.winners.length === 0 ? 'ends the game in a draw' : 'ends the game: ' + op.winners.map(who).join(' and ') + (op.winners.length === 1 ? ' wins' : ' win');
  }
}

function signed(n: number): string {
  return n >= 0 ? '+' + n : String(n);
}
function until(d: 'endOfTurn' | 'permanent'): string {
  return d === 'endOfTurn' ? ' until end of turn' : '';
}
/** Commanders are public (CR 903.3, 903.6): their names may always be said. */
function commanderName(state: GameState, lib: CardLibrary, key: string): string {
  const card = state.cards[key];
  return (card?.commander ? findDef(lib, card.def)?.name : undefined) ?? 'a commander';
}
