// Battles (CR 310), from invented card text to what happens at the table: defense counters, the
// protector, attacking and blocking, damage, and a Siege's defeat.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { attackOptions, blockOptions } from './combat.js';
import type { Prompt } from './prompts.js';
import type { Seat, Target } from './state.js';
import { fight, playTable, say, written, aimAt, type PlayTable } from './testing/play.js';
import { basic, placed, type CardSpec } from './testing/scenario.js';
import { viewFor } from './view.js';

const beast = written('Test Colossus', 'Creature — Beast', '', '', { pt: '4/4' });
const siege = (name = 'Test Siege', defense: string | null = '3'): CardSpec =>
  written(name, 'Battle — Siege', '{2}{R}', 'When this Siege enters, draw a card.', { ...(defense === null ? {} : { loyalty: defense }), back: beast });
const soldier = (name: string, pt = '2/2'): CardSpec => written(name, 'Creature — Soldier', '{1}{W}', '', { pt });
const bolt = written('Test Bolt', 'Instant', '{R}', 'Test Bolt deals 5 damage to any target.');
const deck = (n = 14): CardSpec[] => Array.from({ length: n }, (_x, i) => basic('Forest', 'Spare Forest ' + i));
const onBoard = (spec: CardSpec, defense = 3) => placed(spec, { counters: { defense } });

const d = (t: PlayTable, name: string) => chars(t.sc.state, t.sc.lib, t.sc.id(name));
const protector = (t: PlayTable, name: string): Seat | undefined => t.sc.find(name).protector;
const defense = (t: PlayTable, name: string): number => t.sc.find(name).counters.defense ?? 0;
const zoneOf = (t: PlayTable, name: string): string => t.sc.find(name).zone;
const libraries = (seats = 2) => Array.from({ length: seats }, () => deck());
const targetsOf = (t: PlayTable, attacker: string): Target[] => attackOptions(t.sc.state, t.sc.lib).find((o) => o.id === t.sc.id(attacker))?.targets ?? [];
/** Runs the game on to the declaration of attackers. */
const toAttack = (t: PlayTable): void => {
  t.d.run((s) => s.pending?.prompts[0]?.body.k === 'attackers', 200);
};
/** One combat with these creatures attacking these permanents, everything else by default. */
const assault = (t: PlayTable, attacks: [string, string][], blocks: [string, string][] = [], yes = true): void => {
  toAttack(t);
  const p = t.sc.state.pending?.prompts[0] as Prompt;
  t.d.act(p.seat, { t: 'answer', prompt: p.id, answer: { k: 'attackers', attacks: attacks.map(([a, b]) => ({ id: t.sc.id(a), target: { obj: t.sc.id(b) } })) } });
  fight(t, [], blocks, say(yes));
};

describe('a Siege entering (CR 310.4b, 310.12a)', () => {
  it('enters with its printed defense, is protected by the opponent, and its enters ability happens', () => {
    const t = playTable({ hands: [[siege()], []], libraries: libraries() });
    const before = t.hand(0).length;
    t.cast(0, 'Test Siege');
    expect(defense(t, 'Test Siege')).toBe(3);
    expect(protector(t, 'Test Siege')).toBe(1);
    expect(t.hand(0).length).toBe(before);   // the Siege left the hand, a card was drawn
    const seen = viewFor(t.sc.state, t.sc.lib, 0).battlefield.find((c) => c.id === t.sc.id('Test Siege'));
    expect(seen).toMatchObject({ protector: 1, counters: { defense: 3 } });
  });

  it('asks its controller which opponent protects it when there are several', () => {
    const t = playTable({ players: 3, hands: [[siege()], [], []], libraries: libraries(3) });
    t.cast(0, 'Test Siege', (p) => (p.body.k === 'choosePlayer' ? { k: 'choosePlayer', seat: 2 } : undefined));
    const asked = t.asked.find((p) => p.body.k === 'choosePlayer');
    expect(asked?.seat).toBe(0);
    expect(asked?.body).toMatchObject({ options: [1, 2] });
    expect(protector(t, 'Test Siege')).toBe(2);
  });

  it('asks how much defense when the card says none', () => {
    const t = playTable({ hands: [[siege('Test Blank Siege', null)], []], libraries: libraries() });
    t.cast(0, 'Test Blank Siege', (p) => (p.body.k === 'chooseNumber' ? { k: 'chooseNumber', n: 5 } : undefined));
    expect(defense(t, 'Test Blank Siege')).toBe(5);
    expect(zoneOf(t, 'Test Blank Siege')).toBe('battlefield');
  });

  it('gets its counters and protector when a fix puts it onto the battlefield', () => {
    const t = playTable({ hands: [[siege()], []], libraries: libraries() });
    t.d.act(0, { t: 'fix', op: { op: 'move', obj: t.sc.id('Test Siege'), to: 'battlefield', pos: 'top', controller: null, tapped: false } });
    t.settle();
    expect(defense(t, 'Test Siege')).toBe(3);
    expect(protector(t, 'Test Siege')).toBe(1);
  });
});

