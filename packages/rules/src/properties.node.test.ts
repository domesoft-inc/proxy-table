// Properties of whole games, over seeded random tables (testing/games.ts, testing/player.ts)
// driven through the public API. One test per property; it loops over its games and names
// the failing seed.
//
// The default run is small, to keep `npm test` quick: RULES_PROPERTY_RUNS=300 npm test plays
// that many games of each kind (see also hiddenGames.node.test.ts).
import { beforeAll, describe, expect, it } from 'vitest';
import type { GameState } from './state.js';
import { play, playDefaults, replay } from './testing/games.js';
import type { Game, Property } from './testing/games.js';
import type { Table } from './testing/harness.js';
import { BRAWLER, CALM, MEDDLING } from './testing/player.js';
import { combatDecks, newTable, TEXT_CARDS } from './testing/table.js';
import { apply } from './engine.js';
import { describe as describeEvent } from './log.js';

/** Cards of TEXT_CARDS whose text has nothing to do on most boards (no -1/-1 counters to remove, no counters to proliferate, no combat phase to end: CR 725.2g). */
const OFTEN_NOTHING: readonly string[] = ['Balm', 'Tide', 'Recall'];

const RUNS = Math.max(1, Number(process.env.RULES_PROPERTY_RUNS ?? '') || 3);
const ACTIONS = 160;

/** The games, played once and read by every test below. */
function lazily<T>(make: () => T): () => T {
  let value: { v: T } | null = null;
  return () => (value ??= { v: make() }).v;
}
const now = (): number => performance.now();
/**
 * The one game the combat check reads. It does not lean on luck: its decks are creatures and
 * lands only and never change with the cards written as text (testing/table.ts combatDeck), and
 * its players attack and block with everything they can (testing/player.ts BRAWLER). It is one of
 * the games, so every other property is checked on it too.
 */
const brawl = lazily((): Game => play({ seed: 77, actions: 2 * ACTIONS, player: BRAWLER, secret: false, now, decks: combatDecks(2) }));
const games = lazily((): Game[] => [
  // Tables that only play, and tables where somebody also types random fixes.
  ...Array.from({ length: RUNS }, (_, i) => play({ seed: 1 + i, actions: ACTIONS, player: CALM, secret: false, now })),
  ...Array.from({ length: RUNS }, (_, i) => play({ seed: 1000 + i, actions: ACTIONS, player: MEDDLING, secret: false, now })),
  brawl(),
]);
const failures = (p: Property): string[] => games().flatMap((g) => g.broken[p]);
const fresh = (g: Game): Table => newTable(g.decks, g.seed);

/** Room for a long run: a game and its two replays take well under a second. */
// Generous on purpose: these games take seconds alone and several times that on a busy machine.
const TIMEOUT = 120_000 + RUNS * 15_000;

