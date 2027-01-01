// Replacement effects one or two cards print, of cards that have nothing else left to read (CR 614): every wording is read whole or not at all.
import type { ReplacementIR } from '../../ir.js';
import type { P } from './kit.js';
import { alt, lazy, lit, map, number, opt, punct, seq, word } from './kit.js';
import type { Recipient } from './damageInstead.js';
import { aSource, recipient } from './damageInstead.js';

type Rep = ReplacementIR;
const comma = opt(punct(','));

/** "Put it on top of its owner's library instead", where that may be left (CR 616.1): asked as the move is about to be made. */
const ontoLibrary: P<Rep> = alt<P<Rep>[]>(
  // Without "from anywhere" it works on the battlefield alone, where its other abilities do (CR 113.6).
  map(seq(lit('if ~ would be put into a graveyard'), opt(lit('from anywhere')), comma, lit("you may put it on top of its owner's library instead")), ([, far]): Rep =>
    ({ event: 'zoneChange', match: { ...(far === undefined ? { what: 'self' } : { anywhere: 'self' }), to: ['graveyard'] }, apply: { k: 'moveInstead', to: 'library', pos: 'top' }, optional: true })),
  map(seq(lit('if a spell or ability an opponent controls causes you to discard a card'), comma, lit('you may reveal that card and put it on top of your library instead of putting it anywhere else')), (): Rep =>
    ({ event: 'zoneChange', match: { anywhere: 'yours', discardedBy: 'opponent', to: ['graveyard'] }, apply: { k: 'moveInstead', to: 'library', pos: 'top', reveal: true }, optional: true })),
);

/** "If you would gain life, draw that many cards instead" (CR 614.1a, 119.9). */
const lifeForCards: P<Rep> = map(seq(lit('if you would gain life'), comma, lit('draw that many cards instead')), (): Rep =>
  ({ event: 'life', match: { player: 'you', life: 'gain' }, apply: { k: 'loseInstead', draws: true } }));

/** "If a noncreature source you control would deal damage to a creature, battle, or opponent, it deals that much damage plus 2 instead". */
const source = alt(lazy(() => aSource), map(seq(word('a'), word('noncreature', 'nonartifact'), lit('source you control')), ([, kind]) => ({ not: { types: [kind === 'noncreature' ? 'creature' as const : 'artifact' as const] }, controller: 'you' as const })));
const permanentOrOpponent: P<Recipient> = alt<P<Recipient>[]>(
  map(seq(lit('a creature'), punct(','), word('battle'), punct(','), lit('or opponent')), () => ({ what: { types: ['creature' as const, 'battle' as const] }, orThem: true as const })),
  lazy(() => recipient),
);
const moreDamage: P<Rep> = map(seq(word('if'), source, lit('would deal damage to'), permanentOrOpponent, comma, lit('it deals that much damage plus'), number, word('instead')), ([, from, , to, , , by]): Rep =>
  ({ event: 'damage', match: { source: from, ...to }, apply: { k: 'change', by } }));

export const sweepReplacements: P<Rep>[] = [ontoLibrary, lifeForCards, moreDamage];

/** "If a nontoken creature an opponent owns would die or a creature card not on the battlefield would be put into an opponent's graveyard, exile that card instead": two moves, one of them of a permanent. */
export const sweepPairs: P<Rep[]> = map(
  seq(lit("if a nontoken creature an opponent owns would die or a creature card not on the battlefield would be put into an opponent's graveyard"), comma, lit('exile that card instead')), (): Rep[] => [
    { event: 'zoneChange', match: { what: { types: ['creature'], token: false, not: { owner: 'you' } }, to: ['graveyard'] }, apply: { k: 'moveInstead', to: 'exile' } },
    { event: 'zoneChange', match: { anywhere: 'opponent', what: { types: ['creature'] }, from: ['hand', 'library', 'stack', 'exile', 'command'], to: ['graveyard'] }, apply: { k: 'moveInstead', to: 'exile' } },
  ]);
