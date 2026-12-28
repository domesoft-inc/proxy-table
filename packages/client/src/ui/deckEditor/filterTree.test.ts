// The filter builder: how terms combine, how each attribute matches, and the colour buttons.
import { describe, expect, it } from 'vitest';
import { CardDb } from './cardDb.js';
import { FilterTree, applyColorFilter, termMatches, type ColorMode, type FilterAttr, type FilterType } from './filterTree.js';
import { testIndex } from './testKit.js';

const db = new CardDb(testIndex());
const find = (...terms: [FilterAttr, FilterType, string][]): string[] => {
  const tree = new FilterTree();
  for (const [attr, type, term] of terms) tree.add(attr, type, term);
  return db.search((c) => tree.accept(c)).map((c) => c.name);
};
const one = (attr: FilterAttr, term: string): string[] => find([attr, 'AND', term]);

describe('each attribute', () => {
  it('Name, Name (Exact), Text, Type', () => {
    expect(one('Name', 'WARDEN')).toEqual(['Copper Warden 2', 'Copper Warden 10']);
    expect(one('Name (Exact)', 'Plains')).toEqual(['Plains']);
    expect(one('Name (Exact)', 'plains')).toEqual([]);
    expect(one('Text', 'draw a card')).toEqual(['Gloom Tithe', 'Mirror Sage', 'Tidecaller Adept']);
    expect(one('Type', 'legendary creature')).toEqual(['Captain Ilsa Vane', 'Old Rootmother']);
  });

  it('Main Type is left of the dash, Sub Type right of it', () => {
    expect(one('Main Type', 'artifact')).toEqual(['Amber Idol', 'Copper Warden 2', 'Copper Warden 10']);
    expect(one('Sub Type', 'soldier')).toEqual(['Captain Ilsa Vane', 'Dawn Recruit']);
    expect(one('Main Type', 'soldier')).toEqual([]);
    expect(one('Sub Type', 'plains')).toEqual(['Plains']);
  });

  it('Color and Color Identity want every letter; words and "colorless" work', () => {
    expect(one('Color', 'wu')).toEqual(['Captain Ilsa Vane']);
    expect(one('Color', 'red')).toEqual(['Ember Volley', 'Stormcrown Titan']);
    expect(one('Color', 'colorless').length).toBe(7);
    expect(one('Color Identity', 'bg')).toEqual(['Old Rootmother']);
  });

  it('Set, Rarity, Layout', () => {
    expect(one('Set', 'home')).toEqual(['Harbor Gate']);
    expect(one('Rarity', 'm')).toEqual(['Captain Ilsa Vane']);
    expect(one('Rarity', 'uncommon')).toEqual(['Tidecaller Adept']);
    expect(one('Layout', 'transform')).toEqual(['Moon Hermit', 'Night Howler']);
  });

  it('Mana Value compares, and a split card also matches by a half', () => {
    expect(one('Mana Value', '7')).toEqual(['Stormcrown Titan']);
    expect(one('Mana Value', '>=7')).toEqual(['Copper Warden 10', 'Stormcrown Titan']);
    expect(one('Mana Value', '=6')).toEqual(['Twin Paths // Broken Vow']);
    expect(one('Mana Value', '<= 0').length).toBe(6);
    expect(termMatches('Mana Value', '4', db.search((c) => c.name.startsWith('Twin'))[0]!)).toBe(true);
    expect(one('Mana Value', 'many')).toEqual([]);
  });

  it('Mana Cost matches symbols in any order', () => {
    expect(one('Mana Cost', 'UU')).toEqual(['Tidecaller Adept']);
    expect(one('Mana Cost', 'uw')).toEqual(['Captain Ilsa Vane']);
  });

  it('Power, Toughness and Loyalty compare or match as written', () => {
    expect(one('Power', '>=8')).toEqual(['Copper Warden 10', 'Stormcrown Titan']);
    expect(one('Toughness', '7')).toEqual(['Old Rootmother']);
    expect(one('Power', '<2')).toEqual(['Dawn Recruit', 'Spirit']);
    expect(one('Loyalty', '>3')).toEqual(['Mirror Sage']);
  });
});

