import { describe, expect, it } from 'vitest';
import { parseBotLines, sampleBotLines } from './botLines.js';

describe('a file of more lines', () => {
  const file = '# ours\nrude hello | One.\nrude hello | Two.\nrude reply insult | Three.\nnobody hello | Four.\nrude nothing | Five.\nno bar here';

  it('reads each line for itself and leaves out what it does not know', () => {
    expect(parseBotLines(file)).toEqual({ rude: { hello: ['One.', 'Two.'], 'reply insult': ['Three.'] } });
  });

  it('gives a game a part no longer than asked', () => {
    const all = parseBotLines(file);
    expect(parseBotLines(sampleBotLines(all, 1000, () => 0))).toEqual(all);
    expect(sampleBotLines(all, 40, () => 0).length).toBeLessThanOrEqual(40);
  });
});
