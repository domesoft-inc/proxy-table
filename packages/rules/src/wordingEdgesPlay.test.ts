// What can go wrong around the newer wordings: a question asked again, a player or a permanent gone meanwhile,
// and words that point back at the wrong thing.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { defaultAnswer, waitingOn } from './engine.js';
import { aimAt, both, countersOf, pick, playTable, read, readCard, say, written, type Chooser, type PlayTable } from './testing/play.js';
import { basic, creature, type CardSpec } from './testing/scenario.js';

const ox = (name: string, cost = '{1}'): CardSpec => creature('Test ' + name, cost, 2, 2);
const lands = (n = 9): CardSpec[] => Array.from({ length: n }, () => basic('Plains'));
const spell = (text: string, name = 'Test Spell'): CardSpec => readCard(name, 'Sorcery', '{0}', text);
const automatic = (text: string, type = 'Sorcery'): boolean => { try { read(written('Test Spell', type, '{0}', text)); return true; } catch { return false; } };
const holder = (t: PlayTable, name: string): number => chars(t.sc.state, t.sc.lib, t.sc.find(name, { zone: 'battlefield' }).id).controller;
const asking = (t: PlayTable) => t.sc.state.pending?.prompts[0];
/** Goes on, with the proposed answers, until a question of that kind waits. */
const until = (t: PlayTable, k: string): void => {
  for (let i = 0; i < 60 && asking(t)?.body.k !== k; i++) {
    const seat = waitingOn(t.sc.state)[0]!.seat;
    t.d.act(seat, defaultAnswer(t.sc.state, t.sc.lib, seat)!);
  }
};
const has = (t: PlayTable, name: string, kw: string): boolean => (chars(t.sc.state, t.sc.lib, t.sc.id(name)).keywords as readonly string[]).includes(kw);

describe('handing out permanents while the question is open', () => {
  /** The first creature went to player 3, and it is asked who gets the second. */
  const second = (): PlayTable => {
    const host = readCard('Test Host', 'Creature — Human', '{0}', "When Test Host enters, reveal cards from the top of your library until you reveal X creature cards, where X is the number of opponents you have. Put those creature cards onto the battlefield, then shuffle. For each of those permanents, choose a different opponent. Each opponent gains control of the permanent for which they were chosen.", '4/6');
    const t = playTable({ players: 4, libraries: [[ox('A'), ox('B'), ox('C'), ...lands()], lands(), lands(), lands()], hands: [[host], [], [], []] });
    t.put(0, 'Test Host');
    until(t, 'choosePlayer');
    t.d.act(0, { t: 'answer', prompt: asking(t)!.id, answer: { k: 'choosePlayer', seat: 3 } });
    expect(asking(t)?.body).toMatchObject({ k: 'choosePlayer', options: [1, 2] });
    return t;
  };
  it('asked again, it goes on with the second one (agenda.ts: saved answers stay)', () => {
    const t = second();
    t.d.act(0, { t: 'fix', op: { op: 'reaskPrompt' } });
    expect(asking(t)?.body).toMatchObject({ k: 'choosePlayer', options: [1, 2] });
    t.settle();
    expect(['Test A', 'Test B', 'Test C'].map((n) => holder(t, n))).toStrictEqual([3, 1, 2]);
  });
  it('a creature already given that has left is passed over', () => {
    const t = second();
    t.d.act(0, { t: 'fix', op: { op: 'move', obj: t.sc.id('Test A'), to: 'graveyard', pos: 'top', controller: null, tapped: false } });
    t.settle();
    expect([t.sc.find('Test A').zone, holder(t, 'Test B'), holder(t, 'Test C')]).toStrictEqual(['graveyard', 1, 2]);
  });
  it('a player who has left the game gets nothing (CR 800.4a)', () => {
    const t = second();
    t.d.act(3, { t: 'concede' });
    t.settle();
    expect([holder(t, 'Test A'), holder(t, 'Test B'), holder(t, 'Test C')]).toStrictEqual([0, 1, 2]);
  });
});

it('two players reveal: the one who stays loses life for the other one\'s card, not for their own', () => {
  const duel = spell('Two target players each reveal the top card of their library. They each lose life equal to the mana value of the card revealed by the other player. Then they each put the card they revealed into their hand.');
  const t = playTable({ players: 4, hands: [[duel], [], [], []], libraries: [lands(), [ox('Two', '{2}'), ...lands()], [ox('Five', '{5}'), ...lands()], lands()] });
  t.put(0, 'Test Spell', aimAt([1, 2]));
  until(t, 'chooseObjects');
  t.d.act(1, { t: 'concede' });
  t.settle();
  // (Player 1's card left the game with them: its mana value is the one it was revealed with, CR 608.2h.)
  expect([t.life(2), t.names(t.hand(2))]).toStrictEqual([38, ['Test Five']]);
});

