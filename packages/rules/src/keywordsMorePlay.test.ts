// Riot, melee, rampage, renown, vanishing, connive, detain and kicker, from invented card text to
// what happens at the table: each card is written as rules text, compiled, and played through
// engine.apply over as many turns as its whole behaviour takes.
import type { CostSymbol } from '@proxytable/shared';
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { legalActions } from './engine.js';
import type { GameEvent } from './events.js';
import type { GameState, Seat } from './state.js';
import { aimAt, both, fight, pick, playTable, playedWhole, say, written, type Chooser, type PlayTable, readCard, countersOf } from './testing/play.js';
import { basic, placed, type CardSpec } from './testing/scenario.js';

/** A written card every ability of which the engine carries out by itself. */
const vanilla = (name: string, pt: string): CardSpec => written(name, 'Creature — Beast', '{1}{G}', '', { pt });
const named = (card: CardSpec, name: string): CardSpec => ({ ...card, card: { ...card.card, name } });
const kinds = (events: readonly GameEvent[], k: string) => events.filter((ev) => ev.e.k === k).map((ev) => ev.e);
const power = (t: PlayTable, name: string): number | null => chars(t.sc.state, t.sc.lib, t.sc.id(name)).power;
const keywords = (t: PlayTable, name: string): string[] => chars(t.sc.state, t.sc.lib, t.sc.id(name)).keywords;
const words = (mana: readonly CostSymbol[] | undefined): string =>
  (mana ?? []).map((s) => (s.kind === 'generic' ? '{' + s.n + '}' : s.kind === 'color' ? '{' + s.c + '}' : '{?}')).sort().join('');
/** Enough cards that nobody draws from an empty library while turns go by. */
const deck = (n = 12): CardSpec[] => Array.from({ length: n }, (_x, i) => basic('Forest', 'Spare Forest ' + i));
/** Everybody takes their default until done holds. */
const until = (t: PlayTable, done: (s: GameState) => boolean): GameEvent[] => {
  const events = t.d.run(done, 4000);
  expect(done(t.sc.state), 'the game did not get there').toBe(true);
  return events;
};
const mainOf = (seat: Seat, after: number) => (s: GameState): boolean =>
  s.turn.active === seat && s.turn.number > after && s.turn.step === 'main1' && s.turn.priority === seat && !s.pending && s.zones.stack.length === 0;
const riotQuestion = (p: { body: { k: string; text?: string } }): boolean => p.body.k === 'yesNo' && /^Riot:/.test(p.body.text ?? '');

