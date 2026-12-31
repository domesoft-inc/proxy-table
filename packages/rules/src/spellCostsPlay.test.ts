// Costs a spell names for itself (text/grammar/cost.ts, casts.ts, activateOnly.ts), read and played with
// invented cards: a card revealed or beheld (CR 701.4a, 701.20a), what is given up to pay less (CR 601.2f),
// life for coloured mana (CR 118.8), a tapped creature returned (CR 702.188a), when a spell may be cast (CR 601.3), and X asked as it enters (CR 107.3m).
import { describe, expect, it } from 'vitest';
import { isAutomatic } from './effects.js';
import { compileText } from './text/compile.js';
import { both, countersOf, countNamed, pick, playedWhole, playTable, readCard, type PlayTable } from './testing/play.js';
import type { Answer, Prompt } from './prompts.js';
import { placed } from './testing/scenario.js';

const auto = (text: string, isSpell = false): boolean => compileText(text, { isSpell }).every((a) => a.conf === 'understood' && isAutomatic(a));
const elf = readCard('Test Elf', 'Creature — Elf', '{G}', '', '1/1');
const ox = readCard('Test Ox', 'Creature — Ox', '{1}{G}', '', '2/2');
const fish = readCard('Test Fish', 'Creature — Fish', '{U}', '', '1/1');
const pool = (t: PlayTable): number => t.sc.state.players[0]!.pool.length;
/** Answers every question of that kind, naming cards where cards are chosen. */
const answers = (t: () => PlayTable, how: { mode?: number; n?: number; take?: string[] }) => (p: Prompt): Answer | undefined => {
  if (p.body.k === 'modes' && how.mode !== undefined) return { k: 'modes', modes: [how.mode] };
  if (p.body.k === 'chooseNumber' && how.n !== undefined) return { k: 'chooseNumber', n: how.n };
  if (p.body.k === 'x' && how.n !== undefined) return { k: 'x', x: how.n };
  if (p.body.k === 'chooseObjects' && how.take) {
    const from = p.body.from;
    return { k: 'chooseObjects', objs: how.take.map((name) => from.find((id) => t().names([id])[0] === name) ?? '') };
  }
  return undefined;
};

describe('reading', () => {
  it.each([
    'As an additional cost to cast this spell, reveal an Elf card from your hand or pay {3}.',
    'As an additional cost to cast this spell, behold an Elf or pay {2}.',
    'As an additional cost to cast this spell, pay {4} or sacrifice an artifact or creature.',
    'As an additional cost to cast this spell, put a -1/-1 counter on a creature you control.',
    'As an additional cost to cast this spell, you may exile any number of blue cards from your hand. This spell costs {2} less to cast for each card exiled this way.',
    'As an additional cost to cast this spell, you may tap any number of untapped creatures you control. This spell costs {1} less to cast for each creature tapped this way.',
    'As an additional cost to cast this spell, you may remove any number of +1/+1 counters from among creatures you control. This spell costs {2} less to cast for each counter removed this way.',
    "You may cast this spell for {1}{W} if you also return a tapped creature you control to its owner's hand.",
    "Cast this spell only during the declare attackers step and only if you've been attacked this step.",
    'Cast this spell only during combat before blockers are declared.',
    "Cast this spell only during combat on an opponent's turn.",
    'Cast this spell only before the combat damage step.',
    'When ~ enters, if X is 5 or more, draw a card.',
  ])('is read: %s', (text) => expect(auto(text)).toBe(true));

  it.each([
    // Another player's cards or permanents pay for nothing.
    "As an additional cost to cast this spell, reveal an Elf card from an opponent's hand or pay {3}.",
    'As an additional cost to cast this spell, put a -1/-1 counter on a creature an opponent controls.',
    'As an additional cost to cast this spell, you may tap any number of untapped creatures. This spell costs {1} less to cast for each creature tapped this way.',
    'As an additional cost to cast this spell, you may exile any number of blue cards from your graveyard. This spell costs {2} less to cast for each card exiled this way.',
    // The mana taken off and the mana named are not the same.
    'As an additional cost to cast green permanent spells, you may pay 2 life. Those spells cost {G} less to cast if you paid life this way. This effect reduces only the amount of red mana you pay.',
    // Only generic mana comes off by the count of things given.
    'As an additional cost to cast this spell, you may sacrifice any number of creatures. This spell costs {B} less to cast for each creature sacrificed this way.',
    // "This step" of no step named.
    "Cast this spell only if you've been attacked this step.",
    // Nothing says which X that is.
    'At the beginning of your upkeep, if X is 5 or more, draw a card.',
    'When another creature enters, if X is 5 or more, draw a card.',
  ])('is not read: %s', (text) => expect(auto(text)).toBe(false));
});

