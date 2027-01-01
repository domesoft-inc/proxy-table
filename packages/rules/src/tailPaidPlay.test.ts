// Payments and coins of triggered abilities that one to four cards print (text/grammar/tailLast.ts, sameWordsFew.ts), from
// card text to the table.
import { describe, expect, it } from 'vitest';

import { advance, mainOf } from './testing/advance.js';
import { aimAt, both, countNamed, countersOf, pick, readings, say, written } from './testing/play.js';
import type { Chooser, PlayTable } from './testing/play.js';
import { creature } from './testing/scenario.js';
import type { CardSpec } from './testing/scenario.js';
import { beast, charm, now, ox, sorcery, tableOf, wood } from './testing/wordingTable.js';
import { getObject } from './state.js';
import { explainAbility } from './text/explain.js';

const TEXTS: [string, string][] = [
  ["At the beginning of each player's upkeep, Test Thing deals 3 damage to that player unless they pay {1} for each vortex counter on Test Thing.", 'vortex counter'],
  ["At the beginning of your upkeep, put a wage counter on Test Thing. You may pay {2} for each wage counter on it. If you don't, remove all wage counters from Test Thing and an opponent gains control of it.", 'twice the number of wage counters'],
  ['At the beginning of your upkeep, sacrifice Test Thing unless you pay {10}. This cost is reduced by {2} for each basic land type among lands you control.', '10 minus twice'],
  ["At the beginning of each opponent's draw step, that player draws an additional card for each growth counter on Test Thing, then Test Thing deals damage to the player equal to the number of cards they drew this way.", 'drawn this way'],
  ['When Test Thing enters, create a 1/1 black Rat creature token with "This token can\'t block." Then for each Rat you control, create a Wicked Role token attached to that Rat.', 'Wicked Role'],
  ['Whenever a player casts a spell, that player flips a coin. If they lose the flip, counter that spell.', 'that player flips a coin. If they lose the flip'],
  ["At the beginning of your end step, goad each creature your opponents control that's enchanted by an Aura you control. Put a +1/+1 counter on Test Thing for each creature goaded this way.", 'goaded'],
  ['When Test Thing enters, counter target activated or triggered ability from an artifact or enchantment source.', 'artifact or enchantment source'],
  ["At the beginning of each player's upkeep, that player may choose any number of tapped red creatures they control and pay {2} for each creature chosen this way. If the player does, untap those creatures.", 'untap'],
  ['Enchanted enchantment has "At the beginning of your upkeep, sacrifice this permanent unless you pay its mana cost."', 'its mana cost'],
  ['When Test Thing enters, choose target creature. Its owner shuffles it into their library, then investigates.', 'Clue'],
  ["When Test Thing enters, target opponent may sacrifice a nonland, nontoken permanent of their choice. If they don't, they lose 2 life and you draw a card.", '2 life'],
  ['Red creatures have "Cumulative upkeep {1}."', 'age counter'],
  ['Whenever you attack with one or more creatures, untap up to X lands, where X is the greatest power among those creatures.', 'untap'],
  ["Whenever an artifact becomes tapped or a player activates an artifact's ability without {T} in its activation cost, Test Thing deals 1 damage to that artifact's controller.", 'artifact'],
  ['Whenever a player casts an instant or sorcery spell, each other player copies that spell. Each of those players may choose new targets for their copy.', 'copies'],
  ['Whenever a player casts an instant or sorcery spell, each other player may copy that spell and may choose new targets for the copy they control.', 'copy that spell'],
  ['Enchanted creature has "Cumulative upkeep {1}."', 'age counter'],
];
const obj = (t: PlayTable, name: string) => getObject(t.sc.state, t.sc.id(name));
const nextMain = (t: PlayTable, seat: 0 | 1, choose?: Chooser): void => { advance(t, mainOf(seat, t.sc.state.turn.number), choose); };
const thing = (i: number): CardSpec => charm('Test Thing', TEXTS[i]![0]);

describe('read, and said', () => {
  it.each(TEXTS)('%s', (text, words) => {
    const card = (text.startsWith('Enchanted') ? charm : beast)('Test Thing', text);
    expect(readings(card).every((r) => r === 'understood')).toBe(true);
    expect(card.extra.map(explainAbility).join(' ')).toContain(words);
  });
  it('comes off what it is on', () => {
    for (const text of ['When Test Thing enters, unattach enchanted Equipment.', "When Test Thing enters, tap enchanted permanent. If it's an Equipment, unattach it."]) expect(readings(charm('Test Thing', text))).toEqual(['understood']);
  });
});

