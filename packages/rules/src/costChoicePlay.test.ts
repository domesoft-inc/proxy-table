// Additional costs of a spell (CR 118.8, 601.2b, 601.2f): one of three, half of what the caster has, and blight X.
import { describe, expect, it } from 'vitest';
import { compileText } from './text/compile.js';
import { explainAbility } from './text/explain.js';
import type { Chooser, PlayTable } from './testing/play.js';
import { both, countersOf, pick, playedWhole, readCard } from './testing/play.js';

const being = (name: string, pt = '2/2') => readCard('Test ' + name, 'Creature — Ox', '{1}', '', pt);
const land = (name: string) => readCard('Test ' + name, 'Land', '', '');
const relic = readCard('Test Relic', 'Artifact', '{1}', '');
const three = readCard('Test Toll', 'Sorcery', '{1}', 'As an additional cost to cast this spell, sacrifice a creature, discard a card, or pay 4 life.\nYou gain 1 life.');
const way = (n: number): Chooser => (p) => (p.title === 'choosing which additional cost to pay' ? { k: 'modes', modes: [n] } : undefined);
const mana = (t: PlayTable): number => t.sc.state.players[0]!.pool.length;
const said = (text: string): string[] => compileText(text, { isSpell: true }).map(explainAbility);
const whole = (text: string): boolean => compileText(text, { isSpell: true }).every((a) => a.conf === 'understood');

describe('one of three costs', () => {
  it('is read, and not when one of them is not known', () => {
    expect(said('As an additional cost to cast this spell, sacrifice a creature, discard a card, or pay 4 life.')).toEqual(['As an additional cost to cast ~, sacrifice a creature or discard a card or pay 4 life.']);
    expect(whole('As an additional cost to cast this spell, sacrifice a creature, juggle a card, or pay 4 life.')).toBe(false);
  });
  it.each([[0, 41, 1, 1], [1, 41, 0, 2], [2, 37, 1, 1]])('way %i leaves %i life, %i cards in hand', (n, life, cards, yard) => {
    const t = playedWhole({ hands: [[three, relic], []], battlefield: [[being('Bull')], []] });
    t.cast(0, 'Test Toll', both(way(n), pick('Test Bull', 'Test Relic')));
    expect([t.life(0), t.hand(0).length]).toEqual([life, cards]);
    expect(t.sc.state.zones.graveyard[0]!.length).toBe(n === 2 ? yard : 2);
  });
  it('forage or mana: three cards of the graveyard, a Food, or {B}', () => {
    const feed = readCard('Test Feast', 'Sorcery', '{1}{B}', 'As an additional cost to cast this spell, forage or pay {B}. (To forage, exile three cards from your graveyard or sacrifice a Food.)\nYou gain 1 life.');
    const food = readCard('Test Pie', 'Artifact — Food', '{1}', '');
    for (const [n, cost, exiled, foods] of [[0, 2, 3, 1], [1, 2, 0, 0], [2, 3, 0, 1]] as const) {
      const t = playedWhole({ hands: [[feed], []], battlefield: [[food], []], graveyards: [[relic, relic, relic], []] });
      const was = mana(t);
      t.cast(0, 'Test Feast', way(n));
      expect([was - mana(t), t.sc.state.zones.exile.length, t.sc.state.zones.battlefield.length, t.life(0)]).toEqual([cost, exiled, foods, 41]);
    }
  });
});

describe('half the lands you control, rounded up', () => {
  const split = readCard('Test Split', 'Sorcery', '{G}', 'As an additional cost to cast this spell, sacrifice half the lands you control, rounded up.\nYou gain 1 life.');
  it.each([[0, 0], [1, 1], [4, 2], [5, 3]])('of %i lands, %i go; the opponent\'s are not counted', (n, gone) => {
    const mine = ['A', 'B', 'C', 'D', 'E'].slice(0, n).map(land);
    const t = playedWhole({ hands: [[split], []], battlefield: [[...mine, relic], [land('Far'), land('Off'), land('Away')]] });
    t.cast(0, 'Test Split', pick(...['Test A', 'Test B', 'Test C'].slice(0, gone)));
    expect(t.names(t.sc.state.zones.graveyard[0]!).filter((x) => x !== 'Test Split').length).toBe(gone);
    expect([t.sc.state.zones.battlefield.length, t.life(0)]).toEqual([n - gone + 4, 41]);
  });
  it('rounded down, and nothing but lands of a plain kind', () => {
    expect(said('As an additional cost to cast this spell, sacrifice half the lands you control, rounded down.')).toEqual(['As an additional cost to cast ~, sacrifice X lands, where X is half the number of lands you control, rounded down.']);
    expect(whole('As an additional cost to cast this spell, sacrifice half the lands an opponent controls, rounded up.')).toBe(false);
  });
});

describe('blight X, X no greater than the greatest toughness among your creatures', () => {
  const pyre = readCard('Test Pyre', 'Sorcery', '{R}', "As an additional cost to cast this spell, blight X. X can't be greater than the greatest toughness among creatures you control. (Put X -1/-1 counters on a creature you control.)\nTest Pyre deals X damage to each opponent and each creature they control.");
  it('asks X up to that, puts the counters on one creature and does X', () => {
    const t = playedWhole({ hands: [[pyre], []], battlefield: [[being('Wall', '0/5'), being('Bull', '3/3')], [being('Crab', '1/2'), being('Titan', '9/9')]] });
    t.cast(0, 'Test Pyre', both((p) => (p.body.k === 'x' ? { k: 'x', x: 3 } : undefined), pick('Test Wall')));
    expect(t.asked.flatMap((p) => (p.body.k === 'x' ? [p.body.max] : []))).toEqual([5]);
    expect([countersOf(t, 'Test Wall', '-1/-1'), countersOf(t, 'Test Bull', '-1/-1'), t.life(1), t.life(0)]).toEqual([3, 0, 37, 40]);
    expect(t.names(t.sc.state.zones.graveyard[1]!)).toEqual(['Test Crab']);
    expect(t.sc.find('Test Titan').damage).toBe(3);
  });
});
