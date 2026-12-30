// Trigger wordings read from invented card text and played through engine.apply: each trigger is
// seen to fire exactly when its words say, and not otherwise (CR 603.2, 506.5, 509.3, 701.17, 701.26).
import type { Card } from '@proxytable/shared';
import { describe, expect, it } from 'vitest';
import { isAutomatic } from './effects.js';
import type { GameEvent } from './events.js';
import { aimAt, fight, playTable, written, readCard } from './testing/play.js';
import { basic, placed, type CardSpec } from './testing/scenario.js';
import { compileCard } from './text/compile.js';

/** A written card every ability of which the engine carries out by itself. */
/** The same, read knowing the names of the cards of its pool (CompileOptions.names). */
const readWith = (names: readonly string[], name: string, type: string, cost: string, text: string, pt?: string): CardSpec => {
  const card = written(name, type, cost, text, pt === undefined ? {} : { pt });
  const extra = compileCard({ ...card.card, cmc: 0, printings: [] } as unknown as Card, null, { names }).faces[0]?.abilities ?? [];
  expect(extra.map((a) => [a.conf, isAutomatic(a)]), name + ': ' + text).toStrictEqual(extra.map(() => ['understood', true]));
  return { ...card, extra };
};
const vanilla = (name: string, pt: string, type = 'Creature — Bear') => written(name, type, '{1}{G}', '', { pt });
const triggersOf = (events: readonly GameEvent[]) => events.filter((e) => e.e.k === 'trigger').length;
const stun = (t: ReturnType<typeof playTable>, name: string) => t.sc.find(name).counters.stun ?? 0;

describe('"a spell or ability an opponent controls targets a permanent you control" (CR 115.1, 603.2c)', () => {
  const warden = readCard('Test Warden', 'Creature — Spirit', '{1}{W}', 'Whenever a spell or an ability an opponent controls targets a permanent you control, you gain 1 life.', '1/4');
  const zap = readCard('Test Zap', 'Instant', '{R}', 'Test Zap deals 1 damage to any target.');
  const snare = readCard('Test Snare', 'Instant', '{U}', 'Tap two target creatures.');
  const table = () => playTable({
    hands: [[zap], [{ ...zap, card: { ...zap.card, name: 'Their Zap' } }, snare]],
    battlefield: [[warden, vanilla('Test Bear', '2/2')], [vanilla('Their Ogre', '3/3')]],
  });

  it("an opponent's spell that targets one of your permanents: once", () => {
    const t = table();
    t.d.pass(0);
    expect(triggersOf(t.cast(1, 'Their Zap', aimAt(['Test Bear'])))).toBe(1);
    expect(t.life(0)).toBe(41);
  });

  it('one spell that targets two of your permanents is one event', () => {
    const t = table();
    t.d.pass(0);
    expect(triggersOf(t.cast(1, 'Test Snare', aimAt(['Test Bear', 'Test Warden'])))).toBe(1);
    expect(t.life(0)).toBe(41);
    expect(t.sc.find('Test Bear').status.tapped).toBe(true);
  });

  it('not your own spell, not a spell aimed at you, and not one aimed at their own permanent', () => {
    const t = table();
    expect(triggersOf(t.cast(0, 'Test Zap', aimAt(['Test Bear'])))).toBe(0);
    t.d.pass(0);
    expect(triggersOf(t.cast(1, 'Their Zap', aimAt([0])))).toBe(0);
    expect(t.life(0)).toBe(39);
    const own = table();
    own.d.pass(0);
    expect(triggersOf(own.cast(1, 'Their Zap', aimAt(['Their Ogre'])))).toBe(0);
    expect(own.life(0)).toBe(40);
  });

  it('"that player" is the opponent whose spell it is', () => {
    const thorn = readCard('Test Thornback', 'Creature — Beast', '{2}{G}', 'Whenever a creature you control becomes the target of a spell or ability an opponent controls, Test Thornback deals 2 damage to that player.', '2/4');
    const t = playTable({ players: 3, hands: [[], [], [{ ...zap, card: { ...zap.card, name: 'Their Zap' } }]], battlefield: [[thorn, vanilla('Test Bear', '2/2')], [], []] });
    t.d.pass(0);
    t.d.pass(1);
    expect(triggersOf(t.cast(2, 'Their Zap', aimAt(['Test Bear'])))).toBe(1);
    expect([t.life(0), t.life(1), t.life(2)]).toStrictEqual([40, 40, 38]);
  });

  it('"becomes the target of a spell or ability an opponent controls": theirs, not yours', () => {
    const idol = readCard('Test Idol', 'Creature — Golem', '{2}', 'Whenever Test Idol becomes the target of a spell or ability an opponent controls, you gain 1 life.', '0/5');
    const t = playTable({ hands: [[zap], [{ ...zap, card: { ...zap.card, name: 'Their Zap' } }]], battlefield: [[idol, vanilla('Test Bear', '2/2')], []] });
    expect(triggersOf(t.cast(0, 'Test Zap', aimAt(['Test Idol'])))).toBe(0);
    t.d.pass(0);
    expect(triggersOf(t.cast(1, 'Their Zap', aimAt(['Test Idol'])))).toBe(1);
    expect(t.life(0)).toBe(41);
    const other = playTable({ hands: [[], [{ ...zap, card: { ...zap.card, name: 'Their Zap' } }]], battlefield: [[idol, vanilla('Test Bear', '2/2')], []] });
    other.d.pass(0);
    expect(triggersOf(other.cast(1, 'Their Zap', aimAt(['Test Bear'])))).toBe(0);
  });
});