describe('at the table', () => {
  it('the cards drawn hurt', () => {
    const t = tableOf([[thing(3)], []]);
    obj(t, 'Test Thing').counters = { growth: 2 };
    const [life, cards] = [t.life(1), t.hand(1).length];
    nextMain(t, 1);
    expect([life - t.life(1), t.hand(1).length - cards]).toEqual([2, 3]);
  });
  it('a cost of ten, less two for each kind of land', () => {
    const t = tableOf([[thing(2), ...wood('w', 9)], []]);
    nextMain(t, 1);
    nextMain(t, 0, say(true));
    expect(now(t, 'Test Thing').zone).toBe('battlefield');
    const poor = tableOf([[thing(2), ...wood('w', 7)], []]);
    nextMain(poor, 1);
    nextMain(poor, 0, say(true));
    expect(now(poor, 'Test Thing').zone).toBe('graveyard');
  });
  it('the mana cost of what has the ability', () => {
    for (const yes of [true, false]) {
      const t = tableOf([[ox('Test Ox'), ...wood('w', 4)], []], { hands: [[written('Test Thing', 'Enchantment — Aura', '{3}', 'Enchant creature\nEnchanted creature has "At the beginning of your upkeep, sacrifice this creature unless you pay its mana cost."')], []] });
      t.cast(0, 'Test Thing', aimAt(['Test Ox']));
      nextMain(t, 1);
      nextMain(t, 0, say(yes));
      expect(now(t, 'Test Ox').zone).toBe(yes ? 'battlefield' : 'graveyard');
      expect(t.sc.state.zones.battlefield.filter((id) => getObject(t.sc.state, id).status.tapped)).toHaveLength(yes ? 1 : 0);
    }
  });  it('changes hands when the wage is not paid', () => {
    const t = tableOf([[thing(1)], []]);
    nextMain(t, 1);
    nextMain(t, 0, say(false));
    expect([now(t, 'Test Thing').controller, countersOf(t, 'Test Thing', 'wage')]).toEqual([1, 0]);
  });
  it('the one who casts flips, and a lost flip counters the spell', () => {
    const seen = new Set<boolean>();
    for (let n = 0; n < 12; n++) {
      const t = tableOf([[thing(5), ...Array.from({ length: n }, (_x, i) => ox('Test Ox ' + i))], []], { hands: [[sorcery('Test Gain', 'You gain 5 life.')], []], seed: 100 + n });
      const before = t.life(0);
      t.cast(0, 'Test Gain');
      const flips = t.sc.state.events.filter((e) => e.e.k === 'coin').map((e) => (e.e as { seat: number; won: boolean }));
      expect(flips.map((f) => f.seat)).toEqual([0]);
      expect(t.life(0) - before).toBe(flips[0]!.won ? 5 : 0);
      seen.add(flips[0]!.won);
    }
    expect(seen.size).toBe(2);
  });
  it('as many as were paid for are untapped', () => {
    const red = (name: string): CardSpec => creature(name, '{R}', 2, 2);
    const t = tableOf([[charm('Test Thing', 'Red creatures don\'t untap during their controllers\' untap steps.\n' + TEXTS[8]![0]), red('Test A'), red('Test B'), ox('Test C'), ...wood('w', 2)], []]);
    for (const n of ['Test A', 'Test B']) obj(t, n).status.tapped = true;
    nextMain(t, 1);
    nextMain(t, 0, both(say(true), pick('Test B')));
    expect([obj(t, 'Test A').status.tapped, obj(t, 'Test B').status.tapped]).toEqual([true, false]);
  });
  it('shuffled away, and its owner has a Clue', () => {
    const t = tableOf([[], [ox()]], { hands: [[beast('Test Thing', TEXTS[10]![0])], []] });
    t.cast(0, 'Test Thing', pick('Test Ox'));
    expect(now(t, 'Test Ox').zone).toBe('library');
    expect(countNamed(t, 'Clue')).toBe(1);
  });
  it('an artifact used in either way hurts once', () => {
    const t = tableOf([[thing(14), written('Test Lamp', 'Artifact', '{1}', '{T}: You gain 5 life.\n{0}: You gain 7 life.')], []]);
    const before = t.life(0);
    t.activate(0, 'Test Lamp', 0);
    expect(t.life(0) - before).toBe(4);
    t.activate(0, 'Test Lamp', 1);
    expect(t.life(0) - before).toBe(10);
  });
  it('the other player has it too, or may', () => {
    for (const [i, yes] of [[15, true], [16, true], [16, false]] as const) {
      const t = tableOf([[thing(i)], []], { hands: [[sorcery('Test Gain', 'You gain 5 life.')], []] });
      const [a, b] = [t.life(0), t.life(1)];
      t.cast(0, 'Test Gain', say(yes));
      expect([t.life(0) - a, t.life(1) - b]).toEqual([5, yes ? 5 : 0]);
    }
  });
});