describe('a card revealed, or beheld, as a cost', () => {
  const caller = readCard('Test Caller', 'Creature — Elf', '{G}', 'As an additional cost to cast this spell, reveal an Elf card from your hand or pay {3}.', '2/1');
  const keeper = readCard('Test Keeper', 'Creature — Elf', '{G}', 'As an additional cost to cast this spell, behold an Elf or pay {2}.', '2/1');

  it('shows the card to everyone, which stays in hand, and costs no more mana', () => {
    const t = playTable({ hands: [[caller, elf, ox], []] });
    const was = pool(t);
    const seen = t.cast(0, 'Test Caller', answers(() => t, { mode: 0, take: ['Test Elf'] }));
    expect(was - pool(t)).toBe(1);
    expect(seen.some((e) => e.e.k === 'reveal' && t.names(e.e.objs)[0] === 'Test Elf')).toBe(true);
    expect(t.sc.state.zones.hand[0]!.length).toBe(2);
    expect(countNamed(t, 'Test Caller')).toBe(1);
  });

  it('or takes the mana instead', () => {
    const t = playTable({ hands: [[caller, elf, ox], []] });
    const was = pool(t);
    const seen = t.cast(0, 'Test Caller', answers(() => t, { mode: 1 }));
    expect(was - pool(t)).toBe(4);
    expect(seen.some((e) => e.e.k === 'reveal')).toBe(false);
  });

  it('beholds a permanent with nothing in hand; the spell itself is no card in hand', () => {
    const t = playTable({ hands: [[keeper], []], battlefield: [[elf, ox], []] });
    const was = pool(t);
    t.cast(0, 'Test Keeper', answers(() => t, { mode: 0, take: ['Test Elf'] }));
    expect(was - pool(t)).toBe(1);
    expect(countNamed(t, 'Test Keeper')).toBe(1);
    expect(countNamed(t, 'Test Elf')).toBe(1);
  });
});

describe('something given up for less', () => {
  it('exiles blue cards from hand, {2} less for each', () => {
    const mist = readCard('Test Mist', 'Sorcery', '{4}{U}', 'As an additional cost to cast this spell, you may exile any number of blue cards from your hand. This spell costs {2} less to cast for each card exiled this way.\nYou gain 3 life.');
    const t = playTable({ hands: [[mist, fish, fish, ox], []] });
    const was = pool(t);
    t.cast(0, 'Test Mist', answers(() => t, { n: 2 }));
    expect(was - pool(t)).toBe(1);
    expect(t.names(t.sc.state.zones.hand[0]!)).toEqual(['Test Ox']);
    expect(t.sc.state.zones.exile.length).toBe(2);
  });

  it('taps creatures, {1} less for each', () => {
    const rally = readCard('Test Rally', 'Sorcery', '{3}{W}', 'As an additional cost to cast this spell, you may tap any number of untapped creatures you control. This spell costs {1} less to cast for each creature tapped this way.\nYou gain 3 life.');
    const t = playTable({ hands: [[rally], []], battlefield: [[elf, ox], [fish]] });
    const was = pool(t);
    t.cast(0, 'Test Rally', answers(() => t, { n: 2 }));
    expect(was - pool(t)).toBe(2);
    expect([t.sc.find('Test Elf'), t.sc.find('Test Ox'), t.sc.find('Test Fish')].map((o) => o.status.tapped)).toEqual([true, true, false]);
  });
});

describe('artifacts and creatures given up for less, those of the turn counted too', () => {
  const pirate = readCard('Test Raider', 'Creature — Giant', '{6}{R}', "As an additional cost to cast this spell, you may sacrifice any number of artifacts and/or creatures. This spell costs {2} less to cast for each permanent sacrificed this way and {2} less to cast for each other artifact or creature you've sacrificed this turn.", '7/5');
  const altar = readCard('Test Altar', 'Enchantment', '{1}', 'Sacrifice a permanent: You gain 1 life.');
  const gear = readCard('Test Gear', 'Artifact Creature — Construct', '{1}', '', '1/1');
  const plain = readCard('Test Plain', 'Land', '', '');
  const coin = readCard('Test Coin', 'Artifact', '{1}', '{T}, Sacrifice ~: Add one mana of any color.');

  // One that is both counts once, a land not at all; what is given up for the spell itself is not counted twice (CR 601.2f, 601.2h).
  it.each([[[], 0, 7], [['Test Gear'], 0, 5], [['Test Gear', 'Test Plain'], 0, 5], [[], 1, 5], [['Test Gear'], 1, 3], [['Test Gear'], 3, 1]] as [string[], number, number][])('%j before and %i for it: %i mana', (before, n, mana) => {
    const t = playedWhole({ hands: [[pirate], []], battlefield: [[altar, gear, plain, elf, ox, fish], []] });
    for (const name of before) t.activate(0, 'Test Altar', 0, pick(name));
    const was = pool(t);
    t.cast(0, 'Test Raider', both((p) => (p.body.k === 'chooseNumber' ? { k: 'chooseNumber', n } : undefined), pick(...['Test Elf', 'Test Ox', 'Test Fish'].slice(0, n))));
    expect(was - pool(t)).toBe(mana);
    expect(countNamed(t, 'Test Raider')).toBe(1);
    expect(t.sc.state.zones.graveyard[0]!.length).toBe(before.length + n);
  });
  it('what is sacrificed for the mana itself takes nothing off: the cost stands by then (CR 601.2f-h)', () => {
    const t = playedWhole({ hands: [[pirate], []], battlefield: [Array.from({ length: 8 }, () => coin), []], pools: ['', ''] });
    t.cast(0, 'Test Raider');
    expect(countNamed(t, 'Test Raider')).toBe(1);
    expect(countNamed(t, 'Test Coin')).toBe(1);
  });
  it('counters taken off creatures, {2} less for each, with an ability word in front', () => {
    const titan = readCard('Test Titan', 'Creature — Beast', '{4}{G}', 'Wild Growth — As an additional cost to cast this spell, you may remove any number of +1/+1 counters from among creatures you control. This spell costs {2} less to cast for each counter removed this way.', '5/5');
    const t = playedWhole({ hands: [[titan], []], battlefield: [[placed(ox, { counters: { '+1/+1': 3 } })], []] });
    const was = pool(t);
    t.cast(0, 'Test Titan', (p) => (p.body.k === 'chooseNumber' ? { k: 'chooseNumber', n: 2 } : undefined));
    expect([was - pool(t), countersOf(t, 'Test Ox')]).toEqual([1, 1]);
  });
});

