// What a card wears, drawn on the card: the border and aura for as long as it is there, its entrance
// when it arrives and its attack across the window. This is the one place an item id becomes an
// effect.
import { getPref, onPref, setPref } from '../prefs.js';
import { motionLevel } from '../ui/motion.js';
import { onSight, sight } from '../ui/sight.js';
import type { Look } from '@proxytable/shared';
import { ATTACKS as AIM, AURAS, BORDERS as FRAMES, ENTRANCES as GROUND } from '../set/index.js';
import { FRAME_BLEED, type FrameEffect, type Rect } from './types.js';
import './worn.css';

const PREF = 'cardEffects';
/** The "Card effects" setting: what cards wear, and the looks of their keywords (ui/fx/card.ts). */
export const EFFECTS_PREF = PREF;
export const effectsOn = (): boolean => getPref(PREF, true);
export const setEffectsOn = (on: boolean): void => setPref(PREF, on ? undefined : false);
const moving = (): boolean => motionLevel() === 'full';

/** How far into its life an effect is drawn when it is to stand still. */
const STILL_AT = 900;
/** How long an attack's line is aimed before it strikes. */
const AIM_MS = 700;
const AIM_MAX_MS = 4000;
/**
 * Borders and auras are painted at most this often, whatever the screen's own rate: each is a few
 * hundred canvas calls a card, and a look goes on every copy of a card.
 */
export const PAINT_MS = 1000 / 30;
/** And at most this often while another window is in front: the table may still be watched. */
export const BEHIND_MS = 1000 / 10;
/** How many dressed cards move at once; those past it are drawn and stand still until one leaves. */
export const MOVING_AT_ONCE = 16;

/**
 * A card dressed and not on the screen after this many looks, one a frame, never will be: it came and
 * went between two frames, as cards do all the while the window is minimized and no frame is drawn.
 */
export const LOOKED_FOR = 600;

interface Worn {
  look: Look;
  still: boolean;
  /** Has been on the screen; once it leaves, it is forgotten. */
  shown: boolean;
  /** How many times it was looked for on the screen and was not there yet. */
  missed: number;
  /** The card size the effects were made for; '' before they are made. */
  size: string;
  t: number;
  /** Has been drawn at least once since its effects were made. */
  painted: boolean;
  /** When it was last dressed, on the page's clock. */
  since: number;
  running: { id: string; effect: FrameEffect; canvases: HTMLCanvasElement[]; under: CanvasRenderingContext2D; over: CanvasRenderingContext2D }[];
}

/** Cosmetics that threw: each is left off until the page is loaded again, and the rest go on. */
const broken = new Set<string>();
/**
 * Turns a cosmetic off and takes it off everything wearing or playing it now: a tile that stands
 * still is not painted again, so it cannot wait for the next painting.
 */
function fail(id: string, error: unknown): void {
  if (broken.has(id)) return;
  broken.add(id);
  console.error(`The cosmetic ${id} failed and is turned off until Proxy Table is started again.`, error);
  for (const entry of worn.values()) {
    entry.running = entry.running.filter((run) => {
      if (run.id === id) for (const c of run.canvases) c.remove();
      return run.id !== id;
    });
  }
  for (const run of passing) {
    if (run.id !== id) continue;
    passing.delete(run);
  }
  // A drawing that stopped half way may have left the shared pictures clipped or turned: new ones
  // are made for whatever is still playing.
  dropStage();
}

const worn = new Map<HTMLElement, Worn>();
/** Short effects in progress, drawn on the stage; `draw` returns false when it is done. */
interface Passing {
  id: string;
  /** An entrance, which also draws under its card; an attack draws on `over` alone. */
  ground: boolean;
  draw(under: CanvasRenderingContext2D, over: CanvasRenderingContext2D, dt: number): boolean;
}
const passing = new Set<Passing>();
/**
 * The pictures over the window that every entrance and attack in progress is drawn on: one for
 * what goes over the cards and, while an entrance plays, one for what goes under them. Each is
 * the size of the window, so there are two at most however many effects play at once, and none
 * while nothing plays.
 */
