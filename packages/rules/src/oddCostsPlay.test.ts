// Costs in words of their own (one or more, ~ and any number of creatures, cards of a single graveyard, one of two kinds of card or
// counter, creatures with total power 10), what makes an ability cheaper by colored mana, protection from opponents, and landwalk lost.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import type { Chooser } from './testing/play.js';
import { aimAt, both, countersOf, countNamed, pick, playedWhole, readCard, readings, written } from './testing/play.js';
import { creature } from './testing/scenario.js';

const ant = creature('Test Ant', '{G}', 1, 1);
const bee = creature('Test Bee', '{G}', 2, 2);
const giant = creature('Test Giant', '{7}', 9, 9);
const ring = readCard('Test Ring', 'Artifact', '{1}', '{T}: Add {C}.');
const relic = (text: string) => readCard('Test Relic', 'Artifact', '{1}', text);
const x = (n: number): Chooser => (p) => (p.body.k === 'x' ? { k: 'x', x: n } : undefined);

const TEXTS = [
  '{T}, Sacrifice one or more artifacts: Choose a color. Target player adds three mana of the chosen color for each artifact sacrificed this way. (Activate only as an instant.)',
  '{T}, Sacrifice Test Relic and any number of other non-Eldrazi creatures: Create a 3/2 colorless Eldrazi Horror creature token for each creature sacrificed this way.',
  '{G}, Remove one or more +1/+1 counters from among creatures you control: Create an X/X green Ooze creature token, where X is the number of +1/+1 counters removed this way.',
  '{1}, Exile two creature cards from a single graveyard: Create a 1/1 green Saproling creature token.',
  '{1}, Remove a +1/+1 counter or a charge counter from a permanent you control: Test Relic deals 2 damage to any target.',
  '{1}, Discard a Mountain card or a red card: Draw a card.',
  'Tap any number of untapped creatures you control other than Test Relic with total power 10 or greater: You gain 5 life.',
  '{2}{U}: You gain 1 life. This ability costs {1}{U} less to activate if you control a Zombie.',
  '{4}{B}: You gain 1 life. This ability costs {4}{B} less to activate if you control a Zombie. Activate only once each turn.',
  'Target creature gains protection from each of your opponents until end of turn.',
  '{1}: Test Relic becomes a Kithkin Avatar with base power and toughness 7/8 and protection from each of your opponents.',
  '{T}: Target creature loses all landwalk abilities until end of turn.',
] as const;

describe('read', () => {
  it.each(TEXTS)('%s', (text) => expect(readings(text.startsWith('Target') ? written('Test Spell', 'Instant', '{W}', text) : written('Test Relic', 'Artifact Creature', '{1}', text, { pt: '1/1' })).every((c) => c === 'understood')).toBe(true));
});

describe('costs', () => {
  it('one or more artifacts, never none', () => {
    const t = playedWhole({ battlefield: [[relic(TEXTS[0]), ring, ring], []], pools: ['', ''] });
    t.activate(0, 'Test Relic', 0, both(x(2), aimAt([0])));
    expect([countNamed(t, 'Test Ring') + countNamed(t, 'Test Relic'), t.sc.state.players[0]!.pool.length]).toStrictEqual([1, 6]);
  });
  it('itself and as many more as are named', () => {
    const t = playedWhole({ battlefield: [[readCard('Test Relic', 'Creature — Test', '{1}', TEXTS[1], '1/1'), ant, bee, giant], []] });
    t.activate(0, 'Test Relic', 0, both(x(2), pick('Test Ant', 'Test Bee')));
    expect([countNamed(t, 'Test Relic') + countNamed(t, 'Test Ant') + countNamed(t, 'Test Bee'), countNamed(t, 'Eldrazi Horror'), countNamed(t, 'Test Giant')]).toStrictEqual([0, 3, 1]);
  });
  it("two cards of anybody's graveyard, both of the same one", () => {
    const yards = (mine: number, theirs: number) => playedWhole({ battlefield: [[relic(TEXTS[3])], []], graveyards: [Array.from({ length: mine }, () => ant), Array.from({ length: theirs }, () => bee)] });
    const t = yards(1, 2);
    t.activate(0, 'Test Relic', 0);
    expect([countNamed(t, 'Saproling'), t.sc.state.zones.graveyard.map((z) => z.length)]).toStrictEqual([1, [1, 0]]);
    expect(() => yards(1, 1).activate(0, 'Test Relic', 0)).toThrow();
  });
  it('untapped creatures with enough power between them, and not itself', () => {
    const t = playedWhole({ battlefield: [[readCard('Test Relic', 'Creature — Test', '{1}', TEXTS[6], '9/9'), giant, ant], []] });
    t.activate(0, 'Test Relic', 0, pick('Test Giant', 'Test Ant'));
    expect([t.life(0), t.sc.find('Test Relic').status.tapped]).toStrictEqual([45, false]);
  });
  it('the mana of a color comes off too, while the condition holds', () => {
    const spent = (zombie: boolean): number => {
      const t = playedWhole({ battlefield: [[relic(TEXTS[7]), ...(zombie ? [readCard('Test Ghoul', 'Creature — Zombie', '{B}', '', '1/1')] : [])], []] });
      t.activate(0, 'Test Relic', 0);
      return 15 - t.sc.state.players[0]!.pool.length;
    };
    expect([spent(false), spent(true)]).toStrictEqual([3, 1]);
  });
});

describe('from opponents, and no landwalk', () => {
  it('a spell of an opponent cannot target it; one of its own side can', () => {
    const t = playedWhole({ battlefield: [[ant], []], hands: [[readCard('Test Spell', 'Instant', '{W}', TEXTS[9]), readCard('Test Growth', 'Instant', '{G}', 'Put a +1/+1 counter on target creature.')], [readCard('Test Bolt', 'Instant', '{R}', 'Test Bolt deals 3 damage to target creature.')]] });
    t.cast(0, 'Test Spell', aimAt(['Test Ant']));
    t.cast(0, 'Test Growth', aimAt(['Test Ant']));
    expect(countersOf(t, 'Test Ant')).toBe(1);
    t.d.pass(0);
    expect(() => t.cast(1, 'Test Bolt', aimAt(['Test Ant']))).toThrow();
  });
  it('a creature without its islandwalk', () => {
    const t = playedWhole({ battlefield: [[relic(TEXTS[11])], [readCard('Test Newt', 'Creature — Newt', '{U}', 'Flying, islandwalk', '1/1')]] });
    t.activate(0, 'Test Relic', 0, aimAt(['Test Newt']));
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Test Newt')).keywords).toStrictEqual(['flying']);
  });
});