describe('random games through the public API: ' + RUNS * 2 + ' games of up to ' + ACTIONS + ' actions, and one of combat', () => {
  beforeAll(() => {
    games();
  }, TIMEOUT);

  it('the random tables really play: lands, spells, combat, triggers, fixes, cancels, refusals', () => {
    const total = (k: string): number => games().reduce((n, g) => n + (g.kinds[k] ?? 0), 0);
    const kinds = new Set(games().flatMap((g) => g.events.map((e) => e.e.k)));
    for (const k of ['zone', 'cast', 'resolve', 'life', 'draw', 'mana', 'fix', 'cancelled', 'mulligan']) expect([...kinds], k).toContain(k);
    expect(total('hint')).toBeGreaterThan(RUNS * 40);
    expect(total('fix') - total('fixRefused')).toBeGreaterThan(RUNS);
    expect(total('fixRefused')).toBeGreaterThan(0);
    expect(Math.max(...games().map((g) => g.table.state.turn.number))).toBeGreaterThan(3);
  });

  it('combat is played: creatures attack, are blocked, and deal damage to creatures and to players', () => {
    const seen = (k: string): number => brawl().events.filter((e) => e.e.k === k).length;
    const counts = Object.fromEntries(['attack', 'block', 'damage', 'life'].map((k) => [k, seen(k)]));
    for (const [k, n] of Object.entries(counts)) expect(n, k + ' events in ' + JSON.stringify(counts)).toBeGreaterThan(2);
    // Creatures died of it, too.
    expect(brawl().events.some((e) => e.e.k === 'zone' && e.e.from === 'battlefield' && e.e.to === 'graveyard')).toBe(true);
  });

  it('the cards written as text are carried out by the engine: targets, searches, reveals, attachments', () => {
    const count = (k: string): number => games().reduce((n, g) => n + g.events.filter((e) => e.e.k === k).length, 0);
    const seen = Object.fromEntries(['target', 'shuffle', 'reveal', 'attach', 'created', 'trigger'].map((k) => [k, count(k)]));
    // Every one of these comes only from an effect the engine executed itself (decks: testing/table.ts TEXT_CARDS).
    for (const [k, n] of Object.entries(seen)) expect(n, k + ' events in ' + JSON.stringify(seen)).toBeGreaterThan(0);
    // And most resolutions are no longer by hand.
    const answers = (k: string): number => games().reduce((n, g) => n + g.steps.filter((s) => s.ok && s.action.t === 'answer' && s.action.answer.k === k).length, 0);
    expect(answers('resolveByHand')).toBeLessThan(count('resolve') / 2);
  });

  it('a card the reader understood does not resolve as nothing every time: its effect is seen', () => {
    // Every resolution of a spell or ability of the cards written as text (testing/table.ts
    // TEXT_CARDS), by card: how often it resolved, and how often it left the game as it was
    // (events.ts 'noEffect'). Read from the log lines, where the object is still named.
    const seen = new Map<string, { resolved: number; nothing: number }>();
    const cardOf = (line: string): string | null => {
      // "Jade Bolt 1 resolves.": the colour word, the card of TEXT_CARDS, the seat.
      const m = /^(?:P\d+'s |(?:The|An) ability of )?\w+ (\w+) \d+(?: ability)? ?(resolves|changes nothing)/.exec(line);
      return m && TEXT_CARDS.some(([name]) => name === m[1]) ? (m[1] as string) : null;
    };
    for (const g of games()) {
      const table = fresh(g);
      const names = Array.from({ length: g.players }, (_, i) => 'P' + i);
      for (const step of g.steps) {
        const r = apply(table.state, table.lib, step.seat, step.action, table.state.v);
        if (!r.ok) continue;
        const before = table.state;
        table.state = r.state;
        for (const e of r.events) {
          if (e.e.k !== 'resolve' && e.e.k !== 'noEffect') continue;
          // The object is gone from the stack once it has resolved: it is named as it was before.
          const card = cardOf(describeEvent(e.e.k === 'resolve' ? before : r.state, table.lib, e, names) ?? '');
          if (card === null) continue;
          const n = seen.get(card) ?? { resolved: 0, nothing: 0 };
          if (e.e.k === 'resolve') n.resolved += 1;
          else n.nothing += 1;
          seen.set(card, n);
        }
      }
    }
    const report = [...seen].map(([card, n]) => card + ' ' + (n.resolved - n.nothing) + '/' + n.resolved).join(', ');
    // The check is real: many different cards resolved, and most of them did something.
    expect(seen.size, report).toBeGreaterThan(Math.min(TEXT_CARDS.length, 10 + RUNS) / 2);
    // No card that resolved several times did nothing every time. One or two resolutions with
    // nothing to do are ordinary play (no card in hand to discard, no counter to remove).
    const dead = [...seen].filter(([card, n]) => n.resolved >= 3 && n.nothing === n.resolved && !OFTEN_NOTHING.includes(card)).map(([card]) => card);
    expect(dead, report).toStrictEqual([]);
    console.info('text cards, resolutions with an effect / all: ' + report);
  }, TIMEOUT);

  it('the invariants hold after every action', () => {
    expect(failures('invariants')).toStrictEqual([]);
  });

  it("every prompt's default answer validates", () => {
    expect(failures('defaults')).toStrictEqual([]);
  });

  it('every action a view offers, and every default, is accepted', () => {
    expect(failures('offered')).toStrictEqual([]);
  });

  it('control always comes back: after every action there is someone to wait for, with a default to take, or the game is over', () => {
    // priority.loop.test.ts makes real loops for the guard; here no action of any table may hang or strand the game.
    expect(failures('control')).toStrictEqual([]);
    expect(Math.max(...games().map((g) => g.slowest)), 'the slowest single action, in ms').toBeLessThan(5000);
  });

  it('event seqs only ever go up, through cancels and fixes', () => {
    expect(failures('seqs')).toStrictEqual([]);
  });

  it('the same seed and the same actions give the same state, hash for hash', () => {
    for (const g of games()) {
      const again = replay(fresh(g), g.steps).hashes;
      expect(again.findIndex((h, i) => h !== g.hashes[i]), 'seed ' + g.seed + ': the first checkpoint where the replay differs').toBe(-1);
      expect(again.length, 'seed ' + g.seed).toBe(g.hashes.length);
    }
  }, TIMEOUT);

  it('a JSON round trip in the middle of a game changes nothing that follows', () => {
    for (const g of games()) {
      const half = Math.floor(g.steps.length / 2);
      const table = fresh(g);
      const first = replay(table, g.steps, 0, half);
      table.state = JSON.parse(JSON.stringify(table.state)) as GameState;
      const all = [...first.hashes, ...replay(table, g.steps, half, g.steps.length, first.accepted).hashes];
      expect(all.findIndex((h, i) => h !== g.hashes[i]), 'seed ' + g.seed + ': the first checkpoint that differs after a round trip at step ' + half).toBe(-1);
      expect(all.length, 'seed ' + g.seed).toBe(g.hashes.length);
    }
  }, TIMEOUT);

  it('the game always ends or keeps moving: from wherever a random table left it, defaults reach the turn after next', () => {
    for (const g of games()) {
      const table: Table = { state: g.table.state, lib: g.table.lib };
      const turn = table.state.turn.number;
      playDefaults(table, (s) => s.turn.number >= turn + 2, 400, 'seed ' + g.seed + ': ');
    }
  }, TIMEOUT);
});
