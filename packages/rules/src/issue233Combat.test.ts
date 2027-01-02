// Declaring attackers and blockers: findings put off from a review of the engine (CR 508.1, 509.1).
import { describe, expect, it } from 'vitest';
import { countNamed, fight, pick, playTable, playedWhole, readCard } from './testing/play.js';
import type { PlayTable } from './testing/play.js';
import type { CardSpec } from './testing/scenario.js';
import { creature, placed, token } from './testing/scenario.js';

const beast = (name: string, text: string, pt = '3/3'): CardSpec => readCard(name, 'Creature — Beast', '{1}', text, pt);
const ox = (name = 'Test Ox', n = 2): CardSpec => creature(name, '{1}', n, n);
const attackers = (t: PlayTable): { must: string[]; suggested: string[]; act: (...names: string[]) => void } => {
  t.d.run((s) => s.pending?.prompts[0]?.body.k === 'attackers');
  const p = t.sc.state.pending!.prompts[0]!;
  if (p.body.k !== 'attackers' || p.default?.k !== 'attackers') throw new Error('no attack is asked for');
  const attack = (...names: string[]): void => { t.d.act(0, { t: 'answer', prompt: p.id, answer: { k: 'attackers', attacks: names.map((n) => ({ id: t.sc.id(n), target: { player: 1 } })) } }); };
  return { must: t.names(p.body.must).sort(), suggested: t.names(p.default.attacks.map((a) => a.id)).sort(), act: attack };
};

describe('one that can only attack alone, beside others that must attack (CR 506.5, 508.1d)', () => {
  const lone = beast('Test Loner', 'Test Loner can only attack alone.\nTest Loner attacks each combat if able.');
  const goad = (n: number): { spec: CardSpec; attachedTo: string }[] => Array.from({ length: n }, (_x, i) => placed(readCard('Test Goad ' + i, 'Enchantment — Aura', '{1}', 'Enchant creature\nEnchanted creature attacks each combat if able.'), { attachedTo: 'Test Loner' }) as never);
  const keen = (name: string): CardSpec => beast(name, name + ' attacks each combat if able.', '2/2');
  it('must attack when it obeys more requirements than all the others together', () => {
    const t = playTable({ battlefield: [[lone, keen('Test Keen'), ...goad(1)], []] });
    const a = attackers(t);
    expect([a.must, a.suggested]).toStrictEqual([['Test Loner'], ['Test Loner']]);
    expect(() => a.act('Test Keen')).toThrow('Test Loner attacks this combat if able');
    expect(() => a.act()).toThrow('attacks this combat if able');
    a.act('Test Loner');
    expect(t.sc.state.turn.combat?.attackers).toHaveLength(1);
  });
  it('may attack instead when it obeys as many, and may not when it obeys fewer', () => {
    for (const who of ['Test Loner', 'Test Keen']) expect(() => attackers(playTable({ battlefield: [[lone, keen('Test Keen')], []] })).act(who)).not.toThrow();
    const more = (): ReturnType<typeof attackers> => attackers(playTable({ battlefield: [[lone, keen('Test Keen'), keen('Test Kin')], []] }));
    expect(more().must).toStrictEqual(['Test Keen', 'Test Kin']);
    expect(() => more().act('Test Loner')).toThrow('attacks this combat if able');
    expect(() => more().act('Test Keen', 'Test Kin')).not.toThrow();
  });
  it('one out of a stack of them can attack', () => {
    const t = playTable({ battlefield: [[token('Test Mob', 1, 1)], []] });
    const mob = t.sc.find('Test Mob');
    mob.many = 50;
    mob.tokenDef!.values.abilities = beast('Test Mob', 'Test Mob can only attack alone.').extra;
    t.d.run((s) => s.pending?.prompts[0]?.body.k === 'attackers');
    const p = t.sc.state.pending!.prompts[0]!;
    const one = t.sc.all('Test Mob').find((o) => o.many === undefined);
    expect(one).toBeDefined();
    t.d.act(0, { t: 'answer', prompt: p.id, answer: { k: 'attackers', attacks: [{ id: one!.id, target: { player: 1 } }] } });
    expect(t.sc.state.turn.combat?.attackers).toHaveLength(1);
  });
});

