// Faults found by a fifth round of reading what the reader calls automatic against the card's words, and of
// playing it. One play for each, with invented cards, on a table that throws as soon as anything is left to the players.
import { expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { advance } from './testing/advance.js';
import { aimAt, both, fight, pick, playedWhole, readCard, say } from './testing/play.js';
import type { CardSpec } from './testing/scenario.js';
import { basic } from './testing/scenario.js';

const woods = (): CardSpec[] => Array.from({ length: 12 }, (_x, i) => basic('Forest', 'Spare Wood ' + i));
const libraries = (): CardSpec[][] => [woods(), woods()];
const plenty = (kind: 'Forest' | 'Mountain', n: number): CardSpec[] => Array.from({ length: n }, (_x, i) => basic(kind, kind + ' ' + i));
const bear = (name: string, pt = '2/2', kind = 'Bear'): CardSpec => readCard(name, 'Creature — ' + kind, '{G}', '', pt);

it('"you may exile it. If you do, choose an opponent .... That player faces a villainous choice": nothing when the offer is declined (CR 608.2c)', () => {
  for (const taken of [true, false]) {
    const t = playedWhole({
      libraries: libraries(), hands: [[readCard('Test Kill', 'Instant', '{B}', 'Destroy target creature.')], []],
      battlefield: [[readCard('Test Tyrant', 'Creature — Rogue', '{1}', "Whenever a nontoken artifact creature you control dies, you may exile it. If you do, choose an opponent with the most life among your opponents. That player faces a villainous choice — They lose 4 life, or you create a token that's a copy of that card.", '4/3'),
        readCard('Test Golem', 'Artifact Creature — Golem', '{1}', '', '1/1')], []],
    });
    const before = t.life(1);
    t.cast(0, 'Test Kill', both(aimAt(['Test Golem']), say(taken)));
    expect([before - t.life(1), t.names(t.sc.state.zones.exile)]).toStrictEqual(taken ? [4, ['Test Golem']] : [0, []]);
  }
});

it('"When you do, ~ deals X damage .... If the sacrificed creature was a Hamster, draw X cards": said by the ability that triggers then (CR 603.12)', () => {
  for (const [kind, drawn] of [['Hamster', 3], ['Bear', 0]] as const) {
    const t = playedWhole({
      libraries: libraries(), hands: [[readCard('Test Feast', 'Sorcery', '{B}', "Sacrifice a creature. When you do, Test Feast deals X damage to any target, where X is that creature's power. If the sacrificed creature was a " + 'Hamster, draw X cards.')], []],
      battlefield: [[bear('Test Pet', '3/1', kind)], []],
    });
    const before = t.life(1);
    t.d.act(0, { t: 'cast', obj: t.sc.id('Test Feast'), face: 'front' });
    let early = -1;
    t.settle(both((p) => { if (p.body.k === 'targets') early = t.hand(0).length; return undefined; }, both(aimAt([1]), pick('Test Pet'))));
    expect([early, before - t.life(1), t.hand(0).length]).toStrictEqual([0, 3, drawn]);
  }
});

it('"you may have it deal damage equal to its power to target creature. If you do, it assigns no combat damage": what dealt the damage, not what was dealt it (CR 510.1a)', () => {
  const t = playedWhole({
    libraries: libraries(), hands: [[readCard('Test Rig', 'Enchantment — Aura', '{R}', 'Enchant creature\nWhenever enchanted creature becomes blocked, you may have it deal damage equal to its power to target creature. If you do, it assigns no combat damage this turn.')], []],
    battlefield: [[bear('Test Cub')], [bear('Test Guard', '1/1'), bear('Test Bystander')]],
  });
  t.cast(0, 'Test Rig', aimAt(['Test Cub']));
  fight(t, [['Test Cub', 1]], [['Test Guard', 'Test Cub']], both(say(true), aimAt(['Test Bystander'])));
  expect(t.names(t.sc.state.zones.battlefield).sort()).toStrictEqual(['Test Cub', 'Test Guard', 'Test Rig']);
});

it('"when a legendary creature you control attacks and isn\'t blocked, if this card is exiled, put it onto the battlefield attacking": heard from exile with nothing on the battlefield listening (CR 113.6, 509.3g)', () => {
  for (const blocked of [true, false]) {
    const t = playedWhole({
      libraries: libraries(), hands: [[readCard('Test Banish', 'Sorcery', '{W}', 'Exile target creature.')], []],
      battlefield: [[readCard('Test Chief', 'Legendary Creature — Bear', '{1}', '', '2/2'),
        readCard('Test Hawk', 'Creature — Bird', '{1}', "When a legendary creature you control attacks and isn't blocked, if this card is exiled, put it onto the battlefield attacking.", '3/1')], [bear('Test Guard', '0/4')]],
    });
    const before = t.life(1);
    t.cast(0, 'Test Banish', aimAt(['Test Hawk']));
    fight(t, [['Test Chief', 1]], blocked ? [['Test Guard', 'Test Chief']] : []);
    expect([before - t.life(1), t.sc.find('Test Hawk').zone]).toStrictEqual(blocked ? [0, 'exile'] : [5, 'battlefield']);
  }
});

it('"whenever another creature is put into your graveyard from the battlefield ... return this card from your graveyard": not for one that died at the same time as it did (CR 603.10a)', () => {
  const back = 'Whenever another creature is put into your graveyard from the battlefield, you may pay {0}. If you do, return this card from your graveyard to the battlefield.';
  for (const first of [true, false]) {
    const imp = readCard('Test Imp', 'Creature — Spirit', '{1}', back, '1/1');
    const cubs = [bear('Test Cub'), bear('Test Whelp')];
    const t = playedWhole({
      libraries: libraries(), hands: [[readCard('Test Flood', 'Sorcery', '{B}', 'Destroy all creatures.'), readCard('Test Kill', 'Instant', '{B}', 'Destroy target creature.'), bear('Test Late')], []],
      battlefield: [first ? [imp, ...cubs] : [...cubs, imp], []],
    });
    t.cast(0, 'Test Flood', say(true));
    expect(t.sc.find('Test Imp').zone).toBe('graveyard');
    t.cast(0, 'Test Late');
    t.cast(0, 'Test Kill', both(aimAt(['Test Late']), say(true)));
    expect(t.sc.find('Test Imp').zone).toBe('battlefield');
  }
});
it('"when that creature dies this turn, exile cards, then choose one. Until the end of your next turn, you may play that card": the card exiled then, not the creature', () => {
  const t = playedWhole({
    libraries: [[...Array.from({ length: 6 }, (_, i) => bear('Test Top ' + i))], libraries()[1]!],
    hands: [[readCard('Test Blaze', 'Instant', '{R}', 'Test Blaze deals 2 damage to target creature. When that creature dies this turn, exile a number of cards from the top of your library equal to its power, then choose a card exiled this way. Until the end of your next turn, you may play that card.')], []],
    battlefield: [[...plenty('Forest', 4), ...plenty('Mountain', 2)], [bear('Test Cub')]],
  });
  t.cast(0, 'Test Blaze', both(aimAt(['Test Cub']), pick('Test Top 1')));
  t.cast(0, 'Test Top 1');
  expect(t.sc.find('Test Top 1').zone).toBe('battlefield');
});
it('"whenever it deals combat damage to a player this turn, exile the top that many cards of your library. ... you may play those cards": those exiled then', () => {
  const t = playedWhole({
    libraries: [[...Array.from({ length: 6 }, (_, i) => bear('Test Top ' + i))], libraries()[1]!],
    hands: [[readCard('Test Fury', 'Sorcery', '{G}', 'Target Bear you control gets +1/+1 until end of turn. Whenever it deals combat damage to a player this turn, exile the top that many cards of your library. Until the end of your next turn, you may play those cards.')], []],
    battlefield: [[...plenty('Forest', 6), bear('Test Cub')], []],
  });
  t.cast(0, 'Test Fury', aimAt(['Test Cub']));
  fight(t, [['Test Cub', 1]]);
  advance(t, (s) => s.turn.step === 'main2' && s.zones.stack.length === 0 && !s.pending);
  for (let i = 0; i < 6; i++) t.sc.find('Forest ' + i).status.tapped = false;
  t.cast(0, 'Test Top 2');
  expect(t.sc.find('Test Top 2').zone).toBe('battlefield');
});
it('"target permanent\'s controller sacrifices it": also when that is not you (CR 701.21a)', () => {
  const t = playedWhole({
    libraries: [libraries()[0]!, [readCard('Test Jar', 'Artifact', '{1}', ''), ...libraries()[1]!]],
    hands: [[readCard('Test Weave', 'Instant', '{U}', "Target permanent's controller sacrifices it. If the player does, they reveal cards from the top of their library until they reveal a permanent card that shares a card type with the sacrificed permanent, put that card onto the battlefield, then shuffle.")], []],
    battlefield: [[basic('Island')], [readCard('Test Cup', 'Artifact', '{1}', '')]],
  });
  t.cast(0, 'Test Weave', aimAt(['Test Cup']));
  expect([t.sc.find('Test Cup').zone, t.sc.find('Test Jar').zone]).toStrictEqual(['graveyard', 'battlefield']);
});
it('"put a stun counter on either of them" after targets: one choice of targets, not two (CR 115.1)', () => {
  const t = playedWhole({
    libraries: libraries(), hands: [[readCard('Test Nap', 'Instant', '{U}', 'Tap up to two target creatures. Put a stun counter on either of them. Then put a stun counter on either of them.')], []],
    battlefield: [[basic('Island')], [bear('Test Cub'), bear('Test Sow')]],
  });
  let n = 0;
  t.cast(0, 'Test Nap', both(aimAt(['Test Cub', 'Test Sow']), (p, x) => (p.body.k === 'chooseObjects' ? pick(n++ === 0 ? 'Test Cub' : 'Test Sow')(p, x) : undefined)));
  expect(['Test Cub', 'Test Sow'].map((name) => [t.sc.find(name).status.tapped, t.sc.find(name).counters.stun])).toStrictEqual([[true, 1], [true, 1]]);
});
it('"you may have it become a 0/0 Elemental creature until end of turn. It\'s still a land": it is both (CR 205.1b)', () => {
  const t = playedWhole({
    libraries: libraries(), battlefield: [[readCard('Test Mire', 'Land', '', '{0}: Put two +1/+1 counters on this land. Then you may have it become a 0/0 Elemental creature until end of turn. It\'s still a land.')], []],
  });
  t.activate(0, 'Test Mire', 0, say(true));
  const now = chars(t.sc.state, t.sc.lib, t.sc.id('Test Mire'));
  expect([[...now.types].sort(), now.power]).toStrictEqual([['creature', 'land'], 2]);
});
it('"when you next cast an instant or sorcery spell this turn, copy that spell X times": the X of the spell that said so, not of the one copied (CR 107.3, 603.7)', () => {
  const t = playedWhole({
    libraries: libraries(), battlefield: [plenty('Mountain', 9), []],
    hands: [[readCard('Test Thunder', 'Sorcery', '{X}{R}', 'When you next cast an instant or sorcery spell this turn, copy that spell X times. You may choose new targets for the copies.'),
      readCard('Test Sip', 'Instant', '{X}{R}', 'You gain X life.')], []],
  });
  const before = t.life(0);
  t.cast(0, 'Test Thunder', (p) => (p.body.k === 'x' ? { k: 'x', x: 2 } : undefined));
  t.cast(0, 'Test Sip', (p) => (p.body.k === 'x' ? { k: 'x', x: 4 } : undefined));
  expect(t.life(0) - before).toBe(12);
});
