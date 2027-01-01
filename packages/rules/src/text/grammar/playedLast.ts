// The last of the much-played instructions few cards print: what each player picks out of their library or chooses aloud,
// amounts that depend on X or are divided evenly, targets counted by kicks. effects/playedLast.ts carries out what is new here.
import type { PlayerRef, Quantity, Ref, StepIR } from '../../ir.js';
import { dividedAmong } from './chance.js';
import { manaRun } from './cost.js';
import { filterPhrase, sortFilter } from './filter.js';
import type { P } from './kit.js';
import { ahead, alt, end, lazy, lit, map, number, opt, punct, seq, tok, word } from './kit.js';
import { oneOfEach as kindsApart } from './digs.js';
import { objectRef } from './target.js';
import { quantityPhrase } from './quantity.js';
import { nextAcross, nextClauses } from './playedNext.js';

type Steps = StepIR[];
const IT: Ref = { t: 'it' };

/** "For each attacking creature, its owner puts it on their choice of the top or bottom of their library" (CR 401.4): each owner says it of all of theirs. */
const eachTucked: P<Steps> = map(seq(lit('for each'), filterPhrase, punct(','), lit('its owner puts it on their choice of the top or bottom of their library')), ([, f]) =>
  (f.plural || (f.f.zone ?? 'battlefield') !== 'battlefield' ? null : [{ op: 'ownerTucks', what: { t: 'each', filter: f.f } }]));

/** "Each player looks at the top five cards of their library and may reveal a land card and/or a creature card from among them. Each player puts the cards they revealed this way into their hand and the rest ..." */
const eachDigs: P<Steps> = map(seq(
  alt(map(lit('each player'), () => 'eachPlayer' as const), map(lit('each opponent'), () => 'eachOpponent' as const)), lit('looks at the top'), number, lit('cards of their library and may reveal'), kindsApart, lit('from among them'), punct('.'),
  lit('each player puts the cards they revealed this way into their hand and the rest on the bottom of their library in a random order')),
([who, , n, , kinds]) => (who !== 'eachPlayer' ? null : [{ op: 'eachDoes', who, body: { steps: [{ op: 'dig', who: 'thatPlayer', n, take: kinds.length, filter: { anyOf: kinds }, oneOf: kinds, to: 'hand', rest: 'bottom', random: true, revealTaken: true }] } }]));

/** "Exile any number of cards from your hand face down. Put that many cards from the top of your library into your hand. Then look at the exiled cards and put them on top of your library in any order." */
const swapWithTop: P<Steps> = map(seq(lit('exile any number of cards from your hand face down'), punct('.'), lit('put that many cards from the top of your library into your hand'), punct('.'), lit('then look at the exiled cards and put them on top of your library in any order')), () => [
  { op: 'chooses', who: 'you', filter: { zone: 'hand' }, n: 99, upTo: true }, { op: 'exile', what: IT, faceDown: true },
  { op: 'move', what: { t: 'top', who: 'you', n: { result: 'exiled' } }, to: 'hand' }, { op: 'move', what: { t: 'result', of: 'exiled' }, to: 'library', pos: 'top' },
]);

/** "~ deals X damage divided as you choose among ... If X is 6 or more, ~ deals twice X damage divided as you choose among them instead": the amount is known as it is divided (CR 601.2d). */
const dividedOrTwice: P<Steps> = map(seq(lit('~ deals x damage divided as you choose among'), dividedAmong, punct('.'), lit('if x is'), number, lit('or more'), punct(','), lit('~ deals twice x damage divided as you choose among them instead')), ([, to, , , least]) =>
  [{ op: 'damage', n: { xFrom: least, then: { times: 2, of: { x: true } }, otherwise: { x: true } }, to, divide: true }]);
/** "~ deals X damage divided evenly, rounded down, among any number of targets" (CR 107.1a, 608.2h): worked out over the targets still legal as it is dealt. */
const dividedEvenly: P<Steps> = map(seq(lit('~ deals'), alt(map(word('x'), (): Quantity => ({ x: true })), map(number, (n): Quantity => n)), lit('damage divided evenly , rounded down , among'), dividedAmong), ([, n, , to]) => [{ op: 'damage', n, to, evenly: true }]);

