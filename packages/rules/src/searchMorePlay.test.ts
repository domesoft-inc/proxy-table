// More searches through your own library (CR 701.23): one card of each description, either of two, a
// mana value worked out from what was sacrificed, the name of a target (CR 201.2), cards exiled, and
// cards put in two places in the sentence after.
import { describe, expect, it } from 'vitest';
import { isAutomatic } from './effects/automatic.js';
import { explainAbility } from './text/explain.js';
import { both, playTable, readCard, written, type Chooser, type PlayTable } from './testing/play.js';
import { basic, creature, placed } from './testing/scenario.js';

const pay: Chooser = (p) => (p.body.k === 'pay' ? { k: 'pay', plan: p.body.plan } : undefined);
/** The names a search last offered. */
let seen: string[] = [];
/** Finds one card of each of these names; put one by one where a search asks for a place. */
const find = (t: () => PlayTable, ...names: string[]): Chooser => (p) =>
  {
    if (p.body.k !== 'chooseObjects') return undefined;
    const from = p.body.from;
    if (p.title === 'searching their library') seen = t().names(from);
    return { k: 'chooseObjects', objs: names.flatMap((n) => from.filter((id) => t().names([id])[0] === n).slice(0, 1)).slice(0, p.body.max) };
  };
const sorcery = (text: string) => readCard('Test Quest', 'Sorcery', '{1}', text);
const cards = [basic('Island'), basic('Swamp'), basic('Swamp'), basic('Forest'), creature('Test One', '{1}', 1, 1), creature('Test Two', '{2}', 2, 2), creature('Test Three', '{3}', 3, 3)];
const run = (text: string, names: string[], field = [placed(creature('Test Two', '{2}', 2, 2), {})], more: Chooser = () => undefined): PlayTable => {
  const t: PlayTable = playTable({ hands: [[sorcery(text)], []], libraries: [cards, []], battlefield: [field, []] });
  t.cast(0, 'Test Quest', both(pay, both(more, find(() => t, ...names))));
  return t;
};
const zone = (t: PlayTable, z: 'library' | 'hand' | 'graveyard'): string[] => t.names(t.sc.state.zones[z][0] ?? []).filter((n) => n !== 'Test Quest').sort();
const field = (t: PlayTable): string[] => t.names(t.sc.state.zones.battlefield).sort();

describe('what is looked for', () => {
  it('one card of each description, never two of one', () => {
    const t = run('Search your library for an Island card, a Swamp card, and a Mountain card. Reveal those cards, put them into your hand, then shuffle.', ['Island', 'Swamp']);
    expect(zone(t, 'hand')).toStrictEqual(['Island', 'Swamp']);
  });
  it('a card of either description', () => {
    const t = run('Search your library for a basic land card or a creature card with mana value 3 or greater, put it onto the battlefield, then shuffle.', ['Test Three']);
    expect(field(t)).toStrictEqual(['Test Three', 'Test Two']);
  });
  it('up to X, said in the same sentence, with the rest of it in the next', () => {
    const t = run('Search your library for up to X basic land cards, where X is the greatest power among creatures you control. Put those cards onto the battlefield tapped, then shuffle.', ['Island', 'Swamp', 'Forest']);
    expect([field(t).length, t.sc.state.zones.battlefield.map((id) => t.sc.state.objects[id]?.status.tapped).filter(Boolean).length]).toStrictEqual([3, 2]);
  });
  it('as many as were sacrificed', () => {
    const three = [placed(basic('Mountain'), {}), placed(basic('Mountain'), {}), placed(basic('Plains'), {})];
    const lands: Chooser = (p) => (p.body.k === 'chooseObjects' && p.title !== 'searching their library' ? { k: 'chooseObjects', objs: p.body.from.slice(0, 2) } : undefined);
    const t = run('Sacrifice any number of lands. Search your library for up to that many land cards, put them onto the battlefield tapped, then shuffle.', ['Island', 'Swamp', 'Forest'], three, lands);
    expect([field(t).length, zone(t, 'graveyard').length, zone(t, 'library').length]).toStrictEqual([3, 2, cards.length - 2]);
  });
  it('the name of a target', () => {
    const t = run('Search your library for a permanent card with the same name as target creature, put that card onto the battlefield, then shuffle.', ['Test Two', 'Test One']);
    expect([seen, field(t)]).toStrictEqual([['Test Two'], ['Test Two', 'Test Two']]);
  });
});

