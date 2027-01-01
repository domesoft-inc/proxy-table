// "Creature cards in graveyards can't enter" (CR 614.17a), and casting only some spells from there.
import { describe, expect, it } from 'vitest';
import { compileText } from './text/compile.js';
import { explainAbility } from './text/explain.js';
import { aimAt, countNamed, playTable, readCard } from './testing/play.js';

const said = (text: string): string[] => (readCard('Test Cage', 'Artifact', '{1}', text).extra ?? []).map((a) => (a.conf === 'understood' ? explainAbility(a) : a.conf));
const being = (name: string) => readCard('Test ' + name, 'Creature — Beast', '{1}', '', '2/2');
const relic = readCard('Test Relic', 'Artifact', '{1}', '');

it.each([
  ["Creature cards in graveyards and libraries can't enter the battlefield.", ["Creatures can't enter the battlefield from graveyards or libraries."]],
  ["Creature cards in graveyards can't enter.", ["Creatures can't enter the battlefield from graveyards."]],
  ["Players can't cast noncreature spells from graveyards or exile.", ["Players can't cast noncreature spells from graveyards or exile."]],
])('reads %s', (text, want) => expect(said(text)).toEqual(want));

it.each(["Creature cards in hands can't enter the battlefield.", "Creature cards in your graveyard can't enter the battlefield.", "Creature cards in graveyards can't enter the battlefield tapped."])(
  'leaves %s', (text) => expect(compileText(text, { isSpell: false }).every((a) => a.conf === 'understood')).toBe(false));

describe('cards stay where they are', () => {
  const raise = readCard('Test Raise', 'Sorcery', '{W}', 'Return target permanent card from your graveyard to the battlefield.');
  const play = (cage: string | null, target: 'Test Ox' | 'Test Relic') => {
    const t = playTable({ hands: [[raise], []], graveyards: [[being('Ox'), relic], []], battlefield: [[], cage === null ? [] : [readCard('Test Cage', 'Artifact', '{1}', cage)]] });
    t.cast(0, 'Test Raise', aimAt([target]));
    return countNamed(t, target);
  };
  const cage = "Creature cards in graveyards and libraries can't enter the battlefield.";
  it('a creature card does, an artifact does not', () => {
    expect([play(null, 'Test Ox'), play(cage, 'Test Ox'), play(cage, 'Test Relic')]).toEqual([1, 0, 1]);
  });
  it('and from a hand a creature is cast as ever', () => {
    const t = playTable({ hands: [[being('Ox')], []], battlefield: [[readCard('Test Cage', 'Artifact', '{1}', cage)], []] });
    t.cast(0, 'Test Ox');
    expect(countNamed(t, 'Test Ox')).toBe(1);
  });
});
