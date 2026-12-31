// "Target opponent reveals their hand. You choose a nonland card from that player's graveyard or hand and exile it"
// (CR 608.2d, 609.4b, 701.20a), and "you may have that player shuffle" (CR 701.24).
import { describe, expect, it } from 'vitest';
import { isAutomatic } from './effects/automatic.js';
import type { PlayTable } from './testing/play.js';
import { aimAt, both, pick, playTable, readCard, say, written } from './testing/play.js';
import { basic, creature, sorcery } from './testing/scenario.js';

const LEAK = "Target opponent reveals their hand. You choose a nonland card from that player's graveyard or hand and exile it.";
const START = " You may cast that card for as long as it remains exiled, and you may spend mana as though it were mana of any color to cast that spell.";
const table = (text: string, hand = [creature('Hand Elk', '{G}', 2, 2), basic('Forest', 'Hand Forest')]): PlayTable =>
  playTable({ hands: [[readCard('Test Leak', 'Sorcery', '{0}', text), sorcery('Own Page', '{1}')], hand], graveyards: [[creature('Own Dead', '{G}', 1, 1)], [creature('Dead Elk', '{G}', 3, 3), basic('Forest', 'Dead Forest')]] });
const offered = (t: PlayTable) => t.asked.flatMap((p) => (p.body.k === 'chooseObjects' && p.body.max > 0 ? [[p.seat, t.names(p.body.from).sort()]] : []));

describe("a card from that player's graveyard or hand", () => {
  it('is chosen by you among what fits in both of them, and nowhere else', () => {
    const from = readFrom(table(LEAK), 'Dead Elk');
    expect(from.offered).toStrictEqual([[0, ['(gone)', 'Hand Elk']]]);   // Dead Elk, exiled since
    expect([from.t.sc.find('Dead Elk').zone, from.t.sc.find('Hand Elk').zone]).toStrictEqual(['exile', 'hand']);
    expect(readFrom(table(LEAK), 'Hand Elk').t.sc.find('Hand Elk').zone).toBe('exile');
  });
  it('also when the hand is empty', () => {
    const t = table(LEAK, []);
    t.cast(0, 'Test Leak', aimAt([1]));
    expect(t.sc.find('Dead Elk').zone).toBe('exile');
  });
  it('may be cast afterwards with mana of any color', () => {
    const { t } = readFrom(table(LEAK + START), 'Dead Elk');
    t.cast(0, 'Dead Elk');
    expect([t.sc.find('Dead Elk').zone, t.sc.find('Dead Elk').controller]).toStrictEqual(['battlefield', 0]);
  });
  it.each([
    "Target opponent reveals their hand. You choose a nonland card from your graveyard or hand and exile it.",
    "You choose a nonland card from that player's graveyard or hand and exile it.",
  ])('not read: %s', (text) => expect(written('Test Leak', 'Sorcery', '{0}', text).extra.every(isAutomatic)).toBe(false));
});

function readFrom(t: PlayTable, card: string) {
  t.cast(0, 'Test Leak', both(aimAt([1]), (p, x) => (p.body.k === 'chooseObjects' && p.body.max > 0 ? pick(card)(p, x) : undefined)));
  return { t, offered: offered(t) };
}

describe('"you may have that player shuffle"', () => {
  const peek = readCard('Test Peek', 'Instant', '{0}', "Look at the top three cards of target player's library, then put them back in any order. You may have that player shuffle.");
  const shuffled = (yes: boolean): number => {
    const t = playTable({ hands: [[peek], []], libraries: [[], [1, 2, 3, 4].map((n) => sorcery('Page ' + n, '{1}'))] });
    return t.cast(0, 'Test Peek', both(aimAt([1]), say(yes))).filter((e) => e.e.k === 'shuffle').length;
  };
  it('is up to you', () => expect([shuffled(true), shuffled(false)]).toStrictEqual([1, 0]));
});