describe('"blocks or becomes blocked by a creature" keeps "that creature" (CR 509.3b, 509.3d)', () => {
  const jailer = readCard('Test Jailer', 'Creature — Soldier', '{2}{W}', 'Whenever Test Jailer blocks or becomes blocked by a creature, tap that creature and put a stun counter on it.', '1/6');

  it('blocked by two creatures: once for each, on the blockers and not on itself', () => {
    const t = playTable({ battlefield: [[jailer], [vanilla('Their Ogre', '3/3'), vanilla('Their Imp', '1/1', 'Creature — Imp')]] });
    const events = fight(t, [['Test Jailer', 1]], [['Their Ogre', 'Test Jailer'], ['Their Imp', 'Test Jailer']]);
    expect(triggersOf(events)).toBe(2);
    expect([stun(t, 'Their Ogre'), stun(t, 'Their Imp'), stun(t, 'Test Jailer')]).toStrictEqual([1, 1, 0]);
    expect(t.sc.find('Their Ogre').status.tapped).toBe(true);
    expect(t.sc.find('Their Imp').status.tapped).toBe(true);
  });

  it('blocking: the attacker it blocks, and nothing when it is not in the block', () => {
    const t = playTable({ turn: { active: 1, priority: 1 }, battlefield: [[jailer, vanilla('Test Bear', '2/2')], [vanilla('Their Ogre', '3/3'), vanilla('Their Imp', '1/1', 'Creature — Imp')]] });
    const events = fight(t, [['Their Ogre', 0], ['Their Imp', 0]], [['Test Jailer', 'Their Ogre'], ['Test Bear', 'Their Imp']]);
    expect(triggersOf(events)).toBe(1);
    expect([stun(t, 'Their Ogre'), stun(t, 'Test Jailer')]).toStrictEqual([1, 0]);
    expect(t.sc.all('Their Imp', { zone: 'battlefield' }).map((o) => o.counters.stun ?? 0)).toStrictEqual([]);
  });

  it('unblocked, or another creature blocked: nothing', () => {
    const t = playTable({ battlefield: [[jailer, vanilla('Test Bear', '2/2')], [vanilla('Their Ogre', '3/3')]] });
    expect(triggersOf(fight(t, [['Test Jailer', 1], ['Test Bear', 1]], [['Their Ogre', 'Test Bear']]))).toBe(0);
    expect(stun(t, 'Their Ogre')).toBe(0);
  });

  it('"blocks a creature with flying" looks at the creature blocked (CR 509.3f)', () => {
    const net = readCard('Test Netcaster', 'Creature — Spider', '{2}{G}', 'Reach\nWhenever Test Netcaster blocks a creature with flying, you gain 2 life.', '1/6');
    const bird = written('Their Bird', 'Creature — Bird', '{1}{U}', 'Flying', { pt: '1/1' });
    const t = playTable({ turn: { active: 1, priority: 1 }, battlefield: [[net], [bird, vanilla('Their Ogre', '3/3')]] });
    fight(t, [['Their Bird', 0]], [['Test Netcaster', 'Their Bird']]);
    expect(t.life(0)).toBe(42);
    const ground = playTable({ turn: { active: 1, priority: 1 }, battlefield: [[net], [bird, vanilla('Their Ogre', '3/3')]] });
    fight(ground, [['Their Ogre', 0]], [['Test Netcaster', 'Their Ogre']]);
    expect(ground.life(0)).toBe(40);
  });
});

