// "Choose an opponent at random that ~ didn't attack during your last combat. ~ attacks that player
// this combat if able" (CR 508.1b, 508.1d), "target creature attacks that player each combat if able",
// "that player can't attack you ... during their next turn", and "that player may ... If they do, ...".
import { describe, expect, it } from 'vitest';
import { defaultAnswer, waitingOn } from './engine.js';
import type { Seat } from './state.js';
import { playTable, readCard, readings, written, type Chooser, type PlayTable } from './testing/play.js';
import { basic, creature, placed } from './testing/scenario.js';

const drake = () => readCard('Test Drake', 'Creature — Dragon', '{2}{R}{R}', "Flying, haste\nAt the beginning of combat on your turn, choose an opponent at random that Test Drake didn't attack during your last combat. Test Drake attacks that player this combat if able. If you can't choose an opponent this way, tap Test Drake.", '6/5');
const herald = () => readCard('Test Herald', 'Creature — Scout', '{2}{U}', 'Flying\nWhenever Test Herald deals combat damage to a player, until the end of your next turn, target creature attacks that player each combat if able.', '2/2');
const porter = () => readCard('Test Porter', 'Creature — Citizen', '{1}{U}', "Test Porter can't be blocked.\nWhenever Test Porter deals combat damage to an opponent, you draw a card and that player may draw a card. If they do, that player can't attack you or permanents you control during their next turn.", '1/1');
const lib = () => Array.from({ length: 12 }, () => basic('Island'));

/** Goes on, by defaults, until seat is asked for attackers; false when their combat goes by without the question. */
function toAttack(t: PlayTable, seat: Seat, choose: Chooser = () => undefined): boolean {
  for (let i = 0; i < 900; i++) {
    const s = t.sc.state;
    const p = s.pending?.prompts[0];
    if (p?.body.k === 'attackers' && p.seat === seat) return true;
    if (s.turn.active === seat && s.turn.step === 'main2') return false;
    const w = waitingOn(s)[0]!;
    const a = defaultAnswer(s, t.sc.lib, w.seat)!;
    const prompt = a.t === 'answer' ? s.pending?.prompts.find((x) => x.id === a.prompt) : undefined;
    // Nobody else attacks meanwhile, unless they must.
    t.d.act(w.seat, a.t === 'answer' && prompt ? { ...a, answer: choose(prompt, t) ?? a.answer } : a);
  }
  throw new Error('never asked');
}
/** Whom a declaration with this one creature may attack: the players the engine lets through. */
function mayAttack(t: PlayTable, seat: Seat, name: string): (Seat | null)[] {
  const p = t.sc.state.pending!.prompts[0]!;
  const seats = ([0, 1, 2, 3] as Seat[]).filter((s) => s < t.sc.state.seats && s !== seat);
  const ok = (attacks: { id: string; target: { player: Seat } }[]): boolean => {
    const copy = JSON.parse(JSON.stringify(t.sc.state)) as typeof t.sc.state;
    try { t.d.act(seat, { t: 'answer', prompt: p.id, answer: { k: 'attackers', attacks } }); return true; } catch { return false; } finally { t.sc.state = copy; }
  };
  return [...seats.filter((s) => ok([{ id: t.sc.id(name), target: { player: s } }])), ...(ok([]) ? [null] : [])];
}
const attack = (t: PlayTable, seat: Seat, name: string, at: Seat): void => {
  const p = t.sc.state.pending!.prompts[0]!;
  t.d.act(seat, { t: 'answer', prompt: p.id, answer: { k: 'attackers', attacks: [{ id: t.sc.id(name), target: { player: at } }] } });
};