describe('riot (CR 702.136)', () => {
  const rioter = readCard('Test Rioter', 'Creature — Warrior', '{1}{R}', 'Riot', '2/2');

  it('its controller chooses as it enters: the +1/+1 counter', () => {
    const t = playTable({ hands: [[rioter], []] });
    const events = t.cast(0, 'Test Rioter', say(true));
    expect(t.asked.filter(riotQuestion).map((p) => p.seat)).toStrictEqual([0]);
    expect(countersOf(t, 'Test Rioter', '+1/+1')).toBe(1);
    expect(power(t, 'Test Rioter')).toBe(3);
    expect(keywords(t, 'Test Rioter')).not.toContain('haste');
    // CR 122.6: the counter it enters with was put on it.
    expect(kinds(events, 'counters')).toMatchObject([{ kind: '+1/+1', delta: 1 }]);
  });

  it('or haste, which lets it attack the turn it came, and lasts', () => {
    const t = playTable({ hands: [[rioter], []], libraries: [deck(), deck()] });
    t.cast(0, 'Test Rioter', say(false));
    expect(countersOf(t, 'Test Rioter', '+1/+1')).toBe(0);
    expect(keywords(t, 'Test Rioter')).toContain('haste');
    const before = t.life(1);
    fight(t, [['Test Rioter', 1]]);
    expect(t.life(1)).toBe(before - 2);
    until(t, mainOf(0, t.sc.state.turn.number));
    expect(keywords(t, 'Test Rioter')).toContain('haste');
  });

  it('"Creatures you control have riot": asked for your creatures as they enter, not for an opponent\'s; two instances ask twice', () => {
    const agitator = readCard('Test Agitator', 'Creature — Warrior', '{2}{R}', 'Creatures you control have riot.', '2/2');
    const t = playTable({ hands: [[vanilla('Test Bear', '2/2'), rioter], [vanilla('Their Bear', '2/2')]], battlefield: [[agitator], []] });
    t.cast(0, 'Test Bear', say(true));
    expect(t.asked.filter(riotQuestion)).toHaveLength(1);
    expect(power(t, 'Test Bear')).toBe(3);
    // Its own riot and the one it is given (CR 702.136b): a counter from one, haste from the other.
    let n = 0;
    t.cast(0, 'Test Rioter', (p) => (riotQuestion(p) ? { k: 'yesNo', yes: n++ === 0 } : undefined));
    expect(t.asked.filter(riotQuestion)).toHaveLength(3);
    expect(countersOf(t, 'Test Rioter', '+1/+1')).toBe(1);
    expect(keywords(t, 'Test Rioter')).toContain('haste');
    t.d.pass(0);
    const from = t.asked.length;
    // Seat 1 casts at sorcery speed on its own turn only: give it the turn.
    const theirs = playTable({ turn: { active: 1, priority: 1 }, hands: [[], [vanilla('Their Bear', '2/2')]], battlefield: [[agitator], []] });
    theirs.cast(1, 'Their Bear');
    expect(theirs.asked.filter(riotQuestion)).toHaveLength(0);
    expect(theirs.sc.find('Their Bear').counters).toStrictEqual({});
    expect(t.asked.length).toBe(from);
  });
});

describe('melee (CR 702.121)', () => {
  const brawler = readCard('Test Brawler', 'Creature — Warrior', '{2}{R}', 'Melee', '2/2');

  it('+1/+1 for each opponent attacked: two opponents, then one', () => {
    const t = playTable({ players: 3, battlefield: [[brawler, vanilla('Test Bear', '2/2')], [], []] });
    const life = t.life(1);
    const events = fight(t, [['Test Brawler', 1], ['Test Bear', 2]]);
    expect(kinds(events, 'trigger')).toHaveLength(1);
    expect(power(t, 'Test Brawler')).toBe(4);
    expect(t.life(1)).toBe(life - 4);
    expect(power(t, 'Test Bear')).toBe(2);
    const one = playTable({ players: 3, battlefield: [[brawler, vanilla('Test Bear', '2/2')], [], []] });
    fight(one, [['Test Brawler', 1], ['Test Bear', 1]]);
    expect(power(one, 'Test Brawler')).toBe(3);
  });

  it('"Creatures you control have melee": each attacker has it, and the bonus ends with the turn', () => {
    const captain = readCard('Test Captain', 'Creature — Warrior', '{3}{R}', 'Creatures you control have melee.', '1/1');
    const t = playTable({ players: 3, battlefield: [[captain, vanilla('Test Bear', '2/2')], [], []], libraries: [deck(), deck(), deck()] });
    const events = fight(t, [['Test Bear', 1]]);
    expect(kinds(events, 'trigger')).toHaveLength(1);
    expect(power(t, 'Test Bear')).toBe(3);
    until(t, (s) => s.turn.active === 1);
    expect(power(t, 'Test Bear')).toBe(2);
  });
});

