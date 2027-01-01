// Life totals exchanged, with each other or with a toughness (CR 701.12c, 701.12g): a gain or loss of
// the difference, all of it or nothing (CR 701.12a, 119.7, 119.8).
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import type { CardSpec } from './testing/scenario.js';
import type { PlayTable } from './testing/play.js';
import { playTable, readCard, readings, written } from './testing/play.js';

const tree = (text = "{T}: Exchange your life total with ~'s toughness."): CardSpec => readCard('Test Oak', 'Creature — Plant', '{3}{G}', text, '0/13');
const relic = (text: string): CardSpec => readCard('Test Relic', 'Enchantment', '{2}', text);
const pt = (t: PlayTable): unknown[] => { const d = chars(t.sc.state, t.sc.lib, t.sc.id('Test Oak')); return [d.power, d.toughness]; };
const lives = (t: PlayTable, ...n: number[]): PlayTable => { n.forEach((life, seat) => { const p = t.sc.state.players[seat]; if (p) p.life = life; }); return t; };

describe('a life total and a toughness', () => {
  it('each becomes what the other was; the loss is a loss of life', () => {
    const t = lives(playTable({ battlefield: [[tree(), relic('Whenever you lose life, create a Treasure token.')], []] }), 40, 40);
    t.activate(0, 'Test Oak', 0);
    expect([t.life(0), pt(t)]).toStrictEqual([13, [0, 40]]);
    expect(t.sc.state.zones.battlefield).toHaveLength(3);
  });
  it('a counter still adds to the new base toughness (CR 613.4b, 613.4c)', () => {
    const t = lives(playTable({ battlefield: [[tree()], []] }), 5, 40);
    t.sc.find('Test Oak').counters['+1/+1'] = 2;
    t.activate(0, 'Test Oak', 0);
    expect([t.life(0), pt(t)]).toStrictEqual([15, [2, 7]]);
  });
  it('a gain is changed by what changes gains (CR 701.12c)', () => {
    const t = lives(playTable({ battlefield: [[tree(), relic('If you would gain life, you gain that much life plus 1 instead.')], []] }), 5, 40);
    t.activate(0, 'Test Oak', 0);
    expect([t.life(0), pt(t)]).toStrictEqual([14, [0, 5]]);
  });
  it('nothing at all when the player cannot gain life, but a loss still goes', () => {
    const lock = relic("Players can't gain life.");
    const up = lives(playTable({ battlefield: [[tree(), lock], []] }), 5, 40);
    up.activate(0, 'Test Oak', 0);
    expect([up.life(0), pt(up)]).toStrictEqual([5, [0, 13]]);
    const down = lives(playTable({ battlefield: [[tree(), lock], []] }), 20, 40);
    down.activate(0, 'Test Oak', 0);
    expect([down.life(0), pt(down)]).toStrictEqual([13, [0, 20]]);
  });
  it('an opponent\'s life total', () => {
    const t = lives(playTable({ battlefield: [[tree("{T}: Exchange target opponent's life total with ~'s toughness.")], []] }), 5, 33);
    t.activate(0, 'Test Oak', 0);
    expect([t.life(0), t.life(1), pt(t)]).toStrictEqual([5, 13, [0, 33]]);
  });
  it('the creature gone as it resolves: nothing', () => {
    const t = lives(playTable({ battlefield: [[tree()], []], hands: [[], [readCard('Test Bolt', 'Instant', '{R}', 'Destroy target creature.')]] }), 40, 40);
    t.d.act(0, { t: 'activate', obj: t.sc.id('Test Oak'), ability: 0 });
    t.d.pass(0);
    t.cast(1, 'Test Bolt');
    t.settle();
    expect([t.life(0), t.sc.find('Test Oak').zone]).toStrictEqual([40, 'graveyard']);
  });
});

describe('two life totals', () => {
  it('are exchanged, and are not when one of the two cannot change that way', () => {
    const swap = readCard('Test Swap', 'Sorcery', '{1}', 'Exchange life totals with target opponent.');
    const t = lives(playTable({ hands: [[swap], []] }), 7, 31);
    t.cast(0, 'Test Swap');
    expect([t.life(0), t.life(1)]).toStrictEqual([31, 7]);
    const locked = lives(playTable({ hands: [[swap], []], battlefield: [[], [relic("You can't gain life.")]] }), 31, 7);
    locked.cast(0, 'Test Swap');
    expect([locked.life(0), locked.life(1)]).toStrictEqual([31, 7]);
  });
  it('what is close and means something else is not read', () => {
    for (const s of ['Two target players exchange life totals.', 'Exchange life totals with each opponent.', "Exchange your life total with target creature's toughness."]) {
      expect(readings(written('Test Odd', 'Sorcery', '{W}', s)), s).toContain('none');
    }
  });
});