describe('attacking a battle (CR 310.5, 310.9)', () => {
  it('is offered to every player but its protector, its own controller included', () => {
    const t = playTable({ players: 3, battlefield: [[soldier('Test Own'), onBoard(siege())], [], []], libraries: libraries(3) });
    t.settle((p) => (p.body.k === 'choosePlayer' ? { k: 'choosePlayer', seat: 1 } : undefined));
    toAttack(t);
    expect(targetsOf(t, 'Test Own')).toContainEqual({ obj: t.sc.id('Test Siege') });
    const other = playTable({ battlefield: [[onBoard(siege())], [soldier('Test Guard')]], libraries: libraries(), turn: { active: 1 } });
    toAttack(other);
    expect(targetsOf(other, 'Test Guard')).not.toContainEqual({ obj: other.sc.id('Test Siege') });
  });

  it('is blocked by its protector only, and takes combat damage as lost defense', () => {
    const t = playTable({
      players: 3, libraries: libraries(3),
      battlefield: [[soldier('Test One'), soldier('Test Two'), onBoard(siege(), 5)], [soldier('Test Wall', '0/9')], [soldier('Test Bystander')]],
    });
    t.settle((p) => (p.body.k === 'choosePlayer' ? { k: 'choosePlayer', seat: 1 } : undefined));
    toAttack(t);
    const p = t.sc.state.pending?.prompts[0] as Prompt;
    const target = { obj: t.sc.id('Test Siege') };
    t.d.act(0, { t: 'answer', prompt: p.id, answer: { k: 'attackers', attacks: [{ id: t.sc.id('Test One'), target }, { id: t.sc.id('Test Two'), target }] } });
    t.d.run((s) => s.pending?.prompts[0]?.body.k === 'blockers', 200);
    expect(t.sc.state.pending?.prompts[0]?.seat).toBe(1);
    expect(blockOptions(t.sc.state, t.sc.lib, 2)).toStrictEqual([]);
    const life = t.life(1);
    fight(t, [], [['Test Wall', 'Test One']]);
    expect(defense(t, 'Test Siege')).toBe(3);
    expect(t.life(1)).toBe(life);
  });

  it('is not an attack on "you or a planeswalker you control" for the battle\'s controller (CR 508.1b, 310.5)', () => {
    const sentry = written('Test Sentry', 'Enchantment', '{1}{W}', 'Whenever a creature attacks you or a planeswalker you control, you gain 1 life.');
    const t = playTable({ battlefield: [[soldier('Test Own'), sentry, onBoard(siege())], [soldier('Test Wall', '0/9')]], libraries: libraries() });
    t.settle((p) => (p.body.k === 'choosePlayer' ? { k: 'choosePlayer', seat: 1 } : undefined));
    assault(t, [['Test Own', 'Test Siege']]);
    expect(protector(t, 'Test Siege')).toBe(1);
    expect(defense(t, 'Test Siege')).toBe(1);
    expect(t.life(0)).toBe(40);
  });

  it('lets opponents attack a battle that is not a Siege, which its controller protects', () => {
    const fort = written('Test Fort', 'Battle', '{2}', '', { loyalty: '2' });
    const t = playTable({ battlefield: [[onBoard(fort, 2)], [soldier('Test Guard')]], libraries: libraries(), turn: { active: 1 } });
    toAttack(t);
    expect(protector(t, 'Test Fort')).toBe(0);
    expect(targetsOf(t, 'Test Guard')).toContainEqual({ obj: t.sc.id('Test Fort') });
  });

  it('takes damage from a spell as lost defense', () => {
    const t = playTable({ hands: [[bolt], []], battlefield: [[onBoard(siege(), 7)], []], libraries: libraries() });
    t.cast(0, 'Test Bolt', aimAt(['Test Siege']));
    expect(defense(t, 'Test Siege')).toBe(2);
    expect(zoneOf(t, 'Test Siege')).toBe('battlefield');
  });
});

