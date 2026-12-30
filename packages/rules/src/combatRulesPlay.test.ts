// Combat restrictions, requirements, costs and damage rules read from invented card text and
// played through engine.apply (CR 508.1c-h, 509.1a-h, 510.1a, 615.12): each rule binds when it
// should and does not otherwise, no requirement ever stops a declaration that cannot obey it,
// and the fix tool still corrects whatever the rules decided.
import { describe, expect, it } from 'vitest';
import { defaultAnswer, legalActions } from './engine.js';
import type { GameEvent } from './events.js';
import type { Prompt } from './prompts.js';
import type { Seat } from './state.js';
import { aimAt, blockChoices, both, fight, playTable, written, type Chooser, type PlayTable, readCard } from './testing/play.js';
import { basic, placed } from './testing/scenario.js';

const kinds = (events: readonly GameEvent[], k: string) => events.filter((ev) => ev.e.k === k).map((ev) => ev.e);
const plain = (name: string, pt: string, type = 'Creature — Soldier', text = '') => written(name, type, '{1}', text, { pt });
const forests = (n: number, tag = 'Forest') => Array.from({ length: n }, (_, i) => basic('Forest', tag + ' ' + (i + 1)));
/** Pays what a declaration costs with the plan the engine proposes. */
const pay: Chooser = (prompt) => (prompt.body.k === 'pay' ? { k: 'pay', plan: prompt.body.plan } : undefined);
const prompt0 = (t: PlayTable): Prompt => t.sc.state.pending?.prompts[0] as Prompt;
const answer = (t: PlayTable, a: Parameters<PlayTable['d']['act']>[1] extends infer A ? (A extends { t: 'answer'; answer: infer X } ? X : never) : never) =>
  t.d.act(prompt0(t).seat, { t: 'answer', prompt: prompt0(t).id, answer: a });
const refuse = (t: PlayTable, a: Parameters<typeof answer>[1]): string => t.d.refuse(prompt0(t).seat, { t: 'answer', prompt: prompt0(t).id, answer: a });
/** Plays up to the blockers prompt of the first defender, with these attacks. */
const toBlocks = (t: PlayTable, attacks: [string, Seat][]): Prompt => {
  blockChoices(t, attacks);
  const p = prompt0(t);
  if (p?.body.k !== 'blockers') throw new Error('no blockers prompt');
  return p;
};
const blocks = (t: PlayTable, ...pairs: [string, ...string[]][]) => ({ k: 'blockers' as const, blocks: pairs.map(([b, ...as]) => ({ id: t.sc.id(b), attackers: as.map((a) => t.sc.id(a)) })) });
/** Everybody takes their defaults until the second main phase. */
const toMain2 = (t: PlayTable): GameEvent[] => t.d.run((s) => s.turn.step === 'main2' && s.zones.stack.length === 0 && !s.pending);

