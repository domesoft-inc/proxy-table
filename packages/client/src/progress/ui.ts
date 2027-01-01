// The pieces of the progress screens: XP bar, level-up party, drafts, chests and the board. The
// screen after a game is scoreboard.ts.
import '../store/store.css';
import './progress.css';
import { TIERS, tierOf } from '../cosmetics/rarity.js';
import { playSound } from '../store/audio.js';
import { drawChest } from '../store/chests/art.js';
import { CHESTS, type Chest } from '../store/chests/types.js';
import { BOARD_LEVEL, costOf, dividers, dividerStep, draftsWaiting, refreshesLeft, templateOf, textOf, type LevelUp } from '@proxytable/shared';
import { saveJsonFile } from '../data/saveJsonFile.js';
import { motionLevel } from '../ui/motion.js';
import { act, onProfile, parseBackup, profile, profileState, replaceProfile } from './profile.js';

export const make = <K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = ''): HTMLElementTagNameMap[K] => {
  const el = document.createElement(tag);
  el.className = className;
  if (text) el.textContent = text;
  return el;
};
export const button = (className: string, text: string, onClick: () => void): HTMLButtonElement => {
  const el = make('button', className, text);
  el.type = 'button';
  el.addEventListener('click', onClick);
  return el;
};
const n = (x: number): string => x.toLocaleString('en-US');
const chestOf = (id: string): Chest => CHESTS.find((c) => c.id === id)!;

/** Level, counter and bar. It keeps itself up to date while it is on the page. */
export function xpBar(): HTMLElement {
  const root = make('div', 'pg-xp');
  const level = make('div', 'pg-level');
  const track = make('div', 'pg-track');
  const fill = make('div', 'pg-fill');
  const marks = make('div', 'pg-marks');
  const counter = make('div', 'pg-counter');
  const note = make('div', 'pg-note');
  track.append(fill, marks, counter);
  const right = make('div', 'pg-xp-right');
  right.append(track, note);
  root.append(level, right);

  let shown = profile().level;
  const draw = (): void => {
    const p = profile();
    const needed = costOf(p.level + 1);
    level.replaceChildren(make('small', '', 'LEVEL'), make('b', '', n(p.level)));
    counter.textContent = `${n(p.xp)} / ${n(needed)} XP`;
    note.textContent = `${n(needed - p.xp)} to level ${n(p.level + 1)} · a mark every ${n(dividerStep(needed))} XP${p.streak > 1 ? ` · ${p.streak} win streak: ${p.streak}x XP` : ''}`;
    marks.replaceChildren(
      ...dividers(needed).map((at) => {
        const mark = make('i');
        mark.style.left = `${at * 100}%`;
        return mark;
      }),
    );
    if (p.level !== shown) {
      // Start the new level's bar from empty rather than sliding back down.
      fill.style.transition = 'none';
      fill.style.width = '0%';
      void fill.offsetWidth;
      fill.style.transition = '';
      shown = p.level;
      level.classList.remove('pop');
      void level.offsetWidth;
      level.classList.add('pop');
    }
    fill.style.width = `${(p.xp / needed) * 100}%`;
    track.classList.remove('bump');
    void track.offsetWidth;
    track.classList.add('bump');
  };
  draw();
  const off = onProfile(() => {
    if (!root.isConnected && root.dataset.seen) return off();
    if (root.isConnected) root.dataset.seen = '1';
    draw();
  });
  return root;
}

