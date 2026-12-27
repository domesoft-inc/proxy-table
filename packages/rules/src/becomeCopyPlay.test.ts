// "~ becomes a copy of that card until end of turn" (CR 707.2, 707.9, 613.1a, 611.2a): a copy
// effect of layer 1 on the permanent. While it lasts the permanent is what it copies, with none of
// its own abilities; counters, damage and being tapped stay; nothing "enters"; it ends at cleanup.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { isAutomatic } from './effects.js';
import { legalActions } from './engine.js';
import type { GameEvent } from './events.js';
import type { Derived } from './state.js';
import { explainAbility } from './text/explain.js';
import { viewFor } from './view.js';
import { aimAt, both, pick, playTable, say, written, type Chooser, type PlayTable } from './testing/play.js';
import { basic, placed, type CardSpec } from './testing/scenario.js';

const d = (t: PlayTable, name: string): Derived => chars(t.sc.state, t.sc.lib, t.sc.id(name));
/** By id: for a permanent whose name changes. */
const dById = (t: PlayTable, id: string): Derived => chars(t.sc.state, t.sc.lib, id);
const kws = (x: Derived): string[] => x.abilities.flatMap((a) => (a.ir.kind === 'keyword' ? [a.ir.kw] : []));
const kinds = (x: Derived): string[] => x.abilities.map((a) => a.ir.kind);
const shuffles = (events: readonly GameEvent[]): number => events.filter((e) => e.e.k === 'shuffle').length;
const endTurn = (t: PlayTable): void => { const turn = t.sc.state.turn.number; t.d.run((s) => s.turn.number !== turn, 4000); };
const lands = (): CardSpec[] => Array.from({ length: 8 }, (_x, i) => basic('Mountain', 'My Mountain ' + i));
const deck = (tag: string): CardSpec[] => Array.from({ length: 6 }, (_x, i) => basic('Forest', 'Spare Forest ' + tag + i));

const wyrm = () => written('Test Wyrm', 'Legendary Creature — Elder Dragon', '{4}{R}{R}', 'Flying, trample\nWhen Test Wyrm enters, draw two cards.', { pt: '6/6' });
const drake = () => written('Test Drake', 'Creature — Dragon', '{2}{R}', 'Flying, haste', { pt: '3/2' });
const ogre = () => written('Test Ogre', 'Creature — Ogre', '{2}{R}', '', { pt: '3/3' });