describe("who can't block it (CR 509.1b)", () => {
  it('"except by creatures with greater power": compared as blockers are declared', () => {
    const sneak = readCard('Test Sneak', 'Creature — Rogue', '{2}', "Test Sneak can't be blocked except by creatures with greater power.", '3/3');
    const t = playTable({ battlefield: [[sneak, plain('Test Walker', '3/3')], [plain('Big Guard', '4/4'), plain('Even Guard', '3/3'), plain('Small Guard', '1/1')]] });
    expect(blockChoices(t, [['Test Sneak', 1], ['Test Walker', 1]])).toStrictEqual({
      'Big Guard': ['Test Sneak', 'Test Walker'], 'Even Guard': ['Test Walker'], 'Small Guard': ['Test Walker'],
    });
    expect(refuse(t, blocks(t, ['Even Guard', 'Test Sneak']))).toMatch(/cannot block that attacker/);
    answer(t, blocks(t, ['Big Guard', 'Test Sneak']));
    expect(t.sc.state.turn.combat?.blockers.map((b) => b.id)).toStrictEqual([t.sc.id('Big Guard')]);
  });

  it('"by creatures with greater power" is the other way round', () => {
    const bully = readCard('Test Bully', 'Creature — Ogre', '{2}', "Test Bully can't be blocked by creatures with greater power.", '3/3');
    const t = playTable({ battlefield: [[bully], [plain('Big Guard', '4/4'), plain('Even Guard', '3/3')]] });
    expect(blockChoices(t, [['Test Bully', 1]])).toStrictEqual({ 'Even Guard': ['Test Bully'] });
  });

  it('"except by creatures with flying or Dragons": either kind may block, nothing else', () => {
    const kite = readCard('Test Kite', 'Creature — Bird', '{2}', "Test Kite can't be blocked except by creatures with flying or Dragons.", '1/1');
    const t = playTable({ battlefield: [[kite, plain('Test Walker', '1/1')], [
      written('Sky Guard', 'Creature — Bird', '{1}', 'Flying', { pt: '1/1' }), plain('Wingless Wyrm', '2/2', 'Creature — Dragon'), plain('Ground Guard', '2/2'),
    ]] });
    expect(blockChoices(t, [['Test Kite', 1], ['Test Walker', 1]])).toStrictEqual({
      'Sky Guard': ['Test Kite', 'Test Walker'], 'Wingless Wyrm': ['Test Kite', 'Test Walker'], 'Ground Guard': ['Test Walker'],
    });
  });

  it('a trigger makes the rule for the turn, and it is gone the turn after (CR 611.2, 514.2)', () => {
    const dodger = readCard('Test Dodger', 'Creature — Rogue', '{2}', "Whenever Test Dodger attacks, Test Dodger can't be blocked by creatures with power 3 or greater this turn.", '2/2');
    const t = playTable({ battlefield: [[dodger, plain('Test Walker', '2/2')], [plain('Big Guard', '3/3'), plain('Small Guard', '2/2')]] });
    expect(blockChoices(t, [['Test Dodger', 1], ['Test Walker', 1]])).toStrictEqual({ 'Big Guard': ['Test Walker'], 'Small Guard': ['Test Dodger', 'Test Walker'] });
    expect(t.sc.state.combatRules).toHaveLength(1);
    t.d.run((s) => s.turn.active === 1);
    expect(t.sc.state.combatRules).toBeUndefined();
  });

  it('a spell: "can\'t be blocked by creatures with power greater than its power this turn", for the target only', () => {
    const feint = readCard('Test Feint', 'Sorcery', '{U}', "Target creature you control can't be blocked by creatures with power greater than its power this turn.");
    const t = playTable({ hands: [[feint], []], battlefield: [[plain('Test Squire', '2/2'), plain('Test Walker', '2/2')], [plain('Big Guard', '3/3'), plain('Even Guard', '2/2')]] });
    t.cast(0, 'Test Feint', aimAt(['Test Squire']));
    expect(blockChoices(t, [['Test Squire', 1], ['Test Walker', 1]])).toStrictEqual({ 'Big Guard': ['Test Walker'], 'Even Guard': ['Test Squire', 'Test Walker'] });
  });

  it('"They can\'t be blocked this turn except by creatures with flying or reach": the creatures there as it resolves (CR 611.2c)', () => {
    const sprint = readCard('Test Sprint', 'Sorcery', '{R}', "Creatures you control get +2/+0 and gain haste until end of turn. They can't be blocked this turn except by creatures with flying or reach.");
    const late = written('Late Runner', 'Creature — Soldier', '{W}', 'Haste', { pt: '1/1' });
    const t = playTable({ hands: [[sprint, late], []], battlefield: [[plain('Test Runner', '1/1')], [
      written('Web Guard', 'Creature — Spider', '{1}', 'Reach', { pt: '1/3' }), plain('Ground Guard', '2/2'),
    ]] });
    t.cast(0, 'Test Sprint');
    t.cast(0, 'Late Runner');
    expect(blockChoices(t, [['Test Runner', 1], ['Late Runner', 1]])).toStrictEqual({ 'Web Guard': ['Test Runner', 'Late Runner'], 'Ground Guard': ['Late Runner'] });
  });
});

