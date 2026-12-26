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
    t.asked.push(prompt);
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

describe('several sources that deal damage at once (CR 120.1, 120.10)', () => {
  const beast = (name: string, pt: string, text = '') => written(name, 'Creature — Beast', '{2}', text, { pt });
  const volley = () => written('Test Volley', 'Sorcery', '{R}', 'Each creature you control deals damage equal to its power to target creature.');
  const breath = () => written('Test Breath', 'Sorcery', '{R}', 'Each creature you control deals 1 damage to target creature. If excess damage was dealt this way, you gain 5 life.');
  const guard = () => written('Test Guard', 'Instant', '{W}', 'Prevent the next 1 damage that would be dealt to target creature this turn.');

  it('"each creature you control deals damage equal to its power": each deals its own power', () => {
    expect(volley().extra.map((a) => [a.conf, isAutomatic(a)])).toStrictEqual([['understood', true]]);
    const t = playTable({ hands: [[volley()], []], battlefield: [[beast('Test Two', '2/2'), beast('Test Five', '5/5')], [beast('Test Wall', '0/20')]], libraries: [deck(), deck()] });
    const dealt = damageOf(t.cast(0, 'Test Volley', aimAt(['Test Wall']))).map((e) => [t.names([e.src])[0], e.n]).sort();
    expect(dealt).toStrictEqual([['Test Five', 5], ['Test Two', 2]]);
    expect(t.sc.find('Test Wall').damage).toBe(7);
  });

  it('"each creature deals damage equal to its power to itself": each one is dealt its own, by itself (CR 608.2h)', () => {
    const recoil = written('Test Recoil', 'Sorcery', '{R}', 'Each creature deals damage equal to its power to itself.');
    expect(recoil.extra.map((a) => [a.conf, isAutomatic(a)])).toStrictEqual([['understood', true]]);
    const t = playTable({ hands: [[recoil], []], battlefield: [[beast('Test Two', '2/9'), beast('Test Five', '5/9')], [beast('Test Three', '3/9')]], libraries: [deck(), deck()] });
    const dealt = damageOf(t.cast(0, 'Test Recoil')).map((e) => [t.names([e.src])[0], 'obj' in e.to ? t.names([e.to.obj])[0] : 'a player', e.n]).sort();
    expect(dealt).toStrictEqual([['Test Five', 'Test Five', 5], ['Test Three', 'Test Three', 3], ['Test Two', 'Test Two', 2]]);
    expect(['Test Two', 'Test Five', 'Test Three'].map((n) => t.sc.find(n).damage)).toStrictEqual([2, 5, 3]);
  });

  it('"each creature deals 1 damage to itself. Tap them": every one that was dealt damage is "them", not the first alone (CR 608.2c)', () => {
    const jolt = written('Test Jolt', 'Sorcery', '{R}', 'Each creature deals 1 damage to itself. Tap them.');
    expect(jolt.extra.map((a) => [a.conf, isAutomatic(a)])).toStrictEqual([['understood', true]]);
    const t = playTable({ hands: [[jolt], []], battlefield: [[beast('Test Two', '2/9'), beast('Test Five', '5/9')], [beast('Test Three', '3/9')]], libraries: [deck(), deck()] });
    t.cast(0, 'Test Jolt');
    expect(['Test Two', 'Test Five', 'Test Three'].map((n) => [t.sc.find(n).damage, t.sc.find(n).status.tapped])).toStrictEqual([[1, true], [1, true], [1, true]]);
  });

  it('"to itself" is the one dealing the damage also when a trigger spoke of another creature; "to that creature" is still the one that entered (CR 608.2h)', () => {
    const thorn = (to: string) => written('Test Thorn', 'Enchantment', '{R}', 'Whenever a creature you control enters, each creature you control deals 1 damage to ' + to + '.');
    const prick = written('Test Prick', 'Enchantment', '{R}', 'Whenever a creature you control enters, target creature deals 2 damage to itself.');
    for (const card of [thorn('itself'), thorn('that creature'), prick]) expect(card.extra.map((a) => [a.conf, isAutomatic(a)])).toStrictEqual([['understood', true]]);
    expect(explainAbility(thorn('itself').extra[0]!)).toBe('Whenever a creature you control enters, each creature you control deals 1 damage to itself.');
    const after = (card: CardSpec): number[] => {
      const t = playTable({ hands: [[beast('Test New', '3/9')], []], battlefield: [[card, beast('Test Two', '2/9'), beast('Test Five', '5/9')], [beast('Test Wall', '0/20')]], libraries: [deck(), deck()] });
      t.cast(0, 'Test New', aimAt(['Test Wall']));
      return ['Test Two', 'Test Five', 'Test New', 'Test Wall'].map((n) => t.sc.find(n).damage);
    };
    expect(after(thorn('itself'))).toStrictEqual([1, 1, 1, 0]);
    expect(after(thorn('that creature'))).toStrictEqual([0, 0, 3, 0]);
    expect(after(prick)).toStrictEqual([0, 0, 0, 2]);
  });

  it('"each Dragon you control deals 1 damage to itself. Tap them" with no Dragon: "them" is nothing, not the creature that entered', () => {
    const snare = () => written('Test Snare', 'Enchantment', '{R}', 'Whenever a creature you control enters, each Dragon you control deals 1 damage to itself. Tap them.');
    expect(snare().extra.map((a) => [a.conf, isAutomatic(a)])).toStrictEqual([['understood', true]]);
    const none = playTable({ hands: [[beast('Test New', '3/9')], []], battlefield: [[snare()], []], libraries: [deck(), deck()] });
    none.cast(0, 'Test New');
    expect([none.sc.find('Test New').damage, none.sc.find('Test New').status.tapped]).toStrictEqual([0, false]);
    // With a Dragon there, it is dealt the damage and tapped; the creature that entered is neither.
    const one = playTable({ hands: [[beast('Test New', '3/9')], []], battlefield: [[snare(), whelp('Test Whelp')], []], libraries: [deck(), deck()] });
    one.cast(0, 'Test New');
    expect(['Test Whelp', 'Test New'].map((n) => [one.sc.find(n).damage, one.sc.find(n).status.tapped])).toStrictEqual([[1, true], [0, false]]);
  });

  it('"its power" is each source\'s own also when something else was spoken of before: the creature that entered (CR 608.2h)', () => {
    const horn = written('Test Horn', 'Enchantment', '{R}', 'Whenever a creature you control enters, each creature you control deals damage equal to its power to target creature.');
    expect(horn.extra.map((a) => [a.conf, isAutomatic(a)])).toStrictEqual([['understood', true]]);
    const t = playTable({ hands: [[beast('Test Three', '3/3')], []], battlefield: [[horn, beast('Test Two', '2/2'), beast('Test Five', '5/5')], [beast('Test Wall', '0/20')]], libraries: [deck(), deck()] });
    const dealt = damageOf(t.cast(0, 'Test Three', aimAt(['Test Wall']))).map((e) => [t.names([e.src])[0], e.n]).sort();
    expect(dealt).toStrictEqual([['Test Five', 5], ['Test Three', 3], ['Test Two', 2]]);
    expect(t.sc.find('Test Wall').damage).toBe(10);
  });

  it('an amount that speaks of "it" in another way is each source\'s own too: "its power plus 1", "the number of +1/+1 counters on it" (CR 608.2h)', () => {
    const horn = (amount: string) => written('Test Horn', 'Enchantment', '{R}', 'Whenever a creature you control enters, each creature you control deals damage equal to ' + amount + ' to each opponent.');
    const dealtBy = (amount: string): unknown[] => {
      expect(horn(amount).extra.map((a) => [a.conf, isAutomatic(a)]), amount).toStrictEqual([['understood', true]]);
      const t = playTable({ hands: [[beast('Test New', '1/1')], []], battlefield: [[horn(amount), placed(beast('Test Big', '4/4'), { counters: { '+1/+1': 3 } })], []], libraries: [deck(), deck()] });
      const dealt = damageOf(t.cast(0, 'Test New')).map((e) => [t.names([e.src])[0], e.n]).sort();
      expect(t.asked.filter((p) => p.body.k === 'resolveByHand')).toStrictEqual([]);
      return dealt;
    };
    expect(dealtBy('its power plus 1')).toStrictEqual([['Test Big', 8], ['Test New', 2]]);
    // (A source that deals none deals no damage at all: CR 120.8.)
    expect(dealtBy('the number of +1/+1 counters on it')).toStrictEqual([['Test Big', 3]]);
  });

  it('with no source there, no excess damage "was dealt this way": what the mode before dealt is not counted', () => {
    const burn = () => written('Test Burn', 'Sorcery', '{R}', 'Choose one or both —\n• Test Burn deals 3 damage to target creature.\n• Each Dragon you control deals 1 damage to target creature. If excess damage was dealt this way, you gain 5 life.');
    expect(burn().extra.map((a) => [a.conf, isAutomatic(a)])).toStrictEqual([['understood', true]]);
    const bothModes: Chooser = (p) => (p.body.k === 'modes' ? { k: 'modes', modes: [0, 1] } : undefined);
    // No Dragon: the first mode deals 2 more than lethal to the Pup, the second deals nothing.
    const t = playTable({ hands: [[burn()], []], battlefield: [[beast('Test One', '1/1')], [beast('Test Pup', '1/1'), beast('Test Wall', '0/20')]], libraries: [deck(), deck()] });
    const dealt = damageOf(t.cast(0, 'Test Burn', (p, tt) => bothModes(p, tt) ?? aimAt(['Test Pup'], ['Test Wall'])(p, tt)));
    expect(dealt.map((e) => e.n)).toStrictEqual([3]);
    expect(t.sc.find('Test Pup').zone).toBe('graveyard');
    expect(t.life(0)).toBe(40);
    // With two Dragons the second mode deals 2 to a 1/1: 1 excess.
    const dragons = playTable({ hands: [[burn()], []], battlefield: [[whelp('Test Whelp A'), whelp('Test Whelp B')], [beast('Test Pup', '1/1'), beast('Test Cub', '1/1')]], libraries: [deck(), deck()] });
    dragons.cast(0, 'Test Burn', (p, tt) => bothModes(p, tt) ?? aimAt(['Test Pup'], ['Test Cub'])(p, tt));
    expect(dragons.life(0)).toBe(45);
  });

  it('damage that was prevented is no part of the excess: 1 of 2 prevented on a 1/1 is exactly lethal', () => {
    expect(breath().extra.map((a) => [a.conf, isAutomatic(a)])).toStrictEqual([['understood', true]]);
    const t = playTable({ hands: [[breath(), guard()], []], battlefield: [[beast('Test One', '1/1'), beast('Test Other', '1/1')], [beast('Test Pup', '1/1')]], libraries: [deck(), deck()] });
    t.cast(0, 'Test Guard', aimAt(['Test Pup']));
    const dealt = damageOf(t.cast(0, 'Test Breath', aimAt(['Test Pup'])));
    expect(dealt.map((e) => e.n)).toStrictEqual([1]);
    expect(t.sc.find('Test Pup').zone).toBe('graveyard');
    expect(t.life(0)).toBe(40);
  });

  it('without the prevention the second point is excess', () => {
    const t = playTable({ hands: [[breath()], []], battlefield: [[beast('Test One', '1/1'), beast('Test Other', '1/1')], [beast('Test Pup', '1/1')]], libraries: [deck(), deck()] });
    t.cast(0, 'Test Breath', aimAt(['Test Pup']));
    expect(t.life(0)).toBe(45);
  });

  it('two sources with deathtouch deal 1 each to a 4/4: together 2, and 1 was lethal (CR 702.2c)', () => {
    const t = playTable({ hands: [[breath()], []], battlefield: [[beast('Test Asp A', '1/1', 'Deathtouch'), beast('Test Asp B', '1/1', 'Deathtouch')], [beast('Test Big', '4/4')]], libraries: [deck(), deck()] });
    t.cast(0, 'Test Breath', aimAt(['Test Big']));
    expect(t.life(0)).toBe(45);
  });

  it('one source with deathtouch dealing 1 to a 4/4 is exactly lethal', () => {
    const t = playTable({ hands: [[breath()], []], battlefield: [[beast('Test Asp A', '1/1', 'Deathtouch')], [beast('Test Big', '4/4')]], libraries: [deck(), deck()] });
    t.cast(0, 'Test Breath', aimAt(['Test Big']));
    expect(t.sc.find('Test Big').zone).toBe('graveyard');
    expect(t.life(0)).toBe(40);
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

describe('"it deals 1 damage to each creature and each opponent" (CR 120.1, 608.2c)', () => {
  const pyre = (more = '') => written('Test Pyre', 'Enchantment', '{R}', 'Whenever another creature you control enters, it deals 1 damage to each creature and each opponent.' + more);
  const ox = (name: string) => written(name, 'Creature — Ox', '{3}', '', { pt: '2/5' });
  const cat = () => written('Test Cat', 'Creature — Cat', '{W}', 'Lifelink', { pt: '1/4' });
  const grove = () => written('Test Grove', 'Land — Forest', '', '');
  /** Seat 0 casts the Cat; returns how each life total changed and the damage on the three creatures. */
  const played = (mine: CardSpec[]): number[] => {
    const t = playTable({ battlefield: [[...mine, ox('My Ox')], [ox('Their Ox')]], hands: [[cat()], []], libraries: [deck(), deck()] });
    const before = [t.life(0), t.life(1)];
    t.cast(0, 'Test Cat');
    return [t.life(0) - before[0]!, t.life(1) - before[1]!, ...['Test Cat', 'My Ox', 'Their Ox'].map((n) => t.sc.find(n).damage)];
  };

  it('the creature that entered deals all of it: its lifelink counts the damage to the opponent too (CR 702.15b)', () => {
    expect(pyre().extra.map((a) => [a.conf, isAutomatic(a)])).toStrictEqual([['understood', true]]);
    // 1 to each of three creatures and 1 to the opponent, all from the Cat.
    expect(played([pyre()])).toStrictEqual([4, -1, 1, 1, 1]);
  });

  it('"If ..., it deals 3 damage to each creature and each opponent instead": still the creature that entered, once', () => {
    const more = ' If you control a Forest, it deals 3 damage to each creature and each opponent instead.';
    expect(pyre(more).extra.map((a) => [a.conf, isAutomatic(a)])).toStrictEqual([['understood', true]]);
    expect(played([pyre(more)])).toStrictEqual([4, -1, 1, 1, 1]);
    expect(played([pyre(more), grove()])).toStrictEqual([12, -3, 3, 3, 3]);
  });

  it('"that creature deals ..." is the same; a source said by name needs no mark', () => {
    const named = written('Test Pyre', 'Enchantment', '{R}', 'Whenever another creature you control enters, that creature deals 1 damage to each creature and each opponent.');
    expect(played([named])).toStrictEqual([4, -1, 1, 1, 1]);
    const own = written('Test Storm', 'Sorcery', '{1}', '~ deals 1 damage to each creature and each player. If you control a Forest, it deals 3 damage to each creature and each player instead.');
    expect(JSON.stringify(own.extra)).not.toContain('keepIt');
  });
});
