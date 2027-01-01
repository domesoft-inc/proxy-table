// Property: over a few hundred seeded random sequences of moves, draws, shuffles, reveals, looks,
// token creation, stack items and fixes, no seat's view (serialised) ever contains the name of a
// card hidden from it, unless that seat was legitimately shown the card at some earlier point;
// no view contains the id of an object in a hidden zone the viewer cannot see; and no public log
// line names a card the table has not seen. The oracle reads the internal state with its own
// statement of the visibility rules (CR 400.2, 401.2, 402.3, 708.5, 701.20), never view.ts.
// In the style of packages/server/src/game/hiddenInfo.test.ts.
import { describe, expect, it, vi } from 'vitest';
import type { FixOp } from './actions.js';
import { recordAnswer } from './agenda.js';
import { applyFix } from './fix.js';
import type { CardLibrary } from './library.js';
import { describe as logLine } from './log.js';
import { nextInt, seedFrom } from './rng.js';
import type { RngState } from './rng.js';
import type { GameObject, GameState, ObjId, Seat, Step, ZoneName } from './state.js';
import { STEPS, ZONE_NAMES, makeMoveRequest, objectsIn } from './state.js';
import type { CardSpec } from './testing/scenario.js';
import { commander, creature, expectInvariants, scenario, token, tokenDefOf } from './testing/scenario.js';
import { viewFor } from './view.js';
import { createStackAbility, createToken, draw, moveObject, moveObjects, runTask, shuffleLibrary } from './zones.js';


const SEATS = 3;
/** null is a spectator; -1 is an unseated viewer, who must see exactly what a spectator sees. */
const VIEWERS: (Seat | null)[] = [0, 1, 2, null];
/** RULES_PROPERTY_RUNS=300 for the long run; the default keeps `npm test` quick. */
const SEQUENCES = Math.max(10, Number(process.env.RULES_PROPERTY_RUNS ?? '') || 20);
const STEPS_PER = 60;
const NAMES = ['P0', 'P1', 'P2'];
/** Every card name matches this, and no name is a prefix of another. Token names do not. */
const NAME = /S\d[NK]\d\d\d/g;

const pad = (n: number): string => String(n).padStart(3, '0');
function deck(seat: number): CardSpec[] {
  return [commander('S' + seat + 'K000', '{W}', 2, 2), ...Array.from({ length: 24 }, (_, i) => creature('S' + seat + 'N' + pad(i), '{1}', 1, 1))];
}

/** The oracle: who may know which card an object is, from the internal state alone. */
function oracleSees(obj: GameObject, viewer: Seat | null): boolean {
  if (obj.revealedTo === 'all') return true;
  if (viewer !== null && obj.revealedTo.includes(viewer)) return true;
  switch (obj.zone) {
    case 'library': return false;
    case 'hand': return viewer === obj.owner;
    default: return !obj.status.faceDown || (viewer !== null && viewer === obj.controller);
  }
}

function cardName(state: GameState, lib: CardLibrary, obj: GameObject): string | null {
  if (obj.card === null) return null;
  const card = state.cards[obj.card];
  return card ? lib.defs[card.def]?.name ?? null : null;
}

/** How often the interesting situations came up, so the property cannot pass by never meeting them. */
const stats = { faceDown: 0, revealedHidden: 0, commanderPrompts: 0, fixesApplied: 0, fixesRefused: 0, namedLogLines: 0, abilitiesFromHidden: 0 };

interface Failure { seed: number; step: number; viewer: Seat | null | 'log'; what: string; actions: string[] }

