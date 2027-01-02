// Small faults of the card-text reader (issue 233), each played through the engine: what the words say happens, and the wordings beside them stay as they were.
import { describe, expect, it } from 'vitest';
import { aimAt, both, countersOf, fight, pick, playedWhole, readCard, say, type Chooser } from './testing/play.js';
import { beast, charm, gained, instant, now, ox, sorcery, tableOf, wood } from './testing/wordingTable.js';
import type { CardSpec } from './testing/scenario.js';
import { basic, creature } from './testing/scenario.js';

const typed = (type: string): Chooser => (p) => (p.body.k === 'chooseType' ? { k: 'chooseType', type } : undefined);

describe('"players you attacked this combat" (CR 508.1)', () => {
  const both3 = (words: string) => tableOf([[beast('Test Rider', words), ox('Test Ox')], [], []], { hands: [[], [readCard('Test Snipe', 'Instant', '{0}', 'Destroy target creature.')], []] });
  /** The ox that attacked the third player is destroyed while the ability waits. */
  const shot = (t: ReturnType<typeof both3>): void => {
    fight(t, [['Test Rider', 1], ['Test Ox', 2]], [], () => undefined);
  };
  it('counts a player whose only attacker has died since; "being attacked" does not', () => {
    for (const [words, life] of [['When Test Rider attacks, you gain life equal to the number of players you attacked this combat.', 2], ['When Test Rider attacks, you gain life equal to the number of players being attacked.', 1]] as const) {
      const t = both3(words);
      const before = t.life(0);
      // Everybody passes until the trigger is on the stack, and then the second player kills the ox.
      for (let i = 0; i < 200 && t.life(0) === before; i++) {
        const s = t.sc.state;
        if (s.pending) {
          const p = s.pending.prompts[0]!;
          if (p.body.k === 'attackers') t.d.act(0, { t: 'answer', prompt: p.id, answer: { k: 'attackers', attacks: [{ id: t.sc.id('Test Rider'), target: { player: 1 } }, { id: t.sc.id('Test Ox'), target: { player: 2 } }] } });
          else t.settle();
          continue;
        }
        if (s.zones.stack.length > 0 && s.turn.priority === 1 && t.sc.all('Test Snipe', { zone: 'hand' }).length > 0) { t.put(1, 'Test Snipe', aimAt(['Test Ox'])); continue; }
        t.d.pass(s.turn.priority!);
      }
      expect(t.sc.find('Test Ox').zone).toBe('graveyard');
      expect(t.life(0) - before).toBe(life);
    }
  });
  it('a plain attack on both counts two', () => {
    const t = both3('When Test Rider attacks, you gain life equal to the number of players you attacked this combat.');
    expect(gained(t, 0, () => shot(t))).toBe(2);
  });
});

describe('"this way" says whose it was (CR 608.2c)', () => {
  const decks = (text: string) => tableOf([[], []], { hands: [[sorcery('Test Count', text)], []], libraries: [[ox('A1'), ox('A2'), ox('A3'), ...wood('Wood A')], [ox('B1'), ox('B2'), ...wood('Wood B')]] });
  const life = (text: string, seat = 0): number => { const t = decks(text); return gained(t, seat, () => t.cast(0, 'Test Count', aimAt([1]))); };
  it('"put into your graveyard", "into a graveyard"', () => {
    expect(life('Each player mills three cards. You gain 1 life for each creature card put into your graveyard this way.')).toBe(3);
    expect(life('Each player mills three cards. You gain life equal to the number of creature cards put into your graveyard this way.')).toBe(3);
    expect(life('Each player mills three cards. You gain 1 life for each creature card put into a graveyard this way.')).toBe(5);
    expect(life('Mill three cards. You gain 1 life for each creature card put into your graveyard this way.')).toBe(3);
    expect(life('Target opponent mills three cards. You gain 1 life for each creature card put into their graveyard this way.')).toBe(2);
    expect(life('Each opponent mills three cards. You gain 1 life for each creature card put into their graveyard this way.')).toBe(2);
  });
  it('"you drew", "drawn"', () => {
    expect(life('Each player draws two cards. You gain 1 life for each card you drew this way.')).toBe(2);
    expect(life('Each player draws two cards. You gain life equal to the number of cards you drew this way.')).toBe(2);
    expect(life('Each player draws two cards. You gain 1 life for each card drawn this way.')).toBe(4);
    expect(life('Draw two cards. You gain 1 life for each card you drew this way.')).toBe(2);
  });
});
