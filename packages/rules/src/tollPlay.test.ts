import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';

const serpent = written('Serpent', 'Creature — Snake', '{5}{B}', 'As an additional cost to cast this spell, you may sacrifice any number of nonland permanents. This spell costs {1} less to cast for each permanent sacrificed this way.\nWhenever this creature enters or attacks, put a blight counter on it. Then for each blight counter on it, each opponent loses 4 life unless that player sacrifices a nonland permanent of their choice or discards a card.', { pt: '6/6' });
const rod = written('Rod', 'Artifact', '{2}', '');
const orb = written('Orb', 'Artifact', '{2}', '');
const card = written('Page', 'Sorcery', '{G}', 'You gain 1 life.');

describe('a creature that takes a toll (CR 601.2f, 608.2e)', () => {
  it('costs less for each sacrifice and makes the opponent pay', () => {
    const t = playTable({ hands: [[serpent], [card]], battlefield: [[rod, orb], []] });
    const mine = [t.sc.id('Rod'), t.sc.id('Orb')];
    const answer = (p: import('./prompts.js').Prompt): import('./prompts.js').Answer | undefined => {
      if (p.body.k === 'chooseNumber') return { k: 'chooseNumber', n: 2 };
      if (p.body.k === 'chooseObjects' && p.seat === 0) return { k: 'chooseObjects', objs: mine };
      if (p.body.k === 'chooseObjects') return { k: 'chooseObjects', objs: p.body.from.slice(0, 1) };
      return undefined;
    };
    const before = t.sc.state.players[0]!.pool.length;
    t.cast(0, 'Serpent', answer);
    expect([t.sc.state.zones.battlefield.length, t.sc.state.zones.graveyard[0]!.length, t.sc.state.zones.hand[1]!.length, t.sc.state.players[1]!.life]).toEqual([1, 2, 0, 40]);
    expect(before - t.sc.state.players[0]!.pool.length).toBe(4);
  });
});
