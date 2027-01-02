import { describe, expect, it } from 'vitest';
import { LOTS, TABLE_GAMES, chessMoves, cleanOptions, gammonMoves, held, solve, worthOf, wealth, type ChessState, type Face, type Options, type PokerState, type TableGame } from './index.js';

/** The same run of chance every time. */
export function seeded(seed: number): () => number {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}
/** Plays a game out between computers, checking what each sees on the way. */
function playOut(game: TableGame, players: number, options: Options, seed: number, most: number, each?: (s: any) => void): any {
  const random = seeded(seed);
  let s = game.deal(players, cleanOptions(game, options)!, random);
  game.bots?.(s, Array.from({ length: players }, (_, i) => i));
  let n = 0;
  for (; n < most && !game.over(s); n++) {
    const auto = game.auto?.(s) ?? null;
    if (auto !== null) {
      game.step!(s, random);
      continue;
    }
    const [seat] = game.turn(s);
    if (seat === undefined) break;
    const move = game.bot(s, seat, random);
    // The table plays each move on a copy. Copying is most of the time of a long game, so here it is every ninth.
    if (n % 9 === 0) s = structuredClone(s);
    const refused = game.play(s, seat, move, random);
    if (refused) throw new Error(`${game.kind}: ${refused} ${JSON.stringify(move)}`);
    if (n % 9 === 0) JSON.stringify([game.see(s, seat), game.see(s, null)]);
    each?.(s);
  }
  return { s, n };
}

describe('every table game', () => {
  const quick: Record<string, Options> = { go: { size: 9, level: 1 }, chess: { level: 1 } };
  for (const game of Object.values(TABLE_GAMES).filter((g) => !g.cash && !g.noBots)) {
    it(`${game.name} is played to its end by any number of computers`, () => {
      for (const players of game.seats) {
        const { s, n } = playOut(game, players, quick[game.kind] ?? {}, 11 + players, 9000);
        // Monopoly may go on for ever.
        if (!game.over(s)) expect([game.kind, n]).toEqual(['monopoly', 9000]);
      }
    }, 60_000);
    it(`${game.name} refuses nonsense and survives it`, () => {
      const s = game.deal(game.seats.at(-1)!, cleanOptions(game, {})!, seeded(3));
      for (const move of [null, {}, [], [99, -4], { do: 'zz' }, { at: -1 }, 'x', 1e9, { do: 'play', card: -1 }, { do: 'bid', amount: 1e9 }]) for (const seat of [0, 1]) {
        const copy = structuredClone(s);
        if (['candyland', 'hippos'].includes(game.kind)) continue;
        let refused: string | void = 'It threw: the table takes that for a refusal.';
        try {
          refused = game.play(copy, seat, move, seeded(1));
        } catch {
          // As above.
        }
        if (!refused) expect(JSON.stringify(copy)).toBe(JSON.stringify(s));
      }
    });
  }
  it('takes every choice of every option', () => {
    for (const game of Object.values(TABLE_GAMES)) for (const o of game.options) for (const { value } of o.choices) expect(cleanOptions(game, { [o.id]: value })?.[o.id]).toBe(value);
    expect(cleanOptions(TABLE_GAMES.go, { size: 10 })).toBeNull();
  });
});

