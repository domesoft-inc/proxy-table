// Rules about players, played: each rule is written on an invented card, read by the text compiler
// and seen in both directions through engine.apply: with the rule in force the thing is neither
// offered (legalActions) nor done (apply, effects), without it the same play works, and a fix is
// never stopped (CR 101.2, 119.7, 119.8, 121.3, 601.3, 602.5, 614.17, 701.21, 701.23, 702.11).
import { describe, expect, it } from 'vitest';
import { legalActions } from './engine.js';
import type { GameEvent } from './events.js';
import { aimAt, both, fight, pick, playTable, say, written, type PlayTable, readCard } from './testing/play.js';
import { basic, type CardSpec } from './testing/scenario.js';

/** A written card every ability of which the engine carries out by itself. */
const named = (card: CardSpec, name: string): CardSpec => ({ ...card, card: { ...card.card, name } });
const colored = (card: CardSpec, colors: string[]): CardSpec => ({ ...card, card: { ...card.card, colors } } as CardSpec);
const vanilla = (name: string, pt: string, type = 'Creature — Bear') => written(name, type, '{1}{G}', '', { pt });
const offered = (t: PlayTable, seat: number, kind: string, name?: string): boolean =>
  legalActions(t.sc.state, t.sc.lib, seat).some((h) => h.action.t === kind && (name === undefined || h.obj === t.sc.id(name)));
/** A library that lasts a few turns: basic lands with names of their own. */
const deck = (tag: string): CardSpec[] => Array.from({ length: 12 }, (_x, i) => basic('Forest', tag + ' Wood ' + (i + 1)));
const notes = (events: readonly GameEvent[]): string[] => events.flatMap((e) => (e.e.k === 'note' ? [e.e.text] : []));
const fix = (t: PlayTable, seat: number, op: Parameters<PlayTable['d']['act']>[1] extends infer A ? (A extends { t: 'fix'; op: infer O } ? O : never) : never) => t.d.act(seat, { t: 'fix', op });

const balm = readCard('Test Balm', 'Instant', '{W}', 'You gain 3 life.');
const zap = readCard('Test Zap', 'Instant', '{R}', 'Test Zap deals 2 damage to any target.');
const insight = readCard('Test Insight', 'Instant', '{U}', 'Draw two cards.');

describe('"players can\'t gain life" (CR 119.7)', () => {
  const blight = readCard('Test Blight', 'Enchantment', '{2}{B}', "Players can't gain life.");
  const priest = readCard('Test Priest', 'Creature — Cleric', '{1}{W}', 'Lifelink', '2/2');

  it('a spell that says to gain life gains nothing, nor does lifelink; without the rule both do', () => {
    const t = playTable({ hands: [[balm], []], battlefield: [[priest], [blight]] });
    t.cast(0, 'Test Balm');
    expect(t.life(0)).toBe(40);
    fight(t, [['Test Priest', 1]]);
    expect([t.life(0), t.life(1)]).toStrictEqual([40, 38]);
    const free = playTable({ hands: [[balm], []], battlefield: [[priest], []] });
    free.cast(0, 'Test Balm');
    fight(free, [['Test Priest', 1]]);
    expect([free.life(0), free.life(1)]).toStrictEqual([45, 38]);
  });

  it('a fix still sets a life total', () => {
    const t = playTable({ battlefield: [[], [blight]] });
    fix(t, 0, { op: 'life', seat: 0, set: 47 });
    expect(t.life(0)).toBe(47);
  });

  it('for a turn only: "your opponents can\'t gain life this turn" ends with the turn', () => {
    const curse = readCard('Test Curse', 'Instant', '{B}', "Your opponents can't gain life this turn.");
    const t = playTable({ hands: [[curse], [balm, named(balm, 'Later Balm')]], libraries: [deck('My'), deck('Their')] });
    t.cast(0, 'Test Curse');
    t.d.pass(0);
    t.cast(1, 'Test Balm');
    expect(t.life(1)).toBe(40);
    t.d.run((s) => s.turn.active === 1 && s.turn.step === 'main1' && s.turn.priority === 1);
    expect(t.sc.state.playerRules ?? []).toStrictEqual([]);
    fix(t, 1, { op: 'addMana', seat: 1, mana: ['W'] });
    t.cast(1, 'Later Balm');
    expect(t.life(1)).toBe(43);
  });
});

