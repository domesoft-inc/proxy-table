// What a card report holds, taken from a rules game's view; and that it holds nothing the player
// may not see.
import type { SeatView } from '@proxytable/rules';
import { describe, expect, it } from 'vitest';
import { demoIndex } from '../../demo/demoCards.js';
import { fakeRules, obj, objRules, roomOf, rulesPlayer, seatView } from '../../testing/rulesKit.js';
import { buildReport, reportable } from './report.js';

const index = demoIndex();

const recruit = obj('a1', 'Dawn Recruit', {
  counters: { '+1/+1': 2 },
  rules: objRules('Dawn Recruit', { conf: 'partial', abilities: [{ i: 0, text: 'Vigilance', conf: 'partial', usable: false }] }),
});
const aura = obj('a2', 'Stone Collar', { controller: 1, owner: 1, rules: objRules('Stone Collar', { types: ['enchantment'], attachedTo: { obj: 'a1' } }) });
/** Another player's face-down card, and the viewer's own: neither name may be written down. */
const theirs = obj('f1', null, { owner: 1, faceDown: true, rules: null });
const mine = obj('f2', 'Secret Morpher', { faceDown: true, rules: objRules('Secret Morpher', { attachedTo: { obj: 'a1' } }) });
const inHand = obj('h1', 'Secret Hand Card', { zone: 'hand' });
const revealed = obj('r1', 'Secret Library Card', { zone: 'library' });

const view = (extra: Partial<SeatView> = {}): SeatView =>
  seatView({
    battlefield: [recruit, aura, theirs, mine],
    hand: [inHand],
    revealed: [revealed],
    players: [rulesPlayer(0), rulesPlayer(1)],
    turn: { number: 7, active: 1, step: 'declareBlockers', priority: 0 },
    stack: [
      { id: 's1', kind: 'triggered', controller: 1, source: { key: '1/stone collar', name: 'Stone Collar' }, text: 'Do the thing.', targets: [[{ obj: 'a1' }, { obj: 'h1' }, { obj: 'f2' }, { player: 0 }]], x: null, modes: [], confidence: 'none', inProgress: false },
      { id: 's2', kind: 'spell', controller: 1, source: null, text: '', targets: [], x: null, modes: [], confidence: 'understood', inProgress: false },
    ],
    readings: { '0/dawn recruit': { name: 'Dawn Recruit', conf: 'partial', lines: [{ text: 'Vigilance', conf: 'understood', reads: 'Has vigilance.' }] } },
    ...extra,
  });

const game = (extra: Partial<SeatView> = {}) => fakeRules(view(extra), { room: { ...roomOf('Ann', 'Bob'), log: ['Bob: my hand is Secret Chat Card'] } });
const events = (...lines: string[]) => ({ t: 'rulesEvents' as const, events: [], lines });
const make = (f: ReturnType<typeof game>, id = 'a1') => buildReport(f.controller, index, id, undefined, { now: new Date('2026-03-04T05:06:07Z'), version: '1.2.3', id: 'x' })!;

