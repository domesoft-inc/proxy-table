// The card reader's speed, held by counting its work and not by a clock: how many alternatives the
// grammar calls and how many parsers it makes for each text. Both grow at once when a choice stops
// skipping what cannot start with the next word, when a phrase is read again for each alternative
// that begins with it, or when a grammar is made anew inside a parser (grammar/kit.ts).
import type { Card } from '@proxytable/shared';
import { describe, expect, it } from 'vitest';
import { compileCard, learnKeywords, learnNames } from './compile.js';
import { work } from './grammar/kit.js';

const KINDS = ['creature', 'artifact', 'nontoken creature you control', 'Quillfolk you control', 'creature an opponent controls', 'enchantment'];
const DEEDS = [
  'draw a card', 'destroy target K', 'put a +1/+1 counter on target K', '~ deals 2 damage to any target', 'exile target K',
  'create two 1/1 red Quillfolk creature tokens with haste', 'target K gets +2/+2 and gains flying until end of turn', 'each opponent loses 2 life and you gain 2 life',
];
const FRAMES = [
  'When ~ enters, D.', 'Whenever another K dies, D.', '{2}, {T}: D.', 'At the beginning of your upkeep, if you control a K, D.',
  'Whenever ~ attacks, you may pay {1}. If you do, D.', 'Flying, ward {2}\nWhenever you cast an instant or sorcery spell, D.', 'Other Ks get +1/+1 and have vigilance.\n{T}: D.',
];

const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
const card = (name: string, text: string, typeLine: string): Card => ({
  name, text, typeLine, mainType: 'Creature', manaCost: '', cmc: 0, colors: [], colorIdentity: [], layout: 'normal', side: 'front', isToken: false, related: [], printings: [],
});

/** Every frame with every deed and every kind: 336 texts, in a pool where each card has a subtype of its own. */
function cards(): Card[] {
  const out: Card[] = [];
  for (const frame of FRAMES) for (const deed of DEEDS) for (const kind of KINDS) {
    const n = out.length;
    const letters = String.fromCharCode(97 + (n % 26), 97 + (Math.floor(n / 26) % 26));
    const text = capital(frame.replace('D', deed).replace(/\bKs\b/, 'Quillfolk').replace(/\bK\b/g, kind));
    out.push(card('Test Subject ' + letters.toUpperCase(), text, 'Creature — Quillfolk Vor' + letters));
  }
  return out;
}

describe('the work of reading cards', () => {
  it('stays within bounds for each text', () => {
    const pool = cards();
    const keywords = learnKeywords(pool, {});
    const names = learnNames(pool);
    const read = (cards = pool): { tried: number; made: number } => {
      const before = { ...work };
      for (const c of cards) compileCard(c, null, { owner: 0, keywords, names });
      return { tried: (work.tried - before.tried) / pool.length, made: (work.made - before.made) / pool.length };
    };
    // Some before counting, each frame with each deed: a choice sorts its alternatives after a few uses, so what ran earlier in this worker would show.
    read(pool.filter((_c, i) => i % KINDS.length === 0));
    const each = read();
    // About 1,460 tried and 440 made; 17,000 tried without the look at the first word, 8,800
    // tried and 1,750 made without remembered phrases, 3,430 tried before "an object an instruction acts on"
    // (target.ts oneRef) and players were remembered too. A grammar that has grown may raise a bound a little.
    expect(each.tried).toBeLessThan(2000);
    expect(each.made).toBeLessThan(600);
  });
});