describe('"players can\'t draw cards", "can\'t draw more than one card each turn" (CR 121.3)', () => {
  const drought = readCard('Test Drought', 'Enchantment', '{2}{U}', "Players can't draw cards.");
  const miser = readCard('Test Miser', 'Creature — Advisor', '{1}{U}', "Each opponent can't draw more than one card each turn.", '1/3');
  const library = [basic('Forest'), basic('Island'), basic('Swamp'), basic('Plains')];

  it('an effect draws nothing and says why; without the rule it draws', () => {
    const t = playTable({ hands: [[insight], []], libraries: [library, library], battlefield: [[], [drought]] });
    const events = t.cast(0, 'Test Insight');
    expect(t.hand(0)).toHaveLength(0);
    expect(notes(events).join(' ')).toContain("can't draw");
    const free = playTable({ hands: [[insight], []], libraries: [library, library] });
    free.cast(0, 'Test Insight');
    expect(free.hand(0)).toHaveLength(2);
  });

  it('the draw step draws nothing, and an empty library is no loss, because no draw was attempted (CR 704.5b)', () => {
    const t = playTable({ libraries: [library, []], battlefield: [[drought], []] });
    t.d.run((s) => s.turn.active === 1 && s.turn.step === 'main1');
    expect(t.hand(1)).toHaveLength(0);
    expect(t.sc.state.players[1]?.status).toBe('playing');
    const free = playTable({ libraries: [library, []] });
    free.d.run((s) => s.stage !== 'playing' || (s.turn.active === 1 && s.turn.step === 'main1'));
    expect(free.sc.state.players[1]?.status).not.toBe('playing');
  });

  it('a fix still draws', () => {
    const t = playTable({ libraries: [library, library], battlefield: [[drought], []] });
    fix(t, 0, { op: 'draw', seat: 0, n: 2 });
    expect(t.hand(0)).toHaveLength(2);
  });

  it('one card each turn: the second card of an opponent stays in the library, the controller draws freely', () => {
    const mine = playTable({ hands: [[insight], []], libraries: [library, library], battlefield: [[miser], []] });
    mine.cast(0, 'Test Insight');
    expect(mine.hand(0)).toHaveLength(2);
    const t = playTable({ turn: { active: 1, priority: 1 }, hands: [[], [named(insight, 'Their Insight'), named(insight, 'Second Insight')]], libraries: [library, library], battlefield: [[miser], []] });
    t.cast(1, 'Their Insight');
    expect(t.hand(1)).toHaveLength(2);   // the other Insight and one card drawn
    t.cast(1, 'Second Insight');
    expect(t.hand(1)).toHaveLength(1);
  });
});

describe('"players can\'t search libraries" (CR 701.23)', () => {
  const fog = readCard('Test Fog Bank', 'Enchantment', '{1}{U}', "Players can't search libraries.");
  const seek = readCard('Test Seek', 'Sorcery', '{G}', 'Search your library for a basic land card, put it into your hand, then shuffle.');
  const library = [basic('Forest'), vanilla('Test Bear', '2/2')];

  it('the search finds nothing, the library is still shuffled; without the rule the card is found', () => {
    const t = playTable({ hands: [[seek], []], libraries: [library, []], battlefield: [[], [fog]] });
    const events = t.cast(0, 'Test Seek', pick('Forest'));
    expect(t.asked.some((p) => p.body.k === 'chooseObjects')).toBe(false);
    expect(t.hand(0)).toHaveLength(0);
    expect(events.filter((e) => e.e.k === 'shuffle')).toHaveLength(1);
    const free = playTable({ hands: [[seek], []], libraries: [library, []] });
    free.cast(0, 'Test Seek', pick('Forest'));
    expect(free.names(free.hand(0))).toStrictEqual(['Forest']);
  });
});

