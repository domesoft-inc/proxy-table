// Zone changes (CR 400-408, 400.7, 111.8, 121, 701.24, 903.9b): tables over the from/to pairs that
// matter, the new-object and last-known-information rules, tokens, commanders, draw and shuffle.
import { beforeEach, describe, expect, it } from 'vitest';
import { recordAnswer } from './agenda.js';
import type { EventOf, GameEvent } from './events.js';
import { printedName } from './library.js';
import type { GameState, MoveRequest, ObjId, Seat, ZoneName } from './state.js';
import { findObject, makeMoveRequest, zoneList } from './state.js';
import { commander, creature, enchantment, expectInvariants, placed, scenario, token, tokenDefOf } from './testing/scenario.js';
import type { Scenario } from './testing/scenario.js';
import { createStackAbility, createToken, draw, moveObject, moveObjects, runTask, shuffleLibrary } from './zones.js';


const bear = creature('Bear', '{1}{G}', 2, 2);
const wolf = creature('Wolf', '{2}{G}', 3, 3);
const boss = commander('Captain', '{2}{W}', 3, 3);
const halo = enchantment('Halo', '{W}');
const soldier = token('Soldier', 1, 1);

function zoneEvents(state: GameState): (GameEvent & { e: EventOf<'zone'> })[] {
  return state.events.filter((ev): ev is GameEvent & { e: EventOf<'zone'> } => ev.e.k === 'zone');
}
const lastZoneEvent = (state: GameState) => zoneEvents(state).at(-1)!;
const nameOf = (sc: Scenario, id: ObjId | null) => (id === null ? null : printedName(sc.state, sc.lib, sc.state.objects[id]!));

/** Puts Bear (owned by seat 0) in the given zone; the stack is reached by a move from hand. */
function bearIn(zone: ZoneName): { sc: Scenario; id: ObjId } {
  const where: Record<string, unknown> = {
    library: { libraries: [[bear, wolf]] },
    hand: { hands: [[bear]] },
    graveyard: { graveyards: [[bear]] },
    battlefield: { battlefield: [[bear]] },
    exile: { exile: [[bear]] },
    command: { command: [[bear]] },
    stack: { hands: [[bear]] },
  };
  const sc = scenario({ players: 3, libraries: [[wolf]], ...(where[zone] as object) });
  let id = sc.find('Bear').id;
  if (zone === 'stack') {
    const r = moveObject(sc.state, sc.lib, makeMoveRequest(id, 'stack', 'cast'));
    if (r.k !== 'moved' || r.obj === null) throw new Error('setup');
    id = r.obj;
  }
  return { sc, id };
}

const PUBLIC = 'public' as const;
// [from, to, visibility of the zone event]: a card is named to a seat only if it could see it at one end.
const PAIRS: [ZoneName, ZoneName, 'public' | Seat[]][] = [
  ['library', 'hand', [0]],
  ['library', 'library', []],
  ['library', 'graveyard', PUBLIC],
  ['library', 'exile', PUBLIC],
  ['library', 'battlefield', PUBLIC],
  ['hand', 'library', [0]],
  ['hand', 'hand', [0]],
  ['hand', 'battlefield', PUBLIC],
  ['hand', 'graveyard', PUBLIC],
  ['hand', 'exile', PUBLIC],
  ['hand', 'stack', PUBLIC],
  ['battlefield', 'graveyard', PUBLIC],
  ['battlefield', 'hand', PUBLIC],
  ['battlefield', 'library', PUBLIC],
  ['battlefield', 'exile', PUBLIC],
  ['battlefield', 'battlefield', PUBLIC],
  ['graveyard', 'hand', PUBLIC],
  ['graveyard', 'library', PUBLIC],
  ['graveyard', 'battlefield', PUBLIC],
  ['graveyard', 'exile', PUBLIC],
  ['exile', 'battlefield', PUBLIC],
  ['exile', 'hand', PUBLIC],
  ['exile', 'exile', PUBLIC],
  ['stack', 'graveyard', PUBLIC],
  ['stack', 'battlefield', PUBLIC],
  ['stack', 'hand', PUBLIC],
  ['stack', 'exile', PUBLIC],
  ['command', 'stack', PUBLIC],
  ['command', 'battlefield', PUBLIC],
];