describe('poker', () => {
  const card = (rank: number, suit: number): number => suit * 13 + (rank === 14 ? 0 : rank - 1);
  it('ranks hands', () => {
    const hands = [
      [card(14, 0), card(12, 1), card(9, 2), card(5, 3), card(3, 0)], [card(9, 0), card(9, 1), card(4, 2), card(5, 3), card(3, 0)], [card(9, 0), card(9, 1), card(4, 2), card(4, 3), card(3, 0)],
      [card(9, 0), card(9, 1), card(9, 2), card(4, 3), card(3, 0)], [card(14, 0), card(2, 1), card(3, 2), card(4, 3), card(5, 0)], [card(6, 0), card(2, 1), card(3, 2), card(4, 3), card(5, 0)],
      [card(14, 0), card(2, 0), card(9, 0), card(4, 0), card(5, 0)], [card(9, 0), card(9, 1), card(9, 2), card(4, 3), card(4, 0)], [card(9, 0), card(9, 1), card(9, 2), card(9, 3), card(4, 0)], [card(14, 0), card(13, 0), card(12, 0), card(11, 0), card(10, 0)],
    ].map(worthOf);
    expect([...hands].sort((a, b) => a - b)).toEqual(hands);
    expect(new Set(hands).size).toBe(hands.length);
  });
  for (const kind of ['holdem', 'omaha', 'stud', 'draw'] as const) it(`${kind} neither makes nor loses a chip, and hides what is face down`, () => {
    const game = TABLE_GAMES[kind];
    const random = seeded(5);
    const s: PokerState = game.deal(6, cleanOptions(game, { bots: 0 })!, random);
    for (const [seat, chips] of [[0, 700], [2, 300], [3, 1200], [5, 90]] as const) game.cash!.join(s, seat, chips);
    const all = (): number => s.p.reduce((sum, p) => sum + (p?.chips ?? 0) + (s.phase === 'show' || s.phase === 'wait' ? 0 : p?.put ?? 0), 0);
    let hands = 0;
    for (let n = 0; n < 1500 && hands < 40; n++) {
      if (game.auto!(s) !== null) {
        if (s.phase === 'show') hands++;
        game.step!(s, random);
      } else if (s.turn === null) break;
      else expect(game.play(s, s.turn, game.bot(s, s.turn, random), random)).toBeUndefined();
      expect(all()).toBe(2290);
      if (!s.shown) for (const [i, p] of (game.see(s, 0) as PokerState).p.entries()) if (i && p) expect(p.cards.every((c, k) => c === null || p.up[k])).toBe(true);
    }
    expect(hands).toBeGreaterThan(1);
  }, 60_000);
  it('goes on when someone walks off in the middle of a hand', () => {
    const game = TABLE_GAMES.holdem;
    const random = seeded(9);
    const s: PokerState = game.deal(6, cleanOptions(game, { bots: 0 })!, random);
    for (const seat of [0, 1, 2]) game.cash!.join(s, seat, 500);
    game.step!(s, random);
    game.cash!.quit(s, s.turn!);
    game.cash!.quit(s, s.turn!);
    expect(s.phase).toBe('show');
    expect(s.p.reduce((sum, p) => sum + (p?.won ?? 0), 0)).toBe(15);
  });
});

describe('chess', () => {
  const count = (s: ChessState, deep: number): number => {
    if (!deep) return 1;
    let sum = 0;
    for (const m of chessMoves(s)) {
      const copy = { ...structuredClone(s), past: [], quiet: 0 };
      TABLE_GAMES.chess.play(copy, s.turn, m, Math.random);
      sum += count(copy, deep - 1);
    }
    return sum;
  };
  // The known numbers of positions after so many moves.
  it('knows every move from the start', () => {
    expect(count(TABLE_GAMES.chess.deal(2, { level: 1 }, Math.random), 3)).toBe(8902);
  }, 60_000);
  it('knows castling, taking in passing and promotion', () => {
    const cells = [...'r3k2rp1ppqpb1bn2pnp13PN31p2P32N2Q1pPPPBBPPPR3K2R'].flatMap((c) => (/\d/.test(c) ? Array<number>(Number(c)).fill(0) : ['PNBRQK'.indexOf(c) + 1 || 'pnbrqk'.indexOf(c) + 9]));
    expect(cells).toHaveLength(64);
    const s = { ...TABLE_GAMES.chess.deal(2, { level: 1 }, Math.random), cells, past: [] } as ChessState;
    expect([count(s, 1), count(s, 2)]).toEqual([48, 2039]);
  }, 60_000);
  it('ends with a mate', () => {
    const s = TABLE_GAMES.chess.deal(2, { level: 1 }, Math.random);
    for (const [i, m] of [[53, 45], [12, 28], [54, 38], [3, 39]].entries()) expect(TABLE_GAMES.chess.play(s, i % 2, m, Math.random)).toBeUndefined();
    expect(s.end).toEqual({ winners: [1], why: 'Checkmate' });
    expect(s.log.at(-1)).toBe('Qh4#');
  });
});