describe('"you can\'t get poison counters", "creatures you control can\'t get -1/-1 counters" (CR 614.17, 120.3)', () => {
  const ward = readCard('Test Amulet', 'Artifact', '{2}', "You can't get poison counters.\nCreatures you control can't get -1/-1 counters.");
  const viper = readCard('Their Viper', 'Creature — Snake', '{1}{B}', 'Infect', '2/2');
  const wilt = readCard('Test Wilt', 'Instant', '{B}', 'Put a -1/-1 counter on target creature.');
  const table = (withWard: boolean) => playTable({
    turn: { active: 1, priority: 1 }, hands: [[], [wilt]],
    battlefield: [[...(withWard ? [ward] : []), vanilla('Test Bear', '2/4')], [viper, named(viper, 'Second Viper')]],
  });

  it('infect damage gives the player no poison and the creature no counters; a "put a counter" effect puts none', () => {
    const t = table(true);
    t.cast(1, 'Test Wilt', aimAt(['Test Bear']));
    expect(t.sc.find('Test Bear').counters['-1/-1'] ?? 0).toBe(0);
    fight(t, [['Their Viper', 0], ['Second Viper', 0]], [['Test Bear', 'Their Viper']]);
    expect(t.sc.state.players[0]?.poison).toBe(0);
    expect(t.sc.find('Test Bear').counters['-1/-1'] ?? 0).toBe(0);
    expect(t.life(0)).toBe(40);   // infect deals no loss of life either (CR 702.90b)
  });

  it('without the rule all of them arrive, and under it a fix still puts counters', () => {
    const free = table(false);
    free.cast(1, 'Test Wilt', aimAt(['Test Bear']));
    fight(free, [['Their Viper', 0], ['Second Viper', 0]], [['Test Bear', 'Their Viper']]);
    expect(free.sc.state.players[0]?.poison).toBe(2);
    expect(free.sc.find('Test Bear').counters['-1/-1']).toBe(3);
    const t = table(true);
    fix(t, 0, { op: 'counters', on: { player: 0 }, kind: 'poison', delta: 2 });
    fix(t, 0, { op: 'counters', on: { obj: t.sc.id('Test Bear') }, kind: '-1/-1', delta: 1 });
    expect(t.sc.state.players[0]?.poison).toBe(2);
    expect(t.sc.find('Test Bear').counters['-1/-1']).toBe(1);
  });
});