describe('moveObject: every from/to pair', () => {
  it.each(PAIRS)('%s -> %s makes a new object in the destination (vis %j)', (from, to, vis) => {
    const { sc, id } = bearIn(from);
    const before = sc.state.objects[id]!;
    expect(before.zone).toBe(from);
    const card = before.card!;
    const r = moveObject(sc.state, sc.lib, makeMoveRequest(id, to, 'effect'));
    expect(r.k).toBe('moved');
    if (r.k !== 'moved') return;
    // CR 400.7: a new object with a fresh id and a later timestamp; the old one is gone.
    expect(r.old).toBe(id);
    expect(r.obj).not.toBeNull();
    expect(r.obj).not.toBe(id);
    expect(r.to).toBe(to);
    expect(findObject(sc.state, id)).toBeUndefined();
    const now = sc.state.objects[r.obj!]!;
    expect(now.zone).toBe(to);
    expect(now.timestamp).toBeGreaterThan(before.timestamp);
    expect(zoneList(sc.state, to, 0)).toContain(r.obj);
    expect(sc.state.cards[card]!.obj).toBe(r.obj);
    expect(nameOf(sc, r.obj)).toBe('Bear');
    // One zone event with the last known information (CR 603.10).
    const ev = lastZoneEvent(sc.state);
    expect(ev.e).toMatchObject({ from, to, old: id, new: r.obj, card, seat: 0, cause: 'effect' });
    expect(ev.e.lki).toMatchObject({ id, name: 'Bear', zone: from, owner: 0 });
    expect(ev.vis).toStrictEqual(vis);
    expectInvariants(sc.state, sc.lib);
  });

  it('a card entering the stack carries blank stack data for casting.ts to fill (invariants hold meanwhile)', () => {
    const { sc, id } = bearIn('stack');
    expect(sc.state.objects[id]!.stack).toMatchObject({ kind: 'spell', castFrom: 'hand', complete: false });
    const r = moveObject(sc.state, sc.lib, makeMoveRequest(id, 'graveyard', 'resolve'));
    expect(r.k === 'moved' && sc.state.objects[r.obj!]!.stack).toBeNull();
  });

  it('returns gone for an id that names nothing', () => {
    const { sc, id } = bearIn('hand');
    moveObject(sc.state, sc.lib, makeMoveRequest(id, 'graveyard', 'discard'));
    const events = sc.state.events.length;
    expect(moveObject(sc.state, sc.lib, makeMoveRequest(id, 'exile', 'effect'))).toStrictEqual({ k: 'gone' });
    expect(sc.state.events.length).toBe(events);
  });

  it("puts a card into its owner's hand, library or graveyard, whoever controls it (CR 400.3)", () => {
    const sc = scenario({ battlefield: [[], [placed(bear, { controller: 0 })]] });
    for (const to of ['graveyard', 'hand', 'library'] as const) {
      const sc2 = scenario({ battlefield: [[], [placed(bear, { controller: 0 })]] });
      const r = moveObject(sc2.state, sc2.lib, makeMoveRequest(sc2.id('Bear'), to, 'effect'));
      expect(r.k === 'moved' && zoneList(sc2.state, to, 1).includes(r.obj!)).toBe(true);
      expect(r.k === 'moved' && sc2.state.objects[r.obj!]!.controller).toBe(1);
      expectInvariants(sc2.state, sc2.lib);
    }
    expect(sc.find('Bear').controller).toBe(0);
  });
});

