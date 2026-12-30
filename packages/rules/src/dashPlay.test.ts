// Dash (CR 702.109), from invented card text: the dash cost rather than the mana cost; then haste,
// and back to its owner's hand at the beginning of the next end step if it is still on the battlefield.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { isAutomatic } from './effects.js';
import type { Prompt } from './prompts.js';
import type { GameState } from './state.js';
import { advance } from './testing/advance.js';
import { aimAt, playTable, written, type Chooser, type PlayTable } from './testing/play.js';
import { basic, type CardSpec } from './testing/scenario.js';

const raider = (): CardSpec => {
  const card = written('Test Raider', 'Legendary Creature — Dragon', '{3}{B}{R}', 'Flying\nDash {2}{R} (You may cast this spell for its dash cost. If you do, it gains haste, and it\'s returned from the battlefield to its owner\'s hand at the beginning of the next end step.)', { pt: '4/5' });
  expect(card.extra.map((a) => [a.conf, isAutomatic(a)])).toStrictEqual(card.extra.map(() => ['understood', true]));
  return card;
};
const deck = (n = 10): CardSpec[] => Array.from({ length: n }, (_x, i) => basic('Forest', 'Spare Forest ' + i));
const wayQuestion = (p: Prompt): boolean => p.title === 'choosing how to cast a spell';
const way = (re: RegExp): Chooser => (p) => {
  if (!wayQuestion(p) || p.body.k !== 'modes') return undefined;
  const at = p.body.texts.findIndex((o) => re.test(o));
  if (at < 0) throw new Error('no such way: ' + p.body.texts.join(' | '));
  return { k: 'modes', modes: [at] };
};
const paid = (t: PlayTable): string[] => t.asked.flatMap((p) => (p.body.k === 'pay' ? p.body.changes ?? [] : []));
const cleanup = (turn: number) => (s: GameState): boolean => s.turn.number > turn && !s.pending;
const keywords = (t: PlayTable): string[] => chars(t.sc.state, t.sc.lib, t.sc.id('Test Raider')).keywords;

describe('dash (CR 702.109)', () => {
  it('cast for its dash cost: it has haste, and is returned to its owner\'s hand at the next end step', () => {
    const t = playTable({ pools: ['RRR', ''], hands: [[raider()], []], libraries: [deck(), deck()] });
    t.cast(0, 'Test Raider', way(/dash/));
    // Three mana were enough: the dash cost was paid, not the mana cost.
    expect(paid(t)).toStrictEqual(['for its dash cost, {2}{R}, rather than its mana cost']);
    expect(t.sc.find('Test Raider').zone).toBe('battlefield');
    expect(keywords(t)).toContain('haste');
    advance(t, cleanup(t.sc.state.turn.number));
    expect(t.sc.find('Test Raider').zone).toBe('hand');
  });

  it('cast for its mana cost: no haste, and it stays', () => {
    const t = playTable({ hands: [[raider()], []], libraries: [deck(), deck()] });
    t.cast(0, 'Test Raider', way(/mana cost/));
    expect(keywords(t)).not.toContain('haste');
    advance(t, cleanup(t.sc.state.turn.number));
    expect(t.sc.find('Test Raider').zone).toBe('battlefield');
  });

  it('a copy of the spell cast for its dash cost: the token it becomes has haste and leaves at the next end step too (CR 707.10, 702.109a)', () => {
    const mirror = () => written('Test Mirrorer', 'Enchantment', '{2}{G}', 'Whenever you cast a creature spell, copy that spell.');
    // Not legendary, so that the card and the token both stay (CR 704.5j).
    const runner = () => written('Test Runner', 'Creature — Goblin', '{3}{R}', 'Dash {2}{R}', { pt: '3/2' });
    const raiders = (t: PlayTable) => Object.values(t.sc.state.objects).filter((o) => o.zone === 'battlefield' && t.names([o.id])[0] === 'Test Runner');
    const hasty = (t: PlayTable): [string, boolean][] => raiders(t).map((o): [string, boolean] => [o.kind, chars(t.sc.state, t.sc.lib, o.id).keywords.includes('haste')]).sort();
    expect(runner().extra.map((a) => [a.conf, isAutomatic(a)])).toStrictEqual([['understood', true]]);
    const t = playTable({ pools: ['RRR', ''], hands: [[runner()], []], battlefield: [[mirror()], []], libraries: [deck(), deck()] });
    t.cast(0, 'Test Runner', way(/dash/));
    expect(hasty(t)).toStrictEqual([['card', true], ['token', true]]);
    advance(t, cleanup(t.sc.state.turn.number));
    expect(raiders(t)).toStrictEqual([]);
    expect(t.sc.find('Test Runner').zone).toBe('hand');
    expect(Object.values(t.sc.state.objects).some((o) => o.kind === 'token')).toBe(false);
    // Cast for its mana cost, the copy is like the spell: no haste, and both stay.
    const plain = playTable({ hands: [[runner()], []], battlefield: [[mirror()], []], libraries: [deck(), deck()] });
    plain.cast(0, 'Test Runner', way(/mana cost/));
    expect(hasty(plain)).toStrictEqual([['card', false], ['token', false]]);
    advance(plain, cleanup(plain.sc.state.turn.number));
    expect(raiders(plain).map((o) => o.kind).sort()).toStrictEqual(['card', 'token']);
  });

  it('gone and back before the end step it is a new object: no haste, and it stays (CR 400.7)', () => {
    const blink = written('Test Blink', 'Instant', '{W}', "Exile target creature, then return it to the battlefield under its owner's control.");
    const t = playTable({ hands: [[raider(), blink], []], libraries: [deck(), deck()] });
    t.cast(0, 'Test Raider', way(/dash/));
    const first = t.sc.id('Test Raider');
    t.cast(0, 'Test Blink', aimAt(['Test Raider']));
    expect([t.sc.find('Test Raider').zone, t.sc.id('Test Raider') === first, keywords(t).includes('haste')]).toStrictEqual(['battlefield', false, false]);
    advance(t, cleanup(t.sc.state.turn.number));
    expect(t.sc.find('Test Raider').zone).toBe('battlefield');
  });

  it('if it has left the battlefield before the end step, it stays where it went', () => {
    const kill = written('Test Doom', 'Instant', '{1}{B}', 'Destroy target creature.');
    const t = playTable({ hands: [[raider(), kill], []], libraries: [deck(), deck()] });
    t.cast(0, 'Test Raider', way(/dash/));
    t.cast(0, 'Test Doom', aimAt(['Test Raider']));
    expect(t.sc.find('Test Raider').zone).toBe('graveyard');
    advance(t, cleanup(t.sc.state.turn.number));
    expect(t.sc.find('Test Raider').zone).toBe('graveyard');
  });
});
