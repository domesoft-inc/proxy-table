// Performance: a late-game table (four players, sixty permanents each) played for 1,000
// actions by the random table, which builds the mover's view before every action; every
// fifth action all four views are built and timed, as a server would after each. The budget is generous (CI machines differ); the measured time is in the test name's
// duration and in the assertion messages.
import { describe, expect, it } from 'vitest';
import { apply } from './engine.js';
import { driver, type Table } from './testing/harness.js';
import { CALM, Dice, randomMove } from './testing/player.js';
import type { CardSpec, Placement } from './testing/scenario.js';
import { placed, scenario } from './testing/scenario.js';
import { stockDeck } from './testing/table.js';
import { viewFor } from './view.js';

const PLAYERS = 4;
const PERMANENTS = 60;
const ACTIONS = 300;
// About 4 s alone on the machine it was written on. The budget only catches a gross slowdown, so a
// busy or slower machine does not fail it.
const BUDGET_MS = 30_000;

/** Sixty permanents for a seat: 24 lands, the rest creatures and artifacts of the stock deck, some tapped or with counters. */
function board(seat: number): Placement[] {
  const deck = stockDeck(seat).filter((c) => !c.commander);
  const lands = deck.filter((c) => c.card.typeLine.startsWith('Basic Land'));
  const others = deck.filter((c) => !c.card.typeLine.startsWith('Basic Land') && !/Instant|Sorcery/.test(c.card.typeLine) && !c.card.typeLine.startsWith('Legendary'));
  const out: Placement[] = [];
  for (let i = 0; i < 24; i++) out.push(lands[i % lands.length] as CardSpec);
  for (let i = 0; out.length < PERMANENTS; i++) {
    const spec = others[i % others.length] as CardSpec;
    out.push(i % 7 === 0 ? placed(spec, { counters: { '+1/+1': 1 } }) : i % 5 === 0 ? placed(spec, { tapped: true }) : spec);
  }
  return out;
}

describe('performance', () => {
  it(PLAYERS + ' players with ' + PERMANENTS + ' permanents each: ' + ACTIONS + ' actions and their views within ' + BUDGET_MS / 1000 + ' s', () => {
    const seats = Array.from({ length: PLAYERS }, (_, seat) => seat);
    const sc = scenario({
      players: PLAYERS, seed: 42,
      battlefield: seats.map(board),
      hands: seats.map((s) => stockDeck(s).filter((c) => !c.commander).slice(20, 27)),
      libraries: seats.map((s) => stockDeck(s).filter((c) => !c.commander)),
      command: seats.map((s) => stockDeck(s).filter((c) => c.commander)),
    });
    const t: Table = sc;
    expect(viewFor(t.state, t.lib, null).battlefield).toHaveLength(PLAYERS * PERMANENTS);
    driver(t);
    const dice = new Dice(42, 1);
    let applyMs = 0;
    let viewMs = 0;
    let slowest = 0;
    let accepted = 0;
    let viewed = 0;
    const started = performance.now();
    let n = 0;
    for (; n < ACTIONS; n++) {
      const move = randomMove(t, dice, CALM);
      if (move === null) break;
      const t0 = performance.now();
      const r = apply(t.state, t.lib, move.seat, move.action, t.state.v);
      applyMs += performance.now() - t0;
      slowest = Math.max(slowest, performance.now() - t0);
      if (!r.ok) continue;
      accepted += 1;
      t.state = r.state;
      // The mover's view is built by randomMove; every fifth action, time everyone's.
      if (accepted % 5 !== 0) continue;
      const t2 = performance.now();
      for (const seat of seats) viewFor(t.state, t.lib, seat);
      viewMs += performance.now() - t2;
      viewed += 1;
    }
    const total = performance.now() - started;
    const report = n + ' actions (' + accepted + ' accepted) in ' + Math.round(total) + ' ms: apply ' + (applyMs / n).toFixed(2) + ' ms each (slowest ' + slowest.toFixed(1)
      + ' ms), four views ' + (viewMs / Math.max(1, viewed)).toFixed(2) + ' ms a time';
    if (process.env.RULES_PERF_REPORT) throw new Error(report);
    expect(n, report).toBe(ACTIONS);
    expect(total, report).toBeLessThan(BUDGET_MS);
    expect(slowest, report).toBeLessThan(5000);
  }, 180_000);
});
