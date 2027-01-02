// Cards to fill a table with: libraries nobody looks at, lands, and plain creatures. play.ts hands all of it on.
import type { CardSpec } from './scenario.js';
import { basic, creature } from './scenario.js';

/** A library of Forests named after the tag and their place: wood('A') has A0 to A11. */
export const wood = (tag: string, n = 12): CardSpec[] => Array.from({ length: n }, (_x, i) => basic('Forest', tag + i));
/** The same as 'A Wood 1' and on. */
export const woodOf = (tag: string, n = 6): CardSpec[] => Array.from({ length: n }, (_x, i) => basic('Forest', tag + ' Wood ' + (i + 1)));
export const spareWoods = (): CardSpec[] => Array.from({ length: 12 }, (_x, i) => basic('Forest', 'Spare Wood ' + i));
/** Libraries of spareWoods() for two players. */
export const spareLibraries = (): CardSpec[][] => [spareWoods(), spareWoods()];
export const spareForests = (n = 10): CardSpec[] => Array.from({ length: n }, (_x, i) => basic('Forest', 'Spare Forest ' + i));
export const forests = (n: number): CardSpec[] => Array.from({ length: n }, () => basic('Forest'));
export const plains = (n = 9): CardSpec[] => Array.from({ length: n }, () => basic('Plains'));
/** Eight Plains for each of that many players. */
export const plainsEach = (players: number): CardSpec[][] => Array.from({ length: players }, () => Array.from({ length: 8 }, () => basic('Plains')));

/** A creature with no abilities. */
export const ox = (name = 'Test Ox', p = 2, t = 2): CardSpec => creature(name, '{1}', p, t);
export const testOx = (name: string, p = 2, t = 2): CardSpec => creature('Test ' + name, '{1}', p, t);
/** The card under another name. */
export const renamed = (c: CardSpec, name: string): CardSpec => ({ ...c, card: { ...c.card, name } });
