// "Creatures you control gain flying until end of turn if a creature you control has flying. The same is
// true for ...": each kind by itself, landwalk and protection with their qualities (CR 702.14a, 702.16a).
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { explainAbility } from './text/explain.js';
import { playTable, readCard, readings, written, type PlayTable } from './testing/play.js';
import { creature, placed } from './testing/scenario.js';

const TEXT = 'Creatures you control gain flying until end of turn if a creature you control has flying. The same is true for first strike, landwalk, protection, and vigilance.';
const drill = () => readCard('Test Drill', 'Sorcery', '{W}', TEXT);
const beast = (name: string, text: string) => readCard(name, 'Creature — Beast', '{1}', text, '2/2');
const has = (t: PlayTable, name: string): string[] => chars(t.sc.state, t.sc.lib, t.sc.id(name)).abilities.flatMap(({ ir }) => (ir.kind === 'keyword' ? [ir.kw + (ir.filter?.colors ? ':' + ir.filter.colors.join('') : '')] : [])).sort();

describe('the same is true for', () => {
  it('hands on what your creatures have, each quality of its own, and nothing of anybody else', () => {
    const t = playTable({
      hands: [[drill()], []],
      battlefield: [
        [placed(beast('Test Hawk', 'Flying'), {}), placed(beast('Test Newt', 'Islandwalk\nProtection from red'), {}), placed(beast('Test Monk', 'Protection from black\nTrample'), {}), placed(creature('Test Bear', '{1}', 2, 2), {})],
        [placed(beast('Test Guard', 'Vigilance'), {})],
      ],
    });
    t.cast(0, 'Test Drill');
    // Trample is not in the list; vigilance is only the other player's; first strike nobody's.
    expect(has(t, 'Test Bear')).toStrictEqual(['flying', 'islandwalk', 'protection:B', 'protection:R']);
    expect(has(t, 'Test Guard')).toStrictEqual(['vigilance']);
  });
  it('says so when it is explained', () => {
    expect(explainAbility(drill().extra[0]!)).toBe('Each creature you control gains flying until end of turn if a creature you control has flying. The same is true for first strike, landwalk, protection, vigilance.');
  });
  it.each([
    'Creatures you control gain flying until end of turn if a creature you control has first strike. The same is true for haste.',
    'Creatures you control gain flying until end of turn if a creature you control has flying. The same is true for haste and ward.',
    'Creatures you control gain flying until end of turn if a creature you control has flying. The same is true for the other abilities.',
    'Creatures you control gain flying if a creature you control has flying. The same is true for haste.',
  ])('left to the players: %s', (text) => {
    expect(readings(written('Test Odd', 'Sorcery', '{W}', text))).toStrictEqual(['none']);
  });
});
