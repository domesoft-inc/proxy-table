import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';

const rig = written('Rig', 'Artifact Creature — Construct', '{2}', 'Whenever you discard a card, you may exile that card from your graveyard. If you do, you may play that card this turn.', { pt: '1/1' });
const toss = written('Toss', 'Sorcery', '{B}', 'Discard a card.');
const rock = written('Rock', 'Artifact', '{0}', '');

describe('a discarded card may be exiled and played (CR 701.9a, 608.2c)', () => {
  it('moves it to exile and lets it be cast', () => {
    const t = playTable({ hands: [[toss, rock], []], battlefield: [[rig], []] });
    t.cast(0, 'Toss', (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined));
    t.d.run((s) => s.zones.stack.length === 0, 50);
    expect(t.sc.find('Rock').zone).toBe('exile');
    t.cast(0, 'Rock');
    expect(t.sc.find('Rock').zone).toBe('battlefield');
  });
});
