// Copies counted by the spells before ("for each other instant and sorcery spell you've cast before it this turn"), and
// new targets for a copy made only when something was not paid or a coin was won (CR 118.12a, 705.2, 707.10c).
import { describe, expect, it } from 'vitest';
import { aimAt, both, playedWhole, readCard, readings, say, written } from './testing/play.js';
import type { Chooser, PlayTable } from './testing/play.js';

const bolt = (n: string) => readCard(n, 'Instant', '{R}', '~ deals 1 damage to any target.');
const table = (text: string, spells: string[], more: { theirs?: string[] } = {}): PlayTable =>
  playedWhole({ players: 3, hands: [spells.map(bolt), (more.theirs ?? []).map(bolt), []], battlefield: [[readCard('Test Host', 'Enchantment', '{1}', text)], [], []] });
/** New targets for each copy: this player. */
const copiesAt = (seat: 0 | 1 | 2): Chooser => (p) => (p.body.k === 'targets' && p.body.now ? { k: 'targets', chosen: [[{ player: seat }]] } : undefined);

describe('near misses stay by hand', () => {
  it.each([
    "Whenever you cast an instant or sorcery spell, copy target spell for each other instant and sorcery spell you've cast before it this turn.",
    "Whenever you cast an instant or sorcery spell, copy it for each other instant and sorcery spell you've cast before it this game.",
    'Whenever an opponent casts an instant or sorcery spell, they may pay {2}. If they do, draw a card. Choose new targets for the copy.',
  ])('%s', (text) => expect(readings(written('Test Card', 'Enchantment', '{1}', text))).not.toEqual(['understood']));
});

describe('at the table', () => {
  const STORM = "Whenever you cast an instant or sorcery spell, copy it for each other instant and sorcery spell you've cast before it this turn. You may choose new targets for the copies.";
  it('no copy of the first, one of the second, two of the third', () => {
    const t = table(STORM, ['Test Spark', 'Test Flame', 'Test Blaze']);
    const lives: number[] = [];
    for (const n of ['Test Spark', 'Test Flame', 'Test Blaze']) { t.cast(0, n, both(copiesAt(2), aimAt([1]))); lives.push(t.life(1), t.life(2)); }
    expect(lives).toEqual([39, 40, 38, 39, 37, 37]);
  });
  it('a spell cast in answer to the ability is not one before it', () => {
    const t = table(STORM, ['Test Spark', 'Test Flame']);
    t.put(0, 'Test Spark', aimAt([1]));
    // Both abilities are on the stack before either resolves.
    t.cast(0, 'Test Flame', both(aimAt([1]), say(true)));
    expect(40 - t.life(1)).toBe(3);
  });
  it('"cast this turn" counts those too, and not the spell itself', () => {
    const own = readCard('Test Chorus', 'Instant', '{R}', "When you cast this spell, copy it for each other instant and sorcery spell you've cast this turn. You may choose new targets for the copies.\n~ deals 1 damage to any target.");
    const t = playedWhole({ hands: [[bolt('Test Spark'), bolt('Test Flame'), own], []] });
    t.cast(0, 'Test Spark', aimAt([1]));
    t.cast(0, 'Test Flame', aimAt([1]));
    t.cast(0, 'Test Chorus', aimAt([1]));
    expect(t.life(1)).toBe(40 - 5);
  });
  it('a copy unless they pay: with new targets when they do not', () => {
    const TAX = "Whenever an opponent casts an instant or sorcery spell, they may pay {2}. If they don't, you may copy that spell. You may choose new targets for the copy.";
    const run = (pays: boolean, copy = true): number[] => {
      const t = table(TAX, [], { theirs: ['Test Spark'] });
      t.sc.state.turn.priority = 1;
      t.cast(1, 'Test Spark', both(copiesAt(1), aimAt([0]), (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: p.seat === 1 ? pays : copy } : undefined)));
      return [t.life(0), t.life(1)];
    };
    expect([run(true), run(false), run(false, false)]).toEqual([[39, 40], [39, 39], [39, 40]]);
  });
  it('a coin: copied when it is won, back in hand when it is lost', () => {
    const COIN = "Whenever you cast an instant or sorcery spell, flip a coin. If you lose the flip, return that spell to its owner's hand. If you win the flip, copy that spell, and you may choose new targets for the copy.";
    const seen = new Set<string>();
    for (let i = 0; i < 12; i++) {
      const t = table(COIN, ['Test Spark']);
      (t.sc.state as { rng: unknown }).rng = JSON.parse(JSON.stringify(t.sc.state.rng), (_k, v: unknown) => (typeof v === 'number' ? v + i * 7919 : v)) as never;
      t.cast(0, 'Test Spark', both(copiesAt(2), aimAt([1])));
      seen.add([t.life(1), t.life(2), t.hand(0).length].join());
    }
    expect([...seen].sort()).toEqual(['39,39,0', '40,40,1']);
  });
});
