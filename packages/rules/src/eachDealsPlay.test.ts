// "Each Dragon you control deals 1 damage to that creature" (CR 120.1, 608.2c): every one of them is
// a source of its own; and planeswalkers that become creatures for the turn (CR 205.1a, 306.9, 302.6).
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { isAutomatic } from './effects.js';
import { defaultAnswer, waitingOn } from './engine.js';
import type { GameEvent } from './events.js';
import type { Answer, Prompt } from './prompts.js';
import type { Derived, Target } from './state.js';
import { explainAbility } from './text/explain.js';
import { aimAt, playTable, written, type Chooser, type PlayTable } from './testing/play.js';
import { basic, placed, type CardSpec } from './testing/scenario.js';

const masterCard = () => written('Test Master', 'Legendary Planeswalker — Master', '{3}{R}{R}',
  'Whenever a creature attacks you or a planeswalker you control, each Dragon you control deals 1 damage to that creature.\n[+1]: Until end of turn, each planeswalker you control becomes a 4/4 red Dragon creature and gains flying.\n[−3]: Create a 4/4 red Dragon creature token with flying.', { loyalty: '5' });
const friendCard = () => written('Test Friend', 'Legendary Planeswalker — Friend', '{2}{G}', '[+1]: You gain 2 life.\n[−2]: Draw a card.', { loyalty: '3' });
/** On the battlefield with their loyalty counters (CR 306.5b). */
const master = (more: { sick?: boolean } = {}) => placed(masterCard(), { counters: { loyalty: 5 }, ...more });
const friend = () => placed(friendCard(), { counters: { loyalty: 3 } });
const whelp = (name: string) => written(name, 'Creature — Dragon', '{1}{R}', 'Flying', { pt: '2/2' });
const ogre = (name = 'Test Ogre') => written(name, 'Creature — Ogre', '{2}{R}', '', { pt: '3/3' });
const zap = () => written('Test Zap', 'Instant', '{R}', 'Test Zap deals 3 damage to any target.');
const deck = (n = 10): CardSpec[] => Array.from({ length: n }, (_x, i) => basic('Mountain', 'Spare Mountain ' + i));
const d = (t: PlayTable, name: string): Derived => chars(t.sc.state, t.sc.lib, t.sc.id(name));
const damageOf = (events: readonly GameEvent[]) => events.flatMap((e) => (e.e.k === 'damage' ? [e.e] : []));

/** Plays the active player's turn on with these attacks until the second main phase; returns the events and what was offered as attackers. */
function combat(t: PlayTable, attacks: [string, Target][], choose: Chooser = () => undefined): { events: GameEvent[]; offered: string[] } {
  const events: GameEvent[] = [];
  const offered: string[] = [];
  const active = t.sc.state.turn.active;
  for (let i = 0; i < 400; i++) {
    const state = t.sc.state;
    if ((state.turn.step === 'main2' && state.zones.stack.length === 0 && !state.pending) || state.turn.active !== active) break;
    const waiting = waitingOn(state)[0];
    if (!waiting) break;
    const fallback = defaultAnswer(state, t.sc.lib, waiting.seat);
    if (!fallback) throw new Error('no default');
    if (fallback.t !== 'answer') { events.push(...t.d.act(waiting.seat, fallback).events); continue; }
    const prompt = state.pending?.prompts.find((p) => p.id === fallback.prompt) as Prompt;
    let answer: Answer = choose(prompt, t) ?? fallback.answer;
    if (prompt.body.k === 'attackers') {
      offered.push(...t.names(prompt.body.options.map((o) => o.id)));
      answer = { k: 'attackers', attacks: attacks.map(([name, target]) => ({ id: t.sc.id(name), target })) };
    }
    events.push(...t.d.act(waiting.seat, { t: 'answer', prompt: prompt.id, answer }).events);
  }
  return { events, offered };
}

