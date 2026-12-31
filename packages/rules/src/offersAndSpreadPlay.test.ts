import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';
import { chars } from './characteristics.js';

const host = written('Host', 'Sorcery', '{W}', 'Each opponent chooses money, friends, or secrets. For each player who chose money, you and that player each create a Treasure token. For each player who chose friends, you and that player each create a 1/1 green and white Citizen creature token. For each player who chose secrets, you and that player each draw a card.');
const wave = written('Wave', 'Sorcery', '{X}{U}', 'Tap up to X target creatures, then distribute three stun counters among any number of tapped creatures your opponents control.');
const ox = written('Ox', 'Creature — Ox', '{G}', '', { pt: '2/2' });
const elk = written('Elk', 'Creature — Elk', '{G}', '', { pt: '2/2' });

describe('choices made by each opponent', () => {
  it('gives each pair what the opponent chose', () => {
    const t = playTable({ players: 3, hands: [[host], [], []] });
    let n = 0;
    t.cast(0, 'Host', (p) => (p.body.k === 'modes' ? { k: 'modes', modes: [n++] } : undefined));
    expect(t.sc.state.zones.battlefield.map((id) => t.sc.state.objects[id]!.controller + ':' + chars(t.sc.state, t.sc.lib, id).name))
      .toEqual(['0:Treasure', '1:Treasure', '0:Citizen', '2:Citizen']);
  });

  it('shares stun counters among tapped creatures of opponents', () => {
    const t = playTable({ hands: [[wave], []], battlefield: [[], [ox, elk]] });
    t.cast(0, 'Wave', (p) => {
      if (p.body.k === 'x') return { k: 'x', x: 2 };
      if (p.body.k === 'targets') return { k: 'targets', chosen: [[{ obj: t.sc.id('Ox') }, { obj: t.sc.id('Elk') }]] };
      return p.body.k === 'divide' ? { k: 'divide', amounts: [2, 1] } : undefined;
    });
    expect([t.sc.find('Ox').counters.stun, t.sc.find('Elk').counters.stun]).toEqual([2, 1]);
  });
});