describe('the others', () => {
  it('Go takes stones, knows ko and counts', () => {
    const go = TABLE_GAMES.go;
    const s = go.deal(2, { size: 9, level: 1 }, Math.random);
    const at = (x: number, y: number): number => y * 9 + x;
    for (const [i, p] of [at(1, 0), at(2, 0), at(0, 1), at(3, 1), at(1, 2), at(2, 2), at(2, 1), at(1, 1)].entries()) expect(go.play(s, i % 2, { at: p }, Math.random)).toBeUndefined();
    expect(s.took).toEqual([0, 1]);
    expect(go.play(s, 0, { at: at(2, 1) }, Math.random)).toContain('ko');
  });
  it('backgammon makes you play both dice where you can', () => {
    const points = Array<number>(26).fill(0);
    points[10] = 1;
    points[3] = -2;
    points[5] = -2;
    // 5 first leads nowhere; 1 first lets the 5 be played.
    const s = { points, bar: [0, 0], off: [14, 1], turn: 0, dice: [5, 1] } as unknown as Parameters<typeof gammonMoves>[0];
    expect(gammonMoves(s)).toEqual([[10, 9, 1]]);
  });
  it('Phase 10 finds a phase among the cards', () => {
    const hand = (text: string): Face[] => text.split(' ').map((t) => (t === 'w' ? { n: 0, c: -1 } : { n: Number(t.slice(1)), c: 'rbgy'.indexOf(t[0]!) }));
    expect(solve(hand('r3 b3 g3 r4 b5 w g6 y9'), ['s3', 'r4'])).toBeTruthy();
    expect(solve(hand('r3 b3 r4 b5 g6 y9 y9'), ['s3', 'r4'])).toBeNull();
    expect(solve(hand('r1 r2 r5 r9 b1 b2 b3 b4'), ['c4', 'r4'])).toBeTruthy();
    expect(solve(hand('r1 r2 r3 b4 b5 r5'), ['f5'])).toBeNull();
    expect(solve(hand('r1 r2 r3 w b5 r5'), ['f5'])).toBeTruthy();
  });
  it('Phase 10 is played in every edition, and past ten phases', () => {
    for (const [ed, total] of [['classic', 20], ['masters', 10], ['flip', 10], ['flip', 30], ['twist', 10], ['twist', 20]] as const) {
      const game = TABLE_GAMES.phase10;
      const { s } = playOut(game, 3, { ed, total }, 21, 60_000);
      expect([ed, total, !!game.over(s)]).toEqual([ed, total, true]);
    }
  }, 120_000);
  it('Monopoly loses no property, and keeps to the houses there are', () => {
    playOut(TABLE_GAMES.monopoly, 4, { most: 40 }, 77, 6000, (s) => {
      expect(s.stock === undefined || s.stock[0] >= 0).toBe(true);
      expect(s.cash.every((c: number) => c >= 0)).toBe(true);
      for (const i of LOTS.keys()) if (s.own[i] >= 0) expect(s.out[s.own[i]]).toBe(false);
      expect(wealth(s, 0)).toBeGreaterThanOrEqual(0);
    });
  }, 60_000);
  it('ice stays up while it is held from both sides', () => {
    const ice = Array<boolean>(49).fill(true);
    expect(held(ice)).toEqual(ice);
    const broken = held(ice.map((_, i) => i !== 8));
    expect(broken[9]).toBe(true);
    expect(held(ice.map((_, i) => i !== 8 && i !== 16))[9]).toBe(false);
  });
});
