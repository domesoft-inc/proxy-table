// "Do A or B" (CR 608.2d): asked as a choice between things that each say what happens, not as "do A?" where no means B.
import { describe, expect, it } from 'vitest';

import { chars } from './characteristics.js';
import { waitingOn } from './engine.js';
import { advance } from './testing/advance.js';
import type { Chooser, PlayTable } from './testing/play.js';
import { aimAt, both, playedWhole, readings, written } from './testing/play.js';
import { basic, creature } from './testing/scenario.js';
import type { CardSpec } from './testing/scenario.js';
import { explainAbility } from './text/explain.js';

const wood = (tag: string): CardSpec[] => Array.from({ length: 12 }, (_x, i) => basic('Forest', tag + i));
const host = (text: string): CardSpec => written('Test Host', 'Enchantment', '{1}', text);
const table = (mine: CardSpec[], more: Parameters<typeof playedWhole>[0] = {}): PlayTable => {
  for (const c of mine) expect(readings(c).every((r) => r === 'understood')).toBe(true);
  return playedWhole({ battlefield: [mine, []], libraries: [wood('A'), wood('B')], turn: { active: 1, step: 'end', priority: 0 }, ...more });
};
const nth = (i: number): Chooser => (p) => (p.body.k === 'modes' ? { k: 'modes', modes: [i] } : undefined);
const upkeep = (t: PlayTable, choose: Chooser): void => { advance(t, (g) => g.turn.active === 0 && g.turn.step === 'draw', choose); };
const options = (t: PlayTable): string[] | undefined => t.asked.map((p) => p.body).find((b) => b.k === 'modes')?.texts;
const tokens = (t: PlayTable): string[] => t.names(t.sc.state.zones.battlefield).filter((n) => ['Food', 'Treasure', 'Clue'].includes(n));

describe('one of two things', () => {
  const COIN = 'At the beginning of your upkeep, create a Food token or a Treasure token.';
  it.each([[0, 'Food'], [1, 'Treasure']] as const)('option %i: a %s token', (i, made) => {
    const t = table([host(COIN)]);
    upkeep(t, nth(i));
    expect(options(t)).toEqual([expect.stringContaining('Food'), expect.stringContaining('Treasure')]);
    expect(tokens(t)).toEqual([made]);
    expect(t.asked.some((p) => p.body.k === 'yesNo')).toBe(false);
  });
  it('the engine\'s own answer is the last one, as before', () => {
    const t = table([host(COIN)]);
    upkeep(t, () => undefined);
    expect(tokens(t)).toEqual(['Treasure']);
  });
  it.each([[0, 'Clue'], [1, 'Food'], [2, 'Treasure']] as const)('three things are asked at once: option %i', (i, made) => {
    const t = table([host('At the beginning of your upkeep, create your choice of a Clue token, a Food token, or a Treasure token.')]);
    upkeep(t, nth(i));
    expect(t.asked.filter((p) => p.body.k === 'modes')).toHaveLength(1);
    expect(options(t)).toHaveLength(3);
    expect(tokens(t)).toEqual([made]);
  });
  it.each([[0, 4, 1], [1, 1, 4]] as const)('a boost one way or the other: option %i', (i, p, n) => {
    const ox = creature('Test Ox', '{1}', 2, 2);
    const t = table([host('At the beginning of your upkeep, target creature gets +2/-1 or -1/+2 until end of turn.'), ox]);
    upkeep(t, both(nth(i), aimAt(['Test Ox'])));
    expect(options(t)).toEqual([expect.stringContaining('+2/-1'), expect.stringContaining('-1/+2')]);
    const c = chars(t.sc.state, t.sc.lib, t.sc.id('Test Ox'));
    expect([c.power, c.toughness]).toEqual([p, n]);
  });
  it('what can only do nothing is not offered: the other is done', () => {
    const t = table([host('At the beginning of your upkeep, return an enchantment card from your graveyard to your hand or unlock a locked door of a Room you control.')]);
    upkeep(t, () => undefined);
    expect(options(t)).toBeUndefined();
  });
  it('is said as the card says it', () => {
    expect(explainAbility(host('At the beginning of your upkeep, target creature gets +2/-1 or -1/+2 until end of turn.').extra[0]!)).toMatch(/\+2\/-1.*, or .*-1\/\+2/);
  });
  it('"you may ... If you don\'t, ..." is still a yes or no', () => {
    const t = table([host("At the beginning of your upkeep, you may draw a card. If you don't, you gain 2 life.")]);
    upkeep(t, () => undefined);
    expect(t.asked.filter((p) => p.seat === 0).map((p) => p.body.k)).toContain('yesNo');
    expect(options(t)).toBeUndefined();
  });
  it('stops a "pass until my turn" to be asked, and the passing goes on with the answer', () => {
    const t = table([host('At the beginning of each upkeep, create a Food token or a Treasure token.')], { turn: { active: 0, step: 'main1', priority: 0 } });
    const s = t.sc.state;
    t.d.act(0, { t: 'setStops', stops: { ...s.players[0]!.stops, passUntil: { k: 'myTurn', turn: s.turn.number } } });
    t.d.run((g) => waitingOn(g).some((w) => w.seat === 0));
    expect(t.sc.state.pending?.prompts[0]?.body).toMatchObject({ k: 'modes', texts: [expect.stringContaining('Food'), expect.stringContaining('Treasure')] });
    expect(t.sc.state.turn.active).toBe(1);
    t.d.act(0, { t: 'answer', prompt: t.sc.state.pending!.prompts[0]!.id, answer: { k: 'modes', modes: [0] } });
    expect(tokens(t)).toEqual(['Food']);
  });
});
