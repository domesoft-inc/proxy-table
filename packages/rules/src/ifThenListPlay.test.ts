import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';
import { chars } from './characteristics.js';

const scorn = written('Scorn', 'Enchantment', '{U}', 'At the beginning of your upkeep, if you control one or more artifacts, creatures your opponents control get -1/-1 until end of turn.');
const rock = written('Rock', 'Artifact', '{1}', '');
const bear = written('Bear', 'Creature — Bear', '{1}{G}', '', { pt: '2/2' });
const fill = (tag: string) => Array.from({ length: 6 }, (_x, i) => written(tag + i, 'Artifact', '{9}', ''));

describe('a condition ends at its comma', () => {
  it('does not take the next clause for more of its list', () => {
    const t = playTable({ hands: [[], []], battlefield: [[scorn, rock], [bear]], libraries: [fill('A'), fill('B')] });
    t.d.run((s) => s.turn.active === 1 && s.turn.step === 'main1', 900);
    t.d.run((s) => s.turn.active === 0 && s.turn.step === 'main1', 900);
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Bear'))?.power).toBe(1);
  });
});
