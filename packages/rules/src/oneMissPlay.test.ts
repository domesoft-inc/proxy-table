// What a card costs or does by a rarely printed rule: an ability countered with its source, a spell cast early at a price, creatures of no common type, cards with an Adventure counted (CR 601.3c, 701.4a, 701.6a, 702.138d, 715).
import { describe, expect, it } from 'vitest';
import { aimAt, both, countersOf, pick, playedWhole, read, readCard, readings, written } from './testing/play.js';
import type { PlayTable } from './testing/play.js';
import { creature } from './testing/scenario.js';

const TRICK = "Counter target activated or triggered ability. If a permanent's ability is countered this way, activated abilities of that permanent can't be activated this turn.";
const PARRY = "Counter target activated ability from an artifact, creature, enchantment, or land. That permanent's activated abilities can't be activated this turn.";
const ANSWER = "Counter target spell or ability an opponent controls that targets a land you control. If a permanent's ability is countered this way, destroy that permanent.";
const EARLY = 'You may cast this spell as though it had flash if you behold a Dragon as an additional cost to cast it.\nYou gain 3 life.';
const WINGS = 'You may cast this spell as though it had flash by tapping three untapped creatures you control with flying in addition to paying its other costs.\nYou gain 3 life.';
const stone = (text: string, name = 'Test Well') => readCard(name, 'Artifact', '{1}', text);
const nth = (n: number) => (p: { body: { k: string } }) => (p.body.k === 'modes' ? { k: 'modes' as const, modes: [n] } : undefined);

