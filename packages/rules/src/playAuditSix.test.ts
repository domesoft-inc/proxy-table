// What an audit by play found wrong in wordings that read as understood: one game for each, with invented cards.
import { describe, expect, it } from 'vitest';
import { aimAt, both, playedWhole, readCard } from './testing/play.js';
import { basic, creature } from './testing/scenario.js';

const wood = (n: number) => Array.from({ length: n }, () => basic('Forest'));
const bear = (name: string, p = 2, t = 2) => creature(name, '{1}{G}', p, t);

describe('who does it, and to what', () => {
  it("target permanent's controller sacrifices it: an opponent's, by that opponent", () => {
    const t = playedWhole({ hands: [[readCard('Test Weft', 'Instant', '{U}', "Target permanent's controller sacrifices it. If the player does, they reveal cards from the top of their library until they reveal a permanent card that shares a card type with the sacrificed permanent, put that card onto the battlefield, then shuffle.")], []], battlefield: [[], [bear('Test Ox')]], libraries: [wood(5), [basic('Island'), bear('Test Elk'), ...wood(5)]] });
    t.cast(0, 'Test Weft', aimAt(['Test Ox']));
    expect([t.sc.find('Test Ox').zone, t.sc.find('Test Elk').zone, t.sc.find('Test Elk').controller]).toStrictEqual(['graveyard', 'battlefield', 1]);
  });
  it.each([
    ['exile the top card of your library. You may play that card this turn.', ['Forest']],
    ['exile a number of cards from the top of your library equal to its power, then choose a card exiled this way. Until the end of your next turn, you may play that card.', ['Forest', 'Forest', 'Forest']],
  ])('a card exiled as the creature dies may be played, not the creature: %s', (then, exiled) => {
    const t = playedWhole({ hands: [[readCard('Test Spark', 'Sorcery', '{R}', 'Test Spark deals 3 damage to target creature. When that creature dies this turn, ' + then)], []], battlefield: [[], [bear('Test Ox', 3, 3)]], libraries: [wood(5), wood(5)] });
    t.cast(0, 'Test Spark', both(aimAt(['Test Ox'])));
    const gone = t.sc.state.zones.exile;
    expect(t.names(gone)).toStrictEqual(exiled);
    const plays = gone.filter((id) => { try { t.d.act(0, { t: 'playLand', obj: id }); return true; } catch { return false; } });
    expect(plays).toHaveLength(1);
  });
});