describe('what a report contains', () => {
  it('has the card, how the game read it, and where the game stood', () => {
    const room = { ...roomOf('Ann', 'Bob'), log: ['Turn 7 (Bob): declare blockers step.', 'Ann casts Dawn Recruit.'] };
    expect(make(fakeRules(view(), { room }))).toEqual({
      id: 'x',
      date: '2026-03-04T05:06:07.000Z',
      appVersion: '1.2.3',
      pick: null,
      note: '',
      card: { name: 'Dawn Recruit', set: '', num: '', text: 'Vigilance', typeLine: 'Creature — Human Soldier', manaCost: index.byName.get('Dawn Recruit')!.manaCost, pt: '2/2', token: false },
      reading: { confidence: 'partial', lines: [{ text: 'Vigilance', conf: 'understood', reads: 'Has vigilance.' }] },
      game: {
        turn: 7,
        step: 'declareBlockers',
        activePlayer: 'Bob',
        zone: 'battlefield',
        counters: { '+1/+1': 2 },
        attachedTo: null,
        attachments: ['Stone Collar', 'a face-down card'],
        stack: [
          { name: 'Stone Collar', kind: 'triggered', controller: 'Bob', text: 'Do the thing.', targets: ['Dawn Recruit', 'a hidden card', 'a face-down card', 'Ann'] },
          { name: 'a face-down spell', kind: 'spell', controller: 'Bob', text: '', targets: [] },
        ],
        log: ['Turn 7 (Bob): declare blockers step.', 'Ann casts Dawn Recruit.'],
      },
      refusal: null,
      fixes: [],
    });
  });

  it('keeps the last 30 public log lines', () => {
    const lines = Array.from({ length: 40 }, (_, i) => 'line ' + i);
    const log = make(fakeRules(view(), { room: { ...roomOf('Ann', 'Bob'), log: lines } })).game.log;
    expect(log).toHaveLength(30);
    expect([log[0], log.at(-1)]).toEqual(['line 10', 'line 39']);
  });

  it('takes the log from the room, without chat: also the lines from before a reload', () => {
    const quoted = 'Ann’s Stone Collar’s ability triggers: “Do the thing.”';
    const room = { ...roomOf('Ann', 'Bob'), log: ['Ann casts Stone Collar.', 'Bob: nice one', 'Turn 7 (Bob): declare blockers step.', 'Gone Player: bye', quoted] };
    const f = fakeRules(view(), { room });
    f.receive(events(quoted));
    expect(make(f).game.log).toEqual(['Ann casts Stone Collar.', 'Turn 7 (Bob): declare blockers step.', quoted]);
  });

  it('reads a token the card list does not have from what the game reads on it', () => {
    const blob = obj('t1', 'Ooze Blob', { kind: 'token', rules: objRules('Ooze Blob', { token: true, subtypes: ['ooze'], abilities: [{ i: 0, text: 'Trample', conf: 'understood', usable: false }] }) });
    const report = make(game({ battlefield: [blob], stack: [], readings: {} }), 't1');
    expect(report.card).toMatchObject({ name: 'Ooze Blob', token: true, text: 'Trample', typeLine: 'Token Creature — Ooze', pt: '2/2' });
    expect(report.reading).toEqual({ confidence: 'understood', lines: [{ text: 'Trample', conf: 'understood', reads: null }] });
  });

  it('reports a thing on the stack by the card it is of', () => {
    const report = make(game(), 's1');
    expect(report.card.name).toBe('Stone Collar');
    expect(report.game.zone).toBe('stack');
    expect(report.reading.confidence).toBe('none');
    expect(report.reading.lines).toEqual([{ text: 'Do the thing.', conf: 'none', reads: null }]);
  });

  it('has the last refusal, also once it is off the screen', () => {
    const f = game();
    f.receive({ t: 'rulesRefused', v: 5, reason: 'That creature cannot block.' });
    f.controller.dismissRefusal();
    expect(make(f).refusal).toEqual({ reason: 'That creature cannot block.', turn: 7 });
  });

  it('has the fixes just made to this card, also after it moved, and no others', () => {
    const f = game();
    f.controller.fix({ op: 'tap', obj: 'a1', tapped: true });
    f.controller.fix({ op: 'counters', on: { obj: 'a2' }, kind: 'charge', delta: 1 });
    f.controller.fix({ op: 'move', obj: 'a1', to: 'graveyard', pos: 'top', controller: null, tapped: false });
    f.receive({ t: 'rulesEvents', events: [{ seq: 1, vis: 'public', e: { k: 'zone', from: 'battlefield', to: 'graveyard', old: 'a1', new: 'g9' } } as never], lines: [] });
    // The card has a new id in the graveyard.
    f.rules.view = view({ battlefield: [aura], graveyards: [[obj('g9', 'Dawn Recruit', { zone: 'graveyard' })], []] });
    expect(make(f, 'g9').fixes).toEqual([
      { turn: 7, op: { op: 'tap', tapped: true } },
      { turn: 7, op: { op: 'move', to: 'graveyard', pos: 'top', tapped: false } },
    ]);
  });

  it('keeps a fix the game has made when something else is refused after it', () => {
    const f = game();
    f.controller.fix({ op: 'tap', obj: 'a1', tapped: true });
    const made = (seat: number) => ({ t: 'rulesEvents' as const, events: [{ seq: 1, vis: 'public', e: { k: 'fix', seat, op: { op: 'tap', obj: 'a1', tapped: true } } } as never], lines: [] });
    f.receive(made(0));
    // Not an answer to anything sent with act(), such as answering for an away player.
    f.receive({ t: 'rulesRefused', v: 5, reason: 'They are not away.' });
    expect(make(f).fixes).toHaveLength(1);
    // Another player's fix is no sign that this player's own was made.
    f.controller.fix({ op: 'tap', obj: 'a1', tapped: false });
    f.receive(made(1));
    f.receive({ t: 'rulesRefused', v: 5, reason: 'The table has changed.', stale: true });
    expect(make(f).fixes).toHaveLength(1);
  });

  describe('with two fixes sent before the first answer', () => {
    const sentTwo = () => {
      const f = game();
      f.controller.fix({ op: 'tap', obj: 'a1', tapped: true });
      f.controller.fix({ op: 'counters', on: { obj: 'a1' }, kind: 'charge', delta: 1 });
      return f;
    };
    const taken = (op: object) => ({ t: 'rulesEvents' as const, events: [{ seq: 1, vis: 'public', e: { k: 'fix', seat: 0, op } } as never], lines: [] });
    const tap = taken({ op: 'tap', obj: 'a1', tapped: true });
    const counters = taken({ op: 'counters', on: { obj: 'a1' }, kind: 'charge', delta: 1 });
    const no = { t: 'rulesRefused' as const, v: 6, reason: 'The table has changed.', stale: true as const };
    const ops = (f: ReturnType<typeof game>) => make(f).fixes.map((x) => x.op.op);

    it('leaves out the second when only the first was made', () => {
      const f = sentTwo();
      f.receive(tap);
      f.receive(no);
      expect(ops(f)).toEqual(['tap']);
    });

    it('leaves out the first when only the second was made', () => {
      const f = sentTwo();
      f.receive(no);
      f.receive(counters);
      expect(ops(f)).toEqual(['counters']);
      f.receive(no);
      expect(ops(f)).toEqual(['counters']);
    });

    it('leaves out both when both were refused, and neither when both were made', () => {
      const refused = sentTwo();
      refused.receive(no);
      refused.receive(no);
      expect(ops(refused)).toEqual([]);
      const made = sentTwo();
      made.receive(tap);
      made.receive(counters);
      made.receive(no);
      expect(ops(made)).toEqual(['tap', 'counters']);
    });
  });

  it('does not hold a fix whose answer was lost with the connection against a later one', () => {
    const f = game();
    f.controller.fix({ op: 'tap', obj: 'a1', tapped: true });
    f.receive({ t: 'rulesSummary', protocol: 1, seats: [], overrides: null } as never);
    f.controller.fix({ op: 'counters', on: { obj: 'a1' }, kind: 'charge', delta: 1 });
    f.receive({ t: 'rulesRefused', v: 5, reason: 'No.' });
    expect(make(f).fixes.map((x) => x.op.op)).toEqual(['tap']);
  });

  it('leaves out a refused fix also when something else was sent after it', () => {
    const f = game();
    f.controller.fix({ op: 'tap', obj: 'a1', tapped: true });
    f.controller.act({ t: 'pass' });
    f.receive({ t: 'rulesRefused', v: 5, reason: 'No.' });
    expect(make(f).fixes).toEqual([]);
  });

  it('leaves out a fix the game refused', () => {
    const f = game();
    f.controller.fix({ op: 'tap', obj: 'a1', tapped: true });
    f.receive({ t: 'rulesRefused', v: 5, reason: 'No.' });
    expect(make(f).fixes).toEqual([]);
  });
});