describe('moveObject: what a new object forgets (CR 400.7, 122.2, 110.5, 506.4)', () => {
  it('drops tapped, counters, damage, attachments, face and copy values when a permanent leaves', () => {
    const sc = scenario({
      battlefield: [[placed(bear, { tapped: true, counters: { '+1/+1': 2 }, damage: 1 }), placed(halo, { attachedTo: 'Bear' })]],
    });
    const id = sc.id('Bear');
    sc.state.objects[id]!.face = 'back';
    sc.state.objects[id]!.usedAbilities = [0];
    sc.state.objects[id]!.chosen = { color: 'G' };
    const haloId = sc.id('Halo');
    const r = moveObject(sc.state, sc.lib, makeMoveRequest(id, 'battlefield', 'effect'));
    const now = sc.state.objects[(r as { obj: ObjId }).obj]!;
    expect(now.status).toStrictEqual({ tapped: false, faceDown: false, phasedOut: false });
    expect(now.counters).toStrictEqual({});
    expect(now.damage).toBe(0);
    expect(now.face).toBe('front');
    expect(now.usedAbilities).toStrictEqual([]);
    expect(now.chosen).toStrictEqual({});
    // The Aura falls off (CR 303.4c; sba.ts then puts it into the graveyard, CR 704.5m).
    expect(sc.state.objects[haloId]!.attachedTo).toBeNull();
    expect(sc.state.events.some((ev) => ev.e.k === 'attach' && ev.e.obj === haloId && ev.e.to === null)).toBe(true);
    // The last known information still has the counters and the damage.
    expect(lastZoneEvent(sc.state).e.lki).toMatchObject({ power: 4, toughness: 4, damage: 1, tapped: true, counters: { '+1/+1': 2 } });
    expectInvariants(sc.state, sc.lib);
  });

  it('removes a permanent from combat as it leaves (CR 506.4)', () => {
    const sc = scenario({ battlefield: [[bear, wolf], []] });
    const [b, w] = [sc.id('Bear'), sc.id('Wolf')];
    sc.state.turn.combat = {
      attackers: [{ id: b, target: { player: 1 }, defender: 1, blockedBy: [], blocked: false }, { id: w, target: { player: 1 }, defender: 1, blockedBy: [], blocked: false }],
      blockers: [], attackersDeclared: true, blockersDeclared: false, firstStrikeStep: false, dealtFirstStrike: [],
    };
    moveObject(sc.state, sc.lib, makeMoveRequest(b, 'graveyard', 'destroy'));
    expect(sc.state.turn.combat.attackers.map((a) => a.id)).toStrictEqual([w]);
    expectInvariants(sc.state, sc.lib);
  });

  it('clears a reveal (CR 701.20)', () => {
    const sc = scenario({ hands: [[bear]] });
    sc.find('Bear').revealedTo = [1];
    const r = moveObject(sc.state, sc.lib, makeMoveRequest(sc.id('Bear'), 'library', 'effect'));
    expect(sc.state.objects[(r as { obj: ObjId }).obj]!.revealedTo).toStrictEqual([]);
  });

  it('never gives an id twice, however often a card moves', () => {
    const { sc, id } = bearIn('library');
    const ids = new Set<ObjId>([id]);
    let cur = id;
    const route: ZoneName[] = ['hand', 'library', 'hand', 'battlefield', 'hand', 'library', 'graveyard', 'library', 'exile', 'library'];
    for (const to of route) {
      const r = moveObject(sc.state, sc.lib, makeMoveRequest(cur, to, 'effect'));
      cur = (r as { obj: ObjId }).obj;
      expect(ids.has(cur)).toBe(false);
      ids.add(cur);
    }
    expect(ids.size).toBe(route.length + 1);
    expectInvariants(sc.state, sc.lib);
  });
});

