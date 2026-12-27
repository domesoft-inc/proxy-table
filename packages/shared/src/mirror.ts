// What a watched player has open on screen (menus, questions, viewers), described so a watcher's
// page can draw it again. It holds only tags, class names, text and card references: no markup, no
// addresses and no handlers, so what arrives can be drawn but can do nothing.
import type { CardRef } from './protocol.js';

export interface MirrorNode {
  /** Element name, one of MIRROR_TAGS. */
  g: string;
  /** Class names. */
  c?: string;
  /** Text, for a node without children. */
  x?: string;
  k?: MirrorNode[];
  /** A card drawn here; null: face down. Each watcher draws it with its own pictures. */
  card?: CardRef | null;
  /** What a field holds. */
  v?: string;
  /** A ticked box, or a picked choice. */
  on?: true;
  /** A scrolled list: at its end, or with its first line this many pixels above the top. */
  end?: true;
  s?: number;
  /** Something that opens and shuts, open. */
  open?: true;
  /** A button that cannot be pressed. */
  off?: true;
  /** The keyboard key, and the number key, written on a button. */
  key?: string;
  n?: string;
}

export interface MirrorPanel {
  /** Where it is on the player's window, as fractions of the window's width and height. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** The player's window in pixels, and how wide their cards are drawn: the copy is laid out alike. */
  vw?: number;
  vh?: number;
  card?: number;
  node: MirrorNode;
}

export const MIRROR_TAGS: readonly string[] = [
  'div', 'span', 'section', 'p', 'h1', 'h2', 'h3', 'h4', 'ul', 'ol', 'li', 'label', 'button', 'input', 'select', 'blockquote', 'b', 'strong', 'em',
];

export const MIRROR_LIMITS = {
  panels: 8,
  /** Nodes over all panels. */
  nodes: 1500,
  depth: 14,
  text: 600,
  /** Characters of the whole message as the player's page sends it: inside the server's size limit. */
  chars: 60_000,
} as const;

const CLASSES = /^[\w -]{0,200}$/;

const text = (v: unknown): v is string => typeof v === 'string' && v.length <= MIRROR_LIMITS.text;

function cardRef(v: unknown): CardRef | null | undefined {
  if (v === null) return null;
  if (typeof v !== 'object') return undefined;
  const { name, set, num } = v as Record<string, unknown>;
  return text(name) && text(set) && text(num) ? { name, set, num } : undefined;
}

/** A clean copy of what a client sent; undefined when any part is out of bounds. */
export function parseMirror(value: unknown): MirrorPanel[] | undefined {
  if (!Array.isArray(value) || value.length > MIRROR_LIMITS.panels) return undefined;
  let nodes = 0;
  const node = (v: unknown, depth: number): MirrorNode | undefined => {
    if (typeof v !== 'object' || v === null || depth > MIRROR_LIMITS.depth || ++nodes > MIRROR_LIMITS.nodes) return undefined;
    const { g, c, x, k, card, v: field, on, off, key, n, end, s, open } = v as Record<string, unknown>;
    if (typeof g !== 'string' || !MIRROR_TAGS.includes(g)) return undefined;
    const out: MirrorNode = { g };
    if (c !== undefined) {
      if (typeof c !== 'string' || !CLASSES.test(c)) return undefined;
      out.c = c;
    }
    if (x !== undefined) {
      if (!text(x)) return undefined;
      out.x = x;
    }
    if (field !== undefined) {
      if (!text(field)) return undefined;
      out.v = field;
    }
    if (card !== undefined) {
      const ref = cardRef(card);
      if (ref === undefined) return undefined;
      out.card = ref;
    }
    if (on !== undefined) {
      if (on !== true) return undefined;
      out.on = true;
    }
    if (off !== undefined) {
      if (off !== true) return undefined;
      out.off = true;
    }
    for (const [name, hint] of [['key', key], ['n', n]] as const) {
      if (hint === undefined) continue;
      if (typeof hint !== 'string' || hint.length > 8) return undefined;
      out[name] = hint;
    }
    if (open !== undefined) {
      if (open !== true) return undefined;
      out.open = true;
    }
    if (end !== undefined) {
      if (end !== true) return undefined;
      out.end = true;
    }
    if (s !== undefined) {
      if (typeof s !== 'number' || !Number.isInteger(s) || s < 0 || s > 5000) return undefined;
      out.s = s;
    }
    if (k !== undefined) {
      if (!Array.isArray(k)) return undefined;
      const children: MirrorNode[] = [];
      for (const child of k) {
        const clean = node(child, depth + 1);
        if (!clean) return undefined;
        children.push(clean);
      }
      out.k = children;
    }
    return out;
  };
  const panels: MirrorPanel[] = [];
  const fraction = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 1;
  for (const item of value) {
    if (typeof item !== 'object' || item === null) return undefined;
    const { x, y, w, h, vw, vh, card, node: root } = item as Record<string, unknown>;
    const clean = node(root, 0);
    if (!fraction(x) || !fraction(y) || !fraction(w) || !fraction(h) || !clean) return undefined;
    const panel: MirrorPanel = { x, y, w, h, node: clean };
    for (const [name, size] of [['vw', vw], ['vh', vh], ['card', card]] as const) {
      if (size === undefined) continue;
      if (typeof size !== 'number' || !Number.isFinite(size) || size < 1 || size > 20_000) return undefined;
      panel[name] = size;
    }
    panels.push(panel);
  }
  return panels;
}
