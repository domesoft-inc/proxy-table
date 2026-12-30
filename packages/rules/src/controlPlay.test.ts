// Control of permanents, played at a three-player table: each wording is written on an invented
// card, read by the text compiler and carried through engine.apply in both directions (the change
// happens; and the case where the rules say it does not). CR 108.4, 110.2, 302.6, 303.4e, 506.4,
// 611.2b, 613.1b, 613.7, 701.12, 800.4a, 903.9.
import { describe, expect, it } from 'vitest';
import { controllerOf } from './characteristics.js';
import { isAutomatic } from './effects.js';
import { legalActions } from './engine.js';
import type { GameEvent } from './events.js';
import { isSummoningSick } from './state.js';
import { aimAt, both, fight, playTable, say, written, type Chooser, type PlayTable, readCard } from './testing/play.js';
import { asCommander, basic, placed, type CardSpec, type ScenarioOptions } from './testing/scenario.js';

/** A written card every ability of which the engine carries out by itself. */
const vanilla = (name: string, pt = '2/2', type = 'Creature — Bear'): CardSpec => written(name, type, '{1}{G}', '', { pt });
const deck = (tag: string): CardSpec[] => Array.from({ length: 12 }, (_x, i) => basic('Forest', tag + ' Wood ' + (i + 1)));
const table = (opts: ScenarioOptions): PlayTable => playTable({ players: 3, libraries: [deck('A'), deck('B'), deck('C')], ...opts });
const holder = (t: PlayTable, name: string): number => controllerOf(t.sc.state, t.sc.lib, t.sc.find(name));
const sick = (t: PlayTable, name: string): boolean => isSummoningSick(t.sc.state, t.sc.find(name));
const changes = (events: readonly GameEvent[], t: PlayTable): string[] =>
  events.flatMap((e) => (e.e.k === 'control' ? [t.names([e.e.obj])[0] + ': ' + e.e.from + ' to ' + e.e.to] : []));
const notes = (events: readonly GameEvent[]): string[] => events.flatMap((e) => (e.e.k === 'note' ? [e.e.text] : []));
const mayAttack = (t: PlayTable, seat: number, name: string): boolean => {
  const prompt = t.sc.state.pending?.prompts.find((p) => p.seat === seat && p.body.k === 'attackers');
  return prompt !== undefined && prompt.body.k === 'attackers' && prompt.body.options.some((o) => o.id === t.sc.id(name));
};
const choosePlayer = (seat: number): Chooser => (prompt) => (prompt.body.k === 'choosePlayer' ? { k: 'choosePlayer', seat } : undefined);
/** Everybody takes their default until done. */
const runTo = (t: PlayTable, done: (t: PlayTable) => boolean): GameEvent[] => t.d.run(() => done(t), 3000);

const sway = readCard('Test Sway', 'Sorcery', '{2}{U}', 'Gain control of target creature.');
const quickSway = readCard('Test Quick Sway', 'Instant', '{2}{U}', 'Gain control of target creature.');
const borrow = readCard('Test Borrow', 'Instant', '{2}{R}', 'Gain control of target creature until end of turn.');
const smite = readCard('Test Smite', 'Instant', '{1}{B}', 'Destroy target permanent.');
const fan = readCard('Test Loyal Fan', 'Creature — Citizen', '{W}', "Opponents can't gain control of permanents you own.", '1/1');

