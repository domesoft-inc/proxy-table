// Keyword actions said as instructions: "bolster 2" (CR 701.39), "manifest dread" (CR 701.62),
// "suspect target creature", "~ is no longer suspected" (CR 701.60).
import type { AbilityIR, Ref, StepIR } from '../../ir.js';
import { dataSpan } from '../../ir.js';
import type { P } from './kit.js';
import { alt, lit, map, opt, seq, word } from './kit.js';
import { amount } from './quantity.js';
import { objectRef } from './target.js';

type Steps = StepIR[];

/** Chosen as it is done, no target: a creature of yours with the least toughness (CR 701.39a). */
const bolster: P<Steps> = map(seq(word('bolster'), amount), ([, n]): Steps => [
  { op: 'chooses', who: 'you', filter: { types: ['creature'] }, n: 1, least: 'toughness' },
  { op: 'counters', kind: '+1/+1', n, on: { t: 'it' } },
]);

/** Only permanents can be suspected (CR 701.60b). */
const onBoard = (what: Ref): boolean => (what.t === 'target' ? what.req.what === 'object' && (what.req.filter?.zone ?? 'battlefield') === 'battlefield'
  : what.t === 'each' ? (what.filter.zone ?? 'battlefield') === 'battlefield' : ['self', 'it', 'bound', 'enchanted', 'equipped'].includes(what.t));

const DREAD: StepIR = { op: 'cloak', who: 'you', manifest: true, dread: true };
const manifestDread: P<Steps> = map(seq(lit('manifest dread'), opt(word('twice'))), ([, twice]): Steps => (twice === undefined ? [DREAD] : [DREAD, DREAD]));
/** "Its controller manifests dread" (CR 701.62a): that player does all of it. */
const theirDread: P<Steps> = map(seq(alt(map(lit('its controller'), () => 'controllerOfIt' as const), map(lit('that player'), () => 'thatPlayer' as const)), lit('manifests dread')), ([who]): Steps => [{ ...DREAD, who }]);

/** "Turn target creature with a morph ability face down", "turn ~ face down": only what lies on the battlefield (CR 708.2a, 708.8). */
const turnFace: P<Steps> = map(seq(word('turn'), objectRef, word('face'), word('up', 'down')), ([, what, , way]): Steps | null => (what.t === 'it' || !onBoard(what) ? null : [{ op: 'turnFace', what, up: way === 'up' }]));
/** "Turn a permanent you control face up": one of yours that is face down, chosen as it is done (CR 608.2d, 708.8). */
const turnOneUp: P<Steps> = map(seq(lit('turn a'), opt(lit('face-down')), word('creature', 'permanent'), lit('you control face up')), ([, , kind]): Steps => [
  { op: 'chooses', who: 'you', filter: { ...(kind === 'creature' ? { types: ['creature'] } : {}), faceDown: true }, n: 1 },
  { op: 'turnFace', what: { t: 'it' }, up: true },
]);
/** "Turn that creature face up", "choose target creature you control. Turn it face up if it's face down" (CR 708.8): nothing happens to one that is not. */
const turnItUp: P<Steps> = map(seq(alt(lit('turn it face up'), lit('turn that (creature|permanent) face up')), opt(lit("if it's face down"))), (): Steps => [{ op: 'turnFace', what: { t: 'it' }, up: true }]);
const peek: P<Steps> = map(seq(lit('look at'), objectRef), ([, what]): Steps | null => (what.t === 'target' && onBoard(what) && what.req.filter?.faceDown === true ? [{ op: 'peek', what }] : null));

const suspect: P<Steps> = map(seq(word('suspect'), objectRef), ([, what]): Steps | null => (onBoard(what) ? [{ op: 'designate', what, as: 'suspected' }] : null));
const suspectNoMore: P<Steps> = alt<P<Steps>[]>(
  map(alt(lit("it's no longer suspected"), lit("they're no longer suspected"), lit('it is no longer suspected'), lit('have it become no longer suspected'), lit('it become no longer suspected')), (): Steps => [{ op: 'designate', what: { t: 'it' }, as: 'suspected', off: true }]),
  map(seq(objectRef, word('is', 'are'), lit('no longer suspected')), ([what]): Steps | null => (onBoard(what) ? [{ op: 'designate', what, as: 'suspected', off: true }] : null)),
);

const ENCHANT_CREATURE: AbilityIR = { kind: 'keyword', kw: 'enchant', filter: { types: ['creature'] }, conf: 'understood', span: dataSpan('Enchant creature') };
/** "It becomes an Aura with enchant creature" (CR 303.4, 613.1d, 613.1f): it stays one for good; what it is attached to is said next. "It" is what was spoken of before, ~ itself as ~ enters. */
const auraNow: P<Steps> = map(seq(alt(map(word('it'), (): Ref => ({ t: 'it' })), map(alt(lit('~'), lit('this enchantment')), (): Ref => ({ t: 'self' }))), lit('becomes an aura with enchant creature')), ([what]): Steps => [{ op: 'become', what, dur: 'permanent', mods: [
  { layer: '4', modify: { k: 'addTypes', supertypes: [], types: [], subtypes: ['Aura'] } }, { layer: '6', modify: { k: 'addAbilities', abilities: [ENCHANT_CREATURE] } }] }]);

export const actionClauses: P<Steps>[] = [auraNow, bolster, manifestDread, theirDread, turnFace, turnOneUp, turnItUp, peek, suspect, suspectNoMore];
