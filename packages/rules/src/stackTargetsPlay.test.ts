// Targets on the stack that are abilities (CR 113.7, 701.6a, 707.10), one target in either of two
// zones (CR 115.2), and several targets destroyed at once (CR 115.1, 608.2c).
import { describe, expect, it } from 'vitest';
import { explainAbility } from './text/explain.js';
import { aimAt, playTable, readCard, readings, written, type PlayTable } from './testing/play.js';
import { basic } from './testing/scenario.js';

const BEAR = readCard('Bear', 'Creature — Bear', '{1}{G}', '', '2/2');
const RING = readCard('Ring', 'Artifact', '{1}', '{T}: You gain 3 life.');
const HERALD = readCard('Herald', 'Creature — Human', '{1}{W}', 'When ~ enters, you gain 4 life.', '1/1');
const DENY = readCard('Deny', 'Instant', '{U}', 'Counter target activated or triggered ability.');
const FORBID = readCard('Forbid', 'Instant', '{U}', 'Counter target spell, activated ability, or triggered ability.');
const STOP = readCard('Stop', 'Instant', '{U}', 'Counter target spell.');
const REPEAT = readCard('Repeat', 'Instant', '{U}', 'Copy target activated or triggered ability you control. You may choose new targets for the copy.');
const TWICE = readCard('Doubler', 'Artifact', '{1}', '{T}: Copy target triggered ability you control twice. You may choose new targets for the copies.');
const PUSH = readCard('Push', 'Instant', '{U}', "Return target spell or creature to its owner's hand.");
const there = (t: PlayTable): string[] => t.names(t.sc.state.zones.battlefield);
const pools = ['WUUUGR', 'WUUUGR'];

describe('abilities on the stack as targets', () => {
  it('counters an activated ability; its source stays (CR 701.6a, 113.7a)', () => {
    const t = playTable({ pools, hands: [[], [DENY]], battlefield: [[RING], []] });
    const life = t.life(0);
    t.d.act(0, { t: 'activate', obj: t.sc.id('Ring'), ability: 0 });
    t.d.pass(0);
    t.cast(1, 'Deny');
    expect(t.life(0)).toBe(life);
    expect(there(t)).toContain('Ring');
    expect(t.sc.state.zones.stack).toStrictEqual([]);
  });

  it('counters a triggered ability, not the creature it came from', () => {
    const t = playTable({ pools, hands: [[HERALD], [FORBID]] });
    const life = t.life(0);
    t.put(0, 'Herald');
    t.d.pass(0); t.d.pass(1);
    expect(t.sc.state.zones.stack).toHaveLength(1);
    t.d.pass(0);
    t.cast(1, 'Forbid');
    expect(t.life(0)).toBe(life);
    expect(there(t)).toContain('Herald');
  });

  it('"target spell" is never an ability, and "target ability" never a spell (CR 112.1, 113.7)', () => {
    const t = playTable({ pools, hands: [[], [STOP, DENY]], battlefield: [[RING], []] });
    t.d.act(0, { t: 'activate', obj: t.sc.id('Ring'), ability: 0 });
    t.d.pass(0);
    expect(t.sc.state.zones.stack).toHaveLength(1);
    expect(() => t.d.act(1, { t: 'cast', obj: t.sc.id('Stop'), face: 'front' })).toThrow();
    const u = playTable({ pools, hands: [[HERALD], [STOP, DENY]] });
    u.put(0, 'Herald');
    u.d.pass(0);
    expect(() => u.d.act(1, { t: 'cast', obj: u.sc.id('Deny'), face: 'front' })).toThrow();
    u.cast(1, 'Stop');
    expect(u.names(u.sc.state.zones.graveyard[0] ?? [])).toContain('Herald');
  });

  it('copies an ability: the same source, and nothing paid (CR 707.10)', () => {
    const t = playTable({ pools, hands: [[REPEAT], []], battlefield: [[RING], []] });
    const life = t.life(0);
    t.d.act(0, { t: 'activate', obj: t.sc.id('Ring'), ability: 0 });
    t.cast(0, 'Repeat');
    expect(t.life(0)).toBe(life + 6);
  });

  it('copies a triggered ability twice, each with targets of its own', () => {
    const imp = readCard('Imp', 'Creature — Imp', '{R}', 'When ~ enters, it deals 1 damage to any target.', '1/1');
    const t = playTable({ pools, hands: [[imp], []], battlefield: [[TWICE], []] });
    const before = t.life(1);
    t.put(0, 'Imp');
    t.d.pass(0); t.d.pass(1);
    for (let i = 0; i < 5 && t.sc.state.pending; i++) { const p = t.sc.state.pending.prompts[0]!; t.d.act(p.seat, { t: 'answer', prompt: p.id, answer: { k: 'targets', chosen: [[{ player: 1 }]] } }); }
    t.activate(0, 'Doubler', 0);
    t.settle();
    expect(before - t.life(1)).toBe(3);
  });
});

