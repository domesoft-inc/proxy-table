// Property: whoever watches a manual (free-table) room is sent only what every player may see. Over
// many seeded random games run through a real Room (the fan-out the server uses), every message
// sent to a spectator's connection is scanned: a card name in it must be one that every seat can
// see right now (a state), or could see at some time (the public log). A watcher is never sent a
// hand, a looked-at card, a seat key, an error or a seat of its own. The oracle reads the game's
// private state (a test-only cast), never the view code it checks.
//
// The actions are generated as in hiddenInfo.test.ts (kept apart so that test stays as it is).
// The last test breaks the filter on purpose and expects the check to notice.
import { describe, expect, it } from 'vitest';
import type { AnyServerMsg, CardRef, ClientMsg, Phase, PlayerView, Zone } from '@proxytable/shared';
import { PHASES, PUBLIC_ZONES, ZONES } from '@proxytable/shared';
import { Game } from '../game.js';
import type { Room } from '../rooms.js';
import { act, drop, peer, registry, sit, spectate } from '../testkit.js';
import { seeded } from './testkit.js';

interface InternalCard {
  iid: string;
  ref: CardRef;
  front?: CardRef;
  owner: number;
  faceDown: boolean;
}
interface InternalPlayer {
  zones: Record<Zone, InternalCard[]>;
  looking: string[];
  revealed: string[];
  deck: { commanders: CardRef[] } | null;
}
interface Internals {
  table: { players: InternalPlayer[] };
  seats: { name: string; seatKey: string; connected: boolean }[];
}

/** Test-only reading of the game's private state. */
function internals(game: Game): Internals {
  return (game as unknown as { g: Internals }).g;
}

const SEATS = 3;
const SEQUENCES = 200;
const STEPS = 60;
/** Every card name the game can hold matches this, and no name is a prefix of another. */
const NAME = /S\d[NKF]\d\d\d/g;
/** What a watcher of a manual room may be sent at all. */
const SPECTATOR_TYPES = new Set(['spectator', 'room', 'state', 'log', 'cue', 'clocks']);

/** The number is the name, so that a printing sent for a hidden card is found as well as its name. */
const ref = (name: string): CardRef => ({ name, set: 'PRP', num: name });
const pad = (n: number): string => String(n).padStart(3, '0');

function deck(seat: number): ClientMsg {
  return {
    t: 'deck',
    cards: Array.from({ length: 30 }, (_, i) => ref('S' + seat + 'N' + pad(i))),
    commanders: [ref('S' + seat + 'K000')],
  };
}

/** Whether a seat may see this card where it now is (the rules the oracle holds the view to). */
function visibleTo(viewer: number, p: InternalPlayer, card: InternalCard, zone: Zone): boolean {
  if ((PUBLIC_ZONES as readonly Zone[]).includes(zone)) return !card.faceDown || card.owner === viewer;
  if (p.revealed.includes(card.iid)) return true;
  if (zone === 'hand') return card.owner === viewer;
  return card.owner === viewer && p.looking.includes(card.iid);
}

function namesOf(card: InternalCard): string[] {
  return card.front ? [card.ref.name, card.front.name] : [card.ref.name];
}

/** The names every seat may see right now: nothing hidden from all players, nothing hidden from any. */
function publicNow(game: Game): Set<string> {
  const out = new Set<string>();
  const everyone = Array.from({ length: SEATS }, (_, seat) => seat);
  for (const p of internals(game).table.players) {
    for (const c of p.deck?.commanders ?? []) out.add(c.name);
    for (const zone of ZONES) {
      for (const card of p.zones[zone]) {
        if (everyone.every((seat) => visibleTo(seat, p, card, zone))) for (const n of namesOf(card)) out.add(n);
      }
    }
  }
  return out;
}

interface Failure {
  seed: number;
  step: number;
  watcher: number;
  why: string;
  actions: string[];
}

interface Counts {
  frames: number;
  states: number;
}

/**
 * One random game with two watchers from the lobby on, a third who arrives part-way and one who
 * leaves and comes back. `leak`: break the room's spectator view on purpose (the can-fail proof).
 */
