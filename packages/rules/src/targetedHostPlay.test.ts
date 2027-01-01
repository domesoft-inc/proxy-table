// "When enchanted creature becomes the target of a spell or ability" (CR 115.1), and the player who controls what targets it.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { aimAt, playedWhole, readCard, written } from './testing/play.js';
import { creature, placed } from './testing/scenario.js';

const dart = () => readCard('Test Dart', 'Instant', '{0}', 'Target creature gets +1/+1 until end of turn.');
const wand = () => readCard('Test Wand', 'Artifact', '{0}', '{0}: Target creature gets +1/+1 until end of turn.');
const aura = (text: string) => readCard('Test Veil', 'Enchantment \u{2014} Aura', '{1}', 'Enchant creature\n' + text);
/** Seat 0 has the Aura, on its own Ox A; seat 1 has the turn's other things. Seat 1 aims at `at`. */
const play = (text: string, by: 'Test Dart' | 'Test Wand', at = 'Ox A') => {
  const t = playedWhole({
    hands: [[], [dart()]],
    battlefield: [[creature('Ox A', '{1}', 2, 2), creature('Ox B', '{1}', 2, 2), placed(aura(text), { attachedTo: 'Ox A' })], [wand(), creature('Far Ox', '{1}', 2, 2)]],
  });
  t.d.pass(0);
  if (by === 'Test Dart') t.cast(1, by, aimAt([at])); else t.activate(1, by, 0, aimAt([at]));
  return t;
};
const there = (t: ReturnType<typeof play>, name: string) => t.sc.find(name).zone;

describe('the enchanted creature becomes a target', () => {
  it('"that creature" is the one enchanted, for a spell and for an ability', () => {
    const text = 'When enchanted creature becomes the target of a spell or ability, exile that creature.';
    for (const by of ['Test Dart', 'Test Wand'] as const) {
      expect(there(play(text, by), 'Ox A')).toBe('exile');
      expect(there(play(text, by, 'Ox B'), 'Ox A')).toBe('battlefield');
    }
  });
  it('of a spell: an ability does not count', () => {
    const text = 'When enchanted creature becomes the target of a spell, sacrifice this Aura.';
    expect(there(play(text, 'Test Dart'), 'Test Veil')).toBe('graveyard');
    expect(there(play(text, 'Test Wand'), 'Test Veil')).toBe('battlefield');
  });
  it('whoever aimed at it gains control of it', () => {
    const t = play("Whenever enchanted creature becomes the target of a spell or ability, that spell or ability's controller gains control of that creature.", 'Test Dart');
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Ox A')).controller).toBe(1);
  });
});

describe("that spell or ability's controller", () => {
  it.each([
    ["Whenever this creature becomes the target of a spell or ability, this creature deals 3 damage to that spell or ability's controller.", [40, 37]],
    ["Whenever this creature becomes the target of a spell, that spell's controller loses 5 life.", [40, 35]],
  ])('%s', (text, lives) => {
    const t = playedWhole({ hands: [[], [dart()]], battlefield: [[readCard('Test Target', 'Creature \u{2014} Ogre', '{1}', text, '2/2')], []] });
    t.d.pass(0);
    t.cast(1, 'Test Dart', aimAt(['Test Target']));
    expect([t.life(0), t.life(1)]).toStrictEqual(lives);
  });
  it('of a countered spell it is its controller', () => {
    const t = playedWhole({ hands: [[readCard('Test Denial', 'Instant', '{0}', "Counter target spell. That spell's controller loses 2 life.")], [dart()]], battlefield: [[], [creature('Far Ox', '{1}', 2, 2)]] });
    t.d.pass(0);
    const spell = t.put(1, 'Test Dart', aimAt(['Far Ox']));
    t.d.pass(1);
    expect(t.sc.state.zones.stack).toContain(spell);
    t.cast(0, 'Test Denial');
    expect([t.life(0), t.life(1)]).toStrictEqual([40, 38]);
  });
  it('is nobody where no spell was spoken of', () => {
    expect(written('Test Blow', 'Sorcery', '{B}', "That spell's controller loses 5 life.").extra.map((a) => a.conf)).toStrictEqual(['none']);
  });
});

it('the enchanted creature is turned face up: "it" is that creature', () => {
  const a = aura("When enchanted creature is turned face up, destroy it. It can't be regenerated.").extra.find((x) => x.kind === 'triggered');
  expect(a?.kind === 'triggered' && [a.when.ev, a.when.subject, a.effect.steps[0]]).toStrictEqual(['turnedFaceUp', 'attached', { op: 'destroy', what: { t: 'it' }, noRegenerate: true }]);
});