describe('"attacks or blocks alone" (CR 506.5)', () => {
  const gauntlet = readCard('Test Gauntlet', 'Artifact — Equipment', '{1}', 'Whenever equipped creature attacks or blocks alone, put a +1/+1 counter on it.\nEquip {1}');
  const worn = placed(gauntlet, { attachedTo: 'Test Bear' });
  const plus = (t: ReturnType<typeof playTable>, name: string) => t.sc.find(name).counters['+1/+1'] ?? 0;

  it('attacking alone, and not when another creature attacks with it', () => {
    const t = playTable({ battlefield: [[vanilla('Test Bear', '2/2'), worn, vanilla('Test Cub', '1/1')], []] });
    fight(t, [['Test Bear', 1]]);
    expect(plus(t, 'Test Bear')).toBe(1);
    const two = playTable({ battlefield: [[vanilla('Test Bear', '2/2'), worn, vanilla('Test Cub', '1/1')], []] });
    fight(two, [['Test Bear', 1], ['Test Cub', 1]]);
    expect(plus(two, 'Test Bear')).toBe(0);
  });

  it('blocking alone; not with a second blocker, and not when only the other creature blocks', () => {
    const board = () => playTable({ turn: { active: 1, priority: 1 }, battlefield: [[vanilla('Test Bear', '2/2'), worn, vanilla('Test Cub', '1/1')], [vanilla('Their Ogre', '3/3'), vanilla('Their Imp', '1/1', 'Creature — Imp')]] });
    const alone = board();
    expect(triggersOf(fight(alone, [['Their Imp', 0], ['Their Ogre', 0]], [['Test Bear', 'Their Imp']]))).toBe(1);
    expect(plus(alone, 'Test Bear')).toBe(1);
    const both = board();
    expect(triggersOf(fight(both, [['Their Imp', 0], ['Their Ogre', 0]], [['Test Bear', 'Their Imp'], ['Test Cub', 'Their Imp']]))).toBe(0);
    expect(plus(both, 'Test Bear')).toBe(0);
    const other = board();
    expect(triggersOf(fight(other, [['Their Imp', 0]], [['Test Cub', 'Their Imp']]))).toBe(0);
    expect(plus(other, 'Test Bear')).toBe(0);
  });
});

describe('"another creature untaps" (CR 701.26b)', () => {
  const watcher = readCard('Test Watcher', 'Creature — Vampire', '{2}{B}', "Whenever another creature untaps, that creature's controller mills a card.", '2/2');
  const rouse = readCard('Test Rouse', 'Instant', '{G}', 'Untap target permanent.');
  const deck = (n: number) => Array.from({ length: n }, () => basic('Swamp'));
  const yard = (t: ReturnType<typeof playTable>, seat: number) => t.sc.state.zones.graveyard[seat]?.length ?? 0;

  it("a creature that untaps: its controller mills; not for the Watcher itself, and not for a land", () => {
    const t = playTable({
      hands: [[rouse, { ...rouse, card: { ...rouse.card, name: 'Other Rouse' } }, { ...rouse, card: { ...rouse.card, name: 'Third Rouse' } }], []],
      battlefield: [[placed(watcher, { tapped: true }), placed(basic('Forest'), { tapped: true })], [placed(vanilla('Their Ogre', '3/3'), { tapped: true })]],
      libraries: [deck(3), deck(3)],
    });
    expect(triggersOf(t.cast(0, 'Test Rouse', aimAt(['Their Ogre'])))).toBe(1);
    expect(t.sc.find('Their Ogre').status.tapped).toBe(false);
    // The Ogre's controller milled; the spell itself is the one card in the caster's graveyard.
    expect([yard(t, 0), yard(t, 1)]).toStrictEqual([1, 1]);
    expect(triggersOf(t.cast(0, 'Other Rouse', aimAt(['Test Watcher'])))).toBe(0);
    expect(triggersOf(t.cast(0, 'Third Rouse', aimAt(['Forest'])))).toBe(0);
    expect([yard(t, 0), yard(t, 1)]).toStrictEqual([3, 1]);
  });

  it('a creature that was not tapped does not untap', () => {
    const t = playTable({ hands: [[rouse], []], battlefield: [[watcher], [vanilla('Their Ogre', '3/3')]], libraries: [deck(3), deck(3)] });
    expect(triggersOf(t.cast(0, 'Test Rouse', aimAt(['Their Ogre'])))).toBe(0);
    expect(yard(t, 1)).toBe(0);
  });
});

