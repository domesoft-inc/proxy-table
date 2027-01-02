// What every arcade game shares: paying, the round, its end and the prize, and showing it to whoever
// looks over your shoulder. A game is a plain state, a `tick` that moves it on and a `draw` that shows
// it: the others are sent the state and draw it themselves.
import * as THREE from 'three';
import { ARCADE, ARCADE_CHEST_HOURS, arcadeChest, arcadeChestWait, arcadePays, arcadeStars, bestOf, type ArcadeGame } from '@proxytable/shared';
import { act, onProfile, profile } from '../../../progress/profile.js';
import { button, make } from '../../../progress/ui.js';
import { clock as clockOf } from '../../prize.js';
import { testRefill } from '../../refill.js';
import { n } from '../../room.js';
import { blip, count as beep, deny, jingle, womp } from '../../sound.js';
import type { Host, Played, Stand, View } from '../play.js';

export interface Round {
  score: number;
  /** Seconds left, or below 0 where time does not count. */
  left: number;
  over: boolean;
  /** Said in the panel while you play. */
  say: string;
}

/** What the player does: read by `tick`. */
export interface Hand {
  held: ReadonlySet<string>;
  /** Pressed since the last tick. */
  tapped(...codes: string[]): boolean;
  /** Left and right, up and down, from the arrow keys or WASD: -1 to 1. */
  x: number;
  y: number;
  ray(): THREE.Ray;
  at(mesh: THREE.Mesh): THREE.Intersection | null;
  /** The mouse button: down now, and gone down or up since the last tick. */
  down: boolean;
  press: boolean;
  lift: boolean;
}

export interface Arcade<S extends Round> {
  /** How to play, in a line. */
  how: string;
  fresh(): S;
  tick(s: S, dt: number, hand: Hand): void;
  /** Every frame; null while nobody plays. */
  draw(s: S | null, dt: number, away: number): void;
  view(host: Host, s: S | null): View;
  place: { x: number; z: number; yaw: number };
  /** Whether what another player sent is whole, where its shape alone does not say so. */
  whole?(s: S): boolean;
  /** More to choose under the prizes; `again` draws the whole panel anew. */
  extras?(again: () => void): HTMLElement;
  /** Keys it wants besides the usual ones (KeyboardEvent.code). */
  keys?(): readonly string[];
  /** Before a play is paid for: gets things ready, or says why it cannot be played. */
  ready?(): Promise<string | null>;
  /** Called when a round starts and when the player leaves: for music. */
  play?(on: boolean): void;
}

const TELL_S = 0.1;

/** To three places, for sending. */
export function short(v: unknown): unknown {
  if (typeof v === 'number') return Math.round(v * 1000) / 1000;
  if (Array.isArray(v)) return v.map(short);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, short(x)]));
  return v;
}

/** Whether something sent by another player has the shape of `like`. */
export function sameShape(v: unknown, like: unknown): boolean {
  if (typeof like === 'number') return typeof v === 'number' && Number.isFinite(v) && Math.abs(v) < 1e7;
  if (typeof like === 'string') return typeof v === 'string' && v.length <= 80;
  if (Array.isArray(like)) return Array.isArray(v) && v.length <= 600 && (typeof like[0] !== 'number' || v.length >= like.length) && v.every((x) => (like.length ? sameShape(x, like[0]) : numbers(x)));
  if (like && typeof like === 'object') return !!v && typeof v === 'object' && Object.entries(like).every(([k, x]) => sameShape((v as Record<string, unknown>)[k], x));
  return typeof v === typeof like;
}
const numbers = (v: unknown): boolean => (typeof v === 'number' ? Number.isFinite(v) : Array.isArray(v) && v.length <= 40 && v.every(numbers));

/** Moves what is seen towards what was last heard. Whole numbers, which count or name things, jump. */
export function ease<T>(seen: T, heard: T, part: number): T {
  if (typeof seen === 'number' && typeof heard === 'number') return (Number.isInteger(heard) && Number.isInteger(seen) ? heard : seen + (heard - seen) * part) as T;
  if (Array.isArray(seen) && Array.isArray(heard)) return (seen.length === heard.length ? heard.map((h, i) => ease(seen[i], h, part)) : heard) as T;
  if (seen && heard && typeof seen === 'object' && typeof heard === 'object') return Object.fromEntries(Object.entries(heard).map(([k, h]) => [k, ease((seen as Record<string, unknown>)[k], h, part)])) as T;
  return heard;
}

