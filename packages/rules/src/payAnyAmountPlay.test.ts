// A number chosen while paying (CR 107.1c, 107.3): "you may pay {X}", "you may pay any amount of {R}"; "When you do"
// after a payment is an ability of its own (CR 603.12); and mana that is not lost as steps end (CR 106.4).
import { describe, expect, it } from 'vitest';
import { advance, mainOf } from './testing/advance.js';
import type { Chooser, PlayTable } from './testing/play.js';
import { aimAt, both, playTable, readCard, readings, say, written } from './testing/play.js';
import { basic, creature } from './testing/scenario.js';

const deck = Array.from({ length: 12 }, () => basic('Forest'));
const number = (n: number): Chooser => (p) => (p.body.k === 'chooseNumber' ? { k: 'chooseNumber', n } : undefined);
const pool = (t: PlayTable, seat: number): string[] => (t.sc.state.players[seat]?.pool ?? []).map((m) => m.type).sort();
const kill = readCard('Test Bolt', 'Instant', '{W}', 'Destroy target creature.');
const drake = readCard('Test Drake', 'Creature — Dragon', '{2}{R}', 'When ~ dies, you may pay any amount of {R}. When you do, it deals that much damage to any target.', '4/4');

describe('"you may pay {X}. If you do, draw X cards"', () => {
  const study = readCard('Test Study', 'Sorcery', '{W}', 'You may pay {X}. If you do, draw X cards.');
  it('asks how much, and that much is paid', () => {
    const t = playTable({ hands: [[study], []], libraries: [deck, deck] });
    t.cast(0, 'Test Study', both(say(true), number(3)));
    expect([t.hand(0).length, pool(t, 0).length]).toStrictEqual([3, 11]);
  });
  it('declined, nothing is paid', () => {
    const t = playTable({ hands: [[study], []], libraries: [deck, deck] });
    t.cast(0, 'Test Study', say(false));
    expect([t.hand(0).length, pool(t, 0).length]).toStrictEqual([0, 14]);
  });
});

describe('"you may pay any amount of {R}. When you do, ..."', () => {
  it('the target is chosen after the payment, which is red mana only', () => {
    const t = playTable({ battlefield: [[drake], []], hands: [[kill], []] });
    t.cast(0, 'Test Bolt', (p, x) => {
      if (p.body.k === 'targets') return p.title.includes('Bolt') || x.sc.find('Test Drake').zone === 'battlefield' ? aimAt(['Test Drake'])(p, x) : aimAt([1])(p, x);
      return both(say(true), number(2))(p, x);
    });
    expect([t.life(1), pool(t, 0).filter((m) => m === 'R').length, pool(t, 0).length]).toStrictEqual([38, 1, 12]);
  });
  it('declined, nothing more is aimed than the spell', () => {
    const t = playTable({ battlefield: [[drake], []], hands: [[kill], []] });
    t.cast(0, 'Test Bolt', both(aimAt(['Test Drake']), say(false)));
    expect([t.life(1), t.asked.filter((p) => p.body.k === 'targets').length, pool(t, 0).length]).toStrictEqual([40, 1, 14]);
  });
});

describe('a fixed payment: "When you do" and "If you do"', () => {
  const card = (word: string) => readCard('Test Judge', 'Sorcery', '{W}', 'You may pay {2}. ' + word + ' you do, destroy target creature.');
  const table = (word: string) => playTable({ battlefield: [[], [creature('Test Cow', '{1}{G}', 1, 1)]], hands: [[card(word)], []] });
  it('When: cast with no target, which is chosen once it is paid', () => {
    const t = table('When');
    t.put(0, 'Test Judge');
    expect(t.sc.state.objects[t.sc.state.zones.stack[0] ?? '']?.stack?.targets ?? []).toHaveLength(0);
    t.settle(both(say(true), aimAt(['Test Cow'])));
    expect(t.sc.find('Test Cow').zone).toBe('graveyard');
  });
  it('If: the target is chosen as it is cast', () => {
    const t = table('If');
    t.put(0, 'Test Judge', aimAt(['Test Cow']));
    expect(t.sc.state.objects[t.sc.state.zones.stack[0] ?? '']?.stack?.targets).toHaveLength(1);
    t.settle(say(false));
    expect(t.sc.find('Test Cow').zone).toBe('battlefield');
  });
});

describe('"You don\'t lose unspent red mana as steps and phases end"', () => {
  const keeper = readCard('Test Keeper', 'Creature — Dragon', '{2}{R}', "You don't lose unspent red mana as steps and phases end.", '4/4');
  const next = (s: PlayTable['sc']['state']): boolean => s.turn.step === 'main2';
  it('red stays, other colours go, and an opponent keeps nothing', () => {
    const t = playTable({ battlefield: [[keeper], []], libraries: [deck, deck] });
    advance(t, next);
    expect([pool(t, 0), pool(t, 1)]).toStrictEqual([['R', 'R', 'R'], []]);
    advance(t, mainOf(1, t.sc.state.turn.number));
    expect(pool(t, 0)).toStrictEqual(['R', 'R', 'R']);
  });
  it('with the creature gone the mana goes as the step ends', () => {
    const t = playTable({ battlefield: [[keeper], []], hands: [[kill], []], libraries: [deck, deck] });
    t.cast(0, 'Test Bolt', aimAt(['Test Keeper']));
    expect(pool(t, 0).length).toBe(14);
    advance(t, next);
    expect(pool(t, 0)).toStrictEqual([]);
  });
});

describe('what is not read', () => {
  it.each([
    'When ~ enters, you may pay any amount of life or mana. When you do, draw a card.',
    "You don't lose unspent red mana as phases end this turn unless you attacked.",
    'When ~ enters, you may pay any amount of {R}. When you do, it deals twice as much damage as was paid to any target.',
  ])('%s', (text) => {
    expect(readings(written('Test Odd', 'Creature — Cat', '{W}', text, { pt: '1/1' }))).not.toContain('understood');
  });
});
