// More instructions of one or two cards, mostly of triggered abilities: the strongest
// creature of one player, a land kept for mana or life, cards out of a graveyard, a life total doubled.
import type { ObjectFilter, PlayerRef, Ref, StepIR } from '../../ir.js';
import type { P } from './kit.js';
import { alt, lit, map, number, opt, punct, seq, word } from './kit.js';
import { cost } from './cost.js';
import { filterPhrase, sortFilter } from './filter.js';
import { eitherPay } from './offers.js';

const IT: Ref = { t: 'it' };
type Said = { f: ObjectFilter; plural?: boolean };
/** Permanents with nobody said to control them, or null. */
const loose = (f: Said): ObjectFilter | null => (f.f.controller !== undefined || (f.f.zone !== undefined && f.f.zone !== 'battlefield') ? null : f.f);


const whoseOnes: P<PlayerRef> = alt<P<PlayerRef>[]>(
  map(lit('target opponent controls'), () => 'targetOpponent' as const), map(lit('target player controls'), () => 'targetPlayer' as const), map(lit('that player controls'), () => 'thatPlayer' as const),
);
/** "Exile a creature with the greatest power among creatures target opponent controls": you choose among those tied (CR 608.2d). */
const strongestOfOne: P<StepIR[]> = map(seq(word('exile', 'destroy'), word('a', 'an'), filterPhrase, lit('with the greatest'), alt(map(word('power'), () => 'power' as const), map(lit('mana value'), () => 'manaValue' as const)), word('among'), filterPhrase, whoseOnes),
  ([verb, , f, , greatest, , g, who]): StepIR[] | null => {
    const [one, all] = [loose(f), loose(g)];
    if (!one || !all || f.plural || !g.plural || JSON.stringify(one) !== JSON.stringify(all)) return null;
    const whoRef: Ref | undefined = who === 'thatPlayer' ? undefined : { t: 'target', i: 0, req: { what: 'player', players: who === 'targetOpponent' ? 'opponent' : 'any', min: 1, max: 1, text: who === 'targetOpponent' ? 'target opponent' : 'target player' } };
    return [{ op: 'chooses', who, ...(whoRef ? { whoRef } : {}), filter: one, n: 1, by: 'you', greatest }, { op: verb as 'exile' | 'destroy', what: IT }];
  });

const price = alt(map(seq(number, word('life')), ([n]) => ({ parts: [{ k: 'life' as const, n }] })), cost);
/** "Destroy that land unless that player pays {1} or 1 life" (CR 118.12a), of the land the source is attached to. */
const razedUnless: P<StepIR[]> = map(seq(lit('destroy enchanted land unless that player pays'), price, word('or'), price), ([, a, , b]): StepIR[] =>
  [eitherPay('thatPlayer', [a, b], { otherwise: { steps: [{ op: 'destroy', what: { t: 'enchanted' } }] } })]);

/** "That player exiles two cards from their graveyard" (CR 608.2d). */
const exilesSome: P<StepIR[]> = map(seq(lit('that player exiles'), number, filterPhrase, lit('from their graveyard')), ([, n, f]): StepIR[] | null =>
  (!f.plural || n < 2 || f.f.zone !== undefined || f.f.controller !== undefined ? null : [{ op: 'chooses', who: 'thatPlayer', filter: sortFilter({ ...f.f, zone: 'graveyard' }), n }, { op: 'exile', what: IT }]));

/** "Attacking player loses that much life", of combat damage to ~: you on your own turn, otherwise whoever controls what dealt it (CR 506.2). */
const attackerLoses: P<StepIR[]> = map(seq(opt(word('the')), lit('attacking player loses that much life')), (): StepIR[] => [{ op: 'if', cond: { c: 'yourTurn' }, then: { steps: [{ op: 'loseLife', who: 'you', n: { bound: 'amount' } }] }, otherwise: { steps: [{ op: 'loseLife', who: 'controllerOfSource', n: { bound: 'amount' } }] } }]);

/** "Double its controller's life total" (CR 119.10). */
const doublesTheirs: P<StepIR[]> = map(lit("double its controller's life total"), (): StepIR[] => [{ op: 'gainLife', who: 'controllerOfIt', n: { lifeOf: 'controllerOfIt' } }]);

export const tailLast: P<StepIR[]>[] = [strongestOfOne, razedUnless, exilesSome, attackerLoses, doublesTheirs];
