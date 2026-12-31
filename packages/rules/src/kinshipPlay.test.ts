// The top card of a library looked at, and revealed when it fits (kinship; CR 701.20): it stays where it is,
// and nobody learns from the question whether it did fit (CR 400.2). And one card put back on top.
import { describe, expect, it } from 'vitest';
import { isAutomatic } from './effects/automatic.js';
import type { Answer, Prompt } from './prompts.js';
import { decide, newMemory } from './bot/index.js';
import { playTable, readCard, written, type PlayTable } from './testing/play.js';
import { basic, placed } from './testing/scenario.js';
import { viewFor } from './view.js';

const reads = (text: string, type = 'Creature — Elf'): boolean => { const a = written('Test Words', type, '{1}', text).extra; return a.length > 0 && a.every(isAutomatic); };
const kin = readCard('Test Kin', 'Creature — Elf', '{G}', '{0}: You may look at the top card of your library. If it shares a creature type with ~, you may reveal it. If you do, you gain 4 life.', '1/1');
const elf = readCard('Test Sprout', 'Creature — Elf Druid', '{G}', '', '1/1');
const ogre = readCard('Test Ogre', 'Creature — Ogre', '{R}', '', '3/3');
const land = basic('Forest', 'Test Grove');
/** The library from the top down (the state keeps the top card last). */
const library = (t: PlayTable): string[] => [...t.names(t.sc.state.zones.library[0] ?? [])].reverse();
const top = (t: PlayTable): string => library(t)[0] ?? '';
const take = (p: Prompt): Answer | undefined => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.slice(0, 1) } : p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined);

describe('the top card shares a creature type', () => {
  it('it is revealed, stays on top, and what follows happens; not when it is kept secret', () => {
    for (const show of [true, false]) {
      const t = playTable({ battlefield: [[placed(kin, {})], []], libraries: [[elf, land], [land]] });
      const life = t.life(0);
      t.activate(0, 'Test Kin', 0, show ? take : undefined);
      expect([top(t), t.life(0) - life, t.sc.find('Test Sprout').revealedTo === 'all']).toStrictEqual(['Test Sprout', show ? 4 : 0, show]);
    }
  });
  it('one that does not fit cannot be shown, and the others see the same question', () => {
    const asked = (first: typeof elf): Prompt[] => {
      const t = playTable({ battlefield: [[placed(kin, {})], []], libraries: [[first, land], [land]] });
      const life = t.life(0);
      let seen = '';
      t.activate(0, 'Test Kin', 0, (p, x) => { seen = JSON.stringify(viewFor((x as PlayTable).sc.state, (x as PlayTable).sc.lib, 1)); return take(p); });
      if (first === ogre) expect(t.life(0)).toBe(life);
      expect(seen).not.toContain(first === ogre ? 'Test Ogre' : 'Test Sprout');
      return t.asked;
    };
    const [a, b] = [asked(elf), asked(ogre)];
    expect(a.map((p) => [p.title, p.private])).toStrictEqual(b.map((p) => [p.title, p.private]));
    expect(a[0]?.private).toBe(true);
  });
  it('the computer shows it', () => {
    const t = playTable({ battlefield: [[placed(kin, {})], []], libraries: [[elf, land], [land]] });
    let move: unknown;
    t.activate(0, 'Test Kin', 0, (p) => { if (p.body.k === 'chooseObjects') move = decide(viewFor(t.sc.state, t.sc.lib, 0), Object.assign(newMemory(), { stopsSet: true }), { level: 'steady', own: () => undefined, dice: () => 0.99 }); return undefined; });
    expect(JSON.stringify(move)).toContain(t.sc.id('Test Sprout'));
  });
});

describe('one card back on top', () => {
  it('the rest go on the bottom; without looking nothing moves', () => {
    const atlas = readCard('Test Atlas', 'Artifact', '{1}', '{0}: You may look at the top three cards of your library. If you do, reveal up to one land card from among them, then put that card on top of your library and the rest on the bottom in a random order.');
    const cards = [elf, land, ogre, basic('Island', 'Test Shore')];
    const t = playTable({ battlefield: [[placed(atlas, {})], []], libraries: [cards, [land]] });
    t.activate(0, 'Test Atlas', 0, take);
    expect(library(t).slice(0, 2)).toStrictEqual(['Test Grove', 'Test Shore']);
    const u = playTable({ battlefield: [[placed(atlas, {})], []], libraries: [cards, [land]] });
    u.activate(0, 'Test Atlas', 0, (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: false } : undefined));
    expect(library(u)).toStrictEqual(['Test Sprout', 'Test Grove', 'Test Ogre', 'Test Shore']);
  });
});

it('not read: a card of nobody in particular, or a type shared with something else', () => {
  expect(reads('{0}: Look at the top card of your library. If it shares a creature type with target creature, you may reveal it. If you do, draw a card.')).toBe(false);
  expect(reads('{0}: You may look at the top four cards of your library. If you do, reveal any number of Elf cards from among them, then put those cards on top of your library and the rest on the bottom in any order.')).toBe(false);
});
