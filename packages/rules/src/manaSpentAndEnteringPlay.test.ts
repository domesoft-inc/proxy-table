// What mana does for the spell it is spent on, and what a spell's permanent enters with, read from
// invented card text and played: "when you spend this mana to cast your commander" (CR 106.6a), "if
// that mana is spent on ..., it gains haste" with no trigger (CR 106.6), counters the permanent a
// spell becomes enters with (CR 614.12, 400.7a), and how often a commander was cast from the command
// zone (CR 903.8).
import { describe, expect, it } from 'vitest';
import { legalActions } from './index.js';
import { chars } from './characteristics.js';
import type { Prompt } from './prompts.js';
import { aimAt, both, countersOf, playTable, readCard, readings, say, written, type Chooser, type PlayTable } from './testing/play.js';
import { basic, commander, creature, placed, type CardSpec } from './testing/scenario.js';

const read = (text: string): string[] => readings(written('Test Words', 'Land', '', text));
const dragon = (name = 'Test Drake'): CardSpec => written(name, 'Creature — Dragon', '{1}', '', { pt: '2/2' });
const lands = (n: number): CardSpec[] => Array.from({ length: n }, () => basic('Plains'));
const tapFor = (t: PlayTable, name: string, ability: number, choice: number | null = null): void => { t.d.act(0, { t: 'manaAbility', obj: t.sc.id(name), ability, choice }); t.settle(); };

describe('mana spent on your commander', () => {
  const palace = readCard('Test Court', 'Land', '', "{1}, {T}: Add one mana of any color in your commander's color identity. If you spend this mana to cast your commander, it enters with a number of additional +1/+1 counters on it equal to the number of times it's been cast from the command zone this game.");
  const hall = readCard('Test School', 'Land', '', "{1}, {T}: Add one mana of any color. When you spend this mana to cast your commander, scry X, where X is the number of times it's been cast from the command zone this game.");
  const chief = commander('Test Chief', '{G}', 2, 2);
  it('counts this cast of it as one of the times', () => {
    const t = playTable({ battlefield: [[palace, hall], []], command: [[chief], []], libraries: [lands(5), []], hands: [[readCard('Test Smite', 'Instant', '{B}', 'Destroy target creature.')], []], pools: ['C', ''] });
    tapFor(t, 'Test Court', 0);
    t.cast(0, 'Test Chief');
    expect([t.sc.find('Test Chief').zone, countersOf(t, 'Test Chief')]).toStrictEqual(['battlefield', 1]);
  });
  it('triggers for the commander alone', () => {
    for (const [name, scries] of [['Test Chief', 1], ['Test Bear', 0]] as const) {
      const t = playTable({ battlefield: [[hall], []], command: [[chief], []], hands: [[creature('Test Bear', '{G}', 2, 2)], []], libraries: [lands(5), []], pools: ['C', ''] });
      tapFor(t, 'Test School', 0, 4);
      const events = t.cast(0, name);
      expect([t.sc.find(name).zone, events.filter(({ e }) => e.k === 'trigger').length]).toStrictEqual(['battlefield', scries]);
    }
  });
});

describe('a mana ability that costs mana', () => {
  const seal = readCard('Test Seal', 'Artifact', '{2}', '{1}, {T}: Add {U}{B}.');
  const pool = (t: PlayTable): string => t.sc.state.players[0]!.pool.map((u) => u.type).join('');
  it('takes it from the pool, colorless first, and is offered only when the pool has it', () => {
    const t = playTable({ battlefield: [[seal], []], pools: ['GC', ''] });
    const offered = (): boolean => legalActions(t.sc.state, t.sc.lib, 0).some((h) => h.action.t === 'manaAbility' && h.obj === t.sc.id('Test Seal'));
    expect(offered()).toBe(true);
    tapFor(t, 'Test Seal', 0);
    expect([pool(t), t.sc.find('Test Seal').status.tapped, offered()]).toStrictEqual(['GUB', true, false]);
  });
  it('is refused with an empty pool, and is no part of what a payment plans for itself', () => {
    const t = playTable({ battlefield: [[seal, basic('Forest')], []], hands: [[creature('Test Imp', '{B}', 1, 1)], []], pools: ['', ''] });
    expect(t.d.refuse(0, { t: 'manaAbility', obj: t.sc.id('Test Seal'), ability: 0, choice: null })).toMatch(/add that mana to your pool first/);
    expect(legalActions(t.sc.state, t.sc.lib, 0).some((h) => h.action.t === 'manaAbility' && h.obj === t.sc.id('Test Seal'))).toBe(false);
  });
});

