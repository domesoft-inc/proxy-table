import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';
import { chars } from './characteristics.js';

const ship = written('Hulk', 'Legendary Artifact — Spacecraft', '{4}', "Station (Tap another creature you control: Put charge counters equal to its power on this Spacecraft. Station only as a sorcery. It's an artifact creature at 8+.)\n1+ | Whenever an opponent discards a card, they lose 3 life.\n8+ | Flying, deathtouch\nWhenever this Spacecraft attacks, each opponent discards a card. Each opponent who can't loses 3 life.", { pt: '3/10' });
const giant = written('Giant', 'Creature — Giant', '{G}', '', { pt: '8/8' });

describe('station (CR 702.184)', () => {
  it('charges with the power tapped and comes alive at eight', () => {
    const t = playTable({ hands: [[], []], battlefield: [[ship, giant], []] });
    const at = chars(t.sc.state, t.sc.lib, t.sc.id('Hulk')).abilities.findIndex((a) => a.ir.kind === 'activated');
    t.activate(0, 'Hulk', at);
    const d = chars(t.sc.state, t.sc.lib, t.sc.id('Hulk'));
    expect([t.sc.find('Hulk').counters.charge, t.sc.find('Giant').status.tapped]).toEqual([8, true]);
    expect([d.types.includes('creature'), d.keywords.includes('flying'), d.power]).toEqual([true, true, 3]);
  });
});