describe('"whenever a creature attacks you or a planeswalker you control, each Dragon you control deals 1 damage to that creature"', () => {
  it('reads whole', () => {
    const [a, plus] = masterCard().extra;
    expect([a!.conf, isAutomatic(a!)]).toStrictEqual(['understood', true]);
    expect(explainAbility(a!)).toBe('Whenever a creature attacks you or a planeswalker you control, each Dragon you control deals 1 damage to it.');
    expect([plus!.conf, isAutomatic(plus!)]).toStrictEqual(['understood', true]);
  });

  it('each Dragon is a source of its own, for an attack on the player and for one on a planeswalker; an attack on somebody else is nothing', () => {
    const t = playTable({ players: 3, turn: { active: 1 }, battlefield: [[master(), whelp('Test Whelp A'), whelp('Test Whelp B')], [ogre('Test Ogre A'), ogre('Test Ogre B'), ogre('Test Ogre C')], []], libraries: [deck(), deck(), deck()] });
    const { events } = combat(t, [['Test Ogre A', { player: 0 }], ['Test Ogre B', { obj: t.sc.id('Test Master') }], ['Test Ogre C', { player: 2 }]]);
    const dealt = damageOf(events).filter((e) => !e.combat);
    const by = (victim: string) => dealt.filter((e) => 'obj' in e.to && e.to.obj === t.sc.id(victim)).map((e) => [t.names([e.src])[0], e.n]).sort();
    expect(by('Test Ogre A')).toStrictEqual([['Test Whelp A', 1], ['Test Whelp B', 1]]);
    expect(by('Test Ogre B')).toStrictEqual([['Test Whelp A', 1], ['Test Whelp B', 1]]);
    expect(by('Test Ogre C')).toStrictEqual([]);
  });

  it('with no Dragon nothing is dealt, and nobody is asked to do it by hand', () => {
    const t = playTable({ turn: { active: 1 }, battlefield: [[master()], [ogre()]], libraries: [deck(), deck()] });
    const { events } = combat(t, [['Test Ogre', { player: 0 }]]);
    expect(damageOf(events).filter((e) => !e.combat)).toStrictEqual([]);
    expect(t.asked.filter((p) => p.body.k === 'resolveByHand')).toStrictEqual([]);
    expect(t.life(0)).toBe(37);
  });
});

describe('"until end of turn, each planeswalker you control becomes a 4/4 red Dragon creature and gains flying"', () => {
  it('they are creatures and no planeswalkers, keep their loyalty and abilities, and are planeswalkers again next turn', () => {
    const t = playTable({ hands: [[], [zap()]], battlefield: [[master(), friend()], []], libraries: [deck(), deck()] });
    t.activate(0, 'Test Master', 1);
    for (const name of ['Test Master', 'Test Friend']) {
      expect(d(t, name)).toMatchObject({ types: ['creature'], subtypes: ['Dragon'], supertypes: ['legendary'], colors: ['R'], power: 4, toughness: 4 });
      expect(d(t, name).abilities.some((x) => x.ir.kind === 'keyword' && x.ir.kw === 'flying')).toBe(true);
    }
    expect(t.sc.find('Test Master').counters.loyalty).toBe(6);
    expect(t.sc.find('Test Friend').counters.loyalty).toBe(3);
    // The other one can still use a loyalty ability this turn; the first has used its own (CR 606.3).
    t.activate(0, 'Test Friend', 0);
    expect(t.life(0)).toBe(42);
    expect(t.sc.find('Test Friend').counters.loyalty).toBe(4);
    expect(t.d.refuse(0, { t: 'activate', obj: t.sc.id('Test Master'), ability: 2 })).toMatch(/already activated/);
    // Damage to it is damage to a creature: marked, and no loyalty goes (CR 120.3c, 120.3e).
    t.d.pass(0);
    t.cast(1, 'Test Zap', aimAt(['Test Master']));
    expect(t.sc.find('Test Master')).toMatchObject({ zone: 'battlefield', damage: 3 });
    expect(t.sc.find('Test Master').counters.loyalty).toBe(6);
    // CR 514.2: next turn they are planeswalkers again.
    t.d.run((s) => s.turn.active === 1 && s.turn.step === 'main1' && s.turn.priority === 1, 400);
    expect(d(t, 'Test Master')).toMatchObject({ types: ['planeswalker'], subtypes: ['Master'], power: null });
    expect(t.sc.find('Test Master').counters.loyalty).toBe(6);
  });

  it('one that came under your control this turn cannot attack; one that was there can (CR 302.6)', () => {
    const t = playTable({ battlefield: [[master({ sick: true }), friend()], []], libraries: [deck(), deck()] });
    t.activate(0, 'Test Master', 1);
    const { offered, events } = combat(t, [['Test Friend', { player: 1 }]]);
    expect(offered).toStrictEqual(['Test Friend']);
    expect(damageOf(events)).toMatchObject([{ src: t.sc.id('Test Friend'), n: 4, combat: true }]);
    expect(t.life(1)).toBe(36);
  });
});
