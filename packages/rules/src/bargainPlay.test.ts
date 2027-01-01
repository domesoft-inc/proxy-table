import { describe, expect, it } from 'vitest';
import { playTable, readings, written } from './testing/play.js';

const debut = written('Debut', 'Sorcery', '{G}', 'Bargain (You may sacrifice an artifact, enchantment, or token as you cast this spell.)\nLook at the top twenty cards of your library. You may reveal up to two creature cards from among them. If this spell was bargained, put the revealed cards onto the battlefield. Otherwise, put the revealed cards into your hand. Then shuffle.');
const rock = written('Rock', 'Artifact', '{1}', '');
const ox = written('Ox', 'Creature — Ox', '{G}', '', { pt: '2/2' });

describe('bargain (CR 702.166)', () => {
  const run = (bargain: boolean) => {
    const t = playTable({ hands: [[debut], []], battlefield: [[rock], []], libraries: [[ox, ox, rock], []] });
    t.cast(0, 'Debut', (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: bargain } : p.body.k === 'chooseObjects' && p.body.max > 0 ? { k: 'chooseObjects', objs: p.body.from.slice(0, p.body.max) } : undefined));
    const z = t.sc.state.zones;
    return [z.hand[0]!.length, z.battlefield.length, z.graveyard[0]!.length];
  };

  it('puts the creatures into play when bargained, into hand otherwise', () => {
    expect([run(true), run(false)]).toEqual([[0, 2, 2], [2, 1, 1]]);
  });

  it('costs less when bargained, and only then (CR 601.2f)', () => {
    const lesson = written('Test Haggle', 'Sorcery', '{2}{G}', "Bargain (You may sacrifice an artifact, enchantment, or token as you cast this spell.)\nThis spell costs {2} less to cast if it's bargained.\nDraw a card.");
    expect(readings(lesson)).not.toContain('none');
    const cast = (bargain: boolean) => {
      const t = playTable({ hands: [[lesson], []], battlefield: [[rock], []], libraries: [[ox, ox], []], pools: ['GGG', ''] });
      t.cast(0, 'Test Haggle', (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: bargain } : undefined));
      return [t.sc.state.players[0]!.pool.length, t.sc.state.zones.graveyard[0]!.length];
    };
    expect([cast(true), cast(false)]).toEqual([[2, 2], [0, 1]]);
  });
});
