// Sneak (CR 702.190), from invented card text to the table: any spell may be cast during the declare blockers
// step of its caster's own turn for its sneak cost, which takes an unblocked attacker back to hand; a permanent
// cast so enters tapped and attacks what that creature attacked.
import { describe, expect, it } from 'vitest';
import { playableActions } from './casting.js';
import { isAutomatic } from './effects/automatic.js';
import type { Chooser, PlayTable } from './testing/play.js';
import { aimAt, both, fight, playTable, readCard, written } from './testing/play.js';
import type { CardSpec } from './testing/scenario.js';
import { basic, creature } from './testing/scenario.js';

const HOW = 'choosing how to cast a spell';
const way = (re: RegExp): Chooser => (p) => (p.title === HOW && p.body.k === 'modes' ? { k: 'modes', modes: [p.body.texts.findIndex((x) => re.test(x))] } : undefined);
const deck = (tag: string) => Array.from({ length: 12 }, (_x, i) => basic('Forest', 'Spare Wood ' + tag + i));
const offers = (t: PlayTable, name: string): boolean => playableActions(t.sc.state, t.sc.lib, 0).some((h) => h.action.t === 'cast' && h.obj === t.sc.id(name));
const scout = creature('Test Scout', '{G}', 1, 1);
const wall = creature('Test Wall', '{G}', 0, 5);
const shade = readCard('Test Shade', 'Creature — Ninja', '{5}{B}', 'Sneak {1}{B} (You may cast this spell for {1}{B} if you also return an unblocked attacker you control to hand during the declare blockers step. It enters tapped and attacking.)\nWhen this creature enters, if its sneak cost was paid, you gain 3 life.', '4/4');
const lesson = readCard('Test Lesson', 'Sorcery', '{4}{U}', 'Sneak {U}\nDraw two cards.');

// (The mana of the main phase is gone by then.)
const lands = (['Swamp', 'Island', 'Plains'] as const).flatMap((x) => [1, 2].map((n) => basic(x, 'Test ' + x + ' ' + n)));
/** Seat 0 attacks with the scout; blocks as told; stops with priority in the declare blockers step. */
function inBlocks(hand: CardSpec[], blocks: [string, string][] = [], players = 2, at = 1): PlayTable {
  const t = playTable({
    players, battlefield: [[scout, ...lands], [wall], ...(players > 2 ? [[]] : [])], hands: [hand, [], ...(players > 2 ? [[]] : [])],
    libraries: Array.from({ length: players }, (_x, i) => deck('p' + i + '-')),
  });
  const act = t.d.act;
  // fight() plays the whole combat; here it is left where blockers have been declared.
  const STOP = new Error('stop here');
  t.d.act = (seat, action) => {
    if (t.sc.state.turn.step === 'declareBlockers' && seat === 0 && action.t === 'pass') throw STOP;
    return act(seat, action);
  };
  expect(() => fight(t, [['Test Scout', at]], blocks)).toThrow(STOP);
  t.d.act = act;
  expect([t.sc.state.turn.step, t.sc.state.turn.priority]).toStrictEqual(['declareBlockers', 0]);
  return t;
}
const endCombat = (t: PlayTable): void => void t.d.run((s) => s.turn.step === 'main2' && s.turn.priority === 0, 200);

describe('Sneak is read', () => {
  const reads = (text: string): boolean => written('Test Words', 'Sorcery', '{4}{U}', text).extra?.every(isAutomatic) ?? false;
  it.each(['Sneak {U}\nDraw two cards.', 'Sneak—{U}\nDraw two cards.'])('%s', (text) => expect(reads(text)).toBe(true));
  it.each(['Sneak\nDraw two cards.', 'Creature cards in your graveyard have sneak {U}.'])('not: %s', (text) => expect(reads(text)).toBe(false));
});

describe('Sneak is played (CR 702.190)', () => {
  it('a creature comes in tapped, attacking what the creature returned for it attacked', () => {
    const t = inBlocks([shade], [], 3, 2);
    t.cast(0, 'Test Shade', way(/sneak/));
    expect([t.sc.find('Test Shade').zone, t.sc.find('Test Shade').status.tapped, t.sc.find('Test Scout').zone, t.life(0)]).toStrictEqual(['battlefield', true, 'hand', 43]);
    endCombat(t);
    expect([t.life(1), t.life(2)]).toStrictEqual([40, 36]);
  });
  it('a sorcery may be cast then, and only that way', () => {
    const t = inBlocks([lesson]);
    expect(offers(t, 'Test Lesson')).toBe(true);
    t.cast(0, 'Test Lesson');
    expect([t.sc.find('Test Lesson').zone, t.sc.find('Test Scout').zone, t.hand(0).length]).toStrictEqual(['graveyard', 'hand', 3]);
    endCombat(t);
    expect(t.life(1)).toBe(40);
  });
  it('not when every attacker is blocked, nor in another step', () => {
    const t = inBlocks([lesson, shade], [['Test Wall', 'Test Scout']]);
    expect([offers(t, 'Test Lesson'), offers(t, 'Test Shade')]).toStrictEqual([false, false]);
    const u = playTable({ hands: [[shade]], battlefield: [[scout]] });
    u.cast(0, 'Test Shade');
    expect([u.asked.some((p) => p.title === HOW), u.life(0), u.sc.find('Test Shade').status.tapped, u.sc.find('Test Scout').zone]).toStrictEqual([false, 40, false, 'battlefield']);
  });
  it('without the sneak cost a sorcery stays at sorcery speed', () => {
    const plain = readCard('Test Plain Lesson', 'Sorcery', '{U}', 'Draw two cards.');
    expect(offers(inBlocks([plain]), 'Test Plain Lesson')).toBe(false);
  });
  it('"If its sneak cost was paid, instead exile the chosen creature": one target either way (CR 608.2)', () => {
    const cage = readCard('Test Cage Ninja', 'Creature — Ninja', '{4}{W}', "Sneak {W}\nWhen this creature enters, choose target creature an opponent controls. Exile that creature until this creature leaves the battlefield. If this creature's sneak cost was paid, instead exile the chosen creature.", '2/2');
    const kill = readCard('Test Snuff', 'Instant', '{B}', 'Destroy target creature.');
    const t = inBlocks([cage, kill]);
    t.cast(0, 'Test Cage Ninja', both(way(/sneak/), aimAt(['Test Wall'])));
    expect(t.sc.find('Test Wall').zone).toBe('exile');
    t.cast(0, 'Test Snuff', aimAt(['Test Cage Ninja']));
    expect(t.sc.find('Test Wall').zone).toBe('exile');
    const u = playTable({ hands: [[cage, kill]], battlefield: [[], [wall]] });
    u.cast(0, 'Test Cage Ninja', aimAt(['Test Wall']));
    expect(u.sc.find('Test Wall').zone).toBe('exile');
    u.cast(0, 'Test Snuff', aimAt(['Test Cage Ninja']));
    expect(u.sc.find('Test Wall').zone).toBe('battlefield');
  });
});