describe('"gain control of target permanent until ~ leaves the battlefield" (CR 611.2b, 613.1b)', () => {
  const warden = readCard('Test Warden', 'Creature — Wizard', '{2}{U}', 'When Test Warden enters, gain control of target permanent until Test Warden leaves the battlefield.', '2/2');
  const setup = (): PlayTable => table({ hands: [[warden], [smite], [quickSway, named(smite, 'Their Smite')]], battlefield: [[], [vanilla('Test Bear')], []] });

  it('the permanent changes hands, is summoning sick, and comes back when the source leaves', () => {
    const t = setup();
    const taken = t.cast(0, 'Test Warden', aimAt(['Test Bear']));
    expect(changes(taken, t)).toStrictEqual(['Test Bear: 1 to 0']);
    expect(holder(t, 'Test Bear')).toBe(0);
    expect(t.sc.find('Test Bear').controller, 'the base controller is still its owner').toBe(1);
    expect(sick(t, 'Test Bear')).toBe(true);
    // Another player taking the source changes nothing: the source has not left the battlefield.
    t.d.passAll((s) => s.turn.priority === 2);
    t.cast(2, 'Test Quick Sway', aimAt(['Test Warden']));
    expect(holder(t, 'Test Warden')).toBe(2);
    expect(holder(t, 'Test Bear')).toBe(0);
    // The source leaves: the effect ends, whoever controlled the source.
    t.d.passAll((s) => s.turn.priority === 2);
    const back = t.cast(2, 'Their Smite', aimAt(['Test Warden']));
    expect(changes(back, t)).toStrictEqual(['Test Bear: 0 to 1']);
    expect(holder(t, 'Test Bear')).toBe(1);
    expect(t.sc.state.effects.filter((e) => e.layer === '2'), 'the ended effect is not kept').toStrictEqual([]);
    expect(t.sc.find('Test Bear').heldBy).toBeUndefined();
  });

  it('the source left before the ability resolved: control does not change at all', () => {
    const t = setup();
    t.d.act(0, { t: 'cast', obj: t.sc.id('Test Warden'), face: 'front' });
    // The creature spell resolves, its trigger goes on the stack aimed at the bear; seat 1 answers by destroying the source.
    let events: GameEvent[] = [];
    for (let i = 0; i < 40 && !(t.sc.state.zones.stack.length === 1 && t.sc.state.turn.priority === 1 && t.sc.find('Test Warden').zone === 'battlefield'); i++) {
      if (t.sc.state.pending) {
        const p = t.sc.state.pending.prompts[0]!;
        const a = aimAt(['Test Bear'])(p, t);
        events = t.d.act(p.seat, { t: 'answer', prompt: p.id, answer: a ?? p.default }).events;
      } else t.d.pass(t.sc.state.turn.priority as number);
    }
    expect(t.sc.find('Test Warden').zone).toBe('battlefield');
    void events;
    t.d.act(1, { t: 'cast', obj: t.sc.id('Test Smite'), face: 'front' });
    const all = t.settle(aimAt(['Test Warden']));
    expect(t.sc.find('Test Warden').zone).toBe('graveyard');
    expect(changes(all, t)).toStrictEqual([]);
    expect(holder(t, 'Test Bear')).toBe(1);
    expect(notes(all).some((n) => n.startsWith('Control does not change'))).toBe(true);
    expect(t.sc.state.effects).toStrictEqual([]);
  });
});

function named(card: CardSpec, name: string): CardSpec { return { ...card, card: { ...card.card, name } }; }

describe('"gain control of target creature for as long as you control ~" (CR 611.2b)', () => {
  const keeper = readCard('Test Keeper', 'Creature — Wizard', '{2}{U}', '{T}: Gain control of target creature for as long as you control Test Keeper.', '1/3');
  const setup = (): PlayTable => table({ hands: [[], [], [quickSway, smite]], battlefield: [[keeper], [vanilla('Test Bear')], [basic('Swamp', 'Test Bog 1'), basic('Swamp', 'Test Bog 2')]] });

  it('it ends when another player gains control of the source', () => {
    const t = setup();
    expect(changes(t.activate(0, 'Test Keeper', 0, aimAt(['Test Bear'])), t)).toStrictEqual(['Test Bear: 1 to 0']);
    expect(holder(t, 'Test Bear')).toBe(0);
    t.d.passAll((s) => s.turn.priority === 2);
    const events = t.cast(2, 'Test Quick Sway', aimAt(['Test Keeper']));
    expect(changes(events, t).sort()).toStrictEqual(['Test Bear: 0 to 1', 'Test Keeper: 0 to 2']);
    expect(holder(t, 'Test Bear')).toBe(1);
    expect(sick(t, 'Test Bear'), 'back under its owner, it has not been there continuously (CR 302.6)').toBe(true);
  });

  it('it ends when the source leaves the battlefield, and lasts through turns until then', () => {
    const t = setup();
    t.activate(0, 'Test Keeper', 0, aimAt(['Test Bear']));
    runTo(t, (x) => x.sc.state.turn.active === 2 && x.sc.state.turn.step === 'main1');
    expect(holder(t, 'Test Bear')).toBe(0);
    t.cast(2, 'Test Smite', aimAt(['Test Keeper']));
    expect(holder(t, 'Test Bear')).toBe(1);
  });
});