describe('"can\'t cast": a number of spells each turn, a kind of spell, for a while (CR 601.3)', () => {
  const edict = readCard('Test Edict', 'Enchantment', '{1}{W}', "Your opponents can't cast more than one spell each turn.");
  const hush = readCard('Test Stillness', 'Enchantment', '{2}{W}', "Players can't cast noncreature spells.");

  it('the second spell of the turn is neither offered nor accepted; the controller casts on; a fix puts it on the stack anyway', () => {
    const mine = playTable({ hands: [[zap, named(zap, 'My Second Zap')], []], battlefield: [[edict], []] });
    mine.cast(0, 'Test Zap', aimAt([1]));
    expect(offered(mine, 0, 'cast', 'My Second Zap')).toBe(true);
    mine.cast(0, 'My Second Zap', aimAt([1]));
    expect(mine.life(1)).toBe(36);
    const t = playTable({ turn: { active: 1, priority: 1 }, hands: [[], [named(zap, 'Their Zap'), named(zap, 'Their Second Zap')]], battlefield: [[edict], []] });
    expect(offered(t, 1, 'cast', 'Their Zap')).toBe(true);
    t.cast(1, 'Their Zap', aimAt([0]));
    expect(offered(t, 1, 'cast', 'Their Second Zap')).toBe(false);
    expect(t.d.refuse(1, { t: 'cast', obj: t.sc.id('Their Second Zap'), face: 'front' })).toContain("can't cast more than 1 spell");
    fix(t, 1, { op: 'move', obj: t.sc.id('Their Second Zap'), to: 'stack', pos: 'top', controller: 1, tapped: false });
    expect(t.sc.find('Their Second Zap').zone).toBe('stack');
  });

  it('without the rule the second spell is cast', () => {
    const t = playTable({ turn: { active: 1, priority: 1 }, hands: [[], [named(zap, 'Their Zap'), named(zap, 'Their Second Zap')]] });
    t.cast(1, 'Their Zap', aimAt([0]));
    t.cast(1, 'Their Second Zap', aimAt([0]));
    expect(t.life(0)).toBe(36);
  });

  it('noncreature spells: the instant is refused, the creature is cast', () => {
    const t = playTable({ hands: [[zap, vanilla('Test Bear', '2/2')], []], battlefield: [[], [hush]] });
    expect(offered(t, 0, 'cast', 'Test Zap')).toBe(false);
    expect(t.d.refuse(0, { t: 'cast', obj: t.sc.id('Test Zap'), face: 'front' })).toContain("can't cast that");
    expect(offered(t, 0, 'cast', 'Test Bear')).toBe(true);
    t.cast(0, 'Test Bear');
    expect(t.sc.find('Test Bear').zone).toBe('battlefield');
  });

  it('"target opponent can\'t cast spells with mana value 4 or greater until your next turn": only those, only until then', () => {
    const gag = readCard('Test Gag Order', 'Sorcery', '{1}{W}', "Target opponent can't cast spells with mana value 4 or greater until your next turn.");
    const giant = written('Their Giant', 'Creature — Giant', '{3}{R}', 'Flash', { pt: '4/4' });
    const imp = written('Their Imp', 'Creature — Imp', '{R}', 'Flash', { pt: '1/1' });
    const t = playTable({ hands: [[gag], [giant, imp]], libraries: [deck('My'), deck('Their')] });
    const mana = (seat: number) => fix(t, seat, { op: 'addMana', seat, mana: ['R', 'R', 'R', 'R'] });
    t.cast(0, 'Test Gag Order', aimAt([1]));
    t.d.pass(0);
    expect([offered(t, 1, 'cast', 'Their Giant'), offered(t, 1, 'cast', 'Their Imp')]).toStrictEqual([false, true]);
    t.d.run((s) => s.turn.active === 1 && s.turn.step === 'main1' && s.turn.priority === 1);
    mana(1);
    expect([offered(t, 1, 'cast', 'Their Giant'), offered(t, 1, 'cast', 'Their Imp')]).toStrictEqual([false, true]);
    t.d.run((s) => s.turn.active === 0 && s.turn.step === 'main1' && s.turn.priority === 0);
    t.d.pass(0);
    mana(1);
    expect(offered(t, 1, 'cast', 'Their Giant')).toBe(true);
  });
});

describe('"activated abilities can\'t be activated" (CR 602.5, 605.1a)', () => {
  const lock = readCard('Test Lockdown', 'Enchantment', '{2}{W}', "Activated abilities can't be activated.");
  const healer = readCard('Test Healer', 'Artifact', '{1}', '{1}: You gain 1 life.');

  it('no ability is offered or accepted, mana abilities included; without the rule they are', () => {
    const t = playTable({ battlefield: [[healer, basic('Forest')], [lock]] });
    expect([offered(t, 0, 'activate'), offered(t, 0, 'manaAbility')]).toStrictEqual([false, false]);
    expect(t.d.refuse(0, { t: 'activate', obj: t.sc.id('Test Healer'), ability: 0 })).toContain("can't activate");
    expect(t.d.refuse(0, { t: 'manaAbility', obj: t.sc.id('Forest'), ability: 0, choice: null })).toContain("can't activate");
    const free = playTable({ battlefield: [[healer, basic('Forest')], []] });
    expect([offered(free, 0, 'activate', 'Test Healer'), offered(free, 0, 'manaAbility', 'Forest')]).toStrictEqual([true, true]);
    free.activate(0, 'Test Healer', 0);
    expect(free.life(0)).toBe(41);
  });

  it('a fix still adds the mana', () => {
    const t = playTable({ pools: ['', ''], battlefield: [[basic('Forest')], [lock]] });
    fix(t, 0, { op: 'addMana', seat: 0, mana: ['G'] });
    expect(t.sc.state.players[0]?.pool.map((u) => u.type)).toStrictEqual(['G']);
  });
});