function runSequence(seed: number, counts: Counts, leak?: (room: Room) => void): Failure | null {
  const pick = seeded(seed * 7919 + 13);
  const int = (n: number): number => Math.floor(pick() * n);
  const one = <T,>(xs: readonly T[]): T | undefined => xs[int(xs.length)];
  let key = 0;
  const { reg } = registry({
    makeGame: () => new Game({ rng: seeded(seed), newSeatKey: () => 'seat-key-' + ++key, settings: { autoUntap: pick() < 0.7, autoDraw: pick() < 0.7 } }),
  });
  const room = reg.create('PROP')!;
  const game = room.game;
  leak?.(room);
  const actions: string[] = [];
  const seats = Array.from({ length: SEATS }, (_, s) => sit(room, 'P' + s));
  const watchers = [spectate(room), spectate(room)];
  /** How many of each watcher's messages have been checked. */
  const checked: number[] = [0, 0];
  const everPublic = new Set<string>();
  const pool = new Set<string>();
  let faces = 0;

  const send = (seat: number, m: unknown): void => {
    actions.push(seat + ' ' + ((m as { t: string }).t === 'deck' ? 'deck' : JSON.stringify(m)));
    const p = seats[seat]!;
    // A disconnected seat acts on the game directly, as nothing can; it is simply skipped.
    if (room.seatOf(p) >= 0) act(room, p, m as ClientMsg);
  };

  const check = (step: number): Failure | null => {
    const now = publicNow(game);
    for (const n of now) everPublic.add(n);
    for (const [w, watcher] of watchers.entries()) {
      const fresh: AnyServerMsg[] = watcher.got.slice(checked[w] ?? 0);
      checked[w] = watcher.got.length;
      for (const msg of fresh) {
        counts.frames += 1;
        const fail = (why: string): Failure => ({ seed, step, watcher: w, why, actions: actions.slice(-12) });
        // Exactly what goes on the wire: the server sends JSON.stringify of this message.
        const frame = JSON.stringify(msg);
        if (!SPECTATOR_TYPES.has(msg.t)) return fail('a ' + msg.t + ' message');
        if (frame.includes('seat-key-')) return fail('a seat key');
        // The players' times: numbers by seat, and nothing else.
        if (msg.t === 'clocks' && !/^\{"t":"clocks","ms":\[[\d,]*\],"running":\[[\d,]*\]\}$/.test(frame)) return fail('more than times in a clocks message');
        if (msg.t === 'state') {
          counts.states += 1;
          const view: PlayerView = msg.view;
          if (view.seat !== -1) return fail('a view for seat ' + view.seat);
          if (view.hand.length > 0) return fail('a hand of ' + view.hand.length);
          if (view.looking.length > 0) return fail('looked-at cards');
          for (const p of view.players) for (const z of PUBLIC_ZONES) for (const c of p.zones[z]) pool.add(c.iid);
          // The table itself is the table now: only what every seat sees at this moment.
          for (const name of JSON.stringify({ ...view, log: [] }).match(NAME) ?? []) if (!now.has(name)) return fail(name + ' in the table');
          // The log is history: what was once shown to every seat may be named in it.
          for (const name of JSON.stringify(view.log).match(NAME) ?? []) if (!everPublic.has(name)) return fail(name + ' in the log');
        } else {
          for (const name of frame.match(NAME) ?? []) if (!everPublic.has(name)) return fail(name + ' in a ' + msg.t);
        }
      }
    }
    return null;
  };

  for (let s = 0; s < SEATS; s++) send(s, deck(s));
  send(0, { t: 'start' });

  const ownCards = (seat: number): string[] => {
    const v = seats[seat]!.view();
    const me = v.players[seat]!;
    return [...v.hand, ...v.looking, ...ZONES.flatMap((z) => (z === 'library' || z === 'hand' ? [] : me.zones[z]))].map((c) => c.iid);
  };
  const anyCard = (seat: number): string => (pick() < 0.85 ? one(ownCards(seat)) : one([...pool])) ?? 'none';

  let failure = check(0);
  for (let step = 1; step <= STEPS && !failure; step++) {
    const seat = int(SEATS);
    const active = seats[0]!.view().turn?.activeSeat ?? 0;
    const roll = int(32);
    if (roll === 0) {
      actions.push('disconnect ' + seat);
      if (room.seatOf(seats[seat]!) >= 0) drop(room, seats[seat]!);
    } else if (roll === 1) {
      const info = internals(game).seats[seat]!;
      if (!info.connected) {
        actions.push('rejoin ' + seat);
        seats[seat] = sit(room, info.name, info.seatKey);
      }
    } else if (roll === 2) {
      // A watcher arrives part-way: sent the table as it is now, and the log so far.
      actions.push('a watcher arrives');
      watchers.push(spectate(room));
      checked.push(0);
    } else if (roll === 3 && watchers.length > 1) {
      actions.push('a watcher leaves');
      const gone = watchers.pop()!;
      checked.pop();
      room.removeSpectator(gone);
      room.broadcast();
    } else {
      const kinds = [
        () => ({ t: 'draw', n: 1 + int(3) }),
        () => ({ t: 'mulligan' }),
        () => ({ t: 'shuffle' }),
        () => ({ t: 'look', n: pick() < 0.2 ? 'all' : 1 + int(5) }),
        () => ({ t: 'closeLook' }),
        () => ({ t: 'mill', n: 1 + int(3), to: pick() < 0.5 ? 'graveyard' : 'exile' }),
        () => ({ t: 'reveal', iids: Array.from({ length: 1 + int(3) }, () => anyCard(seat)) }),
        () => ({ t: 'hideRevealed' }),
        () => ({ t: 'tap', iid: anyCard(seat), tapped: pick() < 0.5 }),
        () => ({ t: 'faceDown', iid: anyCard(seat), down: pick() < 0.6 }),
        () => ({ t: 'transform', iid: anyCard(seat), ref: pick() < 0.3 ? null : ref('S' + seat + 'F' + pad(faces++)) }),
        () => ({ t: 'counter', iid: pick() < 0.3 ? null : anyCard(seat), kind: one(['tax', '+1/+1', 'charge']), delta: one([1, -1, 2]) }),
        () => ({ t: 'token', ref: ref('Token ' + int(5)) }),
        () => ({ t: 'life', delta: one([1, -1, -5]) }),
        () => ({ t: 'phase', phase: one(PHASES) as Phase }),
        () => ({ t: 'attack', seat: int(SEATS) }),
        () => ({ t: 'chat', text: 'hi' }),
        () => ({ t: 'die', sides: 6 }),
      ];
      const moves = () => {
        const index = one([undefined, 0, -1, 1]);
        const faceDown = one([undefined, true, false]);
        return { t: 'move', iid: anyCard(seat), to: one(ZONES), ...(index === undefined ? {} : { index }), ...(faceDown === undefined ? {} : { faceDown }) };
      };
      if (roll < 12) send(seat, moves());
      else if (roll < 15) send(seat, { t: 'undo' });
      else if (roll < 17) send(pick() < 0.8 ? active : seat, { t: 'passTurn' });
      else send(seat, one(kinds)!());
    }
    failure = check(step);
  }
  return failure;
}

