// The rules host inside a room, without sockets: settings, card data and its limits, seats leaving
// the lobby, manual messages, the timers on a manual clock, closing, and that card text never
// reaches a log. The socket-level behaviour is in server.rules.test.ts.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RULES_LIMITS } from '@proxytable/shared';
import { act, drop, peer, sit, spectate } from '../../testkit.js';
import { newGame } from '../testkit.js';
import { rulesCard } from './cards.js';
import { lastView, rulesCards, rulesDeck, rulesGame, rulesRegistry, type RulesMsg } from './testkit.js';

const msgsOf = (got: unknown[]) => got as RulesMsg[];
const errorsOf = (got: unknown[]) => msgsOf(got).flatMap((m) => ((m as { t: string }).t === 'error' ? [(m as unknown as { text: string }).text] : []));

describe('rules room settings', () => {
  it('shows the mode and the timers only in a rules room, and takes the timers only there', () => {
    const manual = newGame();
    manual.join('Ann');
    manual.takeMessages(0);
    expect(manual.viewFor(0).settings).toEqual({ startingLife: 40, autoUntap: true, autoDraw: true, skipFirstDraw: true });
    manual.applyMessage(0, { t: 'settings', absentSeconds: 5 } as never);
    expect(manual.takeMessages(0)).toEqual([{ t: 'error', text: 'Malformed settings.' }]);

    const game = rulesGame();
    game.join('Ann');
    expect(game.viewFor(0).settings).toMatchObject({ mode: 'rules', absentSeconds: 60, turnTimerSeconds: 0 });
    game.applyMessage(0, { t: 'settings', absentSeconds: 0, turnTimerSeconds: 90 } as never);
    expect(game.viewFor(0).settings).toMatchObject({ absentSeconds: 0, turnTimerSeconds: 90 });
    expect(game.viewFor(0).log.at(-1)).toBe('Ann changed the settings: no answers for away players, turn timer 90 s');
    game.applyMessage(0, { t: 'settings', turnTimerSeconds: RULES_LIMITS.maxTimerSeconds + 1 } as never);
    expect(game.takeAllMessages(0).at(-1)).toEqual({ t: 'error', text: 'Malformed settings.' });
  });
});

