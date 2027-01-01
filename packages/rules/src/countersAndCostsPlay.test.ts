// Counters and cards as a cost (CR 118), moved counters (CR 122.5), blight (CR 701.68), "creatures target
// player controls", and creatures that attack as though they had no defender (CR 702.3b), with invented cards.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { attackOptions } from './combat.js';
import { canPay } from './costs.js';
import { aimAt, both, countersOf, pick, playTable, readCard, readings, written, type Chooser } from './testing/play.js';
import { basic, placed } from './testing/scenario.js';

const beast = (name: string, text = '', pt = '3/3') => readCard(name, 'Creature — Beast', '{1}', text, pt);
const read = (text: string, type = 'Creature — Test') => readings(written('Test Reader', type, '{1}', text, { pt: '1/1' }));
const kind = (type: string): Chooser => (p) => (p.body.k === 'chooseType' ? { k: 'chooseType', type } : undefined);

describe('a counter or milled cards as the cost', () => {
  it('"Put a -1/-1 counter on this creature:" puts it on as it is paid', () => {
    const t = playTable({ battlefield: [[beast('Test Weaver', 'Put a -1/-1 counter on this creature: You gain 2 life.')], []] });
    t.activate(0, 'Test Weaver', 0);
    expect([countersOf(t, 'Test Weaver', '-1/-1'), t.life(0)]).toStrictEqual([1, 42]);
  });
  it('a mana ability may cost one, once each turn when it says so', () => {
    const t = playTable({ battlefield: [[beast('Test Rootwall', 'Put a -0/-1 counter on this creature: Add {G}. Activate only once each turn.', '0/5')], []], hands: [[readCard('Test Bud', 'Creature — Plant', '{G}', '', '1/1')], []], pools: ['', ''] });
    t.cast(0, 'Test Bud');
    const d = chars(t.sc.state, t.sc.lib, t.sc.id('Test Rootwall'));
    expect([t.sc.find('Test Bud').zone, countersOf(t, 'Test Rootwall', '-0/-1'), d.power, d.toughness]).toStrictEqual(['battlefield', 1, 0, 4]);
  });
  it('"Mill a card" takes the top card, and cannot be paid with an empty library (CR 118.3)', () => {
    const miller = beast('Test Miller', '{T}, Mill a card: You gain 1 life.');
    const t = playTable({ battlefield: [[miller], []], libraries: [[basic('Forest', 'Top Card'), basic('Forest', 'Under Card')], []] });
    t.activate(0, 'Test Miller', 0);
    expect([t.sc.find('Top Card').zone, t.sc.find('Under Card').zone, t.life(0)]).toStrictEqual(['graveyard', 'library', 41]);
    const none = playTable({ battlefield: [[miller], []] });
    expect([t, none].map((x) => canPay(x.sc.state, x.sc.lib, 0, { parts: [{ k: 'mill', n: 1 }] }, null))).toStrictEqual([true, false]);
  });
});

describe('as though it did not have defender (CR 702.3b)', () => {
  const may = (t: ReturnType<typeof playTable>) => attackOptions(t.sc.state, t.sc.lib).map((o) => chars(t.sc.state, t.sc.lib, o.id).name).sort();
  it('for a turn, only the creatures the effect found; and for as long as a permanent says so', () => {
    const opener = beast('Test Opener', "{T}: Target creature with defender can attack this turn as though it didn't have defender.");
    const t = playTable({ battlefield: [[placed(opener, { sick: false }), beast('Test Wall', 'Defender'), beast('Second Wall', 'Defender')], []] });
    expect(may(t)).toStrictEqual(['Test Opener']);
    t.activate(0, 'Test Opener', 0, aimAt(['Test Wall']));
    expect(may(t)).toStrictEqual(['Test Wall']);
    const always = playTable({ battlefield: [[beast('Test Banner', "Creatures you control with defender can attack as though they didn't have defender."), beast('Test Wall', 'Defender')], []] });
    expect(may(always)).toStrictEqual(['Test Banner', 'Test Wall']);
  });
});