describe('"exchange control of" two permanents (CR 701.12)', () => {
  const trade = readCard('Test Trade', 'Sorcery', '{1}{U}', 'Exchange control of target creature you control and target creature an opponent controls.');
  const swap = readCard('Test Swap', 'Sorcery', '{3}{U}', 'Exchange control of two target creatures.');
  const walker = written('Test Broker', 'Legendary Planeswalker — Broker', '{2}{U}{U}', '−2: Exchange control of target artifact or creature you control and target creature an opponent controls with power 3 or less.', { loyalty: '4' });
  const season = readCard('Test Season', 'Enchantment', '{3}{U}', 'At the beginning of your upkeep, you may exchange control of target noncreature permanent you control with target noncreature permanent an opponent controls.');
  const setup = (more: Partial<ScenarioOptions> = {}): PlayTable => table({
    hands: [[trade, swap], [smite], []],
    battlefield: [[vanilla('Test Ox', '1/4')], [vanilla('Test Bear')], [vanilla('Test Cat', '3/1')]], ...more,
  });

  it('each player gains control of the other permanent at the same time; both are summoning sick', () => {
    const t = setup();
    const events = t.cast(0, 'Test Trade', aimAt(['Test Ox'], ['Test Bear']));
    expect(changes(events, t)).toStrictEqual(['Test Ox: 0 to 1', 'Test Bear: 1 to 0']);
    expect([holder(t, 'Test Ox'), holder(t, 'Test Bear')]).toStrictEqual([1, 0]);
    expect([sick(t, 'Test Ox'), sick(t, 'Test Bear')]).toStrictEqual([true, true]);
    // It lasts: a turn later nothing has gone back.
    runTo(t, (x) => x.sc.state.turn.active === 1 && x.sc.state.turn.step === 'main1');
    expect([holder(t, 'Test Ox'), holder(t, 'Test Bear')]).toStrictEqual([1, 0]);
    expect(sick(t, 'Test Ox'), 'its new controller began a turn with it').toBe(false);
  });

  it('one of the two is gone as it resolves: nothing is exchanged', () => {
    const t = setup();
    t.put(0, 'Test Trade', aimAt(['Test Ox'], ['Test Bear']));
    t.d.pass(0);
    t.d.act(1, { t: 'cast', obj: t.sc.id('Test Smite'), face: 'front' });
    const events = t.settle(aimAt(['Test Bear']));
    expect(t.sc.find('Test Bear').zone).toBe('graveyard');
    expect(changes(events, t)).toStrictEqual([]);
    expect(holder(t, 'Test Ox')).toBe(0);
    expect(notes(events).some((n) => n.startsWith('No control is exchanged'))).toBe(true);
  });

  it('a rule stops one of the two players from gaining control: nothing is exchanged', () => {
    const t = setup({ battlefield: [[vanilla('Test Ox', '1/4')], [vanilla('Test Bear'), fan], []] });
    const events = t.cast(0, 'Test Trade', aimAt(['Test Ox'], ['Test Bear']));
    expect(changes(events, t)).toStrictEqual([]);
    expect([holder(t, 'Test Ox'), holder(t, 'Test Bear')]).toStrictEqual([0, 1]);
  });

  it('"two target creatures": of two other players they change hands, of one player nothing happens (CR 701.12b)', () => {
    const t = setup();
    expect(changes(t.cast(0, 'Test Swap', aimAt(['Test Bear', 'Test Cat'])), t)).toStrictEqual(['Test Bear: 1 to 2', 'Test Cat: 2 to 1']);
    const same = setup({ battlefield: [[vanilla('Test Ox', '1/4')], [vanilla('Test Bear'), vanilla('Test Cat', '3/1')], []] });
    expect(changes(same.cast(0, 'Test Swap', aimAt(['Test Bear', 'Test Cat'])), same)).toStrictEqual([]);
    expect(same.sc.state.effects).toStrictEqual([]);
  });

  it('a planeswalker ability and an optional upkeep trigger read the same exchange', () => {
    expect(walker.extra.map((a) => [a.conf, isAutomatic(a)])).toStrictEqual([['understood', true]]);
    const t = table({ battlefield: [[placed(walker, { counters: { loyalty: 4 } }), vanilla('Test Ox', '1/4')], [vanilla('Test Bear')], [vanilla('Test Giant', '5/5')]] });
    const prompts = legalActions(t.sc.state, t.sc.lib, 0).filter((h) => h.action.t === 'activate');
    expect(prompts.length).toBe(1);
    expect(changes(t.activate(0, 'Test Broker', 0, aimAt(['Test Ox'], ['Test Bear'])), t)).toStrictEqual(['Test Ox: 0 to 1', 'Test Bear: 1 to 0']);

    const play = (yes: boolean): string[] => {
      const u = table({ turn: { active: 2, step: 'end', priority: 2 }, battlefield: [[season, written('Test Lamp', 'Artifact', '{1}', '')], [written('Test Bell', 'Artifact', '{1}', '')], []] });
      const events = runTo(u, (x) => x.sc.state.turn.active === 0 && x.sc.state.turn.step === 'upkeep' && x.sc.state.pending !== null);
      events.push(...u.settle(both(aimAt(['Test Lamp'], ['Test Bell']), say(yes))));
      return changes(events, u);
    };
    expect(play(true)).toStrictEqual(['Test Lamp: 0 to 1', 'Test Bell: 1 to 0']);
    expect(play(false)).toStrictEqual([]);
  });
});

