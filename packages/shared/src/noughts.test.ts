import { describe, expect, it } from 'vitest';
import { applyAction, freshProfile } from './progress/profile.js';
import { blankNoughts, botMove, outcome, play, toMove, type Noughts } from './noughts.js';

describe('tic-tac-toe', () => {
  it('takes turns, refuses a taken place and sees a win and a draw', () => {
    let board = blankNoughts();
    for (const at of [0, 3, 1, 4]) board = play(board, at)!;
    expect(toMove(board)).toBe('X');
    expect(play(board, 0)).toBeNull();
    board = play(board, 2)!;
    expect(outcome(board)).toBe('X');
    expect(play(board, 8)).toBeNull();
    expect(outcome(['X', 'O', 'X', 'X', 'O', 'O', 'O', 'X', 'X'])).toBe('draw');
  });
  it('pays 10 for beating the easy computer and 50 for the hard one or a friend', () => {
    const p = freshProfile();
    for (const beat of ['easy', 'hard', 'friend'] as const) applyAction(p, { k: 'ttt', beat }, 0, () => 0.5);
    expect(p.rolls).toBe(110);
  });
  it('never loses when the computer is not careless', () => {
    // Every line of play against it.
    const walk = (board: Noughts, bot: 'X' | 'O'): void => {
      const done = outcome(board);
      if (done) return void expect([bot, 'draw']).toContain(done);
      if (toMove(board) === bot) return walk(play(board, botMove(board, 0, () => 0.5))!, bot);
      for (let at = 0; at < 9; at++) if (!board[at]) walk(play(board, at)!, bot);
    };
    walk(blankNoughts(), 'O');
    walk(blankNoughts(), 'X');
  }, 30_000);
});
