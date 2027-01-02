// A player's receipt is shown to everyone else, so what the screen reads of it has to be there.
import { UNLOCKS, type Receipt } from '@proxytable/shared';

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const numbers = (o: unknown, keys: readonly string[]): boolean => isObject(o) && keys.every((k) => Number.isFinite(o[k]));
const list = (v: unknown, each: (item: unknown) => boolean): boolean => Array.isArray(v) && v.every(each);
const text = (o: unknown, key: string): boolean => isObject(o) && typeof o[key] === 'string';

export function isReceipt(r: unknown): r is Receipt {
  return (
    isObject(r) &&
    numbers(r, ['score', 'rolls', 'baseXp', 'streak', 'multiplier', 'matchXp', 'welcomeXp', 'totalXp']) &&
    (r.bonuses === undefined || list(r.bonuses, (b) => text(b, 'text') && numbers(b, ['xp']) && isObject(b) && (b.count === undefined || Number.isFinite(b.count)))) &&
    (r.unearned === undefined || ['byHand', 'idle', 'short'].includes(r.unearned as string)) &&
    numbers(r.placement, ['players', 'place', 'rounds', 'table', 'length', 'xp', 'rolls']) &&
    list(r.factors, (f) => text(f, 'label') && numbers(f, ['count', 'points']) && isObject(f) && (f.counted === undefined || Number.isFinite(f.counted))) &&
    list(r.challenges, (c) => text(c, 'text') && numbers(c, ['xp'])) &&
    list(r.levels, (l) => numbers(l, ['level']) && isObject(l) && (l.draft === undefined || list(l.draft, (d) => typeof d === 'string'))) &&
    (r.reached === undefined || Number.isFinite(r.reached)) &&
    (r.unlocks === undefined || list(r.unlocks, (u) => UNLOCKS.some((known) => known.id === u)))
  );
}