describe('moveObject: entering the battlefield and the library', () => {
  it('sets controller, controlSinceTurn, counters, tapped, face down and attachment from the request', () => {
    const sc = scenario({ players: 3, hands: [[halo]], battlefield: [[], [wolf]], turn: { number: 7 } });
    const wolfId = sc.id('Wolf');
    const r = moveObject(sc.state, sc.lib, makeMoveRequest(sc.id('Halo'), 'battlefield', 'effect', {
      controller: 2, tapped: true, counters: { charge: 2, bogus: 0 }, attachTo: { obj: wolfId }, faceDown: false,
    }));
    const now = sc.state.objects[(r as { obj: ObjId }).obj]!;
    expect(now).toMatchObject({ controller: 2, controlSinceTurn: 7, counters: { charge: 2 }, attachedTo: { obj: wolfId } });
    expect(now.status.tapped).toBe(true);
    expectInvariants(sc.state, sc.lib);
  });

  it('enters under its owner when no controller is given (CR 110.2a)', () => {
    const sc = scenario({ hands: [[], [bear]] });
    const r = moveObject(sc.state, sc.lib, makeMoveRequest(sc.id('Bear'), 'battlefield', 'effect'));
    expect(sc.state.objects[(r as { obj: ObjId }).obj]!.controller).toBe(1);
  });

  it.each<[MoveRequest['pos'], number]>([['top', 3], ['bottom', 0], [0, 3], [1, 2], [2, 1], [3, 0], [99, 0], [-4, 3]])(
    'library position %j puts the card at index %i (top is last)', (pos, index) => {
      const sc = scenario({ libraries: [[wolf, creature('Elk', '{G}', 1, 1), creature('Ox', '{G}', 1, 1)]], hands: [[bear]] });
      const r = moveObject(sc.state, sc.lib, makeMoveRequest(sc.id('Bear'), 'library', 'effect', { pos }));
      expect(zoneList(sc.state, 'library', 0).indexOf((r as { obj: ObjId }).obj)).toBe(index);
    });

  it('puts face down only where objects can be face down (CR 406.3, 708)', () => {
    for (const [to, down] of [['battlefield', true], ['exile', true], ['graveyard', false], ['hand', false]] as const) {
      const sc = scenario({ hands: [[bear]] });
      const r = moveObject(sc.state, sc.lib, makeMoveRequest(sc.id('Bear'), to, 'effect', { faceDown: true }));
      expect(sc.state.objects[(r as { obj: ObjId }).obj]!.status.faceDown).toBe(down);
    }
  });

  it('keeps a face-down move hidden from opponents: its event is for the controller only', () => {
    const sc = scenario({ players: 3, hands: [[bear]] });
    moveObject(sc.state, sc.lib, makeMoveRequest(sc.id('Bear'), 'battlefield', 'effect', { faceDown: true }));
    expect(lastZoneEvent(sc.state).vis).toStrictEqual([0]);
  });
});

describe('moveObjects: simultaneous moves (CR 704.3)', () => {
  it('takes every last known information before anything moves', () => {
    const together = scenario({ battlefield: [[bear, placed(halo, { attachedTo: 'Bear' })]] });
    const [b, h] = [together.id('Bear'), together.id('Halo')];
    const results = moveObjects(together.state, together.lib, [makeMoveRequest(b, 'graveyard', 'sba'), makeMoveRequest(h, 'graveyard', 'sba')]);
    expect(results.map((r) => r.k)).toStrictEqual(['moved', 'moved']);
    const haloEvent = zoneEvents(together.state).find((ev) => ev.e.old === h)!;
    expect(haloEvent.e.lki.attachedTo).toStrictEqual({ obj: b });
    // Moved with the creature, the Aura is not "detached" first.
    expect(together.state.events.some((ev) => ev.e.k === 'attach')).toBe(false);
    expectInvariants(together.state, together.lib);

    const apart = scenario({ battlefield: [[bear, placed(halo, { attachedTo: 'Bear' })]] });
    moveObject(apart.state, apart.lib, makeMoveRequest(apart.id('Bear'), 'graveyard', 'sba'));
    const h2 = apart.id('Halo');
    moveObject(apart.state, apart.lib, makeMoveRequest(h2, 'graveyard', 'sba'));
    expect(zoneEvents(apart.state).find((ev) => ev.e.old === h2)!.e.lki.attachedTo).toBeNull();
  });

  it('returns results in request order, gone for an id already moved', () => {
    const sc = scenario({ battlefield: [[bear, wolf]] });
    const [b, w] = [sc.id('Bear'), sc.id('Wolf')];
    const results = moveObjects(sc.state, sc.lib, [makeMoveRequest(w, 'exile', 'effect'), makeMoveRequest(b, 'hand', 'effect'), makeMoveRequest(w, 'hand', 'effect')]);
    expect(results.map((r) => r.k === 'moved' && r.to)).toStrictEqual(['exile', 'hand', false]);
    expect(results[2]).toStrictEqual({ k: 'gone' });
  });
});

