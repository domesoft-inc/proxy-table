import { describe, expect, it } from 'vitest';
import type { Ref, TargetReq } from '../../ir.js';
import { parseWith } from '../testing.js';
import { clause, effectBody } from './effect.js';

const tgt = (text: string, what: Partial<TargetReq> = {}): Ref => ({ t: 'target', i: 0, req: { what: 'object', filter: { types: ['creature'] }, min: 1, max: 1, ...what, text } });
const T1 = tgt('target creature');

describe('effect clauses (CR 701)', () => {
  it.each<[string, unknown]>([
    ['draw a card', [{ op: 'draw', who: 'you', n: 1 }]],
    ['draw two cards', [{ op: 'draw', who: 'you', n: 2 }]],
    ['target player draws a card', [{ op: 'draw', who: 'targetPlayer', n: 1 }]],
    ['each opponent discards a card', [{ op: 'discard', who: 'eachOpponent', n: 1 }]],
    ['mill three cards', [{ op: 'mill', who: 'you', n: 3 }]],
    ['scry 2', [{ op: 'scry', who: 'you', n: 2 }]],
    ['surveil 1', [{ op: 'surveil', who: 'you', n: 1 }]],
    ['you gain 3 life', [{ op: 'gainLife', who: 'you', n: 3 }]],
    ['each opponent loses 2 life', [{ op: 'loseLife', who: 'eachOpponent', n: 2 }]],
    ["target player loses life equal to ~'s power", [{ op: 'loseLife', who: 'targetPlayer', n: { stat: 'power', of: { t: 'self' } } }]],
    ['~ deals 3 damage to any target', [{ op: 'damage', n: 3, to: { t: 'target', i: 0, req: { what: 'any', min: 1, max: 1, text: 'any target' } } }]],
    ['~ deals 2 damage to each opponent', [{ op: 'damage', n: 2, to: { t: 'player', p: 'eachOpponent' } }]],
    ['it deals damage equal to its power to target creature', [{ op: 'damage', n: { stat: 'power', of: { t: 'it' } }, to: T1, from: { t: 'it' } }]],
    ['create a Treasure token', [{ op: 'token', spec: { colors: [], supertypes: [], types: ['artifact'], subtypes: ['Treasure'], abilities: [], predefined: 'Treasure' }, n: 1 }]],
    ['investigate', [{ op: 'token', spec: { colors: [], supertypes: [], types: ['artifact'], subtypes: ['Clue'], abilities: [], predefined: 'Clue' }, investigate: true, n: 1 }]],
    ['put a +1/+1 counter on target creature', [{ op: 'counters', kind: '+1/+1', n: 1, on: T1 }]],
    ['put two +1/+1 counters on ~', [{ op: 'counters', kind: '+1/+1', n: 2, on: { t: 'self' } }]],
    ['put a +1/+1 counter on each creature you control', [{ op: 'counters', kind: '+1/+1', n: 1, on: { t: 'each', filter: { types: ['creature'], controller: 'you' } } }]],
    ['target creature gets +2/+2 until end of turn', [{ op: 'pump', what: T1, p: 2, t: 2, dur: 'untilEOT' }]],
    ['creatures you control get +1/+0 until end of turn', [{ op: 'pump', what: { t: 'each', filter: { types: ['creature'], controller: 'you' } }, p: 1, t: 0, dur: 'untilEOT' }]],
    ['target creature gains flying until end of turn', [{ op: 'grant', what: T1, abilities: [{ kind: 'keyword', kw: 'flying', conf: 'understood' }], dur: 'untilEOT' }]],
    ['target creature gets +1/+1 and gains trample until end of turn', [
      { op: 'pump', what: T1, p: 1, t: 1, dur: 'untilEOT' },
      { op: 'grant', what: { t: 'it' }, abilities: [{ kind: 'keyword', kw: 'trample', conf: 'understood' }], dur: 'untilEOT' },
    ]],
    ['destroy target artifact', [{ op: 'destroy', what: tgt('target artifact', { filter: { types: ['artifact'] } }) }]],
    ['destroy all creatures', [{ op: 'destroy', what: { t: 'each', filter: { types: ['creature'] } } }]],
    ['exile target creature an opponent controls', [{ op: 'exile', what: tgt('target creature an opponent controls', { filter: { types: ['creature'], controller: 'opponent' } }) }]],
    ['tap target creature', [{ op: 'tap', what: T1 }]],
    ['untap ~', [{ op: 'untap', what: { t: 'self' } }]],
    ['counter target spell', [{ op: 'counter', what: tgt('target spell', { filter: { zone: 'stack' } }) }]],
    ["return target creature to its owner's hand", [{ op: 'returnToHand', what: T1 }]],
    ['sacrifice ~', [{ op: 'sacrifice', what: { t: 'self' } }]],
    ['gain control of target creature until end of turn', [{ op: 'control', what: T1, dur: 'untilEOT' }]],
    ['search your library for a basic land card, put it onto the battlefield tapped', [{ op: 'search', who: 'you', filter: { types: ['land'], supertypes: ['basic'] }, to: 'battlefield', n: 1, tapped: true }]],
    ['shuffle', [{ op: 'shuffle', who: 'you' }]],
    ['goad target creature', [{ op: 'goad', what: T1 }]],
    ['each player sacrifices a creature', [{ op: 'playerSacrifices', who: 'eachPlayer', filter: { types: ['creature'] }, n: 1 }]],
    ["target creature can't block this turn", [{ op: 'rule', what: T1, rule: 'cantBlock', dur: 'untilEOT' }]],
    ['transform ~', [{ op: 'transform', what: { t: 'self' } }]],
    ['ponder the orb', null],
  ])('%s', (text, expected) => expect(parseWith(clause, text)).toStrictEqual(expected));
});

