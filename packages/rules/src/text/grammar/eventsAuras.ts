// Trigger events about the player or the planeswalker an Aura is on, and attacks on planeswalkers (CR 120.3, 303.4, 508.1b, 603.2).
import type { ObjectFilter, TriggerIR } from '../../ir.js';
import type { P } from './kit.js';
import { alt, lit, map, opt, seq, word } from './kit.js';
import { groupSubject, subject } from './trigger.js';

const THEIRS: ObjectFilter = { types: ['creature'], controller: 'opponent' };
const deals = map(seq(word('deals', 'deal'), opt(word('combat')), lit('damage to')), ([, combat]) => (combat === undefined ? {} : { combat: true as const }));
export const auraEvents: P<TriggerIR> = alt<P<TriggerIR>[]>(
  map(seq(alt<P<Pick<TriggerIR, 'filter' | 'oneOrMore'>>[]>(groupSubject, map(subject, (filter) => ({ filter }))), deals, lit('enchanted player')), ([who, c]) => ({ ev: 'dealsDamage' as const, ...who, ...c, whose: 'each' as const, player: 'enchanted' as const })),
  map(seq(subject, deals, word('enchanted'), word('planeswalker', 'creature')), ([filter, c, , kind]) => ({ ev: 'dealsDamage' as const, filter, ...c, victim: { types: [kind as 'creature'], trait: { isHost: true as const } } })),
  map(lit('an opponent attacks a planeswalker you control with one or more creatures'), () => ({ ev: 'attacks' as const, whose: 'opponent' as const, oneOrMore: true as const, filter: THEIRS, defender: 'yours' as const })),
);
