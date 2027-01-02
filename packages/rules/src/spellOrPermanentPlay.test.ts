// "Target spell or nonland permanent an opponent controls": who controls it is asked of both (the owners' ruling; CR 109.4, 115.2, 405.4).
// A spell returned to a hand leaves the stack and does not resolve (CR 112.1, 608.1), and goes to its owner's hand (CR 400.3).
import { describe, expect, it } from 'vitest';
import { aimAt, both, pick, playedWhole, readCard, say, written } from './testing/play.js';
import { basic, creature } from './testing/scenario.js';

const TEXT = "Return target spell or nonland permanent an opponent controls to its owner's hand.";
const conf = (text: string): string[] => written('Test Wave', 'Instant', '{0}', text).extra.map((a) => a.conf);
const gain = (name: string, cost = '{1}') => readCard(name, 'Instant', cost, 'You gain 5 life.');
/** Seat 1 casts a spell, seat 0 answers it with the card; offered: the names of what may be chosen. */
const table = (text = TEXT, more: Parameters<typeof playedWhole>[0] = {}) => {
  const t = playedWhole({ hands: [[readCard('Test Wave', 'Instant', '{0}', text), gain('My Gain'), readCard('Test Spark', 'Instant', '{2}', 'You gain 20 life.')], [gain('Far Gain')]],
    battlefield: [[creature('My Ox', '{1}', 2, 2), basic('Forest', 'My Forest')], [creature('Far Ox', '{1}', 2, 2), basic('Forest', 'Far Forest')]], ...more });
  t.put(0, 'My Gain');
  t.d.pass(0);
  t.put(1, more.hands ? 'Far Tide' : 'Far Gain', (p) => (p.body.k === 'x' ? { k: 'x', x: 3 } : undefined));
  t.d.pass(1);
  return t;
};

describe('a spell or a permanent an opponent controls', () => {
  it('only theirs, and no land', () => {
    const t = table();
    t.d.act(0, { t: 'cast', obj: t.sc.id('Test Wave'), face: 'front' });
    const asked = t.sc.state.pending?.prompts[0]?.body;
    const offered = asked?.k === 'targets' ? t.names(asked.legal.flat().flatMap((x) => ('obj' in x ? [x.obj] : []))) : null;
    expect(offered?.sort()).toStrictEqual(['Far Gain', 'Far Ox']);
  });
  it('their spell goes back to their hand and does nothing; mine still resolves', () => {
    const t = table();
    t.cast(0, 'Test Wave', aimAt(['Far Gain']));
    expect([t.sc.find('Far Gain').zone, t.life(1), t.life(0), t.sc.find('My Gain').zone]).toStrictEqual(['hand', 40, 45, 'graveyard']);
  });
  it('their creature goes back, and their spell resolves', () => {
    const t = table();
    t.cast(0, 'Test Wave', aimAt(['Far Ox']));
    expect([t.sc.find('Far Ox').zone, t.life(1)]).toStrictEqual(['hand', 45]);
  });
  it.each(["Return target spell you control or creature an opponent controls to its owner's hand.", "Destroy target creature you control, artifact, or land an opponent controls."])('one with words of its own is not read: %s', (text) => { expect(conf(text)).toContain('none'); });
});

describe('a spell with equal or lesser mana value, for nothing', () => {
  const MORE = TEXT + ' You may cast an instant or sorcery spell with equal or lesser mana value from your hand without paying its mana cost.';
  it('one that costs no more', () => {
    const t = table(MORE);
    t.cast(0, 'Test Wave', both(aimAt(['Far Ox']), say(true)));
    expect([t.sc.find('Test Spark').zone, t.life(0)]).toStrictEqual(['hand', 45]);
  });
  it('the X a spell was cast with counts (CR 202.3e, 608.2h)', () => {
    const t = table(MORE, { hands: [[readCard('Test Wave', 'Instant', '{0}', MORE), gain('My Gain'), readCard('Test Spark', 'Instant', '{4}', 'You gain 20 life.'), readCard('Test Blaze', 'Instant', '{5}', 'You gain 9 life.')], [readCard('Far Tide', 'Instant', '{X}{U}', 'You gain X life.')]] });
    t.cast(0, 'Test Wave', both(aimAt(['Far Tide']), say(true), pick('Test Spark')));
    expect([t.sc.find('Far Tide').zone, t.sc.find('Test Spark').zone, t.sc.find('Test Blaze').zone, t.life(0), t.life(1)]).toStrictEqual(['hand', 'graveyard', 'hand', 65, 40]);
  });
});
