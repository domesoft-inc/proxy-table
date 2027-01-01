// Roulette: chips on the table, one ball for everyone at it. In the hall the server spins for all who
// play there; on its own screen, or with no server, the profile does.
import { BETS, FIRST_GROUP, ROULETTE_GROUPS, ROULETTE_SPOTS, WHEEL_NUMBERS, rouletteColour, rouletteStake, type RouletteBet } from '@proxytable/shared';
import { act, profile } from '../progress/profile.js';
import { button, make } from '../progress/ui.js';
import { motionLevel } from '../ui/motion.js';
import type { Machine } from './machine.js';
import { betRow, n, openRoom, type Room } from './room.js';
import { bell, chips, clink, flick, jingle, register, whirl, womp } from './sound.js';

/** From the ball being thrown to it lying still. */
export const BALL_MS = 5200;
/** A shared wheel that has said nothing by then is one of an older server. */
const SILENT_MS = 2000;
const HISTORY = 12;

/** What the table in the hall shows. */
export interface RouletteLook {
  bets: RouletteBet[];
  /** Counts the spins; the ball is thrown when it grows. */
  spin: number;
  at: number | null;
  /** The ball lies still. */
  still: boolean;
  won: number;
}

/** Where each place is on the cloth, in squares from its top left corner; the whole is 14 by 5. */
export const CLOTH = { w: 14, h: 5 };
export function clothSpot(i: number): { x: number; y: number; w: number; h: number } {
  if (i === 0) return { x: 0, y: 0, w: 1, h: 3 };
  if (i <= 36) return { x: Math.ceil(i / 3), y: 2 - ((i - 1) % 3), w: 1, h: 1 };
  if (i <= 39) return { x: 1 + (i - 37) * 4, y: 3, w: 4, h: 1 };
  if (i <= 42) return { x: 13, y: 42 - i, w: 1, h: 1 };
  if (i < FIRST_GROUP) return { x: 1 + (i - 43) * 2, y: 4, w: 2, h: 1 };
  // Round all its numbers, so that its middle is the line or corner they share. 0 is taken as one square.
  const all = ROULETTE_GROUPS[i - FIRST_GROUP]!.filter((n) => n).map(clothSpot);
  const x = Math.min(...all.map((s) => s.x)) - (ROULETTE_GROUPS[i - FIRST_GROUP]![0] ? 0 : 1);
  const y = Math.min(...all.map((s) => s.y));
  return { x, y, w: Math.max(...all.map((s) => s.x + s.w)) - x, h: Math.max(...all.map((s) => s.y + s.h)) - y };
}
/** How near a line counts as on it, in squares. */
const LINE = 0.22;
const GROUP_AT = new Map(ROULETTE_GROUPS.map((g, i) => [g.join(), FIRST_GROUP + i] as const));
/** The place at a point of the cloth, in squares: a line between numbers and a corner of four are places too. */
export function spotAt(x: number, y: number): number | null {
  const on = (px: number, py: number): number => ROULETTE_SPOTS.findIndex((_, i) => {
    if (i >= FIRST_GROUP) return false;
    const s = clothSpot(i);
    return px >= s.x && px < s.x + s.w && py >= s.y && py < s.y + s.h;
  });
  const here = on(x, y);
  if (here < 0) return null;
  if (here > 36) return here;
  const near = new Set([here]);
  for (const dx of [-LINE, LINE]) for (const dy of [-LINE, LINE]) near.add(on(x + dx, y + dy));
  const numbers = [...near].filter((n) => n >= 0 && n <= 36).sort((a, b) => a - b);
  return GROUP_AT.get(numbers.join()) ?? here;
}
export const SPOT_COLOURS = { red: '#b4122b', black: '#15161d', green: '#0c7a3d' } as const;
/** What is written on a place, and its colour; no colour is the cloth's own. */
export function spotFace(i: number): { words: string; colour?: string } {
  const { label } = ROULETTE_SPOTS[i]!;
  if (i >= FIRST_GROUP) return { words: '' };
  if (i <= 36) return { words: label, colour: SPOT_COLOURS[rouletteColour(i)] };
  if (i >= 40 && i <= 42) return { words: '2:1' };
  if (label === 'Red') return { words: '', colour: SPOT_COLOURS.red };
  if (label === 'Black') return { words: '', colour: SPOT_COLOURS.black };
  return { words: label.replace(' to ', '–') };
}