describe('"{2}: Search your library for a Dragon permanent card and put it into your graveyard. If you do, ~ becomes a copy of that card until end of turn. Then shuffle."', () => {
  const scion = () => written('Test Scion', 'Legendary Creature — Dragon Avatar', '{W}{U}{B}{R}{G}',
    'Flying\n{2}: Search your library for a Dragon permanent card and put it into your graveyard. If you do, Test Scion becomes a copy of that card until end of turn. Then shuffle.', { pt: '4/4' });
  const charm = () => written('Test Charm', 'Tribal Instant — Dragon', '{R}', 'Draw a card.');
  const table = (more: { counters?: Record<string, number>; tapped?: boolean } = {}): PlayTable => playTable({
    battlefield: [[placed(scion(), more), ...lands()], []],
    libraries: [[wyrm(), drake(), ogre(), charm(), ...deck('a')], deck('b')],
  });
  const offeredNames = (seen: string[]): Chooser => (prompt, t) => { if (prompt.body.k === 'chooseObjects') seen.push(...t.names(prompt.body.from).sort()); return undefined; };

  it('reads whole', () => {
    const a = scion().extra[1]!;
    expect([a.conf, isAutomatic(a)]).toStrictEqual(['understood', true]);
    expect(explainAbility(a)).toBe('{2}: Search your library for a Dragon permanent card, put it into your graveyard. If you do, ~ becomes a copy of it until end of turn. Shuffle your library.');
  });

  it('it becomes the Dragon found: name, types, size and abilities, and no ability of its own; nothing enters; one shuffle; at end of turn it is itself again', () => {
    const t = table();
    const id = t.sc.id('Test Scion');
    const hand = t.hand(0).length;
    const seen: string[] = [];
    const events = t.activate(0, 'Test Scion', 1, both(offeredNames(seen), pick('Test Wyrm')));
    // Dragon permanent cards only: not the Ogre, not the Dragon instant.
    expect(seen).toStrictEqual(['Test Drake', 'Test Wyrm']);
    expect(t.sc.find('Test Wyrm', { zone: 'graveyard' }).zone).toBe('graveyard');
    const now = dById(t, id);
    expect([now.name, now.power, now.toughness, now.supertypes, now.subtypes, now.manaValue]).toStrictEqual(['Test Wyrm', 6, 6, ['legendary'], ['Elder', 'Dragon'], 6]);
    expect(kws(now).sort()).toStrictEqual(['flying', 'trample']);
    // The search-and-copy ability is gone with the rest of what it was (CR 707.2).
    expect(kinds(now)).not.toContain('activated');
    expect(legalActions(t.sc.state, t.sc.lib, 0).some((h) => h.action.t === 'activate' && h.obj === id)).toBe(false);
    // Becoming a copy is not entering: "When Test Wyrm enters" did not trigger.
    expect(t.hand(0)).toHaveLength(hand);
    expect(shuffles(events)).toBe(1);
    expect(t.sc.state.objects[id]?.zone).toBe('battlefield');
    endTurn(t);
    const after = dById(t, id);
    expect([after.name, after.power, after.toughness]).toStrictEqual(['Test Scion', 4, 4]);
    expect(kinds(after)).toContain('activated');
  });

  it('the view says so to every seat: the copied name in the reading, the card it is by itself in def, and that it is a copy, until the turn ends', () => {
    const t = table();
    const id = t.sc.id('Test Scion');
    const seenBy = (seat: number | null) => viewFor(t.sc.state, t.sc.lib, seat).battlefield.find((o) => o.id === id)!;
    expect(seenBy(1).rules).not.toHaveProperty('copy');
    t.activate(0, 'Test Scion', 1, pick('Test Wyrm'));
    // A permanent is public, and so is what it is a copy of (CR 707.2): the same for its controller, an opponent and a watcher.
    for (const seat of [0, 1, null]) {
      const o = seenBy(seat);
      expect([o.def?.name, o.rules?.name, o.rules?.copy]).toStrictEqual(['Test Scion', 'Test Wyrm', true]);
    }
    endTurn(t);
    expect([seenBy(1).def?.name, seenBy(1).rules?.name]).toStrictEqual(['Test Scion', 'Test Scion']);
    expect(seenBy(1).rules).not.toHaveProperty('copy');
  });

  it('counters and being tapped are not copied over: they stay', () => {
    const t = table({ counters: { '+1/+1': 2 }, tapped: true });
    const id = t.sc.id('Test Scion');
    t.activate(0, 'Test Scion', 1, pick('Test Drake'));
    const now = dById(t, id);
    expect([now.name, now.power, now.toughness, now.tapped]).toStrictEqual(['Test Drake', 5, 4, true]);
    expect(kws(now).sort()).toStrictEqual(['flying', 'haste']);
  });

  it('finding nothing: it stays what it is, and the library is still shuffled', () => {
    const t = table();
    const id = t.sc.id('Test Scion');
    const events = t.activate(0, 'Test Scion', 1);
    expect(dById(t, id).name).toBe('Test Scion');
    expect(shuffles(events)).toBe(1);
    expect(t.asked.filter((p) => p.body.k === 'resolveByHand')).toStrictEqual([]);
  });

  it('as a trigger about a Dragon that entered, with nothing to find: it does not become a copy of that Dragon', () => {
    const herald = () => written('Test Herald', 'Legendary Creature — Dragon Avatar', '{3}',
      'Whenever another Dragon you control enters, search your library for a Dragon permanent card and put it into your graveyard. If you do, Test Herald becomes a copy of that card until end of turn. Then shuffle.', { pt: '4/4' });
    expect(herald().extra.map((a) => [a.conf, isAutomatic(a)])).toStrictEqual([['understood', true]]);
    // An empty library, and a library with no Dragon in it.
    for (const mine of [[], [ogre(), ...deck('a')]]) {
      const t = playTable({ hands: [[drake()], []], battlefield: [[herald(), ...lands()], []], libraries: [mine, deck('b')] });
      const id = t.sc.id('Test Herald');
      const events = t.cast(0, 'Test Drake');
      expect(t.sc.find('Test Drake').zone).toBe('battlefield');
      expect(dById(t, id).name).toBe('Test Herald');
      expect(shuffles(events)).toBe(1);
      expect(t.asked.filter((p) => p.body.k === 'resolveByHand')).toStrictEqual([]);
    }
  });

  it('"Then each player shuffles" after a search: the searcher shuffles once, and every other player still shuffles (CR 701.24)', () => {
    const call = () => written('Test Call', 'Sorcery', '{G}', 'Search your library for a creature card and put it into your graveyard. Then each player shuffles.');
    expect(call().extra.map((a) => [a.conf, isAutomatic(a)])).toStrictEqual([['understood', true]]);
    const t = playTable({ players: 3, hands: [[call()], [], []], libraries: [[ogre(), ...deck('a')], deck('b'), deck('c')] });
    const events = t.cast(0, 'Test Call', pick('Test Ogre'));
    expect(t.sc.find('Test Ogre').zone).toBe('graveyard');
    expect(events.flatMap((e) => (e.e.k === 'shuffle' ? [e.e.seat] : [])).sort()).toStrictEqual([0, 1, 2]);
  });

  it('activated twice before either resolves: both resolve, and the one that resolves last says what it is', () => {
    const t = table();
    const id = t.sc.id('Test Scion');
    const begin = (): void => {
      t.d.act(0, { t: 'activate', obj: id, ability: 1 });
      for (let i = 0; i < 20 && t.sc.state.pending; i++) {
        const p = t.sc.state.pending.prompts[0]!;
        t.d.act(p.seat, { t: 'answer', prompt: p.id, answer: p.default });
      }
    };
    begin();
    begin();
    expect(t.sc.state.zones.stack).toHaveLength(2);
    let n = 0;
    // The second activation resolves first and finds the Drake; the first then finds the Wyrm.
    t.settle((prompt, tt) => (prompt.body.k === 'chooseObjects' ? pick(n++ === 0 ? 'Test Drake' : 'Test Wyrm')(prompt, tt) : undefined));
    expect(n).toBe(2);
    expect(dById(t, id).name).toBe('Test Wyrm');
    expect([t.sc.find('Test Drake').zone, t.sc.find('Test Wyrm', { zone: 'graveyard' }).zone]).toStrictEqual(['graveyard', 'graveyard']);
  });
});