describe('"target opponent gains control of" (CR 613.1b, 101.2)', () => {
  const gift = readCard('Test Gift', 'Sorcery', '{U}', 'Target opponent gains control of target creature you control.');
  const hot = readCard('Test Hot Potato', 'Creature — Imp', '{R}', 'When Test Hot Potato enters, target opponent gains control of it.', '3/3');

  it('the chosen opponent controls it from then on; the giver could not be stopped by their own rule', () => {
    const t = table({ hands: [[gift, hot], [], []], battlefield: [[vanilla('Test Ox', '1/4'), fan], [], []] });
    expect(changes(t.cast(0, 'Test Gift', aimAt([2], ['Test Ox'])), t)).toStrictEqual([]);
    expect(holder(t, 'Test Ox'), "seat 0's own rule: opponents can't gain control of what seat 0 owns").toBe(0);
    expect(changes(t.cast(0, 'Test Hot Potato', aimAt([1])), t)).toStrictEqual([]);
  });

  it('without the rule it goes to that opponent, also the permanent that says so of itself', () => {
    const t = table({ hands: [[gift, hot], [], []], battlefield: [[vanilla('Test Ox', '1/4')], [], []] });
    expect(changes(t.cast(0, 'Test Gift', aimAt([2], ['Test Ox'])), t)).toStrictEqual(['Test Ox: 0 to 2']);
    expect(holder(t, 'Test Ox')).toBe(2);
    expect(changes(t.cast(0, 'Test Hot Potato', aimAt([1])), t)).toStrictEqual(['Test Hot Potato: 0 to 1']);
    expect(holder(t, 'Test Hot Potato')).toBe(1);
  });
});

