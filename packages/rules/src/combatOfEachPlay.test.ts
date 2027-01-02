// "At the beginning of combat on each player's turn", and who "that player" is then (CR 507.1, 603.2b).
import { expect, it } from 'vitest';
import { defaultAnswer, waitingOn } from './index.js';
import { playedWhole, readCard, type PlayTable } from './testing/play.js';
import { basic } from './testing/scenario.js';

const pile = (n: string) => Array.from({ length: 12 }, (_x, i) => basic('Forest', n + i));
/** Plays on by default; the cards each player drew in each beginning of combat, by whose turn it was. */
function drawnIn(t: PlayTable, turns: number): number[][] {
  const out: number[][] = [];
  const last = t.sc.state.turn.number + turns;
  for (let i = 0; i < 2000 && t.sc.state.turn.number < last; i++) {
    const { state } = t.sc;
    const who = waitingOn(state)[0]?.seat ?? 0;
    const next = defaultAnswer(state, t.sc.lib, who);
    if (!next) throw new Error('nothing to do');
    const [step, active] = [state.turn.step, state.turn.active];
    const before = [0, 1, 2].map((s) => state.zones.library[s]?.length ?? 0);
    t.d.act(who, next);
    const after = [0, 1, 2].map((s) => t.sc.state.zones.library[s]?.length ?? 0);
    if (step === 'beginCombat') before.forEach((n, s) => { if (n !== after[s]) out.push([active, s, n - (after[s] ?? 0)]); });
  }
  return out;
}
const table = (text: string): PlayTable => playedWhole({ players: 3, battlefield: [[readCard('Test Drum', 'Enchantment', '{1}', text)]], libraries: [pile('A'), pile('B'), pile('C')] });

it("each player's: whoever's turn it is draws, in every turn", () =>
  expect(drawnIn(table("At the beginning of combat on each player's turn, that player draws a card."), 3)).toEqual([[0, 0, 1], [1, 1, 1], [2, 2, 1]]));
it("each opponent's: not in yours", () =>
  expect(drawnIn(table("At the beginning of combat on each opponent's turn, that player draws a card."), 3)).toEqual([[1, 1, 1], [2, 2, 1]]));
it("\"you\" is its controller in everybody's", () =>
  expect(drawnIn(table("At the beginning of combat on each player's turn, draw a card."), 3)).toEqual([[0, 0, 1], [1, 0, 1], [2, 0, 1]]));