describe('an ability countered with its source', () => {
  it.each([TRICK, PARRY, ANSWER])('%s', (text) => expect(readings(written('Test Spell', 'Instant', '{1}', text))).toEqual(['understood']));
  it.each([TRICK, PARRY])('cannot be used again this turn: %s', (text) => {
    const t = playedWhole({ battlefield: [[stone('{1}: You gain 5 life.'), stone('{1}: You gain 1 life.', 'Test Spring')], []], hands: [[], [readCard('Test Parry', 'Instant', '{1}', text)]] });
    t.d.act(0, { t: 'activate', obj: t.sc.id('Test Well'), ability: 0 } as never);
    answer(t);
    t.d.pass(0);
    t.cast(1, 'Test Parry');
    expect(t.life(0)).toBe(40);
    expect(() => t.activate(0, 'Test Well', 0)).toThrow(/can't be activated/);
    t.activate(0, 'Test Spring', 0);
    expect(t.life(0)).toBe(41);
  });
  it('the permanent is destroyed, a spell is only countered', () => {
    const t = playedWhole({ battlefield: [[stone('{1}: Destroy target land.')], [readCard('Test Wood', 'Land', '', '{T}: Add {G}.')]], hands: [[], [readCard('Test Answer', 'Instant', '{1}', ANSWER)]] });
    t.d.act(0, { t: 'activate', obj: t.sc.id('Test Well'), ability: 0 } as never);
    answer(t, aimAt(['Test Wood']));
    t.d.pass(0);
    t.cast(1, 'Test Answer');
    expect([t.sc.find('Test Wood').zone, t.sc.find('Test Well').zone]).toEqual(['battlefield', 'graveyard']);
  });
});
function answer(t: PlayTable, choose: Parameters<PlayTable['settle']>[0] = () => undefined): void {
  while (t.sc.state.pending && t.sc.state.casting) {
    const p = t.sc.state.pending.prompts[0]!;
    t.d.act(p.seat, { t: 'answer', prompt: p.id, answer: choose(p, t) ?? p.default! } as never);
  }
}

describe('a spell cast early at a price', () => {
  it('with a Dragon to behold, at any time', () => {
    const t = playedWhole({ turn: { active: 1, priority: 0 }, hands: [[readCard('Test Roar', 'Sorcery', '{1}', EARLY), readCard('Test Wyrm', 'Creature — Dragon', '{9}', '', '5/5')], []] });
    t.cast(0, 'Test Roar');
    expect(t.life(0)).toBe(43);
    const u = playedWhole({ turn: { active: 1, priority: 0 }, hands: [[readCard('Test Roar', 'Sorcery', '{1}', EARLY)], []] });
    expect(() => u.cast(0, 'Test Roar')).toThrow();
  });
  it('by tapping three with flying, and for nothing more in the own main phase', () => {
    const birds = ['A', 'B', 'C'].map((x) => readCard('Test Bird ' + x, 'Creature — Bird', '{1}', 'Flying', '1/1'));
    const tapped = (t: PlayTable) => ['A', 'B', 'C'].filter((x) => t.sc.find('Test Bird ' + x).status.tapped).length;
    for (const active of [0, 1] as const) {
      const t = playedWhole({ turn: { active, priority: 0 }, battlefield: [birds, []], hands: [[readCard('Test Scour', 'Sorcery', '{1}', WINGS)], []] });
      t.cast(0, 'Test Scour');
      expect([t.life(0), tapped(t)]).toEqual([43, active === 0 ? 0 : 3]);
    }
  });
  it('flashback for three beheld', () => {
    const pup = (x: string) => readCard('Test Spark ' + x, 'Creature — Elemental', '{1}', '', '1/1');
    for (const n of [2, 3]) {
      const t = playedWhole({ graveyards: [[readCard('Test Flame', 'Sorcery', '{1}', 'You gain 3 life.\nFlashback—{1}{R}, Behold three Elementals.')], []], battlefield: [[pup('A')], []], hands: [[pup('B'), ...(n === 3 ? [pup('C')] : [])], []] });
      if (n === 3) { t.cast(0, 'Test Flame'); expect(t.life(0)).toBe(43); } else expect(() => t.cast(0, 'Test Flame')).toThrow();
    }
  });
});

it('two that share no creature type fight', () => {
  const duel = readCard('Test Duel', 'Sorcery', '{1}', 'Choose two target creatures that share no creature types. Those creatures fight each other.');
  const t = playedWhole({ battlefield: [[readCard('Test Elf', 'Creature — Elf Druid', '{1}', '', '3/3'), readCard('Test Druid', 'Creature — Human Druid', '{1}', '', '3/3')], [readCard('Test Orc', 'Creature — Orc', '{1}', '', '2/2')]], hands: [[duel], []] });
  expect(() => t.cast(0, 'Test Duel', aimAt(['Test Elf', 'Test Druid']))).toThrow(/Choose targets that each have a different creature type/);
  const u = playedWhole({ battlefield: [[readCard('Test Elf', 'Creature — Elf Druid', '{1}', '', '3/3')], [readCard('Test Orc', 'Creature — Orc', '{1}', '', '2/2')]], hands: [[duel], []] });
  u.cast(0, 'Test Duel', aimAt(['Test Elf', 'Test Orc']));
  expect([u.sc.find('Test Orc').zone, u.sc.find('Test Elf').damage]).toEqual(['graveyard', 2]);
  // The first shares a type with each of the others, which share none: the spell can be cast, at those two.
  const kin = (name: string, kinds: string) => readCard(name, 'Creature — ' + kinds, '{1}', '', '3/3');
  const v = playedWhole({ battlefield: [[kin('Test Elf', 'Elf Druid'), kin('Test Priest', 'Elf Cleric'), kin('Test Druid', 'Human Druid')], []], hands: [[duel], []] });
  v.cast(0, 'Test Duel', aimAt(['Test Priest', 'Test Druid']));
  expect(['Test Elf', 'Test Priest', 'Test Druid'].map((n) => v.sc.find(n).zone)).toEqual(['battlefield', 'graveyard', 'graveyard']);
  const w = playedWhole({ battlefield: [[kin('Test Elf', 'Elf Druid'), kin('Test Druid', 'Human Druid')], []], hands: [[duel], []] });
  expect(() => w.cast(0, 'Test Duel')).toThrow();
});

it('cards with an Adventure make it cheaper', () => {
  const tale = read(written('Test Tale // Test Trip', 'Creature — Elf // Sorcery — Adventure', '{1} // {1}', '\n\n---\n\nYou gain 1 life.', { pt: '1/1', layout: 'adventure' }));
  const bolt = readCard('Test Bolt', 'Instant', '{1}', 'You gain 1 life.');
  const t = playedWhole({ pools: ['CC', ''], graveyards: [[tale, bolt, creature('Test Ox', '{1}', 2, 2)], []], hands: [[readCard('Test Giant', 'Creature — Giant', '{4}', '~ costs {X} less to cast, where X is the number of cards in your graveyard that are instant cards, sorcery cards, and/or have an Adventure.', '4/4')], []] });
  t.cast(0, 'Test Giant');
  expect(t.sc.find('Test Giant').zone).toBe('battlefield');
});

it('escapes with a counter of its choice, and with none when cast from the hand', () => {
  const text = "Escape—{1}, Exile two other cards from your graveyard.\n~ escapes with your choice of a +1/+1 counter or a flying counter on it.";
  const horse = readCard('Test Horse', 'Creature — Horse', '{1}', text, '1/1');
  const ox = (x: string) => creature('Test Ox ' + x, '{1}', 2, 2);
  const t = playedWhole({ graveyards: [[horse, ox('A'), ox('B')], []] });
  t.cast(0, 'Test Horse', both(nth(1), pick('Test Ox A', 'Test Ox B')));
  expect([countersOf(t, 'Test Horse', 'flying'), countersOf(t, 'Test Horse')]).toEqual([1, 0]);
  const u = playedWhole({ hands: [[horse], []] });
  u.cast(0, 'Test Horse', nth(1));
  expect(countersOf(u, 'Test Horse', 'flying')).toBe(0);
});