describe('requirements to block (CR 509.1c)', () => {
  const zealot = readCard('Test Zealot', 'Creature — Soldier', '{1}', 'Test Zealot blocks each combat if able.', '1/1');

  it('"blocks each combat if able": it must block when it can, whichever attacker', () => {
    const t = playTable({ battlefield: [[plain('Raider A', '2/2'), plain('Raider B', '2/2')], [zealot, plain('Free Guard', '1/1')]] });
    const p = toBlocks(t, [['Raider A', 1], ['Raider B', 1]]);
    expect(p.body.k === 'blockers' && p.body.options.map((o) => o.must ?? false)).toStrictEqual([true, false]);
    // The suggested answer obeys it, so "all defaults" never stalls.
    expect(p.default).toMatchObject({ k: 'blockers', blocks: [{ id: t.sc.id('Test Zealot') }] });
    expect(refuse(t, blocks(t))).toMatch(/Test Zealot blocks this combat if able/);
    expect(refuse(t, blocks(t, ['Free Guard', 'Raider A']))).toMatch(/Test Zealot blocks/);
    answer(t, blocks(t, ['Test Zealot', 'Raider B']));
    expect(t.sc.state.turn.combat?.blockers).toHaveLength(1);
  });

  it('does not bind when it cannot block: tapped, or nothing it may block', () => {
    const flyer = written('Sky Raider', 'Creature — Bird', '{1}', 'Flying', { pt: '2/2' });
    const t = playTable({ battlefield: [[flyer], [zealot, plain('Free Guard', '1/1')]] });
    // No creature can block a flyer: nobody is asked, and the damage goes through.
    fight(t, [['Sky Raider', 1]]);
    expect(t.life(1)).toBe(38);
    const t2 = playTable({ battlefield: [[plain('Raider A', '2/2')], [placed(zealot, { tapped: true }), plain('Free Guard', '1/1')]] });
    toBlocks(t2, [['Raider A', 1]]);
    answer(t2, blocks(t2));
    expect(t2.sc.state.turn.combat?.blockers).toHaveLength(0);
  });

  it('a requirement that fights a restriction loses: menace needs two blockers, one zealot stays home', () => {
    const brute = written('Menace Raider', 'Creature — Ogre', '{1}', 'Menace', { pt: '3/3' });
    const t = playTable({ battlefield: [[brute], [zealot]] });
    expect(kinds(fight(t, [['Menace Raider', 1]]), 'requirement')).toStrictEqual([]);
    expect(t.life(1)).toBe(37);
    // With a second creature the pair may block or not: the zealot alone can never obey, so nothing is demanded of it.
    const t2 = playTable({ battlefield: [[brute], [zealot, plain('Free Guard', '1/1')]] });
    const p = toBlocks(t2, [['Menace Raider', 1]]);
    expect(refuse(t2, blocks(t2))).toMatch(/Test Zealot blocks this combat if able/);
    expect(p.default).toMatchObject({ k: 'blockers', blocks: [{}, {}] });
    answer(t2, blocks(t2, ['Test Zealot', 'Menace Raider'], ['Free Guard', 'Menace Raider']));
  });

  it('"That creature blocks this turn if able", from a trigger, for this turn only', () => {
    const herald = readCard('Test Herald', 'Creature — Soldier', '{2}', 'When Test Herald enters, untap target creature. That creature blocks this turn if able.', '1/1');
    const t = playTable({ hands: [[herald], []], battlefield: [[plain('Raider A', '2/2')], [placed(plain('Drowsy Guard', '1/1'), { tapped: true }), plain('Free Guard', '1/1')]] });
    t.cast(0, 'Test Herald', aimAt(['Drowsy Guard']));
    expect(t.sc.find('Drowsy Guard').status.tapped).toBe(false);
    toBlocks(t, [['Raider A', 1]]);
    expect(refuse(t, blocks(t, ['Free Guard', 'Raider A']))).toMatch(/Drowsy Guard blocks this combat if able/);
    answer(t, blocks(t, ['Drowsy Guard', 'Raider A']));
    t.d.run((s) => s.turn.active === 1);
    expect(t.sc.state.combatRules).toBeUndefined();
  });

  it('"It blocks ~ this combat if able": that attacker and no other, and only while it can', () => {
    const duelist = readCard('Test Duelist', 'Creature — Knight', '{2}', 'Whenever Test Duelist attacks, choose up to one target creature defending player controls. It blocks Test Duelist this combat if able.', '3/3');
    const t = playTable({ battlefield: [[duelist, plain('Raider A', '2/2')], [plain('Called Guard', '1/1'), plain('Free Guard', '1/1')]] });
    const chooseGuard: Chooser = aimAt(['Called Guard']);
    // The trigger's target is asked for on the way to the blockers prompt.
    for (let i = 0; i < 50 && prompt0(t)?.body.k !== 'blockers'; i++) {
      const p = prompt0(t);
      if (!p) { t.d.act(t.sc.state.turn.priority as Seat, { t: 'pass' }); continue; }
      const mine = p.body.k === 'attackers' ? { k: 'attackers' as const, attacks: [{ id: t.sc.id('Test Duelist'), target: { player: 1 } }, { id: t.sc.id('Raider A'), target: { player: 1 } }] } : chooseGuard(p, t) ?? p.default;
      answer(t, mine);
    }
    expect(t.sc.state.combatRules).toMatchObject([{ rule: { k: 'mustBlock', whom: t.sc.id('Test Duelist') }, objs: [t.sc.id('Called Guard')], combat: true }]);
    expect(refuse(t, blocks(t, ['Called Guard', 'Raider A']))).toMatch(/Called Guard blocks Test Duelist if able/);
    expect(refuse(t, blocks(t))).toMatch(/Called Guard blocks Test Duelist if able/);
    answer(t, blocks(t, ['Called Guard', 'Test Duelist'], ['Free Guard', 'Raider A']));
    toMain2(t);
    // "This combat": the rule ends with it.
    expect(t.sc.state.combatRules).toBeUndefined();
  });

  it('"target creature defending player controls blocks it this turn if able": "it" is the attacker the trigger is about', () => {
    const taunter = readCard('Test Taunter', 'Creature — Knight', '{2}', 'Whenever Test Taunter attacks, target creature defending player controls blocks it this turn if able.', '3/3');
    const t = playTable({ battlefield: [[taunter, plain('Raider A', '2/2')], [plain('Called Guard', '1/1')]] });
    for (let i = 0; i < 50 && prompt0(t)?.body.k !== 'blockers'; i++) {
      const p = prompt0(t);
      if (!p) { t.d.act(t.sc.state.turn.priority as Seat, { t: 'pass' }); continue; }
      answer(t, p.body.k === 'attackers' ? { k: 'attackers' as const, attacks: [{ id: t.sc.id('Test Taunter'), target: { player: 1 } }, { id: t.sc.id('Raider A'), target: { player: 1 } }] } : aimAt(['Called Guard'])(p, t) ?? p.default);
    }
    expect(t.sc.state.combatRules).toMatchObject([{ rule: { k: 'mustBlock', whom: t.sc.id('Test Taunter') }, objs: [t.sc.id('Called Guard')] }]);
    expect(refuse(t, blocks(t, ['Called Guard', 'Raider A']))).toMatch(/Called Guard blocks Test Taunter if able/);
  });

  it('"All creatures able to block ~ do so": each that can, and two such attackers share the blockers out freely', () => {
    const lure = (name: string) => readCard(name, 'Creature — Beast', '{2}', 'All creatures able to block ' + name + ' do so.', '2/2');
    const t = playTable({ battlefield: [[lure('Test Lure'), plain('Raider A', '2/2')], [plain('Guard A', '1/1'), plain('Guard B', '1/1')]] });
    toBlocks(t, [['Test Lure', 1], ['Raider A', 1]]);
    expect(refuse(t, blocks(t, ['Guard A', 'Test Lure'], ['Guard B', 'Raider A']))).toMatch(/Guard B blocks Test Lure if able/);
    answer(t, blocks(t, ['Guard A', 'Test Lure'], ['Guard B', 'Test Lure']));
    // Two lures and one block each: no declaration obeys both, either is right (CR 509.1c), none is refused for the other.
    const t2 = playTable({ battlefield: [[lure('Test Lure'), lure('Other Lure')], [plain('Guard A', '1/1')]] });
    toBlocks(t2, [['Test Lure', 1], ['Other Lure', 1]]);
    expect(refuse(t2, blocks(t2))).toMatch(/Guard A blocks/);
    answer(t2, blocks(t2, ['Guard A', 'Other Lure']));
    expect(t2.sc.state.turn.combat?.blockers).toHaveLength(1);
  });

  it('too many ways to block to count: any legal declaration stands, and the log names who was left out', () => {
    const lure = (name: string) => readCard(name, 'Creature — Beast', '{2}', 'All creatures able to block ' + name + ' do so.', '2/2');
    const lures = ['Lure A', 'Lure B', 'Lure C', 'Lure D'];
    const guards = Array.from({ length: 8 }, (_, i) => 'Guard ' + (i + 1));
    const t = playTable({ battlefield: [lures.map(lure), guards.map((g) => plain(g, '1/1'))] });
    const p = toBlocks(t, lures.map((l) => [l, 1] as [string, Seat]));
    expect(p.default).toStrictEqual({ k: 'blockers', blocks: [] });
    const events = answer(t, blocks(t, ['Guard 1', 'Lure A'])).events;
    expect(kinds(events, 'requirement')).toHaveLength(8);
    expect(kinds(events, 'requirement')[0]).toMatchObject({ what: 'block' });
    expect(t.sc.state.turn.combat?.blockers).toHaveLength(1);
  });

  it('"all opposing creatures must block this turn if able", only when the condition held as it resolved', () => {
    const press = readCard('Test Press', 'Sorcery', '{R}', 'If you control a creature with power 5 or greater, all opposing creatures must block this turn if able.');
    const t = playTable({ hands: [[press], []], battlefield: [[plain('Test Giant', '5/5')], [plain('Guard A', '1/1'), plain('Guard B', '1/1')]] });
    t.cast(0, 'Test Press');
    toBlocks(t, [['Test Giant', 1]]);
    expect(refuse(t, blocks(t, ['Guard A', 'Test Giant']))).toMatch(/Guard B blocks this combat if able/);
    answer(t, blocks(t, ['Guard A', 'Test Giant'], ['Guard B', 'Test Giant']));
    const t2 = playTable({ hands: [[press], []], battlefield: [[plain('Test Runt', '4/4')], [plain('Guard A', '1/1')]] });
    t2.cast(0, 'Test Press');
    expect(t2.sc.state.combatRules).toBeUndefined();
    toBlocks(t2, [['Test Runt', 1]]);
    answer(t2, blocks(t2));
  });

  it('"can block an additional creature each combat" (CR 509.1a): two, not three', () => {
    const wall = readCard('Test Bulwark', 'Creature — Wall', '{2}', 'Test Bulwark can block an additional creature each combat.', '0/6');
    const t = playTable({ battlefield: [[plain('Raider A', '1/1'), plain('Raider B', '1/1'), plain('Raider C', '1/1')], [wall, plain('Free Guard', '1/1')]] });
    const p = toBlocks(t, [['Raider A', 1], ['Raider B', 1], ['Raider C', 1]]);
    expect(p.body.k === 'blockers' && p.body.options.map((o) => o.maxBlocks)).toStrictEqual([2, 1]);
    expect(refuse(t, blocks(t, ['Test Bulwark', 'Raider A', 'Raider B', 'Raider C']))).toMatch(/at most 2 attackers/);
    expect(refuse(t, blocks(t, ['Free Guard', 'Raider A', 'Raider B']))).toMatch(/at most 1 attacker/);
    answer(t, blocks(t, ['Test Bulwark', 'Raider A', 'Raider B']));
    toMain2(t);
    expect(t.life(1)).toBe(39);
  });
});