describe('an Aura that says "You control enchanted creature" (CR 613.1b, 303.4e, 301.5d)', () => {
  const leash = readCard('Test Leash', 'Enchantment — Aura', '{3}{U}', 'Enchant creature\nYou control enchanted creature.');
  const blade = written('Test Blade', 'Artifact — Equipment', '{1}', 'Equipped creature gets +1/+1.\nEquip {1}');
  const setup = (): PlayTable => table({
    hands: [[leash], [], [smite]],
    battlefield: [[], [vanilla('Test Bear'), placed(blade, { attachedTo: 'Test Bear' })], []],
  });

  it('its controller controls the creature while it is attached; what was attached stays, under its own controller', () => {
    const t = setup();
    expect(changes(t.cast(0, 'Test Leash', aimAt(['Test Bear'])), t)).toStrictEqual(['Test Bear: 1 to 0']);
    expect(holder(t, 'Test Bear')).toBe(0);
    expect(sick(t, 'Test Bear')).toBe(true);
    expect(t.sc.find('Test Blade').attachedTo).toStrictEqual({ obj: t.sc.id('Test Bear') });
    expect(holder(t, 'Test Blade')).toBe(1);
    expect(holder(t, 'Test Leash')).toBe(0);
    expect(t.sc.state.effects, 'a static ability stores nothing').toStrictEqual([]);
    // The Aura leaves: the creature is its owner's again, and the Equipment never moved.
    t.d.passAll((s) => s.turn.priority === 2);
    expect(changes(t.cast(2, 'Test Smite', aimAt(['Test Leash'])), t)).toStrictEqual(['Test Bear: 0 to 1']);
    expect(holder(t, 'Test Bear')).toBe(1);
    expect(t.sc.find('Test Blade').attachedTo).toStrictEqual({ obj: t.sc.id('Test Bear') });
  });

  it('a later control effect wins over the Aura, and the Aura again once that one ends (CR 613.7)', () => {
    const t = table({ hands: [[leash], [], [borrow]], battlefield: [[], [vanilla('Test Bear')], []] });
    t.cast(0, 'Test Leash', aimAt(['Test Bear']));
    t.d.passAll((s) => s.turn.priority === 2);
    expect(changes(t.cast(2, 'Test Borrow', aimAt(['Test Bear'])), t)).toStrictEqual(['Test Bear: 0 to 2']);
    const later = runTo(t, (x) => x.sc.state.turn.active === 1 && x.sc.state.turn.step === 'upkeep');
    expect(changes(later, t)).toStrictEqual(['Test Bear: 2 to 0']);
    expect(holder(t, 'Test Bear')).toBe(0);
  });
});

describe('a permanent that changes control in combat, and summoning sickness (CR 506.4, 302.6)', () => {
  it('an attacker another player takes is removed from combat; at end of turn it goes back and may attack on its owner\'s next turn', () => {
    const t = table({ turn: { active: 1, priority: 1 }, hands: [[borrow], [], []], battlefield: [[basic('Mountain', 'Test Peak 1'), basic('Mountain', 'Test Peak 2'), basic('Mountain', 'Test Peak 3')], [vanilla('Test Bear')], []] });
    // Seat 1 attacks seat 2; with the attack declared, seat 0 borrows the attacker.
    for (let i = 0; i < 40 && (t.sc.state.turn.combat?.attackers.length ?? 0) === 0; i++) {
      const p = t.sc.state.pending?.prompts[0];
      if (p && p.body.k === 'attackers') t.d.act(p.seat, { t: 'answer', prompt: p.id, answer: { k: 'attackers', attacks: [{ id: t.sc.id('Test Bear'), target: { player: 2 } }] } });
      else if (p) t.d.act(p.seat, { t: 'answer', prompt: p.id, answer: p.default });
      else t.d.pass(t.sc.state.turn.priority as number);
    }
    expect(t.sc.state.turn.combat?.attackers.map((a) => a.id)).toStrictEqual([t.sc.id('Test Bear')]);
    t.d.passAll((s) => s.turn.priority === 0);
    expect(changes(t.cast(0, 'Test Borrow', aimAt(['Test Bear'])), t)).toStrictEqual(['Test Bear: 1 to 0']);
    expect(t.sc.state.turn.combat?.attackers ?? []).toStrictEqual([]);
    const rest = runTo(t, (x) => x.sc.state.turn.active === 2);
    expect(t.life(2), 'no combat damage from a creature removed from combat').toBe(40);
    expect(changes(rest, t)).toStrictEqual(['Test Bear: 0 to 1']);
    expect(holder(t, 'Test Bear')).toBe(1);
    // Round the table to its owner's next declare attackers: it has been theirs since before that turn began.
    runTo(t, (x) => x.sc.state.turn.active === 1 && x.sc.state.pending?.prompts[0]?.body.k === 'attackers');
    expect(mayAttack(t, 1, 'Test Bear')).toBe(true);
  });

  it("taken on its owner's turn, it may attack on the taker's next turn and not before", () => {
    const t = table({ turn: { active: 1, priority: 1 }, hands: [[quickSway], [], []], battlefield: [[], [vanilla('Test Bear')], []] });
    t.d.passAll((s) => s.turn.priority === 0);
    t.cast(0, 'Test Quick Sway', aimAt(['Test Bear']));
    expect(sick(t, 'Test Bear')).toBe(true);
    runTo(t, (x) => x.sc.state.turn.active === 0 && x.sc.state.pending?.prompts[0]?.body.k === 'attackers');
    expect(sick(t, 'Test Bear')).toBe(false);
    expect(mayAttack(t, 0, 'Test Bear')).toBe(true);
  });
});