describe('counters moved and put (CR 122.5, 701.68)', () => {
  const mover = beast('Test Mover', '{T}: Move a counter from target creature onto a second target creature.');
  it('one counter goes over, of the kind picked; nothing moves from a creature without one', () => {
    const table = (counters: Record<string, number>) => playTable({ battlefield: [[mover, placed(beast('Test Ox'), { counters }), beast('Test Elk')], []] });
    const t = table({ '+1/+1': 2, charge: 1 });
    t.activate(0, 'Test Mover', 0, both(aimAt(['Test Ox'], ['Test Elk']), kind('charge')));
    expect(['Test Ox', 'Test Elk'].map((n) => [countersOf(t, n, '+1/+1'), countersOf(t, n, 'charge')])).toStrictEqual([[2, 0], [0, 1]]);
    const bare = table({});
    bare.activate(0, 'Test Mover', 0, aimAt(['Test Ox'], ['Test Elk']));
    expect(countersOf(bare, 'Test Elk', '+1/+1')).toBe(0);
  });
  it('"a second target" is another than the first, and may be the permanent itself', () => {
    const t = playTable({ battlefield: [[mover, placed(beast('Test Elk'), { counters: { charge: 1 } })], []] });
    t.activate(0, 'Test Mover', 0, aimAt(['Test Elk'], ['Test Mover']));
    expect(countersOf(t, 'Test Mover', 'charge')).toBe(1);
  });
  it('"blight 1" and "put a counter on a creature you control": the player picks which', () => {
    const t = playTable({ battlefield: [[beast('Test Ox'), beast('Test Elk')], [beast('Their Ox')]], hands: [[beast('Test Blighter', 'When this creature enters, blight 2.'), beast('Test Guard', 'When this creature enters, put a shield counter on a creature you control.')], []] });
    t.cast(0, 'Test Blighter', pick('Test Elk'));
    t.cast(0, 'Test Guard', pick('Test Ox'));
    expect([countersOf(t, 'Test Elk', '-1/-1'), countersOf(t, 'Test Ox', 'shield'), countersOf(t, 'Their Ox', '-1/-1')]).toStrictEqual([2, 1, 0]);
  });
  it('three targets, one, two and three counters', () => {
    const woe = readCard('Test Woe', 'Sorcery', '{B}', 'Put a -1/-1 counter on target creature, two -1/-1 counters on another target creature, and three -1/-1 counters on a third target creature.');
    const t = playTable({ battlefield: [[beast('A', '', '5/5'), beast('B', '', '5/5'), beast('C', '', '5/5')], []], hands: [[woe], []] });
    t.cast(0, 'Test Woe', aimAt(['A'], ['B'], ['C']));
    expect(['A', 'B', 'C'].map((n) => countersOf(t, n, '-1/-1'))).toStrictEqual([1, 2, 3]);
  });
  it('"creatures target player controls" are those that player controls, not the others', () => {
    const cheer = readCard('Test Cheer', 'Sorcery', '{G}', 'Put a +1/+1 counter on each creature target player controls.');
    const t = playTable({ battlefield: [[beast('Test Ox')], [beast('Their Ox'), beast('Their Elk')]], hands: [[cheer], []] });
    t.cast(0, 'Test Cheer', aimAt([1]));
    expect(['Test Ox', 'Their Ox', 'Their Elk'].map((n) => countersOf(t, n, '+1/+1'))).toStrictEqual([0, 1, 1]);
  });
  it('near misses stay with the players', () => {
    for (const text of ['When this creature enters, put a shield counter on a creature an opponent controls.', 'Whenever this creature attacks, move a counter from each creature you control onto this creature.', "Target creature with defender can attack this turn as though it didn't have reach.", 'Put a -1/-1 counter on a creature an opponent controls: Draw a card.']) {
      expect(read(text), text).not.toStrictEqual(['understood']);
    }
  });
});
