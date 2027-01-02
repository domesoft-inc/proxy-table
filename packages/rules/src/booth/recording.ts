// What is recorded of the lines (docs/BOOTH.md): every sentence of his and every line of hers that holds
// no name, in each of its variations, with every number it is likely to need. Pure.
import type { Kind } from './booth.js';
import { CALLS, ROASTS, type Voice } from './lines.js';

/**
 * The parts of a line that are said one after the other. His sentences are recorded one by one, so that
 * the ones with a name in them can be left out; hers have none, and the pauses in them are the joke.
 */
export const heard = (who: Voice, text: string): string[] =>
  who === 'veronica' ? [text] : (text.match(/[^.!?]+[.!?]+/g) ?? [text]).map((s) => s.trim()).filter((s) => s !== '');

const upTo = (from: number, to: number): string[] => Array.from({ length: to - from + 1 }, (_, i) => String(from + i));
const WORDS = ['Two', 'Three', 'Four', 'Five', 'Six'];
const TIMES = ['second', 'third', 'fourth', 'fifth', 'sixth'];
/** {n} for each kind that has one. A number beyond these is read and not heard. */
const N: Partial<Record<Kind, readonly string[]>> = {
  start: WORDS, commanderAgain: TIMES, bomb: upTo(6, 12), wipe: upTo(4, 24), hit: upTo(5, 9), bigHit: upTo(10, 40), draw: upTo(5, 12), tokens: upTo(6, 20), grudge: upTo(4, 10), pest: upTo(4, 9), out: upTo(2, 5), outAlone: upTo(2, 5),
};
const LIFE: Partial<Record<Kind, readonly string[]>> = { danger: upTo(1, 10), quiet: upTo(30, 50) };

const variations = (text: string): string[] => {
  const some = /\[([^\]]*)\]/.exec(text);
  return some ? some[1]!.split('|').flatMap((one) => variations(text.replace(some[0], () => one))) : [text];
};
const numbers = (text: string, kind: Kind): string[] =>
  text.includes('{n}') ? (N[kind] ?? []).flatMap((n) => numbers(text.replaceAll('{n}', n), kind))
    : text.includes('{life}') ? (LIFE[kind] ?? upTo(1, 45)).map((n) => text.replaceAll('{life}', n)) : [text];

/** All of it, each thing once. */
export function toRecord(): { who: Voice; text: string }[] {
  const out = new Map<string, { who: Voice; text: string }>();
  for (const [who, book] of [['jarvis', CALLS], ['veronica', ROASTS]] as const)
    for (const [kind, lines] of Object.entries(book) as [Kind, readonly string[]][])
      for (const line of lines)
        for (const whole of variations(line.replace(/^!?(\?\w+ )?/, '')))
          for (const part of heard(who, whole)) for (const text of numbers(part, kind)) if (!text.includes('{')) out.set(who + text, { who, text });
  return [...out.values()];
}
