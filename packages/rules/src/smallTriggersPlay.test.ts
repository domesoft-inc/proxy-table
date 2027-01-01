// Endings of triggered abilities: "unless they control ...", "if the player can't", "unless you pay
// its mana cost", "flip a coin until you lose a flip".
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import type { CardSpec } from './testing/scenario.js';
import { countersOf, playTable, read, readings, written } from './testing/play.js';

const thing = (text: string, cost = '{1}{G}'): CardSpec => read(written('Test Idol', 'Creature — Bear', cost, text, { pt: '2/2' }));
const free = (n: number): CardSpec => written('Free ' + n, 'Artifact', '{0}', '');
const forest = written('Forest', 'Basic Land — Forest', '', '');
const unread = (text: string): void => expect(readings(written('Test Idol', 'Creature — Bear', '{1}{G}', text, { pt: '2/2' }))).not.toContain('understood');

describe('"... unless they control two or more basic lands"', () => {
  const text = 'Whenever a player casts a spell, Test Idol deals 2 damage to that player unless they control two or more basic lands.';
  it.each([[1, 38], [2, 40]])('with %i of them the player is at %i (CR 608.2c)', (lands, life) => {
    const t = playTable({ battlefield: [[thing(text), forest, forest, forest], Array.from({ length: lands }, () => forest)], hands: [[], [written('Zap', 'Instant', '{0}', 'Draw a card.')]] });
    t.d.pass(0);
    t.cast(1, 'Zap');
    expect(t.life(1)).toBe(life);
  });
  it('exactly three or exactly four cards in hand', () => {
    for (const [cards, life] of [[2, 38], [3, 40], [4, 40], [5, 38]] as const) {
      const t = playTable({ battlefield: [[thing('Whenever a player casts a spell, Test Idol deals 2 damage to that player unless they have exactly three or exactly four cards in hand.')], []], hands: [[written('Zap', 'Instant', '{0}', 'You gain 0 life.'), ...Array.from({ length: cards }, (_, n) => free(n))], []] });
      t.cast(0, 'Zap');
      expect(t.life(0)).toBe(life);
    }
  });
  it('is not read where "they" could be somebody else, or several', () => {
    unread('Whenever you gain life, Test Idol deals 2 damage to each opponent unless they control a commander.');
    unread('Whenever Test Idol attacks, destroy target creature unless they control a commander.');
  });
});

describe('"If the player can\'t"', () => {
  it.each([[true, 0], [false, 1]])('a creature to sacrifice: %s', (has, made) => {
    const t = playTable({ battlefield: [[thing("Whenever a player casts a spell, that player sacrifices a creature of their choice. If the player can't, you create a 3/3 green Bear creature token.")], has ? [written('Rat', 'Creature — Rat', '{1}', '', { pt: '1/1' })] : []], hands: [[], [written('Zap', 'Instant', '{0}', 'Draw a card.')]] });
    t.d.pass(0);
    t.cast(1, 'Zap');
    expect(t.sc.state.zones.battlefield).toHaveLength(1 + made);
  });
  it('"If the player does, you draw a card"', () => {
    for (const [hand, left] of [[2, 2], [1, 0]] as const) {
      const t = playTable({ battlefield: [[thing('Whenever a player casts a spell, that player discards a card at random. If the player does, you draw a card.')], []],
        hands: [[written('Zap', 'Instant', '{0}', 'You gain 1 life.'), free(1)].slice(0, hand), []], libraries: [[free(8), free(9)], []] });
      t.cast(0, 'Zap');
      expect(t.hand(0)).toHaveLength(left === 0 ? 0 : 1);
    }
  });
  it('is said of the one player the sentence before told to do something', () => {
    unread("Whenever Test Idol attacks, each opponent sacrifices a creature. If the player can't, draw a card.");
    unread("Whenever Test Idol attacks, you gain 2 life. If the player can't, draw a card.");
  });
});

describe('"unless you pay its mana cost"', () => {
  it('is the cost on the card (CR 202.1)', () => {
    const spec = thing('Whenever you cast a spell, sacrifice Test Idol unless you pay its mana cost.', '2GG');
    expect(JSON.stringify(spec.extra)).toContain('"mana":[{"kind":"generic","n":2},{"kind":"color","c":"G"},{"kind":"color","c":"G"}]');
  });
  it('of an ability an Aura gives it is that of what has the ability, not of the Aura', () => {
    const spec = read(written('Test Leak', 'Enchantment — Aura', '{U}', 'Enchant artifact\nEnchanted artifact has "At the beginning of your upkeep, sacrifice this artifact unless you pay its mana cost."'));
    expect(JSON.stringify(spec.extra)).toContain('"ownMana":true');
    expect(JSON.stringify(spec.extra)).not.toContain('"c":"U"');
  });
  it('is left alone with an X in it, or with no cost', () => {
    for (const cost of ['{X}{G}', '']) {
      expect(readings(written('Test Idol', 'Creature — Bear', cost, 'At the beginning of your upkeep, sacrifice Test Idol unless you pay its mana cost.', { pt: '2/2' }))).not.toContain('understood');
    }
  });
});

describe('"flip a coin until you lose a flip"', () => {
  it('counts the flips won before the first one lost (CR 705)', () => {
    const counts = new Set<number>();
    for (let seed = 1; seed <= 12; seed++) {
      const t = playTable({ seed, battlefield: [[thing('Whenever you cast a spell, flip a coin until you lose a flip. Put a +1/+1 counter on Test Idol for each flip you won.')], []], hands: [[free(1)], []] });
      t.cast(0, 'Free 1');
      const flips = t.sc.state.events.flatMap((x) => (x.e.k === 'coin' ? [x.e.won] : []));
      expect(flips.at(-1)).toBe(false);
      expect(flips.slice(0, -1).every(Boolean)).toBe(true);
      expect(countersOf(t, 'Test Idol')).toBe(flips.length - 1);
      counts.add(flips.length);
    }
    expect(counts.size).toBeGreaterThan(1);
  });
  it('"if you win the flip" is not said of several flips', () => unread('Whenever Test Idol attacks, flip two coins. If you win the flip, draw a card.'));
});

describe('"has base power and toughness 4/5 until end of turn and gains wither until end of turn"', () => {
  it('is one thing said in two breaths', () => {
    const t = playTable({ battlefield: [[thing('Whenever you cast a spell, this creature has base power and toughness 4/5 until end of turn and gains wither until end of turn.')], []], hands: [[free(1)], []] });
    t.cast(0, 'Free 1');
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Test Idol'))).toMatchObject({ power: 4, toughness: 5, keywords: ['wither'] });
  });
});
