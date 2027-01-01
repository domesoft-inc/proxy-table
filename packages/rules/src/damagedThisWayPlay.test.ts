// What is said of whatever an instruction just dealt damage to: "If a Dinosaur is dealt damage this way, ...",
// "creatures dealt damage this way can't block this turn", "whenever a creature dealt damage this way dies this turn"
// (CR 120.3, 603.7, 608.2c, 615.6).
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { isAutomatic } from './effects/automatic.js';
import type { Seat } from './state.js';
import type { PlayTable } from './testing/play.js';
import { aimAt, countNamed, playTable, readCard, written } from './testing/play.js';
import { creature } from './testing/scenario.js';
import { explainAbility } from './text/explain.js';

const rite = (text: string) => readCard('Test Rite', 'Sorcery', '{0}', text);
const calm = readCard('Test Calm', 'Instant', '{0}', 'Prevent all damage that would be dealt to target creature this turn.');
const lizard = written('Test Lizard', 'Creature — Lizard', '{1}', '', { pt: '2/5' });
const table = (text: string): PlayTable => playTable({ hands: [[rite(text), calm], []], battlefield: [[creature('Own Elk', '{1}', 3, 3)], [lizard, creature('Test Elk', '{1}', 3, 3), creature('Small Elk', '{1}', 1, 1)]] });
const cast = (text: string, ...at: (string | Seat)[]): PlayTable => {
  const t = table(text);
  t.cast(0, 'Test Rite', at.length > 0 ? aimAt(at) : undefined);
  return t;
};

const power = (t: PlayTable, name: string) => chars(t.sc.state, t.sc.lib, t.sc.id(name)).power;
const lives = (t: PlayTable) => [t.life(0), t.life(1)];

describe('"If a ... is dealt damage this way" (CR 120.3)', () => {
  const PUMP = 'Test Rite deals 1 damage to any target. If a Lizard is dealt damage this way, it gets +5/+0 until end of turn.';
  it('"it" is the one damaged, when it is such a permanent', () => {
    const t = cast(PUMP, 'Test Lizard');
    expect([power(t, 'Test Lizard'), power(t, 'Test Elk')]).toStrictEqual([7, 3]);
  });
  it('nothing for another creature, or for a player', () => {
    expect(power(cast(PUMP, 'Test Elk'), 'Test Elk')).toBe(3);
    expect(power(cast(PUMP, 1), 'Test Lizard')).toBe(2);
  });
  it('nothing when the damage was prevented (CR 615.6)', () => {
    const t = table(PUMP);
    t.cast(0, 'Test Calm', aimAt(['Test Lizard']));
    t.cast(0, 'Test Rite', aimAt(['Test Lizard']));
    expect(power(t, 'Test Lizard')).toBe(2);
  });
  it('a player', () => {
    const text = 'Test Rite deals 1 damage to any target. If a player is dealt damage this way, you gain 3 life.';
    expect(lives(cast(text, 1))).toStrictEqual([43, 39]);
    expect(lives(cast(text, 'Test Elk'))).toStrictEqual([40, 40]);
  });
});

describe('those dealt damage this way', () => {
  const rules = (t: PlayTable, rule: string) => t.sc.state.ruleEffects.filter((e) => e.rule === rule).flatMap((e) => t.names(e.objs)).sort();
  it("can't block this turn: only what was really damaged", () => {
    const t = table("Test Rite deals 1 damage to each creature target player controls. Creatures dealt damage this way can't block this turn.");
    t.cast(0, 'Test Calm', aimAt(['Test Elk']));
    t.cast(0, 'Test Rite', aimAt([1]));
    expect(rules(t, 'cantBlock')).toStrictEqual(['(gone)', 'Test Lizard']);   // the Small Elk died
  });
  it('attack if able; are tapped', () => {
    expect(rules(cast('Test Rite deals 1 damage to target creature. Each creature dealt damage this way attacks this turn if able.', 'Test Elk'), 'mustAttack')).toStrictEqual(['Test Elk']);
    const t = cast('Test Rite deals 1 damage to target creature. Tap each creature dealt damage this way.', 'Test Elk');
    expect([t.sc.find('Test Elk').status.tapped, t.sc.find('Test Lizard').status.tapped]).toStrictEqual([true, false]);
  });
  it('make a delayed trigger that fires for each of them that dies this turn, and only for yours when that is said', () => {
    const TOKEN = 'dies this turn, create a 1/1 red Imp creature token.';
    expect(countNamed(cast('Test Rite deals 4 damage to each creature. Whenever a creature dealt damage this way ' + TOKEN), 'Imp')).toBe(3);
    expect(countNamed(cast('Test Rite deals 4 damage to each creature. Whenever a creature you control dealt damage this way ' + TOKEN), 'Imp')).toBe(1);
  });
});

describe('in words, and what is not read', () => {
  it.each([
    ['Test Rite deals 2 damage to target creature. If a Lizard is dealt damage this way, destroy it.', '~ deals 2 damage to target creature. If a Lizard was dealt damage this way, destroy it.'],
    ['Test Rite deals 2 damage to each creature. Whenever a creature you control dealt damage this way dies this turn, draw a card.', '~ deals 2 damage to each creature. If a creature you control dealt damage this way dies this turn, draw a card.'],
  ])('%s', (text, words) => expect(explainAbility(rite(text).extra[0]!)).toBe(words));
  it.each([
    'Test Rite deals 2 damage to each creature. If a Lizard is dealt damage this way, destroy it.',   // which one "it" is
    "Creatures dealt damage this way can't block this turn.",                                          // no damage
    'Test Rite deals 2 damage to each creature. Test Rite deals 1 damage to each player. If a creature is dealt damage this way, draw a card.',
  ])('not automatic: %s', (text) => expect(written('Test Rite', 'Sorcery', '{0}', text).extra.every(isAutomatic)).toBe(false));
});