describe('a mana value worked out from what was sacrificed (CR 608.2h)', () => {
  const pod = (text: string, names: string[]): PlayTable => {
    const t: PlayTable = playTable({ battlefield: [[placed(readCard('Test Forge', 'Artifact', '{3}', text), {}), placed(creature('Test Goat', '{1}', 1, 1), {})], []], libraries: [cards, []] });
    t.activate(0, 'Test Forge', 0, find(() => t, 'Test Goat', ...names));
    return t;
  };
  it('exactly one more', () => {
    const t = pod("{T}, Sacrifice a creature: Search your library for a creature card with mana value equal to 1 plus the sacrificed creature's mana value, put that card onto the battlefield, then shuffle.", ['Test Two']);
    expect([seen, field(t)]).toStrictEqual([['Test Two'], ['Test Forge', 'Test Two']]);
  });
  it('X or less, where X is 2 plus it; with a counter more', () => {
    pod("{T}, Sacrifice a creature: Search your library for a creature card with mana value X or less, where X is 2 plus the sacrificed creature's mana value. Put that card onto the battlefield, then shuffle.", []);
    expect(seen).toHaveLength(3);
    const t = pod("{T}, Sacrifice a creature: Search your library for a creature card with mana value equal to 1 plus the sacrificed creature's mana value, put that card onto the battlefield with an additional +1/+1 counter on it, then shuffle.", ['Test Two']);
    expect(t.sc.find('Test Two').counters).toMatchObject({ '+1/+1': 1 });
  });
});

describe('where they go', () => {
  it('into exile', () => {
    const t = run('Search your library for any number of land cards, exile them, then shuffle.', ['Island', 'Swamp']);
    expect([zone(t, 'library').length, Object.values(t.sc.state.objects).filter((o) => o.zone === 'exile').length]).toStrictEqual([cards.length - 2, 2]);
  });
  it('one into your hand and the other into your graveyard', () => {
    let asked = 0;
    const t = run('Search your library for two cards. Put one into your hand and the other into your graveyard. Then shuffle.', ['Island', 'Forest'], undefined,
      (p) => (p.body.k === 'chooseObjects' && asked++ === 1 ? { k: 'chooseObjects', objs: p.body.from.slice(1, 2) } : undefined));
    expect([zone(t, 'hand').length, zone(t, 'graveyard').length, zone(t, 'library').length]).toStrictEqual([1, 1, cards.length - 2]);
  });
  it('two onto the battlefield and the third into your hand', () => {
    const t = run('Search your library for up to three basic land cards and reveal them. Put two of them onto the battlefield tapped and the other into your hand, then shuffle.', ['Island', 'Swamp', 'Forest']);
    expect([field(t).length, zone(t, 'hand').length]).toStrictEqual([3, 1]);
  });
});

describe('in words, and what is not read', () => {
  it.each([
    'Search your library for an Island card, a Swamp card, and a Mountain card, reveal them, put them into your hand, then shuffle.',
    'Search your library for a card with the same name as target nontoken creature, put it onto the battlefield, then shuffle.',
    'Search your library for three cards, exile them, then shuffle.',
    'Search your library for up to three basic land cards, reveal them, put two of them onto the battlefield tapped and the other into your hand, then shuffle.',
    'Search your library for a basic land card or a creature card, reveal it, put it into your hand, then shuffle.',
  ])('is explained as it is read: %s', (text) => {
    const steps = (s: string) => written('Test Quest', 'Sorcery', '{1}', s).extra.map((a) => ('effect' in a ? a.effect : a));
    expect(steps(sorcery(text).extra.map((a) => explainAbility(a)).join('\n'))).toStrictEqual(steps(text));
  });
  it.each([
    'Search your library for a basic land card or a tapped card, reveal it, put it into your hand, then shuffle.',
    'Search your library for a creature card you control, exile it, then shuffle.',
    'Search your library for three cards. Put one into your hand and the other into your graveyard. Then shuffle.',
    'Search your library for a card, where X is your life total, put it into your hand, then shuffle.',
    'Search your library for an Island card and a Swamp card. Put one into your hand and the other into your graveyard. Then shuffle.',
    'Search your library for up to that many land cards, put them onto the battlefield tapped, then shuffle.',
    'Search your library for a card with the same name as that card, put it into your hand, then shuffle.',
  ])('%s', (text) => {
    const read = written('Test Odd', 'Sorcery', '{3}', text).extra;
    expect(read.length > 0 && read.every(isAutomatic)).toBe(false);
  });
});
