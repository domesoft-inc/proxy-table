import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';

const orrery = written('Orrery', 'Artifact', '{3}', 'Whenever you scry or surveil, look at the top card of your library. You may cast that card without paying its mana cost. Do this only once each turn.');
const peek = written('Peek', 'Sorcery', '{U}', 'Scry 1.');
const heal = written('Heal', 'Sorcery', '{W}', 'You gain 3 life.');

describe('casting after a scry, once a turn (CR 701.22, 603.2h)', () => {
  it('casts the first time and is not offered again', () => {
    const t = playTable({ hands: [[peek, written('Peek Again', 'Sorcery', '{U}', 'Scry 1.')], []], battlefield: [[orrery], []], libraries: [[heal, heal, heal], []] });
    const yes = (p: import('./prompts.js').Prompt): import('./prompts.js').Answer | undefined => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined);
    t.cast(0, 'Peek', yes);
    expect(t.sc.state.players[0]!.life).toBe(43);
    t.cast(0, 'Peek Again', yes);
    expect(t.sc.state.players[0]!.life).toBe(43);
  });
});