describe('costs to attack and to block (CR 508.1g-j, 509.1d-g)', () => {
  const toll = readCard('Test Tollgate', 'Enchantment', '{2}', "Creatures can't attack you unless their controller pays {1} for each of those creatures.");

  it('the cost is asked for after the attackers are chosen, through the pay prompt; paid, the attack is declared', () => {
    const t = playTable({ pools: ['', ''], battlefield: [[plain('Raider A', '2/2'), plain('Raider B', '2/2'), ...forests(3)], [toll]] });
    const events = fight(t, [['Raider A', 1], ['Raider B', 1]], [], pay);
    const asked = t.asked.find((p) => p.body.k === 'pay') as Prompt;
    expect(asked.body).toMatchObject({ k: 'pay', declaring: 'attack', cost: { mana: [{ kind: 'generic', n: 2 }] } });
    expect(kinds(events, 'attack')).toHaveLength(2);
    expect(t.life(1)).toBe(36);
    expect(['Forest 1', 'Forest 2', 'Forest 3'].filter((f) => t.sc.find(f).status.tapped)).toHaveLength(2);
  });

  it('the attackers prompt says what each attack costs; taking the declaration back asks again, and nothing was tapped or paid', () => {
    const t = playTable({ pools: ['', ''], battlefield: [[plain('Raider A', '2/2'), ...forests(1)], [toll]] });
    t.d.run((s) => s.pending?.prompts[0]?.body.k === 'attackers');
    expect(prompt0(t).body).toMatchObject({ k: 'attackers', options: [{ costs: [{ mana: [{ kind: 'generic', n: 1 }] }] }] });
    answer(t, { k: 'attackers', attacks: [{ id: t.sc.id('Raider A'), target: { player: 1 } }] });
    // The default pays the proposed plan, as for any payment.
    expect(prompt0(t)).toMatchObject({ body: { k: 'pay', declaring: 'attack' }, default: { k: 'pay', plan: { taps: [{ source: t.sc.id('Forest 1') }] } } });
    // While it is up the player may tap for mana, as for any payment (CR 508.1i, 605.3a).
    expect(legalActions(t.sc.state, t.sc.lib, 0).map((h) => h.action.t)).toContain('manaAbility');
    answer(t, { k: 'pay', plan: null, back: true });
    expect(prompt0(t).body.k).toBe('attackers');
    expect(t.sc.find('Raider A').status.tapped).toBe(false);
    expect(t.sc.state.turn.combat?.attackers).toStrictEqual([]);
    answer(t, { k: 'attackers', attacks: [] });
    expect(t.sc.state.turn.combat?.attackers ?? []).toStrictEqual([]);
  });

  it('a cost that cannot be paid is refused with the reason, and the declaration can still be taken back', () => {
    const t = playTable({ pools: ['', ''], battlefield: [[plain('Raider A', '2/2')], [toll]] });
    t.d.run((s) => s.pending?.prompts[0]?.body.k === 'attackers');
    answer(t, { k: 'attackers', attacks: [{ id: t.sc.id('Raider A'), target: { player: 1 } }] });
    expect(prompt0(t)).toMatchObject({ body: { k: 'pay', plan: null }, default: { k: 'pay', plan: null, back: true } });
    expect(refuse(t, { k: 'pay', plan: null })).toMatch(/cannot pay/);
    // Every default from here ends the combat: nobody is ever stuck in the payment.
    toMain2(t);
    expect(t.life(1)).toBe(40);
  });

  it('mana made by hand while the cost is asked pays it from the pool (CR 508.1i)', () => {
    const t = playTable({ pools: ['', ''], battlefield: [[plain('Raider A', '2/2'), ...forests(1)], [toll]] });
    t.d.run((s) => s.pending?.prompts[0]?.body.k === 'attackers');
    answer(t, { k: 'attackers', attacks: [{ id: t.sc.id('Raider A'), target: { player: 1 } }] });
    const tap = legalActions(t.sc.state, t.sc.lib, 0).find((h) => h.action.t === 'manaAbility');
    t.d.act(0, tap!.action);
    expect(prompt0(t)).toMatchObject({ body: { k: 'pay', declaring: 'attack', plan: { taps: [], fromPool: [0] } } });
    answer(t, { k: 'pay', plan: null });
    expect(t.sc.state.turn.combat?.attackers.map((a) => a.id)).toStrictEqual([t.sc.id('Raider A')]);
    expect(t.sc.state.players[0]?.pool).toStrictEqual([]);
  });

  it('with every default the cost is paid when it can be (the attack was chosen on purpose)', () => {
    const t = playTable({ pools: ['', ''], battlefield: [[plain('Raider A', '2/2'), ...forests(1)], [toll]] });
    t.d.run((s) => s.pending?.prompts[0]?.body.k === 'attackers');
    // The suggested attack never includes a creature that costs something.
    expect(prompt0(t).default).toStrictEqual({ k: 'attackers', attacks: [] });
    answer(t, { k: 'attackers', attacks: [{ id: t.sc.id('Raider A'), target: { player: 1 } }] });
    toMain2(t);
    expect(t.life(1)).toBe(38);
    expect(t.sc.find('Forest 1').status.tapped).toBe(true);
  });

  it('does not bind attacks on another player, and "all defaults" attacks nobody at a cost', () => {
    const t = playTable({ players: 3, pools: ['', '', ''], battlefield: [[plain('Raider A', '2/2'), ...forests(1)], [toll], []] });
    fight(t, [['Raider A', 2]]);
    expect(t.asked.some((p) => p.body.k === 'pay')).toBe(false);
    expect(t.life(2)).toBe(38);
    expect(t.sc.find('Forest 1').status.tapped).toBe(false);
  });

  it('"can\'t attack or block this turn unless their controller pays {2} for each of those creatures": blocking costs too', () => {
    const warden = readCard('Test Warden', 'Creature — Wizard', '{2}', "{T}: Up to two target creatures opponents control can't attack or block this turn unless their controller pays {2} for each of those creatures.", '1/1');
    const t = playTable({ pools: ['', ''], battlefield: [[warden, plain('Raider A', '2/2')], [plain('Taxed Guard', '1/1'), plain('Free Guard', '1/1'), ...forests(2, 'Their Forest')]] });
    t.activate(0, 'Test Warden', 0, aimAt(['Taxed Guard']));
    expect(t.sc.state.combatRules?.map((e) => e.rule.k)).toStrictEqual(['attackCost', 'blockCost']);
    const p = toBlocks(t, [['Raider A', 1]]);
    expect(p.body.k === 'blockers' && p.body.options.map((o) => o.cost ?? null)).toMatchObject([{ mana: [{ kind: 'generic', n: 2 }] }, null]);
    answer(t, blocks(t, ['Taxed Guard', 'Raider A']));
    expect(prompt0(t)).toMatchObject({ seat: 1, body: { k: 'pay', declaring: 'block', cost: { mana: [{ kind: 'generic', n: 2 }] } } });
    // Not paid: no block was made, and the blockers are asked for again.
    answer(t, { k: 'pay', plan: null, back: true });
    expect(prompt0(t).body.k).toBe('blockers');
    expect(t.sc.state.turn.combat?.blockers).toStrictEqual([]);
    answer(t, blocks(t, ['Taxed Guard', 'Raider A']));
    answer(t, { k: 'pay', plan: (prompt0(t).body as Extract<Prompt['body'], { k: 'pay' }>).plan });
    expect(t.sc.state.turn.combat?.blockers.map((b) => b.id)).toStrictEqual([t.sc.id('Taxed Guard')]);
    expect([t.sc.find('Their Forest 1').status.tapped, t.sc.find('Their Forest 2').status.tapped]).toStrictEqual([true, true]);
    // The other guard blocks for nothing.
    const t2 = playTable({ pools: ['', ''], battlefield: [[warden, plain('Raider A', '2/2')], [plain('Taxed Guard', '1/1'), plain('Free Guard', '1/1')]] });
    t2.activate(0, 'Test Warden', 0, aimAt(['Taxed Guard']));
    toBlocks(t2, [['Raider A', 1]]);
    answer(t2, blocks(t2, ['Free Guard', 'Raider A']));
    expect(t2.sc.state.turn.combat?.blockers.map((b) => b.id)).toStrictEqual([t2.sc.id('Free Guard')]);
  });

  it('nobody has to pay to obey a requirement (CR 509.1c): a taxed creature that "blocks if able" may stay home', () => {
    const zealot = readCard('Test Zealot', 'Creature — Soldier', '{1}', 'Test Zealot blocks each combat if able.', '1/1');
    const levy = readCard('Test Levy', 'Enchantment', '{2}', "Creatures can't block unless their controller pays {1} for each of those creatures.");
    const t = playTable({ pools: ['', ''], battlefield: [[plain('Raider A', '2/2'), levy], [zealot, ...forests(1, 'Their Forest')]] });
    const p = toBlocks(t, [['Raider A', 1]]);
    expect(p.body.k === 'blockers' && p.body.options[0]).toMatchObject({ cost: { mana: [{ kind: 'generic', n: 1 }] } });
    expect(p.body.k === 'blockers' && p.body.options[0]?.must).toBeUndefined();
    answer(t, blocks(t));
    expect(t.sc.state.turn.combat?.blockers).toStrictEqual([]);
  });

  it('"Until end of turn, those creatures can\'t attack or block unless their controller pays {2} for each of them": the chosen ones, this turn', () => {
    const jailer = readCard('Test Jailer', 'Enchantment', '{2}', "At the beginning of each combat, choose up to two target creatures. Until end of turn, those creatures can't attack or block unless their controller pays {2} for each of them.");
    const t = playTable({ pools: ['', ''], battlefield: [[plain('Raider A', '2/2'), plain('Raider B', '2/2'), ...forests(2)], [jailer]] });
    const events = fight(t, [['Raider A', 1], ['Raider B', 1]], [], both(aimAt(['Raider A']), pay));
    expect((t.asked.find((p) => p.body.k === 'pay') as Prompt).body).toMatchObject({ declaring: 'attack', cost: { mana: [{ kind: 'generic', n: 2 }] } });
    expect(kinds(events, 'attack')).toHaveLength(2);
    expect(t.life(1)).toBe(36);
  });
});

