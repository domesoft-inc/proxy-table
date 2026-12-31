// Energy counters, played (energy.ts, CR 107.14, 122.1): got, paid as the cost of an ability, of a
// mana ability and of what an effect offers, and told apart from what a player does not have.
import { describe, expect, it } from 'vitest';
import type { Chooser } from './testing/play.js';
import { aimAt, playTable, readCard, readings, written, type PlayTable } from './testing/play.js';
import { explainAbility } from './text/explain.js';
import { basic } from './testing/scenario.js';

const lib = Array.from({ length: 12 }, () => basic('Forest'));
const energy = (t: PlayTable, seat = 0): number => t.sc.state.players[seat]!.counters.energy ?? 0;
const cell = (text: string, name = 'Test Cell'): ReturnType<typeof readCard> => readCard(name, 'Artifact', '{1}', text);
const spark = (n: string): ReturnType<typeof readCard> => readCard('Test Spark', 'Instant', '{R}', 'You get ' + n + '.');
const yes = (n?: number): Chooser => (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : p.body.k === 'chooseNumber' && n !== undefined ? { k: 'chooseNumber', n } : undefined);

describe('what is read', () => {
  it.each([
    ['you get {E}{E}', { op: 'counters', kind: 'energy', n: 2 }], ['you get eight {E}', { op: 'counters', kind: 'energy', n: 8 }],
    ['you get {E} for each creature you control', { op: 'counters', kind: 'energy', n: { count: { types: ['creature'], controller: 'you' } } }],
  ])('%s', (words, step) => {
    expect(readCard('Test Card', 'Creature — Elf', '{1}', 'When ~ enters, ' + words + '.', '1/1').extra[0]).toMatchObject({ effect: { steps: [step] } });
  });
  it.each([
    'When ~ enters, you get {E}{G}.', 'When ~ enters, you may pay {E}{T}. If you do, draw a card.', '{E}: Draw a card.',
    'Whenever ~ attacks, you gain X life, where X is that {E}.', 'Whenever ~ attacks, target creature gets +X/+0 until end of turn.',
  ])('not read: %s', (text) => {
    expect(readings(written('Test Card', 'Creature — Elf', '{1}', text, { pt: '1/1' }))).not.toContain('understood');
  });
});

it('says how many of them, and what is asked for', () => {
  const says = (text: string): string => explainAbility(readCard('Test Card', 'Creature — Elf', '{1}', text, '1/1').extra[0]!);
  expect(says('Whenever ~ attacks, you get {E} for each creature you control.')).toBe('Whenever ~ attacks, you get a number of energy counters equal to the number of creatures you control.');
  expect(says('Whenever ~ attacks, you may pay any amount of {E}. If you do, ~ gets +X/+0 until end of turn.')).toContain('you may pay X {E}');
});

describe('an ability that costs energy', () => {
  it('is offered only to a player who has enough, and takes it (CR 118.3)', () => {
    const t = playTable({ libraries: [lib, lib], hands: [[spark('{E}{E}{E}')], []], battlefield: [[cell('Pay {E}{E}: Draw a card.')], []] });
    expect(() => t.activate(0, 'Test Cell', 0)).toThrow();
    t.cast(0, 'Test Spark');
    expect(energy(t)).toBe(3);
    const hand = t.sc.state.zones.hand[0]!.length;
    t.activate(0, 'Test Cell', 0);
    expect([energy(t), t.sc.state.zones.hand[0]!.length]).toStrictEqual([1, hand + 1]);
    expect(() => t.activate(0, 'Test Cell', 0)).toThrow();
  });
  it('X of it: no more than there is', () => {
    const t = playTable({ libraries: [lib, lib], hands: [[spark('{E}{E}{E}')], []], battlefield: [[cell('Pay X {E}: You gain X life.')], []] });
    t.cast(0, 'Test Spark');
    let most = -1;
    t.activate(0, 'Test Cell', 0, (p) => { if (p.body.k !== 'x') return undefined; most = p.body.max ?? -1; return { k: 'x', x: 2 }; });
    expect([most, t.life(0), energy(t)]).toStrictEqual([3, 42, 1]);
  });
});