describe('timestamps of control effects (CR 613.7b)', () => {
  it('the latest one wins; when it ends the earlier one holds again, not the owner', () => {
    const t = table({ hands: [[quickSway], [], [borrow]], battlefield: [[], [vanilla('Test Bear')], []] });
    t.cast(0, 'Test Quick Sway', aimAt(['Test Bear']));
    t.d.passAll((s) => s.turn.priority === 2);
    t.cast(2, 'Test Borrow', aimAt(['Test Bear']));
    expect(holder(t, 'Test Bear')).toBe(2);
    const later = runTo(t, (x) => x.sc.state.turn.active === 1 && x.sc.state.turn.step === 'upkeep');
    expect(changes(later, t)).toStrictEqual(['Test Bear: 2 to 0']);
    expect(holder(t, 'Test Bear')).toBe(0);
  });
});

describe('a player leaves the game (CR 800.4a)', () => {
  const trade = readCard('Test Trade', 'Sorcery', '{1}{U}', 'Exchange control of target creature you control and target creature an opponent controls.');
  const setup = (): PlayTable => {
    const t = table({ hands: [[trade], [], []], battlefield: [[vanilla('Test Ox', '1/4')], [vanilla('Test Bear')], [vanilla('Test Cat', '3/1')]] });
    t.cast(0, 'Test Trade', aimAt(['Test Ox'], ['Test Bear']));
    return t;
  };

  it('the player who took something leaves: the effect that gave them control ends, what they own leaves', () => {
    const t = setup();
    const events = t.d.act(0, { t: 'concede' }).events;
    expect(t.sc.all('Test Ox'), 'owned by the player who left, wherever it was').toStrictEqual([]);
    expect(holder(t, 'Test Bear')).toBe(1);
    expect(t.sc.find('Test Bear').zone).toBe('battlefield');
    expect(changes(events, t)).toContain('Test Bear: 0 to 1');
    expect(t.sc.state.effects.filter((e) => e.layer === '2')).toStrictEqual([]);
  });

  it('the other player leaves: their own permanent leaves with them and the borrowed one goes back to its owner', () => {
    const t = setup();
    t.d.act(1, { t: 'concede' });
    expect(t.sc.all('Test Bear')).toStrictEqual([]);
    expect(t.sc.find('Test Ox').zone).toBe('battlefield');
    expect(holder(t, 'Test Ox')).toBe(0);
    expect(t.sc.find('Test Cat').zone).toBe('battlefield');
  });
});

