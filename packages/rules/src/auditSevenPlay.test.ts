// Faults found by a seventh round of reading what the reader calls automatic against the card's words, and of
// playing it. One play for each, with invented cards, on a table that throws as soon as anything is left to the players.
import { expect, it } from 'vitest';
import { fight, pick, playedWhole, readCard } from './testing/play.js';
import type { CardSpec } from './testing/scenario.js';
import { basic } from './testing/scenario.js';

const woods = (): CardSpec[] => Array.from({ length: 12 }, (_x, i) => basic('Forest', 'Spare Wood ' + i));
const libraries = (): CardSpec[][] => [woods(), woods()];
const bear = (name: string, pt = '2/2', kind = 'Bear'): CardSpec => readCard(name, 'Creature — ' + kind, '{G}', '', pt);

it('"if a creature dealt damage by enchanted creature this turn would die, exile it instead": also when both die at once (CR 614.4, 704.3)', () => {
  for (const [host, left] of [['3/3', ['Test Host']], ['3/2', []]] as const) {
    const t = playedWhole({
      libraries: libraries(),
      battlefield: [[bear('Test Host', host), readCard('Test Brand', 'Enchantment — Aura', '{R}', 'Enchant creature\nIf a creature dealt damage by enchanted creature this turn would die, exile it instead.')], [bear('Test Prey', '2/2')]],
    });
    t.sc.find('Test Brand').attachedTo = { obj: t.sc.id('Test Host') };
    fight(t, [['Test Host', 1]], [['Test Prey', 'Test Host']]);
    expect([t.names(t.sc.state.zones.exile), t.names(t.sc.state.zones.graveyard[1] ?? []), t.names(t.sc.state.zones.battlefield).filter((n) => n === 'Test Host')]).toStrictEqual([['Test Prey'], [], left]);
  }
});

it('"for each card type, you may put a card of that type from among the revealed cards into your hand": kindred is a card type (CR 205.2a, 308)', () => {
  const t = playedWhole({
    libraries: [[readCard('Test Lore', 'Kindred Instant — Elf', '{1}', 'Draw a card.'), readCard('Test Spark', 'Instant', '{1}', 'Draw a card.'), ...woods()], woods()],
    hands: [[readCard('Test Caller', 'Sorcery', '{G}', 'Reveal the top four cards of your library. For each card type, you may put a card of that type from among the revealed cards into your hand. Put the rest on the bottom of your library in a random order.')], []],
  });
  t.cast(0, 'Test Caller', pick('Test Lore', 'Test Spark'));
  expect(t.names(t.sc.state.zones.hand[0] ?? [])).toStrictEqual(['Test Lore', 'Test Spark']);
});
