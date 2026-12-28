// One whole four-player Commander game, scripted, through the public API only (index.ts):
// newGame, apply, viewFor, legalActions, defaultAnswer, waitingOn. The script reads the state
// it is handed back to find ids and to assert; it never edits it. Cards are invented.
//
// Seats: 0 Ash (red), 1 Bog (black), 2 Dawn (white), 3 Elm (green).
import { describe, expect, it } from 'vitest';
import type { Action, Answer, CardLibrary, GameEvent, GameState, ObjId, Prompt, Seat, Step } from './index.js';
import { apply, defaultAnswer, describeEvent, invariants, legalActions, viewFor, waitingOn, zoneList } from './index.js';
import type { CardSpec } from './testing/scenario.js';
import { artifact, basic, commander, creature, findAll, sorcery } from './testing/scenario.js';
import { newTable, triggerByHand } from './testing/table.js';

const filler = (name: string, cost: string, n: number): CardSpec[] => Array.from({ length: n }, (_, i) => creature(name + ' ' + (i + 1), cost, 2, 2));
const lands = (type: Parameters<typeof basic>[0], n: number): CardSpec[] => Array.from({ length: n }, () => basic(type));

const tyrant = commander('Ember Tyrant', '{1}{R}', 8, 8, { keywords: ['trample', 'haste'] });
const idol = artifact('Twin Idol', '{1}', { supertypes: ['legendary'] });
const DECKS: CardSpec[][] = [
  [tyrant, creature('Cinder Hound', '{R}', 2, 2), ...lands('Mountain', 17), ...filler('Slag Imp', '{2}{R}', 21)],
  [
    commander('Bog Regent', '{2}{B}', 3, 3),
    creature('Mire Asp', '{B}', 1, 1, { keywords: ['deathtouch'] }),
    creature('Grave Chanter', '{1}{B}', 1, 1, { abilities: [triggerByHand('Whenever another creature dies, each opponent loses 1 life.', { ev: 'dies', filter: { types: ['creature'], other: true } })] }),
    sorcery('Dark Bargain', '{B}', { text: 'You draw two cards and you lose 2 life.' }),
    ...lands('Swamp', 17), ...filler('Fen Rat', '{2}{B}', 19),
  ],
  [
    commander('Dawn Marshal', '{2}{W}', 3, 3),
    creature('Dawn Squire', '{W}', 2, 1, { keywords: ['firstStrike'] }),
    creature('Sky Courier', '{1}{W}', 2, 2, { keywords: ['flying', 'lifelink'] }),
    ...lands('Plains', 17), ...filler('Chalk Ram', '{2}{W}', 20),
  ],
  [
    commander('Elm Sage', '{2}{G}', 3, 3),
    idol, idol,
    creature('Gate Brute', '{1}{G}', 3, 3, { keywords: ['menace'] }),
    ...lands('Forest', 17), ...filler('Briar Elk', '{2}{G}', 19),
  ],
];
const LAND = ['Mountain', 'Swamp', 'Plains', 'Forest'];

interface Script {
  readonly state: GameState;
  lib: CardLibrary;
  log: string[];
  all: GameEvent[];
  act(seat: Seat, action: Action): GameEvent[];
  refuse(seat: Seat, action: Action): string;
  prompt(seat: Seat): Prompt;
  answer(seat: Seat, answer: Answer): GameEvent[];
  until(done: (s: GameState) => boolean, max?: number): void;
  toMain(seat: Seat, step?: Step): void;
  ids(name: string, zone: Zone, owner?: Seat): ObjId[];
  id(name: string, zone: Zone, owner?: Seat): ObjId;
  inHand(seat: Seat, name: string): ObjId;
  land(seat: Seat): void;
  cast(seat: Seat, name: string, from?: 'hand' | 'command'): void;
  resolve(): void;
  life(): number[];
  battlefield(seat: Seat): string[];
}
type Zone = 'hand' | 'library' | 'battlefield' | 'command' | 'graveyard' | 'stack';

