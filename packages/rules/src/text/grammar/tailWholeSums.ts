// Whole instructions one or two spells print: creatures that deal damage to each other, a price somebody may pay for less damage, a clash
// that says where a permanent goes, a name nobody may use, and sums of a few kinds (mana symbols, cards in exile and the graveyard).
import type { CostIR, ObjectFilter, Quantity, Ref, StepIR } from '../../ir.js';
import { SAID_BEFORE, SAME_AIM } from '../../ir.js';
import type { P } from './kit.js';
import { alt, lazy, lit, map, number, opt, punct, seq, word } from './kit.js';
import { filterPhrase, sortFilter } from './filter.js';
import { CLASH_WON } from './chanceWords.js';
import { TAPPED_FOR_COST } from './quantity.js';
import { counterKind } from './counterWords.js';
import { manaRun } from './cost.js';
import { tokenPhrase } from './token.js';
import { target } from './target.js';
import { colorWord } from './vocab.js';

type Steps = StepIR[];
type ManaSym = 'W' | 'U' | 'B' | 'R' | 'G' | 'C';
type Aimed = Extract<Ref, { t: 'target' }>;
const IT: Ref = { t: 'it' };
const dot = seq(punct('.'), opt(word('then')), opt(punct(',')));
const same = (r: Aimed): Ref => ({ ...r, i: SAME_AIM });
const one: P<Aimed> = map(lazy(() => target), (r) => (r.t === 'target' && r.req.max === 1 && r.req.min === 1 ? r : null));
const thing: P<Aimed> = map(one, (r) => (r.req.what === 'object' ? r : null));
const CLASH: Steps = [{ op: 'choosePlayer', from: 'opponent' }, { op: 'clash', who: 'thatPlayer' }];
const won = (then: Steps, otherwise?: Steps): StepIR => ({ op: 'if', cond: { c: 'compare', a: { bound: CLASH_WON }, cmp: '=', b: 1 }, then: { steps: then }, ...(otherwise ? { otherwise: { steps: otherwise } } : {}) });
const generic = (n: number): CostIR => ({ mana: [{ kind: 'generic', n }], parts: [] });

const genericCost: P<CostIR> = (t, i) => { const tk = t[i]; const at = tk?.k === 'sym' ? /^\{(\d+)\}$/.exec('{' + tk.s.replace(/[{}]/g, '') + '}') : null; return at ? { v: generic(Number(at[1])), i: i + 1 } : null; };

// --- damage ---
/** "Target creature an opponent controls deals damage equal to its power to each other creature that player controls, then each of those creatures deals damage equal to its power to that creature": those it was dealt to, as they then are (CR 608.2c, 608.2h). */
const oneAgainstTheRest: P<Steps> = map(seq(thing, lit('deals damage equal to its power to each other creature that player controls'), punct(','), lit('then each of those creatures deals damage equal to its power to that creature')), ([what]): Steps => {
  const others: Ref = { t: 'each', filter: { types: ['creature'], controller: 'thatPlayer', notRef: same(what) } };
  return [{ op: 'aim', what }, { op: 'eachDoes', who: 'controllerOfIt', body: { steps: [{ op: 'damage', n: { stat: 'power', of: IT }, to: others, from: same(what) }, { op: 'eachOne', what: others, body: { steps: [{ op: 'damage', n: { stat: 'power', of: IT }, to: same(what), from: IT }] } }] } }];
});
/** "Whenever that creature is dealt damage this turn, it deals that much damage to each other creature and each player" (CR 603.7b). */
const damageSpreads: P<Steps> = map(seq(word('choose'), thing, dot, lit('whenever that creature is dealt damage this turn'), punct(','), lit('it deals that much damage to each other creature and each player')), ([, what]): Steps =>
  [{ op: 'aim', what }, { op: 'delayed', when: { ev: 'dealtDamage' }, on: IT, watch: 'object', dur: 'untilEOT', body: { steps: [
    { op: 'damage', n: { bound: 'amount' }, to: { t: 'each', filter: { types: ['creature'], notRef: IT } }, from: IT, withNext: true, keepIt: true }, { op: 'damage', n: { bound: 'amount' }, to: { t: 'player', p: 'eachPlayer' }, from: IT }] } }]);
