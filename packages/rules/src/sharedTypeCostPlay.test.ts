import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';

const anvil = written('Anvil', 'Artifact', '{3}', 'When this artifact enters, you may exile a nonland card from your hand.\nSpells you cast that share a card type with the exiled card cost {2} less to cast.');
const rock = written('Rock', 'Artifact', '{3}', '');
const orb = written('Orb', 'Artifact', '{3}', '');

describe('a discount for the type of the exiled card', () => {
  it('takes two off spells that share it', () => {
    const t = playTable({ hands: [[anvil, rock, orb], []], battlefield: [[], []] });
    t.cast(0, 'Anvil', (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : p.body.k === 'chooseObjects' && p.body.max > 0 ? { k: 'chooseObjects', objs: [t.sc.id('Rock')] } : undefined));
    const pool = () => t.sc.state.players[0]!.pool.length;
    const before = pool();
    t.cast(0, 'Orb');
    expect(before - pool()).toBe(1);
  });
});
