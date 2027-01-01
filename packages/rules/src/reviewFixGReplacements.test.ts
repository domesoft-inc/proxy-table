// What takes the place of a card's way to a graveyard (text/grammar/replacementAuras.ts, replacementSweep.ts): shown where the card says so, and from where.
import { describe, expect, it } from 'vitest';
import type { GameEvent } from './events.js';
import { aimAt, both, playedWhole, readCard } from './testing/play.js';
import { basic, creature, placed } from './testing/scenario.js';

const deck = Array.from({ length: 6 }, () => basic('Forest'));
const ox = creature('Test Ox', '{1}', 2, 2);
const shown = (events: GameEvent[]): number => events.filter((e) => e.e.k === 'reveal' && e.e.to === 'all').length;
const choice = (n: number) => (p: { body: { k: string } }) => (p.body.k === 'replacement' ? { k: 'replacement' as const, choice: n } : undefined);

describe('a card that is revealed as it goes to the library instead', () => {
  it('cards of the enchanted player (CR 701.20a)', () => {
    const wheel = readCard('Test Wheel', 'Enchantment — Aura', '{1}', "Enchant player\nIf a card would be put into enchanted player's graveyard from anywhere, instead that card is revealed and put on the bottom of that player's library.");
    const mill = readCard('Test Mill', 'Sorcery', '{1}', 'Target player mills two cards.');
    const t = playedWhole({ hands: [[wheel, mill], []], libraries: [deck, [ox, basic('Island'), ...deck]] });
    t.cast(0, 'Test Wheel', aimAt([1]));
    const events = t.cast(0, 'Test Mill', aimAt([1]));
    expect([shown(events), t.names(t.sc.state.zones.library[1] ?? []).slice(0, 2).sort()]).toStrictEqual([2, ['Island', 'Test Ox']]);
    // Hidden again once it lies there.
    expect(t.sc.find('Test Ox').revealedTo).not.toBe('all');
  });
  it('a discarded card put on top, and only then', () => {
    const keep = readCard('Test Keep', 'Enchantment', '{1}', 'If a spell or ability an opponent controls causes you to discard a card, you may reveal that card and put it on top of your library instead of putting it anywhere else.');
    const rot = readCard('Test Rot', 'Instant', '{1}', 'Target player discards a card.');
    const seen = [0, 1].map((n) => {
      const t = playedWhole({ battlefield: [[keep], []], hands: [[ox], [rot]], libraries: [deck, deck], turn: { active: 1 } });
      const events = t.cast(1, 'Test Rot', both(aimAt([0]), choice(n)));
      return [shown(events), t.sc.find('Test Ox').zone];
    });
    expect(seen).toStrictEqual([[1, 'library'], [0, 'graveyard']]);
  });
});

describe('"would be put into a graveyard", on top of the library instead', () => {
  const discarded = (from: string) => {
    const moth = readCard('Test Moth', 'Creature — Moth', '{1}', 'If ~ would be put into a graveyard' + from + ", you may put it on top of its owner's library instead.", '1/1');
    const rot = readCard('Test Rot', 'Sorcery', '{1}', 'Target player discards a card.');
    const doom = readCard('Test Doom', 'Instant', '{1}', 'Destroy target creature.');
    const hand = playedWhole({ hands: [[moth], [rot]], libraries: [deck, deck], turn: { active: 1 } });
    hand.cast(1, 'Test Rot', both(aimAt([0]), choice(0)));
    const board = playedWhole({ battlefield: [[placed(moth, {})], []], hands: [[], [doom]], libraries: [deck, deck], turn: { active: 1 } });
    board.cast(1, 'Test Doom', both(aimAt(['Test Moth']), choice(0)));
    return [hand.sc.find('Test Moth').zone, board.sc.find('Test Moth').zone];
  };
  it('works from the battlefield alone unless it says "from anywhere" (CR 113.6)', () => {
    expect([discarded(''), discarded(' from anywhere')]).toStrictEqual([['graveyard', 'library'], ['library', 'library']]);
  });
});