describe('a player who is out while the others play on', () => {
  function three() {
    const room = rulesRegistry(5).reg.create('OUTS', 'rules')!;
    const people = ['Ann', 'Bob', 'Cam'].map((name) => sit(room, name));
    for (const [s, p] of people.entries()) {
      act(room, p, { t: 'rulesCards', cards: rulesCards('S' + s), reset: true } as never);
      act(room, p, rulesDeck('S' + s));
    }
    const [ann, bob, cam] = people as [(typeof people)[0], (typeof people)[0], (typeof people)[0]];
    act(room, ann, { t: 'start' });
    const does = (p: typeof ann, action: unknown) => act(room, p, { t: 'rules', action, v: lastView(p.got)!.v } as never);
    const pov = (p: typeof ann) => p.of('pov').at(-1);
    return { room, ann, bob, cam, does, pov };
  }

  it('may follow another player, with the hand that player shows; one still in the game may not', () => {
    const { room, ann, bob, cam, does, pov } = three();
    room.pov.share(1, true);
    room.pov.follow(ann, 1);
    expect(pov(ann)).toBeUndefined();
    does(ann, { t: 'concede' });
    room.pov.follow(ann, 1);
    room.pov.follow(cam, 1);
    expect(pov(ann)).toMatchObject({ seat: 1, shared: true });
    expect(pov(ann)!.objects.map((o) => o.id)).toEqual(lastView(bob.got)!.hand.map((c) => c.id));
    expect(pov(cam)).toBeUndefined();
    // The players' pages are told that somebody watches, or they would not say where their mouse is.
    // She has a seat, though, so she is no spectator.
    expect(bob.of('room').at(-1)).toMatchObject({ spectators: 0, watching: 1 });
    spectate(room);
    expect(bob.of('room').at(-1)).toMatchObject({ spectators: 1, watching: 2 });
    room.pov.share(1, false);
    expect(pov(ann)).toMatchObject({ shared: false, objects: [] });
  });

  it('cannot be brought back by an undo, knowing a hand they were shown: their library left with them, which is final', () => {
    const { room, ann, bob, cam, does } = three();
    for (const p of [ann, bob, cam]) does(p, { t: 'answer', prompt: lastView(p.got)!.myPrompt!.id, answer: { k: 'mulligan', keep: true } });
    const active = lastView(ann.got)!.turn.active;
    const loser = (active + 1) % 3;
    const actor = [ann, bob, cam][active]!;
    does(actor, { t: 'fix', op: { op: 'life', seat: loser, set: 0 } });
    expect(room.game.isOut(loser)).toBe(true);
    act(room, actor, { t: 'undo' });
    expect(errorsOf(actor.got).at(-1)).toMatch(/^Nothing to undo/);
    expect(room.game.isOut(loser)).toBe(true);
  });

  it('stops being shown it when they are back in the game', () => {
    const { room, ann, bob, does, pov } = three();
    room.pov.share(1, true);
    does(ann, { t: 'concede' });
    room.pov.follow(ann, 1);
    const isOut = vi.spyOn(room.game, 'isOut').mockReturnValue(false);
    const told = ann.of('pov').length;
    act(room, bob, { t: 'chat', text: 'hello' });
    room.pov.share(1, false);
    room.pov.share(1, true);
    expect(ann.of('pov')).toHaveLength(told);
    isOut.mockRestore();
    expect(pov(ann)).toBeDefined();
  });

  it('is paid for the game like everyone else when it ends', () => {
    const { ann, bob, cam, does } = three();
    does(ann, { t: 'concede' });
    expect(ann.of('gameResult' as never)).toEqual([]);
    does(bob, { t: 'concede' });
    const won = [ann, bob, cam].map((p) => (p.of('gameResult' as never) as unknown as { won: boolean; place: number }[]).map((r) => [r.won, r.place]));
    expect(won).toEqual([[[false, 3]], [[false, 2]], [[true, 1]]]);
  });
});

