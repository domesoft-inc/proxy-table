// The rules controller against a stand-in room: what it sends, and what it does with each message of
// the protocol (views, events, refusals, undo), including kinds of events it does not know.
import type { GameEvent } from '@proxytable/rules';
import { describe, expect, it } from 'vitest';
import type { Card } from '@proxytable/shared';
import { fakeRules, fakeRulesLink, flush, obj, prompt, rulesPlayer, seatView } from '../../testing/rulesKit.js';
import { FLASH_MS, RulesController } from './controller.js';

const STOPS = { own: [], opponents: [], onOpponentStack: true, whenAttacked: true, skipWhenNothingToDo: false, autoCommanderToCommand: false, passUntil: null };
const ev = (seq: number, e: object): GameEvent => ({ seq, vis: { k: 'public' }, e }) as unknown as GameEvent;

describe('the rules controller', () => {
  it('sends actions with the version of the view they were chosen on', () => {
    const f = fakeRules(seatView({ v: 12 }));
    f.controller.act({ t: 'pass' });
    expect(f.sent).toEqual([{ t: 'rules', action: { t: 'pass' }, v: 12 }]);
  });

  it('labels the big button with what it will do: Pass, the default answer, or Cancel', () => {
    expect(fakeRules(seatView()).controller.primaryAction()?.label).toBe('Pass');
    expect(fakeRules(seatView({ myPrompt: prompt({ k: 'yesNo', text: 'Draw?' }, { k: 'yesNo', yes: false }) })).controller.primaryAction()?.label).toBe('No');
    const unpayable = prompt({ k: 'pay', cost: { parts: [] }, plan: null }, { k: 'pay', plan: null });
    expect(fakeRules(seatView({ myPrompt: unpayable })).controller.primaryAction()).toEqual({ action: { t: 'cancel' }, label: 'Cancel' });
    expect(fakeRules(seatView({ myActions: [] })).controller.primaryAction()).toBeNull();
  });

  it('shows a refusal and sends its fix with "Do it anyway"', () => {
    const f = fakeRules(seatView({ v: 4 }));
    const fix = { t: 'fix' as const, op: { op: 'move' as const, obj: 'h1', to: 'battlefield' as const, pos: 'top' as const, controller: 0, tapped: false } };
    f.controller.act({ t: 'playLand', obj: 'h1', face: 'front' }, { x: 10, y: 20 });
    f.receive({ t: 'rulesRefused', reason: 'You have already played a land this turn.', v: 4, fix });
    expect(f.controller.refusal).toEqual({ reason: 'You have already played a land this turn.', fix, stale: false, anchor: { x: 10, y: 20 } });
    f.controller.doItAnyway();
    expect(f.sent.at(-1)).toEqual({ t: 'rules', action: fix, v: 4 });
    expect(f.controller.refusal).toBeNull();
  });

  it('takes the view in a stale refusal and says the table changed', () => {
    const f = fakeRules(seatView({ v: 4 }));
    f.controller.act({ t: 'pass' });
    const fresh = seatView({ v: 6, players: [rulesPlayer(0, { life: 12 }), rulesPlayer(1)] });
    f.receive({ t: 'rulesRefused', reason: 'The game moved on.', v: 6, stale: true, view: fresh });
    expect(f.controller.view).toBe(fresh);
    expect(f.controller.refusal).toMatchObject({ stale: true, fix: null });
    // A new view does not clear the stale notice by itself; the player dismisses it.
    f.controller.dismissRefusal();
    expect(f.controller.refusal).toBeNull();
  });

  it('offers for a card exactly what the engine offers: which face may be cast is the engine\'s call (CR 712.8)', () => {
    const hand = [obj('h1', 'Moonrise Pup', { zone: 'hand' }), obj('h2', 'River Door', { zone: 'hand' })];
    const myActions = [
      { action: { t: 'cast' as const, obj: 'h1', face: 'front' as const }, obj: 'h1', label: 'Cast' },
      { action: { t: 'cast' as const, obj: 'h2', face: 'front' as const }, obj: 'h2', label: 'Cast' },
      { action: { t: 'playLand' as const, obj: 'h2', face: 'back' as const }, obj: 'h2', label: 'Play' },
      { action: { t: 'pass' as const }, obj: null, label: 'Pass' },
    ];
    const f = fakeRulesLink(seatView({ hand, myActions }));
    const layouts: Record<string, string> = { 'Moonrise Pup': 'transform', 'River Door': 'modal_dfc' };
    const c = new RulesController(f.link, { card: (name) => ({ layout: layouts[name] }) as Card });
    expect(c.hintsFor('h1').map((h) => h.action)).toEqual([{ t: 'cast', obj: 'h1', face: 'front' }]);
    expect(c.hintsFor('h2').map((h) => h.action)).toEqual([{ t: 'cast', obj: 'h2', face: 'front' }, { t: 'playLand', obj: 'h2', face: 'back' }]);
  });

  it('plays a sound for a creature dying or exiled and for an instant or sorcery cast', () => {
    const f = fakeRules(seatView());
    const played: string[][] = [];
    f.controller.onSound = (s) => played.push(s);
    const zone = (from: string, to: string, types: string[]) => ({ k: 'zone', from, to, old: 'x', new: 'y', card: null, seat: 1, cause: 'destroy', lki: { types }, batch: 1 });
    f.receive({
      t: 'rulesEvents',
      events: [ev(1, zone('battlefield', 'graveyard', ['creature'])), ev(2, zone('battlefield', 'exile', ['artifact'])), ev(3, zone('hand', 'stack', ['instant'])), ev(4, zone('hand', 'stack', ['creature'])), ev(5, zone('library', 'hand', []))],
      lines: [],
    });
    expect(played).toEqual([['destroyed'], ['exiled'], ['instant']]);
  });

  it('believes the server about undo when the view says', () => {
    const f = fakeRules(seatView({ v: 4 }));
    // Someone else acted, but the server says this seat may undo (it passed and that resolved a spell).
    f.receive({ t: 'rulesView', view: seatView({ v: 5 }), v: 5, undo: true });
    expect(f.controller.undoable).toBe(true);
    // Its own action, but the server says no (it showed a card).
    f.controller.act({ t: 'pass' });
    f.receive({ t: 'rulesView', view: seatView({ v: 6 }), v: 6, undo: false });
    expect(f.controller.undoable).toBe(false);
  });

  it('offers undo after its own action, not after a draw or someone else\'s action, and resets after rulesUndone', () => {
    const f = fakeRules(seatView({ v: 4 }));
    f.controller.act({ t: 'fix', op: { op: 'life', seat: 0, set: 30 } });
    f.receive({ t: 'rulesEvents', events: [ev(10, { k: 'life', seat: 0, from: 40, to: 30 })], lines: [] });
    f.receive({ t: 'rulesView', view: seatView({ v: 5 }), v: 5 });
    expect(f.controller.undoable).toBe(true);
    f.controller.undo();
    expect(f.sent.at(-1)).toEqual({ t: 'undo' });
    f.receive({ t: 'rulesUndone', seat: 0, v: 4 });
    expect([f.controller.undoable, f.controller.lastSeq]).toEqual([false, -1]);

    f.receive({ t: 'rulesView', view: seatView({ v: 4 }), v: 4 });
    f.controller.act({ t: 'pass' });
    f.receive({ t: 'rulesEvents', events: [ev(10, { k: 'draw', seat: 0, n: 1 })], lines: [] });
    f.receive({ t: 'rulesView', view: seatView({ v: 5 }), v: 5 });
    expect(f.controller.undoable).toBe(false);

    f.receive({ t: 'rulesView', view: seatView({ v: 6 }), v: 6 });
    expect(f.controller.undoable).toBe(false);
  });

  it('counts commander tax from casts and takes a cancelled cast back', () => {
    const f = fakeRules(seatView({ command: [obj('c0', 'Captain Ilsa Vane', { zone: 'command', card: '0/captain ilsa vane' })] }));
    f.receive({ t: 'rulesEvents', events: [ev(1, { k: 'zone', from: 'command', to: 'stack', old: 'c0', new: 's1', card: '0/captain ilsa vane', seat: 0 })], lines: [] });
    expect(f.controller.tax.get('0/captain ilsa vane')).toBe(2);
    f.receive({ t: 'rulesEvents', events: [ev(2, { k: 'cancelled', seat: 0, obj: 's1' })], lines: [] });
    expect(f.controller.tax.get('0/captain ilsa vane')).toBe(0);
  });

  it('takes commander tax from the view when the engine sends it, over its own count', () => {
    const cmd = [obj('c0', 'Captain Ilsa Vane', { zone: 'command', card: '0/captain ilsa vane' })];
    const f = fakeRules(seatView({ command: cmd }));
    f.receive({ t: 'rulesEvents', events: [ev(1, { k: 'zone', from: 'command', to: 'stack', old: 'c0', new: 's1', card: '0/captain ilsa vane', seat: 0 })], lines: [] });
    expect(f.controller.tax.get('0/captain ilsa vane')).toBe(2);
    const players = [{ ...rulesPlayer(0), commanderTax: { '0/captain ilsa vane': 4 } }, rulesPlayer(1)];
    f.receive({ t: 'rulesView', view: seatView({ v: 6, command: cmd, players: players as never }), v: 6 });
    expect(f.controller.tax.get('0/captain ilsa vane')).toBe(4);
  });

  it('lets a coin flip, or any event kind it does not know, pass without a sound', () => {
    const f = fakeRules(seatView());
    const heard: unknown[] = [];
    f.controller.onSound = (s) => heard.push(s);
    f.receive({ t: 'rulesEvents', events: [ev(1, { k: 'coin', seat: 0, won: true } as never)], lines: ['Ann wins the flip.'] });
    expect(heard).toEqual([]);
    expect(f.controller.lastSeq).toBe(1);
  });

  it('flashes what an event touched, for a while, also for kinds it does not know', () => {
    const f = fakeRules(seatView());
    f.receive({ t: 'rulesEvents', events: [ev(1, { k: 'somethingNew', obj: 'a1', target: { player: 1 } })], lines: ['Something new happened.'] });
    expect(f.controller.flashing('a1')).toBe(true);
    expect(f.controller.seatFlashing(1)).toBe(true);
    expect(f.controller.lastSeq).toBe(1);
    f.advance(FLASH_MS + 1);
    expect(f.controller.flashing('a1')).toBe(false);
  });

  it('plays the attacked sound when a creature attacks the viewer', () => {
    const f = fakeRules(seatView());
    const sounds: string[][] = [];
    f.controller.onSound = (s) => sounds.push(s);
    f.receive({ t: 'rulesEvents', events: [ev(1, { k: 'attack', obj: 'b1', target: { player: 1 } }), ev(2, { k: 'attack', obj: 'b2', target: { player: 0 } })], lines: [] });
    expect(sounds).toEqual([['attacked']]);
  });

  it('passes until end of turn: sets the stop, then passes on the next view', async () => {
    const view = seatView({ v: 7, players: [rulesPlayer(0, { stops: STOPS }), rulesPlayer(1)] });
    const f = fakeRules(view);
    f.controller.passUntil('endOfTurn');
    expect(f.sent).toEqual([{ t: 'rules', action: { t: 'setStops', stops: { ...STOPS, passUntil: { k: 'endOfTurn', turn: 3 } } }, v: 7 }]);
    const until = { k: 'endOfTurn' as const, turn: 3 };
    f.receive({ t: 'rulesView', view: { ...view, v: 8, players: [rulesPlayer(0, { stops: { ...STOPS, passUntil: until } }), rulesPlayer(1)] }, v: 8, undo: true });
    await flush();
    expect(f.sent.at(-1)).toEqual({ t: 'rules', action: { t: 'pass' }, v: 8 });
  });

  it('passes until something happens with an opponent\'s spell on the stack: sets the stop from the last event seen, then passes', async () => {
    const spell = { id: 's1', kind: 'spell', controller: 1, source: { key: 'k', name: 'Dawn Recruit' }, text: '', targets: [], x: null, modes: [], confidence: 'understood', inProgress: false } as never;
    const view = seatView({ v: 7, stack: [spell], players: [rulesPlayer(0, { stops: STOPS }), rulesPlayer(1)] });
    const until = { k: 'change' as const, sinceSeq: 13 };
    const taken = { ...view, v: 8, players: [rulesPlayer(0, { stops: { ...STOPS, passUntil: until } }), rulesPlayer(1)] };
    const press = () => {
      const f = fakeRules(view);
      f.receive({ t: 'rulesEvents', events: [ev(12, { k: 'cast', obj: 's1', controller: 1 })], lines: [] });
      f.controller.passUntil('change');
      expect(f.sent).toEqual([{ t: 'rules', action: { t: 'setStops', stops: { ...STOPS, passUntil: until } }, v: 7 }]);
      return f;
    };
    const f = press();
    f.receive({ t: 'rulesView', view: taken, v: 8, undo: true });
    await flush();
    expect(f.sent.at(-1)).toEqual({ t: 'rules', action: { t: 'pass' }, v: 8 });
    // The room passed by itself already: no second pass.
    const g = press();
    g.receive({ t: 'rulesView', view: { ...taken, turn: { ...view.turn, priority: 1 } }, v: 8, undo: true });
    await flush();
    expect(g.sent).toHaveLength(1);
  });

  it('does not pass on a table another seat changed first: the follow-up waits for its own action to be accepted', async () => {
    const view = seatView({ v: 7, players: [rulesPlayer(0, { stops: STOPS }), rulesPlayer(1)] });
    const f = fakeRules(view);
    f.controller.passUntil('endOfTurn');
    // Another seat's action landed first: a newer table, without this player's setting on it.
    const theirs = { ...view, v: 8, players: [rulesPlayer(0, { stops: STOPS }), rulesPlayer(1, { life: 31 })] };
    f.receive({ t: 'rulesView', view: theirs, v: 8, undo: false });
    await flush();
    expect(f.sent).toHaveLength(1);
    // The setting was chosen on the table before, so the server refuses it; nothing is passed later either.
    f.receive({ t: 'rulesRefused', reason: 'The table changed before that arrived. This is how it is now.', v: 8, stale: true, view: theirs });
    f.receive({ t: 'rulesView', view: { ...theirs, v: 9 }, v: 9, undo: false });
    await flush();
    expect(f.sent).toHaveLength(1);
  });

  it('does not pass when the newer table already had the same setting, but the newest action on it is not this seat\'s', async () => {
    const until = { k: 'endOfTurn' as const, turn: 3 };
    const view = seatView({ v: 7, players: [rulesPlayer(0, { stops: { ...STOPS, passUntil: until } }), rulesPlayer(1)] });
    const f = fakeRules(view);
    f.controller.passUntil('endOfTurn');
    f.receive({ t: 'rulesView', view: { ...view, v: 8 }, v: 8, undo: false });
    await flush();
    expect(f.sent).toHaveLength(1);
  });

  it('sends the next of several actions only on the view that answers the one before', async () => {
    const tap = (id: string) => ({ t: 'manaAbility' as const, obj: id, ability: 0, choice: null });
    const offered = (...ids: string[]) => ids.map((id) => ({ action: tap(id), obj: id, label: 'Tap' }));
    const view = seatView({ v: 3, myActions: offered('l1', 'l2') });
    const mine = fakeRules(view);
    mine.controller.actEach([tap('l1'), tap('l2')]);
    mine.receive({ t: 'rulesView', view: { ...view, v: 4, myActions: offered('l2') }, v: 4, undo: true });
    await flush();
    expect(mine.sent.map((m) => (m.t === 'rules' ? m.v : null))).toEqual([3, 4]);
    const theirs = fakeRules(view);
    theirs.controller.actEach([tap('l1'), tap('l2')]);
    theirs.receive({ t: 'rulesView', view: { ...view, v: 4 }, v: 4, undo: false });
    await flush();
    expect(theirs.sent).toHaveLength(1);
  });

  it('makes a fix to several cards one after another, though no fix is among the offered actions', async () => {
    const fix = (id: string) => ({ t: 'fix' as const, op: { op: 'tap' as const, obj: id, tapped: true } });
    const view = seatView({ v: 3 });
    const f = fakeRules(view);
    f.controller.actEach([fix('a'), fix('b'), fix('c')]);
    for (const v of [4, 5, 6]) {
      f.receive({ t: 'rulesView', view: { ...view, v }, v, undo: true });
      await flush();
    }
    expect(f.sent.map((m) => (m.t === 'rules' && m.action.t === 'fix' && m.action.op.op === 'tap' ? [m.action.op.obj, m.v] : null))).toEqual([['a', 3], ['b', 4], ['c', 5]]);
  });

  it('answers for an away player with rulesActFor', () => {
    const f = fakeRules(seatView());
    f.controller.actFor(1);
    expect(f.sent).toEqual([{ t: 'rulesActFor', seat: 1 }]);
  });

  it('names a hand again as soon as a player who is out stops watching the others', () => {
    const { controller } = fakeRules(seatView({ hand: [obj('mine', 'Plains')] }));
    const id = 'mine';
    controller.onlooking = true;
    expect(controller.names.objects.has(id)).toBe(false);
    controller.onlooking = false;
    expect(controller.names.objects.has(id)).toBe(true);
    controller.onlooking = true;
    expect(controller.names.objects.has(id)).toBe(false);
  });

  it('lets a spectator send nothing', () => {
    const f = fakeRules(seatView({ viewer: null, myActions: [] }), { spectator: true });
    expect(f.controller.act({ t: 'pass' })).toBe(false);
    expect(f.controller.undo()).toBe(false);
    expect(f.controller.actFor(1)).toBe(false);
    expect(f.sent).toEqual([]);
    expect(f.controller.notice).toBe('Spectators can only watch.');
  });

  it('turns the manual controls into actions, room messages or a notice', () => {
    const f = fakeRules(seatView({ battlefield: [obj('a1', 'Plains')] }));
    f.controller.sendManual({ t: 'tap', iid: 'a1', tapped: true });
    f.controller.sendManual({ t: 'chat', text: 'hello' });
    f.controller.sendManual({ t: 'passTurn' });
    expect(f.sent).toEqual([{ t: 'rules', action: { t: 'fix', op: { op: 'tap', obj: 'a1', tapped: true } }, v: 5 }, { t: 'chat', text: 'hello' }]);
    expect(f.controller.notice).toContain('Pass');
  });

  it('remembers clicks on the table as picks for the prompt', () => {
    const p = prompt({ k: 'targets', reqs: [{ what: 'any', min: 1, max: 1, text: 'any target' }], legal: [[{ player: 1 }, { obj: 'b1' }]] }, { k: 'targets', chosen: [[{ player: 1 }]] });
    const f = fakeRules(seatView({ myPrompt: p, battlefield: [obj('b1', 'Grave Whisperer', { owner: 1 })] }));
    expect(f.controller.pickObject('b1')).toBe(true);
    expect(f.controller.pickObject('zzz')).toBe(false);
    f.controller.primary();
    expect(f.sent.at(-1)).toEqual({ t: 'rules', action: { t: 'answer', prompt: 'p1', answer: { k: 'targets', chosen: [[{ obj: 'b1' }]] } }, v: 5 });
  });
});

