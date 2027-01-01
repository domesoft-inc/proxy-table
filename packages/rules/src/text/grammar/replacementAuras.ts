// Replacement effects of Auras: damage to what one is on, cards of the player one is on (CR 303.4, 614.6, 614.9).
import type { ReplacementIR } from '../../ir.js';
import type { P } from './kit.js';
import { lit, map, punct, seq } from './kit.js';

export const auraReplacements: P<ReplacementIR>[] = [
  map(lit('all damage that would be dealt to enchanted creature is dealt to its controller instead'), (): ReplacementIR => ({ event: 'damage', match: { toAttached: true }, apply: { k: 'redirect', to: 'itsController' } })),
  map(seq(lit("if a card would be put into enchanted player's graveyard from anywhere"), punct(','), lit("instead that card is revealed and put on the bottom of that player's library")), (): ReplacementIR =>
    ({ event: 'zoneChange', match: { anywhere: 'enchanted', to: ['graveyard'] }, apply: { k: 'moveInstead', to: 'library', pos: 'bottom' } })),
];