describe('rules card data', () => {
  it('copies only the known fields of a card', () => {
    const c = rulesCard({ name: 'Owl', typeLine: 'Creature — Bird', text: 'Flying\r\nVigilance', picture: 'data:image/png;base64,AAAA', colors: ['u', 'x'] });
    expect(c).toEqual({ name: 'Owl', text: 'Flying\nVigilance', typeLine: 'Creature — Bird', mainType: '', manaCost: '', colors: ['U'], colorIdentity: [], layout: 'normal', side: 'front', isToken: false, related: [] });
    expect(rulesCard({ name: 'Owl' })).toBeNull();
    expect(rulesCard({ name: ' ', typeLine: 'Land' })).toBeNull();
    expect(rulesCard({ name: 'Owl', typeLine: 'Land', related: ['A', 7] })).toBeNull();
    expect(rulesCard({ name: 'Owl', typeLine: 'Land', named: ['Elder Owl'] })?.named).toEqual(['Elder Owl']);
    expect(rulesCard({ name: 'Owl', typeLine: 'Land', named: 'Elder Owl' })).toBeNull();
  });

  it('holds each seat to its total size across chunks', () => {
    const game = rulesGame();
    game.join('Ann');
    const chunk = (from: number) =>
      Array.from({ length: 50 }, (_, i) => ({ name: 'Big ' + (from + i), typeLine: 'Sorcery', text: 'x'.repeat(RULES_LIMITS.maxCardText - 100) }));
    for (let i = 0; i < 2; i++) game.applyMessage(0, { t: 'rulesCards', cards: chunk(i * 50) } as never);
    expect(game.takeAllMessages(0).filter((m) => m.t === 'error')).toEqual([]);
    game.applyMessage(0, { t: 'rulesCards', cards: chunk(100) } as never);
    game.applyMessage(0, { t: 'rulesCards', cards: chunk(150) } as never);
    expect(game.takeAllMessages(0).filter((m) => m.t === 'error').map((m) => (m as { text: string }).text)).toEqual(
      Array(2).fill('Too much card data: at most 600 cards and 512 KiB per player.'),
    );
    // reset starts over.
    game.applyMessage(0, { t: 'rulesCards', cards: chunk(0), reset: true } as never);
    expect(game.takeAllMessages(0).filter((m) => m.t === 'error')).toEqual([]);
  });

  it('forgets the deck when its card data is reset, and keeps each seat\'s data when a lobby seat leaves', () => {
    const game = rulesGame();
    for (const n of ['Ann', 'Bob', 'Cat']) game.join(n);
    for (let s = 0; s < 3; s++) {
      game.applyMessage(s, { t: 'rulesCards', cards: rulesCards('S' + s), reset: true } as never);
      game.applyMessage(s, rulesDeck('S' + s));
    }
    game.applyMessage(2, { t: 'rulesCards', cards: rulesCards('S2').slice(0, 5), reset: true } as never);
    expect(game.viewFor(0).players.map((p) => p.hasDeck)).toEqual([true, true, false]);
    game.applyMessage(2, rulesDeck('S2'));
    expect(game.takeAllMessages(2).at(-1)).toMatchObject({ t: 'error', text: expect.stringMatching(/^No card data for 35 cards/) });

    expect(game.removeSeat(0)).toBe(true);
    const report = game.standing(0).find((m) => m.t === 'rulesReport');
    expect(report?.t === 'rulesReport' && report.cards.every((c) => c.name.startsWith('S1'))).toBe(true);
    const summary = game.standing(null)[0];
    expect(summary).toMatchObject({ t: 'rulesSummary', seats: [{ seat: 0, name: 'Bob', hasDeck: true, cards: 40 }, { seat: 1, name: 'Cat', hasDeck: false, cards: 0 }] });
  });

  it('takes a deck that lists both faces of a transforming card as cards of their own', () => {
    const game = rulesGame();
    game.join('Ann');
    const cards = rulesCards('S0');
    const front = { ...cards[1]!, name: 'Moonrise Pup', layout: 'transform', transform: 'Moonlit Hound' };
    const back = { ...cards[1]!, name: 'Moonlit Hound', layout: 'transform', side: 'back' as const, manaCost: '' };
    game.applyMessage(0, { t: 'rulesCards', cards: [...cards, front, back], reset: true } as never);
    const deck = rulesDeck('S0');
    const ref = (name: string) => ({ name, set: 'RUL', num: '1' });
    game.applyMessage(0, { ...deck, cards: [...deck.cards, ref('Moonrise Pup'), ref('Moonlit Hound')] });
    expect(errorsOf(game.takeAllMessages(0))).toEqual([]);
    expect(game.viewFor(0).players[0]?.hasDeck).toBe(true);
  });

  it('refuses the manual table\'s messages once a rules game is running', () => {
    const game = rulesGame();
    for (const n of ['Ann', 'Bob']) game.join(n);
    for (let s = 0; s < 2; s++) {
      game.applyMessage(s, { t: 'rulesCards', cards: rulesCards('S' + s), reset: true } as never);
      game.applyMessage(s, rulesDeck('S' + s));
    }
    game.applyMessage(0, { t: 'start' });
    game.takeAllMessages(0);
    for (const m of [{ t: 'draw', n: 1 }, { t: 'passTurn' }, { t: 'rulesCards', cards: [] }, { t: 'deck', cards: [], commanders: [] }, { t: 'rulesOverrides', file: null }]) {
      game.applyMessage(0, m as never);
    }
    expect(game.takeAllMessages(0).map((m) => (m.t === 'error' ? m.text : m.t === 'rulesOverridesResult' ? m.messages[0] : m.t))).toEqual([
      'This room is played with the rules engine: change the table by hand with a fix.',
      'This room is played with the rules engine: change the table by hand with a fix.',
      'Card data can only be sent before the game starts.',
      'Decks can only be changed in the lobby.',
      'The card-reading file can only be set before the game starts.',
    ]);
  });
});

