// The slot machine, played with Pizza Rolls. The spin is
// made and saved by the profile before the reels stop; the screen only shows it.
import './casino.css';
import type { Machine } from './machine.js';
import { picture } from './pictures.js';
import { testRefill } from './refill.js';
import { statsPanel } from './stats.js';
import { BETS, SYMBOLS, type Spin } from '@proxytable/shared';
import { act, onProfile, profile, profileState } from '../progress/profile.js';
import { button, make } from '../progress/ui.js';
import { motionLevel } from '../ui/motion.js';
import { blip, jingle, lever as leverSound, thunk, tick } from './sound.js';

const n = (x: number): string => x.toLocaleString('en-US');
/** How long the first reel rolls and how much longer each next one does; how many symbols go past it. */
export const FIRST_STOP_MS = 1400;
export const NEXT_STOP_MS = 500;
const FIRST_PASSING = 18;
const NEXT_PASSING = 6;
const TICK_MS = 90;
/** How many pizza rolls three of each symbol (in SYMBOLS' order) spit out, and how long they are about it. */
const SPRAY = [90, 64, 48, 36, 26, 26] as const;
const SPRAY_MS = 3200;

/** A reel's symbols follow one another in SYMBOLS' order, round and round. */
const round = (at: number): number => ((at % SYMBOLS.length) + SYMBOLS.length) % SYMBOLS.length;
/** What the window shows with `at` on the pay line: the one above it, it, and the one below. */
const around = (at: number): number[] => [round(at - 1), at, round(at + 1)];

const face = (at: number): HTMLElement => {
  const el = make('div', 'cs-face');
  el.append(picture(SYMBOLS[at]!.icon, '', ''));
  return el;
};

function wonWords({ reels, win, stake }: Spin): string {
  if (win === 0) return 'No win this time.';
  const [a, b, c] = reels;
  const jackpot = a === 0 && b === 0 && c === 0 ? 'Jackpot! ' : '';
  return win === stake ? `Two alike: your ${n(stake)} back.` : `${jackpot}You won ${n(win)} Pizza Rolls.`;
}

