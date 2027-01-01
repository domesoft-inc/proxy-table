// Ogre Stomp's screen. The whole round, bonus and all, is made and paid by the profile before
// anything moves; this only shows it, step by step.
import './casino.css';
import './ogre.css';
import type { Machine } from './machine.js';
import { testRefill } from './refill.js';
import { statsPanel } from './stats.js';
import {
  ANVIL,
  BETS,
  JACKPOTS,
  OGRE_CELLS,
  OGRE_REELS,
  OGRE_ROWS,
  OGRE_SYMBOLS,
  OGRE_TRIGGER,
  WHEEL,
  ogreRound,
  type Jackpot,
  type OgreRound,
  type OgreSpin,
  type Wedge,
} from '@proxytable/shared';
import { act, onProfile, profile, profileState } from '../progress/profile.js';
import { button, make } from '../progress/ui.js';
import { motionLevel } from '../ui/motion.js';
import { blip, crowd, explosion, jingle, lever as leverSound, ping, rise, thunk, tick, whirl, womp } from './sound.js';
import chiefArt from './art/ogre/chief.svg';
import tinkerArt from './art/ogre/tinker.svg';
import cubArt from './art/ogre/cub.svg';
import chestArt from './art/ogre/chest.svg';
import lanternArt from './art/ogre/lantern.svg';
import aArt from './art/ogre/a.svg';
import kArt from './art/ogre/k.svg';
import qArt from './art/ogre/q.svg';
import jArt from './art/ogre/j.svg';
import tenArt from './art/ogre/ten.svg';
import anvilArt from './art/ogre/anvil.svg';
import wildArt from './art/ogre/wild.svg';
import hutArt from './art/ogre/hut.svg';
import towerArt from './art/ogre/tower.svg';
import castleArt from './art/ogre/castle.svg';
import rubbleArt from './art/ogre/rubble.svg';
import ogreArt from './art/ogre/ogre.svg';

/** In OGRE_SYMBOLS' order. */
export const ART = [chiefArt, tinkerArt, cubArt, chestArt, lanternArt, aArt, kArt, qArt, jArt, tenArt, anvilArt, wildArt];
export const BUILDINGS = [hutArt, towerArt, castleArt, rubbleArt];
export const WEDGE_NAMES: Record<Wedge, string> = { fort: 'FORT', rockfall: 'ROCKFALL', forge: 'FORGE', mini: 'MINI', minor: 'MINOR', major: 'MAJOR', grand: 'GRAND' };
export const WEDGE_COLOURS: Record<Wedge, string> = { fort: '#7a32c8', rockfall: '#3f6b8c', forge: '#d2680a', mini: '#1f8a4a', minor: '#1668c8', major: '#c8232c', grand: '#e8b400' };
const FEATURES = {
  fort: ['FORT FREE SPINS', 'Anvils build. Then the ogre comes to see what you hid.'],
  rockfall: ['ROCKFALL FREE SPINS', 'Boulders crash in, and they are wild.'],
  forge: ['FORGE FREE SPINS', 'Every anvil pays on the spot.'],
} as const;

/** What the machine in the hall shows; cells as in the engine. */
export interface OgreLook {
  grid: readonly number[];
  /** Counts the turns of the reels; a new one rolls them, at `pace` times the usual time. */
  roll: number;
  pace: number;
  hits: readonly number[];
  /** The buildings of the Fort game, 1 to 3, and 4 for rubble. */
  levels: readonly number[];
  prizes: readonly (readonly [cell: number, win: number])[];
  words: readonly [big: string, small: string] | null;
  /** The bonus wheel, on its way to a wedge. */
  wheel: number | null;
  bonus: string;
  bet: number;
  total: number;
}
const BARE = { hits: [], levels: [], prizes: [], words: null, wheel: null, bonus: '', total: 0 } as const;

const n = (x: number): string => x.toLocaleString('en-US');
export const FIRST_STOP_MS = 900;
export const NEXT_STOP_MS = 320;
const PASSING = 14;
export const WHEEL_MS = 5000;

const img = (src: string, cls: string): HTMLImageElement => {
  const el = make('img', cls);
  el.src = src;
  el.alt = '';
  return el;
};
const face = (symbol: number): HTMLElement => {
  const el = make('div', 'og-face');
  el.append(img(ART[symbol]!, 'og-sym'));
  return el;
};
/** Symbols only to roll past, never the outcome. */
const filler = (): number => Math.floor(Math.random() * ANVIL);

