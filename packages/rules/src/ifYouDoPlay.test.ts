// "You may discard a card. If you do, ..." and "you may sacrifice ... If you do, ...", read from
// invented card text and played through engine.apply: what follows "if you do" happens only when
// the thing was really done (CR 118.12, 608.2c), and "it" after "<this creature> deals damage to
// <players> and ..." is the creature the sentence is about.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { both, pick, playTable, readings, say, written, countersOf } from './testing/play.js';
import { basic } from './testing/scenario.js';

const zealot = () => written('Test Zealot', 'Creature — Soldier', '{1}', 'When this creature enters, you may discard a card. If you do, this creature deals 2 damage to each opponent and put a +1/+1 counter on it.', { pt: '5/3' });
const butcher = () => written('Test Butcher', 'Creature — Soldier', '{1}', 'When this creature enters, you may sacrifice an artifact. If you do, draw two cards.', { pt: '2/2' });
const trinket = () => written('Test Trinket', 'Artifact', '{1}', '');

describe('"you may discard a card. If you do, ..." (CR 118.12, 608.2c)', () => {
  it('is understood', () => {
    expect(readings(zealot())).toStrictEqual(['understood']);
    expect(readings(butcher())).toStrictEqual(['understood']);
  });

  it('with a card to discard: the card is discarded, the damage is dealt, and the counter goes on the creature itself', () => {
    const t = playTable({ players: 2, hands: [[zealot(), basic('Forest', 'Spare')], []] });
    t.cast(0, 'Test Zealot', both(say(true), pick('Spare')));
    expect(t.hand(0).length).toBe(0);
    expect(t.life(1)).toBe(38);
    expect(countersOf(t, 'Test Zealot')).toBe(1);
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Test Zealot')).power).toBe(6);
    // Nothing was put on the discarded card.
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Spare')).counters).toStrictEqual({});
  });

  it('with an empty hand nothing is discarded, so nothing that follows "if you do" happens', () => {
    const t = playTable({ players: 2, hands: [[zealot()], []] });
    t.cast(0, 'Test Zealot', say(true));
    expect(t.life(1)).toBe(40);
    expect(countersOf(t, 'Test Zealot')).toBe(0);
  });

  it('saying no does nothing', () => {
    const t = playTable({ players: 2, hands: [[zealot(), basic('Forest', 'Spare')], []] });
    t.cast(0, 'Test Zealot', say(false));
    expect(t.hand(0).length).toBe(1);
    expect(t.life(1)).toBe(40);
  });
});

describe('"you may sacrifice an artifact. If you do, ..." (CR 118.12, 608.2c)', () => {
  const library = () => [basic('Forest', 'Top 1'), basic('Forest', 'Top 2'), basic('Forest', 'Top 3')];

  it('with an artifact: it is sacrificed and the rest happens', () => {
    const t = playTable({ players: 2, hands: [[butcher()], []], battlefield: [[trinket()], []], libraries: [library(), []] });
    t.cast(0, 'Test Butcher', say(true));
    expect(t.sc.all('Test Trinket').filter((o) => o.zone === 'battlefield').length).toBe(0);
    expect(t.hand(0).length).toBe(2);
  });

  it('with nothing to sacrifice the rest does not happen', () => {
    const t = playTable({ players: 2, hands: [[butcher()], []], libraries: [library(), []] });
    t.cast(0, 'Test Butcher', say(true));
    expect(t.hand(0).length).toBe(0);
  });
});
