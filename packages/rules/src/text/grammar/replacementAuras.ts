// Replacement effects of Auras: damage to what one is on, cards of the player one is on (CR 303.4, 614.6, 614.9).
import type { ReplacementIR } from '../../ir.js';
import type { P } from './kit.js';
import { alt, lit, map, punct, seq } from './kit.js';
import { filterPhrase } from './filter.js';

export const auraReplacements: P<ReplacementIR>[] = [
  map(lit('all damage that would be dealt to enchanted creature is dealt to its controller instead'), (): ReplacementIR => ({ event: 'damage', match: { toAttached: true }, apply: { k: 'redirect', to: 'itsController' } })),
  map(seq(lit("if a card would be put into enchanted player's graveyard from anywhere"), punct(','), lit("instead that card is revealed and put on the bottom of that player's library")), (): ReplacementIR =>
    ({ event: 'zoneChange', match: { anywhere: 'enchanted', to: ['graveyard'] }, apply: { k: 'moveInstead', to: 'library', pos: 'bottom', reveal: true } })),
  // "Creatures you control enter as a copy of ~", "nontoken creatures you control enter as a copy of enchanted creature" (CR 614.12, 707.5).
  map(seq(filterPhrase, lit('enter as a copy of'), alt(map(lit('~'), () => 'self' as const), map(lit('enchanted creature'), () => 'host' as const))), ([f, , fixed]): ReplacementIR | null =>
    (!f.plural || f.f.zone !== undefined || f.f.controller !== 'you' ? null : { event: 'enter', match: { what: f.f }, apply: { k: 'entersAsCopy', of: {}, fixed } })),
];
