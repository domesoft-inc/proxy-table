// Costs and permissions counted in rarer ways (CR 106.7, 118.9, 122.1, 601.2f, 601.3, 602.2b, 605.1, 609.4b, 702.45b, 702.51c).
import { describe, expect, it } from 'vitest';
import { playedWhole, readCard } from './testing/play.js';
import type { PlayTable } from './testing/play.js';
import type { CardSpec, Placement } from './testing/scenario.js';
import { creature, placed } from './testing/scenario.js';
import { chars } from './characteristics.js';
import { explainAbility } from './text/explain.js';

const beast = (text: string, cost = '{1}', name = 'Test Beast') => readCard(name, 'Creature — Beast', cost, text, '3/3');
const ench = (text: string, name = 'Test Law') => readCard(name, 'Enchantment', '{1}', text);
const land = (name: string, text: string): CardSpec => readCard(name, 'Land', '', text);
const said = (c: CardSpec): string => c.extra.map((a) => explainAbility(a)).join(' ');
const table = (mine: Placement[], theirs: Placement[] = [], hand: CardSpec[] = [], more: object = {}): PlayTable =>
  playedWhole({ hands: [hand, []], battlefield: [mine, theirs], libraries: [0, 1].map(() => Array.from({ length: 8 }, () => creature('Filler', '{1}', 1, 1))), ...more });
const mana = (t: PlayTable, n: number): PlayTable => { const p = t.sc.state.players[0]!; p.pool = p.pool.slice(0, n); return t; };
const left = (t: PlayTable): number => t.sc.state.players[0]!.pool.length;
const size = (t: PlayTable, name: string) => { const d = chars(t.sc.state, t.sc.lib, t.sc.id(name)); return [d.power, d.toughness]; };
const filler = (n: number): CardSpec[] => Array.from({ length: n }, () => creature('Filler', '{1}', 1, 1));

describe('read', () => {
  it.each([
    [beast("You may spend mana as though it were mana of any color to pay the activation costs of ~'s abilities."), "to activate ~'s abilities"],
    [beast("Mana of any type can be spent to activate ~'s abilities."), "of any type to activate ~'s abilities"],
    [beast("As long as you've discarded a card this turn, you may pay {B/R} to cast this spell.", ''), 'if you discarded a card this turn'],
    [ench("Players can't pay life to cast spells or to activate abilities that aren't mana abilities."), "that aren't mana abilities"],
  ])('%#', (c, words) => expect(said(c)).toContain(words));
});

describe('what a spell costs', () => {
  const paid = (text: string, mine: Placement[], theirs: Placement[] = []): number => {
    const t = table(mine, theirs, [beast(text, '{6}')]);
    const before = left(t);
    t.cast(0, 'Test Beast');
    return before - left(t);
  };
  it('less for each modified creature', () => {
    expect(paid('This spell costs {1} less to cast for each modified creature you control.', [placed(creature('Ox', '{1}', 2, 2), { counters: { charge: 1 } }), creature('Cow', '{1}', 2, 2)])).toBe(5);
  });
  it('less for each counter on anything', () => {
    expect(paid('This spell costs {1} less to cast for each counter among players and permanents.', [placed(creature('Ox', '{1}', 2, 2), { counters: { charge: 2 } })], [placed(creature('Cow', '{1}', 2, 2), { counters: { '+1/+1': 1 } })])).toBe(3);
  });
  it('less for each land of an opponent that could make {C}', () => {
    expect(paid('This spell costs {1} less to cast for each land your opponents control that could produce {C}.', [land('Mine', '{T}: Add {C}.')], [land('Theirs', '{T}: Add {C}.'), land('Green', '{T}: Add {G}.')])).toBe(5);
  });
  it('life for the one of each turn, out of the hand', () => {
    const t = table([ench('Once during each of your turns, you may cast a spell from your hand by paying life equal to its mana value rather than paying its mana cost.')], [], [beast('Vigilance', '{5}')]);
    mana(t, 0);
    t.cast(0, 'Test Beast');
    expect(t.life(0)).toBe(35);
  });
  it('the equip cost where it goes to a colorless creature', () => {
    const blade = readCard('Test Blade', 'Artifact — Equipment', '{1}', "Equipped creature gets +1/+1.\nThis Equipment's equip ability costs {2} less to activate if it targets a colorless creature.\nEquip {3}");
    const on = (name: string): number => {
      const t = table([blade, readCard('Spare', 'Artifact', '{1}', '{T}: Add {C}.'), creature('Myr', '{1}', 1, 1), creature('Elf', '{G}', 1, 1)]);
      const before = left(t);
      t.activate(0, 'Test Blade', 3, (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: t.sc.id(name) }]] } : undefined));
      expect(size(t, name)).toEqual([2, 2]);
      return before - left(t);
    };
    expect([on('Myr'), on('Elf')]).toEqual([1, 3]);
  });
});

