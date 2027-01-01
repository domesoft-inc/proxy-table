// What was given up as a cost, or by the instruction before, asked about afterwards: "if the sacrificed creature was
// legendary", "the discarded card's mana value", "that creature's power" (CR 601.2b, 608.2h).
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { isAutomatic } from './effects/automatic.js';
import { playTable, readCard, written, type PlayTable } from './testing/play.js';
import { basic, placed } from './testing/scenario.js';

type Read = { extra: Parameters<typeof isAutomatic>[0][] };
const reads = (type: string, text: string): boolean => (written('Test Words', type, '{1}', text) as Read).extra.every(isAutomatic);
const deck = () => Array.from({ length: 6 }, () => basic('Forest'));
const bear = (name: string, type = 'Creature — Bear', pt = '2/2') => readCard(name, type, '{1}{G}', '', pt);
const altar = (text: string) => placed(readCard('Test Altar', 'Artifact', '{2}', text), {});
const hand = (t: PlayTable): number => t.sc.state.zones.hand[0]!.length;

describe('what the sacrificed creature was', () => {
  const text = 'Sacrifice a creature: Draw a card. If the sacrificed creature was legendary, draw two cards instead.';
  it('one card for a plain one, two for a legendary one', () => {
    for (const [type, drawn] of [['Creature — Bear', 1], ['Legendary Creature — Bear', 2]] as const) {
      const t = playTable({ battlefield: [[altar(text), placed(bear('Test Bear', type), {})], []], libraries: [deck(), deck()] });
      t.activate(0, 'Test Altar', 0);
      expect(hand(t)).toBe(drawn);
    }
  });
  it('its toughness as it last was, a counter counted', () => {
    for (const [counters, life] of [[0, 1], [2, 5]] as const) {
      const t = playTable({ battlefield: [[altar('Sacrifice a creature: You gain 1 life. If the sacrificed creature\'s toughness was 4 or greater, you gain 5 life instead.'), placed(bear('Test Bear'), { ...(counters ? { counters: { '+1/+1': counters } } : {}) })], []], libraries: [deck(), deck()] });
      t.activate(0, 'Test Altar', 0);
      expect(t.life(0)).toBe(40 + life);
    }
  });
  it('"that creature\'s power" is the power of the one the cost took', () => {
    const t = playTable({ battlefield: [[altar('Sacrifice a creature: Draw X cards, where X is that creature\'s power.'), placed(bear('Test Bear', 'Creature — Bear', '3/1'), {})], []], libraries: [deck(), deck()] });
    t.activate(0, 'Test Altar', 0);
    expect(hand(t)).toBe(3);
  });
  it('is not read where nobody can tell which one is meant', () => {
    expect(reads('Artifact', 'Sacrifice two creatures: Draw a card. If the sacrificed creature was legendary, draw two cards instead.')).toBe(false);
    expect(reads('Artifact', '{T}: Draw a card. If the sacrificed creature was legendary, draw two cards instead.')).toBe(false);
    expect(reads('Artifact', 'Sacrifice an artifact: Draw X cards, where X is that creature\'s power.')).toBe(false);
    expect(reads('Artifact', 'Sacrifice two creatures: Draw X cards, where X is that creature\'s power.')).toBe(false);
  });
});

describe('what the discarded, exiled or milled card was', () => {
  it('a spell whose additional cost was a discard', () => {
    const spell = readCard('Test Rummage', 'Sorcery', '{0}', 'As an additional cost to cast this spell, discard a card.\nYou gain 1 life. If the discarded card wasn\'t a land card, ~ deals 2 damage to each opponent.');
    for (const [card, life] of [[basic('Forest'), 40], [bear('Test Bear'), 38]] as const) {
      const t = playTable({ hands: [[spell, card], []], libraries: [deck(), deck()] });
      t.cast(0, 'Test Rummage');
      expect([t.life(0), t.life(1)]).toStrictEqual([41, life]);
    }
  });
  it('the discarded card\'s mana value, and the exiled card\'s power', () => {
    const t = playTable({ hands: [[bear('Test Bear')], []], battlefield: [[placed(readCard('Test Cook', 'Creature — Human', '{B}', 'Discard a card: ~ gets +X/+0 until end of turn, where X is the discarded card\'s mana value.', '1/1'), {})], []], libraries: [deck(), deck()] });
    t.activate(0, 'Test Cook', 0);
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Test Cook')).power).toBe(3);
    const u = playTable({ graveyards: [[bear('Test Bear', 'Creature — Bear', '4/2')], []], battlefield: [[altar('Exile a creature card from your graveyard: Each opponent loses life equal to the exiled card\'s power.')], []], libraries: [deck(), deck()] });
    u.activate(0, 'Test Altar', 0);
    expect(u.life(1)).toBe(36);
  });
  it('the milled card\'s mana value', () => {
    const t = playTable({ battlefield: [[altar('{T}: Mill a card. You gain X life, where X is the milled card\'s mana value.')], []], libraries: [Array.from({ length: 4 }, () => bear('Test Bear')), deck()] });
    t.activate(0, 'Test Altar', 0);
    expect(t.life(0)).toBe(42);
  });
  it('is not read of several cards, nor of a cost the spell does not have', () => {
    expect(reads('Artifact', 'Discard two cards: You gain X life, where X is the discarded card\'s mana value.')).toBe(false);
    expect(reads('Artifact', '{T}: Mill two cards. You gain X life, where X is the milled card\'s mana value.')).toBe(false);
    expect(reads('Sorcery', 'Draw two cards. If the discarded card wasn\'t a land card, ~ deals 2 damage to each opponent.')).toBe(false);
  });
});