describe('what an attack costs is paid with the attackers already tapped (CR 508.1f, 508.1j)', () => {
  const need = (what: string, more = ''): CardSpec => beast('Test Beast', "Test Beast can't attack unless you sacrifice " + what + '.' + more);
  it('a tapped creature: the other attacker is one by then', () => {
    const t = playTable({ battlefield: [[need('a tapped creature'), ox()], []] });
    fight(t, [['Test Beast', 1], ['Test Ox', 1]], [], pick('Test Ox'));
    expect([t.life(1), countNamed(t, 'Test Ox'), countNamed(t, 'Test Beast')]).toStrictEqual([37, 0, 1]);
  });
  it('an untapped one: no attacker that taps is', () => {
    const t = playTable({ battlefield: [[need('an untapped creature'), ox()], []] });
    expect(() => fight(t, [['Test Beast', 1], ['Test Ox', 1]])).toThrow('cannot pay what it costs to attack');
    const u = playTable({ battlefield: [[need('an untapped creature', '\nVigilance'), ox()], []] });
    fight(u, [['Test Beast', 1]], [], pick('Test Ox'));
    expect([u.life(1), countNamed(u, 'Test Ox')]).toStrictEqual([37, 0]);
  });
  it('a declaration taken back leaves them untapped', () => {
    const t = playTable({ battlefield: [[need('a tapped creature'), ox()], []] });
    const a = attackers(t);
    a.act('Test Beast', 'Test Ox');
    const p = t.sc.state.pending!.prompts[0]!;
    expect(p.body.k).toBe('chooseObjects');
    t.d.act(0, { t: 'answer', prompt: p.id, answer: { k: 'chooseObjects', objs: [] } });
    expect([t.sc.state.pending?.prompts[0]?.body.k, t.sc.find('Test Beast').status.tapped, t.sc.find('Test Ox').status.tapped]).toStrictEqual(['attackers', false, false]);
  });
});

describe('a blocker given up to pay for the blocks (CR 509.1g)', () => {
  // (The reader knows the words for attacking only; the rule about blocking is the same one.)
  const keeper = beast('Test Guard', "Test Guard can't attack unless you sacrifice a creature.");
  const guard: CardSpec = { ...keeper, extra: JSON.parse(JSON.stringify(keeper.extra).replaceAll('"attackCost"', '"blockCost"')) as CardSpec['extra'] };
  it('does not block, and what it was to block is not blocked', () => {
    const t = playedWhole({ battlefield: [[ox()], [guard]] });
    fight(t, [['Test Ox', 1]], [['Test Guard', 'Test Ox']], pick('Test Guard'));
    expect([t.life(1), countNamed(t, 'Test Guard')]).toStrictEqual([38, 0]);
  });
  it('another given up changes nothing of the block', () => {
    const t = playedWhole({ battlefield: [[ox()], [guard, ox('Test Calf', 1)]] });
    fight(t, [['Test Ox', 1]], [['Test Guard', 'Test Ox']], pick('Test Calf'));
    expect([t.life(1), countNamed(t, 'Test Guard'), countNamed(t, 'Test Calf'), countNamed(t, 'Test Ox')]).toStrictEqual([40, 1, 0, 0]);
  });
  it('of two blockers the one that stays blocks', () => {
    const t = playedWhole({ battlefield: [[ox()], [guard, ox('Test Calf', 1)]] });
    fight(t, [['Test Ox', 1]], [['Test Guard', 'Test Ox'], ['Test Calf', 'Test Ox']], pick('Test Guard'));
    expect([t.life(1), countNamed(t, 'Test Guard')]).toStrictEqual([40, 0]);
  });
});