describe('sizes and times', () => {
  it('graveyards with seven cards; points of bushido; what entered this turn; who convoked', () => {
    const t = table([beast('~ gets +2/+0 for each graveyard with seven or more cards in it.')], [], [], { graveyards: [filler(7), filler(6)] });
    expect(size(t, 'Test Beast')).toEqual([5, 3]);
    const sam = (text: string, name: string) => readCard(name, 'Creature — Human Samurai', '{1}', text, '1/1');
    const u = table([sam('Each other Samurai creature you control gets +1/+1 for each point of bushido it has.', 'Test Lord'), sam('Bushido 2', 'Test Guard')]);
    expect([size(u, 'Test Lord'), size(u, 'Test Guard')]).toEqual([[1, 1], [3, 3]]);
    const v = table([ench('Creatures you control that entered this turn have double strike.'), creature('Ox', '{1}', 1, 1)], [], [creature('Cow', '{1}', 1, 1)]);
    v.cast(0, 'Cow');
    expect(['Ox', 'Cow'].map((n) => chars(v.sc.state, v.sc.lib, v.sc.id(n)).keywords.includes('doubleStrike'))).toEqual([false, true]);
    const w = table([creature('Ox', '{1}', 1, 1), creature('Cow', '{1}', 1, 1)], [], [beast('Convoke\n~ enters with two +1/+1 counters on it for each creature that convoked it.', '{2}')]);
    w.cast(0, 'Test Beast', (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.slice(0, 2) } : undefined));
    expect(w.sc.find('Test Beast').counters['+1/+1']).toBe(4);
  });
  it('only after a green spell; only in your own turn', () => {
    const only = beast("Cast this spell only if you've cast another green spell this turn.");
    const t = table([], [], [only, creature('Elf', '{G}', 1, 1)]);
    expect(() => t.cast(0, 'Test Beast')).toThrow();
    t.cast(0, 'Elf');
    t.cast(0, 'Test Beast');
    expect(size(t, 'Test Beast')).toEqual([3, 3]);
  });
  it('mana of any color for its own abilities alone', () => {
    const own = beast("You may spend mana as though it were mana of any color to pay the activation costs of ~'s abilities.\n{R}: ~ gets +1/+0 until end of turn.");
    const t = mana(table([own, readCard('Other', 'Creature — Beast', '{1}', '{R}: ~ gets +1/+0 until end of turn.', '1/1')]), 2);   // {W}{W}
    t.activate(0, 'Test Beast', 1);
    expect(size(t, 'Test Beast')).toEqual([4, 3]);
    expect(() => t.activate(0, 'Other', 0)).toThrow();
  });
  it('life for no spell and no ability but one that makes mana', () => {
    const t = table([ench("Players can't pay life to cast spells or to activate abilities that aren't mana abilities."),
      readCard('Well', 'Artifact', '{1}', 'Pay 1 life: Draw a card.'), readCard('Mine', 'Artifact', '{1}', '{T}, Pay 1 life: Add {R}.')]);
    expect(() => t.activate(0, 'Well', 0)).toThrow();
    t.d.act(0, { t: 'manaAbility', obj: t.sc.id('Mine'), ability: 0, choice: null });
    expect(t.life(0)).toBe(39);
  });
});