describe('"you mill a creature card with power 4 or greater" (CR 701.17a)', () => {
  const caller = readCard('Test Gravecaller', 'Creature — Witch', '{2}{B}', 'Whenever you mill a creature card with power 4 or greater, draw a card.', '1/3');
  const big = (name: string) => vanilla(name, '5/5', 'Creature — Giant');
  const dredge = readCard('Test Dredge', 'Sorcery', '{B}', 'Mill three cards.');
  const erode = readCard('Test Erode', 'Sorcery', '{U}', 'Each opponent mills two cards.');

  it('once for each such card among those milled; a small creature and a land are not one', () => {
    const t = playTable({
      hands: [[dredge], []], battlefield: [[caller], []],
      libraries: [[big('Test Giant'), vanilla('Test Cub', '1/1'), big('Other Giant'), basic('Swamp'), basic('Swamp'), basic('Swamp')], []],
    });
    expect(triggersOf(t.cast(0, 'Test Dredge'))).toBe(2);
    expect(t.hand(0).length).toBe(2);
    expect(t.sc.state.zones.library[0]?.length).toBe(1);
  });

  it('exactly power 4 counts, power 3 does not', () => {
    const t = playTable({
      hands: [[dredge], []], battlefield: [[caller], []],
      libraries: [[vanilla('Test Four', '4/1'), vanilla('Test Three', '3/9'), basic('Swamp'), basic('Swamp')], []],
    });
    expect(triggersOf(t.cast(0, 'Test Dredge'))).toBe(1);
  });

  it("not when an opponent mills one", () => {
    const t = playTable({ hands: [[erode], []], battlefield: [[caller], []], libraries: [[basic('Swamp')], [big('Their Giant'), big('Other Giant'), basic('Island')]] });
    expect(triggersOf(t.cast(0, 'Test Erode'))).toBe(0);
    expect(t.sc.state.zones.graveyard[1]?.length).toBe(2);
    expect(t.hand(0).length).toBe(0);
  });
});

describe('"a creature dealt combat damage by equipped creature this turn dies" (CR 510.2, 700.4)', () => {
  const blade = readCard('Test Reaper Blade', 'Artifact — Equipment', '{2}', 'Whenever a creature dealt combat damage by equipped creature this turn dies, you gain 2 life.\nEquip {2}');
  const worn = placed(blade, { attachedTo: 'Test Ogre' });
  const brawl = readCard('Test Brawl', 'Sorcery', '{R}', "Target creature you control fights target creature you don't control.");

  it('a creature it killed in combat: yes', () => {
    const t = playTable({ battlefield: [[vanilla('Test Ogre', '3/3'), worn], [vanilla('Their Bear', '2/2')]] });
    fight(t, [['Test Ogre', 1]], [['Their Bear', 'Test Ogre']]);
    expect(t.sc.find('Their Bear').zone).toBe('graveyard');
    expect(t.life(0)).toBe(42);
  });

  it('a creature it killed with damage that was not combat damage: no', () => {
    const t = playTable({ hands: [[brawl], []], battlefield: [[vanilla('Test Ogre', '3/3'), worn], [vanilla('Their Bear', '2/2')]] });
    expect(triggersOf(t.cast(0, 'Test Brawl', aimAt(['Test Ogre'], ['Their Bear'])))).toBe(0);
    expect(t.sc.find('Their Bear').zone).toBe('graveyard');
    expect(t.life(0)).toBe(40);
  });

  it('a creature another creature killed in combat: no', () => {
    const t = playTable({ battlefield: [[vanilla('Test Ogre', '3/3'), worn, vanilla('Test Troll', '4/4', 'Creature — Troll')], [vanilla('Their Bear', '2/2')]] });
    fight(t, [['Test Troll', 1]], [['Their Bear', 'Test Troll']]);
    expect(t.sc.find('Their Bear').zone).toBe('graveyard');
    expect(t.life(0)).toBe(40);
  });

  it('without the word "combat", any damage by it counts', () => {
    const any = readCard('Test Reaper Hook', 'Artifact — Equipment', '{2}', 'Whenever a creature dealt damage by equipped creature this turn dies, you gain 2 life.\nEquip {2}');
    const t = playTable({ hands: [[brawl], []], battlefield: [[vanilla('Test Ogre', '3/3'), placed(any, { attachedTo: 'Test Ogre' })], [vanilla('Their Bear', '2/2')]] });
    t.cast(0, 'Test Brawl', aimAt(['Test Ogre'], ['Their Bear']));
    expect(t.life(0)).toBe(42);
  });
});

