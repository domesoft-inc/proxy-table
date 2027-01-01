// What a land "could produce" where an effect changes what it makes by how much that is (CR 106.7, 614.1a).
import { describe, expect, it } from 'vitest';
import { landsCouldProduce } from './couldProduce.js';
import { playTable, readCard } from './testing/play.js';
import { basic } from './testing/scenario.js';

const two = 'If a land is tapped for two or more mana, it produces {C} instead of any other type and amount.';
const makes = (text: string, rule = two, more: ReturnType<typeof readCard>[] = []): string => {
  const t = playTable({ battlefield: [[], [readCard('Test Field', 'Land', '', text), ...more]] });
  const u = playTable({ battlefield: [[readCard('Test Void', 'Artifact', '{1}', rule)], [readCard('Test Field', 'Land', '', text), ...more]] });
  const of = (x: typeof t): string => landsCouldProduce(x.sc.state, x.sc.lib, 0, { lands: 'opponent', of: 'type' }).join('');
  return of(t) + ' ' + of(u);
};

describe('with "tapped for two or more mana, it produces {C} instead"', () => {
  it.each([
    ['{T}: Add {G}{G}.', 'G C'], ['{T}: Add {G}.', 'G G'], ['{T}: Add {G}.\n{T}: Add {R}{R}.', 'RG GC'], ['{T}: Add two mana of any one color.', 'WUBRG C'],
    ['{T}: Add one mana of any color.', 'WUBRG WUBRG'],
    // Not tapped for it (CR 106.12): it stays what it is.
    ['{1}: Add {G}{G}.', 'G G'], ['{1}: Add {G}{G}.\n{T}: Add {R}{R}.', 'RG GC'],
  ])('%s', (text, both) => { expect(makes(text)).toBe(both); });
  it('an amount that is counted', () => {
    expect(makes('{T}: Add {G} for each artifact you control.', two, [readCard('Test Cup', 'Artifact', '{1}', '')])).toBe('G G');
    expect(makes('{T}: Add {G} for each artifact you control.', two, [readCard('Test Cup', 'Artifact', '{1}', ''), readCard('Test Jug', 'Artifact', '{1}', '')])).toBe('G C');
  });
});
it('a basic land is as it was', () => {
  const t = playTable({ battlefield: [[], [basic('Forest')]] });
  expect(landsCouldProduce(t.sc.state, t.sc.lib, 0, { lands: 'opponent', of: 'type' })).toStrictEqual(['G']);
});