describe('"you may have ~ become a copy of it until end of turn, except its name is ~ and it is legendary in addition to its other types"', () => {
  const sarkhan = () => written('Test Flamecaller', 'Legendary Planeswalker — Flamecaller', '{1}{U}{R}',
    "Dragon spells you cast cost {1} less to cast.\nWhenever a Dragon you control enters, you may have Test Flamecaller become a copy of it until end of turn, except its name is Test Flamecaller and it's legendary in addition to its other types.", { loyalty: '5' });
  const snuff = () => written('Test Snuff', 'Instant', '{B}', 'Destroy target creature.');
  const table = (hand: CardSpec[], theirs: CardSpec[] = []): PlayTable => playTable({
    hands: [hand, theirs], battlefield: [[placed(sarkhan(), { counters: { loyalty: 5 } }), ...lands()], [basic('Swamp', 'Their Swamp')]], libraries: [deck('a'), deck('b')],
  });

  it('reads whole', () => {
    const a = sarkhan().extra[1]!;
    expect([a.conf, isAutomatic(a)]).toStrictEqual(['understood', true]);
    expect(explainAbility(a)).toBe("Whenever a Dragon you control enters, you may have ~ become a copy of it until end of turn, except its name is ~ and it's legendary in addition to its other types.");
  });

  it('it becomes that Dragon with its own name, legendary as well, keeps its loyalty counters, and is a planeswalker again next turn', () => {
    const t = table([drake()]);
    const id = t.sc.id('Test Flamecaller');
    t.cast(0, 'Test Drake', say(true));
    const now = dById(t, id);
    expect([now.name, now.types, now.supertypes, now.subtypes, now.power, now.toughness]).toStrictEqual(['Test Flamecaller', ['creature'], ['legendary'], ['Dragon'], 3, 2]);
    expect(kws(now).sort()).toStrictEqual(['flying', 'haste']);
    // No loyalty ability and no ability of its own while it is the Dragon.
    expect(kinds(now).filter((k) => k !== 'keyword')).toStrictEqual([]);
    expect(now.counters.loyalty).toBe(5);
    expect(d(t, 'Test Drake').name).toBe('Test Drake');
    endTurn(t);
    const after = dById(t, id);
    expect([after.name, after.types, after.loyalty]).toStrictEqual(['Test Flamecaller', ['planeswalker'], 5]);
    expect(t.sc.state.objects[id]?.zone).toBe('battlefield');
  });

  it('declining leaves it as it is; a creature that is no Dragon does not ask', () => {
    const t = table([drake(), ogre()]);
    const id = t.sc.id('Test Flamecaller');
    t.cast(0, 'Test Drake', say(false));
    expect(dById(t, id).types).toStrictEqual(['planeswalker']);
    const asked = t.asked.length;
    t.cast(0, 'Test Ogre', say(true));
    expect(t.asked.slice(asked).filter((p) => p.body.k === 'yesNo')).toStrictEqual([]);
    expect(dById(t, id).types).toStrictEqual(['planeswalker']);
  });

  it('copying a legendary Dragon: both stay (the names differ), and its "when this enters" does not trigger for the copy', () => {
    const t = table([wyrm()]);
    const id = t.sc.id('Test Flamecaller');
    t.cast(0, 'Test Wyrm', say(true));
    // Two cards drawn, once: by the Wyrm that really entered.
    expect(t.hand(0)).toHaveLength(2);
    const now = dById(t, id);
    expect([now.name, now.supertypes, now.subtypes, now.power]).toStrictEqual(['Test Flamecaller', ['legendary'], ['Elder', 'Dragon'], 6]);
    expect([t.sc.find('Test Wyrm').zone, t.sc.state.objects[id]?.zone]).toStrictEqual(['battlefield', 'battlefield']);
  });

  it('the Dragon destroyed in response: it is still copied, as the card it was', () => {
    const t = table([drake()], [snuff()]);
    const id = t.sc.id('Test Flamecaller');
    t.d.act(0, { t: 'cast', obj: t.sc.id('Test Drake'), face: 'front' });
    let done = false;
    for (let i = 0; i < 200; i++) {
      const s = t.sc.state;
      const drakeHere = Object.values(s.objects).some((o) => o.zone === 'battlefield' && t.names([o.id])[0] === 'Test Drake');
      if (!done && drakeHere && s.zones.stack.length === 1 && !s.pending && s.turn.priority === 1) {
        done = true;
        t.cast(1, 'Test Snuff', both(aimAt(['Test Drake']), say(true)));
        break;
      }
      const p = s.pending?.prompts[0];
      if (p) t.d.act(p.seat, { t: 'answer', prompt: p.id, answer: p.default });
      else if (s.turn.priority !== null) t.d.pass(s.turn.priority);
      else break;
    }
    expect(done).toBe(true);
    expect(t.sc.find('Test Drake').zone).toBe('graveyard');
    const now = dById(t, id);
    expect([now.name, now.types, now.power, now.toughness]).toStrictEqual(['Test Flamecaller', ['creature'], 3, 2]);
  });

  it('a Dragon token destroyed in response: what it was is not known any more, so the players are asked to do it by hand', () => {
    const hatch = () => written('Test Hatch', 'Sorcery', '{R}', 'Create a 4/4 red Dragon creature token with flying.');
    const t = table([hatch()], [snuff()]);
    const id = t.sc.id('Test Flamecaller');
    t.d.act(0, { t: 'cast', obj: t.sc.id('Test Hatch'), face: 'front' });
    let done = false;
    for (let i = 0; i < 200; i++) {
      const s = t.sc.state;
      const token = Object.values(s.objects).find((o) => o.zone === 'battlefield' && o.kind === 'token');
      // The trigger is on the stack and the opponent has priority.
      if (token && s.zones.stack.length === 1 && !s.pending && s.turn.priority === 1) {
        done = true;
        t.d.act(1, { t: 'cast', obj: t.sc.id('Test Snuff'), face: 'front' });
        t.settle(both((p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: token.id }]] } : undefined), say(true)));
        break;
      }
      const p = s.pending?.prompts[0];
      if (p) t.d.act(p.seat, { t: 'answer', prompt: p.id, answer: p.default });
      else if (s.turn.priority !== null) t.d.pass(s.turn.priority);
      else break;
    }
    expect(done).toBe(true);
    expect(Object.values(t.sc.state.objects).some((o) => o.kind === 'token')).toBe(false);
    expect(t.asked.filter((p) => p.body.k === 'resolveByHand')).toHaveLength(1);
    expect(dById(t, id).types).toStrictEqual(['planeswalker']);
  });

  it('a Dragon that had become a copy of something else and was then destroyed: its own card is not what it was, so the players do it by hand (CR 608.2h, 707.2)', () => {
    const mirror = () => written('Test Mirrorwing', 'Creature — Dragon', '{2}{U}', '{1}: Test Mirrorwing becomes a copy of target creature until end of turn.', { pt: '2/2' });
    const t = playTable({ hands: [[mirror()], [snuff()]], battlefield: [[placed(sarkhan(), { counters: { loyalty: 5 } }), ogre()], []], libraries: [deck('a'), deck('b')] });
    const id = t.sc.id('Test Flamecaller');
    const answer = (choose: Chooser = () => undefined): void => {
      while (t.sc.state.pending) { const p = t.sc.state.pending.prompts[0]!; t.d.act(p.seat, { t: 'answer', prompt: p.id, answer: choose(p, t) ?? p.default }); }
    };
    /** Both players pass once: what is on top of the stack resolves. */
    const resolveTop = (): void => { t.d.pass(t.sc.state.turn.priority!); if (!t.sc.state.pending) t.d.pass(t.sc.state.turn.priority!); answer(); };
    t.d.act(0, { t: 'cast', obj: t.sc.id('Test Mirrorwing'), face: 'front' });
    answer();
    resolveTop();
    // The trigger waits on the stack; in response the Dragon becomes a copy of the Ogre.
    const dragon = t.sc.id('Test Mirrorwing');
    t.d.act(0, { t: 'activate', obj: dragon, ability: 0 });
    answer(aimAt(['Test Ogre']));
    resolveTop();
    expect([t.sc.state.zones.stack.length, dById(t, dragon).name]).toStrictEqual([1, 'Test Ogre']);
    t.d.pass(0);
    t.d.act(1, { t: 'cast', obj: t.sc.id('Test Snuff'), face: 'front' });
    answer((p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: dragon }]] } : undefined));
    resolveTop();
    expect(t.sc.find('Test Mirrorwing').zone).toBe('graveyard');
    t.settle(say(true));
    // Not a copy of the printed Mirrorwing: it was an Ogre as it left.
    expect(t.asked.filter((p) => p.body.k === 'resolveByHand')).toHaveLength(1);
    expect(dById(t, id).types).toStrictEqual(['planeswalker']);
  });

  it('a Dragon that had become a copy of something of its own mana cost, keeping its own name, and was then destroyed: by hand all the same (CR 608.2h, 707.2, 707.9b)', () => {
    const mirror = () => written('Test Mirrorwing', 'Creature — Dragon', '{2}{R}', '{1}: Test Mirrorwing becomes a copy of target creature until end of turn, except its name is Test Mirrorwing.', { pt: '2/2' });
    expect(mirror().extra.map((a) => [a.conf, isAutomatic(a)])).toStrictEqual([['understood', true]]);
    const t = playTable({ hands: [[mirror()], [snuff()]], battlefield: [[placed(sarkhan(), { counters: { loyalty: 5 } }), ogre()], []], libraries: [deck('a'), deck('b')] });
    const id = t.sc.id('Test Flamecaller');
    const answer = (choose: Chooser = () => undefined): void => {
      while (t.sc.state.pending) { const p = t.sc.state.pending.prompts[0]!; t.d.act(p.seat, { t: 'answer', prompt: p.id, answer: choose(p, t) ?? p.default }); }
    };
    const resolveTop = (): void => { t.d.pass(t.sc.state.turn.priority!); if (!t.sc.state.pending) t.d.pass(t.sc.state.turn.priority!); answer(); };
    t.d.act(0, { t: 'cast', obj: t.sc.id('Test Mirrorwing'), face: 'front' });
    answer();
    resolveTop();
    const dragon = t.sc.id('Test Mirrorwing');
    t.d.act(0, { t: 'activate', obj: dragon, ability: 0 });
    answer(aimAt(['Test Ogre']));
    resolveTop();
    // An Ogre in all but name: the name and the mana cost are the ones its own card has.
    const was = dById(t, dragon);
    expect([t.sc.state.zones.stack.length, was.name, was.subtypes, was.power, was.manaCost]).toStrictEqual([1, 'Test Mirrorwing', ['Ogre'], 3, d(t, 'Test Ogre').manaCost]);
    t.d.pass(0);
    t.d.act(1, { t: 'cast', obj: t.sc.id('Test Snuff'), face: 'front' });
    answer((p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: dragon }]] } : undefined));
    resolveTop();
    expect(t.sc.find('Test Mirrorwing').zone).toBe('graveyard');
    t.settle(say(true));
    // Not a copy of the printed Mirrorwing (a 2/2 Dragon): it was a 3/3 Ogre as it left.
    expect(t.asked.filter((p) => p.body.k === 'resolveByHand')).toHaveLength(1);
    expect(dById(t, id).types).toStrictEqual(['planeswalker']);
  });
});