describe('how terms combine', () => {
  it('AND wants every term, OR any, AND NOT none, OR NOT at least one missing', () => {
    expect(find(['Sub Type', 'AND', 'human'], ['Sub Type', 'AND', 'soldier'])).toEqual(['Captain Ilsa Vane', 'Dawn Recruit']);
    expect(find(['Sub Type', 'OR', 'giant'], ['Sub Type', 'OR', 'treefolk'])).toEqual(['Old Rootmother', 'Stormcrown Titan']);
    expect(find(['Type', 'AND', 'legendary'], ['Type', 'AND NOT', 'creature'])).toEqual(['Mirror Sage']);
    expect(find(['Type', 'AND', 'creature'], ['Sub Type', 'OR NOT', 'human'], ['Sub Type', 'OR NOT', 'soldier'], ['Color', 'AND', 'w'])).toEqual(['Spirit']);
  });

  it('different attributes are joined by AND', () => {
    expect(find(['Color', 'OR', 'r'], ['Color', 'OR', 'b'], ['Main Type', 'AND', 'sorcery'])).toEqual(['Gloom Tithe']);
  });

  it('a switched-off term does not count, the same term twice is one, and an empty tree accepts all', () => {
    const tree = new FilterTree();
    expect(tree.isEmpty).toBe(true);
    tree.add('Name', 'AND', 'warden');
    tree.add('Name', 'AND', ' warden ');
    tree.add('Name', 'AND', '  ');
    expect(tree.terms.length).toBe(1);
    tree.terms[0]!.enabled = false;
    expect(tree.isEmpty).toBe(true);
    expect(db.search((c) => tree.accept(c)).length).toBe(db.cards.length);
    tree.clear();
    expect(tree.terms).toEqual([]);
  });
});

describe('the colour buttons', () => {
  const pick = (chosen: string, mode: ColorMode): string[] => {
    const tree = new FilterTree();
    tree.add('Main Type', 'AND NOT', 'land');
    tree.add('Main Type', 'AND NOT', 'token');
    applyColorFilter(tree, [...chosen], mode);
    return db.search((c) => tree.accept(c)).map((c) => c.name);
  };

  it('Includes: any of the chosen colours', () => {
    expect(pick('RB', 'Includes')).toEqual(['Ember Volley', 'Gloom Tithe', 'Mirror Sage', 'Stormcrown Titan']);
  });
  it('Excludes: none of them', () => {
    expect(pick('WUG', 'Excludes')).toEqual(['Amber Idol', 'Copper Warden 2', 'Copper Warden 10', 'Ember Volley', 'Gloom Tithe', 'Stormcrown Titan']);
  });
  it('Include / Exclude: any of them and no other', () => {
    expect(pick('UB', 'Include / Exclude')).toEqual(['Gloom Tithe', 'Mirror Sage', 'Tidecaller Adept']);
  });
  it('Exact match: exactly them', () => {
    expect(pick('UB', 'Exact match')).toEqual(['Mirror Sage']);
  });
  it('Color identity: what a commander of those colours may play', () => {
    expect(pick('WU', 'Color identity')).toEqual(['Amber Idol', 'Captain Ilsa Vane', 'Copper Warden 2', 'Copper Warden 10', 'Dawn Recruit', "Ilsa's Banner", 'Tidecaller Adept']);
  });
  it('Colorless: alone or beside a colour, in every mode', () => {
    const colorless = ['Amber Idol', 'Copper Warden 2', 'Copper Warden 10'];
    for (const mode of ['Includes', 'Include / Exclude', 'Exact match', 'Color identity'] as const) {
      expect(pick('C', mode), mode).toEqual(colorless);
    }
    expect(pick('C', 'Excludes')).not.toContain('Amber Idol');
    expect(pick('C', 'Excludes')).toContain('Ember Volley');
    expect(pick('CR', 'Includes')).toEqual(['Amber Idol', 'Copper Warden 2', 'Copper Warden 10', 'Ember Volley', 'Stormcrown Titan']);
    expect(pick('CR', 'Include / Exclude')).toEqual(pick('CR', 'Includes'));
  });

  it('choosing again replaces the colour terms only; no colour chosen is no colour filter', () => {
    const tree = new FilterTree();
    tree.add('Name', 'AND', 'a');
    applyColorFilter(tree, ['W'], 'Exact match');
    expect(tree.terms.length).toBe(6);
    applyColorFilter(tree, [], 'Exact match');
    expect(tree.terms.map((t) => t.attr)).toEqual(['Name']);
  });
});