describe('rampage (CR 702.23)', () => {
  const juggernaut = readCard('Test Juggernaut', 'Creature — Beast', '{3}{G}', 'Rampage 2', '3/9');
  const wall = (name: string) => vanilla(name, '0/3');

  it('+N/+N for each blocker beyond the first; nothing for a single blocker', () => {
    const t = playTable({ battlefield: [[juggernaut], [wall('Wall A'), wall('Wall B'), wall('Wall C')]] });
    const events = fight(t, [['Test Juggernaut', 1]], [['Wall A', 'Test Juggernaut'], ['Wall B', 'Test Juggernaut'], ['Wall C', 'Test Juggernaut']]);
    // CR 509.3c: it became blocked once, however many blockers.
    expect(kinds(events, 'trigger')).toHaveLength(1);
    expect(power(t, 'Test Juggernaut')).toBe(7);
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Test Juggernaut')).toughness).toBe(13);
    const one = playTable({ battlefield: [[juggernaut], [wall('Wall A')]] });
    fight(one, [['Test Juggernaut', 1]], [['Wall A', 'Test Juggernaut']]);
    expect(power(one, 'Test Juggernaut')).toBe(3);
    const none = playTable({ battlefield: [[juggernaut], [wall('Wall A')]] });
    expect(kinds(fight(none, [['Test Juggernaut', 1]]), 'trigger')).toHaveLength(0);
  });

  it('"Target creature gains rampage 2 until end of turn"', () => {
    const fury = readCard('Test Fury', 'Instant', '{G}', 'Target creature gains rampage 2 until end of turn.');
    const t = playTable({ hands: [[fury], []], battlefield: [[vanilla('Test Ox', '1/8')], [wall('Wall A'), wall('Wall B')]] });
    t.cast(0, 'Test Fury', aimAt(['Test Ox']));
    fight(t, [['Test Ox', 1]], [['Wall A', 'Test Ox'], ['Wall B', 'Test Ox']]);
    expect(power(t, 'Test Ox')).toBe(3);
  });
});

describe('renown (CR 702.112)', () => {
  const champion = readCard('Test Champion', 'Creature — Knight', '{1}{W}', 'Renown 2\nAs long as Test Champion is renowned, it has double strike and reach.', '2/2');

  it('the counters once, on the first combat damage to a player; renowned from then on, and never again', () => {
    const t = playTable({ battlefield: [[champion], []], libraries: [deck(), deck()] });
    expect(keywords(t, 'Test Champion')).not.toContain('doubleStrike');
    const life = t.life(1);
    const first = fight(t, [['Test Champion', 1]]);
    expect(kinds(first, 'trigger')).toHaveLength(1);
    expect(t.life(1)).toBe(life - 2);
    expect(countersOf(t, 'Test Champion', '+1/+1')).toBe(2);
    expect(t.sc.find('Test Champion').designations).toStrictEqual(['renowned']);
    // "As long as it is renowned": the static ability of the same card sees the designation.
    expect(keywords(t, 'Test Champion')).toEqual(expect.arrayContaining(['doubleStrike', 'reach']));
    until(t, mainOf(0, t.sc.state.turn.number));
    // Double strike: combat damage to a player twice, and renown triggers for neither (CR 603.4).
    const second = fight(t, [['Test Champion', 1]]);
    expect(t.life(1)).toBe(life - 2 - 8);
    expect(kinds(second, 'trigger')).toHaveLength(0);
    expect(countersOf(t, 'Test Champion', '+1/+1')).toBe(2);
  });

  it('a blocked creature deals no damage to a player and is not renowned; one that left and came back starts again', () => {
    const t = playTable({ battlefield: [[champion], [vanilla('Wall A', '0/5')]] });
    fight(t, [['Test Champion', 1]], [['Wall A', 'Test Champion']]);
    expect(t.sc.find('Test Champion').designations).toBeUndefined();
    expect(countersOf(t, 'Test Champion', '+1/+1')).toBe(0);
    const bounce = readCard('Test Recall', 'Instant', '{U}', "Return target creature to its owner's hand.");
    const again = playTable({ hands: [[bounce], []], battlefield: [[champion, basic('Island', 'Test Island'), basic('Plains', 'Test Plains'), basic('Plains', 'Other Plains')], []] });
    fight(again, [['Test Champion', 1]]);
    expect(again.sc.find('Test Champion').designations).toStrictEqual(['renowned']);
    again.cast(0, 'Test Recall', aimAt(['Test Champion']));
    again.cast(0, 'Test Champion');
    // CR 702.112b, 400.7: a new object, not renowned.
    expect(again.sc.find('Test Champion')).toMatchObject({ zone: 'battlefield', counters: {} });
    expect(again.sc.find('Test Champion').designations).toBeUndefined();
    expect(keywords(again, 'Test Champion')).not.toContain('doubleStrike');
  });
});