describe('one target in either of two zones (CR 115.2)', () => {
  it('returns a creature or a spell', () => {
    const t = playTable({ pools, hands: [[PUSH], []], battlefield: [[], [BEAR]] });
    t.cast(0, 'Push', aimAt(['Bear']));
    expect(t.names(t.hand(1))).toContain('Bear');
    const u = playTable({ pools, hands: [[HERALD], [PUSH]] });
    u.put(0, 'Herald');
    u.d.pass(0);
    u.cast(1, 'Push', aimAt(['Herald']));
    expect(u.names(u.hand(0))).toContain('Herald');
  });
});

describe('several targets at once', () => {
  const ORE = readCard('Ore', 'Artifact', '{1}', '');
  const VEIL = readCard('Veil', 'Enchantment', '{1}', '');
  const CRUSH = readCard('Crush', 'Sorcery', '{R}{G}', 'Destroy target artifact, target creature, target enchantment, and target land.');
  const land = basic('Forest', 'Glade');

  it('destroys each, and cannot be cast without one of each (CR 601.2c)', () => {
    const t = playTable({ pools, hands: [[CRUSH], []], battlefield: [[], [ORE, VEIL, BEAR, land]] });
    t.cast(0, 'Crush');
    expect(there(t)).toStrictEqual([]);
    const u = playTable({ pools, hands: [[CRUSH], []], battlefield: [[], [ORE, VEIL, BEAR]] });
    expect(() => u.d.act(0, { t: 'cast', obj: u.sc.id('Crush'), face: 'front' })).toThrow();
  });

  it('all at the same time: each that has an eye on the others sees them go (CR 603.10a)', () => {
    const golem = readCard('Golem', 'Artifact Creature — Golem', '{2}', 'Whenever another creature dies, you gain 1 life.', '2/2');
    const saint = readCard('Saint', 'Enchantment Creature — Spirit', '{2}', 'Whenever another creature dies, you gain 1 life.', '2/2');
    const split = readCard('Split', 'Instant', '{R}', 'Destroy target artifact and target enchantment.');
    const t = playTable({ pools, hands: [[split], []], battlefield: [[], [golem, saint]] });
    const life = t.life(1);
    t.cast(0, 'Split');
    expect(t.life(1)).toBe(life + 2);
  });
});

describe('what stays by hand', () => {
  const understood = (text: string): boolean => readings(written('Odd', 'Instant', '{U}', text)).every((c) => c === 'understood');
  it.each(['Counter target activated or triggered ability from a tapped creature source.', 'Return target creature or spell with a counter to its owner\'s hand.'])('%s', (text) => { expect(understood(text)).toBe(false); });
  it('says it back', () => {
    expect(explainAbility(FORBID.extra[0]!)).toContain('target spell, activated ability, or triggered ability');
    expect(explainAbility(readCard('Both', 'Instant', '{U}', 'Exile target creature and target land.').extra[0]!)).toContain('target creature and target land');
  });
});
