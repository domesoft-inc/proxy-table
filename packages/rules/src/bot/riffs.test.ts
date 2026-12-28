import { describe, expect, it } from 'vitest';
import { LINES } from './index.js';
import { VOICES } from './personas.js';
import { RIFFS } from './riffs.js';

describe('the lines a computer player can put together', () => {
  it('come to about 1 MB of different lines, each short enough for the chat', () => {
    let bytes = 0;
    let longest = 0;
    for (const [who, r] of Object.entries(RIFFS)) {
      const voice = VOICES[who]!;
      const moments = Object.keys(LINES).filter((m) => m !== 'notDone') as (keyof typeof voice.lines)[];
      const bodies = new Set([
        ...moments.flatMap((m) => voice.lines[m] ?? LINES[m]),
        ...Object.values(voice.replies).flat(),
        ...Object.values(r.replies).flat(),
      ]);
      const sum = (all: readonly string[]) => all.reduce((n, s) => n + (s ? s.length + 1 : 0), 0);
      const [o, c, b] = [r.openers.length, r.closers.length, bodies.size];
      bytes += sum([...bodies]) * o * c + sum(r.openers) * b * c + sum(r.closers) * b * o;
      const max = (all: Iterable<string>) => Math.max(...[...all].map((s) => s.length));
      longest = Math.max(longest, max(r.openers) + max(bodies) + max(r.closers) + 2);
    }
    expect(bytes).toBeGreaterThan(900_000);
    expect(bytes).toBeLessThan(1.3 * 1024 * 1024);
    expect(longest).toBeLessThan(300);
  });

  it('has at least ten replies of every kind', () => {
    for (const [who, r] of Object.entries(RIFFS)) for (const [heard, more] of Object.entries(r.replies)) expect(new Set([...VOICES[who]!.replies[heard as keyof typeof r.replies], ...more]).size, who + ' ' + heard).toBeGreaterThanOrEqual(10);
  });

  it('has something for every personality', () => {
    expect(Object.keys(RIFFS).sort()).toEqual(Object.keys(VOICES).sort());
  });
});