describe('vanishing (CR 702.63)', () => {
  const mirage = readCard('Test Mirage', 'Creature — Illusion', '{2}{U}', 'Vanishing 2', '4/4');
  const upkeepDone = (seat: Seat, after: number) => (s: GameState): boolean => s.turn.active === seat && s.turn.number > after && s.turn.step === 'draw';

  it('enters with its time counters, loses one each upkeep of its controller, and is sacrificed with the last', () => {
    const t = playTable({ hands: [[mirage], []], libraries: [deck(), deck()] });
    t.cast(0, 'Test Mirage');
    expect(t.sc.find('Test Mirage').counters).toStrictEqual({ time: 2 });
    // The opponent's upkeep takes nothing.
    until(t, upkeepDone(1, t.sc.state.turn.number));
    expect(countersOf(t, 'Test Mirage', 'time')).toBe(2);
    const one = until(t, upkeepDone(0, t.sc.state.turn.number));
    expect(t.sc.find('Test Mirage')).toMatchObject({ zone: 'battlefield', counters: { time: 1 } });
    expect(kinds(one, 'sacrifice')).toHaveLength(0);
    const two = until(t, upkeepDone(0, t.sc.state.turn.number));
    // The upkeep ability, then "when the last is removed".
    expect(kinds(two, 'trigger').length).toBe(2);
    expect(t.sc.find('Test Mirage').zone).toBe('graveyard');
  });

  it('the last counter removed some other way sacrifices it too; a counter that is not the last does not', () => {
    const drain = readCard('Test Erosion', 'Instant', '{U}', 'Remove a time counter from target permanent.');
    const t = playTable({ hands: [[mirage, drain, named(drain, 'Second Erosion')], []] });
    t.cast(0, 'Test Mirage');
    t.cast(0, 'Test Erosion', aimAt(['Test Mirage']));
    expect(t.sc.find('Test Mirage')).toMatchObject({ zone: 'battlefield', counters: { time: 1 } });
    t.cast(0, 'Second Erosion', aimAt(['Test Mirage']));
    expect(t.sc.find('Test Mirage').zone).toBe('graveyard');
  });
});

