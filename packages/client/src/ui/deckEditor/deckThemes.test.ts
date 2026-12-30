// What a deck can answer, what it does at instant speed, and what rewards it for what.
import { describe, expect, it } from 'vitest';
import { indexCard } from '../../testing/tableKit.js';
import { answersOf, instantSpeed, payoffsOf, answerGroups } from './deckThemes.js';
import { sizeOf, type ReportRow } from './deckReport.js';

const row = (name: string, typeLine: string, text: string, cmc = 2, count = 1): ReportRow => ({ card: indexCard(name, typeLine, '{' + cmc + '}', text, { cmc }), set: '', num: '', count });
const hits = (text: string): string[] => answersOf({ text });

describe('answers', () => {
  it('reads which kinds of permanent a card can deal with', () => {
    expect(hits('Destroy target creature.')).toEqual(['Creatures']);
    expect(hits('Exile up to one target artifact or enchantment.')).toEqual(['Artifacts', 'Enchantments']);
    expect(hits('Destroy target artifact, creature, or enchantment.')).toEqual(['Creatures', 'Artifacts', 'Enchantments']);
    expect(hits('Counter target artifact, creature, or planeswalker spell.')).toEqual(['Creatures', 'Artifacts', 'Planeswalkers']);
    expect(hits('Destroy target creature, then you gain 2 life.')).toEqual(['Creatures']);
    expect(hits('Destroy target nonland permanent.')).toEqual(['Creatures', 'Artifacts', 'Enchantments', 'Planeswalkers']);
    expect(hits('Destroy target noncreature permanent.')).toEqual(['Artifacts', 'Enchantments', 'Planeswalkers']);
    expect(hits('Sparks deals 3 damage to any target.')).toEqual(['Creatures', 'Planeswalkers']);
    expect(hits('Destroy all creatures.')).toEqual(['Creatures']);
    expect(hits('Counter target creature spell.')).toEqual(['Creatures']);
    expect(hits('Counter target spell.')).toEqual(['Creatures', 'Artifacts', 'Enchantments', 'Planeswalkers']);
    expect(hits('Draw a card. Exile target card from a graveyard.')).toEqual([]);
  });

  it('keeps a group for every kind, empty ones included', () => {
    const groups = answerGroups([row('Smite', 'Instant', 'Destroy target creature.', 2, 3)]);
    expect([...groups.keys()]).toEqual(['Creatures', 'Artifacts', 'Enchantments', 'Planeswalkers']);
    expect([sizeOf(groups.get('Creatures')), sizeOf(groups.get('Artifacts'))]).toEqual([3, 0]);
  });
});

describe('instant speed', () => {
  it('counts instants and flash cards by mana value', () => {
    const columns = instantSpeed([row('Bolt', 'Instant', '', 1, 2), row('Ambusher', 'Creature — Elf', 'Flash\nReach', 3), row('Bear', 'Creature — Bear', 'Creatures with flash get +1/+1.', 2), row('Huge', 'Instant', '', 9)]);
    expect(columns.map(sizeOf)).toEqual([0, 2, 0, 1, 0, 0, 0, 1]);
  });
});

describe('payoffs against support', () => {
  it('sets the cards that reward a tribe or a counter beside those that supply it', () => {
    const themes = payoffsOf([
      row('Captain', 'Creature — Human Soldier', 'Other Soldiers you control get +1/+1.'),
      row('Recruit', 'Creature — Human Soldier', ''),
      row('Muster', 'Sorcery', 'Create two 1/1 white Soldier creature tokens.'),
      row('Grower', 'Instant', 'Put a +1/+1 counter on target creature.'),
      row('Warden', 'Creature — Cat', 'Creatures you control with +1/+1 counters on them have vigilance.'),
    ]);
    const soldiers = themes.find((t) => t.name === 'Soldier')!;
    expect([...soldiers.payoffs.keys()]).toEqual(['Captain']);
    expect([...soldiers.support.keys()].sort()).toEqual(['Captain', 'Muster', 'Recruit']);
    const counters = themes.find((t) => t.name === '+1/+1 counters')!;
    expect([sizeOf(counters.payoffs), sizeOf(counters.support)]).toEqual([1, 1]);
    // Nothing rewards Humans, so they are not listed.
    expect(themes.map((t) => t.name)).not.toContain('Human');
  });
});

describe('the creature types a card has', () => {
  it('are the words after the dash of its front face, as in every other view', () => {
    const themes = payoffsOf([
      row('Frostcaller', 'Creature - Human', 'Snow creatures you control have vigilance.\nCreate a 1/1 white Snow creature token.'),
      row('Drift Bear', 'Snow Creature — Bear', 'Other Bears you control get +1/+1.\nHumans you control have reach.\nEach Beast you control has trample.'),
      row('Moon Bear', 'Creature — Bear // Creature — Beast', ''),
    ]);
    const support = (name: string): string[] | undefined => themes.find((t) => t.name === name)?.support && [...themes.find((t) => t.name === name)!.support.keys()].sort();
    expect(support('Bear')).toEqual(['Drift Bear', 'Moon Bear']);
    // A plain hyphen is a dash too.
    expect(support('Human')).toEqual(['Frostcaller']);
    // "Snow" stands before the dash: not a creature type of the bear. The token's maker still supplies it.
    expect(support('Snow')).toEqual(['Frostcaller']);
    // Only the front face is read.
    expect(support('Beast')).toBeUndefined();
  });

  it('are not read from a card that is no creature', () => {
    const themes = payoffsOf([row('Chief', 'Creature — Elf', 'Other Elves you control get +1/+1.'), row('Grove Pact', 'Enchantment — Elf', '')]);
    expect([...themes.find((t) => t.name === 'Elf')!.support.keys()]).toEqual(['Chief']);
  });
});

describe('counterspells with a type ruled out', () => {
  it('answer everything else', () => {
    expect(hits('Counter target nonland spell.')).toEqual(['Creatures', 'Artifacts', 'Enchantments', 'Planeswalkers']);
    expect(hits('Counter target nonartifact spell.')).toEqual(['Creatures', 'Enchantments', 'Planeswalkers']);
  });
});

describe('a counterspell for nonpermanent spells', () => {
  it('answers no permanent', () => {
    expect(hits('Counter target nonpermanent spell.')).toEqual([]);
  });
});

describe('plural and token wording', () => {
  it('reads a wipe that says "permanents"', () => {
    expect(hits('Destroy all nonland permanents.')).toEqual(['Creatures', 'Artifacts', 'Enchantments', 'Planeswalkers']);
    expect(hits('Destroy all noncreature permanents.')).toEqual(['Artifacts', 'Enchantments', 'Planeswalkers']);
  });

  it('knows a creature type that only tokens bring', () => {
    const themes = payoffsOf([
      row('Marshal', 'Creature — Human', 'Other Soldiers you control get +1/+1.'),
      row('Muster', 'Sorcery', 'Create two 1/1 white Soldier creature tokens.'),
    ]);
    const soldier = themes.find((t) => t.name === 'Soldier')!;
    expect([sizeOf(soldier.payoffs), sizeOf(soldier.support)]).toEqual([1, 1]);
  });
});
