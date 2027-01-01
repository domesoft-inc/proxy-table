// A replacement effect as something enters, that asks what the spell was paid with (text/grammar/replacementWhen.ts).
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import type { PlayTable } from './testing/play.js';
import { countersOf, playedWhole, readCard, say } from './testing/play.js';
import { basic, creature } from './testing/scenario.js';

const deck = Array.from({ length: 12 }, () => basic('Forest'));
const elf = (text: string) => readCard('Test Elf', 'Creature — Elf', '{2}', text, '1/1');

describe('with what was spent on it', () => {
  it('snow mana is told by its source, not by its type (CR 107.4h)', () => {
    const put = (snow: boolean): number => {
      const t = playedWhole({ hands: [[elf('~ enters with two +1/+1 counters on it if {S} was spent to cast it.')], []], libraries: [deck, deck], pools: ['', ''] });
      for (let i = 0; i < 2; i++) t.sc.state.players[0]!.pool.push({ type: 'G', snow, source: null, restriction: null });
      t.cast(0, 'Test Elf');
      return countersOf(t, 'Test Elf');
    };
    expect([put(true), put(false)]).toStrictEqual([2, 0]);
  });
  it('mana from a Treasure is told from other mana', () => {
    const put = (treasures: number): number => {
      const gem = readCard('Test Gem', 'Artifact — Treasure', '{1}', '{T}: Add one mana of any color.');
      const t = playedWhole({ hands: [[elf('~ enters with two +1/+1 counters on it if two or more mana from Treasures was spent to cast it.')], []], battlefield: [[gem, gem, basic('Forest'), basic('Forest')], []], libraries: [deck, deck], pools: ['', ''] });
      const ids = t.sc.state.zones.battlefield.filter((id) => t.names([id])[0] === 'Test Gem').slice(0, treasures);
      const lands = t.sc.state.zones.battlefield.filter((id) => t.names([id])[0] === 'Forest').slice(0, 2 - treasures);
      for (const source of [...ids, ...lands]) t.sc.state.players[0]!.pool.push({ type: 'G', snow: false, source, restriction: null });
      t.cast(0, 'Test Elf');
      return countersOf(t, 'Test Elf');
    };
    expect([put(2), put(1), put(0)]).toStrictEqual([2, 0, 0]);
  });
});

describe('the condition before "enters as a copy" and "pay or sacrifice"', () => {
  const names = (t: PlayTable): string[] => t.sc.state.zones.battlefield.map((id) => chars(t.sc.state, t.sc.lib, id).name).sort();
  it('a copy only while it holds (CR 614.12)', () => {
    const play = (land: string): string[] => {
      const t = playedWhole({ hands: [[creature('Test Ant', '{G}', 1, 1)], []], battlefield: [[basic(land as 'Island'), elf('If you control an Island, creatures you control enter as a copy of ~.')], []], libraries: [deck, deck] });
      t.cast(0, 'Test Ant');
      return names(t);
    };
    expect([play('Island'), play('Forest')]).toStrictEqual([['Island', 'Test Elf', 'Test Elf'], ['Forest', 'Test Ant', 'Test Elf']]);
  });
  it('the price is asked only while it holds', () => {
    const play = (land: string): string[] => {
      const t = playedWhole({ hands: [[elf('If you control an Island, if ~ would enter, sacrifice an artifact instead. If you do, put ~ onto the battlefield. If you don\'t, put it into its owner\'s graveyard.')], []], battlefield: [[basic(land as 'Island')], []], libraries: [deck, deck] });
      t.cast(0, 'Test Elf', say(false));
      return names(t);
    };
    expect([play('Island'), play('Forest')]).toStrictEqual([['Island'], ['Forest', 'Test Elf']]);
  });
});