/** Confetti, two air horns and a jingle. */
export function celebrate(level: number): void {
  playSound('sound-airhorn');
  setTimeout(() => playSound('sound-airhorn'), 420);
  setTimeout(() => playSound('sound-level-up'), 950);
  const root = make('div', 'pg-party');
  root.append(make('div', 'pg-banner', `LEVEL ${n(level)}!`));
  const canvas = make('canvas');
  root.append(canvas);
  document.body.append(root);
  // Confetti only with Motion on Full in Settings: the banner alone otherwise.
  if (motionLevel() !== 'full') return void setTimeout(() => root.remove(), 2500);
  const width = (canvas.width = window.innerWidth);
  const height = (canvas.height = window.innerHeight);
  const ctx = canvas.getContext('2d')!;
  const colors = ['#ff4fc3', '#4dfff0', '#ffd23f', '#5fd07a', '#4a9dff', '#ff5136', '#b45cff'];
  // Two cannons, one in each bottom corner, and some falling from above.
  const bits = Array.from({ length: 320 }, (_, i) => {
    const side = i % 3;
    const angle = -Math.PI / 2 + (side === 0 ? 0.5 : -0.5) + (Math.random() - 0.5) * 0.9;
    const speed = height * (0.9 + Math.random() * 0.9);
    return side === 2
      ? { x: Math.random() * width, y: -Math.random() * height * 0.5, vx: (Math.random() - 0.5) * 80, vy: 120 + Math.random() * 160, spin: Math.random() * 9, color: colors[i % 7]!, size: 6 + Math.random() * 8 }
      : { x: side === 0 ? 0 : width, y: height, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, spin: Math.random() * 9, color: colors[i % 7]!, size: 6 + Math.random() * 8 };
  });
  let last = performance.now();
  const start = last;
  const tick = (now: number): void => {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    ctx.clearRect(0, 0, width, height);
    for (const b of bits) {
      b.vy += 700 * dt;
      b.vx *= 1 - 0.9 * dt;
      b.vy *= 1 - 0.9 * dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.spin += 7 * dt;
      ctx.save();
      ctx.translate(b.x, b.y);
      ctx.rotate(b.spin);
      ctx.fillStyle = b.color;
      ctx.fillRect(-b.size / 2, -b.size / 4, b.size, (b.size / 2) * Math.abs(Math.cos(b.spin * 1.7)) + 1);
      ctx.restore();
    }
    if (now - start < 3600) requestAnimationFrame(tick);
    else root.remove();
  };
  requestAnimationFrame(tick);
}

/** One party for however many levels were gained. */
export function celebrateAll(levels: readonly LevelUp[]): void {
  if (levels.length) celebrate(levels[levels.length - 1]!.level);
}