/** "~ deals X damage to target opponent or planeswalker and half X damage, rounded up, to you, where X is the number of Mountains you control." */
const halfToYou: P<Steps> = map(seq(lit('~ deals x damage to'), one, lit('and half x damage'), punct(','), lit('rounded up'), punct(','), lit('to you')), ([, to]): Steps =>
  [{ op: 'damage', n: { x: true }, to, withNext: true }, { op: 'damage', n: { half: { x: true }, up: true }, to: { t: 'player', p: 'you' } }]);
/** "~ deals 4 damage to any target unless that permanent's controller or that player pays {2}. If they do, ~ deals 2 damage to the permanent or player" (CR 118.12a). */
const lessForMana: P<Steps> = map(seq(lit('~ deals'), number, lit('damage to'), one, lit("unless that permanent's controller or that player pays"), genericCost, dot, lit('if they do , ~ deals'), number, lit('damage to the permanent or player')), ([, n, , to, , cost, , , m]): Steps =>
  [{ op: 'aim', what: to }, { op: 'pay', who: 'thatOrController', cost, then: { steps: [{ op: 'damage', n: m, to: same(to) }] }, otherwise: { steps: [{ op: 'damage', n, to: same(to) }] } }]);
/** "~ deals X damage to target player or planeswalker. That player or that planeswalker's controller may choose a creature they control and have ~ deal that damage to it instead." */
const creatureInstead: P<Steps> = map(seq(lit('~ deals x damage to'), one, dot, lit("that player or that planeswalker's controller may choose a creature they control and have ~ deal that damage to it instead")), ([, to]): Steps =>
  [{ op: 'aim', what: to }, { op: 'chooses', who: 'thatOrController', filter: { types: ['creature'] }, n: 1, upTo: true }, { op: 'if', cond: { c: 'is', what: IT, filter: { types: ['creature'] } }, then: { steps: [{ op: 'damage', n: { x: true }, to: IT }] }, otherwise: { steps: [{ op: 'damage', n: { x: true }, to: same(to) }] } }]);

/** "Choose target creature you control and target creature an opponent controls. Each of those creatures deals damage equal to its toughness to the other." */
const mutual: P<Steps> = map(seq(word('choose'), thing, word('and'), thing, dot, lit('each of those creatures deals damage equal to its'), word('power', 'toughness'), lit('to the other')), ([, a, , b, , , stat]): Steps => {
  const again = (r: Aimed): Ref => ({ ...r, i: SAID_BEFORE });
  const n: Quantity = { stat: stat as 'power' | 'toughness', of: IT };
  return [{ op: 'damage', n, to: b, from: a, withNext: true }, { op: 'damage', n, to: again(a), from: again(b) }];
});

// --- clash (CR 701.30) ---
/** "Counter target spell. Clash with an opponent. If you win, at the beginning of your next main phase, you may add an amount of {C} equal to that spell's mana value." */
const clashForMana: P<Steps> = map(seq(word('counter'), thing, dot, lit('clash with an opponent'), dot, lit("if you win , at the beginning of your next main phase , you may add an amount of {C} equal to that spell's mana value")), ([, what]): Steps =>
  [{ op: 'aim', what }, { op: 'counter', what: same(what) }, ...CLASH, won([{ op: 'delayed', when: { ev: 'step', step: 'main1', whose: 'your', or: [{ ev: 'step', step: 'main2', whose: 'your' }] }, body: { steps: [{ op: 'may', who: 'you', body: { steps: [{ op: 'addMana', choices: [['C']], n: { stat: 'manaValue', of: IT } }] } }] } }])]);
/** "Clash with an opponent, then return target creature to its owner's hand. If you win, you may put that creature on top of its owner's library instead." */
const handOrTop: P<Steps> = map(seq(lit('clash with an opponent'), punct(','), lit('then return'), thing, lit("to its owner's hand"), dot, lit("if you win , you may put that creature on top of its owner's library instead")), ([, , , what]): Steps => {
  const back: StepIR = { op: 'returnToHand', what: same(what) };
  return [{ op: 'aim', what }, ...CLASH, won([{ op: 'may', who: 'you', body: { steps: [{ op: 'move', what: same(what), to: 'library', pos: 'top' }] }, ifYouDont: { steps: [back] } }], [back])];
});

