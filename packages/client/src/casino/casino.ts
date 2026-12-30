// The casino screen, opened from the main menu: a slot machine played with Pizza Rolls. The spin is
// made and saved by the profile before the reels stop; the screen only shows it.
import './casino.css';
import { BETS, FREE_BET, SYMBOLS, freeSpinsLeft, type Spin } from '@proxytable/shared';
import { act, onProfile, profile, profileState } from '../progress/profile.js';
import { button, make } from '../progress/ui.js';
import { motionLevel } from '../ui/motion.js';

const n = (x: number): string => x.toLocaleString('en-US');
/** How long the first reel turns, how much longer each next one does, and how often a face changes. */
const FIRST_STOP_MS = 700;
const NEXT_STOP_MS = 450;
const FACE_MS = 80;


function wonWords({ reels, win, stake }: Spin): string {
  if (win === 0) return 'No win this time.';
  const [a, b, c] = reels;
  const jackpot = a === 0 && b === 0 && c === 0 ? 'Jackpot! ' : '';
  return win === stake ? `Two alike: your ${n(stake)} back.` : `${jackpot}You won ${n(win)} Pizza Rolls.`;
}

export function openCasino(root: HTMLElement, onClose: () => void): void {
  const page = make('div', 'pg-page');
  const head = make('div', 'pg-head');
  const timers: ReturnType<typeof setTimeout>[] = [];
  let bet: number = BETS[1];
  let spinning = false;

  const purse = make('b');
  const free = make('span', 'pg-dim');
  const note = make('p', 'pg-dim');
  const said = make('p', 'cs-said', 'Pick a bet and spin.');
  said.setAttribute('aria-live', 'polite');
  const reels = [0, 1, 2].map(() => make('div', 'cs-reel'));
  const show = (reel: HTMLElement, at: number): void => {
    reel.textContent = SYMBOLS[at]!.icon;
    reel.setAttribute('role', 'img');
    reel.setAttribute('aria-label', SYMBOLS[at]!.name);
  };
  [0, 3, 0].forEach((at, i) => show(reels[i]!, at));

  const bets = BETS.map((amount) => button('st-btn cs-bet', String(amount), () => {
    bet = amount;
    draw();
  }));
  const spinButton = button('ptl-btn cs-spin', 'Spin', () => void spin());

  /** The numbers and buttons. Left alone while the reels turn, so the total does not give the end away. */
  function draw(): void {
    if (spinning) return;
    const p = profile();
    const left = freeSpinsLeft(p, Date.now());
    purse.textContent = `${n(p.rolls)} Pizza Rolls`;
    free.textContent = left > 0 ? `Free spins today: ${left}, worth ${FREE_BET} each` : 'No free spins left today';
    spinButton.textContent = left > 0 ? 'Free spin' : 'Spin';
    bets.forEach((b, i) => b.setAttribute('aria-pressed', String(BETS[i] === bet)));
    const { problem } = profileState();
    note.textContent = problem ?? '';
    note.hidden = !problem;
  }

  /** Turns the reels and stops them one by one on the spin. */
  function roll(result: Spin, done: () => void): void {
    const still = motionLevel() !== 'full';
    let turning = reels.length;
    reels.forEach((reel, i) => {
      let at = i;
      const faces = still ? undefined : setInterval(() => show(reel, (at = (at + 1) % SYMBOLS.length)), FACE_MS);
      const stop = (): void => {
        clearInterval(faces);
        show(reel, result.reels[i]!);
        if (--turning === 0) done();
      };
      if (faces === undefined) return stop();
      timers.push(faces, setTimeout(stop, FIRST_STOP_MS + i * NEXT_STOP_MS));
    });
  }

  async function spin(): Promise<void> {
    if (spinning) return;
    spinning = true;
    for (const reel of reels) reel.classList.remove('hit');
    said.textContent = 'Spinning…';
    const came = await act({ k: 'spin', bet });
    const result = came.spin;
    if (!result) {
      spinning = false;
      said.textContent = came.reason ?? 'That spin did not go through.';
      return draw();
    }
    // The stake is gone at once; the win shows when the reels have stopped.
    purse.textContent = `${n(profile().rolls - result.win)} Pizza Rolls`;
    roll(result, () => {
      spinning = false;
      said.textContent = wonWords(result);
      if (result.win > 0) reels.forEach((reel, i) => reel.classList.toggle('hit', result.reels.filter((x) => x === result.reels[i]).length > 1));
      draw();
    });
  }

  const off = onProfile(() => draw());
  head.append(
    button('st-btn', '← Back', () => {
      off();
      for (const t of timers) clearTimeout(t);
      page.remove();
      onClose();
    }),
    make('h1', '', 'Casino'),
    make('span'),
  );

  const machine = make('section', 'pg-card cs-machine');
  const top = make('div', 'pg-head');
  top.append(purse, free);
  const windows = make('div', 'cs-reels');
  windows.append(...reels);
  const controls = make('div', 'cs-controls');
  controls.append(make('span', 'pg-dim', 'Bet'), ...bets, spinButton);
  machine.append(top, windows, said, controls, note);

  const pays = make('section', 'pg-card cs-pays');
  for (const s of SYMBOLS) {
    const line = make('div', 'pg-line');
    line.append(make('span', '', `${s.icon}${s.icon}${s.icon} ${s.name}`), make('b', '', `${n(s.pays)}× bet`));
    pays.append(line);
  }
  pays.append(make('p', 'pg-dim', 'Any two alike give your bet back.'));

  draw();
  page.append(head, machine, pays);
  root.append(page);
}
