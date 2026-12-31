// Counters removed as a cost, of any kind, from the object itself, from one permanent or from among
// several (CR 118.3, 122.1, 601.2b), and equip with a choice of costs (CR 702.6a, 702.6d), from invented card text.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { legalActions } from './engine.js';
import type { Prompt } from './prompts.js';
import type { ObjId } from './state.js';
import { playTable, readCard, written, type PlayTable } from './testing/play.js';
import { basic, expectInvariants, type CardSpec } from './testing/scenario.js';

const lib = [basic('Forest', 'Spare 1'), basic('Forest', 'Spare 2'), basic('Forest', 'Spare 3')];
const beast = (name: string): CardSpec => written(name, 'Creature \u{2014} Test', '{1}', '', { pt: '2/2' });
const table = (mine: CardSpec[], theirs: CardSpec[] = [], counters: Record<string, Record<string, number>> = {}): PlayTable => {
  const t = playTable({ battlefield: [mine, theirs], libraries: [lib, []] });
  for (const [name, c] of Object.entries(counters)) t.sc.state.objects[t.sc.id(name)]!.counters = { ...c };
  return t;
};
const on = (t: PlayTable, name: string): Record<string, number> => Object.fromEntries(Object.entries(t.sc.state.objects[t.sc.id(name)]!.counters).filter(([, n]) => n > 0));
const offered = (t: PlayTable, name: string, ability = 0): boolean => legalActions(t.sc.state, t.sc.lib, 0).some((a) => a.action.t === 'activate' && a.obj === t.sc.id(name) && a.action.ability === ability);
const divided = (p: Prompt, want: (id: ObjId, of: string | undefined) => number) => {
  const b = p.body;
  return b.k === 'divide' ? { k: 'divide' as const, amounts: b.among.map((r, i) => want('obj' in r ? r.obj : '', b.of?.[i])) } : undefined;
};

describe('what is read', () => {
  it.each([
    ['Artifact', '{T}, Remove a counter from a nonland permanent you control: Draw a card.'],
    ['Artifact', '{T}, Remove a counter from this artifact: Draw a card.'],
    ['Artifact', '{T}, Remove two charge counters from another artifact you control: Draw a card.'],
    ['Artifact', '{T}, Remove three counters from among other artifacts, creatures, and planeswalkers you control: Draw a card.'],
    ['Artifact \u{2014} Equipment', 'Equip\u{2014}Pay {3} or remove a counter from this Equipment.'],
  ])('%s: %s', (type, text) => { expect(() => readCard('Test Reader', type, '{1}', text)).not.toThrow(); });

  it.each([
    '{T}, Remove a counter from a creature an opponent controls: Draw a card.',
    '{T}, Remove a counter from among creatures an opponent controls: Draw a card.',
    '{T}, Remove a counter from target creature you control: Draw a card.',
  ])('not: %s', (text) => { expect(() => readCard('Test Reader', 'Artifact', '{1}', text)).toThrow(); });
});

describe('from the object itself, any kind', () => {
  const crate = readCard('Test Crate', 'Artifact', '{1}', '{0}, Remove a counter from this artifact: Draw a card.');
  it('the payer says which kind comes off', () => {
    const t = table([crate], [], { 'Test Crate': { charge: 1, quest: 1 } });
    t.activate(0, 'Test Crate', 0, (p) => divided(p, (_id, of) => (of === 'quest counters' ? 1 : 0)));
    expect(on(t, 'Test Crate')).toStrictEqual({ charge: 1 });
    expect(t.hand(0)).toHaveLength(1);
    expectInvariants(t.sc.state, t.sc.lib);
  });
  it('is not offered without a counter', () => { expect(offered(table([crate]), 'Test Crate')).toBe(false); });
});

describe('from one permanent', () => {
  const pump = readCard('Test Pump', 'Artifact', '{1}', '{0}, Remove two counters from a creature you control: Draw a card.');
  it('needs one that has enough by itself', () => {
    const two = table([pump, beast('Test Ox'), beast('Test Yak')], [], { 'Test Ox': { charge: 1 }, 'Test Yak': { charge: 1 } });
    expect(offered(two, 'Test Pump')).toBe(false);
    const t = table([pump, beast('Test Ox'), beast('Test Yak')], [], { 'Test Ox': { charge: 1 }, 'Test Yak': { charge: 1, quest: 1 } });
    expect(offered(t, 'Test Pump')).toBe(true);
    t.activate(0, 'Test Pump', 0);
    expect([on(t, 'Test Ox'), on(t, 'Test Yak'), t.hand(0).length]).toStrictEqual([{ charge: 1 }, {}, 1]);
  });
  it("does not look at another player's", () => {
    expect(offered(table([pump], [beast('Test Ox')], { 'Test Ox': { charge: 3 } }), 'Test Pump')).toBe(false);
  });
});

