// Control of permanents (CR 108.4, 613.1b, 701.12): "target opponent gains control of ...",
// "exchange control of A and B", and the static "You control enchanted creature". The plain "gain
// control of ..." is in effect.ts and the durations ("until ~ leaves the battlefield") in duration.ts.
import { enchantedRef } from './referents.js';
import type { ObjectFilter, PlayerRef, ReplacementIR, StaticIR, StepIR } from '../../ir.js';
import type { P } from './kit.js';
import { alt, lit, map, number, opt, punct, seq, word } from './kit.js';
import { duration } from './duration.js';
import { filterPhrase, sortFilter } from './filter.js';
import { player } from './player.js';
import { objectRef, oneRef, target } from './target.js';

type Steps = StepIR[];

/** One player, never a group: control goes to one player. */
const ONE_PLAYER: readonly PlayerRef[] = ['targetPlayer', 'targetOpponent', 'thatPlayer', 'defendingPlayer', 'controllerOfIt', 'controllerOfSource', 'ownerOfIt', 'playerToRight', 'playerToLeft'];

/** "Target opponent gains control of target creature you control", "that player gains control of it". */
const theyGain: P<Steps> = map(seq(player, word('gains', 'gain'), lit('control of'), objectRef, opt(duration)), ([who, , , what, dur]) =>
  (who === 'you' ? [{ op: 'control', what, dur: dur ?? 'permanent' }] : ONE_PLAYER.includes(who) ? [{ op: 'control', what, dur: dur ?? 'permanent', who }] : null));

/**
 * "Exchange control of target artifact you control and target creature an opponent controls",
 * "... with target ...", "exchange control of two target creatures", "exchange control of ~ and
 * target creature" (CR 701.12). Two single permanents; anything else is not read.
 */
const exchange: P<Steps> = alt<P<Steps>[]>(
  map(seq(lit('you and that'), word('opponent', 'player'), lit('each gain control of all'), filterPhrase, lit('the other controls until end of turn')), ([, , , f]): Steps | null =>
    (!f.plural || f.f.controller !== undefined || (f.f.zone !== undefined && f.f.zone !== 'battlefield') ? null
      : [{ op: 'exchangeControl', a: { t: 'each', filter: sortFilter({ ...f.f, controller: 'you' }) }, b: { t: 'each', filter: sortFilter({ ...f.f, controller: 'thatPlayer' }) }, all: 'untilEOT' }])),
  map(seq(lit('exchange control of'), oneRef, word('and', 'with'), oneRef), ([, a, , b]) => {
    const single = (r: typeof a): boolean => r.t === 'self' || r.t === 'it' || r.t === 'enchanted' || r.t === 'equipped' || (r.t === 'target' && r.req.what === 'object' && r.req.min === 1 && r.req.max === 1);
    return single(a) && single(b) && !(a.t !== 'target' && a.t === b.t) ? [{ op: 'exchangeControl', a, b }] : null;
  }),
  map(seq(lit('exchange control of'), target), ([, a]) =>
    (a.t === 'target' && a.req.what === 'object' && a.req.min === 2 && a.req.max === 2 ? [{ op: 'exchangeControl', a }] : null)),
);

/** "target opponent's", "that player's": one player who can be told. */
const onePlayers: P<PlayerRef> = alt<P<PlayerRef>[]>(
  map(lit("target player's"), () => 'targetPlayer' as const), map(lit("target opponent's"), () => 'targetOpponent' as const),
  map(alt(lit("that player's"), lit("that opponent's")), () => 'thatPlayer' as const), map(lit("defending player's"), () => 'defendingPlayer' as const),
);
/** Whose life total: yours, or that player's. */
const lifeOf: P<PlayerRef> = map(seq(alt<P<PlayerRef>[]>(map(word('your'), () => 'you' as const), onePlayers), lit('life total')), ([who]) => who);
/**
 * "Exchange life totals with target opponent", "exchange your life total with that player's",
 * "exchange target opponent's life total with ~'s toughness" (CR 701.12c, 701.12g). Not read: a stat of anything but one permanent.
 */
