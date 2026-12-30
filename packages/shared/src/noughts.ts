// Tic-tac-toe: the board, who has won, the computer's move, and the messages of an online game. Pure.

export type Mark = 'X' | 'O';
/** Pizza Rolls for a win, by who was beaten. Two on one screen pays nothing. */
export const NOUGHTS_PAYS = { easy: 10, hard: 50, friend: 50 } as const;
export type NoughtsFoe = keyof typeof NOUGHTS_PAYS;
/** Nine places, row by row; '' where nobody has played. */
export type Noughts = readonly (Mark | '')[];
export const blankNoughts = (): Noughts => Array<''>(9).fill('');

const LINES = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]] as const;

export function winningLine(board: Noughts): readonly number[] | null {
  return LINES.find(([a, b, c]) => board[a] !== '' && board[a] === board[b] && board[a] === board[c]) ?? null;
}

/** The winner, 'draw' for a full board with none, or null while there is still a game. */
export function outcome(board: Noughts): Mark | 'draw' | null {
  const line = winningLine(board);
  if (line) return board[line[0]!] as Mark;
  return board.includes('') ? null : 'draw';
}

/** X goes first. */
export const toMove = (board: Noughts): Mark => (board.filter(Boolean).length % 2 === 0 ? 'X' : 'O');

/** The board with that move made, or null where it cannot be. */
export function play(board: Noughts, at: number): Noughts | null {
  if (!Number.isInteger(at) || at < 0 || at > 8 || board[at] !== '' || outcome(board)) return null;
  return board.map((v, i) => (i === at ? toMove(board) : v));
}

/** What the board is worth to whoever is to move: a sooner win counts for more. */
function worth(board: Noughts): number {
  const done = outcome(board);
  const left = board.filter((v) => !v).length;
  if (done) return done === 'draw' ? 0 : -(left + 1);
  return Math.max(...board.flatMap((v, i) => (v ? [] : [-worth(play(board, i)!)])));
}

/** The computer's move. `careless`: how often (0 to 1) it just plays anywhere. */
export function botMove(board: Noughts, careless: number, random: () => number): number {
  const free = board.flatMap((v, i) => (v ? [] : [i]));
  let choices = free;
  if (random() >= careless) {
    const scored = free.map((i) => -worth(play(board, i)!));
    const best = Math.max(...scored);
    choices = free.filter((_, k) => scored[k] === best);
  }
  return choices[Math.floor(random() * choices.length)]!;
}

export type NoughtsClientMsg =
  | { t: 'ttt'; a: 'list' }
  | { t: 'ttt'; a: 'open'; name: string; playerId: string; key?: string }
  | { t: 'ttt'; a: 'sit'; table: string; name: string; playerId: string; key?: string }
  | { t: 'ttt'; a: 'play'; at: number }
  | { t: 'ttt'; a: 'again' }
  | { t: 'ttt'; a: 'leave' };

export type NoughtsServerMsg =
  | { t: 'tttTables'; tables: { id: string; names: string[] }[] }
  /** `mark`: what this seat plays in the game on the board. */
  | { t: 'tttTable'; id: string; seat: number; mark: Mark; names: string[]; here: boolean[]; board: Noughts }
  | { t: 'tttError'; text: string };