describe('land plays: "can\'t play lands", "you may play an additional land this turn" (CR 305.2)', () => {
  const drought = readCard('Test Dust Storm', 'Instant', '{R}', "Target player can't play lands this turn.");
  const map = readCard('Test Map', 'Artifact', '{1}', '{T}: You may play an additional land this turn.');
  const graves = readCard('Test Grave Seal', 'Enchantment', '{1}{B}', "Players can't play lands from graveyards.");

  it('"can\'t play lands this turn": not this turn, again the next; a fix still puts the land down', () => {
    const t = playTable({ hands: [[basic('Forest'), basic('Island')], [drought]], libraries: [deck('My'), deck('Their')] });
    expect(offered(t, 0, 'playLand', 'Forest')).toBe(true);
    t.d.pass(0);
    t.cast(1, 'Test Dust Storm', aimAt([0]));
    expect(offered(t, 0, 'playLand')).toBe(false);
    expect(t.d.refuse(0, { t: 'playLand', obj: t.sc.id('Forest'), face: 'front' })).toContain("can't play lands");
    fix(t, 0, { op: 'move', obj: t.sc.id('Island'), to: 'battlefield', pos: 'top', controller: 0, tapped: false });
    expect(t.sc.find('Island').zone).toBe('battlefield');
    t.d.run((s) => s.turn.active === 0 && s.turn.number > 3 && s.turn.step === 'main1' && s.turn.priority === 0);
    expect(offered(t, 0, 'playLand', 'Forest')).toBe(true);
  });

  it('an additional land: one more this turn after the ability resolves, and only this turn', () => {
    const t = playTable({ hands: [[basic('Forest'), basic('Island'), basic('Swamp'), basic('Plains')], []], libraries: [deck('My'), deck('Their')], battlefield: [[map], []] });
    t.d.act(0, { t: 'playLand', obj: t.sc.id('Forest'), face: 'front' });
    expect(offered(t, 0, 'playLand')).toBe(false);
    t.activate(0, 'Test Map', 0);
    expect(t.asked.filter((p) => p.body.k === 'yesNo')).toHaveLength(0);   // a permission, not a "you may" to answer
    expect(offered(t, 0, 'playLand', 'Island')).toBe(true);
    t.d.act(0, { t: 'playLand', obj: t.sc.id('Island'), face: 'front' });
    expect(offered(t, 0, 'playLand')).toBe(false);
    t.d.run((s) => s.turn.active === 0 && s.turn.number > 3 && s.turn.step === 'main1' && s.turn.priority === 0);
    t.d.act(0, { t: 'playLand', obj: t.sc.id('Swamp'), face: 'front' });
    expect(offered(t, 0, 'playLand')).toBe(false);
  });

  it('"can\'t play lands from graveyards" leaves the hand alone', () => {
    const t = playTable({ hands: [[basic('Forest')], []], battlefield: [[], [graves]] });
    expect(offered(t, 0, 'playLand', 'Forest')).toBe(true);
  });
});

describe('"as long as ~ is on the stack, your opponents can\'t cast spells or activate abilities" (CR 113.6)', () => {
  const decree = readCard('Test Decree', 'Instant', '{1}{U}', "As long as Test Decree is on the stack, your opponents can't cast spells or activate abilities.\nDraw a card.");
  const healer = readCard('Test Healer', 'Artifact', '{1}', '{1}: You gain 1 life.');

  it('while it waits on the stack the opponent has nothing but passing; once it has resolved they have', () => {
    const before = playTable({ hands: [[decree], [zap]], battlefield: [[], [healer]] });
    before.d.pass(0);
    expect([offered(before, 1, 'cast', 'Test Zap'), offered(before, 1, 'activate', 'Test Healer')]).toStrictEqual([true, true]);
    const t = playTable({ hands: [[decree], [zap]], libraries: [[basic('Forest')], []], battlefield: [[], [healer, basic('Island')]] });
    t.put(0, 'Test Decree');
    t.d.pass(0);
    expect(t.sc.state.turn.priority).toBe(1);
    expect([offered(t, 1, 'cast'), offered(t, 1, 'activate'), offered(t, 1, 'manaAbility')]).toStrictEqual([false, false, false]);
    expect(t.d.refuse(1, { t: 'cast', obj: t.sc.id('Test Zap'), face: 'front' })).toContain("can't cast");
    t.settle();
    expect(t.hand(0)).toHaveLength(1);
    const holder = t.sc.state.turn.priority;
    if (holder === 0) t.d.pass(0);
    expect(offered(t, 1, 'cast', 'Test Zap')).toBe(true);
  });
});