export function openRoulette(root: HTMLElement, onClose: () => void, machine?: Machine): () => void {
  let bets = new Map<number, number>();
  let last: RouletteBet[] = [];
  let spins = 0;
  let at: number | null = null;
  let won = 0;
  /** 'last': someone spun, and there is a moment left for bets. */
  let state: 'bets' | 'asked' | 'last' | 'spinning' = 'bets';
  /** The shared wheel does not answer. */
  let alone = false;
  let silence: ReturnType<typeof setTimeout> | undefined;
  let countdown: ReturnType<typeof setInterval> | undefined;
  const past: number[] = [];

  const open = (): boolean => state === 'bets' || state === 'last';
  const list = (): RouletteBet[] => [...bets];
  const down = (): number => rouletteStake(list()) ?? 0;

  const each = 360 / WHEEL_NUMBERS.length;
  const wheel = make('div', 'cs-r-wheel');
  const face = `background: conic-gradient(from ${-each / 2}deg, ${WHEEL_NUMBERS.map((v, i) => `${SPOT_COLOURS[rouletteColour(v)]} ${i * each}deg ${(i + 1) * each}deg`).join(', ')})`;
  wheel.setAttribute('style', face);
  wheel.append(...WHEEL_NUMBERS.map((v, i) => {
    const label = make('span', '', String(v));
    label.setAttribute('style', `transform: rotate(${i * each}deg)`);
    return label;
  }));
  const bowl = make('div', 'cs-r-bowl');
  bowl.append(wheel, make('i', 'cs-r-ball'), make('i', 'cs-hub'));

  const cloth = make('div', 'cs-r-cloth');
  const spots: { b: HTMLButtonElement; chip: HTMLElement }[] = ROULETTE_SPOTS.map((spot, i) => {
    const group = i >= FIRST_GROUP;
    let { x, y, w, h } = clothSpot(i);
    // Only the line or corner itself is pressed for one of those.
    if (group) [x, y, w, h] = [x + w / 2 - 0.2, y + h / 2 - 0.2, 0.4, 0.4];
    const { words, colour } = spotFace(i);
    const b = button(`cs-r-spot${group ? ' cs-r-line' : ''}`, words, () => put(i, false));
    if (group) {
      b.tabIndex = -1;
      const light = (on: boolean) => (): void => ROULETTE_GROUPS[i - FIRST_GROUP]!.forEach((v) => spots[v]!.b.classList.toggle('near', on));
      b.addEventListener('pointerenter', light(true));
      b.addEventListener('pointerleave', light(false));
    }
    b.setAttribute('aria-label', spot.label);
    b.setAttribute('style', `left: ${(x / CLOTH.w) * 100}%; top: ${(y / CLOTH.h) * 100}%; width: ${(w / CLOTH.w) * 100}%; height: ${(h / CLOTH.h) * 100}%;${colour ? ` background: ${colour};` : ''}`);
    b.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      put(i, true);
    });
    const chip = make('i', 'cs-r-chip');
    b.append(chip);
    cloth.append(b);
    return { b, chip };
  });

  const amounts = betRow(() => room.draw(), BETS);
  const again = button('st-btn cs-bet cs-all', 'Same again', () => {
    bets = new Map(last);
    chips(3);
    room.draw();
  });
  const clear = button('st-btn cs-bet cs-all', 'Clear', () => {
    bets.clear();
    room.draw();
  });
  const spinButton = button('cs-spin cs-r-spin', 'Spin', () => ask());
  amounts.element.append(again, clear, spinButton);
  const line = make('p', 'cs-r-past');

  const room: Room = openRoom(root, onClose, {
    game: 'roulette',
    title: 'Roulette',
    pays: [['A single number', '35 to 1'], ['On the line between two', '17 to 1'], ['On the corner of four', '8 to 1'], ['A dozen or a column', '2 to 1'], ['Red, black, odd, even, low, high', '1 to 1']],
    footnote: 'Click the table to put a chip down, right-click to take one back. A chip on the line between two numbers, or on the corner of four, is on all of them. A win also gives the bet itself back. Zero loses every bet but its own. In the casino everyone at the table plays the same ball.',
    draw() {
      amounts.draw();
      const total = down();
      spinButton.disabled = !total || state !== 'bets';
      again.disabled = !open() || !last.length || (rouletteStake(last) ?? 0) > profile().rolls;
      clear.disabled = !open() || !total;
      spots.forEach(({ b, chip }, i) => {
        const amount = bets.get(i);
        chip.hidden = !amount;
        chip.textContent = amount ? String(amount) : '';
        b.disabled = !open();
        b.classList.toggle('won', state === 'bets' && at !== null && ROULETTE_SPOTS[i]!.covers(at));
      });
      line.replaceChildren(...past.map((v) => {
        const mark = make('b', '', String(v));
        mark.setAttribute('style', `background: ${SPOT_COLOURS[rouletteColour(v)]}`);
        return mark;
      }));
      if (total && open() && state === 'bets') room.said.textContent = `${n(total)} on the table.`;
      machine?.show({ bets: list(), spin: spins, at, still: state !== 'spinning', won } satisfies RouletteLook);
    },
  });
  room.said.textContent = 'Put your chips on the table.';
  room.play.append(bowl, line, cloth, amounts.element);
  room.draw();

  function put(i: number, back: boolean): void {
    if (!open()) return;
    // The last spin's number stays lit until the next bet.
    if (state === 'bets') won = 0;
    const had = bets.get(i) ?? 0;
    const amount = back ? Math.max(0, had - amounts.bet) : had + amounts.bet;
    if (!back && down() + amounts.bet > profile().rolls) {
      room.said.textContent = 'Not enough Pizza Rolls for another chip.';
      return;
    }
    if (amount) bets.set(i, amount);
    else bets.delete(i);
    if (back) clink();
    else chips(1);
    room.draw();
    if (!bets.size && state === 'bets') room.said.textContent = 'Put your chips on the table.';
  }

  function ask(): void {
    if (state !== 'bets' || !bets.size) return;
    if (alone || !machine?.spin?.()) return void fall();
    state = 'asked';
    silence = setTimeout(() => {
      // Spun here only when asked again: the shared wheel may still be about to turn for these bets.
      quiet();
    }, SILENT_MS);
  }

  /** The shared wheel said nothing in time: the bets stay, and the next press spins this one. */
  function quiet(): void {
    clearInterval(countdown);
    alone = true;
    state = 'bets';
    room.draw();
    room.said.textContent = 'The wheel did not answer. Press Spin again.';
  }

  /** `number` is that of a shared wheel. */
  async function fall(number?: number): Promise<void> {
    clearInterval(countdown);
    state = 'spinning';
    const mine = list();
    let win = 0;
    let refused = '';
    if (mine.length) {
      const came = await act({ k: 'roulette', bets: mine, ...(number === undefined ? {} : { at: number }) });
      if (came.roulette) {
        number = came.roulette.at;
        win = came.roulette.win;
        last = mine;
      } else {
        refused = came.reason ?? 'That did not go through.';
        bets.clear();
      }
    }
    if (room.closed) return;
    if (number === undefined) {
      state = 'bets';
      room.draw();
      room.said.textContent = refused;
      return;
    }
    const to = number;
    at = to;
    spins += 1;
    won = 0;
    room.hidden = win;
    room.hold = true;
    room.said.textContent = refused || 'No more bets. Round it goes…';
    room.draw();
    const still = motionLevel() !== 'full';
    const place = WHEEL_NUMBERS.indexOf(to as (typeof WHEEL_NUMBERS)[number]);
    wheel.setAttribute('style', `${face}; transform: rotate(${spins * 360 * 5 - place * each}deg); transition: ${still ? 'none' : `transform ${BALL_MS}ms cubic-bezier(0.15, 0.75, 0.25, 1)`}`);
    const land = (): void => {
      state = 'bets';
      room.hidden = 0;
      room.hold = false;
      won = win;
      bets.clear();
      past.unshift(to);
      past.length = Math.min(past.length, HISTORY);
      room.draw();
      const name = `${to} ${rouletteColour(to)}`;
      const staked = rouletteStake(mine) ?? 0;
      room.said.textContent = !mine.length || refused ? `${name}.` : win > staked ? `${name}! You won ${n(win - staked)} Pizza Rolls.` : win ? `${name}. ${n(win)} of your ${n(staked)} back.` : `${name}. You lose ${n(staked)}.`;
      if (win >= staked * 10 && win) jingle(true);
      else if (win > staked) register();
      else if (mine.length && !win) womp();
    };
    if (still) return land();
    whirl(BALL_MS / 1000);
    for (let t = BALL_MS * 0.7, gap = 90; t < BALL_MS; t += gap, gap *= 1.3) room.after(t, flick);
    room.after(BALL_MS, land);
  }

  if (machine) {
    machine.press = (place, second) => void (ROULETTE_SPOTS[place] && put(place, second));
    machine.heard = (msg) => {
      clearTimeout(silence);
      alone = false;
      if (msg.at !== undefined) {
        if (state !== 'spinning') void fall(msg.at);
        return;
      }
      if (state === 'spinning') return;
      state = 'last';
      bell();
      let left = Math.round((msg.ms ?? 0) / 1000);
      const tick = (): void => {
        room.said.textContent = left > 0 ? `Last bets! The ball falls in ${left}…` : 'No more bets.';
        left -= 1;
      };
      clearInterval(countdown);
      room.draw();
      tick();
      countdown = setInterval(tick, 1000);
      silence = setTimeout(quiet, (msg.ms ?? 0) + SILENT_MS);
    };
  }
  return () => {
    clearTimeout(silence);
    clearInterval(countdown);
    room.leave();
  };
}