it('a keyword given by a given ability counts for what asks for that keyword (CR 613.8a)', () => {
  const badge = readCard('Test Badge', 'Artifact — Equipment', '{1}', 'Equipped creature has "Other creatures you control have lifelink."\nEquip {0}');
  const rule = readCard('Test Rule', 'Enchantment', '{1}', 'Creatures you control with lifelink have deathtouch.');
  const t = playTable({ battlefield: [[badge, rule, ox('A'), ox('B')], []] });
  t.d.act(0, { t: 'fix', op: { op: 'attach', obj: t.sc.id('Test Badge'), to: { obj: t.sc.id('Test A') } } });
  expect([has(t, 'Test B', 'lifelink'), has(t, 'Test B', 'deathtouch'), has(t, 'Test A', 'lifelink'), has(t, 'Test A', 'deathtouch')]).toStrictEqual([true, true, false, false]);
});

describe('words that point back', () => {
  it('"those cards" are the milled ones only when nothing else was shown since', () => {
    expect(automatic('Mill three cards. You may cast a spell from among those cards without paying its mana cost.')).toBe(true);
    expect(automatic('Mill a card. Target opponent reveals their hand. You may cast a spell from among those cards without paying its mana cost.')).toBe(false);
  });
  it('"a spell that player exiled this way" is read of the tops of libraries, not of permanents they may not own', () => {
    expect(automatic("Exile the top two cards of each player's library. For each player, you may cast a spell that player exiled this way without paying its mana cost.")).toBe(true);
    expect(automatic('Each opponent exiles a creature they control. For each opponent, you may cast a spell that player exiled this way without paying its mana cost.')).toBe(false);
  });
  it('a declined exchange draws nothing, whatever life was lost before it', () => {
    const t = playTable({ hands: [[spell('You lose 3 life. You gain that much life. You may exchange life totals with target opponent. If you lost life this way, draw that many cards.')], []], libraries: [lands(), []], life: [12, 7] });
    t.cast(0, 'Test Spell', both(aimAt([1]), say(false)));
    expect([t.life(0), t.life(1), t.hand(0).length]).toStrictEqual([12, 7, 0]);
  });
  it('both rules are about the player targeted, not the one whose spell set it off', () => {
    const ward = readCard('Test Ward', 'Enchantment', '{1}', "Whenever an opponent casts a spell, target player gains protection from everything and their life total can't change until their next turn.");
    const drain = readCard('Test Drain', 'Instant', '{0}', 'Each player loses 5 life.');
    const t = playTable({ players: 3, battlefield: [[ward], [], []], hands: [[], [drain], []] });
    t.d.pass(0);
    t.cast(1, 'Test Drain', aimAt([2]));
    expect([t.life(0), t.life(1), t.life(2)]).toStrictEqual([35, 35, 40]);
  });
  it('"exiled with ~" after an exile is any card it exiled, also the last time', () => {
    const vault = readCard('Test Vault', 'Artifact', '{1}', "{0}: Exile the top two cards of target opponent's library. Put a creature card exiled with Test Vault onto the battlefield.");
    const t = playTable({ battlefield: [[vault], []], libraries: [lands(), [ox('A'), ox('B'), ...lands()]] });
    t.activate(0, 'Test Vault', 0, both(aimAt([1]), (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.slice(0, 1) } : undefined)));
    const on = (): number => t.sc.state.zones.battlefield.filter((id) => ['Test A', 'Test B'].includes(t.names([id])[0] as string)).length;
    expect(on()).toBe(1);
    t.activate(0, 'Test Vault', 0, aimAt([1]));
    expect(on()).toBe(2);
  });
  it('"that many" after life gained by your own life total is what was gained', () => {
    const t = playTable({ life: [4, 20], libraries: [lands(20), []], hands: [[spell('Choose one —\n• You gain life equal to your life total. Draw that many cards.\n• Draw a card.')], []] });
    t.cast(0, 'Test Spell');
    expect([t.life(0), t.hand(0).length]).toStrictEqual([8, 4]);
  });
});

it('a counter is removed from a creature it can be removed from (CR 608.2d)', () => {
  const lock = readCard('Test Lock', 'Enchantment', '{1}', "Stun counters can't be removed from permanents your opponents control.");
  const t = playTable({ battlefield: [[{ spec: ox('Stuck'), counters: { stun: 1 } }, { spec: ox('Free'), counters: { '+1/+1': 1 } }], [lock]], hands: [[spell('Remove a counter from a creature you control. If you do, draw a card.')], []], libraries: [lands(), []] });
  const offered: string[][] = [];
  const watch: Chooser = (p) => { if (p.body.k === 'chooseObjects') offered.push(t.names(p.body.from)); return undefined; };
  t.cast(0, 'Test Spell', both(watch, pick('Test Free')));
  expect(offered.flat()).not.toContain('Test Stuck');
  expect([countersOf(t, 'Test Stuck', 'stun'), countersOf(t, 'Test Free'), t.hand(0).length]).toStrictEqual([1, 0, 1]);
});
