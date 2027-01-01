// A game of Minesweeper apart from how it looks: the room (minesweeper.ts) and the arcade machine
// (floor/playMines.ts) both play this one.
import { MINE_SIZES, around, layField, sweep, type MineField, type MineSize } from '@proxytable/shared';
import { act } from '../progress/profile.js';
import { blip, dig, explosion, flag as plant, jingle, womp } from './sound.js';

export interface MineFace {
  /** A new field, all shut. */
  fresh(): void;
  /** These places were opened just now. */
  opened(places: readonly number[]): void;
  marked(at: number): void;
  ended(won: boolean): void;
  say(text: string): void;
  /** What stands around the field: mines left, the flag switch. */
  draw(): void;
}

export interface MineGame {
  readonly size: (typeof MINE_SIZES)[number];
  readonly field: MineField | null;
  readonly open: readonly boolean[];
  readonly flags: ReadonlySet<number>;
  readonly over: 'won' | 'lost' | null;
  /** A press puts a flag down instead of opening. */
  readonly flagging: boolean;
  start(id: MineSize): void;
  press(at: number): void;
  mark(at: number): void;
  toggleFlagging(): void;
}

export function mineGame(face: MineFace): MineGame {
  let size: (typeof MINE_SIZES)[number] = MINE_SIZES[0];
  let field: MineField | null = null;
  let open: boolean[] = [];
  const flags = new Set<number>();
  let count = 0;
  let over: 'won' | 'lost' | null = null;
  let flagging = false;

  function start(id: MineSize): void {
    size = MINE_SIZES.find((s) => s.id === id)!;
    field = null;
    count = 0;
    over = null;
    flags.clear();
    open = Array<boolean>(size.side * size.side).fill(false);
    face.fresh();
    face.say('Open any square to begin.');
    face.draw();
  }

  function mark(at: number): void {
    if (over || open[at]) return;
    if (!flags.delete(at)) flags.add(at);
    face.marked(at);
    plant(flags.has(at));
    face.draw();
  }

  function press(at: number): void {
    if (over) return;
    if (open[at]) return chord(at);
    if (flagging) return mark(at);
    if (flags.has(at)) return;
    field ??= layField(size.side, size.mines, at, Math.random);
    show(sweep(field, open, flags, at));
  }

  function chord(at: number): void {
    const next = around(size.side, at);
    if (!field || field.counts[at] !== next.filter((i) => flags.has(i)).length) return;
    show(next.flatMap((i) => sweep(field!, open, flags, i)));
  }

  function show(places: number[]): void {
    if (!field || !places.length) return;
    face.opened(places);
    const safe = places.filter((at) => !field!.mines[at]).length;
    count += safe;
    if (safe < places.length) return end(false);
    face.say('');
    dig(safe);
    if (count === size.side * size.side - size.mines) end(true);
  }

  function end(won: boolean): void {
    over = won ? 'won' : 'lost';
    face.ended(won);
    face.say(won ? `Cleared! You won ${size.pays} Pizza Rolls.` : 'Boom! That was a mine.');
    if (won) jingle(size.id !== 'beginner');
    else {
      explosion();
      setTimeout(womp, 700);
    }
    void act({ k: 'mines', size: size.id, won }).then((answer) => {
      if (!answer.ok) face.say(answer.reason ?? 'That did not go through.');
      else if (won) blip();
      face.draw();
    });
  }

  return {
    get size() { return size; },
    get field() { return field; },
    get open() { return open; },
    get flags() { return flags; },
    get over() { return over; },
    get flagging() { return flagging; },
    start,
    press,
    mark,
    toggleFlagging() {
      flagging = !flagging;
      face.draw();
    },
  };
}
