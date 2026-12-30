import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';
import { defaultAnswer, waitingOn } from './engine.js';

const walker = written('Wanderer', 'Legendary Planeswalker — Gold', '{W}', 'No more than one creature can attack this planeswalker each combat.', { loyalty: '9' });
const ox = (tag: string) => written(tag, 'Creature — Ox', '{1}{G}', '', { pt: '2/2' });

describe('only so many may attack it (CR 508.1c)', () => {
  it('refuses a second attacker', () => {
    const t = playTable({ hands: [[], []], battlefield: [[ox('A'), ox('B')], [walker]] });
    t.sc.find('Wanderer').counters.loyalty = 9;
    const attack = (names: string[]) => () => {
      for (let i = 0; i < 100; i++) {
        const waiting = waitingOn(t.sc.state)[0]!;
        const next = defaultAnswer(t.sc.state, t.sc.lib, waiting.seat)!;
        const prompt = next.t === 'answer' ? t.sc.state.pending?.prompts.find((p) => p.id === next.prompt) : undefined;
        if (prompt?.body.k === 'attackers') {
          t.d.act(waiting.seat, { t: 'answer', prompt: prompt.id, answer: { k: 'attackers', attacks: names.map((n) => ({ id: t.sc.id(n), target: { obj: t.sc.id('Wanderer') } })) } });
          return;
        }
        t.d.act(waiting.seat, next);
      }
    };
    expect(attack(['A', 'B'])).toThrow(/can attack/);
    expect(attack(['A'])).not.toThrow();
  });
});
