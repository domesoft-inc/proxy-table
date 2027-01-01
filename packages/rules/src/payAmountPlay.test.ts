// A payment whose size the payer chooses, with a limit or in life, and what uses that number afterwards (CR 107.3f, 118.12, 119.4,
// 603.12a): declined, paid with nothing and paid in full.
import { describe, expect, it } from 'vitest';
import type { Chooser, PlayTable } from './testing/play.js';
import { aimAt, both, countersOf, fight, playedWhole, readings, say, written } from './testing/play.js';
import type { CardSpec } from './testing/scenario.js';
import { basic, creature } from './testing/scenario.js';
import { explainAbility } from './text/explain.js';

const wood = (tag: string, n = 20): CardSpec[] => Array.from({ length: n }, (_x, i) => basic('Forest', tag + i));
const host = (text: string, pt?: string): CardSpec => written('Test Host', pt ? 'Creature \u{2014} Ox' : 'Enchantment', '{1}', text, pt ? { pt } : {});
const libraries = [wood('A'), wood('B')];
/** So much, or as much as is allowed. */
const much = (n: number): Chooser => (p) => (p.body.k === 'chooseNumber' ? { k: 'chooseNumber', n: Math.min(n, p.body.max) } : undefined);
const paying = (n: number): Chooser => both(say(true), much(n));
function toEnd(t: PlayTable, choose: Chooser): void {
  for (let i = 0; i < 40 && t.sc.state.turn.step !== 'end'; i++) { t.settle(choose); t.d.pass(t.sc.state.turn.priority!); }
  t.settle(choose);
}
const main2 = { active: 0, step: 'main2', priority: 0 } as const;
const drink = (n: number): CardSpec => written('Test Drink', 'Instant', '{0}', 'You gain ' + n + ' life.');

describe('read and said', () => {
  it.each<[string, RegExp]>([
    ['At the beginning of your end step, you may pay any amount of life. If you do, draw that many cards.', /you may pay any amount of life\. If you do, draw X cards/],
    ['Whenever you gain life, you may pay {X}, where X is less than or equal to the amount of life you gained. If you do, draw X cards.', /you may pay \{X\}, where X is less than or equal to that amount\. If you do, draw X cards/],
    ["At the beginning of your end step, you may pay {X}. If you do, draw X cards. X can't be greater than the amount of life you gained this turn.", /where X is less than or equal to the life you gained this turn/],
    // The target is chosen before X is paid: X is its mana value, and nothing else can be paid (played in mostNextPlay.test.ts, CR 107.3f).
    ['At the beginning of your end step, you may pay {X}. If you do, return target creature card with mana value X from your graveyard to the battlefield.', /You may pay \{X\}\. If you do, return it to the battlefield, where X is its mana value/],
  ])('%s', (text, want) => { const c = host(text); expect(readings(c)).toEqual(['understood']); expect(explainAbility(c.extra[0]!)).toMatch(want); });
  it.each([
    "At the beginning of your end step, draw a card. X can't be greater than the amount of life you gained this turn.",
  ])('not read: %s', (text) => expect(readings(host(text, '1/1'))).not.toEqual(['understood']));
});

describe('any amount of life', () => {
  const pit = host('At the beginning of your end step, you may pay any amount of life. If you do, draw that many cards.');
  it.each<[string, Chooser, number]>([['three', paying(3), 3], ['none', paying(0), 0], ['declined', say(false), 0]])('%s', (_n, choose, n) => {
    const t = playedWhole({ battlefield: [[pit], []], libraries, turn: main2 });
    const life = t.life(0);
    toEnd(t, choose);
    expect([life - t.life(0), t.hand(0).length]).toEqual([n, n]);
  });
  it('no more than there is', () => {
    const t = playedWhole({ battlefield: [[pit], []], libraries, turn: main2 });
    t.sc.state.players[0]!.life = 4;
    let max = -1;
    toEnd(t, both(say(true), (p) => { if (p.body.k !== 'chooseNumber') return undefined; max = p.body.max; return { k: 'chooseNumber', n: 2 }; }));
    expect([max, t.life(0), t.hand(0).length]).toEqual([4, 2, 2]);
  });
});