describe('a blocker that blocks two attackers blocks once (CR 509.3a), and each one it blocks once (CR 509.3b)', () => {
  it('"whenever ~ blocks" once; "whenever ~ blocks a creature" twice', () => {
    const once = readCard('Test Wall', 'Creature — Wall', '{1}{W}', 'Whenever Test Wall blocks, you gain 1 life.', '0/8');
    const each = readCard('Test Bulwark', 'Creature — Wall', '{1}{W}', 'Whenever Test Bulwark blocks a creature, you gain 1 life.', '0/8');
    for (const [wall, gained] of [[once, 1], [each, 2]] as const) {
      const t = playTable({ turn: { active: 1, priority: 1 }, battlefield: [[wall], [vanilla('Their Ogre', '3/3'), vanilla('Their Imp', '1/1', 'Creature — Imp')]] });
      // Attackers are declared, then a fix has the wall block both (the players' correction, as two blocks at once).
      for (let i = 0; i < 50 && t.sc.state.turn.step !== 'declareBlockers'; i++) {
        const p = t.sc.state.pending?.prompts[0];
        if (p?.body.k === 'attackers') t.d.act(p.seat, { t: 'answer', prompt: p.id, answer: { k: 'attackers', attacks: ['Their Ogre', 'Their Imp'].map((n) => ({ id: t.sc.id(n), target: { player: 0 } })) } });
        else if (p) t.d.answerDefault(p.seat);
        else t.d.pass(t.sc.state.turn.priority as number);
      }
      const p = t.sc.state.pending?.prompts[0];
      expect(p?.body.k).toBe('blockers');
      if (p?.body.k !== 'blockers') return;
      const name = wall.card.name;
      t.d.act(0, { t: 'fix', op: { op: 'addBlocker', obj: t.sc.id(name), blocking: t.sc.id('Their Ogre') } });
      t.d.act(0, { t: 'fix', op: { op: 'addBlocker', obj: t.sc.id(name), blocking: t.sc.id('Their Imp') } });
      fight(t, []);
      expect(t.life(0), name).toBe(40 + gained);
    }
  });
});

describe('another card of the pool by its name (CR 201.2)', () => {
  const POOL = ['Brass Warden', 'Tin Sentry', 'Test Squire', 'Test Herald', 'Test Banneret'];
  const brass = vanilla('Brass Warden', '2/2', 'Creature — Golem');
  const tin = vanilla('Tin Sentry', '1/1', 'Creature — Golem');

  it('"When Brass Warden enters": that card and no other', () => {
    const squire = readWith(POOL, 'Test Squire', 'Creature — Human', '{W}', 'Whenever Brass Warden enters, you gain 1 life.', '1/1');
    const t = playTable({ hands: [[brass, tin], []], battlefield: [[squire], []] });
    expect(triggersOf(t.cast(0, 'Tin Sentry'))).toBe(0);
    expect(triggersOf(t.cast(0, 'Brass Warden'))).toBe(1);
    expect(t.life(0)).toBe(41);
  });

  it('"a creature named Brass Warden attacks"', () => {
    const herald = readWith(POOL, 'Test Herald', 'Creature — Human', '{W}', 'Whenever a creature named Brass Warden attacks, you gain 1 life.', '1/1');
    const t = playTable({ battlefield: [[herald, brass, tin], []] });
    fight(t, [['Tin Sentry', 1]]);
    expect(t.life(0)).toBe(40);
    const with_ = playTable({ battlefield: [[herald, brass, tin], []] });
    fight(with_, [['Brass Warden', 1]]);
    expect(with_.life(0)).toBe(41);
  });

  it('"if you control both Brass Warden and Tin Sentry" needs both, and yours', () => {
    const banneret = readWith(POOL, 'Test Banneret', 'Creature — Human', '{W}', 'Whenever Test Banneret attacks, if you control both Brass Warden and Tin Sentry, you gain 1 life.', '1/1');
    const one = playTable({ battlefield: [[banneret, brass], [tin]] });
    fight(one, [['Test Banneret', 1]]);
    expect(one.life(0)).toBe(40);
    const both = playTable({ battlefield: [[banneret, brass, tin], []] });
    fight(both, [['Test Banneret', 1]]);
    expect(both.life(0)).toBe(41);
  });

  it('a name that is not a card of the pool is not read', () => {
    const text = 'Whenever Copper Golem enters, you gain 1 life.';
    const card = written('Test Squire', 'Creature — Human', '{W}', text, { pt: '1/1' });
    const known = compileCard({ ...card.card, cmc: 0, printings: [] } as unknown as Card, null, { names: POOL }).faces[0]?.abilities ?? [];
    expect(known.map((a) => a.kind)).toStrictEqual(['unread']);
    expect(card.extra.map((a) => a.kind)).toStrictEqual(['unread']);
  });
});