/** The game and the script's hands on it. */
function table(): Script {
  const t = newTable(DECKS, 20261220, { startingPlayer: 0 });
  const { lib } = t;
  const log: string[] = [];
  const all: GameEvent[] = [];
  const names = ['Ash', 'Bog', 'Dawn', 'Elm'];
  const say = (events: readonly GameEvent[]): void => {
    all.push(...events);
    for (const ev of events) {
      const line = ev.vis === 'public' ? describeEvent(t.state, lib, ev, names) : null;
      if (line !== null) log.push(line);
    }
  };
  const g: Script = {
    get state(): GameState { return t.state; },
    lib, log, all,
    act(seat: Seat, action: Action): GameEvent[] {
      const r = apply(t.state, lib, seat, action, t.state.v);
      if (!r.ok) throw new Error('seat ' + seat + ' ' + JSON.stringify(action).slice(0, 200) + ' was refused: ' + r.reason + '\n' + log.slice(-12).join('\n'));
      const bad = invariants(r.state, lib);
      if (bad.length > 0) throw new Error('invariants broken after ' + action.t + ':\n  ' + bad.join('\n  '));
      t.state = r.state;
      say(r.events);
      return r.events;
    },
    refuse(seat: Seat, action: Action): string {
      const r = apply(t.state, lib, seat, action, t.state.v);
      if (r.ok) throw new Error('seat ' + seat + ' ' + action.t + ' was accepted');
      return r.reason;
    },
    /** The prompt a seat may answer now, as its own view shows it. */
    prompt(seat: Seat): Prompt {
      const p = viewFor(t.state, lib, seat).myPrompt;
      if (!p) throw new Error('seat ' + seat + ' has no prompt; waiting on ' + JSON.stringify(waitingOn(t.state)) + '\n' + log.slice(-12).join('\n'));
      return p;
    },
    answer(seat: Seat, answer: Answer): GameEvent[] {
      return g.act(seat, { t: 'answer', prompt: g.prompt(seat).id, answer });
    },
    /** Whoever the game waits for takes their default (pass, or the prompt's default), until done. */
    until(done: (s: GameState) => boolean, max = 400): void {
      for (let i = 0; !done(t.state); i++) {
        const w = waitingOn(t.state)[0];
        if (!w || i >= max) throw new Error('the game did not get there: ' + JSON.stringify({ turn: t.state.turn.number, step: t.state.turn.step, w }) + '\n' + log.slice(-12).join('\n'));
        const a = defaultAnswer(t.state, lib, w.seat);
        if (!a) throw new Error('no default for seat ' + w.seat + ' (' + w.what + ')');
        g.act(w.seat, a);
      }
    },
    /** To the seat's own main phase with priority and an empty stack. */
    toMain(seat: Seat, step: Step = 'main1'): void {
      g.until((s) => s.turn.active === seat && s.turn.step === step && s.turn.priority === seat && s.pending === null && s.zones.stack.length === 0);
    },
    ids(name: string, zone: Zone, owner?: Seat): ObjId[] {
      return findAll(t.state, lib, name, owner === undefined ? { zone } : { zone, owner }).map((o) => o.id);
    },
    id(name: string, zone: Zone, owner?: Seat): ObjId {
      const [first] = g.ids(name, zone, owner);
      if (first === undefined) throw new Error('no ' + name + ' in ' + zone);
      return first;
    },
    /** The card in the seat's hand; when the shuffle did not deal it, the table fetches it with a fix. */
    inHand(seat: Seat, name: string): ObjId {
      if (g.ids(name, 'hand', seat).length === 0) {
        // Look through the library first: a fix cannot move a card its player cannot see.
        g.act(seat, { t: 'fix', op: { op: 'look', seat, n: zoneList(t.state, 'library', seat).length } });
        g.act(seat, { t: 'fix', op: { op: 'move', obj: g.id(name, 'library', seat), to: 'hand', pos: 'top', controller: null, tapped: false } });
      }
      return g.id(name, 'hand', seat);
    },
    land(seat: Seat): void {
      g.act(seat, { t: 'playLand', obj: g.inHand(seat, LAND[seat] as string), face: 'front' });
    },
    /** Casts from hand (or the command zone), paying as proposed; the spell is left on the stack. */
    cast(seat: Seat, name: string, from: 'hand' | 'command' = 'hand'): void {
      const obj = from === 'hand' ? g.inHand(seat, name) : g.id(name, 'command', seat);
      expect(legalActions(t.state, lib, seat).some((h) => h.action.t === 'cast' && h.action.obj === obj), name + ' is offered').toBe(true);
      g.act(seat, { t: 'cast', obj, face: 'front' });
      expect(g.prompt(seat).body.k).toBe('pay');
      g.act(seat, defaultAnswer(t.state, lib, seat) as Action);
      expect(t.state.zones.stack).toHaveLength(1);
    },
    /** Everyone passes in turn until the stack is empty again. */
    resolve(): void {
      g.until((s) => s.zones.stack.length === 0 && s.pending === null);
    },
    life(): number[] { return t.state.players.map((p) => p.life); },
    battlefield(seat: Seat): string[] {
      return viewFor(t.state, lib, null).battlefield.filter((o) => o.controller === seat && !(o.def?.name ?? '').match(/Mountain|Swamp|Plains|Forest/)).map((o) => o.def?.name ?? '?').sort();
    },
  };
  return g;
}