interface Layer {
  el: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
}
const stage: { under: Layer | null; over: Layer | null; size: string } = { under: null, over: null, size: '' };
function dropLayer(side: 'under' | 'over'): void {
  stage[side]?.el.remove();
  stage[side] = null;
}
function dropStage(): void {
  dropLayer('under');
  dropLayer('over');
}
function layer(side: 'under' | 'over'): CanvasRenderingContext2D | null {
  if (!stage[side]) {
    const made = canvas(window.innerWidth, window.innerHeight, `worn-aim worn-aim-${side}`);
    if (!made) return null;
    stage[side] = { el: made[0], ctx: made[1] };
    document.body.append(made[0]);
  }
  return stage[side]!.ctx;
}
let ticking = false;
let last = 0;
/** Time since the dressed cards were last painted, and whether they are to be looked at this frame whatever it is. */
let owed = 0;
let due = true;
/** Whether any dressed card still needs frames: one that moves, or one not on the screen yet. */
let wearing = false;

function canvas(width: number, height: number, className: string): [HTMLCanvasElement, CanvasRenderingContext2D] | null {
  const el = document.createElement('canvas');
  const scale = Math.min(2, window.devicePixelRatio || 1);
  el.width = width * scale;
  el.height = height * scale;
  el.className = className;
  const ctx = el.getContext('2d');
  if (!ctx) return null;
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  return [el, ctx];
}

const clear = (ctx: CanvasRenderingContext2D): void => {
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.restore();
};

/** A pair of canvases under and over `el`, reaching `bleed` card widths past it. */
function layers(el: HTMLElement, bleed: number) {
  const w = el.clientWidth;
  const h = el.clientHeight;
  const pad = w * bleed;
  const made = (['under', 'over'] as const).map((side) => canvas(w + 2 * pad, h + 2 * pad, `worn-canvas worn-${side}`));
  if (made.some((m) => !m)) return null;
  const [[under, underCtx], [over, overCtx]] = made as [[HTMLCanvasElement, CanvasRenderingContext2D], [HTMLCanvasElement, CanvasRenderingContext2D]];
  for (const c of [under, over]) Object.assign(c.style, { left: `${-pad}px`, top: `${-pad}px`, width: `${w + 2 * pad}px`, height: `${h + 2 * pad}px` });
  el.classList.add('worn-card');
  el.append(under, over);
  return { canvases: [under, over], under: underCtx, over: overCtx, rect: { x: pad, y: pad, width: w, height: h } satisfies Rect };
}

/** How often tiles that have left the screen are looked for, and how long one may take to get there. */
export const FORGET_MS = 30_000;
let sweeping: ReturnType<typeof setTimeout> | undefined;
/**
 * Lets go of the tiles that are gone. The painting does so too, but only while something moves and
 * the window is showing; and a tile replaced before it was ever on the screen it goes on waiting
 * for, with every card of the table that tile was in kept in memory.
 */
function sweep(): void {
  sweeping = undefined;
  for (const [el, entry] of worn) if (!el.isConnected && (entry.shown || performance.now() - entry.since >= FORGET_MS)) worn.delete(el);
  if (worn.size > 0) sweepLater();
}
function sweepLater(): void {
  sweeping ??= setTimeout(sweep, FORGET_MS);
}

function unmake(entry: Worn): void {
  for (const { canvases } of entry.running) for (const c of canvases) c.remove();
  entry.running = [];
  entry.size = '';
}

/** Takes off what a tile still has from before it left the screen and was let go of. */
function strip(el: HTMLElement): void {
  for (const old of [...el.childNodes]) if ((old as Partial<HTMLElement>).className?.includes?.('worn-canvas')) (old as HTMLElement).remove();
}

function make(el: HTMLElement, entry: Worn): void {
  unmake(entry);
  strip(el);
  entry.size = `${el.clientWidth}x${el.clientHeight}`;
  entry.t = 0;
  entry.painted = false;
  // The aura first, so the border is drawn over it.
  for (const item of [AURAS.find((a) => a.id === entry.look.aura), FRAMES.find((f) => f.id === entry.look.border)]) {
    if (!item || broken.has(item.id)) continue;
    const made = layers(el, FRAME_BLEED);
    if (!made) return;
    try {
      entry.running.push({ id: item.id, effect: item.create(made.rect), canvases: made.canvases, under: made.under, over: made.over });
    } catch (error) {
      for (const c of made.canvases) c.remove();
      fail(item.id, error);
    }
  }
}

