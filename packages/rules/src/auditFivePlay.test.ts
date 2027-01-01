// Faults found by a fifth round of reading what the reader calls automatic against the card's words, and of
// playing it. One play for each, with invented cards, on a table that throws as soon as anything is left to the players.
import { expect, it } from 'vitest';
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
