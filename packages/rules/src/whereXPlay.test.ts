// ", where X is ..." in more places (CR 107.3c, 608.2h): a counterspell's price, what an ability costs less,
// the cards of one's own name in graveyards, and counts taken as the spell is cast.
import { describe, expect, it } from 'vitest';
import { isAutomatic } from './effects/automatic.js';
import { explainAbility } from './text/explain.js';
import { playTable, readCard, written, type Chooser, type PlayTable } from './testing/play.js';
import { basic, creature, placed } from './testing/scenario.js';

const yes: Chooser = (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined);
const plains = (n: number) => Array.from({ length: n }, () => placed(basic('Plains'), {}));

describe('"Counter target spell unless its controller pays {X}, where X is ..." (CR 118.12)', () => {
  const duel = (text: string, lands: number, mine = 1): { t: PlayTable; price: string } => {
    const no = readCard('Test No', 'Instant', '{0}', text);
    const t = playTable({ hands: [[creature('Test Elk', '{3}', 2, 2)], [no]], pools: ['CCC'],
      battlefield: [plains(lands), Array.from({ length: mine }, () => placed(creature('Test Ox', '{1}', 2, 2), {}))] });
    t.put(0, 'Test Elk');
    const spell = t.sc.state.zones.stack[0] as string;
    t.d.pass(0);
    let price = '';
    t.cast(1, 'Test No', (p) => { if (p.body.k === 'yesNo') price ||= p.body.text; return p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: spell }]] } : yes(p, 0 as never); });
    return { t, price };
  };
  it.each<[string, number, string, string]>([
    ['Counter target spell unless its controller pays {X}, where X is its mana value.', 3, '{3}', 'battlefield'],
    ['Counter target spell unless its controller pays {X}, where X is its mana value.', 2, '', 'graveyard'],
    ['Counter target spell unless its controller pays {X}, where X is the greatest power among creatures you control.', 2, '{2}', 'battlefield'],
    ['Counter target spell unless its controller pays {X}, where X is 1 plus the number of creatures you control.', 2, '{2}', 'battlefield'],
  ])('%s with %i lands', (text, lands, price, zone) => {
    const d = duel(text, lands);
    expect(d.t.sc.find('Test Elk').zone).toBe(zone);
    if (price !== '') expect(d.price).toContain(price);
  });
});

describe('"This ability costs {X} less to activate, where X is ..." (CR 602.2b, 601.2f)', () => {
  const rod = (words: string) => readCard('Test Rod', 'Artifact', '{2}', '{5}: Draw a card. This ability costs {X} less to activate, where X is ' + words + '.');
  const lib = [[creature('A1', '{1}', 1, 1)], []];
  it('the greatest power among your creatures', () => {
    const t = playTable({ battlefield: [[placed(rod('the greatest power among creatures you control'), {}), placed(creature('Test Ox', '{1}', 3, 3), {}), ...plains(2)], []], libraries: lib, pools: [''] });
    t.activate(0, 'Test Rod', 0);
    expect(t.hand(0)).toHaveLength(1);
    const short = playTable({ battlefield: [[placed(rod('the greatest power among creatures you control'), {}), placed(creature('Test Ox', '{1}', 3, 3), {}), ...plains(1)], []], libraries: lib, pools: [''] });
    expect(() => short.activate(0, 'Test Rod', 0)).toThrow();
  });
  it('differently named lands count once each', () => {
    const t = playTable({ battlefield: [[placed(rod('the number of differently named lands you control'), {}), ...plains(3)], []], libraries: lib, pools: [''] });
    // Three Plains: one name, so {4} is left and three lands do not pay it.
    expect(() => t.activate(0, 'Test Rod', 0)).toThrow();
    const more = playTable({ battlefield: [[placed(rod('the number of differently named lands you control'), {}), ...plains(2), placed(basic('Forest'), {})], []], libraries: lib, pools: [''] });
    more.activate(0, 'Test Rod', 0);
    expect(more.hand(0)).toHaveLength(1);
  });
});