describe('tokens, abilities and players who left cease to exist (CR 111.8, 704.5d, 800.4a)', () => {
  it.each<[ZoneName, boolean]>([['graveyard', false], ['hand', false], ['exile', false], ['library', false], ['battlefield', true]])(
    'a token moved from the battlefield to %s exists afterwards: %s', (to, exists) => {
      const sc = scenario({ battlefield: [[soldier]] });
      const id = sc.id('Soldier');
      const r = moveObject(sc.state, sc.lib, makeMoveRequest(id, to, 'destroy'));
      expect(r.k).toBe('moved');
      expect(r.k === 'moved' && r.obj !== null).toBe(exists);
      const ev = lastZoneEvent(sc.state);
      expect(ev.e).toMatchObject({ from: 'battlefield', to, old: id, card: null });
      // Dies triggers still see it go (CR 603.10).
      expect(ev.e.lki.name).toBe('Soldier');
      expect(ev.vis).toBe('public');
      expect(Object.values(sc.state.objects).filter((o) => o.kind === 'token')).toHaveLength(exists ? 1 : 0);
      expectInvariants(sc.state, sc.lib);
    });

  it('an ability leaving the stack ceases to exist', () => {
    const sc = scenario({ battlefield: [[bear]] });
    const ab = createStackAbility(sc.state, sc.lib, {
      kind: 'triggered', controller: 0, source: sc.id('Bear'), ability: null, abilityIndex: null, text: 'Bear triggers.', confidence: 'none', bindings: {}, sourceLki: null,
    });
    const r = moveObject(sc.state, sc.lib, makeMoveRequest(ab, 'graveyard', 'resolve'));
    expect(r).toStrictEqual({ k: 'moved', old: ab, obj: null, to: 'graveyard' });
    expect(sc.state.zones.stack).toStrictEqual([]);
    expectInvariants(sc.state, sc.lib);
  });

  it("anything owned by a player who left the game ceases to exist, and its card's obj becomes null", () => {
    const sc = scenario({ battlefield: [[], [bear]] });
    sc.state.players[1]!.status = 'left';
    sc.state.players[1]!.lossReason = 'left';
    const card = sc.card('Bear', 1);
    const r = moveObject(sc.state, sc.lib, makeMoveRequest(sc.id('Bear'), 'exile', 'left'));
    expect(r.k === 'moved' && r.obj).toBeNull();
    expect(card.obj).toBeNull();
    expectInvariants(sc.state, sc.lib);
  });
});

/** Runs the move task on top of the agenda, as priority.advance would once every answer is in. */
function runMoveTask(sc: Scenario): void {
  const t = sc.state.agenda.pop();
  if (!t || t.k !== 'move') throw new Error('no move task on top');
  runTask(sc.state, sc.lib, t);
}
function answerCommander(sc: Scenario, move: boolean): void {
  const prompt = sc.state.pending!.prompts[0]!;
  expect(recordAnswer(sc.state, prompt.seat, prompt.id, { k: 'commanderToCommand', move })).toBeNull();
  runMoveTask(sc);
}