/** "Choose any target, then choose another target for each time this spell was kicked. ~ deals X damage to each of them" (CR 601.2c, 702.33c). */
const onePerKick: P<Steps> = map(seq(lit('choose any target'), punct(','), lit('then choose another target for each time'), alt(lit('~'), lit('this spell')), lit('was kicked'), punct('.'), lit('~ deals'), alt(map(word('x'), (): Quantity => ({ x: true })), map(number, (n): Quantity => n)), lit('damage to each of them')),
  ([, , , , , , , n]) => [{ op: 'damage', n, to: { t: 'target', i: 0, req: { what: 'any', min: 1, max: 99, upTo: { minus: [{ bound: 'timesPaid' }, -1] }, exactly: true, text: 'any target, and another for each time this spell was kicked' } } }]);

const option: P<string> = tok((tk) => (tk.k === 'word' && tk.n === undefined && /^[a-z]+$/.test(tk.w) && !['a', 'an', 'the', 'or', 'one', 'another', 'target'].includes(tk.w) ? tk.w : null));
const choseThat = (k: number): Extract<StepIR, { op: 'eachDoes' }>['cond'] => ({ c: 'compare', a: { said: 'thatPlayer' }, cmp: '=', b: k });
/** "Each opponent chooses fame or fortune. For each player who chose fame, gain control of a creature that player controls until end of turn. Untap those creatures and they gain haste until end of turn. For each player who chose fortune, you draw a card and create a Treasure token." (CR 101.4, 608.2d) */
const fameOrFortune: P<Steps> = map(seq(lit('each opponent chooses'), option, word('or'), option, punct('.'), lit('for each player who chose'), option, punct(','), lit('gain control of a creature that player controls until end of turn'), punct('.'), lit('untap those creatures and they gain haste until end of turn'), punct('.'),
  lit('for each player who chose'), option, punct(','), lit('you draw a card and create a treasure token')), ([, a, , b, , , a2, , , , , , , b2]) => {
  if (a === b || a2 !== a || b2 !== b) return null;
  return [{ op: 'secretly', who: 'eachOpponent', options: [a, b], aloud: true },
    { op: 'eachDoes', who: 'eachOpponent', cond: choseThat(0), body: { steps: [{ op: 'chooses', who: 'thatPlayer', filter: { types: ['creature'] }, n: 1, by: 'you' }] } },
    { op: 'control', what: IT, dur: 'untilEOT' }, { op: 'untap', what: IT }, { op: 'grant', what: IT, abilities: [{ kind: 'keyword', kw: 'haste', conf: 'understood', span: { line: 0, from: 0, to: 0, text: 'haste' } }], dur: 'untilEOT' },
    { op: 'eachDoes', who: 'eachOpponent', cond: choseThat(1), body: { steps: [{ op: 'draw', who: 'you', n: 1 }, { op: 'token', n: 1, spec: { predefined: 'Treasure', colors: [], supertypes: [], types: [], subtypes: [], abilities: [] } }] } }];
});

/** "Each opponent exiles a card from their hand or a permanent they control" (CR 608.2d, 101.4). */
const handOrBoard: P<Steps> = map(seq(alt(map(lit('each opponent'), (): PlayerRef => 'eachOpponent'), map(lit('each player'), (): PlayerRef => 'eachPlayer')), lit('exiles a card from their hand or a permanent they control')), ([who]) =>
  [{ op: 'chooses', who, filter: { zone: 'hand' }, n: 1, orBoard: true }, { op: 'exile', what: IT }]);

/** "Unattach an Equipment from a creature you control" (CR 701.3d): one is chosen as it is done; the creature it came off is spoken of next. */
const unattachOne: P<Steps> = map(seq(lit('unattach an equipment from'), alt(lit('a creature you control'), lit('creature you control')), ahead(alt(punct('.'), end))), () =>
  [{ op: 'chooses', who: 'you', filter: { subtypes: ['Equipment'], attachedTo: 'yourCreature' }, n: 1, any: true }, { op: 'unattach', from: IT, itself: true, thenHost: true }]);