describe('effect wordings: zone moves, counters by name, other players (CR 110.2, 122.1, 508.4, 701)', () => {
  const dead = tgt('target creature card from a graveyard', { filter: { types: ['creature'], zone: 'graveyard' } });
  const each = { t: 'each', filter: { types: ['creature'], controller: 'opponent' } };
  it.each<[string, unknown]>([
    ["put target creature card from a graveyard onto the battlefield under its owner's control", [{ op: 'move', what: dead, to: 'battlefield', under: 'owner' }]],
    ['return target creature card from a graveyard to the battlefield under your control', [{ op: 'move', what: dead, to: 'battlefield', under: 'you' }]],
    ['return it to the battlefield tapped and attacking', [{ op: 'move', what: { t: 'it' }, to: 'battlefield', tapped: true, attacking: true }]],
    ["return it to the battlefield tapped under its owner's control", [{ op: 'move', what: { t: 'it' }, to: 'battlefield', tapped: true, under: 'owner' }]],
    ["return it to the battlefield under its owner's control tapped", [{ op: 'move', what: { t: 'it' }, to: 'battlefield', tapped: true, under: 'owner' }]],
    ['return it to the battlefield tapped tapped', null],
    ['put a land card from your hand onto the battlefield tapped', [{ op: 'chooses', who: 'you', filter: { types: ['land'], zone: 'hand' }, n: 1 }, { op: 'move', what: { t: 'it' }, to: 'battlefield', tapped: true }]],
    ['put a land card from your graveyard onto the battlefield', [{ op: 'chooses', who: 'you', filter: { types: ['land'], zone: 'graveyard', controller: 'you' }, n: 1, any: true }, { op: 'move', what: { t: 'it' }, to: 'battlefield' }]],
    // A card of another player's is not chosen this way.
    ["put a land card from an opponent's graveyard onto the battlefield", null],
    ['put a storm cloud counter on ~', [{ op: 'counters', kind: 'storm cloud', n: 1, on: { t: 'self' } }]],
    ['put two storm cloud counters on ~', [{ op: 'counters', kind: 'storm cloud', n: 2, on: { t: 'self' } }]],
    ['put a charge counter on ~', [{ op: 'counters', kind: 'charge', n: 1, on: { t: 'self' } }]],
    // A keyword counter: the counter by its name, which gives its keyword (CR 122.1b, keywordCounters.ts).
    ['put a double strike counter on ~', [{ op: 'counters', kind: 'double strike', n: 1, on: { t: 'self' } }]],
    ['it gets -0/-2 until end of turn for each +1/+1 counter on it', [{ op: 'pump', what: { t: 'it' }, p: 0, t: { times: -2, of: { countersOn: { t: 'it' }, kind: '+1/+1' } }, dur: 'untilEOT' }]],
    ['add {R} for each pressure counter on ~', [{ op: 'addMana', choices: [['R']], n: { countersOn: { t: 'self' }, kind: 'pressure' } }]],
    ['sacrifice equipped creature', [{ op: 'sacrifice', what: { t: 'equipped' } }]],
    ['tap or untap target creature', [{ op: 'tap', what: T1, orUntap: true }]],
    ['you gain life equal to the damage dealt', [{ op: 'gainLife', who: 'you', n: { bound: 'amount' } }]],
    ['discard a black card', [{ op: 'discard', who: 'you', n: 1, filter: { colors: ['B'] } }]],
    ['discard a card', [{ op: 'discard', who: 'you', n: 1 }]],
    ['that player discards their hand', [{ op: 'discard', who: 'thatPlayer', n: { cards: 'hand', of: 'thatPlayer' } }]],
    // One hand each: a group has no single number of cards, so every card is meant.
    ['each opponent discards their hand', [{ op: 'discard', who: 'eachOpponent', n: 0, all: true }]],
    ['that player searches their library for a card, puts it into their hand', [{ op: 'search', who: 'thatPlayer', filter: {}, to: 'hand', n: 1 }]],
    ['that player search your library for a card, put it into your hand', null],
    ['search your library for up to two basic land cards, put them onto the battlefield tapped', [{ op: 'search', who: 'you', filter: { types: ['land'], supertypes: ['basic'] }, to: 'battlefield', n: 2, tapped: true }]],
    ['search your library for a creature card, reveal it and put it into your hand', [{ op: 'search', who: 'you', filter: { types: ['creature'] }, to: 'hand', n: 1, reveal: true }]],
    ['that player shuffles', [{ op: 'shuffle', who: 'thatPlayer' }]],
    ['target opponent sacrifices all legendary creatures they control', [{ op: 'playerSacrifices', who: 'targetOpponent', filter: { types: ['creature'], supertypes: ['legendary'] }, n: 0, all: true }]],
    // Only their own permanents can be sacrificed (CR 701.21a).
    ['target opponent sacrifices all creatures you control', null],
    ['that player sacrifices a land and a nonland permanent they control', [
      { op: 'playerSacrifices', who: 'thatPlayer', filter: { types: ['land'] }, n: 1 },
      { op: 'playerSacrifices', who: 'thatPlayer', filter: { not: { types: ['land'] }, zone: 'battlefield' }, n: 1 },
    ]],
    ["~ deals 4 damage to each creature you don't control and each opponent", [{ op: 'damage', n: 4, to: each, withNext: true }, { op: 'damage', n: 4, to: { t: 'player', p: 'eachOpponent' } }]],
    // "and" after a target may mean other things: not read.
    ['~ deals 3 damage to target creature and each opponent', null],
  ])('%s', (text, expected) => expect(parseWith(clause, text)).toStrictEqual(expected));
});

