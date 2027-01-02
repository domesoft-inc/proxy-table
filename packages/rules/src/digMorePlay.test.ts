// More ways to say what becomes of the cards on top of a library (grammar/digs.ts; CR 701.20,
// 608.2c-d), played through the engine.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { isAutomatic } from './effects/automatic.js';
import type { Answer, Prompt } from './prompts.js';
import { playTable, readCard, written, type PlayTable } from './testing/play.js';
import { basic, creature, placed } from './testing/scenario.js';

const reads = (text: string): boolean => { const a = written('Test Words', 'Instant', '{1}', text).extra; return a.length > 0 && a.every(isAutomatic); };
const spell = (text: string, cost = '{1}') => readCard('Test Sift', 'Sorcery', cost, text);
const fill = (i: number) => written('Test Page ' + i, 'Sorcery', '{9}', '');
const pages = [1, 2, 3, 4, 5].map(fill);
const beast = creature('Test Beast', '{1}', 2, 2);
const grove = basic('Forest', 'Test Grove');
const names = (t: PlayTable, zone: 'hand' | 'graveyard' | 'library'): string[] => (t.sc.state.zones[zone][0] ?? []).map((id) => chars(t.sc.state, t.sc.lib, id).name).filter((n) => n !== 'Test Sift');
/** Takes these cards when they are offered, as many as may be taken. */
const take = (t: PlayTable, seen: Prompt[], ...wanted: string[]) => (p: Prompt): Answer | undefined => {
  if (p.body.k !== 'chooseObjects') return undefined;
  seen.push(p);
  const ids = wanted.map((n) => t.sc.id(n));
  return { k: 'chooseObjects', objs: p.body.from.filter((id) => ids.includes(id)).slice(0, p.body.max) };
};

describe('cards taken from the top of the library', () => {
  it('up to two of them: none is an answer', () => {
    for (const wanted of [['Test Page 1', 'Test Page 3'], []]) {
      const t = playTable({ hands: [[spell('Look at the top four cards of your library. Put up to two of them into your hand and the rest into your graveyard.')], []], libraries: [pages, []] });
      const seen: Prompt[] = [];
      t.cast(0, 'Test Sift', take(t, seen, ...wanted));
      expect([seen[0]?.body.k === 'chooseObjects' && [seen[0].body.min, seen[0].body.max], seen[0]?.private]).toStrictEqual([[0, 2], true]);
      expect(names(t, 'hand').sort()).toStrictEqual(wanted);
      expect(names(t, 'graveyard')).toHaveLength(4 - wanted.length);
    }
  });
  it('X cards, as many as is stated', () => {
    const t = playTable({ hands: [[spell('Look at the top X cards of your library, where X is the number of creatures you control. Put one of those cards into your hand and the rest on the bottom of your library in a random order.')], []], libraries: [pages, []], battlefield: [[placed(beast, {}), placed(beast, {})], []] });
    const seen: Prompt[] = [];
    t.cast(0, 'Test Sift', take(t, seen, 'Test Page 2'));
    expect(seen[0]?.body.k === 'chooseObjects' && seen[0].body.from.length).toBe(2);
    expect(names(t, 'hand')).toStrictEqual(['Test Page 2']);
    expect(names(t, 'library')).toHaveLength(4);
  });
  it('a creature card and/or a land card: one of each, never two of one', () => {
    const t = playTable({ hands: [[spell('Reveal the top four cards of your library. You may put a creature card and/or a land card from among them into your hand. Put the rest into your graveyard.')], []], libraries: [[creature('Test Boar', '{1}', 1, 1), beast, grove, fill(1)], []] });
    t.cast(0, 'Test Sift', take(t, [], 'Test Beast', 'Test Grove'));
    expect(names(t, 'hand').sort()).toStrictEqual(['Test Beast', 'Test Grove']);
    expect(names(t, 'graveyard').sort()).toStrictEqual(['Test Boar', 'Test Page 1']);
    const u = playTable({ hands: [[spell('Reveal the top four cards of your library. You may put a creature card and/or a land card from among them into your hand. Put the rest into your graveyard.')], []], libraries: [[creature('Test Boar', '{1}', 1, 1), beast, fill(2), fill(1)], []] });
    const seen: Prompt[] = [];
    u.cast(0, 'Test Sift', take(u, seen, 'Test Boar', 'Test Beast'));
    expect(seen[0]?.body.k === 'chooseObjects' && seen[0].body.max).toBe(1);
    expect(names(u, 'hand')).toHaveLength(1);
  });
  it('another number on a condition, said before or after what becomes of the rest', () => {
    for (const text of ['Look at the top four cards of your library. Put one of those cards into your hand. If you control a creature, put two of those cards into your hand instead. Put the rest on the bottom of your library in a random order.',
      'Look at the top four cards of your library. Put one of those cards into your hand and the rest on the bottom of your library in a random order. If you control a creature, put two of those cards into your hand instead.',
      'Look at the top four cards of your library. If you control a creature, put two of those cards into your hand. Otherwise, put one of them into your hand. Then put the rest on the bottom of your library in a random order.']) {
      for (const has of [true, false]) {
        const t = playTable({ hands: [[spell(text)], []], libraries: [pages, []], battlefield: [has ? [placed(beast, {})] : [], []] });
        t.cast(0, 'Test Sift', take(t, [], 'Test Page 1', 'Test Page 2'));
        expect(names(t, 'hand')).toHaveLength(has ? 2 : 1);
      }
    }
  });
  it('lands onto the battlefield, then a shuffle; and one into the graveyard with the others left on top', () => {
    const t = playTable({ hands: [[spell('Look at the top five cards of your library, put any number of land cards from among them onto the battlefield tapped, then shuffle.')], []], libraries: [[grove, fill(1), fill(2)], []] });
    t.cast(0, 'Test Sift', take(t, [], 'Test Grove'));
    expect([t.sc.find('Test Grove').zone, t.sc.find('Test Grove').status.tapped, names(t, 'library').length]).toStrictEqual(['battlefield', true, 2]);
    const u = playTable({ hands: [[spell('Look at the top two cards of your library. Put one of them into your graveyard.')], []], libraries: [pages, []] });
    u.cast(0, 'Test Sift', take(u, [], 'Test Page 2'));
    expect([names(u, 'graveyard'), names(u, 'library').length]).toStrictEqual([['Test Page 2'], 4]);
  });
});