export function openOgre(root: HTMLElement, onClose: () => void, machine?: Machine): () => void {
  const page = make('div', 'pg-page cs-scene cs-ogre-room');
  const head = make('div', 'pg-head');
  const timers: ReturnType<typeof setTimeout>[] = [];
  let bet: number = BETS[1];
  let busy = false;
  let closed = false;
  /** Pressed during a bonus: the rest of it goes by at once. */
  let hurry = false;

  const stats = statsPanel('slots');
  const purse = make('b');
  const total = make('b', 'og-total');
  const note = make('p', 'pg-dim');
  const said = make('p', 'cs-said', 'Six golden anvils spin the wheel.');
  said.setAttribute('aria-live', 'polite');

  const wait = (ms: number): Promise<void> =>
    new Promise((resolve) => {
      if (closed) return;
      if (hurry || motionLevel() !== 'full') return resolve();
      timers.push(setTimeout(resolve, ms));
    });

  const jackpots = make('div', 'og-jackpots');
  const amounts = (['grand', 'major', 'minor', 'mini'] as const).map((name) => {
    const box = make('div', `og-jack og-${name}`);
    const amount = make('b');
    box.append(make('span', '', name.toUpperCase()), amount);
    jackpots.append(box);
    return { name, box, amount };
  });

  const grid = make('div', 'og-grid');
  const reels = Array.from({ length: OGRE_REELS }, () => {
    const window = make('div', 'og-reel');
    const strip = make('div', 'og-strip');
    window.append(strip);
    grid.append(window);
    return { window, strip };
  });
  /** What lies over the symbols: buildings, prizes and lit cells. One per cell, in the engine's order. */
  const over = make('div', 'og-over');
  const cells = Array.from({ length: OGRE_CELLS }, (_, c) => {
    const cell = make('div', 'og-cell');
    cell.setAttribute('style', `grid-column: ${Math.floor(c / OGRE_ROWS) + 1}; grid-row: ${(c % OGRE_ROWS) + 1}`);
    over.append(cell);
    return cell;
  });
  const shown: number[] = Array.from({ length: OGRE_CELLS }, (_, c) => [0, 6, 3, 8, 10, 1, 9, 4, 5, 2, 7, 11, 3, 0, 6][c]!);
  const rest = (r: number, symbols: readonly number[]): void => {
    const strip = reels[r]!.strip;
    strip.style.transition = 'none';
    strip.style.transform = '';
    strip.replaceChildren(...symbols.map(face));
    symbols.forEach((s, row) => (shown[r * OGRE_ROWS + row] = s));
    reels[r]!.window.setAttribute('aria-label', symbols.map((s) => OGRE_SYMBOLS[s]!.name).join(', '));
  };
  const column = (g: readonly number[], r: number): number[] => g.slice(r * OGRE_ROWS, (r + 1) * OGRE_ROWS);
  for (let r = 0; r < OGRE_REELS; r++) rest(r, column(shown, r));

  let look: OgreLook = { ...BARE, grid: shown, roll: 0, pace: 1, bet };
  const tell = (part: Partial<OgreLook>): void => {
    look = { ...look, ...part };
    machine?.show(look);
  };

  const clearOver = (): void => {
    tell(BARE);
    for (const cell of cells) {
      cell.className = 'og-cell';
      cell.replaceChildren();
    }
  };

  /** Rolls the reels and stops them left to right on `to`. */
  async function roll(to: readonly number[], quick = false): Promise<void> {
    tell({ grid: [...to], roll: look.roll + 1, pace: hurry || motionLevel() !== 'full' ? 0 : quick ? 0.6 : 1, hits: [], prizes: [] });
    if (hurry || motionLevel() !== 'full') {
      for (let r = 0; r < OGRE_REELS; r++) rest(r, column(to, r));
      thunk(0);
      return;
    }
    const ticking = setInterval(tick, 90);
    timers.push(ticking);
    let anvils = 0;
    await Promise.all(
      reels.map(async (reel, r) => {
        const stop = column(to, r);
        const passing = Array.from({ length: PASSING + 4 * r }, filler);
        const all = [...stop, ...passing, ...column(shown, r)];
        const ms = (FIRST_STOP_MS + NEXT_STOP_MS * r) * (quick ? 0.6 : 1);
        reel.strip.replaceChildren(...all.map(face));
        reel.strip.style.transition = 'none';
        reel.strip.style.transform = `translateY(calc(var(--og-cell) * -${all.length - OGRE_ROWS}))`;
        void reel.strip.offsetHeight;
        reel.window.classList.add('turning');
        reel.strip.style.transition = `transform ${ms}ms cubic-bezier(0.2, 0.7, 0.3, 1.05)`;
        reel.strip.style.transform = 'translateY(0)';
        await wait(ms);
        reel.window.classList.remove('turning');
        rest(r, stop);
        thunk(r % 3);
        const here = stop.filter((s) => s === ANVIL).length;
        if (here) ping(0.6);
        anvils += here;
        if (anvils >= OGRE_TRIGGER - 2) grid.classList.add('tense');
      }),
    );
    clearInterval(ticking);
    grid.classList.remove('tense');
  }

  const light = (hits: readonly number[]): void => {
    tell({ hits });
    for (const c of hits) cells[c]!.classList.add('hit');
  };

  const overlay = make('div', 'og-overlay');
  overlay.hidden = true;
  const banner = async (big: string, small: string, ms: number): Promise<void> => {
    overlay.replaceChildren(make('b', 'og-big', big), make('span', '', small));
    overlay.className = 'og-overlay og-banner';
    overlay.hidden = false;
    tell({ words: [big, small] });
    await wait(ms);
    overlay.hidden = true;
    tell({ words: null });
  };

  /** The bonus wheel, spun to the wedge it was made to stop on. */
  async function spinWheel(at: number): Promise<void> {
    const size = 360 / WHEEL.length;
    const wheel = make('div', 'og-wheel');
    const colours = WHEEL.map((w, i) => `${WEDGE_COLOURS[w.wedge]} ${i * size}deg ${(i + 1) * size}deg`).join(', ');
    wheel.style.background = `conic-gradient(${colours})`;
    for (const [i, w] of WHEEL.entries()) {
      const label = make('span', 'og-wedge', WEDGE_NAMES[w.wedge]);
      label.style.transform = `rotate(${(i + 0.5) * size - 90}deg)`;
      wheel.append(label);
    }
    const holder = make('div', 'og-wheel-holder');
    holder.append(wheel, make('i', 'og-pointer'), make('i', 'og-hub'));
    overlay.replaceChildren(holder);
    overlay.className = 'og-overlay';
    overlay.hidden = false;
    const end = -((at + 0.5) * size);
    if (motionLevel() === 'full' && !hurry) {
      void wheel.offsetHeight;
      wheel.style.transition = `transform ${WHEEL_MS}ms cubic-bezier(0.15, 0.65, 0.1, 1)`;
      whirl(WHEEL_MS / 1000);
    }
    wheel.style.transform = `rotate(${end + 360 * 6}deg)`;
    tell({ wheel: at });
    await wait(WHEEL_MS + 600);
    overlay.hidden = true;
    tell({ wheel: null });
  }

  const ogre = img(ogreArt, 'og-ogre');
  const bubble = make('span', 'og-bubble');
  const brute = make('div', 'og-brute');
  brute.append(bubble, ogre);

  const prize = (cell: HTMLElement, win: number, extra = ''): void => {
    cell.append(make('b', `og-prize ${extra}`, n(win)));
    tell({ prizes: [...look.prizes, [cells.findIndex((c) => c === cell), win]] });
  };

  async function freeGames(round: OgreRound, wedge: keyof typeof FEATURES, gained: (x: number) => void): Promise<void> {
    const [title, line] = FEATURES[wedge];
    crowd();
    await banner(title, line, 2600);
    cabinet.classList.add('bonus', `og-${wedge}`);
    tell({ bonus: title });
    const free: OgreSpin[] = round.free ?? [];
    for (const [i, spin] of free.entries()) {
      said.textContent = `Free spin ${i + 1} of ${free.length}`;
      // Buildings stay up between spins; lit cells and prizes do not.
      for (const cell of cells) {
        cell.classList.remove('hit', 'crash');
        cell.querySelector?.('.og-prize')?.remove();
      }
      await roll(spin.grid, true);
      if (closed) return;
      if (spin.boulders) {
        for (const c of spin.boulders) cells[c]!.classList.add('crash');
        explosion();
        grid.classList.add('quake');
        await wait(420);
        grid.classList.remove('quake');
      }
      if (spin.levels) {
        let built = false;
        spin.levels.forEach((level, c) => {
          if (!level || (cells[c]!.dataset.level ?? '0') === String(level)) return;
          cells[c]!.dataset.level = String(level);
          cells[c]!.replaceChildren(img(BUILDINGS[level - 1]!, 'og-building'));
          built = true;
        });
        if (built) {
          rise(i);
          tell({ levels: spin.levels });
        }
      }
      for (const s of spin.struck ?? []) {
        prize(cells[s.cell]!, s.win);
        ping(0.6);
        await wait(180);
      }
      light(spin.hits);
      if (spin.win) blip();
      gained(spin.win);
      await wait(1000);
    }
    for (const stomp of round.stomps ?? []) {
      if (closed) return;
      const cell = cells[stomp.cell]!;
      said.textContent = 'The ogre is coming…';
      brute.classList.add('stomping');
      await wait(420);
      explosion();
      grid.classList.add('quake');
      cell.replaceChildren(img(rubbleArt, 'og-building'));
      tell({ levels: Array.from({ length: OGRE_CELLS }, (_, c) => (c === stomp.cell ? 4 : look.levels[c] ?? 0)) });
      prize(cell, stomp.win, stomp.jackpot ? 'og-jack-prize' : '');
      if (stomp.jackpot) {
        jingle(true);
        await flash(stomp.jackpot);
      }
      gained(stomp.win);
      await wait(380);
      grid.classList.remove('quake');
      brute.classList.remove('stomping');
    }
  }

  async function flash(jackpot: Jackpot): Promise<void> {
    const box = amounts.find((a) => a.name === jackpot)!.box;
    box.classList.add('won');
    await banner(`${jackpot.toUpperCase()} JACKPOT!`, `${n(JACKPOTS[jackpot] * bet)} Pizza Rolls`, 2800);
    box.classList.remove('won');
  }

  /** Shows a round from the pull of the lever to the last prize. */
  async function show(round: OgreRound): Promise<void> {
    let so = 0;
    const gained = (x: number): void => {
      so += x;
      total.textContent = so ? `WIN ${n(so)}` : '';
      tell({ total: so });
    };
    await roll(round.base.grid);
    if (closed) return;
    light(round.base.hits);
    if (round.base.win) blip();
    gained(round.base.win);

    if (round.wheel !== undefined) {
      const { wedge } = WHEEL[round.wheel]!;
      for (let c = 0; c < OGRE_CELLS; c++) if (round.base.grid[c] === ANVIL) cells[c]!.classList.add('hit');
      said.textContent = 'Six anvils! The wheel!';
      bubble.textContent = 'OOH!';
      jingle(false);
      await wait(1300);
      skip.hidden = false;
      await spinWheel(round.wheel);
      if (closed) return;
      clearOver();
      if (wedge === 'fort' || wedge === 'rockfall' || wedge === 'forge') await freeGames(round, wedge, gained);
      else {
        jingle(true);
        await flash(wedge);
        gained(JACKPOTS[wedge] * round.stake);
      }
      if (closed) return;
      hurry = false;
      skip.hidden = true;
      // Whatever was hurried past, the sum is the round's.
      total.textContent = `WIN ${n(round.win)}`;
      tell({ total: round.win, bonus: '' });
      cabinet.classList.remove('bonus', 'og-fort', 'og-rockfall', 'og-forge');
      crowd();
      await banner(round.win >= round.stake * 25 ? 'MONSTER WIN!' : 'BONUS OVER', `${n(round.win)} Pizza Rolls`, 3200);
    } else if (round.win >= round.stake * 10) {
      jingle(false);
      await banner('BIG WIN!', `${n(round.win)} Pizza Rolls`, 2000);
    }
  }

  const bets = BETS.map((amount) => button('st-btn cs-bet', String(amount), () => {
    if (busy) return;
    bet = amount;
    tell({ bet });
    draw();
  }));
  const spinButton = button('ptl-btn cs-spin og-spin', 'Stomp!', () => void spin());
  const skip = button('st-btn og-skip', 'Skip ahead', () => {
    hurry = true;
  });
  skip.hidden = true;

  /** Left alone while a round plays, so the totals do not give the end away. */
  function draw(): void {
    if (busy) return;
    stats.draw();
    purse.textContent = `${n(profile().rolls)} Pizza Rolls`;
    bets.forEach((b, i) => b.setAttribute('aria-pressed', String(BETS[i] === bet)));
    for (const a of amounts) a.amount.textContent = n(JACKPOTS[a.name] * bet);
    const { problem } = profileState();
    note.textContent = problem ?? '';
    note.hidden = !problem;
  }

  function begin(): void {
    busy = true;
    hurry = false;
    clearOver();
    for (const cell of cells) delete cell.dataset.level;
    total.textContent = '';
    bubble.textContent = '';
    spinButton.disabled = true;
    cabinet.classList.remove('won');
    leverSound();
    said.textContent = 'Spinning…';
  }

  function end(words: string, won: boolean): void {
    busy = false;
    spinButton.disabled = false;
    cabinet.classList.toggle('won', won);
    said.textContent = words;
    draw();
  }

  async function play(round: OgreRound, words: (r: OgreRound) => string): Promise<void> {
    await show(round);
    if (closed) return;
    if (!round.win) womp();
    end(words(round), round.win > round.stake);
  }

  const sum = (r: OgreRound): string => (r.win ? `You won ${n(r.win)} Pizza Rolls.` : 'No win this time.');

  async function spin(): Promise<void> {
    if (busy) return;
    begin();
    const came = await act({ k: 'ogre', bet });
    if (closed) return;
    const round = came.ogre;
    if (!round) return end(came.reason ?? 'That spin did not go through.', false);
    // The stake is gone at once; the win shows when the round has played out.
    purse.textContent = `${n(profile().rolls - round.win)} Pizza Rolls`;
    await play(round, sum);
  }

  /** Testing screen and development pages only: the next bonus in turn, nothing kept. */
  let next = 0;
  function showBonus(): void {
    if (busy) return;
    const wanted = (['fort', 'rockfall', 'forge', 'grand'] as const)[next++ % 4]!;
    for (let tries = 0; tries < 1_000_000; tries++) {
      const round = ogreRound(bet, Math.random);
      if (round.wheel === undefined || WHEEL[round.wheel]!.wedge !== wanted) continue;
      begin();
      void play(round, (r) => `Test only, nothing saved. ${sum(r)}`);
      return;
    }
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
    make('h1', 'cs-neon', 'Ogre Stomp'),
    make('span'),
  );

  const cabinet = make('div', 'og-cabinet');
  const pane = make('div', 'og-window');
  pane.append(grid, over, overlay);
  const meters = make('div', 'cs-meters');
  meters.append(purse, total);
  const controls = make('div', 'cs-controls');
  controls.append(make('span', 'cs-label', 'BET'), ...bets, spinButton, skip);
  cabinet.append(jackpots, pane, meters, said, controls);

  const pays = make('section', 'pg-card cs-pays og-pays');
  for (const [i, s] of OGRE_SYMBOLS.entries()) {
    if (i >= ANVIL) continue;
    const line = make('div', 'pg-line');
    const what = make('span');
    what.append(img(ART[i]!, 'og-small'), make('span', '', s.name));
    line.append(what, make('b', '', s.pays.join(' / ')));
    pays.append(line);
  }
  pays.append(
    make('p', 'pg-dim', '3, 4 or 5 reels in a row from the left, times your bet, for every way they line up. Boulders are wild.'),
    make('p', 'pg-dim', `${OGRE_TRIGGER} golden anvils at once spin the wheel: a jackpot, or Fort, Rockfall or Forge free spins.`),
  );

  draw();
  const stage = make('div', 'cs-stage og-stage');
  const standing = make('div', 'og-machine');
  standing.append(brute, cabinet);
  stage.append(standing, note);
  if (profileState().test) stage.append(button('st-btn cs-test', 'Test: show a bonus', showBonus));
  stage.append(...testRefill());
  const floor = make('div', 'cs-floor');
  floor.append(pays, stage, stats.element);
  page.append(head, floor);
  root.append(page);
  tell({});
  return leave;
}