describe('from among several', () => {
  const vat = readCard('Test Vat', 'Artifact', '{1}', '{0}, Remove three counters from among other artifacts, creatures, and planeswalkers you control: Draw a card.');
  it('they may come off several permanents, not off the source', () => {
    const t = table([vat, beast('Test Ox'), beast('Test Yak')], [], { 'Test Vat': { charge: 5 }, 'Test Ox': { quest: 1 }, 'Test Yak': { charge: 2 } });
    t.activate(0, 'Test Vat', 0);
    expect([on(t, 'Test Vat'), on(t, 'Test Ox'), on(t, 'Test Yak')]).toStrictEqual([{ charge: 5 }, {}, {}]);
    expect(offered(t, 'Test Vat')).toBe(false);
  });
});

describe('equip for either cost', () => {
  const blade = readCard('Test Blade', 'Artifact \u{2014} Equipment', '{1}', 'Equipped creature gets +1/+1.\nEquip\u{2014}Pay {3} or remove a counter from this Equipment.');
  const equips = (t: PlayTable): number[] => chars(t.sc.state, t.sc.lib, t.sc.id('Test Blade')).abilities.flatMap((a, i) => (a.ir.kind === 'activated' ? [i] : []));
  it('is two equip abilities: one takes the mana, the other a counter', () => {
    for (const [k, left] of [[0, { charge: 1 }], [1, {}]] as const) {
      const t = table([blade, beast('Test Ox')], [], { 'Test Blade': { charge: 1 } });
      expect(equips(t)).toHaveLength(2);
      t.activate(0, 'Test Blade', equips(t)[k]!);
      expect(JSON.stringify(t.sc.state.objects[t.sc.id('Test Blade')]!.attachedTo)).toContain(t.sc.id('Test Ox'));
      expect(on(t, 'Test Blade')).toStrictEqual(left);
    }
  });
  it('without a counter only the mana is left', () => {
    const t = table([blade, beast('Test Ox')]);
    expect(equips(t).map((i) => offered(t, 'Test Blade', i))).toStrictEqual([true, false]);
  });
});

describe('proliferate twice (CR 701.34)', () => {
  const doubler = (name: string): CardSpec => readCard(name, 'Creature \u{2014} Test', '{1}', 'If you would proliferate, proliferate twice instead.', '1/1');
  const spell = readCard('Test Spread', 'Sorcery', '{1}', 'Proliferate.');
  const after = (mine: CardSpec[], theirs: CardSpec[] = []): number => {
    const t = playTable({ battlefield: [[beast('Test Ox'), ...mine], theirs], hands: [[spell], []], libraries: [lib, []] });
    t.sc.state.objects[t.sc.id('Test Ox')]!.counters = { '+1/+1': 1 };
    t.cast(0, 'Test Spread', (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: [t.sc.id('Test Ox')] } : undefined));
    return on(t, 'Test Ox')['+1/+1'] ?? 0;
  };
  it("once, twice, and four times with two of them; an opponent's does nothing", () => {
    expect([after([]), after([doubler('Test Echo')]), after([doubler('Test Echo'), doubler('Test Choir')]), after([], [doubler('Test Echo')])]).toStrictEqual([2, 3, 5, 2]);
  });
  it('not another wording', () => {
    expect(written('Test Echo', 'Creature', '{1}', 'If you would proliferate, proliferate instead.').extra[0]?.conf).not.toBe('understood');
  });
});

describe('the cards revealed on the way go to the bottom in a random order (CR 401.4)', () => {
  const guide = (how: string): CardSpec => readCard('Test Guide', 'Enchantment', '{1}', 'If you would draw a card, you may instead choose land or nonland and reveal cards from the top of your library until you reveal a card of the chosen kind. Put that card into your hand and put all other cards revealed this way on the bottom of your library in ' + how + '.');
  const draw = readCard('Test Lesson', 'Sorcery', '{1}', 'Draw a card.');
  const order = (how: string, seed: number): string[] => {
    const t = playTable({ seed, battlefield: [[guide(how)], []], hands: [[draw], []], libraries: [[1, 2, 3, 4, 5, 6].map((n) => beast('Test Ox ' + n)).concat(written('Test Wood', 'Land', '', '')), []] });
    t.cast(0, 'Test Lesson', (p) => (p.body.k === 'modes' ? { k: 'modes', modes: [1] } : undefined));
    expect(t.names(t.hand(0))).toStrictEqual(['Test Wood']);
    return t.names(t.sc.state.zones.library[0]!);
  };
  it('random: the generator decides; any order: as revealed', () => {
    const plain = order('any order', 1);
    expect(plain).toHaveLength(6);
    const seen = [1, 2, 3].map((s) => order('a random order', s));
    for (const s of seen) expect([...s].sort()).toStrictEqual([...plain].sort());
    expect(seen.some((s) => s.join() !== plain.join())).toBe(true);
  });
});
