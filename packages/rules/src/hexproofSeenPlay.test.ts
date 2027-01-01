import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';

const lamp = written('Lamp', 'Artifact', '{1}', '{T}: Until end of turn, your opponents and creatures your opponents control with hexproof can be the targets of spells and abilities you control as though they didn\'t have hexproof.');
const zap = written('Zaplet', 'Instant', '{R}', 'Destroy target creature.');
const sly = written('Sly', 'Creature — Cat', '{G}', 'Hexproof', { pt: '1/1' });

describe('hexproof seen through (CR 702.11)', () => {
  it('can be targeted after the permission', () => {
    const t = playTable({ hands: [[zap], []], battlefield: [[lamp], [sly]] });
    t.activate(0, 'Lamp', 0);
    t.cast(0, 'Zaplet');
    expect(t.sc.find('Sly').zone).toBe('graveyard');
  });
});
