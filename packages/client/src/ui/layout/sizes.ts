// The arithmetic of the resizable table: what the player asked for (stored) against what fits this
// window (applied). No DOM here. The stored sizes are never shrunk by a small window, so a layout
// made on a big screen comes back when the big screen does.
import { getPref, setPref } from '../../prefs.js';

export const LAYOUT_PREF = 'layout';

/** The sizes with a handle of their own, in CSS pixels. */
export type SizeKey = 'side' | 'opp';
const SIZE_KEYS: readonly SizeKey[] = ['side', 'opp'];

/** What the player has set. A missing entry means "the default for this window". */
export type LayoutPrefs = Partial<Record<SizeKey, number>> & {
  /** Relative widths of the opponent columns, by how many opponents there are. */
  cols?: Record<string, number[]>;
};

export interface Room {
  /** Size of the whole table. */
  width: number;
  height: number;
  /** The width of a battlefield card (the card size setting). */
  cardW: number;
  /** Rows of opponents above the viewer: 1 for up to three opponents, 2 for more. */
  rows: number;
}

export interface Range {
  min: number;
  max: number;
}

export interface Layout {
  /** Width of the right rail. */
  side: number;
  /** Height of the opponents' part of the table. */
  opp: number;
  /** Height of the viewer's bottom strip (plate, hand, piles): it follows the card size. */
  strip: number;
  /** The widest a card is drawn on the viewer's battlefield and on an opponent's. */
  ownCard: number;
  oppCard: number;
  ranges: Record<SizeKey, Range>;
}

export const MIN = { side: 240, main: 640, opp: 104, battlefield: 150, strip: 150, column: 180 } as const;
const MAX_SIDE = 560;
/** A card in the hand is this much larger than one on the battlefield. */
export const HAND_SCALE = 1.12;
/** An opponent's cards against the viewer's own. */
export const OPPONENT_SCALE = 0.66;
export const CARD_RATIO = 1.4;
/**
 * A battlefield whose cards would be drawn narrower than this draws them compactly instead: a
 * shorter tile with the art (or the colour) and a one-line name, so more fit and they stay legible.
 */
export const COMPACT_CARD_W = 48;
/** A compact tile's height against its width. */
export const COMPACT_RATIO = 0.72;
/** The hand's bar, the padding around its cards and the room the fan's outer cards dip into. */
const STRIP_CHROME = 52;

export const clamp = (value: number, min: number, max: number): number => Math.min(Math.max(value, min), Math.max(min, max));

/** Keeps only the fields that make sense, whatever was found in storage. */
export function parsePrefs(raw: unknown): LayoutPrefs {
  const out: LayoutPrefs = {};
  if (typeof raw !== 'object' || raw === null) return out;
  const source = raw as Record<string, unknown>;
  const positive = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0;
  for (const key of SIZE_KEYS) {
    const n = source[key];
    if (positive(n)) out[key] = n;
  }
  if (typeof source.cols === 'object' && source.cols !== null) {
    for (const [count, widths] of Object.entries(source.cols as Record<string, unknown>)) {
      if (Array.isArray(widths) && String(widths.length) === count && widths.every(positive)) (out.cols ??= {})[count] = [...widths];
    }
  }
  return out;
}

export function loadPrefs(): LayoutPrefs {
  return parsePrefs(getPref<object>(LAYOUT_PREF, {}));
}

export function savePrefs(prefs: LayoutPrefs): void {
  setPref(LAYOUT_PREF, Object.keys(prefs).length === 0 ? undefined : prefs);
}

/** Fits the stored sizes (or the defaults) into this window. */
export function computeLayout(prefs: LayoutPrefs, room: Room): Layout {
  const sideMin = Math.min(MIN.side, Math.round(room.width * 0.4));
  const sideRange = { min: sideMin, max: Math.max(sideMin, Math.min(MAX_SIDE, room.width - MIN.main)) };
  const side = clamp(prefs.side ?? (room.width >= 1700 ? 340 : 300), sideRange.min, sideRange.max);

  // Rows of the play area. In a window too short for all the minimums, they shrink together.
  const rows = Math.max(1, room.rows);
  const tall = Math.max(0, room.height);
  const squeeze = Math.min(1, tall / (MIN.opp * rows + MIN.battlefield + MIN.strip));
  const oppMin = Math.floor(MIN.opp * rows * squeeze);
  const bfMin = Math.floor(MIN.battlefield * squeeze);
  const stripMin = Math.floor(MIN.strip * squeeze);
  // The strip is as tall as a hand card needs, but never more than a third of a short window.
  const strip = clamp(Math.round(room.cardW * HAND_SCALE * CARD_RATIO) + STRIP_CHROME, stripMin, Math.max(stripMin, Math.min(tall * 0.34, tall - oppMin - bfMin)));
  const opp = clamp(Math.round(prefs.opp ?? tall * (rows > 1 ? 0.46 : 0.33)), oppMin, tall - strip - bfMin);

  return {
    side,
    opp,
    strip,
    ownCard: Math.round(room.cardW),
    oppCard: Math.max(40, Math.round(room.cardW * OPPONENT_SCALE)),
    ranges: {
      side: sideRange,
      // Dragging the row boundary takes from the viewer's battlefield only, never from the strip.
      opp: { min: oppMin, max: Math.max(oppMin, tall - strip - bfMin) },
    },
  };
}

/** What one lane asks for: the widths of its units added up (in card widths), and how many units. */
export interface LaneNeed {
  span: number;
  units: number;
}

/** A pile's cards peek out under it: every row is this much taller than a card. */
const ROW_EXTRA = 5;