function runSequence(seed: number): Failure | null {
  const sc = scenario({ players: SEATS, seed, decks: [deck(0), deck(1), deck(2)] });
  const { lib } = sc;
  const state = sc.state;
  // The mulligan task scenario() queues is not this test's business.
  state.agenda = [];
  const r: { rng: RngState } = { rng: seedFrom([seed, 7919]) };
  const int = (n: number): number => (n <= 0 ? 0 : nextInt(r, n));
  const one = <T,>(xs: readonly T[]): T | undefined => xs[int(xs.length)];
  const chance = (p: number): boolean => int(1000) < p * 1000;
  const actions: string[] = [];
  const seen = new Map<Seat | null, Set<string>>(VIEWERS.map((v) => [v, new Set<string>()]));
  // Commanders are public knowledge (CR 903.6).
  for (const card of Object.values(state.cards)) if (card.commander) for (const v of VIEWERS) seen.get(v)!.add(lib.defs[card.def]!.name);
  let logFrom = state.eventSeq;
  /** The views of the last check: the state has not changed since, so a step reads its ids from them. */
  let views = new Map<Seat | null, ReturnType<typeof viewFor>>();
  let tokens = 0;

  /** The cards that have been a face-down permanent or spell. */
  const down = new Set<string>();
  const learn = (): void => {
    for (const obj of Object.values(state.objects)) {
      const name = cardName(state, lib, obj);
      if (name === null) continue;
      if (obj.status.faceDown && (obj.zone === 'battlefield' || obj.zone === 'stack')) down.add(name);
      for (const v of VIEWERS) if (oracleSees(obj, v)) seen.get(v)!.add(name);
    }
  };
  /** Ids a seat's own view offers it, mostly; sometimes any id at all, to try hidden and stale ones. */
  const viewIds = (seat: Seat): ObjId[] => {
    const v = views.get(seat) ?? viewFor(state, lib, seat);
    return [...v.hand, ...v.revealed, ...v.battlefield, ...v.exile, ...v.command, ...v.graveyards.flat(), ...v.stack].map((o) => o.id);
  };
  const anyId = (): ObjId => one(Object.keys(state.objects)) ?? 'onone';
  const idFor = (seat: Seat): ObjId => (chance(0.85) ? one(viewIds(seat)) ?? anyId() : anyId());
  const zone = (): ZoneName => one(ZONE_NAMES) as ZoneName;

  const randomFix = (seat: Seat): FixOp => {
    const ops: (() => FixOp)[] = [
      () => ({ op: 'move', obj: idFor(seat), to: zone(), pos: chance(0.5) ? 'top' : 'bottom', controller: chance(0.5) ? null : int(SEATS), tapped: chance(0.3) }),
      () => ({ op: 'tap', obj: idFor(seat), tapped: chance(0.5) }),
      () => ({ op: 'counters', on: chance(0.8) ? { obj: idFor(seat) } : { player: int(SEATS) }, kind: one(['+1/+1', 'charge', 'poison']) as string, delta: one([1, -1, 2]) as number }),
      () => ({ op: 'attach', obj: idFor(seat), to: chance(0.3) ? null : { obj: idFor(seat) } }),
      () => ({ op: 'control', obj: idFor(seat), to: int(SEATS), until: chance(0.5) ? 'permanent' : 'endOfTurn' }),
      () => ({ op: 'addStackItem', source: chance(0.5) ? idFor(seat) : null, text: 'By hand.' }),
      () => ({ op: 'removeStackItem', obj: idFor(seat), to: one(['graveyard', 'hand', 'library', 'exile']) as ZoneName }),
      () => ({ op: 'token', def: tokenDefOf(token('Tok' + tokens++, 1, 1)), controller: int(SEATS), n: 1 + int(2), tapped: false }),
      () => ({ op: 'draw', seat: int(SEATS), n: 1 + int(3) }),
      () => ({ op: 'mill', seat: int(SEATS), n: 1 + int(3) }),
      () => ({ op: 'shuffle', seat: int(SEATS) }),
      () => ({ op: 'reveal', objs: Array.from({ length: 1 + int(2) }, () => idFor(seat)), to: chance(0.4) ? 'all' : [int(SEATS)] }),
      () => ({ op: 'look', seat: chance(0.8) ? seat : int(SEATS), n: 1 + int(4) }),
      () => ({ op: 'setStep', step: one(STEPS) as Step, active: chance(0.5) ? null : int(SEATS) }),
      () => ({ op: 'life', seat: int(SEATS), set: 1 + int(40) }),
      () => ({ op: 'addMana', seat: int(SEATS), mana: ['G'] }),
    ];
    return (one(ops) as () => FixOp)();
  };

  const step = (): void => {
    // A commander question waiting: its owner answers, and the move task runs as advance would.
    if (state.pending) {
      const prompt = state.pending.prompts[0]!;
      const move = chance(0.5);
      actions.push(prompt.seat + ' answers commanderToCommand ' + move);
      stats.commanderPrompts++;
      recordAnswer(state, prompt.seat, prompt.id, { k: 'commanderToCommand', move });
      const t = state.agenda.pop()!;
      if (t.k === 'move') runTask(state, lib, t);
      // Deferred moves queued beneath run too, each may ask again.
      while (!state.pending && state.agenda.at(-1)?.k === 'move') runTask(state, lib, state.agenda.pop() as Extract<typeof t, { k: 'move' }>);
      return;
    }
    const seat = int(SEATS);
    const roll = int(20);
    if (roll < 6) {
      const obj = anyId();
      const req = makeMoveRequest(obj, zone(), 'effect', { pos: one(['top', 'bottom', 1, 3]) as 'top', faceDown: chance(0.25), controller: chance(0.3) ? int(SEATS) : null });
      actions.push('move ' + JSON.stringify(req));
      moveObject(state, lib, req);
    } else if (roll < 7) {
      const ids = Array.from({ length: 1 + int(3) }, () => anyId());
      actions.push('moveObjects ' + ids.join(','));
      moveObjects(state, lib, [...new Set(ids)].map((id) => makeMoveRequest(id, zone(), 'sba', { faceDown: chance(0.2) })));
    } else if (roll < 9) {
      actions.push('draw ' + seat);
      draw(state, lib, seat, 1 + int(3));
    } else if (roll < 10) {
      actions.push('shuffle ' + seat);
      shuffleLibrary(state, lib, seat);
    } else if (roll < 11) {
      actions.push('token ' + seat);
      createToken(state, lib, tokenDefOf(token('Tok' + tokens++, 1, 1)), seat, { n: 1, tapped: false, attacking: null });
    } else if (roll < 12) {
      const source = one(objectsIn(state, 'battlefield'));
      actions.push('ability from ' + (source?.id ?? 'none'));
      createStackAbility(state, lib, { kind: 'triggered', controller: seat, source: source?.id ?? null, ability: null, abilityIndex: null, text: 'It triggers.', confidence: 'none', bindings: {}, sourceLki: null });
    } else {
      const op = randomFix(seat);
      const result = applyFix(state, lib, seat, op);
      actions.push(seat + ' fix ' + JSON.stringify(op) + (result.ok ? '' : ' refused'));
      if (result.ok) stats.fixesApplied++;
      else stats.fixesRefused++;
    }
  };

  const check = (n: number): Failure | null => {
    learn();
    for (const obj of Object.values(state.objects)) {
      if (obj.status.faceDown) stats.faceDown++;
      if ((obj.zone === 'hand' || obj.zone === 'library') && obj.revealedTo.length > 0) stats.revealedHidden++;
      const lki = obj.stack?.sourceLki;
      if (lki && (lki.zone === 'hand' || lki.zone === 'library')) stats.abilitiesFromHidden++;
    }
    views = new Map(VIEWERS.map((v) => [v, viewFor(state, lib, v)]));
    for (const v of VIEWERS) {
      const view = views.get(v)!;
      const json = JSON.stringify(view);
      for (const name of json.match(NAME) ?? []) {
        if (!seen.get(v)!.has(name)) return { seed, step: n, viewer: v, what: name, actions: actions.slice(-12) };
      }
      // No id of a hidden object (a commander prompt to its owner may point at their own library card).
      const ids = new Set(JSON.stringify({ ...view, myPrompt: null }).match(/\bo[0-9a-z]{10}\b/g) ?? []);
      for (const obj of Object.values(state.objects)) {
        if ((obj.zone === 'hand' || obj.zone === 'library') && !oracleSees(obj, v) && ids.has(obj.id)) {
          return { seed, step: n, viewer: v, what: 'id of ' + cardName(state, lib, obj) + ' in ' + obj.zone, actions: actions.slice(-12) };
        }
      }
    }
    // A viewer that is not at the table is a spectator.
    if (JSON.stringify(viewFor(state, lib, -1)) !== JSON.stringify(views.get(null))) {
      return { seed, step: n, viewer: -1, what: 'unseated view differs from the spectator view', actions: actions.slice(-12) };
    }
    // The log is public: it may name only what everyone has been shown.
    for (const ev of state.events.filter((e) => e.seq >= logFrom)) {
      const line = logLine(state, lib, ev, NAMES) ?? '';
      // CR 708.9: which card was face down is told to everyone, once, as it leaves for a hidden zone.
      const told = / shows the card that was face down: (.+)\.$/.exec(line)?.[1];
      if (told !== undefined && down.has(told)) for (const v of VIEWERS) seen.get(v)!.add(told);
      if (NAME.test(line)) stats.namedLogLines++;
      NAME.lastIndex = 0;
      for (const name of line.match(NAME) ?? []) {
        if (!seen.get(null)!.has(name)) return { seed, step: n, viewer: 'log', what: name + ': ' + line, actions: actions.slice(-12) };
      }
    }
    logFrom = state.eventSeq;
    return null;
  };

  let failure = check(0);
  for (let n = 1; n <= STEPS_PER && !failure; n++) {
    learn();
    step();
    expectInvariants(state, lib);
    failure = check(n);
  }
  return failure;
}

describe('no seat sees a hidden card', () => {
  it('holds over ' + SEQUENCES + ' random sequences of ' + STEPS_PER + ' steps', () => {
    const failures: Failure[] = [];
    for (let seed = 1; seed <= SEQUENCES; seed++) {
      const f = runSequence(seed);
      if (f) failures.push(f);
    }
    expect(failures.slice(0, 3)).toEqual([]);
    for (const [what, n] of Object.entries(stats)) expect(n, what).toBeGreaterThan(SEQUENCES / 10);
  }, 120_000);
});