describe('mana spent on a kind of spell', () => {
  const orb = readCard('Test Orb', 'Artifact', '{3}', '{T}: Add {R}. If that mana is spent on a Dragon creature spell, it gains haste until end of turn.');
  it('gives it haste as it is cast, and the creature keeps it for the turn', () => {
    for (const [card, haste] of [[dragon(), true], [creature('Test Bear', '{1}', 2, 2), false]] as const) {
      const t = playTable({ battlefield: [[orb], []], hands: [[card], []], pools: ['', ''] });
      tapFor(t, 'Test Orb', 0);
      const id = t.put(0, card.card.name);
      expect(t.sc.state.zones.stack).toStrictEqual([id]);   // No trigger waits beside the spell.
      t.settle();
      expect(chars(t.sc.state, t.sc.lib, t.sc.id(card.card.name)).keywords.includes('haste')).toBe(haste);
    }
  });
});

describe('counters the permanent enters with', () => {
  it('the next creature spell only, and nothing for one that is countered', () => {
    const summoner = readCard('Test Caller', 'Artifact', '{3}', '{T}: Add {C}. When you next cast a creature spell this turn, that creature enters with two additional +1/+1 counters on it.');
    const t = playTable({ battlefield: [[summoner], []], hands: [[dragon(), creature('Test Bear', '{1}', 2, 2)], []] });
    tapFor(t, 'Test Caller', 0);
    t.cast(0, 'Test Drake');
    t.cast(0, 'Test Bear');
    expect([countersOf(t, 'Test Drake'), countersOf(t, 'Test Bear')]).toStrictEqual([2, 0]);
  });
  it('and as many again as a permanent had that died', () => {
    const heir = readCard('Test Heir', 'Creature — Cleric', '{1}', 'Whenever another permanent you control is put into a graveyard from the battlefield, if it had one or more counters on it, you may put that number of +1/+1 counters on target creature.', '1/1');
    const t = playTable({ battlefield: [[heir, placed(creature('Test Bear', '{1}', 2, 2), { counters: { '+1/+1': 1, charge: 2 } })], []], hands: [[readCard('Test Smite', 'Instant', '{B}', 'Destroy target creature.')], []] });
    const at = (p: Prompt): Chooser => (p.body.k === 'targets' && t.sc.state.casting ? aimAt(['Test Bear']) : aimAt(['Test Heir']));
    t.cast(0, 'Test Smite', (p, tt) => at(p)(p, tt) ?? say(true)(p, tt));
    expect(countersOf(t, 'Test Heir')).toBe(3);
  });
});

describe('copies by the number of times a commander was cast', () => {
  it('are as many as that', () => {
    const drake = readCard('Test Echo', 'Artifact', '{2}', "{1}: When you next cast an instant or sorcery spell this turn, copy it for each time you've cast your commander from the command zone this game. You may choose new targets for the copies.");
    const t = playTable({ battlefield: [[drake], []], command: [[commander('Test Chief', '{G}', 2, 2)], []], hands: [[readCard('Test Gift', 'Sorcery', '{W}', 'You gain 3 life.')], []] });
    t.cast(0, 'Test Chief');
    t.activate(0, 'Test Echo', 0);
    const life = t.life(0);
    t.cast(0, 'Test Gift');
    expect(t.life(0) - life).toBe(6);
  });
});

describe('words that are not read', () => {
  it('counters it enters with, said of something that is there already; a trigger said as no trigger', () => {
    // Of a card the sentence before puts onto the battlefield it is true (CR 614.12; nextSpellPlay.test.ts).
    expect(read('When Test Words enters, return target creature card from your graveyard to the battlefield. It enters with an additional +1/+1 counter on it.')).toStrictEqual(['understood']);
    for (const text of ['Whenever Test Words attacks, it enters with an additional +1/+1 counter on it.', '{T}: Add {R}. If that mana is spent on a Dragon creature spell, draw a card.']) expect(read(text), text).not.toContain('understood');
  });
});