describe('the commander zone-change rule (CR 903.9b)', () => {
  let sc: Scenario;
  beforeEach(() => {
    sc = scenario({ battlefield: [[boss]] });
  });

  it.each<[ZoneName, boolean]>([['hand', true], ['library', true], ['graveyard', false], ['exile', false], ['battlefield', false]])(
    'a commander going to %s asks its owner first: %s', (to, asks) => {
      const id = sc.id('Captain');
      const r = moveObject(sc.state, sc.lib, makeMoveRequest(id, to, 'effect'));
      expect(r.k).toBe(asks ? 'deferred' : 'moved');
      if (!asks) return;
      // Still where it was; a prompt and a move task wait.
      expect(sc.state.objects[id]!.zone).toBe('battlefield');
      expect(sc.state.pending!.prompts[0]).toMatchObject({ seat: 0, body: { k: 'commanderToCommand', obj: id, from: 'battlefield', to }, default: { k: 'commanderToCommand', move: true } });
      expect(sc.state.agenda.at(-1)).toMatchObject({ k: 'move', stage: 1, req: { obj: id, to } });
      expectInvariants(sc.state, sc.lib);
    });

  it('yes: it goes to the command zone instead', () => {
    moveObject(sc.state, sc.lib, makeMoveRequest(sc.id('Captain'), 'hand', 'effect'));
    answerCommander(sc, true);
    expect(sc.find('Captain').zone).toBe('command');
    expect(lastZoneEvent(sc.state).e).toMatchObject({ from: 'battlefield', to: 'command', cause: 'commander' });
    expect(sc.state.pending).toBeNull();
    expect(sc.state.agenda).toStrictEqual([]);
    expectInvariants(sc.state, sc.lib);
  });

  it('no: it goes where it was going, without asking again', () => {
    moveObject(sc.state, sc.lib, makeMoveRequest(sc.id('Captain'), 'library', 'effect', { pos: 'bottom' }));
    answerCommander(sc, false);
    expect(sc.find('Captain').zone).toBe('library');
    expect(sc.state.pending).toBeNull();
    expectInvariants(sc.state, sc.lib);
  });

  it('answers at once from autoCommanderToCommand', () => {
    sc.state.players[0]!.stops.autoCommanderToCommand = true;
    const r = moveObject(sc.state, sc.lib, makeMoveRequest(sc.id('Captain'), 'hand', 'effect'));
    expect(r).toMatchObject({ k: 'moved', to: 'command' });
    expect(sc.state.pending).toBeNull();
  });

  it('does not ask when the choice was already made', () => {
    const r = moveObject(sc.state, sc.lib, makeMoveRequest(sc.id('Captain'), 'hand', 'effect', { commanderChoiceMade: true }));
    expect(r).toMatchObject({ k: 'moved', to: 'hand' });
  });

  it('waits beneath prompts already open, then asks when its task runs', () => {
    const other = scenario({ battlefield: [[boss, bear]] });
    // Something else is waiting for seat 1.
    other.state.agenda.push({ k: 'endStep', stage: 0, memo: {} });
    other.state.pending = { order: 'sequential', prompts: [{ id: 'pX', seat: 1, for: null, title: 'thinking', body: { k: 'yesNo', text: '?' }, default: { k: 'yesNo', yes: true }, private: false }], answers: [null] };
    const r = moveObject(other.state, other.lib, makeMoveRequest(other.id('Captain'), 'hand', 'effect'));
    expect(r.k).toBe('deferred');
    expect(other.state.agenda.map((t) => t.k)).toStrictEqual(['move', 'endStep']);
    expectInvariants(other.state, other.lib);
    // The other question is answered and its task runs; then the move task asks.
    other.state.pending = null;
    other.state.agenda.pop();
    runMoveTask(other);
    expect(other.state.pending!.prompts[0]!.body.k).toBe('commanderToCommand');
    answerCommander(other, true);
    expect(other.find('Captain').zone).toBe('command');
    expectInvariants(other.state, other.lib);
  });

  it('a move task whose commander has already gone does nothing', () => {
    const id = sc.id('Captain');
    moveObject(sc.state, sc.lib, makeMoveRequest(id, 'hand', 'effect'));
    // A fix moved it meanwhile (the choice does not apply to exile).
    moveObject(sc.state, sc.lib, makeMoveRequest(id, 'exile', 'fix'));
    const zoneCount = zoneEvents(sc.state).length;
    answerCommander(sc, true);
    expect(sc.find('Captain').zone).toBe('exile');
    expect(zoneEvents(sc.state).length).toBe(zoneCount);
  });
});