describe('the rules room on a manual clock', () => {
  afterEach(() => vi.restoreAllMocks());

  it('answers for an away seat, at once once it has been away long enough, and only while someone is here', () => {
    const { reg, clock } = rulesRegistry(5);
    const room = reg.create('AWAY', 'rules')!;
    const [ann, bob] = [sit(room, 'Ann'), sit(room, 'Bob')];
    act(room, ann, { t: 'settings', absentSeconds: 10 } as never);
    for (const [s, p] of [ann, bob].entries()) {
      act(room, p, { t: 'rulesCards', cards: rulesCards('S' + s), reset: true } as never);
      act(room, p, rulesDeck('S' + s));
    }
    act(room, ann, { t: 'start' });
    // The first seat asked goes away; the other stays and keeps passing.
    const away = lastView(ann.got)!.waiting[0]!.seat;
    const [gone, here] = away === 0 ? [ann, bob] : [bob, ann];
    const v0 = lastView(here.got)!.v;
    drop(room, gone);
    clock.advance(9_999);
    expect(lastView(here.got)!.v).toBe(v0);
    // Ten seconds on, the game answers for the away seat whenever it waits on it.
    clock.advance(1);
    let answered = lastView(here.got)!.v - v0;
    expect(answered).toBeGreaterThan(0);
    for (let i = 0; i < 40; i++) {
      const view = lastView(here.got)!;
      if (view.waiting[0]?.seat !== 1 - away) break;
      const action = view.myPrompt ? { t: 'answer', prompt: view.myPrompt.id, answer: view.myPrompt.default } : { t: 'pass' };
      act(room, here, { t: 'rules', action, v: view.v } as never);
      clock.advance(0);
    }
    answered = room.game.viewFor(1 - away).log.filter((l) => l.startsWith(['Ann', 'Bob'][away] + ' is away: the game gave their default answer')).length;
    expect(answered).toBeGreaterThan(3);

    // Nobody here: nothing is answered for anyone.
    drop(room, here);
    const view = lastView(here.got)!;
    const v1 = view.v;
    clock.advance(60 * 60_000);
    expect(lastView(room.game.standing(0))!.v).toBe(v1);
    expect(clock.pending).toBe(0); // no countdown is left waiting either
  });

  /** Ann and Bob in a started rules game with these timers; `waited` is the one the game asks first. */
  function timed(settings: Record<string, number>) {
    const { reg, clock } = rulesRegistry(5);
    const room = reg.create('TIME', 'rules')!;
    const [ann, bob] = [sit(room, 'Ann'), sit(room, 'Bob')];
    act(room, ann, { t: 'settings', ...settings } as never);
    for (const [s, p] of [ann, bob].entries()) {
      act(room, p, { t: 'rulesCards', cards: rulesCards('S' + s), reset: true } as never);
      act(room, p, rulesDeck('S' + s));
    }
    act(room, ann, { t: 'start' });
    const seat = lastView(ann.got)!.waiting[0]!.seat;
    const [waited, other] = seat === 0 ? [ann, bob] : [bob, ann];
    const names = seat === 0 ? ['Ann', 'Bob'] : ['Bob', 'Ann'];
    const v = () => lastView(room.game.standing(0))!.v;
    return { clock, room, waited, other, names, v };
  }

  it('stops the turn timer while nobody is connected, and goes on from where it was', () => {
    const { clock, room, waited, other, names, v } = timed({ turnTimerSeconds: 60, absentSeconds: 0 });
    const v0 = v();
    clock.advance(20_000);
    drop(room, waited);
    drop(room, other);
    clock.advance(50_000);
    // The first one back is not made to watch the other, who is still reconnecting, be answered for.
    const back = sit(room, names[1]!, other.seatKey);
    clock.advance(0);
    expect(v()).toBe(v0);
    clock.advance(39_999);
    expect(v()).toBe(v0);
    clock.advance(1);
    expect(v()).toBeGreaterThan(v0);
    expect(back.view().log.filter((l) => /the game gave their default answer/.test(l))).toHaveLength(1);
  });

  it('does not count the time nobody was connected as a player being away', () => {
    const { clock, room, waited, other, names, v } = timed({ absentSeconds: 30 });
    const v0 = v();
    drop(room, waited);
    clock.advance(10_000);
    drop(room, other);
    clock.advance(50_000);
    const back = sit(room, names[1]!, other.seatKey);
    clock.advance(19_999);
    expect(v()).toBe(v0);
    expect(back.view().log.some((l) => l.includes('is away'))).toBe(false);
    clock.advance(1);
    expect(v()).toBeGreaterThan(v0);
    expect(back.view().log.some((l) => l.startsWith(names[0] + ' is away: the game gave their default answer'))).toBe(true);
  });

  it('drops the card data, the library and the game when the room closes', () => {
    const { reg } = rulesRegistry(5);
    const room = reg.create('SHUT', 'rules')!;
    const [ann, bob] = [sit(room, 'Ann'), sit(room, 'Bob')];
    for (const [s, p] of [ann, bob].entries()) {
      act(room, p, { t: 'rulesCards', cards: rulesCards('S' + s), reset: true } as never);
      act(room, p, rulesDeck('S' + s));
    }
    act(room, ann, { t: 'start' });
    const host = (room.game as unknown as { g: { rules: { game: unknown; seats: unknown[] } } }).g.rules;
    expect(host.game).not.toBeNull();
    reg.discard(room);
    expect(host.game).toBeNull();
    expect(host.seats).toEqual([]);
  });

  it('never puts card text in a log line or on the console', () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((k) => vi.spyOn(console, k));
    const { reg } = rulesRegistry(9);
    const room = reg.create('QUIET', 'rules') ?? reg.create('QUIE', 'rules')!;
    const [ann, bob] = [sit(room, 'Ann'), sit(room, 'Bob')];
    for (const [s, p] of [ann, bob].entries()) {
      act(room, p, { t: 'rulesCards', cards: rulesCards('S' + s), reset: true } as never);
      act(room, p, rulesDeck('S' + s));
    }
    act(room, ann, { t: 'rulesOverrides', file: { version: 1, cards: { S0U000: { lines: { '1': { as: 'Zorble harder.' } } } } } });
    act(room, ann, { t: 'start' });
    for (let i = 0; i < 120; i++) {
      const view = lastView(ann.got)!;
      const seat = view.waiting[0]?.seat ?? 0;
      const p = [ann, bob][seat]!;
      const own = lastView(p.got)!;
      const action = own.myPrompt ? { t: 'answer', prompt: own.myPrompt.id, answer: own.myPrompt.default } : { t: 'pass' };
      act(room, p, { t: 'rules', action, v: own.v } as never);
    }
    const log = room.game.viewFor(0).log.join('\n');
    expect(log).not.toMatch(/Zorble|Trample|Flying|Vigilance/);
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
    expect(errorsOf(ann.got)).toEqual([]);
  });
});