// --- names and choices ---
/** "Choose a nonland card name. Target player reveals their hand. That player discards a card with that name. If they can't, you draw a card." */
const namedFromHand: P<Steps> = map(lit("choose a nonland card name . target player reveals their hand . that player discards a card with that name . if they can't , you draw a card"), (): Steps =>
  [{ op: 'chooseValue', of: 'cardName', kind: { not: { types: ['land'] } } }, { op: 'look', who: 'targetPlayer', zone: 'hand', n: 0, reveal: true }, { op: 'discard', who: 'targetPlayer', n: 1, filter: { chosenName: true } }, { op: 'if', cond: { c: 'not', cond: { c: 'result', of: 'discarded' } }, then: { steps: [{ op: 'draw', who: 'you', n: 1 }] } }]);
/** "Until your next turn, spells with the chosen name can't be cast and lands with the chosen name can't be played" (CR 101.2). */
const banned: P<Steps> = map(seq(lit('until your next turn'), punct(','), lit("spells with the chosen name can't be cast and lands with the chosen name can't be played")), (): Steps =>
  (['cast', 'playLand'] as const).map((what): StepIR => ({ op: 'playerRule', who: 'eachPlayer', rule: { k: 'playerCant', who: 'eachPlayer', what, filter: { chosenName: true } }, dur: 'untilYourNextTurn' })));
/** "Counter target creature or legendary spell unless its controller pays {3}": a spell that is either (CR 205.2a, 205.4a). */
const eitherSpell: P<Steps> = map(seq(lit('counter target creature or legendary spell'), opt(seq(lit('unless its controller pays'), genericCost))), ([, unless]): Steps =>
  [{ op: 'counter', what: { t: 'target', i: 0, req: { what: 'object', filter: sortFilter({ anyOf: [{ types: ['creature'] }, { supertypes: ['legendary'] }], zone: 'stack' }), min: 1, max: 1, text: 'target creature or legendary spell' } }, ...(unless ? { unless: unless[1] } : {}) }]);
/** "Tap all creatures blocking target attacking creature. Prevent all combat damage that would be dealt this turn by that creature and each creature blocking it" (CR 615.1a). */
const blockersHeld: P<Steps> = map(seq(lit('tap all creatures blocking'), thing, dot, lit('prevent all combat damage that would be dealt this turn by that creature and each creature blocking it')), ([, what]): Steps => {
  const foes: Ref = { t: 'each', filter: { types: ['creature'], inCombatWith: IT } };
  return [{ op: 'aim', what }, { op: 'prevent', combat: true, what: foes, side: 'by' }, { op: 'prevent', combat: true, what: same(what), side: 'by' }, { op: 'aim', what: same(what) }, { op: 'tap', what: foes }];
});

// --- sums ---
/** "You gain 2 life for each green mana symbol in those cards' mana costs" (CR 107.4, 202.1). */
const lifeForSymbols: P<Steps> = map(seq(lit('you gain'), number, lit('life for each'), colorWord, lit("mana symbol in those cards' mana costs")), ([, n, , color]): Steps => [{ op: 'gainLife', who: 'you', n: { times: n, of: { symbols: color, of: IT } } }]);
/** "Reveal the top ten cards of your library. For each blue mana symbol in the mana costs of the revealed cards, target opponent mills a card. Then put the cards you revealed this way on the bottom of your library in any order." */
const millsForSymbols: P<Steps> = map(seq(lit('reveal the top'), number, lit('cards of your library'), dot, lit('for each'), colorWord, lit('mana symbol in the mana costs of the revealed cards , target opponent mills a card'), dot, lit('put the cards you revealed this way on the bottom of your library in any order')), ([, n, , , , color]): Steps =>
  [{ op: 'look', who: 'you', zone: 'library', n, reveal: true }, { op: 'mill', who: 'targetOpponent', n: { symbols: color, of: { t: 'aside' } } }, { op: 'putRest', to: 'bottom' }]);
/** "Create a 5/5 black and red Elemental creature token. Target opponent sacrifices a creature of their choice for each black creature you control, then sacrifices a land of their choice for each red creature you control." */
const sacrificesForEachColor: P<Steps> = map(seq(lit('target opponent sacrifices a creature of their choice for each'), filterPhrase, punct(','), lit('then sacrifices a land of their choice for each'), filterPhrase), ([, f, , , g]): Steps | null =>
  (f.plural || g.plural ? null : [{ op: 'playerSacrifices', who: 'targetOpponent', filter: { types: ['creature'] }, n: { count: f.f } }, { op: 'playerSacrifices', who: 'thatPlayer', filter: { types: ['land'] }, n: { count: g.f } }]));