describe('"can\'t be sacrificed" (CR 701.21, 614.17b)', () => {
  const idol = readCard('Test Idol', 'Creature — Golem', '{3}', "Test Idol can't be sacrificed.\nSacrifice Test Idol: Draw a card.", '2/2');
  const plain = readCard('Test Martyr', 'Creature — Golem', '{3}', 'Sacrifice Test Martyr: Draw a card.', '2/2');
  const purge = readCard('Test Purge', 'Sorcery', '{B}', 'Each player sacrifices a creature.');

  it('not as a cost and not by an effect; a creature without the rule goes both ways; a fix still moves it', () => {
    const t = playTable({ hands: [[purge], []], libraries: [[basic('Forest'), basic('Island')], []], battlefield: [[idol], [plain]] });
    expect(offered(t, 0, 'activate', 'Test Idol')).toBe(false);
    t.cast(0, 'Test Purge');
    expect(t.sc.find('Test Idol').zone).toBe('battlefield');
    expect(t.sc.find('Test Martyr').zone).toBe('graveyard');
    fix(t, 0, { op: 'move', obj: t.sc.id('Test Idol'), to: 'graveyard', pos: 'top', controller: null, tapped: false });
    expect(t.sc.find('Test Idol').zone).toBe('graveyard');
    const free = playTable({ libraries: [[basic('Forest')], []], battlefield: [[plain], []] });
    expect(offered(free, 0, 'activate', 'Test Martyr')).toBe(true);
    free.activate(0, 'Test Martyr', 0);
    expect(free.hand(0)).toHaveLength(1);
  });
});

describe('who may be targeted (CR 115, 702.11, 702.18)', () => {
  const ghost = readCard('Test Ghost', 'Creature — Spirit', '{1}{W}', "Test Ghost can't be the target of black or red spells your opponents control.", '1/3');
  const veil = readCard('Test Veil', 'Enchantment', '{1}{W}', 'You have hexproof.');
  const red = colored(zap, ['R']);
  const blue = colored(readCard('Test Frost', 'Instant', '{U}', 'Tap target creature.'), ['U']);
  const targetsOffered = (t: PlayTable, seat: number, name: string): string[] => {
    t.d.act(seat, { t: 'cast', obj: t.sc.id(name), face: 'front' });
    const p = t.sc.state.pending?.prompts.find((x) => x.body.k === 'targets');
    const out = p && p.body.k === 'targets' ? p.body.legal.flat().map((c) => ('player' in c ? 'seat ' + c.player : t.names([c.obj])[0] as string)) : [];
    t.d.act(seat, { t: 'cancel' });
    return out;
  };

  it("an opponent's red spell cannot aim at it, their blue spell and your own red spell can", () => {
    const t = playTable({ hands: [[named(red, 'My Zap')], [named(red, 'Their Zap'), blue]], battlefield: [[ghost], []] });
    expect(targetsOffered(t, 0, 'My Zap')).toContain('Test Ghost');
    t.d.pass(0);
    expect(targetsOffered(t, 1, 'Their Zap')).toStrictEqual(['seat 0', 'seat 1']);
    expect(targetsOffered(t, 1, 'Test Frost')).toStrictEqual(['Test Ghost']);
  });

  it('a player with hexproof is no target for opponents, but is for themselves; without it they are for all', () => {
    const t = playTable({ hands: [[named(red, 'My Zap')], [named(red, 'Their Zap')]], battlefield: [[veil], []] });
    expect(targetsOffered(t, 0, 'My Zap')).toStrictEqual(['seat 0', 'seat 1']);
    t.d.pass(0);
    expect(targetsOffered(t, 1, 'Their Zap')).toStrictEqual(['seat 1']);
    const free = playTable({ hands: [[], [named(red, 'Their Zap')]] });
    free.d.pass(0);
    expect(targetsOffered(free, 1, 'Their Zap')).toStrictEqual(['seat 0', 'seat 1']);
  });
});