describe('the rest back on top in any order (CR 401.4)', () => {
  it('the player says the order; a single card is not asked about', () => {
    const text = 'Look at the top four cards of your library. Put one of them into your hand and the rest on top of your library in any order.';
    for (const t of [playTable({ hands: [[spell(text)], []], libraries: [pages, []] })]) {
      const seen: Prompt[] = [];
      t.cast(0, 'Test Sift', (p) => {
        if (p.body.k !== 'chooseObjects') return undefined;
        seen.push(p);
        return { k: 'chooseObjects', objs: (seen.length === 1 ? ['Test Page 2'] : ['Test Page 4', 'Test Page 1']).map((n) => t.sc.id(n)) };
      });
      expect(names(t, 'library').reverse()).toStrictEqual(['Test Page 4', 'Test Page 1', 'Test Page 3', 'Test Page 5']);
      expect(seen.map((p) => p.private)).toStrictEqual([true, true]);
    }
    const u = playTable({ hands: [[spell(text.replace('four', 'two'))], []], libraries: [pages, []] });
    const seen: Prompt[] = [];
    u.cast(0, 'Test Sift', take(u, seen, 'Test Page 2'));
    expect([seen.length, names(u, 'library').reverse()[0]]).toStrictEqual([1, 'Test Page 1']);
  });
});

describe('not read', () => {
  it.each([
    // Who may see that there was none?
    'Look at the top four cards of your library. Reveal a creature card from among them and put it into your hand. Put the rest into your graveyard.',
    'Look at the top four cards of your library. Put a creature card from among them into your hand. Put the rest into your graveyard.',
    'Look at the top four cards of your library. Put two of those cards into your hand.',
    'Look at the top four cards of your library. Put two of those cards into your hand. If you control a creature, draw a card instead. Put the rest into your graveyard.',
    'Look at the top four cards of your library. An opponent puts one of them into your hand and the rest into your graveyard.',
  ])('%s', (text) => expect(reads(text)).toBe(false));
});
