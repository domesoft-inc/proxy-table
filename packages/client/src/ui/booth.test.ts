// The booth at the table: lines are shown in order, each for long enough to read, and stop when it closes.
import { describe, expect, it } from 'vitest';
import type { BoothLine } from '@proxytable/shared';
import { perform, type Stage } from './booth.js';

describe('a performance', () => {
  const lines: BoothLine[] = [{ who: 'jarvis', text: 'One. Two.' }, { who: 'veronica', text: 'Well. No.' }];
  const stage = () => {
    const log: string[] = [], waits: number[] = [];
    const s: Stage = { show: (line) => void log.push(line ? 'show ' + line.who : 'end'), wait: (ms) => (waits.push(ms), Promise.resolve()) };
    return { s, log, waits };
  };
  it('shows each line in turn, and takes the last one down', async () => {
    const { s, log, waits } = stage();
    await perform(lines, s, () => true);
    expect(log).toEqual(['show jarvis', 'show veronica', 'end']);
    expect(waits).toHaveLength(3);
  });
  it('leaves a longer line up for longer', async () => {
    const { s, waits } = stage();
    await perform([{ who: 'jarvis', text: 'Short.' }, { who: 'jarvis', text: 'A good deal longer than that.' }], s, () => true);
    expect(waits[2]!).toBeGreaterThan(waits[0]!);
  });
  it('drops the rest when the booth is closed', async () => {
    const { s, log } = stage();
    let asked = 0;
    await perform(lines, s, () => asked++ === 0);
    expect(log).toEqual(['show jarvis', 'end']);
  });
});