function runAll(sequences: number, leak?: (room: Room) => void): { failures: Failure[]; counts: Counts } {
  const failures: Failure[] = [];
  const counts: Counts = { frames: 0, states: 0 };
  for (let seed = 1; seed <= sequences; seed++) {
    const f = runSequence(seed, counts, leak);
    if (f) failures.push(f);
  }
  return { failures, counts };
}

describe('a watcher of a free table sees only what every player sees', () => {
  it('holds over ' + SEQUENCES + ' random games of ' + STEPS + ' actions, for every message sent to a watcher', () => {
    const { failures, counts } = runAll(SEQUENCES);
    expect(failures.slice(0, 3)).toEqual([]);
    // The run really did send watchers tables to check.
    expect(counts.states).toBeGreaterThan(SEQUENCES * STEPS);
    expect(counts.frames).toBeGreaterThan(counts.states);
  }, 120_000);

  it('a watcher is sent a table with seat -1, no hand, nothing looked at, and never a seat of its own', () => {
    const { reg } = registry();
    const room = reg.create('SEEN')!;
    const [ann, bob] = [sit(room, 'Ann'), sit(room, 'Bob')];
    const watcher = spectate(room);
    act(room, ann, deck(0));
    act(room, bob, deck(1));
    act(room, ann, { t: 'start' });
    act(room, ann, { t: 'look', n: 3 });
    expect(ann.view().looking).toHaveLength(3);
    const view = watcher.view();
    expect(view).toMatchObject({ seat: -1, started: true, hand: [], looking: [] });
    expect(view.players.map((p) => [p.name, p.handCount, p.libraryCount])).toEqual([
      ['Ann', 7, 23],
      ['Bob', 7, 23],
    ]);
    expect(room.seats).toBe(2);
    expect(watcher.of('seat')).toEqual([]);
    // A seat's own refusal is not the watcher's business.
    act(room, bob, { t: 'draw', n: 9999 });
    expect(bob.of('error')).toHaveLength(1);
    expect(watcher.of('error')).toEqual([]);
  });
});

describe('the check itself can fail', () => {
  it('notices a room that sends watchers a seat\'s own view', () => {
    const { failures } = runAll(5, (room) => {
      room.game.spectatorView = () => room.game.viewFor(0);
    });
    expect(failures).toHaveLength(5);
    expect(failures[0]!.why).toMatch(/a view for seat 0|a hand of/);
  });

  it('notices a face-down card whose name is not withheld from watchers', () => {
    const { failures } = runAll(40, (room) => {
      const honest = room.game.spectatorView.bind(room.game);
      const g = internals(room.game);
      room.game.spectatorView = () => {
        const view = honest();
        for (const p of view.players) {
          for (const z of PUBLIC_ZONES) {
            for (const c of p.zones[z]) {
              const real = g.table.players[p.seat]!.zones[z].find((x) => x.iid === c.iid);
              if (c.ref === null && real) c.ref = { ...real.ref };
            }
          }
        }
        return view;
      };
    });
    expect(failures.length).toBeGreaterThan(0);
    expect(failures[0]!.why).toMatch(/in the table/);
  });
});
