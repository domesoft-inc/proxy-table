// One card by where it lies (the bottom of a library, the top creature card of a graveyard), and qualities of creatures in a fight.
import { describe, expect, it } from 'vitest';
import { charsOnBoard } from './rules.js';
import { aimAt, playedWhole, readCard } from './testing/play.js';
import { advance } from './testing/advance.js';

const spell = (text: string) => readCard('Test Word', 'Instant', '{0}', text);
const body = (name: string, text = '', pt = '2/2') => readCard(name, 'Creature — Bear', '{0}', text, pt);
const cub = body('Cub'), mole = body('Mole'), elk = body('Elk'), ox = body('Ox');
const word = readCard('Old Word', 'Sorcery', '{0}', 'Draw a card.');

describe('the words', () => {
  it.each([
    'Exile target creature that\'s blocking a creature you control.',
    'Gain control of target nonartifact, nonblack creature that attacked you this turn.',
    'Target creature you control that\'s attacking alone gets +1/+0 until end of turn.',
    'Target spell or permanent becomes the color of your choice until end of turn.',
    'Target creature gets +1/+1 until end of turn. That creature can block up to two additional creatures this turn.',
    'Put a +1/+1 counter on each creature that entered the battlefield under your control this turn.',
    'Destroy all enchantments of the color of your choice.',
    'Return all Auras attached to target permanent you own to their owners\' hands.',
    'Destroy all Equipment attached to target creature.',
    'Each player shuffles their hand and all permanents they own into their library.',
    'Target permanent you control gains protection from instant spells and from sorcery spells until end of turn.',
    'Exile any number of target cards from graveyards. You gain life equal to their total mana value.',
    'Each opponent exiles half the cards in their library, rounded up.',
    'Target player puts the bottom card of their library into their graveyard.',
  ])('%s', (text) => expect(() => spell(text)).not.toThrow());
});

describe('one card by where it lies (CR 401.1, 404.2)', () => {
  const after = (text: string, graveyard: ReturnType<typeof spell>[], library: ReturnType<typeof spell>[]) => {
    const t = playedWhole({ hands: [[spell(text)], []], graveyards: [graveyard, []], libraries: [library, []] });
    t.cast(0, 'Test Word');
    return { hand: t.names(t.hand(0)), yard: t.names(t.sc.state.zones.graveyard[0] ?? []), library: t.names(t.sc.state.zones.library[0] ?? []) };
  };
  it('the bottom card of the library goes into the graveyard', () => {
    const under = after('Put the bottom card of your library into your graveyard.', [], [cub, mole, elk]);
    const over = after('Mill a card.', [], [cub, mole, elk]);
    expect([under.library.length, under.yard.includes(over.yard[0] as string)]).toStrictEqual([2, false]);
  });
  it('the top creature card is the last creature put there', () => {
    const r = after('Return the top creature card of your graveyard to your hand.', [cub, ox, word], []);
    expect([r.hand, r.yard]).toStrictEqual([['Ox'], ['Cub', 'Old Word', 'Test Word']]);
  });
  it('the top card goes under the library', () => {
    const r = after('Put the top card of your graveyard on the bottom of your library.', [cub, ox], [mole]);
    expect(r.library).toStrictEqual(['Ox', 'Mole']);
  });
});

it('keeps two cards of the hand and discards the others', () => {
  const t = playedWhole({ hands: [[spell('Choose two cards in your hand and discard the rest.'), cub, mole, elk, ox], []] });
  t.cast(0, 'Test Word');
  expect([t.hand(0).length, t.sc.state.zones.graveyard[0]?.length]).toStrictEqual([2, 3]);
});
it('takes the power the target has as it is done', () => {
  const t = playedWhole({ battlefield: [[body('Mimic', '{0}: This creature\'s base power becomes equal to target creature\'s power.', '1/3')], [body('Giant', '', '5/5')]] });
  t.activate(0, 'Mimic', 0, aimAt(['Giant']));
  const c = charsOnBoard(t.sc.state, t.sc.lib, t.sc.find('Mimic').id);
  expect([c.power, c.toughness]).toStrictEqual([5, 3]);
});
it('a creature is sacrificed by who controls it', () => {
  const t = playedWhole({ battlefield: [[body('Goat', '{0}: This creature\'s controller sacrifices it and draws a card.')], []], libraries: [[cub, mole], []] });
  t.activate(0, 'Goat', 0);
  expect([t.sc.state.zones.graveyard[0]?.length, t.hand(0).length]).toStrictEqual([1, 1]);
});

it('an effect that says no end stays (CR 611.2a)', () => {
  const t = playedWhole({ battlefield: [[body('Drake', '{0}: This creature gets +2/+0 and gains flying.')], []], libraries: [[cub], [cub]] });
  t.activate(0, 'Drake', 0);
  advance(t, (g) => g.turn.active === 1);
  const c = charsOnBoard(t.sc.state, t.sc.lib, t.sc.find('Drake').id);
  expect([c.power, c.abilities.some((a) => a.ir.kind === 'keyword' && a.ir.kw === 'flying')]).toStrictEqual([4, true]);
});
it('two go back on top in the order chosen, the rest into the graveyard (CR 401.4)', () => {
  const t = playedWhole({ hands: [[spell('Look at the top three cards of your library, then put up to two of them back on top of your library in any order and the rest into your graveyard.')], []], libraries: [[ox, cub, mole, elk], []] });
  t.cast(0, 'Test Word', (p) => { const from = p.body.k === 'chooseObjects' ? p.body.from : []; return p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: ['Cub', 'Ox'].map((n) => from.find((id) => t.names([id])[0] === n)!) } : undefined; });
  expect([t.names(t.sc.state.zones.library[0] ?? []), t.names(t.sc.state.zones.graveyard[0] ?? [])]).toStrictEqual([['Elk', 'Ox', 'Cub'], ['Mole', 'Test Word']]);
});
it('a creature watched for the turn, and one turned up only where it is face down', () => {
  expect(() => spell('Target creature gets +2/+2 until end of turn. When that creature becomes blocked this turn, draw a card.')).not.toThrow();
  const t = playedWhole({ hands: [[spell('Choose target creature you control. Turn it face up if it\'s face down. Then it deals damage equal to its power to each other creature.')], []], battlefield: [[body('Giant', '', '5/5')], [cub]] });
  t.cast(0, 'Test Word', aimAt(['Giant']));
  expect(t.names(t.sc.state.zones.battlefield)).toStrictEqual(['Giant']);
});

it('a spell becomes the color chosen, and so is the permanent it becomes (CR 105.3, 400.7a)', () => {
  const t = playedWhole({ hands: [[body('Bison'), spell('Target spell becomes the color of your choice.')], []] });
  t.put(0, 'Bison');
  t.put(0, 'Test Word', aimAt(['Bison']));
  t.settle((p) => (p.body.k === 'chooseColor' ? { k: 'chooseColor', color: 'U' } : undefined));
  expect(charsOnBoard(t.sc.state, t.sc.lib, t.sc.find('Bison').id).colors).toStrictEqual(['U']);
});