describe('"spells can\'t be countered" (CR 101.2, 701.6)', () => {
  const law = readCard('Test Law', 'Enchantment', '{1}{G}', "Spells can't be countered.");
  const deny = readCard('Test Deny', 'Instant', '{U}{U}', 'Counter target spell.');
  const play = (withLaw: boolean) => {
    const t = playTable({ hands: [[vanilla('Test Bear', '2/2')], [deny]], battlefield: [withLaw ? [law] : [], []] });
    t.put(0, 'Test Bear');
    t.d.pass(0);
    t.cast(1, 'Test Deny', aimAt(['Test Bear']));
    return t.sc.find('Test Bear').zone;
  };

  it('the counterspell resolves and counters nothing; without the rule the spell is countered', () => {
    expect(play(true)).toBe('battlefield');
    expect(play(false)).toBe('graveyard');
  });
});

describe('life totals that cannot change (CR 119.7, 119.8)', () => {
  const stasis = readCard('Test Stasis Orb', 'Artifact', '{4}', "Players' life totals can't change.");
  const hide = readCard('Test Thick Hide', 'Enchantment', '{2}{G}', "Your life total can't be reduced by sources other than combat damage.");
  const blood = readCard('Test Blood Font', 'Artifact', '{1}', 'Pay 2 life: Draw a card.');

  it('no damage, no gain, no life paid; commander damage aside, the totals stay; without it they move', () => {
    const t = playTable({ hands: [[zap, balm], []], libraries: [[basic('Forest')], []], battlefield: [[blood, vanilla('Test Bear', '2/2')], [stasis]] });
    t.cast(0, 'Test Zap', aimAt([1]));
    t.cast(0, 'Test Balm');
    expect(offered(t, 0, 'activate', 'Test Blood Font')).toBe(false);
    fight(t, [['Test Bear', 1]]);
    expect([t.life(0), t.life(1)]).toStrictEqual([40, 40]);
    fix(t, 0, { op: 'life', seat: 1, set: 12 });
    expect(t.life(1)).toBe(12);
    const free = playTable({ hands: [[zap, balm], []], libraries: [[basic('Forest')], []], battlefield: [[blood], []] });
    free.cast(0, 'Test Zap', aimAt([1]));
    free.cast(0, 'Test Balm');
    free.activate(0, 'Test Blood Font', 0);
    expect([free.life(0), free.life(1)]).toStrictEqual([41, 38]);
  });

  it('"can\'t be reduced by sources other than combat damage": a burn spell does nothing, combat damage does, life can still be paid and gained', () => {
    const t = playTable({ turn: { active: 1, priority: 1 }, hands: [[balm], [zap]], libraries: [[basic('Forest')], []], battlefield: [[hide, blood], [vanilla('Their Ogre', '3/3')]] });
    t.cast(1, 'Test Zap', aimAt([0]));
    expect(t.life(0)).toBe(40);
    t.d.pass(1);
    expect(offered(t, 0, 'activate', 'Test Blood Font')).toBe(true);
    t.activate(0, 'Test Blood Font', 0);
    expect(t.life(0)).toBe(38);
    t.d.pass(1);
    t.cast(0, 'Test Balm');
    expect(t.life(0)).toBe(41);
    fight(t, [['Their Ogre', 0]]);
    expect(t.life(0)).toBe(38);
  });
});

describe('"opponents can\'t gain control of permanents you own" (CR 101.2)', () => {
  const fan = readCard('Test Loyal Fan', 'Creature — Citizen', '{W}', "Opponents can't gain control of permanents you own.", '1/1');
  const sway = readCard('Test Sway', 'Sorcery', '{2}{U}', 'Gain control of target creature.');
  const play = (withFan: boolean) => {
    const t = playTable({ turn: { active: 1, priority: 1 }, hands: [[], [sway]], battlefield: [[vanilla('Test Bear', '2/2'), ...(withFan ? [fan] : [])], []] });
    t.cast(1, 'Test Sway', aimAt(['Test Bear']));
    return t.sc.lib && legalActions(t.sc.state, t.sc.lib, 1) && t.sc.state.effects.some((e) => e.layer === '2');
  };

  it('the control spell resolves and nothing changes hands; without the rule it does', () => {
    expect(play(true)).toBe(false);
    expect(play(false)).toBe(true);
  });
});

void both; void say;
