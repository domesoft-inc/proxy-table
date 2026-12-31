// Energy (CR 107.14, 122.1): counters a player gets, and pays for abilities, for mana, and for what an
// effect offers, a fixed number or as many as they like.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { isAutomatic } from './effects/automatic.js';
import { explainAbility } from './text/explain.js';
import { aimAt, both, playTable, readCard, written, type Chooser, type PlayTable } from './testing/play.js';
import { creature, placed } from './testing/scenario.js';

const energy = (t: PlayTable, seat = 0): number => t.sc.state.players[seat]?.counters.energy ?? 0;
const give = (t: PlayTable, n: number, seat = 0): void => { if (t.sc.state.players[seat]) t.sc.state.players[seat].counters.energy = n; };
const cell = (...text: string[]) => readCard('Test Cell', 'Artifact', '{2}', text.join('\n'));
const table = (card: ReturnType<typeof cell>, n = 0): PlayTable => {
  const t = playTable({ battlefield: [[placed(card, {})], [placed(creature('Test Ox', '{1}', 3, 3), {})]], libraries: [[creature('A1', '{1}', 1, 1), creature('A2', '{1}', 1, 1), creature('A3', '{1}', 1, 1)], []] });
  if (n > 0) give(t, n);
  return t;
};
const pay: Chooser = (p) => (p.body.k === 'pay' ? { k: 'pay', plan: p.body.plan } : undefined);
const yes = (n?: number): Chooser => (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : p.body.k === 'chooseNumber' && n !== undefined ? { k: 'chooseNumber', n } : undefined);
const no: Chooser = (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: false } : undefined);

describe('getting and paying it', () => {
  it('is got and is spent on abilities, never more than there is', () => {
    const t = table(cell('{0}: You get {E}{E}{E}.', 'Pay {E}{E}: Draw a card.'));
    t.activate(0, 'Test Cell', 0, pay);
    expect(energy(t)).toBe(3);
    t.activate(0, 'Test Cell', 1);
    expect([energy(t), t.hand(0).length]).toStrictEqual([1, 1]);
    expect(() => t.activate(0, 'Test Cell', 1)).toThrow();
    expect([energy(t), t.hand(0).length]).toStrictEqual([1, 1]);
  });
  it('X of it, as many as there are at the most', () => {
    const t = table(cell('Pay X {E}: Test Cell deals X damage to any target.'), 2);
    let most = 0;
    t.activate(0, 'Test Cell', 0, both(aimAt([1]), (p) => { if (p.body.k !== 'x') return undefined; most = p.body.max ?? 99; return { k: 'x', x: 2 }; }));
    expect([most, energy(t), t.life(1)]).toStrictEqual([2, 0, t.life(0) - 2]);
  });
  it('for mana, only when its player says so', () => {
    const t = table(cell('{T}, Pay {E}: Add one mana of any color.'), 1);
    const had = t.sc.state.players[0]?.pool.length ?? 0;
    t.d.act(0, { t: 'manaAbility', obj: t.sc.id('Test Cell'), ability: 0, choice: 0 });
    t.settle();
    expect([energy(t), (t.sc.state.players[0]?.pool.length ?? 0) - had, t.sc.find('Test Cell').status.tapped]).toStrictEqual([0, 1, true]);
    const none = table(cell('{T}, Pay {E}: Add one mana of any color.'));
    expect(() => none.d.act(0, { t: 'manaAbility', obj: none.sc.id('Test Cell'), ability: 0, choice: 0 })).toThrow();
  });
  it('as many as an amount in the game', () => {
    const t = table(cell('{0}: You get {E} for each creature on the battlefield.', '{0}: You get an amount of {E} equal to your life total.'));
    t.activate(0, 'Test Cell', 0, pay);
    expect(energy(t)).toBe(1);
    t.activate(0, 'Test Cell', 1, pay);
    expect(energy(t)).toBe(1 + t.life(0));
  });
});

