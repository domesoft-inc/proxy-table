import { describe, expect, it } from 'vitest';
import type { ConditionIR } from '../../ir.js';
import { parseWith } from '../testing.js';
import { asLongAs, condition, effectCondition, ifCond, unless } from './condition.js';

describe('conditions (CR 603.4, 611.3a)', () => {
  it.each<[string, ConditionIR | null]>([
    ['you control a Dragon', { c: 'controls', filter: { subtypes: ['Dragon'] } }],
    // "another": not the source itself, which matters when the source is an artifact too.
    ['you control another artifact', { c: 'controls', filter: { types: ['artifact'], other: true } }],
    ['you control a Forest or an Island', { c: 'any', conds: [{ c: 'controls', filter: { subtypes: ['Forest'] } }, { c: 'controls', filter: { subtypes: ['Island'] } }] }],
    ['~ is tapped', { c: 'is', what: { t: 'self' }, filter: { tapped: true } }],
    ['~ has three or more charge counters on it', { c: 'compare', a: { countersOn: { t: 'self' }, kind: 'charge' }, cmp: '>=', b: 3 }],
    ['an opponent controls a creature with power 4 or greater', { c: 'controls', filter: { types: ['creature'], controller: 'opponent', power: ['>=', 4] } }],
    ['you control three or more creatures', { c: 'controls', filter: { types: ['creature'] }, n: ['>=', 3] }],
    ['you control no lands', { c: 'not', cond: { c: 'controls', filter: { types: ['land'] } } }],
    ["it's your turn", { c: 'yourTurn' }],
    ['it is not your turn', { c: 'not', cond: { c: 'yourTurn' } }],
    ['you have 30 or more life', { c: 'compare', a: { lifeOf: 'you' }, cmp: '>=', b: 30 }],
    ['your life total is 5 or less', { c: 'compare', a: { lifeOf: 'you' }, cmp: '<=', b: 5 }],
    ['the moon is full', null],
  ])('%s', (text, c) => expect(parseWith(condition, text)).toStrictEqual(c));

  const lands = { types: ['land' as const] };
  const creatures = { types: ['creature' as const] };
  it.each<[string, ConditionIR | null]>([
    // Other players (ConditionIR forPlayer): "you" stays the controller, the player looked at is 'thatPlayer'.
    ['an opponent has 10 or less life', { c: 'forPlayer', who: 'anOpponent', cond: { c: 'compare', a: { lifeOf: 'thatPlayer' }, cmp: '<=', b: 10 } }],
    ['each opponent has 20 or more life', { c: 'forPlayer', who: 'eachOpponent', cond: { c: 'compare', a: { lifeOf: 'thatPlayer' }, cmp: '>=', b: 20 } }],
    ['you control more lands than each opponent', { c: 'forPlayer', who: 'eachOpponent', cond: { c: 'compare', a: { count: { ...lands, controller: 'you' } }, cmp: '>', b: { count: { ...lands, controller: 'thatPlayer' } } } }],
    ['you control fewer creatures than the defending player', { c: 'forPlayer', who: 'defendingPlayer', cond: { c: 'compare', a: { count: { ...creatures, controller: 'you' } }, cmp: '<', b: { count: { ...creatures, controller: 'thatPlayer' } } } }],
    ['defending player controls more creatures than you', { c: 'forPlayer', who: 'defendingPlayer', cond: { c: 'compare', a: { count: { ...creatures, controller: 'you' } }, cmp: '<', b: { count: { ...creatures, controller: 'thatPlayer' } } } }],
    ['a graveyard has seven cards or more', { c: 'forPlayer', who: 'aPlayer', cond: { c: 'compare', a: { cards: 'graveyard', of: 'thatPlayer' }, cmp: '>=', b: 7 } }],
    ['an opponent has five or more cards in their hand', { c: 'forPlayer', who: 'anOpponent', cond: { c: 'compare', a: { cards: 'hand', of: 'thatPlayer' }, cmp: '>=', b: 5 } }],
    // Both sides are counted by the same words: a controller written into them is not read.
    ['you control more creatures you control than each opponent', null],
    ['you control more lands than each player', null],
    // What the source is attached to (CR 301.5, 303.4).
    ['enchanted creature is a Warrior', { c: 'is', what: { t: 'enchanted' }, filter: { subtypes: ['Warrior'] } }],
    ['equipped creature has flying', { c: 'is', what: { t: 'equipped' }, filter: { keyword: 'flying' } }],
    ["equipped creature didn't attack this turn", { c: 'not', cond: { c: 'attacked', what: { t: 'equipped' } } }],
    ['~ is equipped to a creature', { c: 'is', what: { t: 'equipped' }, filter: { types: ['creature'] } }],
    ['~ is attached to a legendary creature', { c: 'is', what: { t: 'enchanted' }, filter: { types: ['creature'], supertypes: ['legendary'] } }],
    // A creature that "is equipped" has an Equipment on it, which is another question.
    ['~ is equipped', { c: 'is', what: { t: 'self' }, filter: { attached: 'equipped' } }],
    ["~ doesn't have a shield counter on it", { c: 'not', cond: { c: 'compare', a: { countersOn: { t: 'self' }, kind: 'shield' }, cmp: '>=', b: 1 } }],
    ['there are seven or more cards are in your graveyard', { c: 'compare', a: { cards: 'graveyard', of: 'you' }, cmp: '>=', b: 7 }],
    // Said of the instruction before: only inside an effect.
    ["you can't", null],
    ['that target is a creature', null],
  ])('%s', (text, c) => expect(parseWith(condition, text)).toStrictEqual(c));

  it('"unless": the restriction holds while the condition does not', () => {
    expect(parseWith(unless, 'unless you control three or more artifacts')).toStrictEqual({ c: 'not', cond: { c: 'controls', filter: { types: ['artifact'] }, n: ['>=', 3] } });
    expect(parseWith(unless, 'unless it has two or more +1/+1 counters on it')).toStrictEqual({ c: 'not', cond: { c: 'compare', a: { countersOn: { t: 'self' }, kind: '+1/+1' }, cmp: '>=', b: 2 } });
  });

  it('inside an effect: "that creature is ~" (the noun is noted for settleThat.ts, which takes it off)', () => {
    expect(parseWith(effectCondition, 'that creature is ~')).toStrictEqual({ c: 'is', what: { t: 'it', noun: 'creature' }, filter: { nameIsSelf: true } });
  });

  it('if and as long as', () => {
    expect(parseWith(ifCond, 'if you control a Forest')).toStrictEqual({ c: 'controls', filter: { subtypes: ['Forest'] } });
    expect(parseWith(asLongAs, "as long as it's your turn")).toStrictEqual({ c: 'yourTurn' });
  });
});
