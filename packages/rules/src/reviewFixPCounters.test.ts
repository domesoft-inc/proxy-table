// How many counters an ability may bring about, and what a creature did by getting one (CR 122.6, 614.1a, 702.100b, 702.149c).
import { describe, expect, it } from 'vitest';
import type { Chooser, PlayTable } from './testing/play.js';
import { countersOf, fight, playedWhole, readCard } from './testing/play.js';
import type { CardSpec } from './testing/scenario.js';
import { creature, placed } from './testing/scenario.js';

const TWICE = 'If one or more counters would be put on a permanent you control, twice that many of each of those kinds of counters are put on that permanent instead.';
const MORE = 'If one or more counters would be put on a permanent you control, that many plus one of each of those kinds of counters are put on that permanent instead.';
const rule = (name: string, text: string): CardSpec => readCard(name, 'Enchantment', '{1}', text);
const never = rule('Test Bar', "Creatures you control can't have +1/+1 counters put on them.");

describe("\"this ability can't cause the total number of counters to be greater than four\"", () => {
  const toy = readCard('Test Toy', 'Artifact Creature — Beast', '{4}', "{X}, {T}: Put up to X +1/+0 counters on ~. This ability can't cause the total number of +1/+0 counters on ~ to be greater than four.", '0/4');
  const wind = (had: number, field: CardSpec[], choose: Chooser = () => undefined): number => {
    const t = playedWhole({ battlefield: [[placed(toy, { counters: { '+1/+0': had } }), ...field], []] });
    t.activate(0, 'Test Toy', 0, (p, x) => choose(p, x) ?? (p.body.k === 'x' ? { k: 'x', x: 3 } : p.body.k === 'chooseNumber' ? { k: 'chooseNumber', n: 1 } : undefined));
    return countersOf(t, 'Test Toy', '+1/+0');
  };
  it.each<[string, number, CardSpec[], number]>([
    ['alone', 3, [], 4], ['with room for all of them', 1, [rule('Test Twin', TWICE)], 3], ['doubled past it', 3, [rule('Test Twin', TWICE)], 4],
    ['after a question about the order of two effects', 2, [rule('Test Twin', TWICE), rule('Test More', MORE)], 4],
  ])('%s', (_how, had, field, n) => {
    expect(wind(had, field)).toBe(n);
  });
});

describe('a creature evolves or trains when a counter was put on it, and only then', () => {
  const bell = (what: string): CardSpec => rule('Test Bell', `Whenever a creature you control ${what}, you gain 1 life.`);
  const evolve = (field: CardSpec[]): PlayTable => {
    const t = playedWhole({ battlefield: [[readCard('Test Pup', 'Creature — Beast', '{1}', 'Evolve', '1/1'), bell('evolves'), ...field], []], hands: [[creature('Test Ox', '{1}', 3, 3)], []] });
    t.cast(0, 'Test Ox');
    return t;
  };
  it.each<[string, CardSpec[], number, number]>([['free to', [], 1, 41], ['not able to get one', [never], 0, 40], ['two of them, and a question of the order', [rule('Test Twin', TWICE), rule('Test More', MORE)], 3, 41]])('evolve: %s', (_how, field, n, life) => {
    const t = evolve(field);
    expect([countersOf(t, 'Test Pup') > 0 ? Math.min(3, countersOf(t, 'Test Pup')) : 0, t.life(0)]).toStrictEqual([n, life]);
  });
  it.each<[string, CardSpec[], number, number]>([['free to', [], 1, 41], ['not able to get one', [never], 0, 40]])('training: %s', (_how, field, n, life) => {
    const t = playedWhole({ battlefield: [[readCard('Test Pup', 'Creature — Beast', '{1}', 'Training', '1/1'), creature('Test Ox', '{1}', 3, 3), bell('trains'), ...field], []] });
    fight(t, [['Test Pup', 1], ['Test Ox', 1]]);
    expect([countersOf(t, 'Test Pup'), t.life(0)]).toStrictEqual([n, life]);
  });
  it('a mentor ability that resolves is enough for "mentors", counter or not (CR 702.134c)', () => {
    const t = playedWhole({ battlefield: [[readCard('Test Sage', 'Creature — Ox', '{1}', 'Mentor', '3/3'), creature('Test Ox', '{1}', 1, 1), rule('Test Bell', 'Whenever a creature you control mentors a creature, you gain 1 life.'), never], []] });
    fight(t, [['Test Sage', 1], ['Test Ox', 1]]);
    expect([countersOf(t, 'Test Ox'), t.life(0)]).toStrictEqual([0, 41]);
  });
});