const exchangeLives: P<Steps> = alt<P<Steps>[]>(
  map(seq(lit('exchange life totals with'), player), ([, who]) => (ONE_PLAYER.includes(who) ? [{ op: 'exchangeLife', who: 'you', with: { who } }] : null)),
  // "Two target players exchange life totals."
  map(lit('two target players exchange life totals'), () => [{ op: 'exchangeLife', who: 'targetPlayer', whoRef: { t: 'target', i: 0, req: { what: 'player', players: 'any', min: 2, max: 2, text: 'two target players' } }, with: { both: true } }]),
  map(seq(lit('exchange your life total with'), onePlayers, opt(lit('life total'))), ([, who]) => [{ op: 'exchangeLife', who: 'you', with: { who } }]),
  map(seq(word('exchange'), lifeOf, word('with'), alt(seq(lit('~'), word("'s")), word('its')), word('power', 'toughness')), ([, who, , , stat]) => [{ op: 'exchangeLife', who, with: { stat: stat as 'power' | 'toughness', of: { t: 'self' } } }]),
);

/** "Target player's life total becomes 10", "your life total becomes 10" (CR 119.5). */
const lifeBecomes: P<Steps> = map(seq(alt<P<PlayerRef>[]>(lifeOf, map(lit("each player's life total"), () => 'eachPlayer' as const)), word('becomes'), number), ([who, , n]) => [{ op: 'setLife', who, n }]);
/** "Double your life total", "double target player's life total" (CR 701.10d): that much is gained, or lost where it is below zero. */
const lifeDoubled: P<Steps> = map(seq(word('double'), lifeOf), ([, who]): Steps => [{ op: 'gainLife', who, n: { lifeOf: who }, doubles: true }]);

/** "Each player gains control of all creatures they own", "... all nontoken permanents they own" (CR 108.3). */
const backToOwners: P<Steps> = map(seq(lit('each player gains control of all'), alt<P<ObjectFilter>[]>(map(word('creatures'), () => ({ types: ['creature'] })), map(seq(opt(word('nontoken')), word('permanents')), ([nontoken]) => (nontoken ? { token: false, zone: 'battlefield' } : { zone: 'battlefield' }))), lit('they own')),
  ([, filter]): Steps => [{ op: 'control', what: { t: 'each', filter }, dur: 'permanent', toOwner: true }]);

/** "An opponent gains control of ~": no target, so you choose who (CR 608.2d). */
const someoneGains: P<Steps> = map(seq(lit('an opponent'), opt(lit('of your choice')), lit('gains control of'), objectRef), ([, , , what]) =>
  [{ op: 'choosePlayer', from: 'opponent' }, { op: 'control', what, dur: 'permanent', who: 'thatPlayer' }]);

/** "For each of those permanents, choose a different opponent. Each opponent gains control of the permanent for which they were chosen" (CR 608.2d): of what was just put there. */
export const oneToEach: P<Steps> = map(seq(lit('for each of those'), word('permanents', 'creatures'), punct(','), lit('choose a different opponent'), punct('.'), lit('each opponent gains control of the'), word('permanent', 'creature'), lit('for which they were chosen')), (): Steps =>
  [{ op: 'control', what: { t: 'it' }, dur: 'permanent', oneEach: true }]);

export const controlClauses: P<Steps>[] = [someoneGains, backToOwners, theyGain, exchange, exchangeLives, lifeBecomes, lifeDoubled];


/**
 * "You control enchanted creature." (CR 613.1b, 303.4e): a static ability in layer 2, as long as
 * the Aura is attached. to is filled in by statics.ts with the Aura's controller of the moment.
 */
export const controlStatic: P<{ mods: StaticIR[] }> = map(seq(lit('you control'), enchantedRef('creature', 'permanent', 'land', 'artifact', 'planeswalker')), ([, affected]) =>
  ({ mods: [{ layer: '2' as const, affected, modify: { k: 'control' as const, to: -1 } }] }));

/**
 * "As ~ enters, choose an opponent, ~ enters under their control." (CR 110.2, 614.12): a
 * replacement of how the permanent itself enters, with a choice its controller makes.
 */
export const entersUnder: P<ReplacementIR[]> = map(alt<P<unknown>[]>(lit('~ enters under the control of an opponent of your choice'), seq(
  lit('as ~ enters'), opt(punct(',')), lit('choose an opponent'), alt(punct(',', '.'), word('and'), seq(punct(','), word('and', 'then'))),
  alt(lit('~ enters'), lit('it enters')), alt(lit('under their control'), lit("under that player's control"), lit("under that opponent's control")),
)), (): ReplacementIR[] => [{ event: 'enter', match: { what: 'self' }, apply: { k: 'entersUnder', who: 'chosenOpponent' } }]);