function paint(entry: Worn, dt: number): void {
  entry.t += dt;
  entry.painted = true;
  for (const { id, effect, under, over } of entry.running) {
    if (broken.has(id)) continue;
    clear(under);
    clear(over);
    try {
      effect.draw(under, over, entry.t, dt);
    } catch (error) {
      fail(id, error);
    }
  }
}

const onScreen = (el: HTMLElement): boolean => {
  const r = el.getBoundingClientRect();
  return r.bottom > -100 && r.right > -100 && r.top < window.innerHeight + 100 && r.left < window.innerWidth + 100;
};

/**
 * Looks at every dressed card: makes what is new or resized, and paints those that move. With a
 * `dt` below zero it is not time to paint yet, and only what has never been drawn is.
 */
function paintWorn(dt: number): void {
  let busy = false;
  let unmade = false;
  let movingNow = 0;
  for (const [el, entry] of worn) {
    if (!el.isConnected) {
      // A tile is dressed before it is put on the screen; one that has left it is dropped.
      if (entry.shown || ++entry.missed > LOOKED_FOR) worn.delete(el);
      else busy = unmade = true;
      continue;
    }
    entry.shown = true;
    const resized = el.clientWidth > 0 && entry.size !== `${el.clientWidth}x${el.clientHeight}`;
    if (resized) {
      make(el, entry);
      if (entry.still) paint(entry, STILL_AT);
    }
    if (entry.size === '') unmade = true;
    if (entry.still) busy ||= entry.size === '';
    else {
      busy = true;
      // A card whose every cosmetic failed has nothing left to draw, and takes no place.
      if (!entry.size || entry.running.length === 0 || !onScreen(el)) continue;
      // The first few in the order they were dressed move. One past them is drawn once, or stays
      // as it was last drawn, and moves again when there is room.
      if (movingNow < MOVING_AT_ONCE) {
        movingNow++;
        if (dt >= 0 || !entry.painted) paint(entry, Math.max(0, dt));
      } else if (!entry.painted) paint(entry, STILL_AT);
    }
  }
  wearing = busy;
  // Something with no size yet is looked at again on the very next frame.
  due = unmade;
}

/** Draws every entrance and attack in progress on the stage, which goes when the last has ended. */
function playPassing(dt: number): void {
  // The pictures are the size the window had when they were made.
  const size = `${window.innerWidth}x${window.innerHeight}`;
  if (stage.size !== size) dropStage();
  stage.size = size;
  const over = layer('over');
  // An attack is never handed the lower picture, so the upper one may stand in for it.
  const grounded = [...passing].some((run) => run.ground);
  if (!grounded) dropLayer('under');
  const under = grounded ? layer('under') : over;
  if (!over || !under) {
    passing.clear();
    return dropStage();
  }
  clear(over);
  if (under !== over) clear(under);
  for (const run of [...passing]) {
    let going = false;
    over.save();
    if (under !== over) under.save();
    try {
      going = run.draw(under, over, dt);
    } catch (error) {
      // The stage went with it; what else is playing is drawn again on the next frame.
      fail(run.id, error);
      break;
    }
    if (under !== over) under.restore();
    over.restore();
    if (!going) passing.delete(run);
  }
  if (!passing.size) dropStage();
}

function tick(now: number): void {
  // Nobody sees it: everything stays as it was last drawn until the page is shown again (onSight, below).
  if (sight() === 'hidden') {
    ticking = false;
    return;
  }
  const dt = Math.max(0, Math.min(50, now - last));
  last = now;
  owed += dt;
  // The frame's own time is rounded by the browser, so a frame a hair early still counts.
  const every = sight() === 'behind' ? BEHIND_MS : PAINT_MS;
  const paintNow = owed >= every - 2;
  if (due || paintNow) paintWorn(paintNow ? Math.min(Math.max(50, every), owed) : -1);
  if (paintNow) owed = 0;
  if (passing.size) playPassing(dt);
  if (wearing || passing.size) requestAnimationFrame(tick);
  else ticking = false;
}

function wake(): void {
  if (ticking || sight() === 'hidden' || typeof requestAnimationFrame !== 'function') return;
  ticking = true;
  due = true;
  last = performance.now();
  requestAnimationFrame(tick);
}