function chestPicture(chest: Chest, width = 150, height = 150): HTMLCanvasElement {
  const canvas = make('canvas', 'pg-chest');
  const scale = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = width * scale;
  canvas.height = height * scale;
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;
  const ctx = canvas.getContext('2d')!;
  let t = 0;
  let last = performance.now();
  let seen = false;
  const tick = (now: number): void => {
    if (canvas.isConnected) seen = true;
    else if (seen) return;
    t += Math.min(50, now - last);
    last = now;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.clearRect(0, 0, width, height);
    drawChest(ctx, chest, { x: 0, y: 0, width, height }, { t, charge: 0, open: 0 });
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  return canvas;
}

const tierColor = (chest: Chest): string => TIERS[tierOf(chest.tier)]!.color;

/** The opening only moves when it is told to: this keeps telling it until it is closed. */
let opening = false;

/** One opening at a time: a second press while the first is loading or showing does nothing. */
export function openEarned(chest: Chest, from: { x: number; y: number; width: number; height: number }): void {
  if (opening) return;
  opening = true;
  // Fetched when a chest is first opened: the opening can show any item, so it brings every theme with it.
  void import('../store/chests/opening.js').then(
    ({ openOverlay }) => {
      let open = true;
      const shown = openOverlay(chest, from, () => ((open = false), (opening = false)), { once: true });
      let last = performance.now();
      const tick = (now: number): void => {
        if (!open) return;
        shown.frame(now, Math.min(50, now - last));
        last = now;
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    },
    // Nothing was spent: the chest is still there to open.
    (error: unknown) => {
      opening = false;
      console.error('The chest opening could not be loaded; the chest is kept.', error);
    },
  );
}

/** Waiting drafts and waiting chests. */
export function rewards(): HTMLElement {
  const root = make('section', 'pg-card');
  const draw = (): void => {
    const p = profile();
    root.replaceChildren(make('h2', '', 'Your chests'));
    const pick = p.drafts[0];
    if (pick) {
      root.append(make('p', 'pg-dim', `Pick 1 of 3${draftsWaiting(p) > 1 ? ` · ${draftsWaiting(p).toLocaleString('en-US')} drafts waiting` : ''}`));
      const row = make('div', 'pg-row');
      row.append(
        ...pick.map((id) => {
          const chest = chestOf(id);
          const choice = button('pg-pick', '', () => void act({ k: 'pickDraft', index: 0, chest: id }));
          choice.style.setProperty('--tier', tierColor(chest));
          choice.append(chestPicture(chest, 180, 180), make('b', '', chest.name), make('small', '', 'Take this one'));
          return choice;
        }),
      );
      root.append(row);
    }
    if (p.chests.length) {
      root.append(make('p', 'pg-dim', 'Ready to open'));
      const row = make('div', 'pg-row');
      row.append(
        ...p.chests.map((id) => {
          const chest = chestOf(id);
          const tile = button('pg-pick', '', () => {
            const box = tile.getBoundingClientRect();
            openEarned(chest, { x: box.left, y: box.top, width: box.width, height: box.width });
          });
          tile.style.setProperty('--tier', tierColor(chest));
          tile.append(chestPicture(chest), make('b', '', chest.name), make('small', '', 'Open'));
          return tile;
        }),
      );
      root.append(row);
    }
    if (!pick && !p.chests.length) root.append(make('p', 'pg-dim', p.level < 1 ? 'Finish a game to earn your Store Key and first chest.' : 'None waiting. Every other level brings a pick of three.'));
  };
  draw();
  const off = onProfile(() => (root.isConnected ? draw() : off()));
  return root;
}

/** From this many entries the board shows only some, with the rest behind View All. */
const LONG_BOARD = 5;

/** `hideLocked`: not there at all until it is unlocked, as on the main menu. */
export function challengeBoard(hideLocked = false): HTMLElement {
  const root = make('section', 'pg-card');
  /** The View All screen, while it is open. */
  let all: HTMLElement | null = null;
  const escape = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') return close();
    if (e.key !== 'Tab' || !all) return;
    // Tab stays among the overlay's own buttons, not on what it covers.
    const buttons = [...all.querySelectorAll('button')].filter((b) => !b.disabled);
    if (!buttons.length) return;
    e.preventDefault();
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
    buttons[(at + (e.shiftKey ? -1 : 1) + buttons.length) % buttons.length]!.focus();
  };
  /** Watches for the board being taken off the screen while the overlay is up. */
  let watch: MutationObserver | null = null;
  const close = (): void => {
    const was = all;
    all?.remove();
    all = null;
    watch?.disconnect();
    watch = null;
    document.removeEventListener('keydown', escape);
    if (was && root.isConnected) root.querySelector<HTMLElement>('.pg-view-all')?.focus();
  };
  const viewAll = (): void => {
    all = make('div', 'pg-all');
    all.addEventListener('click', (e) => {
      if (e.target === all) close();
    });
    document.addEventListener('keydown', escape);
    document.body.append(all);
    draw();
    all.querySelector<HTMLElement>('button')?.focus();
    if (typeof MutationObserver === 'function') {
      watch = new MutationObserver(() => {
        if (!root.isConnected) close();
      });
      watch.observe(document.body, { childList: true, subtree: true });
    }
  };
  const draw = (): void => {
    const p = profile();
    root.hidden = hideLocked && p.level < BOARD_LEVEL;
    const { left, resetsAt } = refreshesLeft(p);
    const head = make('div', 'pg-head');
    head.append(make('h2', '', 'Challenge board'));
    if (p.level < BOARD_LEVEL) {
      // Another open copy can put an earlier profile back.
      if (all) {
        close();
        // The board and its button are gone: the keyboard goes to what is still there.
        [...document.querySelectorAll<HTMLButtonElement>('button')].find((b) => !b.disabled && !root.contains(b) && b.offsetParent)?.focus();
      }
      root.replaceChildren(head, make('p', 'pg-dim', `🔒 Unlocks at level ${BOARD_LEVEL}.`));
      return;
    }
    const hours = resetsAt ? Math.max(1, Math.ceil((resetsAt - Date.now()) / 3_600_000)) : 0;
    head.append(make('span', 'pg-dim', `${left} of 3 refreshes${resetsAt ? ` · reset in ${hours} h` : ''}`));
    const listOf = (challenges: typeof p.board): HTMLElement => {
      const list = make('div', 'pg-board');
      list.append(
      ...challenges.map((c) => {
        const t = templateOf(c)!;
        const card = make('div', `pg-challenge ${t.xp > 100_000 ? 'brutal' : t.xp > 25_000 ? 'hard' : t.xp > 1000 ? 'mid' : 'quick'}`);
        const bar = make('div', 'pg-mini');
        const fill = make('i');
        const share = t.also ? (c.progress / t.target + (c.progress2 ?? 0) / t.also.target) / 2 : c.progress / t.target;
        fill.style.width = `${share * 100}%`;
        bar.append(fill);
        const swap = button('st-btn', '⟳', () => void act({ k: 'refresh', key: c.key }));
        swap.title = 'Swap for another';
        swap.disabled = left <= 0;
        const foot = make('div', 'pg-head');
        foot.append(make('span', 'pg-dim', t.also ? `${n(c.progress)} / ${n(t.target)} · ${n(c.progress2 ?? 0)} / ${n(t.also.target)}` : `${n(c.progress)} / ${n(t.target)}`), make('b', 'pg-gain', `+${n(t.xp)} XP`), swap);
        card.append(make('span', 'pg-text', textOf(c)), bar, foot);
        return card;
      }),
      );
      return list;
    };
    const long = p.board.length >= LONG_BOARD;
    // A long board shows what is under way, or its first three when nothing is.
    const started = p.board.filter((c) => c.progress > 0 || (c.progress2 ?? 0) > 0);
    const shown = !long ? p.board : started.length ? started : p.board.slice(0, 3);
    root.replaceChildren(head, make('p', 'pg-dim', p.deck ? `Dealt for your deck: ${p.deck.name}` : 'Finish a game to get challenges about the cards in your deck.'), listOf(shown));
    if (long) root.append(button('st-btn pg-view-all', `View All (${p.board.length})`, viewAll));
    if (all) {
      const top = all.querySelector('.pg-card')?.scrollTop ?? 0;
      const card = make('section', 'pg-card');
      card.setAttribute('role', 'dialog');
      card.setAttribute('aria-modal', 'true');
      card.setAttribute('aria-labelledby', 'pg-all-title');
      const title = make('div', 'pg-head');
      const heading = make('h2', '', 'All challenges');
      heading.id = 'pg-all-title';
      title.append(heading, make('span', 'pg-dim', `${left} of 3 refreshes`), button('st-btn', 'Close', close));
      card.append(title, listOf(p.board));
      // A redraw must not drop the keyboard's place.
      const held = [...all.querySelectorAll('button')].indexOf(document.activeElement as HTMLButtonElement);
      all.replaceChildren(card);
      card.scrollTop = top;
      if (held >= 0) {
        // The last refresh leaves the button used disabled; Close can always take the focus.
        const buttons = all.querySelectorAll('button');
        const next = buttons[held];
        (next && !next.disabled ? next : buttons[0])?.focus();
      }
    }
  };
  draw();
  const off = onProfile(() => {
    if (root.isConnected) return draw();
    close();
    off();
  });
  return root;
}

/** Hands the player a copy of their profile as a file. False when they cancelled. */
const keepCopy = (text: string, name: string): Promise<boolean> => saveJsonFile(text, name, { title: 'Save a copy of your profile', kind: 'Profile' });

/** Saving a copy of the profile, and putting one back. */
export function backupCard(): HTMLElement {
  const root = make('section', 'pg-card');
  const message = make('p', 'pg-dim');
  const say = (): void => void (message.textContent = profileState().problem ?? '');
  const picker = make('input');
  picker.type = 'file';
  picker.accept = '.json,application/json';
  picker.hidden = true;
  picker.addEventListener('change', () => {
    const file = picker.files?.[0];
    picker.value = '';
    if (!file) return;
    message.textContent = '';
    void file.text().then(
      (text) => {
        const next = parseBackup(text);
        if (!next) return void (message.textContent = 'That file is not a profile backup. Nothing was changed.');
        // Asked on the page: the desktop window's confirm() does not wait for an answer.
        message.replaceChildren(
          `Replace your profile with this backup (level ${n(next.level)}, ${n(next.rolls)} Pizza Rolls)? What you have now is lost unless you back it up first. `,
          button('st-btn', 'Yes, replace it', () => {
            replaceProfile(next);
            message.textContent = 'Backup restored.';
          }),
          button('st-btn', 'Keep mine', () => (message.textContent = '')),
        );
      },
      () => void (message.textContent = 'That file could not be read. Nothing was changed.'),
    );
  });
  const row = make('div', 'pg-controls');
  row.append(
    button('st-btn', 'Back up my profile', () => {
      if (profileState().unreadable) return void (message.textContent = 'There is nothing to back up: your saved profile could not be read.');
      const name = `proxy-table-profile-${new Date().toISOString().slice(0, 10)}.json`;
      void keepCopy(JSON.stringify(profile(), null, 2), name).then(
        (kept) => kept && (message.textContent = 'Backup saved.'),
        () => (message.textContent = 'The backup could not be saved.'),
      );
    }),
    button('st-btn', 'Restore a backup', () => picker.click()),
    picker,
  );
  say();
  const off = onProfile(() => (root.isConnected ? say() : off()));
  root.append(make('p', 'pg-dim', 'It is kept on this computer only. A backup carries it to another one.'), row, message);
  return root;
}