export function openSlots(root: HTMLElement, onClose: () => void, machine?: Machine): () => void {
  const page = make('div', 'pg-page cs-scene cs-slots-room');
  const head = make('div', 'pg-head');
  const timers: ReturnType<typeof setTimeout>[] = [];
  let bet: number = BETS[1];
  let spinning = false;

  const purse = make('b');
  const note = make('p', 'pg-dim');
  const stats = statsPanel('slots');
  const said = make('p', 'cs-said', 'Pick a bet and spin.');
  said.setAttribute('aria-live', 'polite');
  /** Each reel: a window three symbols high, on a strip that rolls down behind it. */
  const reels = [0, 1, 2].map(() => {
    const window = make('div', 'cs-reel');
    const strip = make('div', 'cs-strip');
    window.setAttribute('role', 'img');
    window.append(strip);
    return { window, strip, at: 0 };
  });
  type Reel = (typeof reels)[number];
  const rest = (reel: Reel, at: number): void => {
    reel.at = at;
    reel.strip.style.transition = 'none';
    reel.strip.style.transform = '';
    reel.strip.replaceChildren(...around(at).map(face));
    reel.window.setAttribute('aria-label', SYMBOLS[at]!.name);
  };
  [0, 3, 1].forEach((at, i) => rest(reels[i]!, at));

  const bets = BETS.map((amount) => button('st-btn cs-bet', String(amount), () => {
    bet = amount;
    draw();
  }));
  const spinButton = button('ptl-btn cs-spin', 'Spin', () => void spin());

  /** The numbers and buttons. Left alone while the reels turn, so the total does not give the end away. */
  function draw(): void {
    if (spinning) return;
    stats.draw();
    const p = profile();
    purse.textContent = `${n(p.rolls)} Pizza Rolls`;
    bets.forEach((b, i) => b.setAttribute('aria-pressed', String(BETS[i] === bet)));
    const { problem } = profileState();
    note.textContent = problem ?? '';
    note.hidden = !problem;
  }

  /** Pizza rolls fly out of the machine's mouth. */
  const spray = make('div', 'cs-spray');
  spray.setAttribute('aria-hidden', 'true');
  let swept: ReturnType<typeof setTimeout> | undefined;
  function spit(count: number): void {
    if (motionLevel() !== 'full') return;
    spray.replaceChildren(...Array.from({ length: count }, (_, i) => {
      const roll = make('i', 'cs-roll');
      // Out to either side, up, and down past the tray; each a little after the one before.
      const dx = Math.round((Math.random() - 0.5) * 420);
      const up = Math.round(90 + Math.random() * 260);
      const turn = Math.round((Math.random() - 0.5) * 900);
      roll.setAttribute('style', `--dx: ${dx}px; --up: ${up}px; --turn: ${turn}deg; animation-delay: ${Math.round((i / count) * 1400)}ms`);
      return roll;
    }));
    clearTimeout(swept);
    swept = setTimeout(() => spray.replaceChildren(), SPRAY_MS);
    timers.push(swept);
  }

  /** How many spins the machine in the hall has been shown. */
  let rolled = 0;
  /** Rolls the reels and stops them one by one on the spin. */
  function roll(result: Spin, done: () => void): void {
    machine?.show({ reels: result.reels, spin: ++rolled, times: 0 });
    const still = motionLevel() !== 'full';
    let turning = reels.length;
    const ticking = still ? undefined : setInterval(tick, TICK_MS);
    if (ticking !== undefined) timers.push(ticking);
    reels.forEach((reel, i) => {
      const stopAt = result.reels[i]!;
      const stop = (): void => {
        rest(reel, stopAt);
        reel.window.classList.remove('turning');
        // With nothing turning, all three would thud at once: one is enough.
        if (!still || i === 0) thunk(i);
        if (--turning === 0) {
          clearInterval(ticking);
          done();
        }
      };
      if (still) return stop();
      const passing = Array.from({ length: FIRST_PASSING + NEXT_PASSING * i }, (_, k) => round(reel.at + i + k));
      // Where it ends up on top, where it was at the bottom: moved from there to the top, it rolls down.
      const all = [...around(stopAt), ...passing, ...around(reel.at)];
      const ms = FIRST_STOP_MS + NEXT_STOP_MS * i;
      reel.strip.replaceChildren(...all.map(face));
      reel.strip.style.transition = 'none';
      reel.strip.style.transform = `translateY(calc(var(--cs-cell) * -${all.length - 3}))`;
      // Laid out where it starts, or there is nothing to move from.
      void reel.strip.offsetHeight;
      reel.window.classList.add('turning');
      reel.strip.style.transition = `transform ${ms}ms cubic-bezier(0.2, 0.7, 0.3, 1.06)`;
      reel.strip.style.transform = 'translateY(0)';
      timers.push(setTimeout(stop, ms));
    });
  }

  /** The machine starting up, before anything is known of how it will stop. */
  function start(): void {
    spinning = true;
    clearTimeout(swept);
    spray.replaceChildren();
    leverSound();
    for (const reel of reels) reel.window.classList.remove('hit');
    cabinet.classList.remove('won');
    cabinet.classList.add('spinning');
    said.textContent = 'Spinning…';
  }

  /** The reels have stopped: says and shows what came of it. */
  function land(result: Spin, words: string): void {
    spinning = false;
    cabinet.classList.remove('spinning');
    cabinet.classList.toggle('won', result.win > result.stake);
    said.textContent = words;
    machine?.show({ reels: result.reels, spin: rolled, times: result.win / result.stake });
    const [a, b, c] = result.reels;
    if (a === b && b === c) {
      jingle(a === 0);
      spit(SPRAY[a]!);
    } else if (result.win > 0) blip();
    if (result.win > 0) reels.forEach((reel, i) => reel.window.classList.toggle('hit', result.reels.filter((x) => x === result.reels[i]).length > 1));
    draw();
  }

  let closed = false;
  async function spin(): Promise<void> {
    if (spinning) return;
    start();
    const came = await act({ k: 'spin', bet });
    if (closed) return;
    const result = came.spin;
    if (!result) {
      spinning = false;
      cabinet.classList.remove('spinning');
      said.textContent = came.reason ?? 'That spin did not go through.';
      return draw();
    }
    // The stake is gone at once; the win shows when the reels have stopped.
    purse.textContent = `${n(profile().rolls - result.win)} Pizza Rolls`;
    roll(result, () => land(result, wonWords(result)));
  }

  /** Testing screen and development pages only: stops on three alike, each press the next, and keeps nothing. */
  let shown = 0;
  function showWin(): void {
    if (spinning) return;
    const at = shown++ % SYMBOLS.length;
    const result: Spin = { reels: [at, at, at], stake: bet, win: bet * SYMBOLS[at]!.pays };
    start();
    roll(result, () => land(result, `Test only, nothing saved. ${wonWords(result)}`));
  }

  const off = onProfile(() => draw());
  const leave = (): void => {
    closed = true;
    off();
    for (const t of timers) clearTimeout(t);
    page.remove();
    onClose();
  };
  head.append(
    button('st-btn', '← Back', leave),
    make('h1', 'cs-neon', 'Pizza Roll Slots'),
    make('span'),
  );

  const cabinet = make('div', 'cs-cabinet');
  const bulbs = (): HTMLElement => {
    const row = make('div', 'cs-bulbs');
    row.setAttribute('aria-hidden', 'true');
    row.append(...Array.from({ length: 11 }, () => make('i')));
    return row;
  };
  const marquee = make('div', 'cs-marquee');
  marquee.append(bulbs(), make('b', 'cs-title', 'PIZZA ROLL SLOTS'), bulbs());
  const meters = make('div', 'cs-meters');
  meters.append(purse);
  const windows = make('div', 'cs-reels');
  windows.append(...reels.map((reel) => reel.window));
  const controls = make('div', 'cs-controls');
  controls.append(make('span', 'cs-label', 'BET'), ...bets, spinButton);
  const tray = make('div', 'cs-tray');
  tray.setAttribute('aria-hidden', 'true');
  cabinet.append(marquee, meters, windows, said, controls, tray);

  const lever = button('cs-lever', '', () => void spin());
  lever.setAttribute('aria-label', 'Pull the lever');
  lever.append(make('span', 'cs-arm'), make('span', 'cs-knob'), make('span', 'cs-base'));
  const standing = make('div', 'cs-machine');
  standing.append(cabinet, lever, spray);

  const pays = make('section', 'pg-card cs-pays');
  for (const s of SYMBOLS) {
    const line = make('div', 'pg-line');
    const what = make('span');
    what.append(...[0, 1, 2].map(() => picture(s.icon, 'small', '')), make('span', '', s.name));
    line.append(what, make('b', '', `${n(s.pays)}× bet`));
    pays.append(line);
  }
  pays.append(make('p', 'pg-dim', 'Any two alike give your bet back.'));

  draw();
  // The machine in the middle of the room, its pay table to one side and your stats to the other.
  const stage = make('div', 'cs-stage');
  stage.append(standing, note);
  const floor = make('div', 'cs-floor');
  page.append(head, floor);
  // Never true of a player's own profile, so never in the app.
  if (profileState().test) stage.append(button('st-btn cs-test', 'Test: show a win', showWin));
  stage.append(...testRefill());
  floor.append(pays, stage, stats.element);
  root.append(page);
  machine?.show({ reels: reels.map((reel) => reel.at), spin: 0, times: 0 });
  return leave;
}