/** "-1/-1". */
const minusOne: P<true> = (t, i) => { const tk = t[i]; return tk?.k === 'pt' && tk.p === '-1' && tk.t === '-1' ? { v: true, i: i + 1 } : null; };
/** "Target player creates X 2/2 black Zombie creature tokens, then up to one target creature gets -1/-1 until end of turn for each Zombie that player controls." */
const tokensThenShrink: P<Steps> = map(seq(lit('target player creates'), lazy(() => tokenPhrase), punct(','), lit('then'), lazy(() => target), word('gets'), minusOne, lit('until end of turn for each zombie that player controls')), ([, made, , , what]): Steps | null => {
  const fewer: Quantity = { times: -1, of: { count: { subtypes: ['Zombie'], controller: 'thatPlayer' } } };
  return what.t !== 'target' ? null : [{ op: 'eachDoes', who: 'targetPlayer', body: { steps: [{ op: 'token', spec: made.spec, n: made.n, under: 'thatPlayer' }, { op: 'pump', what, p: fewer, t: fewer, dur: 'untilEOT' }] } }];
});

// --- instructions of several sentences about one search, one graveyard or what a spell has just done ---
/** "Search your library and graveyard for five cards and exile the rest. Put the chosen cards on top of your library in any order" (CR 701.23b); the library alone, and fewer cards, too. */
const keepAndExileRest: P<Steps> = map(seq(lit('search your library'), opt(lit('and graveyard')), word('for'), number, lit('cards and exile the rest'), dot, lit('put'), alt(lit('the chosen cards'), lit('those cards')), lit('on top of your library in any order')), ([, yard, , n]): Steps =>
  [{ op: 'search', who: 'you', filter: {}, to: 'library', n, zones: yard ? ['graveyard', 'library'] : ['library'], exileRest: true }]);
/** "exiled this way", "destroyed this way", "returned this way". */
const wentThisWay: P<'exiled' | 'destroyed' | 'returned'> = map(seq(word('exiled', 'destroyed', 'returned'), lit('this way')), ([how]) => how as 'exiled' | 'destroyed' | 'returned');
/** The permanents a player lost: "creatures they controlled", "a creature". Whose they were is said by the words around it. */
const ofTheirs: P<{ f: ObjectFilter; plural: boolean }> = map(filterPhrase, (r) => {
  const { zone: _z, ...rest } = r.f;
  return rest.controller !== undefined ? null : { f: sortFilter({ ...rest, controller: 'thatPlayer' }), plural: r.plural };
});
/** "Each player creates a 0/0 ... token and puts a number of +1/+1 counters on it equal to the total power of creatures they controlled that were exiled this way." */
const tokenOfLostSize: P<Steps> = map(seq(lit('each player creates'), lazy(() => tokenPhrase), lit('and puts a number of'), counterKind, lit('counters on it equal to the total'), word('power', 'toughness'), word('of'), ofTheirs, lit('they controlled that were'), wentThisWay), ([, made, , kind, , by, , lost, , how]): Steps | null =>
  (!lost.plural || made.n !== 1 ? null : [{ op: 'eachDoes', who: 'eachPlayer', body: { steps: [{ op: 'token', spec: made.spec, n: made.n, under: 'thatPlayer' }, { op: 'counters', kind, n: { result: how, filter: lost.f, by: by as 'power' | 'toughness' }, on: IT }] } }]));
/** "For each opponent who controlled a creature returned this way, you create two 1/1 ... tokens." */
const perLoser: P<Steps> = map(seq(word('for'), word('each'), word('opponent', 'player'), lit('who controlled'), word('a', 'an'), ofTheirs, wentThisWay, punct(','), lit('you create'), lazy(() => tokenPhrase)), ([, , who, , , lost, how, , , made]): Steps | null =>
  (lost.plural ? null : [{ op: 'eachDoes', who: who === 'player' ? 'eachPlayer' : 'eachOpponent', cond: { c: 'compare', a: { result: how, filter: lost.f }, cmp: '>', b: 0 }, body: { steps: [{ op: 'token', spec: made.spec, n: made.n }] } }]));