describe('life paid for less coloured mana', () => {
  const font = readCard('Test Font', 'Artifact', '{2}', 'As an additional cost to cast green permanent spells, you may pay 2 life. Those spells cost {G} less to cast if you paid life this way. This effect reduces only the amount of green mana you pay.');
  const oak = readCard('Test Oak', 'Creature — Plant', '{2}{G}', '', '3/3');
  const chant = readCard('Test Chant', 'Sorcery', '{G}', 'You gain 1 life.');
  it.each([[[0], 2, 38], [[], 3, 40]])('answered %j, costs %i mana and leaves %i life', (modes, mana, life) => {
    const t = playTable({ hands: [[oak], []], battlefield: [[font], []] });
    const was = pool(t);
    t.cast(0, 'Test Oak', (p) => (p.body.k === 'modes' ? { k: 'modes', modes: modes as number[] } : undefined));
    expect([was - pool(t), t.life(0)]).toEqual([mana, life]);
    expect(countNamed(t, 'Test Oak')).toBe(1);
  });
  it('is not offered for an instant or sorcery, for the spells of another player, or without the life', () => {
    const t = playTable({ hands: [[chant, oak], []], battlefield: [[], [font]] });
    t.cast(0, 'Test Oak');
    const u = playTable({ hands: [[chant], []], battlefield: [[font], []] });
    u.cast(0, 'Test Chant');
    const v = playTable({ hands: [[oak], []], battlefield: [[font], []] });
    v.sc.state.players[0]!.life = 1;
    const was = pool(v);
    v.cast(0, 'Test Oak');
    expect([t, u, v].map((x) => x.asked.filter((p) => p.body.k === 'modes').length)).toEqual([0, 0, 0]);
    expect(was - pool(v)).toBe(3);
  });
});

describe('a tapped creature returned', () => {
  const swinger = readCard('Test Swinger', 'Creature — Hero', '{4}{W}', "You may cast this spell for {W} if you also return a tapped creature you control to its owner's hand.", '3/3');
  it('is another cost only with a tapped creature', () => {
    const t = playTable({ hands: [[swinger], []], battlefield: [[elf, ox], []] });
    t.sc.find('Test Elf').status.tapped = true;
    const was = pool(t);
    t.cast(0, 'Test Swinger', answers(() => t, { mode: 1 }));
    expect(was - pool(t)).toBe(1);
    expect(t.names(t.sc.state.zones.hand[0]!)).toEqual(['Test Elf']);
    const u = playTable({ hands: [[swinger], []], battlefield: [[elf, ox], []] });
    const full = pool(u);
    u.cast(0, 'Test Swinger');
    expect(full - pool(u)).toBe(5);
  });
});

describe('X asked as it enters', () => {
  const hydra = readCard('Test Hydra', 'Creature — Hydra', '{X}{G}', 'This creature enters with X +1/+1 counters on it. If X is 5 or more, draw a card when it enters.', '0/0');
  it.each([[5, 1], [4, 0]])('with X = %i draws %i', (x, drawn) => {
    const t = playTable({ hands: [[hydra], []], libraries: [[ox, ox, ox], [ox]] });
    t.cast(0, 'Test Hydra', answers(() => t, { n: x }));
    t.settle();
    expect(t.sc.find('Test Hydra').counters['+1/+1']).toBe(x);
    expect(t.sc.state.zones.hand[0]!.length).toBe(drawn);
  });
});
