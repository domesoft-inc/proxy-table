// Combat rules of much-played cards, read from invented text and played through engine.apply: limits on
// the whole combat, attacks at a price counted now, a creature that won't attack its owner.
import { describe, expect, it } from 'vitest';
import { isAutomatic } from './effects.js';
import { compileText } from './text/compile.js';
import { explainAbility } from './text/explain.js';
import type { Prompt } from './prompts.js';
import type { Seat } from './state.js';
import { blockChoices, playedWhole, readCard, type PlayTable } from './testing/play.js';
import { basic, placed } from './testing/scenario.js';

const auto = (text: string, isSpell = false): boolean => compileText(text, { isSpell }).every((a) => a.conf === 'understood' && isAutomatic(a));
const said = (text: string): string => compileText(text).map((a) => explainAbility(a)).join(' ');
const plain = (name: string, pt = '2/2', text = '') => readCard(name, 'Creature — Soldier', '{1}', text, pt);
const prompt0 = (t: PlayTable): Prompt => t.sc.state.pending?.prompts[0] as Prompt;
const attack = (t: PlayTable, ...pairs: [string, Seat][]) => ({ t: 'answer' as const, prompt: prompt0(t).id, answer: { k: 'attackers' as const, attacks: pairs.map(([n, seat]) => ({ id: t.sc.id(n), target: { player: seat } })) } });
const block = (t: PlayTable, ...pairs: [string, string][]) => ({ t: 'answer' as const, prompt: prompt0(t).id, answer: { k: 'blockers' as const, blocks: pairs.map(([b, a]) => ({ id: t.sc.id(b), attackers: [t.sc.id(a)] })) } });
const toPrompt = (t: PlayTable, k: Prompt['body']['k']): Prompt => { t.d.run((s) => s.pending?.prompts[0]?.body.k === k); return prompt0(t); };

describe('reading', () => {
  it.each([
    'No more than one creature can attack each combat.',
    'No more than two creatures can block each combat.',
    'As long as ~ is tapped, no more than one creature can attack you each combat.',
    "~ attacks each combat if able and can't attack its owner or planeswalkers its owner controls.",
    "Creatures can't attack you unless their controller pays {X} for each of those creatures, where X is the number of enchantments you control.",
  ])('is read: %s', (text) => { expect(auto(text)).toBe(true); expect(said(text)).not.toContain('undefined'); });
  it.each([
    'No more than one creature can attack each turn.',
    "Creatures can't attack you unless their controller pays {X} for each of those creatures.",
    "~ can't attack its controller.",
  ])('is not read: %s', (text) => expect(auto(text)).toBe(false));
});

describe('no more than one creature each combat (CR 508.1c, 509.1b)', () => {
  const judge = readCard('Test Judge', 'Artifact Creature — Construct', '{4}', 'No more than one creature can attack each combat.\nNo more than one creature can block each combat.', '1/5');
  it('attacking: two are refused whoever they attack, one is allowed, whoever has the rule', () => {
    const t = playedWhole({ players: 3, battlefield: [[plain('Raider A'), plain('Raider B')], [judge], []] });
    toPrompt(t, 'attackers');
    expect(t.d.refuse(0, attack(t, ['Raider A', 1], ['Raider B', 2]))).toMatch(/No more than 1 creature can attack/);
    t.d.act(0, attack(t, ['Raider A', 1]));
    expect(t.sc.state.turn.combat?.attackers).toHaveLength(1);
  });
  it('of two that must attack only one does, and the suggested attack is legal (CR 508.1d)', () => {
    const wild = (n: string) => plain(n, '2/2', n + ' attacks each combat if able.');
    const t = playedWhole({ battlefield: [[wild('Wild A'), wild('Wild B')], [judge]] });
    const p = toPrompt(t, 'attackers');
    expect(p.default?.k === 'attackers' && p.default.attacks).toHaveLength(1);
    expect(t.d.refuse(0, attack(t))).toMatch(/attacks this combat if able/);
    t.d.act(0, attack(t, ['Wild B', 1]));
    expect(t.sc.state.turn.combat?.attackers.map((a) => a.id)).toEqual([t.sc.id('Wild B')]);
  });
  const blocking = readCard('Test Turnstile', 'Artifact', '{2}', 'No more than one creature can block each combat.');
  it('blocking: one blocker in the whole combat, also with two defending players (CR 802.4)', () => {
    const t = playedWhole({ players: 3, battlefield: [[plain('Raider A'), plain('Raider B'), blocking], [plain('Guard A'), plain('Guard B')], [plain('Guard C')]] });
    toPrompt(t, 'attackers');
    t.d.act(0, attack(t, ['Raider A', 1], ['Raider B', 2]));
    toPrompt(t, 'blockers');
    expect(t.d.refuse(1, block(t, ['Guard A', 'Raider A'], ['Guard B', 'Raider A']))).toMatch(/No more than 1 creature can block/);
    t.d.act(1, block(t, ['Guard A', 'Raider A']));
    // Nobody asks the second defending player: no other creature may block.
    expect(prompt0(t)?.body.k).not.toBe('blockers');
    expect(t.sc.state.turn.combat?.blockers.map((b) => b.id)).toEqual([t.sc.id('Guard A')]);
    t.d.run((s) => s.turn.step === 'main2');
    expect(t.life(2)).toBe(38);
  });
  it('a creature with menace can then not be blocked at all (CR 702.111b)', () => {
    const t = playedWhole({ battlefield: [[plain('Mean Raider', '2/2', 'Menace'), blocking], [plain('Guard A'), plain('Guard B')]] });
    expect(blockChoices(t, [['Mean Raider', 1]])).toEqual({});
  });
  it('as long as it is tapped: only then, and only for attacks on its controller', () => {
    const duelist = plain('Test Duelist', '3/2', 'As long as Test Duelist is tapped, no more than one creature can attack you each combat.');
    for (const tapped of [true, false]) {
      const t = playedWhole({ players: 3, battlefield: [[plain('Raider A'), plain('Raider B'), plain('Raider C')], [placed(duelist, { tapped })], []] });
      toPrompt(t, 'attackers');
      const two = attack(t, ['Raider A', 1], ['Raider B', 1], ['Raider C', 2]);
      if (tapped) { expect(t.d.refuse(0, two)).toMatch(/No more than 1/); t.d.act(0, attack(t, ['Raider A', 1], ['Raider B', 2], ['Raider C', 2])); } else t.d.act(0, two);
      expect(t.sc.state.turn.combat?.attackers).toHaveLength(3);
    }
  });
});

