// Stacks against single tokens (testing/swarmCheck.ts) for the words the tests of this package use: a few of them every time, in a
// fixed order, and up to fifteen times as many in the nightly run (RULES_PROPERTY_RUNS).
import { globSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import { byChance, DEEDS, differs, play, wordingsIn, type Way, type Wording } from './testing/swarmCheck.js';

const RUNS = Math.min(15, Math.max(1, Number(process.env.RULES_PROPERTY_RUNS) || 1));
const WORDINGS = 30 * RUNS;
const WAYS: readonly Way[] = ['beside', 'own', 'given', 'spell'];
/** A stack that deals damage is one source, and its player loses life once. What is right for many at once is not settled (docs/RULES-ENGINE.md section 2.7). */
const OPEN = /whenever (?:an opponent|a player|you|one or more (?:opponents|players)) loses? life/i;

it('a stack does what as many single tokens do', { timeout: 60_000 + RUNS * 60_000 }, () => {
  const here = dirname(fileURLToPath(import.meta.url));
  const seen = new Map<string, Wording>();
  for (const f of globSync('**/*.test.ts', { cwd: here }).sort()) {
    if (f.includes('swarmWordings')) continue;
    for (const w of wordingsIn(readFileSync(join(here, f), 'utf8'))) if (!byChance(w.text) && !OPEN.test(w.text)) seen.set(w.type.split(' ')[0] + '|' + w.text, w);
  }
  const all = [...seen.values()];
  expect(all.length).toBeGreaterThan(1000);
  // Spread over all the files, the same ones each time; each word meets three of the deeds in each way, all of them in turn.
  const step = Math.max(1, Math.floor(all.length / WORDINGS));
  const wrong: unknown[] = [];
  let plays = 0;
  for (let i = 0, k = 0; i < all.length; i += step, k++) {
    const w = all[i] as Wording;
    for (const way of WAYS) for (let j = 0; j < 3; j++) {
      const deed = DEEDS[(k * 3 + j) % DEEDS.length]!;
      const stack = play(w, way, deed, 8, true);
      if (!stack) continue;
      const single = play(w, way, deed, 8, false);
      plays++;
      const d = single ? differs(stack, single) : 'only the stack could';
      if (d !== null) wrong.push({ way, deed, text: w.text, d });
    }
  }
  expect(wrong).toEqual([]);
  expect(plays).toBeGreaterThan(WORDINGS);
});
