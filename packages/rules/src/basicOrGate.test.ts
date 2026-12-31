// "Up to two basic land cards and/or Gate cards": what stands before the first noun is said of that one alone when each has its own "card" (CR 205.4a: a Gate is not basic).
import { describe, expect, it } from 'vitest';
import { playTable, readCard } from './testing/play.js';
import { basic, creature } from './testing/scenario.js';

const gate = readCard('Test Gatehouse', 'Land — Gate', '', '{T}: Add {G}.');
const tower = readCard('Test Tower', 'Land', '', '{T}: Add {C}.');
const search = readCard('Test Errand', 'Sorcery', '{0}', 'Search your library for up to two basic land cards and/or Gate cards, reveal them, put them into your hand, then shuffle.');

describe('basic land cards and/or Gate cards', () => {
  it('finds a basic land and a Gate, and no other land', () => {
    const t = playTable({ hands: [[search]], libraries: [[tower, gate, creature('Test Elf', '{G}', 1, 1), basic('Forest', 'Test Grove')], []] });
    const offered: string[] = [];
    t.cast(0, 'Test Errand', (p) => {
      const b = p.body;
      if (b.k !== 'chooseObjects' || !b.from.includes(t.sc.id('Test Gatehouse'))) return undefined;
      offered.push(...['Test Tower', 'Test Gatehouse', 'Test Elf', 'Test Grove'].filter((n) => b.from.includes(t.sc.id(n))));
      return { k: 'chooseObjects', objs: [t.sc.id('Test Gatehouse'), t.sc.id('Test Grove')] };
    });
    expect(offered).toStrictEqual(['Test Gatehouse', 'Test Grove']);
    expect([t.sc.find('Test Gatehouse').zone, t.sc.find('Test Grove').zone]).toStrictEqual(['hand', 'hand']);
  });
  it('a word before one shared "card" is said of both', () => {
    const [a] = readCard('Test Call', 'Sorcery', '{0}', 'Search your library for a legendary creature or artifact card, reveal it, put it into your hand, then shuffle.').extra;
    expect(JSON.stringify(a)).toContain('"filter":{"types":["creature","artifact"],"supertypes":["legendary"]}');
  });
});