/** "They shuffle each nonland permanent they control into its owner's library": of the player just spoken of. */
const theyShuffle: P<Steps> = map(seq(alt(lit('they shuffle'), lit('that player shuffles')), alt(word('each'), word('all')), filterPhrase, lit('they control'), alt(lit("into its owner's library"), lit("into their owners' libraries"))), ([, , f]) =>
  ((f.f.zone ?? 'battlefield') !== 'battlefield' || f.f.controller !== undefined ? null : [{ op: 'shuffleInto', what: { t: 'each', filter: sortFilter({ ...f.f, controller: 'thatPlayer' }) } }]));

/** "Target player who was dealt combat damage by ~ this turn can't cast noncreature spells until your next turn." */
const hitCant: P<Steps> = map(seq(lit('target'), word('player', 'opponent'), lit("who was dealt combat damage by ~ this turn can't cast"), filterPhrase, alt(map(lit('until your next turn'), () => 'untilYourNextTurn' as const), map(lit('this turn'), () => 'untilEOT' as const))), ([, who, , f, dur]) => {
  const { zone, ...filter } = f.f;
  if (!f.plural || (zone !== undefined && zone !== 'stack') || filter.controller !== undefined) return null;
  const whoRef: Ref = { t: 'target', i: 0, req: { what: 'player', players: who === 'player' ? 'any' : 'opponent', hitBySelf: true, min: 1, max: 1, text: 'target ' + who + ' who was dealt combat damage by ~ this turn' } };
  return [{ op: 'playerRule', who: 'targetPlayer', whoRef, rule: { k: 'playerCant', who: 'targetPlayer', what: 'cast', filter: sortFilter(filter) }, dur }];
});

/** "Choose target spell or ability with one or more targets" (CR 115.7): what follows speaks of it. */
const aimsAtAimed: P<Steps> = map(seq(lit('choose target spell or ability with one or more targets'), ahead(alt(punct('.'), end))), () =>
  [{ op: 'aim', what: { t: 'target', i: 0, req: { what: 'object', filter: { zone: 'stack' }, orAbility: true, withTargets: true, min: 1, max: 1, text: 'target spell or ability with one or more targets' } } }]);

/** "Counter target spell. If that spell is countered this way, exile it with three time counters on it instead of putting it into its owner's graveyard. If it doesn't have suspend, it gains suspend" (CR 614.1a, 702.62). */
const counteredInTime: P<Steps> = map(seq(word('counter'), objectRef, punct('.'), lit('if (that|the) spell is countered this way'), opt(punct(',')), lit('exile it with'), alt(map(word('a', 'an'), () => 1), number), lit('time (counter|counters) on it instead of putting it into its'), word("owner's"), word('graveyard'),
  opt(seq(punct('.'), lit("if it doesn't have suspend"), opt(punct(',')), lit('it gains suspend')))), ([, what, , , , , n, , , , gains]): Steps | null =>
  (what.t !== 'target' || what.req.what !== 'object' || what.req.filter?.zone !== 'stack' || what.req.orAbility ? null : [{ op: 'counter', what, exiles: true },
    { op: 'if', cond: { c: 'result', of: 'countered' }, then: { steps: [{ op: 'suspend', what: IT, n, ...(gains ? { gain: true as const } : {}) }] } }]));

/** "Target creature you control deals X damage to any other target and X damage to itself, where X is its power" (CR 115.3, 120.1). */
const asMuchToItself: P<Steps> = map(seq(lit('target creature'), opt(lit('you control')), lit('deals damage equal to its power to any other target and as much to itself'), ahead(alt(punct('.'), end))), ([, yours]): Steps => {
  const who: Ref = { t: 'target', i: 0, req: { what: 'object', filter: { types: ['creature'], ...(yours ? { controller: 'you' as const } : {}) }, min: 1, max: 1, text: 'target creature' + (yours ? ' you control' : '') } };
  const n: Quantity = { stat: 'power', of: IT };
  // To itself first: who it is stays what is spoken of.
  return [{ op: 'damage', n, to: { t: 'it', itself: true }, from: who, withNext: true }, { op: 'damage', n, to: { t: 'target', i: 1, req: { what: 'any', filter: {}, min: 1, max: 1, apart: true, text: 'any other target' } }, from: IT }];
});

/** "~ isn't a creature until end of turn" (CR 205.1b, 611.2a). */
const noCreature: P<Steps> = map(lit("~ isn't a creature until end of turn"), () =>
  [{ op: 'become', what: { t: 'self' }, mods: [{ layer: '4', modify: { k: 'removeTypes', supertypes: [], types: ['creature'], subtypes: [] } }], dur: 'untilEOT' }]);