describe('asking why a card cannot be played', () => {
  it('asks once per card and view, and keeps the answer', () => {
    const f = fakeRules(seatView({ v: 4 }));
    expect(f.controller.why('h1')).toEqual([]);
    f.controller.why('h1');
    expect(f.sent).toEqual([{ t: 'rulesWhy', obj: 'h1' }]);
    f.receive({ t: 'rulesWhy', obj: 'h1', reasons: ['You do not have priority.'], v: 4 });
    expect(f.controller.why('h1')).toEqual(['You do not have priority.']);
    expect(f.sent).toHaveLength(1);
  });

  it('asks again when the table has changed, showing the last answer meanwhile', () => {
    const f = fakeRules(seatView({ v: 4 }));
    f.controller.why('h1');
    f.receive({ t: 'rulesWhy', obj: 'h1', reasons: ['old'], v: 4 });
    f.receive({ t: 'rulesView', view: seatView({ v: 5 }), v: 5 });
    expect(f.controller.why('h1')).toEqual(['old']);
    expect(f.sent).toHaveLength(2);
  });
});

describe('a step chosen by hand', () => {
  it('names the big button "Move to Next Step" for the player it waits for', () => {
    const held = seatView();
    held.turn.held = held.viewer as number;
    expect(fakeRules(held).controller.primaryAction()?.label).toBe('Move to Next Step');
    const theirs = seatView();
    theirs.turn.held = (theirs.viewer as number) + 1;
    expect(fakeRules(theirs).controller.primaryAction()?.label).toBe('Pass');
  });
});