it('X up to the life gained: by that event alone', () => {
  const well = host('Whenever you gain life, you may pay {X}, where X is less than or equal to the amount of life you gained. If you do, draw X cards.');
  const t = playedWhole({ battlefield: [[well], []], hands: [[drink(2), written('Test Draught', 'Instant', '{0}', 'You gain 3 life.')], []], libraries });
  t.cast(0, 'Test Drink', paying(9)); expect(t.hand(0)).toHaveLength(3);
  t.cast(0, 'Test Draught', paying(9)); expect(t.hand(0)).toHaveLength(5);
});
it("X can't be greater than the life gained this turn, all of it; nothing gained, nothing drawn", () => {
  const monk = host("At the beginning of your end step, you may pay {X}. If you do, draw X cards. X can't be greater than the amount of life you gained this turn.");
  for (const gains of [true, false]) {
    const t = playedWhole({ battlefield: [[monk, ...wood('L', 5)], []], hands: [gains ? [drink(1), written('Test Draught', 'Instant', '{0}', 'You gain 1 life.')] : [], []], libraries, turn: main2 });
    if (gains) { t.cast(0, 'Test Drink'); t.cast(0, 'Test Draught'); }
    toEnd(t, paying(9));
    expect(t.hand(0)).toHaveLength(gains ? 2 : 0);
  }
});
it('when you do: only a card with the mana value just paid can be the target', () => {
  const lich = host('Whenever ~ attacks, you may pay {X}. When you do, return target creature card with mana value X from your graveyard to the battlefield with a corpse counter on it. If that creature would leave the battlefield, exile it instead of putting it anywhere else.', '3/3');
  for (const [x, back] of [[2, 'Test Two'], [3, null]] as const) {
    const t = playedWhole({ battlefield: [[lich, ...wood('L', 5)], []], graveyards: [[creature('Test One', '{G}', 1, 1), creature('Test Two', '{1}{G}', 2, 2)], []], hands: [[written('Test Doom', 'Instant', '{0}', 'Destroy target creature.')], []], libraries });
    fight(t, [['Test Host', 1]], [], both(paying(x), aimAt(['Test One', 'Test Two'])));
    expect([t.sc.find('Test One').zone, t.sc.find('Test Two').zone]).toEqual(['graveyard', back ? 'battlefield' : 'graveyard']);
    if (!back) continue;
    expect(countersOf(t, 'Test Two', 'corpse')).toBe(1);
    t.cast(0, 'Test Doom', aimAt(['Test Two']));
    expect(t.sc.find('Test Two').zone).toBe('exile');
  }
});
it('life equal to its power, and that many counters on it', () => {
  const boss = host('Whenever another creature you control enters, you may pay life equal to its power. If you do, put that many +1/+1 counters on it.', '1/1');
  for (const yes of [true, false]) {
    const t = playedWhole({ battlefield: [[boss], []], hands: [[creature('Test Elk', '{G}', 3, 2)], []], libraries });
    const life = t.life(0);
    t.cast(0, 'Test Elk', say(yes));
    expect([life - t.life(0), countersOf(t, 'Test Elk')]).toEqual(yes ? [3, 3] : [0, 0]);
  }
});
it('when you do after a payment: the sentence after it speaks of what that ability did, and is part of it', () => {
  const forge = host("At the beginning of your end step, you may pay {G}. When you do, create a token that's a copy of target creature you control. Sacrifice it at the beginning of the next end step.");
  expect(readings(forge)).toEqual(['understood']);
  const t = playedWhole({ battlefield: [[forge, creature('Test Elk', '{G}', 3, 2), ...wood('L', 2)], []], libraries, turn: main2 });
  const elks = (): number => t.names(t.sc.state.zones.battlefield).filter((n) => n === 'Test Elk').length;
  toEnd(t, both(say(true), aimAt(['Test Elk'])));
  expect(elks()).toBe(2);
  for (let i = 0; i < 80 && !(t.sc.state.turn.step === 'end' && t.sc.state.turn.active === 1); i++) { t.settle(say(false)); t.d.pass(t.sc.state.turn.priority!); }
  t.settle(say(false));
  expect(elks()).toBe(1);
});
it('a creature type that ends in s keeps it', () => {
  const made = host("At the beginning of your end step, you may pay {X}. If you do, create X 2/2 black Astartes Warrior creature tokens with menace. X can't be greater than the amount of life you lost this turn.").extra[0]!;
  expect(JSON.stringify(made)).toContain('"subtypes":["Astartes","Warrior"]');
});