describe('connive (CR 701.50)', () => {
  const schemer = readCard('Test Schemer', 'Creature — Rogue', '{1}{U}', 'When Test Schemer enters, it connives.'.replace('it connives', 'Test Schemer connives'), '1/1');
  const table = () => playTable({ hands: [[schemer, basic('Island', 'Test Island')], []], libraries: [[vanilla('Test Bear', '2/2')], []] });

  it('draw, then discard: a nonland card discarded puts a +1/+1 counter on it', () => {
    const t = table();
    t.cast(0, 'Test Schemer', pick('Test Bear'));
    expect(t.sc.find('Test Bear').zone).toBe('graveyard');
    expect(t.names(t.hand(0))).toStrictEqual(['Test Island']);
    expect(countersOf(t, 'Test Schemer', '+1/+1')).toBe(1);
  });

  it('a land discarded puts none', () => {
    const t = table();
    t.cast(0, 'Test Schemer', pick('Test Island'));
    expect(t.sc.find('Test Island').zone).toBe('graveyard');
    expect(t.names(t.hand(0))).toStrictEqual(['Test Bear']);
    expect(countersOf(t, 'Test Schemer', '+1/+1')).toBe(0);
  });

  it('"target creature you control connives. That creature can\'t be blocked this turn": the same creature, whatever was discarded', () => {
    const plot = readCard('Test Plot', 'Sorcery', '{U}', "Target creature you control connives. That creature can't be blocked this turn.");
    const t = playTable({ hands: [[plot, basic('Island', 'Test Island')], []], libraries: [[basic('Forest', 'Test Forest')], []], battlefield: [[vanilla('Test Bear', '2/2')], [vanilla('Their Bear', '2/2')]] });
    t.cast(0, 'Test Plot', pick('Test Island'));
    expect(countersOf(t, 'Test Bear', '+1/+1')).toBe(0);
    expect(t.sc.state.ruleEffects).toMatchObject([{ rule: 'cantBeBlocked', objs: [t.sc.id('Test Bear')] }]);
  });

  it('"As long as enchanted permanent is ..., it gets": "it" is the enchanted permanent, not the card', () => {
    const mantle = written('Test Mantle', 'Enchantment — Aura', '{1}{G}', 'Enchant permanent\nAs long as enchanted permanent is a creature, it gets +2/+2.');
    expect(mantle.extra.map((a) => a.conf)).toStrictEqual(['understood', 'understood']);
    const t = playTable({ battlefield: [[vanilla('Test Bear', '2/2'), vanilla('Test Ox', '2/2'), placed(mantle, { attachedTo: 'Test Bear' })], []] });
    expect(['Test Bear', 'Test Ox'].map((n) => chars(t.sc.state, t.sc.lib, t.sc.id(n)).power)).toStrictEqual([4, 2]);
  });

  it('"target creature connives", "up to one target creature you control connives": its controller draws and discards', () => {
    const whisper = (text: string) => readCard('Test Whisper', 'Sorcery', '{U}', text);
    const table = (text: string) => playedWhole({ hands: [[whisper(text), vanilla('Test Cub', '1/1')], [vanilla('Their Cub', '1/1')]], libraries: [[basic('Forest', 'Test Forest')], [basic('Forest', 'Their Forest')]], battlefield: [[vanilla('Test Bear', '2/2')], [vanilla('Their Bear', '2/2')]] });
    const theirs = table('Target creature connives.');
    theirs.cast(0, 'Test Whisper', both(aimAt(['Their Bear']), (p, t) => (p.seat === 1 ? pick('Their Cub')(p, t) : undefined)));
    expect([countersOf(theirs, 'Their Bear', '+1/+1'), theirs.names(theirs.hand(1)), theirs.names(theirs.hand(0))]).toStrictEqual([1, ['Their Forest'], ['Test Cub']]);
    const mine = table("Up to one target creature you control connives. You gain 1 life.");
    mine.cast(0, 'Test Whisper', both(aimAt(['Test Bear']), pick('Test Cub')));
    expect([countersOf(mine, 'Test Bear', '+1/+1'), mine.names(mine.hand(0)), mine.life(0)]).toStrictEqual([1, ['Test Forest'], 41]);
    const none = table('Up to one target creature you control connives. You gain 1 life.');
    none.cast(0, 'Test Whisper', aimAt([]));
    expect([countersOf(none, 'Test Bear', '+1/+1'), none.names(none.hand(0)), none.life(0)]).toStrictEqual([0, ['Test Cub'], 41]);
    // What is said of that creature afterwards is still said of it.
    const after = table('Up to one target creature you control connives. That creature gets +3/+3 until end of turn.');
    after.cast(0, 'Test Whisper', both(aimAt(['Test Bear']), pick('Test Forest')));
    expect(chars(after.sc.state, after.sc.lib, after.sc.id('Test Bear')).power).toBe(5);
  });
});