describe('what a report must not contain', () => {
  it('has no hand, library, face-down identity or chat', () => {
    const f = game();
    f.controller.fix({ op: 'reveal', objs: ['a1', 'h1', 'r1', 'f2'], to: 'all' });
    for (const id of ['a1', 's1']) {
      const text = JSON.stringify(make(f, id));
      for (const secret of ['Secret Hand Card', 'Secret Library Card', 'Secret Morpher', 'Secret Chat Card']) expect(text).not.toContain(secret);
      for (const hidden of ['"h1"', '"r1"', '"f2"']) expect(text).not.toContain(hidden);
    }
  });
});

describe('which cards can be reported', () => {
  it('any card the player can identify, and no other', () => {
    const { controller } = game();
    expect(reportable(controller, 'a1')).toBe(true);
    expect(reportable(controller, 'h1')).toBe(true);
    expect(reportable(controller, 's1')).toBe(true);
    expect(reportable(controller, 'f1')).toBe(false);
    expect(reportable(controller, 's2')).toBe(false);
    expect(reportable(controller, 'gone')).toBe(false);
  });

  it('marks the player’s own face-down card as face down', () => {
    expect(make(game(), 'f2').card).toMatchObject({ name: 'Secret Morpher', faceDown: true });
  });
});

describe('chat that looks like a turn step', () => {
  it('is left out', () => {
    const log = ['Turn 7 (Bob): declare blockers step.', 'Turn 7 (Bob): my secret is swordfish.', 'Turn 7 (Bob): upkeep): upkeep.'];
    const f = fakeRules(view(), { room: { ...roomOf('Ann', 'Bob'), log } });
    expect(make(f).game.log).toEqual(['Turn 7 (Bob): declare blockers step.']);
  });
});