describe('offered by an effect', () => {
  it('"If you do", and not asked for what is not there', () => {
    const card = cell('{0}: You may pay {E}{E}. If you do, draw a card.');
    const t = table(card, 3);
    t.activate(0, 'Test Cell', 0, both(pay, yes()));
    expect([energy(t), t.hand(0).length]).toStrictEqual([1, 1]);
    t.activate(0, 'Test Cell', 0, both(pay, yes()));
    expect([energy(t), t.hand(0).length]).toStrictEqual([1, 1]);
  });
  it('"unless you pay"', () => {
    const card = cell('{0}: Sacrifice Test Cell unless you pay {E}.');
    const kept = table(card, 1);
    kept.activate(0, 'Test Cell', 0, both(pay, yes()));
    expect([energy(kept), kept.sc.find('Test Cell').zone]).toStrictEqual([0, 'battlefield']);
    const lost = table(card);
    lost.activate(0, 'Test Cell', 0, pay);
    expect(lost.sc.find('Test Cell').zone).toBe('graveyard');
  });
  it('any amount: "that much" is what was paid, nothing when declined', () => {
    const card = cell('{0}: Choose target creature. You get {E}{E}{E}, then you may pay any amount of {E}. Test Cell deals that much damage to that creature.');
    const t = table(card);
    t.activate(0, 'Test Cell', 0, both(pay, yes(2)));
    expect([energy(t), t.sc.find('Test Ox').damage]).toStrictEqual([1, 2]);
    t.activate(0, 'Test Cell', 0, both(pay, no));
    expect([energy(t), t.sc.find('Test Ox').damage]).toStrictEqual([4, 2]);
  });
  it('one or more: the X of the token', () => {
    const t = table(cell('{0}: You may pay one or more {E}. If you do, create an X/X colorless Golem artifact creature token, where X is the amount of {E} paid this way.'), 3);
    let least = -1;
    t.activate(0, 'Test Cell', 0, both(both(pay, (p) => { if (p.body.k === 'chooseNumber') least = p.body.min; return undefined; }), yes(3)));
    expect([least, energy(t)]).toStrictEqual([1, 0]);
    expect(t.sc.state.zones.battlefield.map((id) => chars(t.sc.state, t.sc.lib, id)).filter((d) => d.subtypes.includes('Golem')).map((d) => [d.power, d.toughness])).toStrictEqual([[3, 3]]);
  });
  it('an amount equal to the mana value of a target', () => {
    const card = cell("{0}: Choose target creature. You may pay an amount of {E} equal to that creature's mana value. If you do, gain control of it.");
    const t = table(card, 1);
    t.activate(0, 'Test Cell', 0, both(pay, yes()));
    expect([energy(t), chars(t.sc.state, t.sc.lib, t.sc.id('Test Ox')).controller]).toStrictEqual([0, 0]);
    const poor = table(card);
    poor.activate(0, 'Test Cell', 0, both(pay, yes()));
    expect(chars(poor.sc.state, poor.sc.lib, poor.sc.id('Test Ox')).controller).toBe(1);
  });
});

describe('in words, and what is not read', () => {
  it.each([
    'You get {E}{E}. You may pay {E}{E}{E}. If you do, draw a card.',
    'You may pay one or more {E}. If you do, draw that many cards.',
  ])('is explained without a slip: %s', (text) => {
    const said = written('Test Quest', 'Sorcery', '{1}', text).extra.map((a) => explainAbility(a)).join(' ');
    expect(said).not.toMatch(/undefined|pay pay/i);
    expect(said).toContain('{E}');
  });
  it.each([
    // Nothing was paid that this could speak of, or the payer is not said.
    'Test Odd deals damage to any target equal to the amount of {E} paid this way.',
    'You get X {E}, then you may pay any amount of {E}. Destroy each creature with mana value less than or equal to the amount of {E} paid this way.',
    'Each opponent gets {E} for each {E} paid this way.',
    'You may pay any amount of {T}. If you do, draw that many cards.',
  ])('%s', (text) => {
    const read = written('Test Odd', 'Sorcery', '{X}{R}', text).extra;
    expect(read.length > 0 && read.every(isAutomatic)).toBe(false);
  });
});

it('"where X is its power" is this creature\'s own, as each ability resolves', () => {
  const t = playTable({ battlefield: [[placed(readCard('Test Coil', 'Artifact Creature — Construct', '{2}', 'Pay {E}{E}{E}: Test Coil gets +X/+X until end of turn, where X is its power.', '1/1'), {})], []] });
  give(t, 6);
  t.activate(0, 'Test Coil', 0);
  t.activate(0, 'Test Coil', 0);
  expect([energy(t), chars(t.sc.state, t.sc.lib, t.sc.id('Test Coil')).power]).toStrictEqual([0, 4]);
});

it('any amount of {R} with no "If you do": "that much" is the mana paid, nothing when declined', () => {
  const card = cell('{0}: You may pay any amount of {R}. Test Cell deals that much damage to target creature.');
  const t = playTable({ pools: ['RRR'], battlefield: [[placed(card, {})], [placed(creature('Test Ox', '{1}', 5, 5), {})]] });
  t.activate(0, 'Test Cell', 0, both(pay, yes(2)));
  expect(t.sc.find('Test Ox').damage).toBe(2);
  t.activate(0, 'Test Cell', 0, both(pay, no));
  expect(t.sc.find('Test Ox').damage).toBe(2);
});
