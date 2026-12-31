// Excess damage dealt to the controller instead (CR 120.4a), behold (CR 701.4), and a creature watched for the rest
// of the combat (CR 603.7).
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import type { Chooser } from './testing/play.js';
import { aimAt, both, countNamed, fight, pick, playTable, readCard, readings, say, written } from './testing/play.js';
import { creature } from './testing/scenario.js';

describe('"excess damage is dealt to that creature\'s controller instead"', () => {
  const text = "Target creature you control deals damage equal to its power to target creature you don't control. If the creature you control has trample, excess damage is dealt to that creature's controller instead.";
  const ram = readCard('Test Ram', 'Instant', '{1}{G}', text);
  const play = (words: string, marked = 0) => {
    const t = playTable({ battlefield: [[readCard('Test Bull', 'Creature — Ox', '{4}{G}', words, '6/6')], [creature('Test Cow', '{1}{G}', 2, 4)]], hands: [[ram], []] });
    t.sc.find('Test Cow').damage = marked;
    t.cast(0, 'Test Ram', aimAt(['Test Bull'], ['Test Cow']));
    return [t.life(0), t.life(1), t.sc.find('Test Cow').zone];
  };
  it('with trample what is beyond lethal goes to the player, damage already there counted', () => {
    expect(play('Trample')).toStrictEqual([40, 38, 'graveyard']);
    expect(play('Trample', 3)).toStrictEqual([40, 35, 'graveyard']);
  });
  it('without trample none does; with deathtouch all but 1', () => {
    expect(play('Vigilance')).toStrictEqual([40, 40, 'graveyard']);
    expect(play('Trample, deathtouch')).toStrictEqual([40, 35, 'graveyard']);
  });
  it('always, where nothing is asked of the source', () => {
    const flame = readCard('Test Flame', 'Instant', '{R}', "~ deals 5 damage to target creature. Excess damage is dealt to that creature's controller instead.");
    const t = playTable({ battlefield: [[], [creature('Test Cow', '{1}{G}', 2, 4)]], hands: [[flame], []] });
    t.cast(0, 'Test Flame', aimAt(['Test Cow']));
    expect(t.life(1)).toBe(39);
  });
  it('is not read of divided damage or of another sentence', () => {
    for (const s of ["~ deals 5 damage divided as you choose among any number of target creatures. Excess damage is dealt to that creature's controller instead.", "Destroy target creature. Excess damage is dealt to that creature's controller instead."]) {
      expect(readings(written('Test Odd', 'Instant', '{R}', s)), s).not.toContain('understood');
    }
  });
});

describe('"you may behold a Dragon. If you do"', () => {
  const seer = readCard('Test Seer', 'Creature — Human', '{1}{R}', 'When ~ enters, you may behold a Dragon. If you do, create a Treasure token.', '2/2');
  const dragon = readCard('Test Wyrm', 'Creature — Dragon', '{4}{R}', 'Flying', '4/4');
  it('a card in hand is shown to everyone', () => {
    const t = playTable({ hands: [[seer, dragon], []] });
    const events = t.cast(0, 'Test Seer', say(true));
    expect(events.flatMap((e) => (e.e.k === 'reveal' ? [[e.e.to, e.e.objs]] : []))).toStrictEqual([['all', [t.sc.id('Test Wyrm')]]]);
    // Shown for as long as the ability resolves (CR 701.20a).
    expect([countNamed(t, 'Treasure'), t.sc.find('Test Wyrm').zone, t.sc.find('Test Wyrm').revealedTo]).toStrictEqual([1, 'hand', []]);
  });
  it('a permanent is chosen, and the hand stays hidden', () => {
    const t = playTable({ battlefield: [[dragon], []], hands: [[seer, readCard('Test Worm', 'Creature — Dragon', '{4}{R}', 'Flying', '4/4')], []] });
    t.cast(0, 'Test Seer', both(say(true), pick('Test Wyrm')));
    expect([countNamed(t, 'Treasure'), t.sc.find('Test Worm').revealedTo]).not.toContain('all');
    expect(countNamed(t, 'Treasure')).toBe(1);
  });
  it('with none, or an opponent\'s only, nothing was beheld', () => {
    const t = playTable({ battlefield: [[], [dragon]], hands: [[seer], []] });
    t.cast(0, 'Test Seer', say(true));
    expect(countNamed(t, 'Treasure')).toBe(0);
  });
  it('as a cost it is read (spellCostsPlay.test.ts), of a permanent of your own only', () => {
    const cost = (what: string): string[] => readings(written('Test Odd', 'Instant', '{R}', 'As an additional cost to cast this spell, behold ' + what + '.\nDraw a card.'));
    expect(cost('a Dragon')).toStrictEqual(['understood', 'understood']);
    expect(cost('a Dragon an opponent controls')).not.toStrictEqual(['understood', 'understood']);
  });
});

describe('"Whenever that creature deals combat damage to a player this combat"', () => {
  const text = 'Whenever you attack, target creature gains deathtouch until end of turn. Whenever that creature deals combat damage to a player this combat, draw a card.';
  const scout = readCard('Test Scout', 'Creature — Vampire', '{2}{B}', text, '3/3');
  const lib = Array.from({ length: 5 }, (_, i) => creature('Spare ' + i, '{1}', 1, 1));
  const play = (at: string, blocked: boolean) => {
    const t = playTable({ battlefield: [[scout, creature('Test Ant', '{G}', 1, 1)], [creature('Test Wall', '{1}', 0, 9)]], libraries: [lib, lib] });
    const aim: Chooser = aimAt([at]);
    fight(t, [['Test Scout', 1], ['Test Ant', 1]], blocked ? [['Test Wall', 'Test Ant']] : [], aim);
    return t;
  };
  it('only that creature, and only what reaches a player', () => {
    expect([play('Test Ant', false).hand(0).length, play('Test Ant', true).hand(0).length]).toStrictEqual([1, 0]);
  });
  it('ends with the combat', () => {
    expect(play('Test Ant', true).sc.state.delayed).toHaveLength(0);
  });
});

describe('"Until end of turn, ~ becomes a Dragon in addition to his other types and gains flying"', () => {
  it('is said of a card called he, and keeps its other types', () => {
    const t = playTable({ battlefield: [[readCard('Test Rider', 'Creature — Human', '{1}{R}', 'Whenever a Dragon you control enters, put a +1/+1 counter on ~. Until end of turn, ~ becomes a Dragon in addition to his other types and gains flying.', '2/2')], []], hands: [[readCard('Test Wyrm', 'Creature — Dragon', '{R}', 'Flying', '4/4')], []] });
    t.cast(0, 'Test Wyrm');
    const d = chars(t.sc.state, t.sc.lib, t.sc.id('Test Rider'));
    expect([d.subtypes, d.power, d.keywords.includes('flying' as never)]).toStrictEqual([['Human', 'Dragon'], 3, true]);
  });
});