describe('"can\'t attack unless ... is also attacking" (CR 508.1c)', () => {
  const roster = readCard('Test Roster', 'Enchantment', '{2}', "Creatures you control other than legendary Knights get -1/-0 and can't attack unless a legendary Knight is also attacking.");
  const hero = plain('Test Paladin', '3/3', 'Legendary Creature — Knight');

  it('alone it is refused; beside the Knight it attacks; the Knight needs nobody', () => {
    const t = playTable({ battlefield: [[roster, hero, plain('Test Squire', '2/2')], []] });
    t.d.run((s) => s.pending?.prompts[0]?.body.k === 'attackers');
    const atk = (...names: string[]) => ({ k: 'attackers' as const, attacks: names.map((n) => ({ id: t.sc.id(n), target: { player: 1 } })) });
    expect(refuse(t, atk('Test Squire'))).toMatch(/Test Squire can't attack unless/);
    answer(t, atk('Test Squire', 'Test Paladin'));
    toMain2(t);
    // 3 from the Knight, 2 - 1 from the Squire.
    expect(t.life(1)).toBe(36);
    const t2 = playTable({ battlefield: [[roster, hero, plain('Test Squire', '2/2')], []] });
    fight(t2, [['Test Paladin', 1]]);
    expect(t2.life(1)).toBe(37);
  });

  it('without the card nothing is asked of the Squire', () => {
    const t = playTable({ battlefield: [[hero, plain('Test Squire', '2/2')], []] });
    fight(t, [['Test Squire', 1]]);
    expect(t.life(1)).toBe(38);
  });
});

describe('combat damage by toughness (CR 510.1a) and damage that can\'t be prevented (CR 615.12)', () => {
  it('"assigns combat damage equal to its toughness rather than its power": the enchanted creature, not the others', () => {
    const stone = readCard('Test Lodestone', 'Enchantment — Aura', '{1}', 'Enchant creature\nEnchanted creature gets +0/+3 and deals combat damage with its toughness rather than its power.');
    const t = playTable({ hands: [[stone], []], battlefield: [[plain('Test Turtle', '1/4'), plain('Other Turtle', '1/4')], []] });
    t.cast(0, 'Test Lodestone', aimAt(['Test Turtle']));
    fight(t, [['Test Turtle', 1], ['Other Turtle', 1]]);
    // 7 by toughness, 1 by power.
    expect(t.life(1)).toBe(32);
  });

  it('"This damage can\'t be prevented" goes through a prevention effect; other damage does not', () => {
    const lance = readCard('Test Lance', 'Instant', '{R}', "Test Lance deals 3 damage to target creature. This damage can't be prevented.");
    const dart = readCard('Test Dart', 'Instant', '{R}', 'Test Dart deals 3 damage to target creature.');
    const ward = readCard('Test Shellback', 'Creature — Turtle', '{2}', 'Prevent all damage that would be dealt to Test Shellback.', '1/3');
    const t = playTable({ hands: [[dart, lance], []], battlefield: [[], [ward]] });
    t.cast(0, 'Test Dart', aimAt(['Test Shellback']));
    expect(t.sc.find('Test Shellback').zone).toBe('battlefield');
    t.cast(0, 'Test Lance', aimAt(['Test Shellback']));
    expect(t.sc.find('Test Shellback').zone).toBe('graveyard');
  });
});

describe('an attacker made blocked (CR 509.1h)', () => {
  const net = readCard('Test Net', 'Artifact', '{1}', '{T}: Target unblocked attacking creature becomes blocked.');

  it('after blockers: it deals no combat damage, though no creature blocks it; a blocked or absent attacker is no target', () => {
    const t = playTable({ battlefield: [[plain('Raider A', '3/3'), plain('Raider B', '2/2')], [net, plain('Free Guard', '1/1')]] });
    toBlocks(t, [['Raider A', 1], ['Raider B', 1]]);
    answer(t, blocks(t, ['Free Guard', 'Raider B']));
    // Seat 0 has priority in the declare blockers step first.
    t.d.pass(0);
    t.d.act(1, { t: 'activate', obj: t.sc.id('Test Net'), ability: 0 });
    // Only an attacker nobody blocked is a legal target.
    expect(refuse(t, { k: 'targets', chosen: [[{ obj: t.sc.id('Raider B') }]] })).toBeTruthy();
    expect(refuse(t, { k: 'targets', chosen: [[{ obj: t.sc.id('Free Guard') }]] })).toBeTruthy();
    const events = t.settle(aimAt(['Raider A']));
    expect(kinds(events, 'becameBlocked')).toStrictEqual([{ k: 'becameBlocked', obj: t.sc.id('Raider A') }]);
    toMain2(t);
    expect(t.life(1)).toBe(40);
  });
});

describe('the players can still correct anything (docs/RULES-ENGINE.md, fix tool)', () => {
  it('a fix puts a blocker where a restriction said no, and takes a creature that had to block out of combat', () => {
    const sneak = readCard('Test Sneak', 'Creature — Rogue', '{2}', "Test Sneak can't be blocked except by creatures with greater power.", '3/3');
    const zealot = readCard('Test Zealot', 'Creature — Soldier', '{1}', 'Test Zealot blocks each combat if able.', '1/1');
    const t = playTable({ battlefield: [[sneak, plain('Raider A', '1/1')], [zealot, plain('Small Guard', '1/1')]] });
    toBlocks(t, [['Test Sneak', 1], ['Raider A', 1]]);
    answer(t, blocks(t, ['Test Zealot', 'Raider A']));
    t.d.act(1, { t: 'fix', op: { op: 'addBlocker', obj: t.sc.id('Small Guard'), blocking: t.sc.id('Test Sneak') } });
    t.d.act(1, { t: 'fix', op: { op: 'removeFromCombat', obj: t.sc.id('Test Zealot') } });
    expect(t.sc.state.turn.combat?.blockers.map((b) => b.id)).toStrictEqual([t.sc.id('Small Guard')]);
    toMain2(t);
    // Raider A was blocked when the Zealot left (CR 506.4): only the fix decides, the game goes on.
    expect(t.life(1)).toBe(40);
    expect(t.sc.find('Small Guard').zone).toBe('graveyard');
  });

  it('a fix adds an attacker past an attack cost, and re-asking a payment takes the declaration back to its question', () => {
    const toll = readCard('Test Tollgate', 'Enchantment', '{2}', "Creatures can't attack you unless their controller pays {1} for each of those creatures.");
    const t = playTable({ pools: ['', ''], battlefield: [[plain('Raider A', '2/2'), plain('Raider B', '2/2'), ...forests(1)], [toll]] });
    t.d.run((s) => s.pending?.prompts[0]?.body.k === 'attackers');
    answer(t, { k: 'attackers', attacks: [{ id: t.sc.id('Raider A'), target: { player: 1 } }] });
    expect(prompt0(t).body.k).toBe('pay');
    t.d.act(0, { t: 'fix', op: { op: 'reaskPrompt' } });
    expect(prompt0(t).body).toMatchObject({ k: 'pay', declaring: 'attack' });
    answer(t, { k: 'pay', plan: null, back: true });
    answer(t, { k: 'attackers', attacks: [] });
    t.d.act(0, { t: 'fix', op: { op: 'addAttacker', obj: t.sc.id('Raider B'), target: { player: 1 } } });
    expect(t.sc.state.turn.combat?.attackers.map((a) => a.id)).toStrictEqual([t.sc.id('Raider B')]);
    expect(defaultAnswer(t.sc.state, t.sc.lib, 0) ?? defaultAnswer(t.sc.state, t.sc.lib, 1)).not.toBeNull();
  });
});
