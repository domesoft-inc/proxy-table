import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';

const rod = written('Rod', 'Artifact', '{2}', 'When this artifact enters, you may exile an instant card from your hand.\n{2}, {T}: You may copy the exiled card. If you do, you may cast the copy without paying its mana cost.');
const heal = written('Healt', 'Instant', '{W}', 'You gain 3 life.');

describe('casting a copy of the exiled card (CR 707.12)', () => {
  it('leaves the card exiled and resolves the copy', () => {
    const t = playTable({ hands: [[rod, heal], []], battlefield: [[], []] });
    const answer = (p: import('./prompts.js').Prompt) => (p.body.k === 'yesNo' ? { k: 'yesNo' as const, yes: true } : p.body.k === 'chooseObjects' && p.body.max > 0 ? { k: 'chooseObjects' as const, objs: p.body.from.slice(0, 1) } : undefined);
    t.cast(0, 'Rod', answer);
    t.activate(0, 'Rod', 1, answer);
    t.settle(answer);
    expect([t.sc.state.players[0]!.life, t.sc.state.zones.exile.length, t.sc.state.zones.stack.length]).toEqual([43, 1, 0]);
  });
});
