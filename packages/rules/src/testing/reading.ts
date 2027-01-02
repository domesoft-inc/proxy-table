// What the compiler makes of a card's words, for tests of the reading alone.
import type { Card, CostSymbol } from '@proxytable/shared';
import { isAutomatic } from '../effects/automatic.js';
import { compileText } from '../text/compile.js';
import { explainAbility } from '../text/explain.js';
import { readings, written } from './play.js';
import type { CardSpec } from './scenario.js';

/** Each ability of a creature with this text, explained, or 'by hand' for one that was not understood. */
export const words = (text: string, cost = '{1}'): string[] => {
  const s = written('Test Card', 'Creature — Bear', cost, text, { pt: '2/2' });
  return s.extra.map((a, i) => (readings(s)[i] === 'understood' ? explainAbility(a) : 'by hand'));
};
/** The text is understood, and carried out by the engine alone. */
export const auto = (text: string, isSpell = false): boolean => compileText(text, { isSpell }).every((a) => a.conf === 'understood' && isAutomatic(a));
/** Every ability of a card of this type with this text is carried out by the engine alone. */
export const automaticCard = (type: string, text: string): boolean => written('Test Words', type, '{1}', text).extra.every(isAutomatic);
export const understood = (text: string, isSpell = true): boolean => compileText(text, { isSpell }).every((a) => a.conf === 'understood');
/** A card's abilities, explained. */
export const said = (c: CardSpec): string => c.extra.map((a) => explainAbility(a)).join(' ');
export const textSaid = (text: string): string => compileText(text).map((a) => explainAbility(a)).join(' ');
/** Mana as a cost is written, its symbols in order of their letters. */
export const manaWords = (mana: readonly CostSymbol[] | undefined): string =>
  (mana ?? []).map((s) => (s.kind === 'generic' ? '{' + s.n + '}' : s.kind === 'color' ? '{' + s.c + '}' : '{?}')).sort().join('');
/** A card as the card folder gives it. */
export const folderCard = (name: string, text: string, typeLine = 'Creature — Fox'): Card => ({
  name, text, typeLine, mainType: typeLine.split(' ')[0] as string, manaCost: '', cmc: 0, colors: [], colorIdentity: [],
  layout: 'normal', side: 'front', isToken: false, related: [], printings: [],
});
