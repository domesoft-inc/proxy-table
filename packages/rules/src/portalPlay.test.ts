import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';

const portal = written('Portal', 'Artifact', '{4}', "When this artifact enters, you may exile an artifact card from your hand.\n{X}, {T}: Create a token that's a copy of the exiled card. X is the mana value of that card.");
const rock = written('Rock', 'Artifact', '{3}', '');

describe('X read off the exiled card', () => {
  it('costs that much to copy it', () => {
    const t = playTable({ hands: [[portal, rock], []], battlefield: [[], []] });
    t.cast(0, 'Portal', (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : p.body.k === 'chooseObjects' && p.body.max > 0 ? { k: 'chooseObjects', objs: [t.sc.id('Rock')] } : undefined));
    const pool = () => t.sc.state.players[0]!.pool.length;
    const before = pool();
    t.activate(0, 'Portal', 1);
    t.settle();
    expect([before - pool(), t.sc.state.zones.battlefield.length]).toEqual([3, 2]);
  });
});
