// Review fixes: the untap step (untapStep.ts, CR 502.3, 614, 616.1) and what can't phase in for a while (phasing.ts, CR 702.26).
import { describe, expect, it } from 'vitest';
import { holdPhasedFor, phaseOut, phasingStep } from './phasing.js';
import { countTurn } from './state.js';
import type { GameState, Seat } from './state.js';
import { playedWhole, readCard } from './testing/play.js';
import type { PlayTable } from './testing/play.js';
import type { Placement } from './testing/scenario.js';
import { basic, creature, placed } from './testing/scenario.js';

const deck = () => Array.from({ length: 9 }, (_, i) => basic('Island', 'Spare Island ' + i));
const thing = (name: string, text: string) => readCard(name, 'Artifact', '{1}', text);
/** At the end of seat 1's turn, with this on seat 0's side: the next untap step is theirs. */
const before = (mine: Placement[], theirs: Placement[] = []): PlayTable =>
  playedWhole({ battlefield: [mine, theirs], libraries: [deck(), deck()], turn: { active: 1, step: 'end', priority: 1 } });
const asked = (s: GameState) => s.pending?.prompts[0];
const main = (t: PlayTable) => t.d.run((s) => s.turn.active === 0 && s.turn.step === 'main1', 4000);
const tapped = (t: PlayTable, name: string): boolean => t.sc.find(name).status.tapped;

describe('a question of the untap step asked again', () => {
  const again = (t: PlayTable, seat: Seat = 0) => t.d.act(seat, { t: 'fix', op: { op: 'reaskPrompt' } });
  it('what stays tapped', () => {
    const t = before([placed(thing('Test Anchor', 'You may choose not to untap Test Anchor during your untap step.'), { tapped: true })]);
    t.d.run((s) => asked(s)?.body.k === 'chooseObjects', 4000);
    const was = asked(t.sc.state)!;
    again(t);
    const now = asked(t.sc.state)!;
    expect({ ...now, id: '' }).toStrictEqual({ ...was, id: '' });
    t.d.act(0, { t: 'answer', prompt: now.id, answer: { k: 'chooseObjects', objs: [t.sc.id('Test Anchor')] } });
    main(t);
    expect(tapped(t, 'Test Anchor')).toBe(true);
  });
  it('what untaps under a limit, with what was left tapped before', () => {
    const t = before([
      thing('Test Yoke', "You can't untap more than one land during your untap step."),
      placed(thing('Test Anchor', 'You may choose not to untap Test Anchor during your untap step.'), { tapped: true }),
      placed(basic('Forest', 'Wood A'), { tapped: true }), placed(basic('Forest', 'Wood B'), { tapped: true }),
    ]);
    t.d.run((s) => asked(s)?.body.k === 'chooseObjects', 4000);
    t.d.act(0, { t: 'answer', prompt: asked(t.sc.state)!.id, answer: { k: 'chooseObjects', objs: [t.sc.id('Test Anchor')] } });
    const was = asked(t.sc.state)!;
    expect(was.body).toMatchObject({ min: 1, max: 1 });
    again(t);
    const now = asked(t.sc.state)!;
    expect({ ...now, id: '' }).toStrictEqual({ ...was, id: '' });
    t.d.act(0, { t: 'answer', prompt: now.id, answer: { k: 'chooseObjects', objs: [t.sc.id('Wood B')] } });
    main(t);
    expect(['Test Anchor', 'Wood A', 'Wood B'].map((n) => tapped(t, n))).toStrictEqual([true, true, false]);
  });
});

describe('everything untaps at once', () => {
  const lock = placed(thing('Test Lock', "As long as Test Lock is tapped, creatures can't become untapped."), { tapped: true });
  const ox = placed(creature('Test Ox', '{1}', 2, 2), { tapped: true });
  it.each([['first', [lock, ox]], ['last', [ox, lock]]] as const)('what keeps creatures tapped while it is tapped does so also when it is %s', (_where, board) => {
    const t = before([...board]);
    main(t);
    expect([tapped(t, 'Test Lock'), tapped(t, 'Test Ox')]).toStrictEqual([false, true]);
  });
});