const oneMana: P<ManaSym> = (t, i) => { const tk = t[i]; const s = tk?.k === 'sym' ? tk.s.replace(/[{}]/g, '') : ''; return /^[WUBRGC]$/.test(s) ? { v: s as ManaSym, i: i + 1 } : null; };
const aimPlayer = (who: string): StepIR => ({ op: 'aim', what: { t: 'target', i: 0, req: { what: 'player', ...(who === 'opponent' ? { players: 'opponent' } : {}), min: 1, max: 1, text: 'target ' + who } } });
/** "For each artifact or creature card in target opponent's graveyard, add {C} and you gain 1 life." */
const manaAndLifePerCard: P<Steps> = map(seq(lit('for each'), filterPhrase, word('in'), word('target'), alt(map(lit("opponent's"), () => 'opponent'), map(lit("player's"), () => 'player')), word('graveyard'), punct(','), word('add'), oneMana, lit('and you gain'), number, word('life')), ([, r, , , who, , , , mana, , life]): Steps | null => {
  const { zone: _z, ...kind } = r.f;
  if (r.plural || kind.controller !== undefined) return null;
  const n: Quantity = { count: { ...kind, zone: 'graveyard', controller: 'thatPlayer' } };
  return [aimPlayer(who), { op: 'addMana', choices: [[mana]], n }, { op: 'gainLife', who: 'you', n: life === 1 ? n : { times: life, of: n } }];
});
/** "Search your library for a Plains card. If target opponent controls more lands than you, you may search your library for an additional Plains card. Reveal those cards, put them into your hand, then shuffle." */
const oneMoreWhenBehind: P<Steps> = map(seq(lit('search your library for'), word('a', 'an'), filterPhrase, dot, lit('if target opponent controls more'), filterPhrase, lit('than you , you may search your library for an additional'), filterPhrase, dot, lit('reveal those cards , put them into your hand , then shuffle')), ([, , f, , , more, , g]): Steps | null => {
  if (JSON.stringify(f.f) !== JSON.stringify(g.f) || f.plural || g.plural || !more.plural || more.f.controller !== undefined || more.f.zone !== undefined) return null;
  const { zone: _z, ...filter } = f.f;
  const find = (n: number): Steps => [{ op: 'search', who: 'you', filter, to: 'hand', n, upTo: true, reveal: true }, { op: 'shuffle', who: 'you' }];
  const theirs = (controller: 'you' | 'thatPlayer'): Quantity => ({ count: { ...more.f, controller } });
  return [aimPlayer('opponent'), { op: 'if', cond: { c: 'compare', a: theirs('thatPlayer'), cmp: '>', b: theirs('you') }, then: { steps: find(2) }, otherwise: { steps: find(1) } }];
});
/** "Counter target spell unless its controller pays {X}. If that player doesn't, they tap all lands with mana abilities they control and lose all unspent mana" (CR 605.1). */
const unpaidTapsLands: P<Steps> = map(seq(word('counter'), thing, lit('unless its controller pays'), manaRun, dot, alt(lit("if that player doesn't"), lit("if they don't")), punct(','), lit('they tap all lands'), opt(lit('with mana abilities')), lit('they control and lose all unspent mana')), ([, what, , mana, , , , , able]): Steps =>
  [{ op: 'aim', what }, { op: 'eachDoes', who: 'controllerOfIt', body: { steps: [{ op: 'pay', who: 'thatPlayer', cost: { mana, parts: [] }, otherwise: { steps: [
    { op: 'counter', what: same(what) }, { op: 'tap', what: { t: 'each', filter: { types: ['land'], controller: 'thatPlayer', ...(able ? { trait: { makesMana: true as const } } : {}) } } }, { op: 'loseMana', who: 'thatPlayer' }] } }] } }]);

/** Those that run over a full stop, and single ones (effect.ts acrossSentences). */
export const wholeSums: P<Steps> = alt<P<Steps>[]>(oneAgainstTheRest, mutual, damageSpreads, lessForMana, creatureInstead, clashForMana, handOrTop, namedFromHand, keepAndExileRest, tokenOfLostSize, perLoser, manaAndLifePerCard, oneMoreWhenBehind, unpaidTapsLands, blockersHeld, millsForSymbols, tokensThenShrink);
/** Single instructions, also inside others (effect.ts). */
export const sumClauses: P<Steps>[] = [halfToYou, eitherSpell, banned, lifeForSymbols, sacrificesForEachColor,
  map(seq(lit('put a'), counterKind, lit('counter on the creature tapped to pay ~'), lit("'s additional cost")), ([, kind]): Steps => [{ op: 'counters', kind, n: 1, on: { t: 'bound', name: TAPPED_FOR_COST } }])];