describe('"~ becomes a copy of target creature until end of turn. It gains haste until end of turn."', () => {
  const shifter = () => written('Test Shifter', 'Creature — Shapeshifter', '{1}{U}', '{1}: Test Shifter becomes a copy of target creature until end of turn. It gains haste until end of turn.', { pt: '1/1' });

  it('"it" is the permanent that became the copy: it has haste, and the creature copied has not', () => {
    expect(shifter().extra.map((a) => [a.conf, isAutomatic(a)])).toStrictEqual([['understood', true]]);
    const t = playTable({ battlefield: [[shifter()], [ogre()]], libraries: [deck('a'), deck('b')] });
    const id = t.sc.id('Test Shifter');
    t.activate(0, 'Test Shifter', 0, aimAt(['Test Ogre']));
    const now = dById(t, id);
    expect([now.name, now.power, kws(now)]).toStrictEqual(['Test Ogre', 3, ['haste']]);
    expect(kws(dById(t, t.sc.id('Test Ogre')))).toStrictEqual([]);
  });
});

describe('"Target creature becomes a copy of another target creature until end of turn."', () => {
  const shift = () => written('Test Shift', 'Instant', '{R}', 'Target creature becomes a copy of another target creature until end of turn.');

  it('asks for two targets, one for each creature, and the first becomes a copy of the second', () => {
    const t = playTable({ hands: [[shift()], []], battlefield: [[ogre(), ...lands()], [drake()]], libraries: [deck('a'), deck('b')] });
    const id = t.sc.id('Test Ogre');
    t.cast(0, 'Test Shift', aimAt(['Test Ogre'], ['Test Drake']));
    const asked = t.asked.flatMap((p) => (p.body.k === 'targets' ? [p.body.reqs.map((r) => r.text)] : []));
    expect(asked).toStrictEqual([['target creature', 'another target creature']]);
    const now = dById(t, id);
    expect([now.name, now.power, now.toughness, kws(now).sort()]).toStrictEqual(['Test Drake', 3, 2, ['flying', 'haste']]);
    expect(d(t, 'Test Drake').name).toBe('Test Drake');
  });
});

describe('"except its name is ~" is said of the source', () => {
  it('is read when the source becomes the copy, and left by hand when another permanent does', () => {
    const own = written('Test Mirror', 'Artifact Creature — Shapeshifter', '{3}', '{2}: Test Mirror becomes a copy of target creature until end of turn, except its name is Test Mirror.', { pt: '1/1' });
    expect(own.extra.map((a) => [a.conf, isAutomatic(a)])).toStrictEqual([['understood', true]]);
    const other = written('Test Mirror', 'Artifact Creature — Shapeshifter', '{3}', '{2}: Target creature becomes a copy of Test Mirror until end of turn, except its name is Test Mirror.', { pt: '1/1' });
    expect(other.extra.map((a) => [a.conf, isAutomatic(a)])).toStrictEqual([['none', false]]);
    expect(JSON.stringify(other.extra)).not.toContain('keepName');
  });
});