/** "Put target face-up exiled card into its owner's graveyard" (CR 406.3): one everybody sees. */
const exiledToYard: P<Steps> = map(seq(lit('put target'), opt(lit('face-up')), lit("exiled card into its owner's graveyard")), ([, up]) =>
  [{ op: 'move', what: { t: 'target', i: 0, req: { what: 'object', filter: { zone: 'exile', ...(up ? { faceDown: false } : {}) }, min: 1, max: 1, text: up ? 'target face-up exiled card' : 'target exiled card' } }, to: 'graveyard' }]);

/** "Target player returns each commander they control from the battlefield to the command zone" (CR 903.9). */
const commandersHome: P<Steps> = map(seq(alt(map(lit('target player'), () => 'any' as const), map(lit('target opponent'), () => 'opponent' as const)), lit('returns each commander they control from the battlefield to the command zone')), ([players]) =>
  [{ op: 'move', what: { t: 'each', filter: { commander: true, zone: 'battlefield' }, of: { t: 'target', i: 0, req: { what: 'player', players, min: 1, max: 1, text: players === 'any' ? 'target player' : 'target opponent' } } }, to: 'command' }]);

/** "Put all commanders you own from the command zone and from your graveyard into your hand" (CR 903.3). */
const commandersToHand: P<Steps> = map(seq(lit('put all commanders you own from the command zone'), opt(lit('and from your graveyard')), lit('into your hand')), ([, yard]) =>
  (['command', ...(yard ? ['graveyard' as const] : [])] as const).map((zone): StepIR => ({ op: 'move', what: { t: 'each', filter: { commander: true, owner: 'you', zone } }, to: 'hand' })));

/** "Harness ~" (CR 701.64a): one already harnessed stays so. */
const harness: P<Steps> = map(seq(word('harness'), lit('~')), () => [{ op: 'designate', what: { t: 'self' }, as: 'harnessed' }]);

/** "If the creature the opponent controls is dealt excess damage this way, add that much {R}" (CR 120.10, 106.4): of what was dealt to creatures you don't control. */
const overflowsToMana: P<Steps> = map(seq(lit('if the creature (the|an) opponent controls is dealt excess damage this way'), opt(punct(',')), lit('add that much'), manaRun), ([, , , m]): Steps | null => {
  const s = m.length === 1 ? m[0] : undefined;
  const n: Quantity = { result: 'excess', theirs: true };
  return s?.kind !== 'color' ? null : [{ op: 'if', cond: { c: 'compare', a: n, cmp: '>=', b: 1 }, then: { steps: [{ op: 'addMana', choices: [[s.c]], n }] } }];
});

/** "If any of those cards remain exiled, return them to their owners' graveyards": whatever became of the others (CR 400.7). */
const restToYards: P<Steps> = map(seq(lit('if any of those cards remain exiled'), opt(punct(',')), lit("return them to their owners' graveyards")), () => [{ op: 'move', what: IT, to: 'graveyard' }]);

/** "You can cast only one more spell this turn" (CR 101.2): counted from those cast before it, this one among them. */
const onlyMore: P<Steps> = map(seq(lit('you can cast only'), number, lit('more (spell|spells) this turn')), ([, n]) => [{ op: 'playerRule', who: 'you', rule: { k: 'playerCant', who: 'you', what: 'cast', limitPerTurn: n, more: true }, dur: 'untilEOT' }]);

/** "Unless its controller pays mana equal to the greatest power among creatures you control." */
export const unlessWorth: P<Quantity> = map(seq(lit('unless its controller pays mana equal to'), lazy(() => quantityPhrase)), ([, n]) => n);
export const lastClauses: P<Steps>[] = [eachTucked, handOrBoard, unattachOne, dividedEvenly, theyShuffle, hitCant, aimsAtAimed, onlyMore, exiledToYard, commandersHome, commandersToHand, harness, noCreature, overflowsToMana, restToYards, ...nextClauses];
export const lastAcross: P<Steps> = alt(eachDigs, swapWithTop, dividedOrTwice, onePerKick, fameOrFortune, counteredInTime, asMuchToItself, nextAcross);
