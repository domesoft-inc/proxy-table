import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';
import { noteBend } from './bends.js';

const master = written('Master', 'Creature — Monk', '{G}', "Whenever you waterbend, earthbend, firebend, or airbend, draw a card. Then if you've done all four this turn, transform ~.", { pt: '2/2', back: written('Grand Master', 'Creature — Monk', '', '', { pt: '5/5' }) });
const lift = written('Lift', 'Sorcery', '{G}', 'Earthbend 3.');
const gust = written('Gust', 'Sorcery', '{W}', 'Airbend target creature.');
const wood = written('Wood', 'Basic Land — Forest', '', '');
const ox = written('Ox', 'Creature — Ox', '{G}', '', { pt: '2/2' });
const page = written('Page', 'Sorcery', '{G}', 'You gain 1 life.');

describe('the four bendings (CR 701.27)', () => {
  it('draws each time and transforms after all four', () => {
    const t = playTable({ hands: [[lift, gust], []], battlefield: [[master, wood], [ox]], libraries: [[page, page, page, page], []] });
    noteBend(t.sc.state, 0, 'fire');
    noteBend(t.sc.state, 0, 'water');
    t.cast(0, 'Lift');
    // Three draws: one for each of the two noted before, and one for the earthbend.
    expect(t.sc.state.zones.hand[0]!.length).toBe(4);
    t.cast(0, 'Gust', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: t.sc.id('Ox') }]] } : undefined));
    expect(t.sc.state.objects[t.sc.state.zones.battlefield[0]!]!.face).toBe('back');
  });
});