describe('a whole four-player Commander game', () => {
  it('plays from the opening hands to a winner', () => {
    const g = table();

    // --- Mulligans (CR 103.5): Dawn takes the free one, Elm goes down to six. -------------
    expect(waitingOn(g.state)).toStrictEqual([0, 1, 2, 3].map((seat) => ({ seat, what: 'deciding whether to keep their opening hand' })));
    g.answer(0, { k: 'mulligan', keep: true });
    g.answer(1, { k: 'mulligan', keep: true });
    g.answer(2, { k: 'mulligan', keep: false });
    g.answer(3, { k: 'mulligan', keep: false });
    expect(g.prompt(2).body).toMatchObject({ k: 'mulligan', handSize: 7 });
    g.answer(2, { k: 'mulligan', keep: true });
    g.answer(3, { k: 'mulligan', keep: false });
    g.answer(3, { k: 'mulligan', keep: true });
    const bottom = g.prompt(3);
    expect(bottom.body).toMatchObject({ k: 'bottom', n: 1 });
    g.answer(3, bottom.default);
    expect(g.state).toMatchObject({ stage: 'playing', turn: { number: 1, active: 0, step: 'main1', priority: 0 } });
    // Four players: the starting player draws (CR 103.8c).
    expect([0, 1, 2, 3].map((s) => zoneList(g.state, 'hand', s).length)).toStrictEqual([8, 7, 7, 6]);
    // Nobody sees another hand: every other seat's view of it is a count.
    expect(viewFor(g.state, g.lib, 1).players[0]).toMatchObject({ handCount: 8 });
    expect(viewFor(g.state, g.lib, 1).hand).toHaveLength(7);
    expect(viewFor(g.state, g.lib, null).hand).toStrictEqual([]);

    // --- Round 1: lands and one-drops. ------------------------------------------------------
    g.land(0);
    expect(g.refuse(0, { t: 'playLand', obj: g.inHand(0, 'Mountain'), face: 'front' })).toMatch(/land/);
    g.cast(0, 'Cinder Hound');
    // The caster keeps priority with their own spell on top (CR 117.3c).
    expect(g.state.turn.priority).toBe(0);
    g.resolve();
    expect(g.battlefield(0)).toStrictEqual(['Cinder Hound']);

    g.toMain(1);
    g.land(1);
    g.cast(1, 'Mire Asp');
    g.resolve();

    g.toMain(2);
    g.land(2);
    g.cast(2, 'Dawn Squire');
    g.resolve();

    g.toMain(3);
    g.land(3);
    g.cast(3, 'Twin Idol');
    g.resolve();

    // --- Round 2: the commander comes down with haste and walks into a deathtouch blocker. --
    g.toMain(0);
    expect(g.state.turn.number).toBe(5);
    g.land(0);
    g.cast(0, 'Ember Tyrant', 'command');
    g.resolve();
    const tyrant1 = g.id('Ember Tyrant', 'battlefield');
    const tyrantKey = g.state.objects[tyrant1]?.card as string;
    const asp = g.id('Mire Asp', 'battlefield');
    g.act(0, { t: 'pass' });
    expect(g.prompt(0).body.k).toBe('attackers');
    g.answer(0, { k: 'attackers', attacks: [{ id: tyrant1, target: { player: 1 } }] });
    g.until((s) => s.pending !== null);
    expect(g.prompt(1).body).toMatchObject({ k: 'blockers' });
    g.answer(1, { k: 'blockers', blocks: [{ id: asp, attackers: [tyrant1] }] });
    // Trample (CR 702.19b): lethal damage to the blocker, the rest to the player. Ash chooses.
    g.until((s) => s.pending !== null);
    const split = g.prompt(0);
    expect(split.body).toMatchObject({ k: 'assignDamage', total: 8, trample: true, lethal: [1, 0] });
    expect(g.refuse(0, { t: 'answer', prompt: split.id, answer: { k: 'assignDamage', amounts: [0, 8] } })).toMatch(/lethal/);
    g.answer(0, { k: 'assignDamage', amounts: [1, 7] });
    // Deathtouch kills the commander (CR 702.2b, 704.5h); its owner is asked where it goes (CR 903.9a).
    g.until((s) => s.pending !== null);
    expect(g.prompt(0).body).toMatchObject({ k: 'commanderToCommand', from: 'graveyard' });
    g.answer(0, { k: 'commanderToCommand', move: true });
    expect(g.ids('Ember Tyrant', 'command')).toHaveLength(1);
    expect(g.ids('Mire Asp', 'graveyard')).toHaveLength(1);
    expect(g.life()).toStrictEqual([40, 33, 40, 40]);
    expect(viewFor(g.state, g.lib, 2).players[1]?.commanderDamage).toStrictEqual({ [tyrantKey]: 7 });

    g.toMain(1);
    g.land(1);
    g.cast(1, 'Grave Chanter');
    g.resolve();

    g.toMain(2);
    g.land(2);
    g.cast(2, 'Sky Courier');
    g.resolve();

    g.toMain(3);
    g.land(3);
    g.cast(3, 'Gate Brute');
    g.resolve();

    // --- Round 3 -----------------------------------------------------------------------------
    g.toMain(0);
    g.land(0);
    // Three lands; the commander now costs {1}{R} and {2} more (CR 903.8): not yet.
    expect(legalActions(g.state, g.lib, 0).some((h) => h.action.t === 'cast' && h.action.obj === g.id('Ember Tyrant', 'command'))).toBe(false);

    // Bog casts a sorcery the engine cannot read; the table carries it out with fixes.
    g.toMain(1);
    g.land(1);
    g.cast(1, 'Dark Bargain');
    g.until((s) => s.pending !== null);
    expect(g.prompt(1).body).toMatchObject({ k: 'resolveByHand', text: 'You draw two cards and you lose 2 life.' });
    const handBefore = zoneList(g.state, 'hand', 1).length;
    g.act(1, { t: 'fix', op: { op: 'draw', seat: 1, n: 2 } });
    g.act(1, { t: 'fix', op: { op: 'life', seat: 1, set: 31 } });
    g.answer(1, { k: 'resolveByHand', done: true });
    expect(zoneList(g.state, 'hand', 1)).toHaveLength(handBefore + 2);
    expect(g.ids('Dark Bargain', 'graveyard')).toHaveLength(1);
    expect(g.log.some((l) => l.startsWith('Bog fixes'))).toBe(true);

    // Dawn attacks two players at once: first strike into a blocker, a lifelinking flyer over the top.
    g.toMain(2);
    g.land(2);
    const squire = g.id('Dawn Squire', 'battlefield');
    const courier = g.id('Sky Courier', 'battlefield');
    const hound = g.id('Cinder Hound', 'battlefield');
    const brute = g.id('Gate Brute', 'battlefield');
    g.act(2, { t: 'pass' });
    g.answer(2, { k: 'attackers', attacks: [{ id: squire, target: { player: 0 } }, { id: courier, target: { player: 3 } }] });
    g.until((s) => s.pending !== null);
    // Elm's only creature cannot block a flyer (CR 702.9b), so Elm is not asked; Ash is.
    expect(waitingOn(g.state)).toStrictEqual([{ seat: 0, what: 'declaring blockers' }]);
    expect(viewFor(g.state, g.lib, 3).myPrompt).toBeNull();
    expect(g.prompt(0).body).toMatchObject({ k: 'blockers', options: [{ id: hound, canBlock: [squire] }] });
    g.answer(0, { k: 'blockers', blocks: [{ id: hound, attackers: [squire] }] });
    g.toMain(2, 'main2');
    // First strike (CR 510.4): the Hound died before it could deal damage; the Squire lives.
    expect(g.ids('Cinder Hound', 'graveyard')).toHaveLength(1);
    expect(g.ids('Dawn Squire', 'battlefield')).toHaveLength(1);
    // Flying went unblocked; lifelink (CR 702.15b).
    expect(g.life()).toStrictEqual([40, 31, 42, 38]);
    // Grave Chanter's ability, given as data, triggered for the Hound and was carried out by hand.
    expect(g.log.filter((l) => l.includes('Grave Chanter') && l.includes('trigger'))).toHaveLength(1);

    // Elm plays a second copy of a legendary artifact (CR 704.5j) and keeps the new one.
    g.toMain(3);
    g.land(3);
    const oldIdol = g.id('Twin Idol', 'battlefield');
    g.cast(3, 'Twin Idol');
    g.until((s) => s.pending !== null);
    const legend = g.prompt(3);
    expect(legend.body).toMatchObject({ k: 'legend' });
    const newIdol = (legend.body as { objs: ObjId[] }).objs.find((o) => o !== oldIdol) as ObjId;
    g.answer(3, { k: 'legend', keep: newIdol });
    expect(g.ids('Twin Idol', 'battlefield')).toStrictEqual([newIdol]);
    expect(g.ids('Twin Idol', 'graveyard')).toHaveLength(1);

    // --- Round 4: the commander again, for two more. ----------------------------------------
    g.toMain(0);
    g.land(0);
    const inCommand = g.id('Ember Tyrant', 'command');
    // A cast begun and cancelled (CR 734.1) leaves nothing behind but a note in the log.
    const before = g.state;
    g.act(0, { t: 'cast', obj: inCommand, face: 'front' });
    expect(g.prompt(0).body).toMatchObject({ k: 'pay', cost: { mana: [{ kind: 'generic', n: 3 }, { kind: 'color', c: 'R' }] } });
    const cancelled = g.act(0, { t: 'cancel' });
    expect(cancelled.map((e) => e.e.k)).toContain('cancelled');
    expect(g.state.eventSeq).toBeGreaterThan(before.eventSeq);
    expect({ ...g.state, v: 0, events: [], eventSeq: 0, triggerCursor: 0 }).toStrictEqual({ ...before, v: 0, events: [], eventSeq: 0, triggerCursor: 0 });
    g.cast(0, 'Ember Tyrant', 'command');
    g.resolve();
    expect(g.state.players[0]?.pool).toStrictEqual([]);
    expect(viewFor(g.state, g.lib, 0).battlefield.filter((o) => o.controller === 0 && o.tapped)).toHaveLength(4);
    const tyrant2 = g.id('Ember Tyrant', 'battlefield');
    g.act(0, { t: 'pass' });
    g.answer(0, { k: 'attackers', attacks: [{ id: tyrant2, target: { player: 1 } }] });
    g.toMain(0, 'main2');
    expect(g.life()).toStrictEqual([40, 23, 42, 38]);

    g.toMain(1);
    g.land(1);
    g.toMain(2);
    g.land(2);

    // Elm's menace creature (CR 702.111b): one blocker is not enough, two are.
    g.toMain(3);
    g.land(3);
    g.act(3, { t: 'pass' });
    g.answer(3, { k: 'attackers', attacks: [{ id: brute, target: { player: 2 } }] });
    g.until((s) => s.pending !== null);
    const dawnBlock = g.prompt(2);
    expect(g.refuse(2, { t: 'answer', prompt: dawnBlock.id, answer: { k: 'blockers', blocks: [{ id: squire, attackers: [brute] }] } })).toMatch(/menace/);
    g.answer(2, { k: 'blockers', blocks: [{ id: squire, attackers: [brute] }, { id: courier, attackers: [brute] }] });
    g.until((s) => s.pending !== null || s.turn.step === 'main2');
    // The Squire's first strike has hit; Elm now divides the Brute's 3 damage as it likes.
    const divide = g.prompt(3);
    expect(divide.body).toMatchObject({ k: 'assignDamage', total: 3, trample: false });
    const toCourier = (divide.body as { recipients: { obj?: ObjId }[] }).recipients.map((r) => (r.obj === courier ? 3 : 0));
    g.answer(3, { k: 'assignDamage', amounts: toCourier });
    g.toMain(3, 'main2');
    expect(g.ids('Gate Brute', 'graveyard')).toHaveLength(1);
    expect(g.ids('Sky Courier', 'graveyard')).toHaveLength(1);
    expect(g.ids('Dawn Squire', 'battlefield')).toHaveLength(1);
    // The Courier's lifelink still counted: it dealt its damage as it died.
    expect(g.life()).toStrictEqual([40, 23, 44, 38]);

    // --- Round 5: 7 + 8 + 8 commander damage is 23 (CR 704.6c). ----------------------------
    g.toMain(0);
    g.land(0);
    g.act(0, { t: 'pass' });
    g.answer(0, { k: 'attackers', attacks: [{ id: tyrant2, target: { player: 1 } }] });
    g.until((s) => s.players[1]?.status !== 'playing');
    expect(g.state.players[1]).toMatchObject({ status: 'lost', lossReason: 'commanderDamage', life: 15 });
    // Everything Bog owned has left the game (CR 800.4a).
    expect(Object.values(g.state.objects).filter((o) => o.owner === 1)).toStrictEqual([]);
    expect(g.log.filter((l) => l.startsWith('Bog loses the game'))).toHaveLength(1);

    // Elm concedes on Dawn's turn (CR 104.3a); the turn order closes up.
    g.toMain(2);
    g.act(3, { t: 'concede' });
    expect(g.state.players[3]).toMatchObject({ status: 'left', lossReason: 'conceded' });
    expect(g.state.result).toBeNull();
    g.land(2);

    // --- The end: a life total corrected by the table, then lethal trample damage. ----------
    g.toMain(0);
    expect(g.state.turn.number).toBe(19);
    g.act(2, { t: 'fix', op: { op: 'life', seat: 2, set: 8 } });
    g.act(0, { t: 'pass' });
    g.answer(0, { k: 'attackers', attacks: [{ id: tyrant2, target: { player: 2 } }] });
    g.until((s) => s.stage === 'over');
    expect(g.state.result).toStrictEqual({ winners: [0], draw: false });
    expect(g.state.players.map((p) => [p.status, p.lossReason])).toStrictEqual([['playing', null], ['lost', 'commanderDamage'], ['lost', 'life'], ['left', 'conceded']]);
    expect(waitingOn(g.state)).toStrictEqual([]);
    expect(defaultAnswer(g.state, g.lib, 0)).toBeNull();
    expect(g.refuse(0, { t: 'pass' })).toMatch(/over/);
    expect(g.log.at(-1)).toBe('Ash wins the game.');

    // Every seq was used once, in order, through the cancel and all.
    expect(g.all.map((e) => e.seq)).toStrictEqual(g.all.map((_, i) => (g.all[0]?.seq ?? 0) + i));
    expect(g.state.v).toBeGreaterThan(250);
  });
});