describe("a commander under another player's control is still its owner's commander (CR 903.3, 903.9)", () => {
  it('destroyed there, its owner may put it into the command zone', () => {
    const chief = asCommander(written('Test Chief', 'Legendary Creature — Bear', '{2}{G}', '', { pt: '3/3' }));
    const t = table({ hands: [[sway, smite], [], []], battlefield: [[], [chief], []] });
    t.cast(0, 'Test Sway', aimAt(['Test Chief']));
    expect(holder(t, 'Test Chief')).toBe(0);
    expect(t.sc.card('Test Chief').commander).toBe(true);
    t.cast(0, 'Test Smite', both(aimAt(['Test Chief']), say(true)));
    expect(t.sc.find('Test Chief')).toMatchObject({ zone: 'command', owner: 1, controller: 1 });
    expect(t.asked.some((p) => p.seat === 1), 'the owner was the one asked').toBe(true);
  });
});

describe('"choose an opponent, then return it to the battlefield tapped under their control" (CR 110.2a, 608.2d)', () => {
  const rover = readCard('Test Rover', 'Creature — Hound', '{2}{R}', 'When Test Rover dies, choose an opponent, then return it to the battlefield tapped under their control.', '2/1');
  const play = (seat: number): PlayTable => {
    const t = table({ hands: [[smite], [], []], battlefield: [[rover], [], []] });
    t.cast(0, 'Test Smite', both(aimAt(['Test Rover']), choosePlayer(seat)));
    return t;
  };

  it.each([1, 2])('chosen seat %i: it enters under that player, tapped, as a new object with them as its controller', (seat) => {
    const t = play(seat);
    const back = t.sc.find('Test Rover');
    expect(back).toMatchObject({ zone: 'battlefield', owner: 0, controller: seat });
    expect(back.status.tapped).toBe(true);
    expect(holder(t, 'Test Rover')).toBe(seat);
    expect(t.sc.state.effects, 'entering under a player is no control effect (CR 110.2)').toStrictEqual([]);
  });
});
describe('"As ~ enters, choose an opponent. ~ enters under their control" (CR 110.2, 614.12)', () => {
  const turncoat = readCard('Test Turncoat', 'Creature — Dragon', '{2}{B}{B}', 'Flying\nAs Test Turncoat enters the battlefield, choose an opponent, Test Turncoat enters the battlefield under their control.', '5/5');
  const greeter = readCard('Test Greeter', 'Enchantment', '{1}{W}', 'Whenever a creature enters under your control, you gain 1 life.');

  it.each([1, 2])('with two opponents the caster chooses seat %i: it is that player\'s from the start, and "enters under your control" sees them', (seat) => {
    const t = table({ hands: [[turncoat], [], []], battlefield: [[greeter], [named(greeter, 'Their Greeter')], [named(greeter, 'Far Greeter')]] });
    const events = t.cast(0, 'Test Turncoat', choosePlayer(seat));
    expect(t.asked.filter((p) => p.body.k === 'choosePlayer').map((p) => p.seat)).toStrictEqual([0]);
    expect(t.sc.find('Test Turncoat')).toMatchObject({ zone: 'battlefield', owner: 0, controller: seat });
    expect(holder(t, 'Test Turncoat')).toBe(seat);
    expect(sick(t, 'Test Turncoat')).toBe(true);
    expect(changes(events, t), 'it never changed control').toStrictEqual([]);
    expect([t.life(0), t.life(1), t.life(2)]).toStrictEqual([0, 1, 2].map((s) => (s === seat ? 41 : 40)));
    expect(t.sc.state.effects).toStrictEqual([]);
  });

  it('with one opponent left nobody is asked; put there by a fix it stays where the players put it', () => {
    const t = table({ hands: [[turncoat, named(turncoat, 'Test Other Turncoat')], [], []] });
    t.d.act(2, { t: 'concede' });
    t.cast(0, 'Test Turncoat');
    expect(t.asked.filter((p) => p.body.k === 'choosePlayer')).toStrictEqual([]);
    expect(t.sc.find('Test Turncoat').controller).toBe(1);
    t.d.act(0, { t: 'fix', op: { op: 'move', obj: t.sc.id('Test Other Turncoat'), to: 'battlefield', pos: 'top', controller: 0, tapped: false } });
    expect(t.sc.find('Test Other Turncoat').controller).toBe(0);
  });
});
void fight;
