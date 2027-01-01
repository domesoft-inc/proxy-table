import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';
import { chars } from './characteristics.js';

const skiff = written('Skiff', 'Artifact — Vehicle', '{2}', "Whenever this Vehicle becomes crewed for the first time each turn, until end of turn, this Vehicle becomes a copy of target nonlegendary creature that crewed it this turn, except it's 4/3, it's a Vehicle artifact in addition to its other types, and it has flying.\nCrew 1", { pt: '1/1' });
const eel = written('Eel', 'Creature — Fish', '{U}', 'Trample', { pt: '2/1' });

describe('copying a creature that crewed (CR 702.122c, 707.9)', () => {
  it('becomes the crew member, at 4/3 and flying', () => {
    const t = playTable({ hands: [[], []], battlefield: [[skiff, eel], []] });
    const id = t.sc.id('Skiff');
    const at = chars(t.sc.state, t.sc.lib, id).abilities.findIndex((a) => a.ir.kind === 'activated');
    t.activate(0, 'Skiff', at);
    const d = chars(t.sc.state, t.sc.lib, id);
    expect([d.name, d.power, d.toughness, d.keywords.includes('flying'), d.keywords.includes('trample')]).toEqual(['Eel', 4, 3, true, true]);
    expect(['artifact', 'creature'].every((x) => d.types.includes(x as 'artifact'))).toBe(true);
  });
});