describe('detain (CR 701.35)', () => {
  const jailer = readCard('Test Jailer', 'Creature — Soldier', '{2}{W}', 'When Test Jailer enters, detain target creature an opponent controls.', '2/2');
  const tapper = readCard('Test Tapper', 'Creature — Wizard', '{1}{U}', '{T}: Draw a card.', '1/1');

  it("until its controller's next turn it can't attack or block and its abilities can't be activated; then it can again", () => {
    const t = playTable({ hands: [[jailer], []], battlefield: [[vanilla('Test Bear', '2/2')], [tapper]], libraries: [deck(), deck()] });
    t.cast(0, 'Test Jailer');
    const id = t.sc.id('Test Tapper');
    expect(t.sc.state.ruleEffects.map((e) => [e.rule, e.objs, e.duration])).toStrictEqual([
      ['cantAttack', [id], 'untilYourNextTurn'], ['cantBlock', [id], 'untilYourNextTurn'], ['cantActivate', [id], 'untilYourNextTurn'],
    ]);
    // Activated abilities: refused while seat 1 has priority.
    t.d.pass(0);
    expect(t.sc.state.turn.priority).toBe(1);
    expect(t.d.refuse(1, { t: 'activate', obj: id, ability: 0 })).toMatch(/can't be activated/);
    expect(legalActions(t.sc.state, t.sc.lib, 1).some((h) => h.action.t === 'activate')).toBe(false);
    t.d.pass(1);
    // Blocking: not among the blockers offered.
    until(t, (s) => s.pending?.prompts[0]?.body.k === 'attackers');
    const attack = t.sc.state.pending!.prompts[0]!;
    t.d.act(0, { t: 'answer', prompt: attack.id, answer: { k: 'attackers', attacks: [{ id: t.sc.id('Test Bear'), target: { player: 1 } }] } });
    until(t, (s) => s.pending?.prompts[0]?.body.k === 'blockers' || s.turn.step === 'main2');
    const blockers = t.sc.state.pending?.prompts[0];
    expect(blockers?.body.k === 'blockers' ? blockers.body.options.map((o) => o.id) : []).not.toContain(id);
    // Attacking, on its controller's own turn: not among the attackers offered.
    until(t, (s) => s.turn.active === 1 && (s.pending?.prompts[0]?.body.k === 'attackers' || s.turn.step === 'main2'));
    const theirs = t.sc.state.pending?.prompts[0];
    expect(theirs?.body.k === 'attackers' ? theirs.body.options.map((o) => o.id) : []).not.toContain(id);
    expect(t.sc.state.ruleEffects).toHaveLength(3);
    // The next turn of the player who detained it: over.
    until(t, mainOf(0, t.sc.state.turn.number));
    expect(t.sc.state.ruleEffects).toStrictEqual([]);
    t.d.pass(0);
    expect(t.sc.state.turn.priority).toBe(1);
    t.d.act(1, { t: 'activate', obj: id, ability: 0 });
  });

  it('"detain up to two target creatures": each of the two is detained', () => {
    const net = readCard('Test Net', 'Sorcery', '{2}{W}', 'Detain up to two target creatures your opponents control.');
    const t = playTable({ hands: [[net], []], battlefield: [[], [tapper, vanilla('Test Ogre', '3/5')]] });
    t.cast(0, 'Test Net', aimAt(['Test Tapper', 'Test Ogre']));
    const both2 = [t.sc.id('Test Tapper'), t.sc.id('Test Ogre')].sort();
    expect(t.sc.state.ruleEffects.map((e) => [e.rule, [...e.objs].sort()])).toStrictEqual([['cantAttack', both2], ['cantBlock', both2], ['cantActivate', both2]]);
  });

  it('"detain up to one target creature": with none chosen nothing is detained', () => {
    const guard = readCard('Test Guard', 'Creature — Soldier', '{3}{W}', 'When Test Guard enters, detain up to one target creature.', '3/3');
    const t = playTable({ hands: [[guard], []], battlefield: [[], [tapper]] });
    t.cast(0, 'Test Guard', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[]] } : undefined));
    expect(t.sc.state.ruleEffects).toStrictEqual([]);
  });
});