describe("an opponent it didn't attack during your last combat", () => {
  it('goes round the table: never the one of the combat before', () => {
    const t = playTable({ players: 4, battlefield: [[placed(drake(), {})], [], [], []], libraries: [lib(), lib(), lib(), lib()] });
    const seen: Seat[] = [];
    for (let k = 0; k < 4; k++) {
      expect(toAttack(t, 0)).toBe(true);
      const may = mayAttack(t, 0, 'Test Drake');
      expect(may).toHaveLength(1);
      expect(may[0]).not.toBe(seen.at(-1) ?? null);
      seen.push(may[0]!);
      attack(t, 0, 'Test Drake', may[0]!);
      while (t.sc.state.turn.active === 0) { const s = t.sc.state; const w = waitingOn(s)[0]!; t.d.act(w.seat, defaultAnswer(s, t.sc.lib, w.seat)!); }
    }
  });

  it('with one opponent, attacked last time: nobody can be chosen, so it is tapped', () => {
    const t = playTable({ battlefield: [[placed(drake(), {})], []], libraries: [lib(), lib()] });
    expect(toAttack(t, 0)).toBe(true);
    attack(t, 0, 'Test Drake', 1);
    while (t.sc.state.turn.active === 0) { const s = t.sc.state; const w = waitingOn(s)[0]!; t.d.act(w.seat, defaultAnswer(s, t.sc.lib, w.seat)!); }
    toAttack(t, 0);
    expect(t.sc.find('Test Drake').status.tapped).toBe(true);
    // The combat it sat out was the last one: it may be chosen again.
    while (t.sc.state.turn.active === 0) { const s = t.sc.state; const w = waitingOn(s)[0]!; t.d.act(w.seat, defaultAnswer(s, t.sc.lib, w.seat)!); }
    expect(toAttack(t, 0)).toBe(true);
    expect(mayAttack(t, 0, 'Test Drake')).toStrictEqual([1]);
  });

  it('what a creature attacked is kept when its combat is over', () => {
    const t = playTable({ battlefield: [[placed(creature('Test Bear', '{1}', 2, 2), {})], []], libraries: [lib(), lib()] });
    toAttack(t, 0);
    attack(t, 0, 'Test Bear', 1);
    expect(t.sc.state.players[0]!.lastCombat).toBeUndefined();
    while (t.sc.state.turn.active === 0) { const s = t.sc.state; const w = waitingOn(s)[0]!; t.d.act(w.seat, defaultAnswer(s, t.sc.lib, w.seat)!); }
    expect(t.sc.state.players[0]!.lastCombat).toStrictEqual([{ obj: t.sc.id('Test Bear'), seat: 1 }]);
  });
});

describe('a creature made to attack a player, and a player who may not attack you', () => {
  it("until the end of your next turn the target attacks that player and nobody else", () => {
    const t = playTable({ players: 3, battlefield: [[placed(herald(), {})], [], [placed(creature('Test Ogre', '{1}', 3, 3), {})]], libraries: [lib(), lib(), lib()] });
    toAttack(t, 0);
    attack(t, 0, 'Test Herald', 1);
    const aim: Chooser = (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: t.sc.id('Test Ogre') }]] } : undefined);
    expect(toAttack(t, 2, aim)).toBe(true);
    expect(mayAttack(t, 2, 'Test Ogre')).toStrictEqual([1]);
    attack(t, 2, 'Test Ogre', 1);
    // Over after your next turn.
    toAttack(t, 0);
    expect(toAttack(t, 2)).toBe(true);
    expect(mayAttack(t, 2, 'Test Ogre')).toStrictEqual([0, 1, null]);
  });

  it.each([[true, [2, null]], [false, [0, 2, null]]] as const)('the player who took the card (%s) may not attack you in their next turn only', (yes, may) => {
    const t = playTable({ players: 3, battlefield: [[placed(porter(), {})], [placed(creature('Test Ogre', '{1}', 3, 3), {})], [placed(creature('Test Bear', '{1}', 2, 2), {})]], libraries: [lib(), lib(), lib()] });
    toAttack(t, 0);
    attack(t, 0, 'Test Porter', 1);
    const before = t.hand(1).length;
    expect(toAttack(t, 1, (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes } : undefined))).toBe(true);
    // One of them is the card of their draw step.
    expect(t.hand(1).length).toBe(before + (yes ? 2 : 1));
    expect(mayAttack(t, 1, 'Test Ogre')).toStrictEqual(may);
    attack(t, 1, 'Test Ogre', 2);
    // Another player may, and so may that one a turn later.
    toAttack(t, 2);
    expect(mayAttack(t, 2, 'Test Bear')).toStrictEqual([0, 1, null]);
    toAttack(t, 0);
    toAttack(t, 1);
    expect(mayAttack(t, 1, 'Test Ogre')).toStrictEqual([0, 2, null]);
  });
});

describe('near misses', () => {
  const says = (text: string) => readings(written('Test Odd', 'Creature — Bird', '{3}{U}', text, { pt: '2/2' })).at(-1);
  it('are left to the players', () => {
    expect(says("At the beginning of combat on your turn, choose an opponent at random that Test Odd didn't attack last turn.")).toBe('none');
    expect(says('When Test Odd enters, Test Odd attacks that player this combat if able.')).not.toBe('understood');
    expect(says("At the beginning of combat on your turn, if you can't choose an opponent this way, tap Test Odd.")).not.toBe('understood');
    expect(says("When Test Odd enters, that player can't attack you or permanents you control during their next turn.")).not.toBe('understood');
  });
});
