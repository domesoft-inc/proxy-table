// What the play tests of wordings share: a table of two or three with forests to draw, cards that must be read whole, and the
// place of a card's activated ability.
import { chars } from '../characteristics.js';
import type { PlayTable } from './play.js';
import { playedWhole, read, written } from './play.js';
import type { CardSpec, ScenarioOptions } from './scenario.js';
import { basic, creature } from './scenario.js';

export const wood = (tag: string, n = 12): CardSpec[] => Array.from({ length: n }, (_x, i) => basic('Forest', tag + i));
/** The first player's main phase, these on the battlefield; every card of it is read whole, or this throws. */
export const tableOf = (battlefield: CardSpec[][], more: ScenarioOptions = {}): PlayTable => {
  const players = Math.max(2, battlefield.length, more.players ?? 2);
  for (const c of [...battlefield, ...(more.hands ?? []), ...(more.graveyards ?? [])].flat() as CardSpec[]) if ('card' in c && c.card.text) read(c);
  return playedWhole({ players, battlefield, libraries: Array.from({ length: players }, (_x, i) => wood('ABCD'[i] as string)), turn: { active: 0, step: 'main1', priority: 0 }, ...more });
};
export const ox = (name = 'Test Ox', p = 2, t = 2): CardSpec => creature(name, '{1}', p, t);
export const sorcery = (name: string, text: string): CardSpec => written(name, 'Sorcery', '{1}', text);
export const instant = (name: string, text: string): CardSpec => written(name, 'Instant', '{1}', text);
export const charm = (name: string, text: string): CardSpec => written(name, 'Enchantment', '{1}', text);
export const beast = (name: string, text: string, pt = '2/2', kind = 'Beast'): CardSpec => written(name, 'Creature — ' + kind, '{1}', text, { pt });
/** An enchantment that gains its controller 1 life each time. */
export const bell = (event: string): CardSpec => charm('Test Bell', event + ', you gain 1 life.');
/** Which of its abilities is the nth activated one. */
export const nthActivated = (t: PlayTable, name: string, n = 0): number => chars(t.sc.state, t.sc.lib, t.sc.id(name)).abilities.flatMap((a, i) => (a.ir.kind === 'activated' ? [i] : []))[n] as number;
/** How much life that seat gained while this was done. */
export const gained = (t: PlayTable, seat: number, go: () => unknown): number => { const before = t.life(seat); go(); return t.life(seat) - before; };
/** The characteristics of a permanent or card by its name. */
export const now = (t: PlayTable, name: string) => chars(t.sc.state, t.sc.lib, t.sc.id(name));
