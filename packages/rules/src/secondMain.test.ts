// "Partner—<word>" (CR 702.124g), "at the beginning of your second main phase" (CR 505.1a) and
// "Do this only once each turn" on something that may be done (CR 603.2h).
import { describe, expect, it } from 'vitest';
import { isAutomatic } from './effects.js';
import { explainAbility } from './text/explain.js';
import { say, playTable, written, fight, type PlayTable } from './testing/play.js';
import { placed } from './testing/scenario.js';

const reads = (card: ReturnType<typeof written>) => card.extra.map((a) => [a.conf, isAutomatic(a)]);
const whole = (card: ReturnType<typeof written>) => card.extra.map(() => ['understood', true]);
const named = (t: PlayTable, name: string): number => t.sc.state.zones.battlefield.filter((id) => t.names([id])[0] === name).length;
const oven = () => written('Test Oven', 'Enchantment', '{1}{G}', 'At the beginning of your second main phase, create a Food token.');
const raid = () => written('Test Raider', 'Creature — Turtle', '{2}{R}', 'Raid (the Larder) — At the beginning of your second main phase, if you attacked this turn, put a +1/+1 counter on target creature and create a Food token.', { pt: '2/2' });
const leader = () => written('Test Leader', 'Creature — Turtle', '{2}{W}', 'Whenever a token you control enters, you may put a +1/+1 counter on each creature you control. Do this only once each turn.', { pt: '2/2' });
const make = (name: string) => written(name, 'Instant', '{W}', 'Create a 1/1 white Soldier creature token.');
const counters = (t: PlayTable, name: string): number => t.sc.find(name).counters['+1/+1'] ?? 0;
const toMain2 = (t: PlayTable) => {
  for (let i = 0; i < 200 && !(t.sc.state.turn.step === 'main2' && t.sc.state.zones.stack.length === 0 && !t.sc.state.pending); i++) {
    if (t.sc.state.pending || t.sc.state.zones.stack.length > 0) t.settle();
    else t.d.pass(t.sc.state.turn.priority!);
  }
};

describe('"Partner—Character select"', () => {
  const card = (name: string) => written(name, 'Legendary Creature — Turtle', '{1}{G}', 'Partner—Character select (You can have two commanders if both have this ability.)', { pt: '2/2' });
  it('reads whole, as a deck rule', () => {
    expect(card('Test One').extra).toStrictEqual([expect.objectContaining({ kind: 'deckRule', rule: 'partner', arg: 'character select', conf: 'understood' })]);
    expect(explainAbility(card('Test One').extra[0]!)).toBe('Partner—Character select');
  });
});

describe('"at the beginning of your second main phase"', () => {
  it('reads whole', () => {
    expect(reads(oven())).toStrictEqual(whole(oven()));
    expect(reads(raid())).toStrictEqual(whole(raid()));
  });

  it('once, in the second main phase and not the first', () => {
    const t = playTable({ battlefield: [[oven()], []] });
    t.settle();
    expect(named(t, 'Food')).toBe(0);
    toMain2(t);
    expect(named(t, 'Food')).toBe(1);
  });

  it('with "if you attacked this turn": nothing without an attack', () => {
    const t = playTable({ battlefield: [[raid()], []] });
    toMain2(t);
    expect(named(t, 'Food')).toBe(0);
    expect(counters(t, 'Test Raider')).toBe(0);
  });

  it('after an attack: the counter and the Food', () => {
    const t = playTable({ battlefield: [[placed(raid(), {})], []] });
    fight(t, [['Test Raider', 1]]);
    t.settle();
    expect(named(t, 'Food')).toBe(1);
    expect(counters(t, 'Test Raider')).toBe(1);
  });
});

describe('"you may ... Do this only once each turn"', () => {
  it('reads whole and reads back', () => {
    expect(reads(leader())).toStrictEqual(whole(leader()));
    expect(explainAbility(leader().extra[0]!)).toContain('Do this only once each turn');
  });

  it('declined the first time: still offered for the next token; once done, not offered again', () => {
    const t = playTable({ hands: [[make('Make One'), make('Make Two'), make('Make Three')], []], battlefield: [[leader()], []] });
    const asked = () => t.asked.filter((p) => p.body.k === 'yesNo').length;
    t.cast(0, 'Make One', say(false));
    expect([asked(), counters(t, 'Test Leader')]).toStrictEqual([1, 0]);
    t.cast(0, 'Make Two', say(true));
    expect([asked(), counters(t, 'Test Leader')]).toStrictEqual([2, 1]);
    t.cast(0, 'Make Three', say(true));
    expect([asked(), counters(t, 'Test Leader')]).toStrictEqual([2, 1]);
  });
});