describe('mana for energy (CR 605.1a)', () => {
  const hub = (name: string): ReturnType<typeof readCard> => readCard(name, 'Land', '', '{T}, Pay {E}: Add one mana of any color.');
  it('a payment never plans more energy than there is, over several lands together', () => {
    const table = (n: string): PlayTable => {
      const t = playTable({ libraries: [lib, lib], pools: ['R', ''], hands: [[spark(n), readCard('Test Gain', 'Instant', '{W}{W}', 'You gain 5 life.')], []], battlefield: [[hub('Test Hub'), hub('Test Port')], []] });
      t.cast(0, 'Test Spark');
      return t;
    };
    const rich = table('{E}{E}');
    rich.cast(0, 'Test Gain');
    expect([rich.life(0), energy(rich)]).toStrictEqual([45, 0]);
    const poor = table('{E}');
    expect(() => poor.cast(0, 'Test Gain')).toThrow();
    expect([poor.life(0), energy(poor)]).toStrictEqual([40, 1]);
  });
});

describe('energy an effect asks for (CR 118.12)', () => {
  it('"you may pay {E}{E}. If you do": not without them', () => {
    const t = playTable({ libraries: [lib, lib], hands: [[spark('{E}, then you may pay {E}{E}. If you do, you gain 5 life'), readCard('Test Jolt', 'Instant', '{R}', 'You get {E}, then you may pay {E}{E}. If you do, you gain 5 life.')], []] });
    t.cast(0, 'Test Spark', yes());
    expect([t.life(0), energy(t)]).toStrictEqual([40, 1]);
    t.cast(0, 'Test Jolt', yes());
    expect([t.life(0), energy(t)]).toStrictEqual([45, 0]);
  });
  it('any amount: as much as is said; one or more: not none', () => {
    const t = playTable({ libraries: [lib, lib], hands: [[spark('{E}{E}{E}, then you may pay any amount of {E}. If you do, you gain X life, where X is the amount of {E} paid this way')], []] });
    t.cast(0, 'Test Spark', yes(2));
    expect([t.life(0), energy(t)]).toStrictEqual([42, 1]);
    const some = playTable({ libraries: [lib, lib], hands: [[spark('{E}{E}, then you may pay one or more {E}. If you do, you gain 5 life')], []] });
    let least = -1;
    some.cast(0, 'Test Spark', (p) => { if (p.body.k === 'chooseNumber') { least = p.body.min; return undefined; } return yes()(p, some); });
    expect([least, some.life(0), energy(some)]).toStrictEqual([1, 45, 1]);
  });
  it('"sacrifice it unless you pay {E}": given up by a player with none', () => {
    const t = playTable({ libraries: [lib, lib], hands: [[readCard('Test Frame', 'Artifact', '{1}', 'When ~ enters, sacrifice it unless you pay {E}.')], []] });
    t.cast(0, 'Test Frame', yes());
    expect(t.sc.find('Test Frame').zone).toBe('graveyard');
  });
});

describe('"whenever you get one or more {E}"', () => {
  it('once for all got at one time, with how many; not when they are paid, nor for another player', () => {
    const t = playTable({ libraries: [lib, lib], hands: [[spark('{E}{E}{E}'), readCard('Test Zap', 'Instant', '{R}', 'Target opponent gets {E}.')], []], battlefield: [[cell('Whenever you get one or more {E}, ~ deals that much damage to any target.', 'Test Coil'), cell('Pay {E}: You gain 1 life.')], []] });
    t.cast(0, 'Test Spark', aimAt([1]));
    expect(t.life(1)).toBe(37);
    t.activate(0, 'Test Cell', 0);
    t.cast(0, 'Test Zap');
    expect([t.life(1), energy(t), energy(t, 1)]).toStrictEqual([37, 2, 1]);
  });
});
