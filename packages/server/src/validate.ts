// Input checks for client messages. Every client field is untrusted: these return null (or false)
// for anything malformed instead of throwing.
import type { CardRef, Phase, Zone } from '@proxytable/shared';
import { LIMITS, PHASES, ZONES } from '@proxytable/shared';

export function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** A seat number as a client sends it; whether anyone sits there is for the room to say. */
export function seatIn(v: unknown): number | null {
  return intIn(v, 0, LIMITS.maxPlayers - 1) ? v : null;
}

export function intIn(v: unknown, min: number, max: number): v is number {
  return typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;
}

const spaceControls = (s: string): string => s.replace(/[\u0000-\u001f\u007f]/g, ' ');

/** A string with control characters removed and trimmed, within length bounds; else null. */
export function cleanText(v: unknown, min: number, max: number): string | null {
  if (typeof v !== 'string') return null;
  const s = spaceControls(v).trim();
  return s.length >= min && s.length <= max ? s : null;
}

/**
 * A card name, NOT trimmed: Cockatrice tells same-named tokens apart by trailing spaces. Control
 * characters become spaces; a blank or over-long name is null.
 */
function cardName(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const s = spaceControls(v);
  return s.trim() !== '' && s.length <= MAX_CARD_NAME ? s : null;
}

const MAX_CARD_NAME = 200;

/** Copies only name/set/num, so no extra payload rides along on a card. */
export function cardRef(v: unknown): CardRef | null {
  if (!isObject(v)) return null;
  const name = cardName(v.name);
  const set = v.set === undefined ? '' : cleanText(v.set, 0, 32);
  const num = v.num === undefined ? '' : cleanText(v.num, 0, 32);
  if (name === null || set === null || num === null) return null;
  return { name, set, num };
}

export function cardRefs(v: unknown, max: number): CardRef[] | null {
  if (!Array.isArray(v) || v.length > max) return null;
  const out: CardRef[] = [];
  for (const item of v) {
    const r = cardRef(item);
    if (!r) return null;
    out.push(r);
  }
  return out;
}

export function zone(v: unknown): Zone | null {
  return typeof v === 'string' && (ZONES as readonly string[]).includes(v) ? (v as Zone) : null;
}

export function phase(v: unknown): Phase | null {
  return typeof v === 'string' && (PHASES as readonly string[]).includes(v) ? (v as Phase) : null;
}

export function iid(v: unknown): string | null {
  return typeof v === 'string' && v.length > 0 && v.length <= 64 ? v : null;
}

/** Counter names: start with a letter, digit or sign, then a short run of safe characters. */
export function counterKind(v: unknown): string | null {
  return typeof v === 'string' && /^[A-Za-z0-9+-][A-Za-z0-9:+/_ .-]{0,31}$/.test(v) ? v : null;
}

export const POS_LIMIT = 100_000;

export function position(v: unknown): { x: number; y: number } | null {
  if (!isObject(v)) return null;
  const { x, y } = v;
  const ok = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= POS_LIMIT;
  return ok(x) && ok(y) ? { x, y } : null;
}
