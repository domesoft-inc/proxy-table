// More instructions of one or two cards, mostly of triggered abilities: the strongest
// creature of one player, a land kept for mana or life, cards out of a graveyard, a life total doubled.
import type { ObjectFilter, PlayerRef, Ref, StepIR } from '../../ir.js';
import type { P } from './kit.js';
import { alt, lit, map, number, opt, punct, seq, word } from './kit.js';
import { cost } from './cost.js';
import { filterPhrase, sortFilter } from './filter.js';
import { eitherPay } from './offers.js';
import { IT } from './referents.js';

export type Said = { f: ObjectFilter; plural?: boolean };
/** Permanents with nobody said to control them, or null. */
export const loose = (f: Said): ObjectFilter | null => (f.f.controller !== undefined || (f.f.zone !== undefined && f.f.zone !== 'battlefield') ? null : f.f);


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

/** "Double its controller's life total" (CR 701.10d). */
const doublesTheirs: P<StepIR[]> = map(lit("double its controller's life total"), (): StepIR[] => [{ op: 'gainLife', who: 'controllerOfIt', n: { lifeOf: 'controllerOfIt' }, doubles: true }]);

/** "Sacrifice ~ unless you pay its mana cost" (CR 118.12a, 202.1) in an ability given to something (sameWordsFew.ts; a card's own cost is written out, sameWords.ts): what it has printed or been given as its mana cost then. */
const ownCost: P<StepIR[]> = map(lit('sacrifice ~ unless you pay its own mana cost'), (): StepIR[] => [{ op: 'pay', who: 'you', cost: { parts: [] }, ownMana: true, otherwise: { steps: [{ op: 'sacrifice', what: { t: 'self' } }] } }]);

/** "Unattach enchanted Equipment", "if it's an Equipment, unattach it" (CR 701.3d). */
const offIt: P<StepIR[]> = map(alt(map(lit('unattach enchanted equipment'), (): Ref => ({ t: 'enchanted' })), map(lit('unattach it'), () => IT)), (from): StepIR[] => [{ op: 'unattach', from, itself: true }]);

/** "That player may choose any number of tapped blue creatures they control and pay {4} for each creature chosen this way. If the player does, untap those creatures": paid so many times over, then that many of them. */
const untapsPaid: P<StepIR[]> = map(seq(lit('that player may choose any number of tapped'), filterPhrase, lit('they control'), lit('and pay'), cost, lit('for each creature chosen this way'), punct('.'), word('if'), alt(lit('the player'), lit('that player'), word('they')), word('does', 'do'), punct(','), lit('untap those creatures')),
  ([, f, , , price]): StepIR[] | null => {
    const what = f.f;
    if (!f.plural || what.controller !== undefined || what.zone !== undefined || what.types?.join() !== 'creature' || price.parts.length > 0) return null;
    const tapped = sortFilter({ ...what, tapped: true });
    return [{ op: 'pay', who: 'thatPlayer', cost: price, times: {}, most: { count: { ...tapped, controller: 'thatPlayer' } }, then: { steps: [{ op: 'chooses', who: 'thatPlayer', filter: tapped, n: { x: true } }, { op: 'untap', what: IT }] } }];
  });

/** "Each other player may copy that spell and may choose new targets for the copy they control" (CR 707.10c), besides whoever cast it. */
const othersCopy: P<StepIR[]> = map(lit('each other player may copy that spell and may choose new targets for the copy they control'), (): StepIR[] =>
  [{ op: 'eachDoes', who: 'eachButThatPlayer', body: { steps: [{ op: 'may', who: 'thatPlayer', body: { steps: [{ op: 'copySpell', what: IT, by: 'thatPlayer', newTargets: true }] } }] } }]);

/** Those that run over a full stop (effect.ts acrossSentences). */
export const paidAcross: P<StepIR[]> = untapsPaid;
export const tailLast: P<StepIR[]>[] = [ownCost, offIt, othersCopy, strongestOfOne, razedUnless, exilesSome, attackerLoses, doublesTheirs];
