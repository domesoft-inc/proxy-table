// Every table game is played out by computers, and each position is laid out as its player and as
// somebody walking past would see it.
import { TABLE_GAMES, cleanOptions, type Options, type TableGame } from '@proxytable/shared/tables';
import { describe, expect, it, vi } from 'vitest';
import { FLOOR_LOOK_MAX } from '@proxytable/shared';
import { fakeCanvas } from '../../testing/fakeCanvas.js';
import { useFakeDom } from '../../testing/tableKit.js';
import { TABLES } from './index.js';
import type { Seen } from './set.js';

vi.mock('../sound.js');
useFakeDom();

const seeded = (seed: number) => (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
const { ctx, bad } = fakeCanvas();
function paintNothing(): void {
  const real = document.createElement.bind(document);
  vi.spyOn(document, 'createElement').mockImplementation(((tag: string) => (tag === 'canvas' ? { width: 0, height: 0, getContext: () => ctx } : real(tag))) as typeof document.createElement);
}
/** Options that bring out the most of a game. */
const EXTRA: Record<string, Options[]> = { phase10: [{ edition: 'masters' }, { edition: 'flip' }, { edition: 'twist', phases: 20 }], go: [{ size: 9, level: 1 }], chess: [{ level: 1 }], monopoly: [{}] };

describe('what the tables look like', () => {
  it('has a look for every game', () => {
    expect([...TABLES.keys()].sort()).toEqual(Object.keys(TABLE_GAMES).sort());
  });
  for (const game of Object.values(TABLE_GAMES) as TableGame[]) it(`lays out every position of ${game.name}`, () => {
    paintNothing();
    const set = TABLES.get(game.kind)!;
    const made = new Set<string>();
    // What is wrong is gathered and looked at once: an expectation for every thing in every position takes longer than the positions.
    const wrong: string[] = [];
    let longest = 0;
    const look = (s: any, seat: number | null, n: number): void => {
      const turn = game.turn(s);
      const v = structuredClone(game.see(s, seat));
      const winners = game.over(s);
      const seen: Seen = { v, seat, n, phase: winners ? 'over' : 'playing', turn, chairs: Array.from({ length: n }, (_, i) => ({ name: `P${i}`, is: 'bot' as const })) as never, winners, mine: seat !== null && turn.includes(seat), angle: 'seat', turned: 0, ui: {}, name: (i) => `P${i}`, play: () => {}, again: () => {}, tell: () => {} };
      const things = set.things(seen);
      const ids = things.map((t) => t.id);
      if (new Set(ids).size !== ids.length) wrong.push(`one name twice: ${ids.filter((id, i) => ids.indexOf(id) !== i).join()}`);
      for (const t of things) {
        if (![...t.at, ...(t.turn ?? []), ...(t.from ?? [])].every(Number.isFinite)) wrong.push(`${t.id} is nowhere: ${t.at}`);
        const kind = t.shape.slice(0, 14);
        if (made.has(kind) || made.size > 400) continue;
        made.add(kind);
        expect(() => set.make(t.shape), `${game.kind} ${t.shape}`).not.toThrow();
      }
      for (const text of [...Array.from({ length: n }, (_, i) => set.score?.(seen, i) ?? ''), set.words?.(seen) ?? '']) if (/undefined|NaN/.test(text)) wrong.push(`it says: ${text}`);
      if (seat !== null) set.bar?.(seen);
      for (const angle of set.angles ?? (['seat'] as const)) if (!set.view({ ...seen, angle }).points.every((p) => Number.isFinite(p.x + p.y + p.z))) wrong.push(`the view from ${angle}`);
      if (seat === null) longest = Math.max(longest, JSON.stringify({ table: game.kind, v, chairs: seen.chairs }).length);
    };
    set.things(null).forEach((t) => set.make(t.shape));
    for (const options of EXTRA[game.kind] ?? [{}]) for (const players of [game.seats[0]!, game.seats.at(-1)!]) {
      const random = seeded(players + 5);
      let s = game.deal(players, cleanOptions(game, options)!, random);
      if (game.cash) {
        game.cash.configure(s, cleanOptions(game, { bots: 5 })!);
        game.cash.join(s, 0, 500);
      }
      const n = game.cash ? 6 : players;
      game.bots?.(s, Array.from({ length: players }, (_, i) => i));
      for (let k = 0; k < (game.cash ? 200 : 700); k++) {
        if (k < 60 || k % 6 === 0 || game.over(s)) for (const seat of [null, game.turn(s)[0] ?? 0, (k % n)]) look(s, seat, n);
        if (game.over(s)) break;
        if ((game.auto?.(s) ?? null) !== null) {
          game.step!(s, random);
          continue;
        }
        const [seat] = game.turn(s);
        if (seat === undefined) break;
        if (!game.noBots) expect(game.play(s, seat, game.bot(s, seat, random), random) ?? '').toBe('');
        else if (k < 8) {
          // A find may be refused: made on a copy.
          const next = structuredClone(s);
          game.play(next, seat, { do: 'found', item: k }, random);
          s = next;
        } else break;
      }
    }
    expect(wrong.slice(0, 3)).toEqual([]);
    expect(bad).toEqual([]);
    expect(longest).toBeLessThan(FLOOR_LOOK_MAX);
  }, 60_000);
});
