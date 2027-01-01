import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';

const harvest = written('Harvest', 'Instant', '{G}', 'Create a 3/3 green Beast creature token for each creature put into your graveyard from the battlefield this turn.');
const sweep = written('Sweep', 'Sorcery', '{B}', 'Destroy all creatures.');
const bear = written('Bear', 'Creature — Bear', '{1}{G}', '', { pt: '2/2' });

describe('a token for each creature of yours that died (CR 700.4)', () => {
  it("counts only your graveyard's", () => {
    const t = playTable({ hands: [[sweep, harvest], []], battlefield: [[bear], [bear]] });
    t.cast(0, 'Sweep');
    t.cast(0, 'Harvest');
    expect(t.sc.state.zones.battlefield).toHaveLength(1);
  });
});