describe('a finished rules game in its room', () => {
  /** Ann and Bob in a started rules game. */
  function started() {
    const { reg, clock } = rulesRegistry(5);
    const room = reg.create('OVER', 'rules')!;
    const [ann, bob] = [sit(room, 'Ann'), sit(room, 'Bob')];
    for (const [s, p] of [ann, bob].entries()) {
      act(room, p, { t: 'rulesCards', cards: rulesCards('S' + s), reset: true } as never);
      act(room, p, rulesDeck('S' + s));
    }
    act(room, ann, { t: 'start' });
    const end = () => act(room, ann, { t: 'rules', action: { t: 'fix', op: { op: 'endGame', winners: [0] } }, v: lastView(ann.got)!.v } as never);
    return { reg, clock, room, ann, bob, end };
  }

  it('starts and ends a game without crypto.randomUUID, which a page served over plain http does not have', () => {
    // The demo runs this host in the page (client demo/localRulesRoom.ts); only the server's room makes ids.
    const uuid = vi.spyOn(globalThis.crypto, 'randomUUID').mockImplementation(() => {
      throw new TypeError('crypto.randomUUID is not a function');
    });
    try {
      const game = rulesGame();
      for (const [s, name] of ['Ann', 'Bob'].entries()) {
        game.join(name);
        game.applyMessage(s, { t: 'rulesCards', cards: rulesCards('S' + s), reset: true } as never);
        game.applyMessage(s, rulesDeck('S' + s));
      }
      game.applyMessage(0, { t: 'start' });
      const view = lastView(game.standing(0));
      expect(view).not.toBeNull();
      expect(errorsOf(game.takeAllMessages(0))).toEqual([]);
      game.applyMessage(0, { t: 'rules', action: { t: 'fix', op: { op: 'endGame', winners: [1] } }, v: view!.v } as never);
      expect(game.over).toBe(true);
      expect(lastView(game.standing(0))!.result).toEqual({ winners: [1], draw: false });
    } finally {
      uuid.mockRestore();
    }
  });

  it('is unlisted at once, listed again when the verdict is undone, and discarded when the last player goes', () => {
    const { reg, room, ann, bob, end } = started();
    expect(room.phase).toBe('playing');
    end();
    expect(room.phase).toBe('over');
    expect(reg.list()).toEqual([]);
    expect(reg.get('OVER')).toBe(room); // both are still looking at the result
    act(room, ann, { t: 'undo' });
    expect(room.phase).toBe('playing');
    expect(reg.list().map((r) => r.id)).toEqual(['OVER']);
    end();
    drop(room, bob);
    reg.release(room);
    expect(reg.get('OVER')).toBe(room);
    drop(room, ann);
    reg.release(room);
    expect(reg.size).toBe(0);
  });

  it('tells whoever comes back that the ending was taken back while they were gone, and says nothing before there was one', () => {
    const { room, ann, end } = started();
    const watcher = peer();
    room.tellTable(watcher);
    expect(watcher.got).toEqual([]);
    end();
    room.tellTable(watcher);
    expect(watcher.of('tableReceipts').at(-1)!.rows).toHaveLength(2);
    act(room, ann, { t: 'undo' });
    room.tellTable(watcher);
    expect(watcher.of('tableReceipts').at(-1)).toEqual({ t: 'tableReceipts', gameId: '', rows: [] });
  });

  it('is kept for a player who was away at the end, for as long as any game, and no longer', () => {
    const { reg, clock, room, ann, bob } = started();
    drop(room, bob);
    reg.release(room);
    // Ann leaves, which concedes: Bob has won and does not know it.
    room.game.leaveForGood(0);
    room.broadcast();
    room.markLeft(0);
    drop(room, ann);
    reg.release(room);
    expect(room.game.over).toBe(true);
    expect(reg.get('OVER')).toBe(room);
    clock.advance(30 * 60_000 - 1);
    expect(reg.get('OVER')).toBe(room);
    clock.advance(1);
    expect(reg.size).toBe(0);
    expect(clock.pending).toBe(0);
  });

  it('goes once the player who was away at the end has been told and is gone again', () => {
    const { reg, room, ann, bob } = started();
    drop(room, bob);
    reg.release(room);
    room.game.leaveForGood(0);
    room.broadcast();
    room.markLeft(0);
    drop(room, ann);
    reg.release(room);
    const back = sit(room, 'Bob', bob.seatKey);
    reg.activate(room);
    room.sendResult(1, back);
    expect(back.of('gameResult' as never)).toEqual([expect.objectContaining({ won: true })]);
    drop(room, back);
    reg.release(room);
    expect(reg.size).toBe(0);
  });

  it('counts the game again when its ending is undone and it ends another way', () => {
    const { room, ann, bob, end } = started();
    const results = (p: typeof ann) => p.of('gameResult' as never) as unknown as { gameId: string; won: boolean; supersedes?: string }[];
    end();
    expect([results(ann), results(bob)].map((r) => r.map((x) => x.won))).toEqual([[true], [false]]);
    const first = results(ann)[0]!.gameId;
    act(room, ann, { t: 'undo' });
    // Nobody is told the result that was taken back, not even on coming back.
    const late = peer();
    room.attach(0, late);
    room.sendResult(0, late);
    expect(late.of('gameResult' as never)).toEqual([]);
    room.attach(0, ann);
    // The game goes on, and this time Bob wins it.
    act(room, bob, { t: 'rules', action: { t: 'fix', op: { op: 'endGame', winners: [1] } }, v: lastView(bob.got)!.v } as never);
    expect([results(ann), results(bob)].map((r) => r.map((x) => x.won))).toEqual([[true, false], [false, true]]);
    // A new game as far as anyone's profile goes, which names the one it replaces.
    for (const p of [ann, bob]) expect(results(p)[1]).toMatchObject({ gameId: expect.not.stringMatching(first), supersedes: first });
    expect(results(ann)[0]).not.toHaveProperty('supersedes');
    // Whoever comes back now is told the real ending.
    const back = peer();
    room.attach(1, back);
    room.sendResult(1, back);
    expect(back.of('gameResult' as never)).toEqual([expect.objectContaining({ won: true, supersedes: first })]);
  });

  it('says so to a player who set their own life to 0, and to nobody else', () => {
    const { room, ann, bob } = started();
    const say = (p: typeof ann, action: object) => act(room, p, { t: 'rules', action, v: lastView(p.got)!.v } as never);
    for (const p of [ann, bob]) say(p, { t: 'answer', prompt: lastView(p.got)!.myPrompt!.id, answer: { k: 'mulligan', keep: true } });
    say(ann, { t: 'fix', op: { op: 'life', seat: 0, set: 0 } });
    const table = (p: typeof ann) => (p.of('gameResult' as never) as unknown as { won: boolean; table: { byHand?: true }[] }[]).map((r) => [r.won, r.table.map((x) => x.byHand ?? false)]);
    expect([table(ann), table(bob)]).toEqual([[[false, [true, false]]], [[true, [true, false]]]]);
  });

  it('does not take a person without a profile for a computer player', () => {
    const { room, ann, bob } = started();
    const say = (p: typeof ann, action: object) => act(room, p, { t: 'rules', action, v: lastView(p.got)!.v } as never);
    for (const p of [ann, bob]) say(p, { t: 'answer', prompt: lastView(p.got)!.myPrompt!.id, answer: { k: 'mulligan', keep: true } });
    // Done to a person, who sees it and can put it right: no reason to take the win away.
    say(ann, { t: 'fix', op: { op: 'life', seat: 1, set: 0 } });
    expect(ann.of('gameResult' as never)).toMatchObject([{ won: true, table: [expect.not.objectContaining({ byHand: true }), expect.not.objectContaining({ byHand: true })] }]);
  });

  it('replaces the result when a fix changes the verdict of a game that stays over', () => {
    const { room, ann, bob, end } = started();
    const results = (p: typeof ann) => p.of('gameResult' as never) as unknown as { gameId: string; won: boolean; supersedes?: string }[];
    end();
    expect(room.result).toBe('settled');
    const first = results(ann)[0]!.gameId;
    act(room, bob, { t: 'rules', action: { t: 'fix', op: { op: 'endGame', winners: [1] } }, v: lastView(bob.got)!.v } as never);
    expect(room.phase).toBe('over');
    expect([results(ann), results(bob)].map((r) => r.map((x) => x.won))).toEqual([[true, false], [false, true]]);
    for (const p of [ann, bob]) expect(results(p)[1]).toMatchObject({ gameId: expect.not.stringMatching(first), supersedes: first });
    expect(room.result).toBe('settled');
  });

  it('names every earlier ending when the game is corrected more than once, for a player who saw only the first', () => {
    const { room, ann, bob, end } = started();
    const results = (p: { of: typeof ann.of }) => p.of('gameResult' as never) as unknown as { gameId: string; supersedes?: string; replaces?: string[] }[];
    end();
    const first = results(bob)[0]!.gameId;
    expect(results(bob)[0]).not.toHaveProperty('replaces');
    // Bob has been told the first ending, and is away for both corrections.
    drop(room, bob);
    act(room, ann, { t: 'undo' });
    act(room, ann, { t: 'rules', action: { t: 'fix', op: { op: 'endGame', winners: [1] } }, v: lastView(ann.got)!.v } as never);
    const second = results(ann)[1]!.gameId;
    expect(results(ann)[1]).toMatchObject({ supersedes: first, replaces: [first] });
    act(room, ann, { t: 'undo' });
    end();
    const third = results(ann)[2]!;
    expect(new Set([first, second, third.gameId]).size).toBe(3);
    expect(third).toMatchObject({ supersedes: second, replaces: [first, second] });
    const back = peer();
    room.attach(1, back);
    room.sendResult(1, back);
    expect(results(back)).toEqual([expect.objectContaining({ gameId: third.gameId, supersedes: second, replaces: [first, second] })]);
  });

  it('holds the result as one state: none, owed while a seat has not been sent it, settled, and none again when the ending is taken back', () => {
    const { room, ann, bob, end } = started();
    expect(room.result).toBe('none');
    // Bob is away at the end: Ann has hers, he is owed his.
    drop(room, bob);
    end();
    expect(room.result).toBe('owed');
    // A connection that cannot be sent to settles nothing.
    const closing = Object.assign(peer(), { send: () => false });
    room.attach(1, closing);
    room.sendResult(1, closing);
    expect(room.result).toBe('owed');
    const back = peer();
    room.attach(1, back);
    room.sendResult(1, back);
    expect(room.result).toBe('settled');
    // Settled stays settled, and whoever comes back is told again.
    const again = peer();
    room.attach(1, again);
    room.sendResult(1, again);
    expect(again.of('gameResult' as never)).toHaveLength(1);
    expect(room.result).toBe('settled');
    act(room, ann, { t: 'undo' });
    expect(room.result).toBe('none');
    end();
    expect(room.result).toBe('settled');
  });

  it('still owes a player the result that could not be sent on a closing connection', () => {
    const { reg, room, ann, bob, end } = started();
    // Bob's connection is on its way out: nothing can be sent on it, and the room has not heard yet.
    const closing = Object.assign(peer(), { send: () => false });
    room.attach(1, closing);
    end();
    drop(room, closing);
    reg.release(room);
    drop(room, ann);
    reg.release(room);
    // Nobody is connected, and the room is kept for Bob all the same.
    expect(reg.get('OVER')).toBe(room);
    const back = sit(room, 'Bob', bob.seatKey);
    reg.activate(room);
    room.sendResult(1, back);
    expect(back.of('gameResult' as never)).toEqual([expect.objectContaining({ won: false })]);
    drop(room, back);
    reg.release(room);
    expect(reg.size).toBe(0);
  });

  it('tells each player the whole table and how long the game took', () => {
    const { clock, ann, bob, end } = started();
    clock.advance(95_000);
    end();
    const rows = [
      { name: 'Ann', deck: 'S0K000', life: 40, won: true },
      { name: 'Bob', deck: 'S1K000', life: 40, won: false },
    ];
    for (const [s, p] of [ann, bob].entries()) {
      expect(p.of('gameResult' as never)).toEqual([expect.objectContaining({ seconds: 95, table: rows.map((r, i) => ({ ...r, byHand: true, you: i === s })) })]);
    }
  });
});