/**
 * The widest card, from `base` down to `min`, at which these groups fit the battlefield: each group
 * wraps onto as many rows as it needs and the rows must fit the height. When even the smallest
 * does not fit, the smallest is returned and the battlefield scrolls.
 */
export function fitCardWidth(lanes: readonly LaneNeed[], box: { width: number; height: number }, base: number, min: number, gap = 6, ratio = CARD_RATIO): number {
  const used = lanes.filter((lane) => lane.units > 0);
  const floor = Math.min(min, base);
  if (used.length === 0 || box.width <= 0 || box.height <= 0) return Math.round(base);
  for (let width = Math.round(base); width > floor; width -= 2) {
    let height = 0;
    for (const lane of used) {
      // Units differ in width, so a row is rarely filled to the last pixel: allow for the waste.
      const rows = Math.max(1, Math.ceil((lane.span * width * 1.08 + lane.units * gap) / box.width));
      height += rows * (width * ratio + ROW_EXTRA + gap);
    }
    if (height - gap <= box.height) return width;
  }
  return Math.round(floor);
}

/**
 * How a battlefield's lanes are set out. 'lanes': one row (or more) for each of creatures, other
 * permanents and lands. 'split': creatures keep their own rows, the other two share theirs.
 * 'flow': everything wraps as one run, still in lane order.
 */
export type Arrangement = 'lanes' | 'split' | 'flow';

/** A tighter arrangement is only worth giving up the lanes for when the cards get this much wider. */
const WORTH_IT = 1.12;

/** How a battlefield's cards are drawn: whole cards, or compact tiles (see COMPACT_CARD_W). */
export type CardFace = 'full' | 'compact';

export interface BattlefieldFit {
  width: number;
  arrangement: Arrangement;
  face: CardFace;
}

/** The best arrangement for cards of this shape: separate lanes unless a tighter one is clearly larger. */
function arrange(
  lanes: { creatures: LaneNeed; others: LaneNeed; lands: LaneNeed },
  box: { width: number; height: number },
  base: number,
  min: number,
  gap: number,
  ratio: number,
): { width: number; arrangement: Arrangement } {
  const join = (...parts: LaneNeed[]): LaneNeed => {
    const used = parts.filter((p) => p.units > 0);
    // Lanes that share a row keep a little space between them.
    return { span: used.reduce((sum, p) => sum + p.span, 0) + Math.max(0, used.length - 1) * 0.3, units: used.reduce((sum, p) => sum + p.units, 0) };
  };
  const { creatures, others, lands } = lanes;
  let best: { width: number; arrangement: Arrangement } = { width: fitCardWidth([creatures, others, lands], box, base, min, gap, ratio), arrangement: 'lanes' };
  const tighter: [Arrangement, LaneNeed[]][] = [
    ['split', [creatures, join(others, lands)]],
    ['flow', [join(creatures, others, lands)]],
  ];
  for (const [arrangement, groups] of tighter) {
    if (best.width >= base) break;
    // The break between the creatures and the rest is an empty line of its own: one more gap.
    const room = arrangement === 'split' ? { width: box.width, height: box.height - gap } : box;
    const width = fitCardWidth(groups, room, base, min, gap, ratio);
    if (width >= best.width * WORTH_IT) best = { width, arrangement };
  }
  return best;
}

/**
 * The arrangement, card width and face for a battlefield: separate lanes when the cards stay large
 * that way, else the tightest arrangement that lets them be clearly larger. A crowded battlefield
 * whose cards would still be narrower than COMPACT_CARD_W switches to compact tiles.
 */
export function fitBattlefield(
  lanes: { creatures: LaneNeed; others: LaneNeed; lands: LaneNeed },
  box: { width: number; height: number },
  base: number,
  min: number,
  gap = 6,
): BattlefieldFit {
  const full = arrange(lanes, box, base, min, gap, CARD_RATIO);
  if (full.width >= base || full.width >= COMPACT_CARD_W) return { ...full, face: 'full' };
  const compact = arrange(lanes, box, base, min, gap, COMPACT_RATIO);
  return compact.width > full.width ? { ...compact, face: 'compact' } : { ...full, face: 'full' };
}

/**
 * Pixel widths of the opponent columns sharing `space`, in proportion to `weights`, none narrower
 * than the minimum (or than an equal share, when even that does not fit).
 */
export function fitColumns(weights: readonly number[], space: number, minimum: number = MIN.column): number[] {
  const floor = Math.min(minimum, space / weights.length);
  const widths = weights.map(() => floor);
  const open = new Set(weights.map((_, i) => i));
  let left = space;
  // Fix every column that would fall under the minimum, then share the rest among the others.
  for (;;) {
    const total = [...open].reduce((sum, i) => sum + weights[i]!, 0);
    const short = [...open].filter((i) => (weights[i]! / total) * left < floor);
    if (short.length === 0) {
      for (const i of open) widths[i] = (weights[i]! / total) * left;
      return widths;
    }
    for (const i of short) {
      open.delete(i);
      left -= floor;
    }
  }
}

/** Moves the boundary between columns `at` and `at + 1` by `delta` pixels; the others stay. */
export function moveBoundary(widths: readonly number[], at: number, delta: number, minimum: number = MIN.column): number[] {
  const out = [...widths];
  const left = out[at];
  const right = out[at + 1];
  if (left === undefined || right === undefined) return out;
  const pair = left + right;
  const floor = Math.min(minimum, pair / 2);
  out[at] = clamp(left + delta, floor, pair - floor);
  out[at + 1] = pair - out[at]!;
  return out;
}