describe('defeating a Siege (CR 310.12b)', () => {
  it('exiles it and its controller casts the back face without paying', () => {
    const t = playTable({ battlefield: [[soldier('Test Big', '5/5'), onBoard(siege())], []], libraries: libraries(), pools: ['', ''] });
    assault(t, [['Test Big', 'Test Siege']]);
    expect(t.asked.some((p) => p.body.k === 'yesNo' && /without paying/.test(p.body.text))).toBe(true);
    const made = t.sc.find('Test Colossus');
    expect(made.zone).toBe('battlefield');
    expect(made.face).toBe('back');
    expect(made.protector).toBeUndefined();
    expect(made.counters.defense).toBeUndefined();
    expect(d(t, 'Test Colossus').types).toStrictEqual(['creature']);
  });

  it('leaves it in exile when the player says no', () => {
    const t = playTable({ battlefield: [[soldier('Test Big', '5/5'), onBoard(siege())], []], libraries: libraries() });
    assault(t, [['Test Big', 'Test Siege']], [], false);
    expect(zoneOf(t, 'Test Siege')).toBe('exile');
  });

  it('happens for damage from a spell too', () => {
    const t = playTable({ hands: [[bolt], []], battlefield: [[onBoard(siege())], []], libraries: libraries() });
    t.cast(0, 'Test Bolt', (p, table) => say(true)(p, table) ?? aimAt(['Test Siege'])(p, table));
    expect(t.sc.find('Test Colossus').zone).toBe('battlefield');
  });

  it('still refuses casting the back face from hand', () => {
    const t = playTable({ hands: [[siege()], []], libraries: libraries() });
    expect(t.d.refuse(0, { t: 'cast', obj: t.sc.id('Test Siege'), face: 'back' })).toMatch(/front face up only/);
  });
});

describe('battles and state-based actions (CR 310.7, 310.11)', () => {
  it('puts a battle with no defense that is not a Siege into the graveyard', () => {
    const fort = written('Test Fort', 'Battle', '{2}', '', { loyalty: '2' });
    const t = playTable({ hands: [[bolt], []], battlefield: [[onBoard(fort, 2)], []], libraries: libraries() });
    t.settle();
    t.cast(0, 'Test Bolt', aimAt(['Test Fort']));
    expect(zoneOf(t, 'Test Fort')).toBe('graveyard');
  });

  it('chooses a new protector when a Siege comes under its protector\'s control', () => {
    const t = playTable({ battlefield: [[onBoard(siege())], []], libraries: libraries() });
    t.settle();
    t.d.act(0, { t: 'fix', op: { op: 'control', obj: t.sc.id('Test Siege'), to: 1, until: 'permanent' } });
    t.settle();
    expect(protector(t, 'Test Siege')).toBe(0);
  });
});