describe('counters removed in place of untapping', () => {
  const ICE = 'If Test Block would untap during your untap step, remove an ice counter from it instead. If you do, untap it.';
  const frost = thing('Test Frost', "If a permanent with a freeze counter on it would untap during its controller's untap step, remove all freeze counters from it instead.");
  const block = (counters: Record<string, number>) => placed(thing('Test Block', ICE), { tapped: true, counters });
  it.each([['before', true], ['after', false]] as const)('one that keeps it tapped does so, %s its own in order', (_w, first) => {
    const own = block({ ice: 1, freeze: 2 });
    const t = before(first ? [own, frost] : [frost, own]);
    main(t);
    expect([tapped(t, 'Test Block'), t.sc.find('Test Block').counters]).toStrictEqual([true, { ice: 1 }]);
  });
  it('by itself its own takes one counter and untaps it, and without one it stays tapped', () => {
    const t = before([block({ ice: 2 }), frost]);
    main(t);
    expect([tapped(t, 'Test Block'), t.sc.find('Test Block').counters]).toStrictEqual([false, { ice: 1 }]);
    const none = before([block({})]);
    main(none);
    expect(tapped(none, 'Test Block')).toBe(true);
  });
  describe('two kinds of which all would come off', () => {
    const gale = thing('Test Gale', "If a permanent with a wind counter on it would untap during its controller's untap step, remove all wind counters from it instead.");
    const two = (name = 'Test Ox') => placed(creature(name, '{1}', 2, 2), { tapped: true, counters: { wind: 3, freeze: 1 } });
    const open = (t: PlayTable) => { t.d.run((s) => asked(s)?.body.k === 'modes', 4000); return asked(t.sc.state)!; };
    const say = (t: PlayTable, i: number) => t.d.act(0, { t: 'answer', prompt: asked(t.sc.state)!.id, answer: { k: 'modes', modes: [i] } });
    it('its controller chooses which, and the other stays; the one with the fewest is proposed', () => {
      const t = before([two(), frost, gale, placed(basic('Forest'), { tapped: true })]);
      const p = open(t);
      expect([p.seat, p.body.k === 'modes' && p.body.texts.map((x) => x.replace(/.*all /, '')), p.default]).toStrictEqual([0, ['freeze counters (1) from it.', 'wind counters (3) from it.'], { k: 'modes', modes: [0] }]);
      // Nothing untaps before that is settled.
      expect(tapped(t, 'Forest')).toBe(true);
      say(t, 1);
      main(t);
      expect([tapped(t, 'Test Ox'), t.sc.find('Test Ox').counters, tapped(t, 'Forest')]).toStrictEqual([true, { freeze: 1 }, false]);
    });
    it('each permanent by itself, also when the question is asked again', () => {
      const t = before([two(), two('Test Yak'), frost, gale]);
      open(t);
      say(t, 1);
      const was = open(t);
      t.d.act(0, { t: 'fix', op: { op: 'reaskPrompt' } });
      expect({ ...open(t), id: '' }).toStrictEqual({ ...was, id: '' });
      say(t, 0);
      main(t);
      expect([t.sc.find('Test Ox').counters, t.sc.find('Test Yak').counters]).toStrictEqual([{ freeze: 1 }, { wind: 3 }]);
    });
    it('nobody is asked about one that does not untap anyway', () => {
      const t = before([two(), frost, gale, thing('Test Chain', "Creatures don't untap during their controllers' untap steps.")]);
      main(t);
      expect([tapped(t, 'Test Ox'), t.sc.find('Test Ox').counters]).toStrictEqual([true, { wind: 3, freeze: 1 }]);
    });
  });
});

describe("\"until the end of your next turn, they can't phase in\"", () => {
  /** Seat 1's creature, phased out in seat 0's turn for as long as that says. */
  const held = () => {
    const t = playedWhole({ players: 3, battlefield: [[], [creature('Test Ox', '{1}', 2, 2)], []] });
    const s = t.sc.state;
    countTurn(s, 0, s.turn.number);
    holdPhasedFor(s, phaseOut(s, t.sc.lib, [t.sc.id('Test Ox')]), 0);
    const turn = (seat: Seat) => { s.turn.number += 1; s.turn.active = seat; countTurn(s, seat, s.turn.number); };
    const untap = () => { phasingStep(s, t.sc.lib, s.turn.active); return (s.phased ?? []).length; };
    return { s, turn, untap };
  };
  it('holds through that whole turn, and is over after it though its untap step was skipped', () => {
    const { turn, untap } = held();
    turn(1);
    expect(untap()).toBe(1);
    turn(2); turn(0);   // No untap step in this one.
    turn(1);
    expect(untap()).toBe(0);
  });
  it('a second untap step in that turn brings nothing back', () => {
    const { s, turn, untap } = held();
    s.phased![0]!.seat = 0;   // As if it had phased out under the player whose turn it is.
    turn(1); turn(2); turn(0);
    expect([untap(), untap()]).toStrictEqual([1, 1]);
    turn(1); turn(2); turn(0);
    expect(untap()).toBe(0);
  });
});
