// What the automatic check of stacks (testing/swarmCheck.ts) found: each of these words came to something else with a stack.
import { describe, expect, it } from 'vitest';
import { differs, play, type Deed, type Way } from './testing/swarmCheck.js';

// Four stand alone beside a stack of four.
const N = 8;
// Three beside a stack of three, where each that dies or untaps sets off a trigger of every other: those are N times N.
const FEW = 6;

describe('words that came to something else with a stack', () => {
  it.each<[string, Way, Deed, string, string?, number?]>([
    ['returns whole instead of dying', 'beside', 'die', 'If a creature you control would die, instead return it to the battlefield tapped.'],
    ['one of them returns', 'beside', 'die', 'Once each turn, if a creature you control would die, instead return it to the battlefield tapped.', 'Enchantment'],
    ['each of them may return one', 'given', 'die', 'Once each turn, if a creature you control would die, instead return it to the battlefield tapped.', 'Enchantment'],
    ['each other one that dies', 'given', 'die', 'Whenever another creature dies, you gain 1 life.', 'Artifact', FEW],
    ['each of them and each other one that dies', 'given', 'die', 'Whenever this creature or another creature you control dies, you gain 1 life.', 'Artifact', FEW],
    ['each other one that untaps', 'given', 'tap', 'Whenever another creature untaps, you gain 1 life.', 'Artifact', FEW],
    ['another source', 'given', 'ping', 'If another source you control would deal damage to an opponent or a permanent an opponent controls, it deals that much damage plus 1 instead.'],
    ['done only once each turn by each', 'own', 'make', 'Whenever a token you control enters, you may gain 1 life. Do this only once each turn.'],
    ['the second time of each', 'given', 'cast', 'Whenever another creature you control enters, put a +1/+1 counter on target creature you control. If this is the second time this ability has resolved this turn, put a +1/+1 counter on each creature you control and draw a card instead.'],
    ['counters off all of them', 'spell', 'cast', 'Remove any number of counters from among permanents on the battlefield. You draw cards and lose life equal to the number of counters removed this way.', 'Sorcery'],
    ['a trigger of one of them triggers', 'own', 'charge', 'Whenever an attacking ability of a creature you control triggers, you gain 1 life.\nWhenever this creature attacks, you gain 2 life.', 'Creature'],
    ['several targets for each of several triggers', 'own', 'attack', 'Whenever you attack, put a +1/+1 counter on each of up to X target creatures you control, where X is the number of opponents you attacked this turn.'],
    ['a counter from one target onto another', 'own', 'attack', 'At the beginning of combat on your turn, you may move a counter from target creature you control onto a second target creature you control.'],
    ['up to a hundred targets', 'own', 'charge', 'Whenever this creature attacks, up to one hundred target creatures each get +0/+X until end of turn, where X is the number of cards in your hand.'],
    ['life lost to each of them', 'beside', 'ping', 'Whenever an opponent loses life, you gain 1 life.'],
    ['as much life as each of them took', 'beside', 'charge', 'Whenever an opponent loses life, you gain that much life.'],
    ['life lost to each of them, seen by each of them', 'given', 'ping', 'Whenever an opponent loses life, you gain 1 life.', 'Artifact', FEW],
    ['the second time a player loses life', 'beside', 'ping', 'Whenever an opponent loses life for the second time each turn, you gain 1 life.'],
    ['life lost, once each turn', 'beside', 'ping', 'Whenever an opponent loses life, you gain 1 life. This ability triggers only once each turn.'],
    ['life lost by one or more', 'beside', 'ping', 'Whenever one or more opponents lose life, you gain 1 life.'],
    ['exerted whole, and all of them attack', 'own', 'charge', 'You may exert this creature as it attacks. When you do, you gain 1 life.'],
  ])('%s', (_name, way, deed, text, type = 'Artifact', n = N) => {
    const [stack, single] = [true, false].map((stacked) => play({ type, text, pt: '2/2' }, way, deed, n, stacked));
    expect(stack).not.toBeNull();
    expect(single).not.toBeNull();
    expect([stack!.stopped, single!.stopped]).toEqual([null, null]);
    expect(differs(stack!, single!)).toBeNull();
  });

  it('as many more tokens for each of them', () => {
    // (Few: each of them doubles what the one before it made.)
    const text = 'If one or more tokens would be created under your control, those tokens plus that many 1/1 green Squirrel creature tokens are created instead.';
    const made = [true, false].map((stacked) => play({ type: 'Enchantment', text }, 'given', 'make', 5, stacked)!);
    expect(made.map((m) => m.stopped)).toEqual([null, null]);
    expect(differs(made[0]!, made[1]!)).toBeNull();
  });
});