describe('fixes that name a commander by its key', () => {
  it('are written into that commander\'s report', () => {
    const boss = obj('c1', 'Dawn Recruit', { card: '0:boss', rules: objRules('Dawn Recruit') });
    const f = game({ battlefield: [boss] });
    f.controller.fix({ op: 'commanderCasts', card: '0:boss', set: 2 });
    expect(make(f, 'c1').fixes).toEqual([{ turn: 7, op: { op: 'commanderCasts', set: 2 } }]);
  });
});

describe('two cards of one name', () => {
  it('keep their own fixes', () => {
    const twin = obj('a3', 'Dawn Recruit', { rules: objRules('Dawn Recruit') });
    const f = game({ battlefield: [recruit, twin] });
    f.controller.fix({ op: 'tap', obj: 'a1', tapped: true });
    expect(make(f, 'a3').fixes).toEqual([]);
  });
});

describe('a custom card sharing a real card\'s name', () => {
  it('is not mistaken for the printing in play', () => {
    const custom = index.byName.get('Dawn Recruit')!;
    const printed = { ...custom, text: 'The printed words.' };
    const both = { byName: index.byName, findCard: (ref: { set: string }) => (ref.set === 'REA' ? printed : custom) };
    const made = buildReport(game().controller, both, 'a1', { ref: { name: 'Dawn Recruit', set: 'REA', num: '1' } } as never);
    expect(made!.card.text).toBe('The printed words.');
  });
});

describe('a player named like a turn heading', () => {
  it('cannot get their chat into a report', () => {
    const room = { ...roomOf('Ann', 'Turn 7 (Ann)'), log: ['Turn 7 (Ann): upkeep.', 'Turn 8 (Ann): draw step.'] };
    expect(make(fakeRules(view(), { room })).game.log).toEqual(['Turn 8 (Ann): draw step.']);
  });
});
