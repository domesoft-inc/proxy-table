// The booth at the table: lines are shown and said in order, each for long enough, and stop when it closes.
import { describe, expect, it } from 'vitest';
import type { BoothLine } from '@proxytable/shared';
import { perform, type Stage } from './booth.js';

describe('a performance', () => {
  const lines: BoothLine[] = [{ who: 'jarvis', text: 'One. Two.' }, { who: 'veronica', text: 'Well. No.' }];
  const stage = (aloud: () => Promise<boolean> = () => Promise.resolve(false)) => {
    const log: string[] = [], waits: number[] = [];
    const s: Stage = { show: (line) => void log.push(line ? 'show ' + line.who : 'end'), say: aloud, wait: (ms) => (waits.push(ms), Promise.resolve()) };
    return { s, log, waits };
  };
  it('shows each line in turn, and takes the last one down', async () => {
    const { s, log, waits } = stage();
    await perform(lines, s, () => true);
    expect(log).toEqual(['show jarvis', 'show veronica', 'end']);
    // Each long enough to read, and her pause before the answer.
    expect(waits.reduce((a, b) => a + b, 0)).toBe(2 * 1_400 + 60 * (lines[0]!.text.length + lines[1]!.text.length) + 750);
  });
  it('leaves a longer line up for longer', async () => {
    const { s, waits } = stage();
    await perform([{ who: 'jarvis', text: 'Short.' }, { who: 'jarvis', text: 'A good deal longer than that.' }], s, () => true);
    expect(waits[3]!).toBeGreaterThan(waits[0]!);
  });
  it('goes on sooner when it was heard, and is not stopped by a voice that fails', async () => {
    const silent = stage(), heard = stage(() => Promise.resolve(true)), broken = stage(() => Promise.reject(new Error('no')));
    for (const { s } of [silent, heard, broken]) await perform(lines, s, () => true);
    expect(heard.waits.length).toBeLessThan(silent.waits.length);
    expect(broken.waits).toEqual(silent.waits);
    expect(broken.log).toEqual(['show jarvis', 'show veronica', 'end']);
  });
  it('drops the rest when the booth is closed', async () => {
    const { s, log } = stage();
    let asked = 0;
    await perform(lines, s, () => asked++ === 0);
    expect(log).toEqual(['show jarvis', 'end']);
  });
});