describe('whole effects: what runs over a comma or a full stop', () => {
  const steps = (text: string): unknown => parseWith((t, i, c) => ({ v: effectBody(text, t, c).steps, i: t.length }), text);
  it.each<[string, unknown]>([
    // The player of the clause before goes on; a verb in the third person is never an order to you.
    ['Target player discards two cards, then draws a card.', [{ op: 'discard', who: 'targetPlayer', n: 2 }, { op: 'draw', who: 'targetPlayer', n: 1 }]],
    ['Each opponent discards a card and loses 2 life.', [{ op: 'discard', who: 'eachOpponent', n: 1 }, { op: 'loseLife', who: 'eachOpponent', n: 2 }]],
    ['Each opponent loses 2 life and you gain 2 life.', [{ op: 'loseLife', who: 'eachOpponent', n: 2 }, { op: 'gainLife', who: 'you', n: 2 }]],
    ['That player loses 3 life, searches their library for a card, puts it into their hand, then shuffles.', [
      { op: 'loseLife', who: 'thatPlayer', n: 3 }, { op: 'search', who: 'thatPlayer', filter: {}, to: 'hand', n: 1 }, { op: 'shuffle', who: 'thatPlayer' },
    ]],
    // Only what follows the last ", then" waits for the later moment (CR 603.7a).
    ["Exile it, then return it to the battlefield under its owner's control at the beginning of the next end step.", [
      { op: 'exile', what: { t: 'it' } },
      { op: 'delayed', when: { ev: 'step', step: 'end', whose: 'each' }, body: { steps: [{ op: 'move', what: { t: 'it' }, to: 'battlefield', under: 'owner' }] } },
    ]],
    ['Sacrifice it at the beginning of the next end step.', [{ op: 'delayed', when: { ev: 'step', step: 'end', whose: 'each' }, body: { steps: [{ op: 'sacrifice', what: { t: 'it' } }] } }]],
    ['Scry 1, then exile the top card of your library. Until the end of your next turn, you may play that card.', [{ op: 'scry', who: 'you', n: 1 }, { op: 'impulse', who: 'you', n: 1, dur: 'untilEndOfYourNextTurn' }]],
    ['Exile the top card of your library. Until your next turn, you may play that card.', [{ op: 'impulse', who: 'you', n: 1, dur: 'untilYourNextTurn' }]],
    ['You may exile the top five cards of your library. You may play those cards this turn.', [{ op: 'may', who: 'you', body: { steps: [{ op: 'impulse', who: 'you', n: 5, dur: 'untilEOT' }] } }]],
    ['Create a 1/1 white Bird creature token with flying unless they pay {2}.', [{ op: 'pay', who: 'thatPlayer', cost: { mana: [{ kind: 'generic', n: 2 }], parts: [] }, otherwise: { steps: [
      { op: 'token', spec: { colors: ['W'], supertypes: [], types: ['creature'], subtypes: ['Bird'], power: 1, toughness: 1, abilities: [{ kind: 'keyword', kw: 'flying', conf: 'understood' }] }, n: 1 },
    ] } }]],
    // "they" beside a target may be that target's controller: not read.
    ['Counter target spell unless they pay {1}.', [{ op: 'manual', text: 'Counter target spell unless they pay {1}' }]],
  ])('%s', (text, expected) => expect(steps(text)).toStrictEqual(expected));
});
