import { describe, expect, it } from 'vitest';
import { canSee } from './view.js';
import { written, playTable, fight } from './testing/play.js';

const taker = written('Taker', 'Creature — Rogue', '{B}', "Whenever a creature deals combat damage to one of your opponents, its controller looks at the top card of that opponent's library and exiles it face down. They may play that card for as long as it remains exiled. Mana of any type can be spent to cast a spell this way.", { pt: '2/2' });
const bolt = written('Bolt', 'Instant', '{R}', 'Draw a card.');
const fill = Array.from({ length: 6 }, (_x, i) => written('F' + i, 'Sorcery', '{9}', ''));
const pit = written('Pit', 'Land', '', '{T}: Add {B}.');

describe('a card taken face down', () => {
  it('only the taker sees it and may cast it with any mana', () => {
    const t = playTable({ hands: [[], []], battlefield: [[taker, pit], []], libraries: [fill, [bolt, ...fill.slice(0, 2)]], pools: ['BB', ''] });
    fight(t, [['Taker', 1]], [], () => undefined);
    const card = t.sc.find('Bolt');
    expect([card.zone, card.status.faceDown, canSee(t.sc.state, card, 0), canSee(t.sc.state, card, 1)]).toEqual(['exile', true, true, false]);
    t.cast(0, 'Bolt');
    expect(t.sc.state.zones.hand[0]!.length).toBe(1);
  });
});