describe('amounts', () => {
  const quest = (text: string, type = 'Sorcery') => readCard('Test Quest', type, '{0}', text);
  it.each<[string, number]>([
    ['~ deals X damage to each opponent, where X is 1 plus the number of cards named ~ in your graveyard.', 2],
    ['~ deals X damage to each opponent, where X is 1 plus the number of cards named ~ in all graveyards.', 3],
    ['~ deals 1 damage to each opponent for each card named ~ in all graveyards.', 2],
  ])('%s', (text, n) => {
    const card = quest(text);
    const t = playTable({ hands: [[card], []], graveyards: [[card, creature('Test Ox', '{1}', 1, 1)], [card]] });
    const life = t.life(1);
    const mine = t.hand(0)[0] as string;
    t.d.act(0, { t: 'cast', obj: mine } as never);
    t.settle();
    expect(t.life(1)).toBe(life - n);
  });
  it('permanents sacrificed this turn', () => {
    const altar = readCard('Test Altar', 'Artifact', '{1}', 'Sacrifice a creature: You gain 1 life.\n{0}: Test Altar deals X damage to each opponent, where X is the number of permanents you\'ve sacrificed this turn.');
    const t = playTable({ battlefield: [[placed(altar, {}), placed(creature('Test Ox', '{1}', 1, 1), {}), placed(creature('Test Yak', '{1}', 1, 1), {})], []] });
    const life = t.life(1);
    t.activate(0, 'Test Altar', 0);
    t.activate(0, 'Test Altar', 0);
    t.activate(0, 'Test Altar', 1);
    expect(t.life(1)).toBe(life - 2);
  });
  it('as the spell was cast, whatever became of them since', () => {
    const wave = readCard('Test Wave', 'Instant', '{0}', 'Test Wave deals X damage to each opponent, where X is the number of creatures you control as you cast Test Wave.');
    const kill = readCard('Test Kill', 'Instant', '{0}', 'Destroy target creature.');
    const t = playTable({ hands: [[wave], [kill]], battlefield: [[placed(creature('Test Ox', '{1}', 1, 1), {}), placed(creature('Test Yak', '{1}', 1, 1), {})], []] });
    const life = t.life(1);
    t.put(0, 'Test Wave');
    t.d.pass(0);
    t.cast(1, 'Test Kill', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: t.sc.id('Test Ox') }]] } : undefined));
    expect([t.sc.find('Test Ox').zone, t.life(1)]).toStrictEqual(['graveyard', life - 2]);
  });
});

describe('in words, and what is not read', () => {
  it.each([
    ['Instant', 'Counter target spell unless its controller pays {X}, where X is its mana value.'],
    ['Instant', 'Counter target spell unless its controller pays {X}, where X is your devotion to blue.'],
    ['Artifact', '{5}: Draw a card. This ability costs {X} less to activate, where X is the greatest power among creatures you control.'],
    ['Artifact', '{5}: Draw a card. This ability costs {X} less to activate, where X is the number of differently named lands you control.'],
    ['Sorcery', 'Draw X cards, where X is the greatest mana value of a commander you own on the battlefield or in the command zone.'],
  ])('%s: %s', (type, text) => {
    const read = (s: string) => written('Test Odd', type, '{1}', s).extra.map(({ span: _s, ...a }) => a);
    const said = written('Test Odd', type, '{1}', text).extra.map((a) => explainAbility(a)).join(' ');
    expect(read(said)).toStrictEqual(read(text));
  });
  it.each([
    ['Instant', 'Counter target spell unless its controller pays {X}, where X is the number of frobs around.'],
    ['Artifact', '{5}: Draw a card. This ability costs {X} less to activate.'],
    ['Artifact', '{5}: Draw a card. This ability costs {X} less to activate, where X is the number of frobs around.'],
    ['Sorcery', 'Draw X cards, where X is the number of cards named Frob in your graveyard as you cast ~.'],
  ])('left by hand: %s: %s', (type, text) => {
    const read = written('Test Odd', type, '{1}', text).extra;
    expect(read.length > 0 && read.every(isAutomatic)).toBe(false);
  });
});