describe('draw (CR 121, 704.5b)', () => {
  it('draws one at a time from the top: zone events for the owner, one public draw event', () => {
    const sc = scenario({ players: 3, libraries: [[bear, wolf, halo]] });
    const top2 = zoneList(sc.state, 'library', 0).slice(-2).reverse();
    const ids = draw(sc.state, sc.lib, 0, 2);
    expect(ids.map((id) => nameOf(sc, id))).toStrictEqual(['Bear', 'Wolf']);
    expect(zoneList(sc.state, 'hand', 0)).toStrictEqual(ids);
    const zev = zoneEvents(sc.state);
    expect(zev.map((ev) => ev.e.old)).toStrictEqual(top2);
    expect(zev.every((ev) => JSON.stringify(ev.vis) === '[0]' && ev.e.cause === 'draw')).toBe(true);
    expect(sc.state.events.at(-1)).toMatchObject({ vis: 'public', e: { k: 'draw', seat: 0, n: 2 } });
    expect(sc.state.players[0]!.drewFromEmpty).toBe(false);
    expectInvariants(sc.state, sc.lib);
  });

  it.each([[0, 3, 0], [1, 3, 1], [2, 2, 2], [2, 0, 0]])('with %i cards in library, drawing %i draws %i and flags the empty draw', (have, n, got) => {
    const sc = scenario({ libraries: [[bear, wolf].slice(0, have)] });
    const ids = draw(sc.state, sc.lib, 0, n);
    expect(ids).toHaveLength(got);
    expect(sc.state.players[0]!.drewFromEmpty).toBe(n > have);
    expect(sc.state.events.at(-1)!.e).toStrictEqual({ k: 'draw', seat: 0, n: got });
    expectInvariants(sc.state, sc.lib);
  });

  it('a commander on top pauses the draw for its owner; the rest follow the answer', () => {
    const sc = scenario({ libraries: [[boss, bear, wolf]] });
    const drawn = draw(sc.state, sc.lib, 0, 3);
    expect(drawn).toStrictEqual([]);
    expect(sc.state.pending!.prompts[0]!.body).toMatchObject({ k: 'commanderToCommand', from: 'library', to: 'hand' });
    // Its owner cannot see a library card, so the prompt points at nothing and is private.
    expect(sc.state.pending!.prompts[0]).toMatchObject({ for: null, private: true });
    answerCommander(sc, true);
    expect(sc.find('Captain').zone).toBe('command');
    expect(zoneList(sc.state, 'hand', 0).map((id) => nameOf(sc, id))).toStrictEqual(['Bear', 'Wolf']);
    expect(sc.state.events.at(-1)!.e).toStrictEqual({ k: 'draw', seat: 0, n: 2 });
    expectInvariants(sc.state, sc.lib);
  });

  it('the rest of the draw happens even if the commander has gone meanwhile', () => {
    const sc = scenario({ libraries: [[boss, bear]] });
    draw(sc.state, sc.lib, 0, 2);
    moveObject(sc.state, sc.lib, makeMoveRequest(sc.id('Captain'), 'exile', 'fix'));
    answerCommander(sc, true);
    expect(sc.find('Captain').zone).toBe('exile');
    expect(sc.find('Bear').zone).toBe('hand');
    expect(sc.state.events.at(-1)!.e).toStrictEqual({ k: 'draw', seat: 0, n: 1 });
    expectInvariants(sc.state, sc.lib);
  });

  it('the same seed draws the same ids', () => {
    const run = () => {
      const sc = scenario({ seed: 42, libraries: [[bear, wolf, halo]] });
      return draw(sc.state, sc.lib, 0, 3);
    };
    expect(run()).toStrictEqual(run());
  });
});

describe('shuffleLibrary (CR 701.24)', () => {
  const deck = Array.from({ length: 20 }, (_, i) => creature('Beast ' + i, '{G}', 1, 1));

  it('randomizes with the state generator: the same seed gives the same order', () => {
    const order = (seed: number) => {
      const sc = scenario({ seed, libraries: [deck] });
      shuffleLibrary(sc.state, sc.lib, 0);
      expectInvariants(sc.state, sc.lib);
      return zoneList(sc.state, 'library', 0).map((id) => nameOf(sc, id));
    };
    expect(order(5)).toStrictEqual(order(5));
    expect(order(5)).not.toStrictEqual(order(6));
    expect([...order(5)].sort()).toStrictEqual(deck.map((c) => c.card.name).sort());
  });

  it('gives every card a new id, forgets reveals and emits one public shuffle event', () => {
    const sc = scenario({ libraries: [deck] });
    const before = new Set(zoneList(sc.state, 'library', 0));
    for (const id of before) sc.state.objects[id]!.revealedTo = [0];
    shuffleLibrary(sc.state, sc.lib, 0);
    const after = zoneList(sc.state, 'library', 0);
    expect(after.some((id) => before.has(id))).toBe(false);
    expect(after.every((id) => JSON.stringify(sc.state.objects[id]!.revealedTo) === '[]')).toBe(true);
    for (const id of after) expect(sc.state.cards[sc.state.objects[id]!.card!]!.obj).toBe(id);
    expect(sc.state.events.at(-1)).toMatchObject({ vis: 'public', e: { k: 'shuffle', seat: 0 } });
    expectInvariants(sc.state, sc.lib);
  });
});

