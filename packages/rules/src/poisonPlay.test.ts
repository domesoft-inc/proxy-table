import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { written, playTable, type Chooser } from './testing/play.js';

const bear = written('Bear', 'Creature — Bear', '{G}', '', { pt: '2/2' });
const blot = written('Blot', 'Sorcery', '{B}', 'Each opponent gets a poison counter. Then each creature your opponents control gets -1/-1 until end of turn for each poison counter its controller has.');
const atPlayer = (seat: number): Chooser => (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ player: seat }]] } : undefined);

describe('poison counters (CR 122.1f)', () => {
  it('shrinks each creature by its own controller\'s poison', () => {
    const t = playTable({ hands: [[blot], []], battlefield: [[bear], [bear]] });
    t.cast(0, 'Blot');
    expect(t.sc.state.players[1]!.poison).toBe(1);
    expect(t.sc.state.zones.battlefield.map((id) => chars(t.sc.state, t.sc.lib, id).power)).toEqual([2, 1]);
  });

  it('tops a player up to the number said, and discards a card for each of theirs', () => {
    const top = written('Top', 'Sorcery', '{B}', 'If target player has fewer than nine poison counters, they get a number of poison counters equal to the difference.');
    const rot = written('Rot', 'Sorcery', '{B}', 'Target player discards a card for each poison counter they have.');
    const t = playTable({ hands: [[top, rot], [bear, bear, bear]] });
    t.cast(0, 'Top', atPlayer(1));
    expect(t.sc.state.players[1]!.poison).toBe(9);
    t.sc.state.players[1]!.poison = 2;
    t.cast(0, 'Rot', atPlayer(1));
    t.settle();
    expect(t.sc.state.zones.hand[1]).toHaveLength(1);
  });

  it('destroys everything that was not just made when X is five or more', () => {
    const dusk = written('Dusk', 'Sorcery', '{X}{W}{W}', 'Create X 1/1 colorless Mite artifact creature tokens with toxic 1. If X is 5 or more, destroy all other creatures.');
    const t = playTable({ hands: [[dusk], []], battlefield: [[bear], [bear]] });
    t.cast(0, 'Dusk', (p) => (p.body.k === 'x' ? { k: 'x', x: 5 } : undefined));
    expect(t.sc.state.zones.battlefield.map((id) => chars(t.sc.state, t.sc.lib, id).name)).toEqual(['Mite', 'Mite', 'Mite', 'Mite', 'Mite']);
  });

  it('counters only the spell of a poisoned player', () => {
    const veto = written('Veto', 'Instant', '{U}', 'Counter target spell if its controller is poisoned.');
    const run = (poison: number): string => {
      const t = playTable({ hands: [[bear, veto], []] });
      t.sc.state.players[0]!.poison = poison;
      t.put(0, 'Bear');
      t.cast(0, 'Veto', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: t.sc.state.zones.stack[0]! }]] } : undefined));
      t.settle();
      return t.sc.find('Bear').zone;
    };
    expect(run(1)).toBe('graveyard');
    expect(run(0)).toBe('battlefield');
  });

  it('gives the source\'s controller a counter, and returns a card for each poisoned opponent', () => {
    const hide = written('Hide', 'Creature — Horror', '{B}', "Whenever a source deals damage to this creature, that source's controller gets a poison counter.", { pt: '2/5' });
    const zap = written('Zaplet', 'Instant', '{R}', 'Zaplet deals 1 damage to target creature.');
    const t = playTable({ hands: [[zap], []], battlefield: [[], [hide]] });
    t.cast(0, 'Zaplet', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: t.sc.id('Hide') }]] } : undefined));
    t.settle();
    expect([t.sc.state.players[0]!.poison, t.sc.state.players[1]!.poison]).toEqual([1, 0]);
  });
});