describe('kicker (CR 702.33)', () => {
  const backlash = readCard('Test Backlash', 'Sorcery', '{2}{B}', 'Kicker {1}{R}\nTarget creature deals damage to itself equal to its power. If this spell was kicked, that creature also deals damage equal to its power to any target.');
  const kickerQuestion = (p: { body: { k: string; text?: string } }): boolean => p.body.k === 'yesNo' && /^Kicker:/.test(p.body.text ?? '');
  const kick = (yes: boolean): Chooser => (p) => (kickerQuestion(p) ? { k: 'yesNo', yes } : undefined);
  const table = () => playTable({ hands: [[backlash], []], battlefield: [[], [vanilla('Test Ogre', '3/5')]] });
  const payment = (t: PlayTable) => {
    const p = t.asked.find((x) => x.body.k === 'pay');
    if (!p || p.body.k !== 'pay') throw new Error('nothing was paid');
    return { cost: words(p.body.cost.mana), changes: p.body.changes ?? [] };
  };

  it('not kicked: the printed cost, one target, the first part only', () => {
    const t = table();
    const life = t.life(1);
    t.cast(0, 'Test Backlash', both(kick(false), aimAt(['Test Ogre'])));
    expect(t.asked.filter(kickerQuestion).map((p) => p.seat)).toStrictEqual([0]);
    const targets = t.asked.find((p) => p.body.k === 'targets');
    // CR 702.33g: the target of the kicked part is not asked for.
    expect(targets?.body.k === 'targets' && targets.body.reqs.map((r) => r.text)).toStrictEqual(['target creature']);
    expect(payment(t)).toStrictEqual({ cost: '{2}{B}', changes: [] });
    expect(t.sc.find('Test Ogre').damage).toBe(3);
    expect(t.life(1)).toBe(life);
  });

  it('kicked: the cost is paid with the spell, the pay prompt says so, and the kicked part has its own target', () => {
    const t = table();
    const life = t.life(1);
    t.cast(0, 'Test Backlash', both(kick(true), aimAt(['Test Ogre'], [1])));
    const targets = t.asked.find((p) => p.body.k === 'targets');
    expect(targets?.body.k === 'targets' && targets.body.reqs.map((r) => r.text)).toStrictEqual(['target creature', 'any target']);
    expect(payment(t)).toStrictEqual({ cost: '{3}{B}{R}', changes: ['kicked: {1}{R} more'] });
    expect(t.sc.find('Test Ogre').damage).toBe(3);
    expect(t.life(1)).toBe(life - 3);
  });

  it('the default answer does not kick; cancelling while asked puts the card back', () => {
    const t = table();
    t.cast(0, 'Test Backlash');
    expect(payment(t).cost).toBe('{2}{B}');
    const back = table();
    back.d.act(0, { t: 'cast', obj: back.sc.id('Test Backlash'), face: 'front' });
    expect(kickerQuestion(back.sc.state.pending!.prompts[0]!)).toBe(true);
    back.d.act(0, { t: 'cancel' });
    expect(back.sc.find('Test Backlash').zone).toBe('hand');
    expect(back.sc.state.agenda).toStrictEqual([]);
  });

  it('a kicked spell that cannot be paid for is not cast: the caster cancels and nothing is spent', () => {
    const t = playTable({ pools: ['BBB', ''], hands: [[backlash], []], battlefield: [[], [vanilla('Test Ogre', '3/5')]] });
    t.d.act(0, { t: 'cast', obj: t.sc.id('Test Backlash'), face: 'front' });
    for (let i = 0; i < 5 && t.sc.state.pending && t.sc.state.pending.prompts[0]?.body.k !== 'pay'; i++) {
      const p = t.sc.state.pending.prompts[0]!;
      const answer = both(kick(true), aimAt(['Test Ogre'], [1]))(p, t);
      t.d.act(0, { t: 'answer', prompt: p.id, answer: answer! });
    }
    const pay = t.sc.state.pending!.prompts[0]!;
    expect(pay.body.k === 'pay' && pay.body.plan).toBe(null);
    t.d.act(0, { t: 'cancel' });
    expect(t.sc.find('Test Backlash').zone).toBe('hand');
    expect(t.sc.state.players[0]!.pool).toHaveLength(3);
  });

  it('"instead" with another target: the kicked spell asks for the kicked target only, the plain spell for its own', () => {
    const purge = readCard('Test Purge', 'Instant', '{1}{W}', 'Kicker {2}\nExile target artifact or enchantment. If this spell was kicked, exile target nonland permanent instead.');
    const field = () => playTable({ hands: [[purge], []], battlefield: [[], [written('Test Relic', 'Artifact', '{1}', ''), vanilla('Test Ogre', '3/5')]] });
    const plain = field();
    plain.cast(0, 'Test Purge', both(kick(false), aimAt(['Test Relic'])));
    const asked = plain.asked.find((x) => x.body.k === 'targets');
    expect(asked?.body.k === 'targets' && asked.body.reqs.map((r) => r.text)).toStrictEqual(['target artifact or enchantment']);
    expect([plain.sc.find('Test Relic').zone, plain.sc.find('Test Ogre').zone]).toStrictEqual(['exile', 'battlefield']);
    const kicked = field();
    kicked.cast(0, 'Test Purge', both(kick(true), aimAt(['Test Ogre'])));
    const asked2 = kicked.asked.find((x) => x.body.k === 'targets');
    expect(asked2?.body.k === 'targets' && asked2.body.reqs.map((r) => r.text)).toStrictEqual(['target nonland permanent']);
    expect([kicked.sc.find('Test Relic').zone, kicked.sc.find('Test Ogre').zone]).toStrictEqual(['battlefield', 'exile']);
  });

  it('"If this spell was kicked, it deals ...": the spell deals it, to the player or permanent the words name', () => {
    const rack = readCard('Test Rack', 'Sorcery', '{1}{B}', 'Kicker {2}\nTarget player discards two cards. If this spell was kicked, it deals 3 damage to that player.');
    const t = playTable({ hands: [[rack], [vanilla('Card A', '1/1'), vanilla('Card B', '1/1')]] });
    const life = t.life(1);
    const events = t.cast(0, 'Test Rack', both(kick(true), aimAt([1])));
    expect(t.hand(1)).toHaveLength(0);
    expect(t.life(1)).toBe(life - 3);
    expect(kinds(events, 'damage')).toHaveLength(1);
    const crush = readCard('Test Crush', 'Instant', '{1}{R}', "Kicker {2}\nDestroy target artifact or enchantment. If this spell was kicked, it deals damage equal to that permanent's mana value to target creature.");
    const c = playTable({ hands: [[crush], []], battlefield: [[], [written('Test Relic', 'Artifact', '{4}', ''), vanilla('Test Ogre', '3/5')]] });
    c.cast(0, 'Test Crush', both(kick(true), aimAt(['Test Relic'], ['Test Ogre'])));
    expect(c.sc.find('Test Relic').zone).toBe('graveyard');
    expect(c.sc.find('Test Ogre').damage).toBe(4);
  });

  it('a kicked permanent knows it was kicked; "instead" on a spell reads the kick too', () => {
    const recruit = readCard('Test Recruit', 'Creature — Soldier', '{1}{W}', 'Kicker {2}\nWhen Test Recruit enters, if Test Recruit was kicked, draw two cards.', '2/2');
    const kicked = playTable({ hands: [[recruit], []], libraries: [deck(), deck()] });
    kicked.cast(0, 'Test Recruit', kick(true));
    expect(kicked.hand(0)).toHaveLength(2);
    expect(kicked.sc.find('Test Recruit').designations).toStrictEqual(['kicked']);
    const plain = playTable({ hands: [[recruit], []], libraries: [deck(), deck()] });
    const events = plain.cast(0, 'Test Recruit', kick(false));
    expect(plain.hand(0)).toHaveLength(0);
    expect(kinds(events, 'trigger')).toHaveLength(0);
    const insight = readCard('Test Insight', 'Sorcery', '{U}', 'Kicker—Sacrifice a creature.\nDraw a card. If Test Insight was kicked, draw three cards instead.');
    const three = playTable({ hands: [[insight], []], libraries: [deck(), deck()], battlefield: [[vanilla('Test Bear', '2/2')], []] });
    three.cast(0, 'Test Insight', kick(true));
    expect(three.hand(0)).toHaveLength(3);
    expect(three.sc.find('Test Bear').zone).toBe('graveyard');
    const oneCard = playTable({ hands: [[insight], []], libraries: [deck(), deck()], battlefield: [[vanilla('Test Bear', '2/2')], []] });
    oneCard.cast(0, 'Test Insight', kick(false));
    expect(oneCard.hand(0)).toHaveLength(1);
    expect(oneCard.sc.find('Test Bear').zone).toBe('battlefield');
  });
});