describe('createToken (CR 111.1-111.4)', () => {
  it('makes n new tokens owned and controlled by the creator, each with a created event', () => {
    const sc = scenario({ players: 3, turn: { number: 5 } });
    const def = tokenDefOf(soldier);
    const ids = createToken(sc.state, sc.lib, def, 2, { n: 3, tapped: true, attacking: null });
    expect(new Set(ids).size).toBe(3);
    for (const id of ids) {
      expect(sc.state.objects[id]).toMatchObject({ kind: 'token', owner: 2, controller: 2, zone: 'battlefield', controlSinceTurn: 5, status: { tapped: true } });
      expect(sc.state.objects[id]!.tokenDef).toStrictEqual(def);
      expect(sc.state.objects[id]!.tokenDef).not.toBe(def);
    }
    expect(sc.state.events.filter((ev) => ev.e.k === 'created').map((ev) => ev.vis)).toStrictEqual(['public', 'public', 'public']);
    expectInvariants(sc.state, sc.lib);
  });

  it('puts them onto the battlefield attacking during combat (CR 508.4)', () => {
    const sc = scenario({ turn: { step: 'declareBlockers' } });
    sc.state.turn.combat = { attackers: [], blockers: [], attackersDeclared: true, blockersDeclared: true, firstStrikeStep: false, dealtFirstStrike: [] };
    const [id] = createToken(sc.state, sc.lib, tokenDefOf(soldier), 0, { n: 1, tapped: true, attacking: { player: 1 } });
    expect(sc.state.turn.combat.attackers).toStrictEqual([{ id, target: { player: 1 }, defender: 1, blockedBy: [], blocked: false }]);
    expect(sc.state.events.some((ev) => ev.e.k === 'attack')).toBe(false);
    expectInvariants(sc.state, sc.lib);
  });
});

describe('createStackAbility (CR 113.3, 113.7a, 405.1)', () => {
  it('puts an ability on top with its source as it was and a cloned ability', () => {
    const sc = scenario({ battlefield: [[placed(bear, { counters: { '+1/+1': 1 } })]] });
    const ability = sc.lib.defs['0/bear']!.faces[0]!.abilities[0] ?? { kind: 'unread' as const, text: 'x', conf: 'none' as const, span: { line: 0, from: 0, to: 1, text: 'x' } };
    const lower = moveObject(sc.state, sc.lib, makeMoveRequest(sc.id('Bear'), 'battlefield', 'effect'));
    const src = (lower as { obj: ObjId }).obj;
    const first = createStackAbility(sc.state, sc.lib, { kind: 'activated', controller: 0, source: src, ability, abilityIndex: 0, text: 'Do it.', confidence: 'understood', bindings: { n: { n: 2 } }, sourceLki: null });
    const second = createStackAbility(sc.state, sc.lib, { kind: 'manual', controller: 1, source: null, ability: null, abilityIndex: null, text: 'By hand.', confidence: 'none', bindings: {}, sourceLki: null });
    expect(sc.state.zones.stack).toStrictEqual([first, second]);
    const s = sc.state.objects[first]!.stack!;
    expect(s).toMatchObject({ kind: 'activated', source: src, abilityIndex: 0, text: 'Do it.', confidence: 'understood', bindings: { n: { n: 2 } }, complete: false });
    expect(s.sourceLki).toMatchObject({ id: src, name: 'Bear' });
    expect(Object.isFrozen(s.ability)).toBe(false);
    expect(sc.state.objects[second]).toMatchObject({ kind: 'ability', owner: 1, controller: 1, stack: { complete: true, sourceLki: null } });
    expect(sc.state.objects[second]!.timestamp).toBeGreaterThan(sc.state.objects[first]!.timestamp);
    // No event: the caller emits 'activate' or 'trigger'.
    expect(sc.state.events.at(-1)!.e.k).toBe('zone');
    expectInvariants(sc.state, sc.lib);
  });
});
