import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { keywordList, searchKeywords } from './keywords.js';
import { card, setFile } from './testKit.js';

const fixture = readFileSync(new URL('../../../shared/fixtures/rules-text.xml', import.meta.url), 'utf8');
const other = setFile(card('Dusk Ox', { text: 'Flying, gloomstep' }), card('Toll Ox', { text: 'Tollgate 2 (Whenever this creature attacks, pay {2}.)' }));
const list = keywordList([{ set: 'RTX', xml: fixture }, { set: 'Test', xml: other }]);
const names = (typed: string): string[] => searchKeywords(list, typed).map((k) => k.name);

describe('the keywords to look up in the workshop', () => {
  it('has the group\'s own first, with what the card says, how many cards use them and in which sets', () => {
    const gloomstep = list.find((k) => k.name === 'Gloomstep')!;
    expect(gloomstep.text).toBe('Whenever this creature attacks, each opponent loses 1 life.');
    expect(gloomstep.own).toEqual({ cards: 3, sets: ['RTX', 'Test'] });
    expect(list.find((k) => k.name === 'Tollgate')!.own).toEqual({ cards: 1, sets: ['Test'] });
    const own = list.filter((k) => k.own).length;
    expect(list.slice(0, own).every((k) => k.own)).toBe(true);
    expect(list[own]!.name).toBe('Absorb');
  });

  it('does not count a card that says its own name', () => {
    const count = (name: string, text: string): number =>
      keywordList([{ set: 'T', xml: setFile(card('Definer', { text: 'Pondstep (It swims.)' }), card(name, { text })) }]).find((k) => k.name === 'Pondstep')!.own!.cards;
    expect(count('Pondstep', 'When Pondstep enters, draw a card.')).toBe(1);
    expect(count('Pondstep', 'Pondstep enters tapped.')).toBe(1);
    expect(count('Pondstep', 'Flying, Pondstep\nWhen Pondstep enters, draw a card.')).toBe(2);
    expect(count('Reed Ox', 'Pondstep')).toBe(2);
  });

  it('leaves no place in a sentence open, and has each keyword once', () => {
    expect(list.filter((k) => /<\w|undefined/.test(k.text))).toEqual([]);
    expect(new Set(list.map((k) => k.name.toLowerCase())).size).toBe(list.length);
  });

  it('finds names before explanations', () => {
    expect(names('gloom')[0]).toBe('Gloomstep');
    const flying = names('flying');
    expect(flying[0]).toBe('Flying');
    expect(flying).toContain('Reach');
    expect(names('no such words')).toEqual([]);
    expect(names(' ')).toHaveLength(list.length);
  });

  it('puts names that start with what was typed before names that only contain it', () => {
    const fl = names('fl');
    expect(fl.indexOf('Flanking')).toBe(0);
    expect(fl.indexOf('Flying')).toBeGreaterThan(0);
    expect(fl.indexOf('Flying')).toBeLessThan(fl.indexOf('Afflict'));

    // One letter: three runs, each with the group's own first and then by name.
    const hits = searchKeywords(list, 'G');
    const rank = (k: (typeof hits)[number]): number => (/^g/i.test(k.name) ? 0 : /g/i.test(k.name) ? 1 : 2);
    expect(new Set(hits.map(rank)).size).toBe(3);
    expect(hits).toEqual([0, 1, 2].flatMap((r) => list.filter((k) => /g/i.test(k.name + k.text) && rank(k) === r)));
    expect(hits[0]!.own).toBeDefined();
    // The group's own Tollgate has a g only inside: the game's Goad starts with it.
    const order = hits.map((k) => k.name);
    expect(order.indexOf('Goad')).toBeGreaterThan(0);
    expect(order.indexOf('Goad')).toBeLessThan(order.indexOf('Tollgate'));
  });
});
