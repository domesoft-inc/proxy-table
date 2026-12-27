// Public log lines from events.
//
// describe() is, with view.viewFor, the only way information leaves the engine, so it follows the
// server's label() rule (packages/server/src/game/cards.ts): a card is named only when everyone
// can see it, "a face-down card" when it is face down, and "a card" otherwise. It only ever
// describes public events (events.visibleTo(event, null)); an event only some seats may know
// about has no line at all.
import { chosenWords, hasChoice, readChosen } from './chosen.js';
import { emblemText } from './emblems.js';
import type { FixOp } from './actions.js';
import type { LogModule } from './contracts.js';
import type { EventDetail, EventOf, GameEvent } from './events.js';
import { visibleTo } from './events.js';
import type { CardLibrary } from './library.js';
import { findDef, printedName } from './library.js';
import type { GameObject, GameState, LossReason, ObjId, Seat, Step, Target, ZoneName } from './state.js';
import { findObject } from './state.js';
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

/** The words for an object, as everyone may know it: its name, "a face-down card" or "a card". */
function nameOf(state: GameState, lib: CardLibrary, id: ObjId): string {
  const obj = findObject(state, id);
  if (obj) {
    if (obj.kind === 'ability') {
      const source = knownSource(state, obj, null);
      return source && source.name !== '' ? 'an ability of ' + source.name : 'an ability';
    }
    if (canSee(state, obj, null)) return printedName(state, lib, obj) ?? 'a card';
    return obj.status.faceDown ? 'a face-down card' : 'a card';
  }
  // The object has moved on: its public zone change still says what it was (CR 400.7).
  for (let i = state.events.length - 1; i >= 0; i--) {
    const ev = state.events[i] as GameEvent;
    if (ev.e.k === 'zone' && (ev.e.old === id || ev.e.new === id)) return ev.vis === 'public' ? zoneName(state, lib, ev.e) : 'a card';
    if (ev.e.k === 'created' && ev.e.obj === id) break;
  }
  return 'a card';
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

const COLOR_WORDS: Readonly<Record<string, string>> = { W: 'white', U: 'blue', B: 'black', R: 'red', G: 'green', C: 'colorless' };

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

/** Who controls an object, or did when it was last seen; null when nothing says. */
function controllerSeat(state: GameState, id: ObjId): Seat | null {
  const obj = findObject(state, id);
  if (obj) return obj.controller;
  for (let i = state.events.length - 1; i >= 0; i--) {
    const e = (state.events[i] as GameEvent).e;
    if ((e.k === 'cast' || e.k === 'activate' || e.k === 'trigger') && e.obj === id) return e.controller;
    if (e.k === 'zone' && (e.old === id || e.new === id)) return e.lki.controller;
  }
  return null;
}

export const describe: LogModule['describe'] = (state, lib, event, names) => {
  if (!visibleTo(event, null)) return null;
  const who = (seat: Seat): string => names[seat] ?? 'Seat ' + (seat + 1);
  const whose = (seat: Seat): string => who(seat) + "'s";
  const obj = (id: ObjId): string => nameOf(state, lib, id);
  /** "Bea's Test Bear": the object with whose it is. A card nobody may know stays "a card". */
  const theirs = (id: ObjId): string => {
    const name = obj(id);
    const seat = controllerSeat(state, id);
    if (seat === null || name === 'a card' || name === 'a face-down card') return name;
    return whose(seat) + ' ' + name.replace(/^an ability of /, 'ability of ').replace(/^an ability$/, 'ability');
  };
  const target = (t: Target): string => ('player' in t ? who(t.player) : theirs(t.obj));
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
    if (!first || first.e.k === 'cast' || !('controller' in first.e)) return theirs(id);
    const name = first.was?.name;
    return whose(first.e.controller) + (name === undefined ? ' ability' : ' ' + name + ' ability');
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
    }
  };
  const e = event.e;
  // The card that did it, when the table may know it and it is not the thing it happened to.
  const doer = (to?: ObjId): string | null => {
    if (event.source === undefined || event.source === to) return null;
    const name = obj(event.source);
    return name === 'a card' || name === 'an ability' ? null : name;
  };
  /** "... (Card)." after a sentence that would not say who. */
  const because = (sentence: string, to?: ObjId): string => {
    const name = doer(to);
    return name === null ? sentence : sentence.slice(0, -1) + ' (' + name + ').';
  };
  const list = (items: readonly string[]): string => (items.length < 2 ? items.join('') : items.slice(0, -1).join(', ') + ' and ' + items[items.length - 1]);
  switch (e.k) {
    case 'crew': return who(e.seat) + ' crews ' + obj(e.obj) + ' with ' + list(e.crew.map(obj)) + '.';
    case 'zone': {
      // These have their own, better line (cast, play, resolve, countered, the draw count).
      if (e.cause === 'cast' || e.cause === 'play' || e.cause === 'countered' || (e.cause === 'draw' && e.to === 'hand')) return null;
      if (e.from === 'stack' && e.lki.kind === 'ability') return null;
      if (e.cause === 'resolve' && e.from === 'stack') return null;
      const name = zoneName(state, lib, e);
      const by = doer(e.old) === name ? null : doer(e.old);
      const known = name !== 'a card' && name !== 'a face-down card';
      const owned = e.from === 'battlefield' && known ? whose(e.lki.controller) + ' ' + name : name;
      const route = ' (from ' + zone(e.from, e.seat) + ' to ' + zone(e.to, e.seat) + ').';
      if (by !== null && e.from === 'battlefield' && e.cause !== 'sacrifice' && e.cause !== 'commander') {
        if (e.cause === 'destroy') return by + ' destroys ' + owned + route;
        if (e.to === 'exile') return by + ' exiles ' + owned + route;
        if (e.to === 'hand') return by + ' returns ' + owned + ' to ' + zone(e.to, e.seat) + ' from ' + zone(e.from, e.seat) + '.';
      }
      switch (e.cause) {
        case 'discard': return who(e.seat) + ' discards ' + name + route;
        case 'mill': return who(e.seat) + ' mills ' + name + route;
        case 'sacrifice': return who(e.lki.controller) + ' sacrifices ' + name + route;
        case 'destroy': return owned + ' is destroyed' + route;
        case 'commander': return name + ' goes to the command zone from ' + zone(e.from, e.seat) + '.';
        default:
          if (e.from === 'battlefield' && e.to === 'graveyard') return because(owned + ' is put into ' + zone(e.to, e.seat) + ' from the battlefield.', e.old);
          return because(owned + ' moves from ' + zone(e.from, e.seat) + ' to ' + zone(e.to, e.seat) + (e.new === null ? ' and ceases to exist' : '') + '.', e.old);
      }
    }
    // On the stack: a copy of a spell (CR 707.10), which is not cast.
    case 'created': return e.zone === 'stack' ? who(e.controller) + ' copies ' + obj(e.obj) + '.' : because(who(e.controller) + ' creates ' + obj(e.obj) + '.', e.obj);
    case 'cast': return who(e.controller) + ' casts ' + obj(e.obj) + howCast(e.controller, event.was) + targetsOf(e.obj) + wording(event.was);
    case 'activate': {
      const name = event.was?.name ?? obj(e.obj).replace(/^an ability of /, '');
      return who(e.controller) + ' activates ' + (name === 'an ability' || name === 'a card' ? 'an ability' : 'an ability of ' + name) + targetsOf(e.obj) + wording(event.was);
    }
    case 'trigger': {
      const name = event.was?.name;
      return (name === undefined ? capital(theirs(e.obj)) : whose(e.controller) + ' ' + name) + ' triggers' + targetsOf(e.obj) + wording(event.was);
    }
    case 'resolve': return capital(stacked(e.obj)) + ' resolves' + targetsOf(e.obj) + wording(putOn(e.obj)?.was);
    case 'countered': {
      const by = doer(e.obj);
      return capital(stacked(e.obj)) + ' is countered' + (by === null ? '' : ' by ' + by) + '.';
    }
    case 'fizzled': return capital(stacked(e.obj)) + ' is removed from the stack: its targets are gone.';
    case 'damage': return capital(theirs(e.src)) + ' deals ' + e.n + ' ' + (e.combat ? 'combat ' : '') + 'damage to ' + target(e.to) + '.';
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
    case 'tap': { const by = doer(e.obj); return by === null ? capital(theirs(e.obj)) + ' becomes tapped.' : by + ' taps ' + theirs(e.obj) + '.'; }
    case 'untap': { const by = doer(e.obj); return by === null ? capital(theirs(e.obj)) + ' becomes untapped.' : by + ' untaps ' + theirs(e.obj) + '.'; }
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
    case 'attack': return capital(theirs(e.obj)) + ' attacks ' + target(e.target) + '.';
    case 'block': return capital(theirs(e.obj)) + ' blocks ' + theirs(e.attacker) + '.';
    case 'prevented': return e.n + ' damage to ' + target(e.to) + ' is prevented.';
    case 'attach': return e.to === null ? capital(obj(e.obj)) + ' becomes unattached.' : because(capital(obj(e.obj)) + ' is attached to ' + target(e.to) + '.', e.obj);
    case 'control': return who(e.to) + ' gains control of ' + obj(e.obj) + ' from ' + who(e.from) + '.';
    case 'step': return 'Turn ' + e.turn + ' (' + who(e.active) + '): ' + STEP_NAMES[e.step] + '.';
    case 'priority': case 'pass': return null;
    case 'cancelled': return who(e.seat) + ' takes back what they were casting.';
    case 'landPlayed': return who(e.seat) + ' plays ' + obj(e.obj) + '.';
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
      return 'Chosen at random' + (e.obj === null ? '' : ' for ' + obj(e.obj)) + ': ' + (e.text ?? 'a mode') + '.';
    case 'choice': return who(e.seat) + ' chooses ' + e.text + '.';
    case 'divided': return capital(obj(e.obj)) + ' is divided: ' + e.among.map((t, i) => (e.amounts[i] ?? 0) + ' to ' + target(t)).join(', ') + '.';
    case 'coin': return who(e.seat) + ' flips a coin and ' + (e.won ? 'wins' : 'loses') + ' the flip.';
    case 'reveal': {
      const what = e.to === 'all' ? e.objs.map(obj).join(', ') : count(e.objs.length, 'card');
      return 'Revealed ' + (e.to === 'all' ? 'to everyone' : 'to ' + e.to.map(who).join(' and ')) + ': ' + what + '.';
    }
    case 'target': {
      // A spell or ability being cast or activated names its targets in that line.
      const told = state.events.some((ev) => ev.seq > event.seq && (ev.e.k === 'cast' || ev.e.k === 'activate') && ev.e.obj === e.obj);
      return e.targets.length === 0 || told ? null : capital(stacked(e.obj)) + ' targets ' + list(e.targets.map(target)) + '.';
    }
    case 'transform': return capital(obj(e.obj)) + ' transforms.';
    case 'loop': return 'The engine stopped a loop: fix the board by hand, or end the game.';
    // A note written by the engine knows a player only as "Seat 2": the table reads the name.
    case 'designation':
      if (e.as === 'monarch') return e.seat === null ? 'There is no monarch any more.' : who(e.seat) + ' becomes the monarch.';
      return e.seat === null ? (e.from === undefined ? null : who(e.from) + " no longer has the city's blessing.") : who(e.seat) + " gets the city's blessing for the rest of the game.";
    case 'note': return e.text.replace(/\bSeat (\d+)\b/g, (seat: string, n: string) => names[Number(n) - 1] ?? seat);
    case 'noEffect': return capital(obj(e.obj)) + ' changes nothing as it resolves. If it should have, use a fix.';
    case 'requirement': return capital(obj(e.obj)) + (e.what === 'attack' ? ' had to attack' : ' had to block') + ' if able and was left out. The game did not check whether it could have: use a fix if it should be in combat.';
    case 'becameBlocked': return capital(obj(e.obj)) + ' becomes blocked.';
    case 'fix': return who(e.seat) + ' fixes the game: ' + fixText(state, lib, e.op, who, obj, target) + '.';
  }
};

function capital(text: string): string {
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
    case 'keyword': return (op.grant ? 'gives ' + obj(op.obj) + ' ' : 'takes ' + op.kw + ' from ' + obj(op.obj)) + (op.grant ? op.kw : '') + until(op.until);
    case 'control': return 'gives ' + who(op.to) + ' control of ' + obj(op.obj) + until(op.until);
    case 'attach': return op.to === null ? 'unattaches ' + obj(op.obj) : 'attaches ' + obj(op.obj) + ' to ' + target(op.to);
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
    case 'monarch': return op.seat === null ? 'says nobody is the monarch' : 'makes ' + who(op.seat) + ' the monarch';
    case 'blessing': return (op.has ? 'gives ' + who(op.seat) : 'takes from ' + who(op.seat)) + " the city's blessing";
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
