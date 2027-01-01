import { describe, expect, it } from 'vitest';
import { written, playTable, fight } from './testing/play.js';

const frog = written('Frog', 'Creature — Frog', '{G}', "Whenever this creature deals combat damage to a player, exile up to that many target cards from their graveyard. Put a +1/+1 counter on this creature for each creature card exiled this way. You gain 1 life for each noncreature card exiled this way.", { pt: '2/2' });
const ox = written('Ox', 'Creature — Ox', '{G}', '', { pt: '2/2' });
const rod = written('Rod', 'Artifact', '{1}', '');
const elk = written('Elk', 'Creature — Elk', '{G}', '', { pt: '2/2' });

describe('as many cards as the damage from their graveyard', () => {
  it('grows for creatures and gains for the rest', () => {
    const t = playTable({ hands: [[], []], battlefield: [[frog], []], graveyards: [[], [ox, rod, elk]] });
    fight(t, [['Frog', 1]], [], (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: t.sc.id('Ox') }, { obj: t.sc.id('Rod') }]] } : undefined));
    expect([t.sc.find('Frog').counters['+1/+1'], t.life(0), t.sc.state.zones.graveyard[1]!.length]).toEqual([1, 41, 1]);
  });
});