describe('a price for each attacker counted now (CR 508.1g, 107.3)', () => {
  const aura = (n: string) => readCard(n, 'Enchantment', '{W}', 'Creatures you control have vigilance.');
  const orb = readCard('Test Aegis', 'Enchantment', '{4}{W}', "Creatures can't attack you or planeswalkers you control unless their controller pays {X} for each of those creatures, where X is the number of enchantments you control.");
  it('two enchantments: {2} for each attacker of that player, none for another', () => {
    const lands = Array.from({ length: 4 }, (_, i) => basic('Forest', 'Forest ' + i));
    const t = playedWhole({ players: 3, pools: ['', '', ''], battlefield: [[plain('Raider A'), plain('Raider B'), plain('Raider C'), ...lands], [orb, aura('Other Spell')], []] });
    const p = toPrompt(t, 'attackers');
    const o = p.body.k === 'attackers' ? p.body.options[0] : undefined;
    expect(o?.costs).toMatchObject([{ mana: [{ kind: 'generic', n: 2 }] }, null]);
    t.d.act(0, attack(t, ['Raider A', 1], ['Raider B', 1], ['Raider C', 2]));
    expect(prompt0(t)).toMatchObject({ body: { k: 'pay', cost: { mana: [{ kind: 'generic', n: 4 }] } } });
    t.d.act(0, { t: 'answer', prompt: prompt0(t).id, answer: { k: 'pay', plan: (prompt0(t).body as Extract<Prompt['body'], { k: 'pay' }>).plan } });
    expect(t.sc.state.turn.combat?.attackers).toHaveLength(3);
    expect(lands.every((_, i) => t.sc.find('Forest ' + i).status.tapped)).toBe(true);
  });
});

describe("can't attack its owner (CR 108.3, 508.1c)", () => {
  const agent = plain('Test Agent', '5/5', "Test Agent attacks each combat if able, can't be sacrificed, and can't attack its owner.");
  it('controlled by another player it must attack, and only somebody else; nobody can sacrifice it', () => {
    const cull = readCard('Test Cull', 'Sorcery', '{B}', 'Each player sacrifices a creature of their choice.');
    const t = playedWhole({ players: 3, hands: [[cull], [], []], battlefield: [[], [placed(agent, { controller: 0 })], []] });
    t.cast(0, 'Test Cull');
    expect(t.sc.find('Test Agent').zone).toBe('battlefield');
    const p = toPrompt(t, 'attackers');
    expect(p.body.k === 'attackers' && p.body.options[0]?.targets).toEqual([{ player: 2 }]);
    expect(t.d.refuse(0, attack(t))).toMatch(/attacks this combat if able/);
    t.d.act(0, attack(t, ['Test Agent', 2]));
  });
  it('with only its owner left to attack it stays home', () => {
    const t = playedWhole({ battlefield: [[], [placed(agent, { controller: 0 })]] });
    t.d.run((s) => s.turn.step === 'main2');
    expect(t.life(1)).toBe(40);
  });
});