class Keys extends Set<string> {
  readonly fresh = new Set<string>();
  override add(code: string): this {
    if (!this.has(code)) this.fresh?.add(code);
    return super.add(code);
  }
}

const STARS = ['Bronze', 'Silver', 'Gold', 'Platinum'];

export function arcadeStand<S extends Round>(game: ArcadeGame, title: string, it: Arcade<S>): Stand {
  const { cost, goals } = ARCADE[game];
  const sample = it.fresh();
  let mine: S | null = null;
  let sitting = false;
  let heard: S | null = null;
  let seen: S | null = null;
  return {
    show(raw) {
      if (sitting) return;
      heard = raw && sameShape(raw, sample) && (it.whole?.(raw as S) ?? true) ? (raw as S) : null;
      seen = heard && seen ? seen : heard;
    },
    move(dt, away) {
      if (sitting) return;
      if (heard && seen) seen = ease(seen, heard, 1 - Math.exp(-dt * 11));
      // A machine nobody plays need not be painted sixty times a second.
      try {
        it.draw(seen, dt, seen ? away : Math.max(away, 15));
      } catch (error) {
        // What another player sent cannot be drawn: the machine stands as if nobody played.
        if (!seen) throw error;
        heard = seen = null;
      }
    },
    sit(host): Played {
      sitting = true;
      const panel = make('div', 'cs-arcade');
      const box = make('div', 'cs-arcade-box');
      panel.append(box);
      const keys = new Keys();
      let down = false;
      let press = false;
      let lift = false;
      let busy = false;
      let run = 0;
      let told = 0;
      let ended: { score: number; stars: number; prize: number; best: boolean; chest: boolean } | null = null;
      let gone = false;
      /** A result is on its way to the profile. */
      let settling = false;

      const meter = make('b', 'cs-arcade-score');
      const clock = make('b', 'cs-arcade-clock');
      const next = make('span', 'cs-arcade-next');
      const said = make('span', 'cs-arcade-say');
      const line = make('div', 'cs-arcade-line');
      line.append(meter, clock, next, said);
      const why = make('p', 'cs-arcade-why');
      why.setAttribute('aria-live', 'polite');

      let more: HTMLElement | undefined;
      let trouble = '';
      const waits = (): number => arcadeChestWait(profile().arcadeChests, game, Date.now());
      /** What the top goal says of its chest: that it gives one, or when it does again. */
      const chestSays = make('span', 'cs-arcade-chest');
      let waited = 0;
      function sayChest(): void {
        waited = waits();
        const text = waited ? `, next chest in ${clockOf(waited)}` : ` and a chest, once every ${ARCADE_CHEST_HOURS} hours`;
        if (chestSays.textContent !== text) chestSays.textContent = text;
      }
      function menu(): void {
        sayChest();
        const best = bestOf(game, profile().casinoStats?.[game]);
        const go = button('cs-spin cs-arcade-go', `${ended ? 'Play again' : 'Play'} · ${cost} Pizza Rolls`, () => void begin());
        go.disabled = busy;
        const prizes = make('div', 'cs-arcade-goals');
        goals.forEach((g, i) => {
          const chip = make('span', `cs-arcade-goal g${i}${ended && ended.stars > i ? ' won' : ''}`);
          chip.append(make('b', '', STARS[i]), ` ${n(g)}+ pays ${n(arcadePays(game, i + 1))}`);
          if (arcadeChest(i + 1)) chip.append(chestSays);
          prizes.append(chip);
        });
        const head = ended ? `${n(ended.score)} point${ended.score === 1 ? '' : 's'}${ended.best ? ', your best yet!' : '.'} ${ended.stars === 1 ? `You got your ${n(ended.prize)} Pizza Rolls back.` : ended.prize ? `You won ${n(ended.prize)} Pizza Rolls${ended.chest ? ' and a chest! It is in your Inventory.' : '!'}` : `${STARS[0]} needs ${n(goals[0])}.`}` : title;
        more ??= it.extras?.(menu);
        if (!busy) why.textContent = trouble;
        box.replaceChildren(make('b', 'cs-arcade-title', head), make('p', 'cs-arcade-how', it.how), prizes, ...(more ? [more] : []), go, make('small', '', `${n(profile().rolls)} Pizza Rolls${best ? ` · Your best: ${n(best)}` : ''}`), why, ...testRefill());
      }

      async function begin(): Promise<void> {
        if (busy || mine) return;
        busy = true;
        trouble = '';
        if (it.ready) {
          why.textContent = 'Getting it ready…';
          const go = box.querySelector<HTMLButtonElement>('.cs-arcade-go');
          if (go) go.disabled = true;
          trouble = (await it.ready()) ?? '';
          if (gone) return;
          if (trouble) {
            busy = false;
            menu();
            return deny();
          }
        }
        const came = await act({ k: 'arcade', game });
        busy = false;
        if (gone) return;
        if (!came.ok) {
          trouble = came.reason ?? 'That did not go through.';
          menu();
          deny();
          return;
        }
        why.textContent = '';
        run = profile().casinoStats?.[game]?.plays ?? 0;
        ended = null;
        mine = it.fresh();
        keys.clear();
        keys.fresh.clear();
        press = lift = down = false;
        box.replaceChildren(line);
        beep(true);
        it.play?.(true);
        host.purse();
      }

      function finish(s: S): void {
        mine = null;
        it.play?.(false);
        const score = Math.round(s.score);
        const before = bestOf(game, profile().casinoStats?.[game]);
        const stars = arcadeStars(game, score);
        settling = true;
        if (stars > 1) jingle(stars > 2);
        else if (stars) blip();
        else womp();
        last = s;
        void act({ k: 'arcadeEnd', game, run, score }).then((came) => {
          settling = false;
          if (gone) return;
          // Only what was really paid is said to be won.
          ended = came.ok ? { score, stars, prize: arcadePays(game, stars), best: score > before, chest: !!came.chest } : { score, stars: 0, prize: 0, best: false, chest: false };
          trouble = came.ok ? '' : came.reason ?? 'That did not go through.';
          menu();
          host.purse();
        });
      }
      /** The end of the last round, left on show. */
      let last: S | null = null;
      const off = onProfile(() => {
        if (!mine && !settling) menu();
      });
      menu();
      host.show({ ...(short(sample) as object) });

      return {
        panel,
        view: () => it.view(host, mine),
        stand: () => it.place,
        held: keys,
        claims: (code) => !!mine && !!it.keys?.().includes(code),
        press(e) {
          if (e.button) return;
          down = press = true;
        },
        release(e) {
          if (e.button) return;
          lift = down;
          down = false;
        },
        move(dt) {
          const s = mine;
          // The time left runs on while you stand there.
          if (!s && waited) sayChest();
          if (s) {
            const on = (...codes: string[]): number => (codes.some((c) => keys.has(c)) ? 1 : 0);
            it.tick(s, dt, {
              held: keys,
              tapped: (...codes) => codes.some((c) => keys.fresh.has(c)),
              x: on('KeyD', 'ArrowRight') - on('KeyA', 'ArrowLeft'),
              y: on('KeyW', 'ArrowUp') - on('KeyS', 'ArrowDown'),
              ray: () => host.sight(),
              at: (mesh) => host.on(mesh),
              down, press, lift,
            });
            keys.fresh.clear();
            press = lift = false;
            if (s.left >= 0) s.left = Math.max(0, s.left - dt);
            meter.textContent = n(Math.round(s.score));
            clock.textContent = s.left >= 0 ? `${Math.ceil(s.left)} s` : '';
            const to = goals.find((g) => s.score < g);
            next.textContent = to ? `${STARS[goals.indexOf(to as never)]} at ${n(to)}` : 'Platinum!';
            said.textContent = s.say;
          }
          it.draw(s ?? last, dt, 0);
          told -= dt;
          if (told <= 0 && (s ?? last)) {
            told = TELL_S;
            host.show(short(s ?? last) as object);
          }
          if (s?.over) finish(s);
        },
        close() {
          gone = true;
          off();
          // Walked away from: what was scored so far counts.
          if (mine) void act({ k: 'arcadeEnd', game, run, score: Math.round(mine.score) });
          if (mine) it.play?.(false);
          mine = last = null;
          sitting = false;
          heard = seen = null;
        },
      };
    },
  };
}