// Shown again, every effect goes on from where it stood: the time it was hidden does not count, also
// when the browser kept a frame asked for before then.
onSight((_now, before) => {
  if (before !== 'hidden') return;
  if (ticking) last = performance.now();
  else if (worn.size > 0 || passing.size > 0) wake();
});

/** Puts a card's border and aura on its element, or takes them off; calling again with the same costs nothing. */
export function dress(el: HTMLElement, look: Look | undefined, { still = false }: { still?: boolean } = {}): void {
  const wears = effectsOn() && !!(look?.border || look?.aura);
  const before = worn.get(el);
  if (!wears) {
    if (before) {
      unmake(before);
      worn.delete(el);
    } else if (el.classList?.contains('worn-card')) strip(el);
    return;
  }
  const flat = still || !moving();
  if (before) before.since = performance.now();
  if (before && before.still === flat && before.look.border === look!.border && before.look.aura === look!.aura) return wake();
  if (before) unmake(before);
  worn.set(el, { look: look!, still: flat, shown: before?.shown ?? false, missed: 0, size: '', t: 0, painted: false, since: performance.now(), running: [] });
  sweepLater();
  due = true;
  wake();
}

/** Whether a card's border or aura is on it, which it stays when the card is taken off the page and put back. */
export const isDressed = (el: HTMLElement): boolean => Array.from(el.children).some((c) => c.classList.contains('worn-canvas'));

/**
 * Plays a card's entrance round it, once it has a size. It is drawn over the window rather than
 * inside the card, so it never makes the battlefield scroll.
 */
export function playEntrance(el: HTMLElement, id: string | undefined): void {
  const item = GROUND.find((g) => g.id === id);
  if (!item || broken.has(item.id) || !effectsOn() || !moving() || typeof requestAnimationFrame !== 'function') return;
  requestAnimationFrame(() => {
    if (!el.isConnected || !el.clientWidth) return;
    const box = el.getBoundingClientRect();
    const rect: Rect = { x: box.x, y: box.y, width: box.width, height: box.height };
    let effect: ReturnType<typeof item.create>;
    try {
      effect = item.create(rect);
    } catch (error) {
      return fail(item.id, error);
    }
    let t = 0;
    const draw = (under: CanvasRenderingContext2D, over: CanvasRenderingContext2D, dt: number): boolean => {
      t += dt;
      if (!el.isConnected) return false;
      // What belongs under the card is not drawn where the card is, so its face stays clear. The
      // lower picture is shared, so this is a clip for this entrance alone, not a rubbing out.
      under.beginPath();
      under.rect(0, 0, window.innerWidth, window.innerHeight);
      under.rect(rect.x, rect.y, rect.width, rect.height);
      under.clip('evenodd');
      under.beginPath();
      return effect.draw(under, over, t, dt);
    };
    passing.add({ id: item.id, ground: true, draw });
    wake();
  });
}

const centre = (el: Element) => {
  const r = el.getBoundingClientRect();
  return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
};

/** Draws a card's attack from it to its target: the line, then the hit. */
export function playAttack(from: Element, to: Element, id: string | undefined): void {
  const item = AIM.find((a) => a.id === id);
  if (!item || broken.has(item.id) || !effectsOn() || !moving()) return;
  // Where they are now: the elements may be redrawn while it plays.
  const a = centre(from);
  const b = centre(to);
  let effect: ReturnType<typeof item.create>;
  try {
    effect = item.create(() => a, () => b);
  } catch (error) {
    return fail(item.id, error);
  }
  let t = 0;
  let released = false;
  const draw = (_under: CanvasRenderingContext2D, ctx: CanvasRenderingContext2D, dt: number): boolean => {
    t += dt;
    if (!released && t > AIM_MS) {
      released = true;
      effect.release();
    }
    return t < AIM_MAX_MS && effect.draw(ctx, t, dt);
  };
  passing.add({ id: item.id, ground: false, draw });
  wake();
}

// Turning the effects off takes them off what is on the screen at once.
onPref(PREF, () => {
  if (effectsOn()) return;
  for (const [el, entry] of worn) {
    unmake(entry);
    worn.delete(el);
  }
});
