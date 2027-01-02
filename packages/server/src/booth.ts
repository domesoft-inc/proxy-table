// The commentary booth of a rules room (docs/BOOTH.md): it is told what a watcher is told and nothing
// else, puts that into words (packages/rules/src/booth), and sends every line to everyone in the room
// at once. Play never waits for it. Free of Node APIs: a game in the page runs it too.
import type { AnyServerMsg, BoothOptions } from '@proxytable/shared';
import type { GameEvent, SeatView } from '@proxytable/rules';
import { Booth, Director, Talker, type Said } from '@proxytable/rules/booth';
import type { TimerId, Timers } from './clock.js';

/** The breath between two things they have to say. */
const BREATH_MS = 900;
/** About as long as it stays up, pauses and all. */
export const sayingMs = (text: string): number => 1_900 + text.length * 60;

/** What they have said in any game since this server started: the next game begins with something else. */
const SAID: Said = new Map();

export interface BoothRoom {
  timers: Timers;
  now(): number;
  /** Which words: apart from anything that decides play. */
  dice(): number;
  names(): string[];
  /** To every person in the room, players and watchers. */
  tell(msg: AnyServerMsg): void;
}

export class RoomBooth {
  readonly options: BoothOptions = { on: false, clean: false };
  private booth: Booth | null = null;
  private talker: Talker | null = null;
  private readonly director = new Director();
  /** When what was last sent has been said. */
  private freeAt = 0;
  private timer: TimerId | undefined;
  private said = 0;

  constructor(private readonly room: BoothRoom) {}

  /** The host's choice. False: that is no choice. */
  choose(m: Record<string, unknown>): boolean {
    for (const key of ['on', 'clean'] as const) if (m[key] !== undefined && typeof m[key] !== 'boolean') return false;
    if (typeof m.clean === 'boolean' && m.clean !== this.options.clean) {
      this.options.clean = m.clean;
      this.talker = null;
    }
    if (typeof m.on === 'boolean') this.options.on = m.on;
    if (!this.options.on) this.hush();
    return true;
  }

  /** What a watcher is about to be sent: the events, and the table as it is after them. */
  watch(messages: readonly AnyServerMsg[], table: () => readonly AnyServerMsg[]): void {
    if (messages.some((m) => m.t === 'rulesUndone')) {
      this.director.clear();
      const now = table().find((m) => m.t === 'rulesView');
      if (now?.t === 'rulesView') this.booth?.takeBack((now.view as SeatView).turn.number);
    }
    const events = messages.flatMap((m) => (m.t === 'rulesEvents' ? (m.events as GameEvent[]) : []));
    if (events.length === 0) return;
    const view = table().find((m) => m.t === 'rulesView');
    if (view?.t !== 'rulesView') return;
    const seen = view.view as SeatView;
    this.booth ??= new Booth(seen.players.length);
    // It follows a game it does not talk about too: opened later, it knows what has happened.
    const moments = this.booth.feed(events, seen);
    if (!this.options.on) return;
    this.director.add(moments, this.room.now());
    this.next();
  }

  /** The room is going away. */
  dispose(): void {
    this.hush();
    this.options.on = false;
  }

  private hush(): void {
    this.director.clear();
    this.room.timers.clearTimeout(this.timer);
    this.timer = undefined;
  }

  private next(): void {
    if (this.timer !== undefined) return;
    const wait = this.freeAt - this.room.now();
    if (wait > 0) {
      this.timer = this.room.timers.setTimeout(() => {
        this.timer = undefined;
        this.next();
      }, wait);
      return;
    }
    const moment = this.director.next(this.room.now());
    if (!moment) return;
    this.talker ??= new Talker({ dice: this.room.dice, names: this.room.names(), clean: this.options.clean, said: SAID });
    const lines = this.talker.lines(moment).map((l) => ({ who: l.voice, text: l.text }));
    if (lines.length > 0) {
      this.freeAt = this.room.now() + lines.reduce((ms, l) => ms + sayingMs(l.text), BREATH_MS);
      this.room.tell({ t: 'booth', id: ++this.said, lines });
    }
    this.next();
  }
}
