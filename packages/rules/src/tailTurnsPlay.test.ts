// What the turn, or the turn before, has to say to a triggered ability, and a few events more (text/grammar/conditionFew.ts,
// eventsTail.ts, eventConditions.ts), from card text to the table.
import { describe, expect, it } from 'vitest';

import { aimAt, both, countNamed, fight, readings, say, written } from './testing/play.js';
import type { PlayTable } from './testing/play.js';
import type { CardSpec } from './testing/scenario.js';
import { basic } from './testing/scenario.js';
import { beast, bell, charm, gained, now, ox, sorcery, tableOf } from './testing/wordingTable.js';
import { explainAbility } from './text/explain.js';

const TEXTS: [string, string][] = [
  ['At the beginning of each end step, if a creature card left your graveyard this turn, you gain 1 life.', 'this turn'],
  ['At the beginning of each upkeep, if an opponent was dealt noncombat damage last turn, return this card from your graveyard to your hand.', 'noncombat damage last turn'],
  ['Whenever a Zombie you control dies, if its power was different from its base power, draw a card.', 'base power'],
  ['Whenever Test Thing or another creature you control enters, if you cast it from anywhere other than your hand, it gets +2/+0 and gains haste until end of turn.', 'from your hand'],
  ['Whenever Test Thing deals combat damage to a player, if that player attacked you during their last turn, exile target nonland permanent that player controls.', 'attacked you during their last turn'],
  ["Whenever one or more other creatures you control enter, if they entered or were cast from a graveyard, create a token that's a copy of one of them. This ability triggers only once each turn.", 'graveyard'],
  ['Whenever one or more nontoken creatures enter, if one or more of them entered from exile or was cast from exile, you draw a card. This ability triggers only once each turn.', 'exile'],
  ["When Test Thing deals combat damage to a player who controls more lands than you, return it to its owner's hand.", 'fewer lands than that player'],
  ["Whenever you cast a Doctor spell or creature spell with doctor's companion, draw a card.", "doctor's companion"],
  ["Whenever a Swamp, Mountain, black permanent, or red permanent becomes tapped, Test Thing deals 1 damage to that permanent's controller.", 'Swamp'],
  ['Whenever Test Thing or another creature with the same name deals combat damage to a player, you draw a card.', 'same name'],
  ['As Test Thing enters, choose a color.\nWhenever a source of the chosen color deals damage to you, you may pay {1}. If you do, target player loses 1 life and you gain 1 life.', 'chosen color'],
  ['As Test Thing enters, choose a card name.\nWhenever an opponent casts a spell with the chosen name or activates an ability of a source with the chosen name, that player loses 3 life.', 'chosen name'],
];
const hand = (...c: CardSpec[]) => ({ hands: [c, []] as CardSpec[][] });
const until = (t: PlayTable, step: string, turn: number): void => { t.d.run((s) => s.turn.step === step && s.turn.number === turn && s.zones.stack.length === 0 && s.turn.priority !== null); t.settle(); };
describe('read, and said', () => {
  it.each(TEXTS)('%s', (text, words) => {
    const card = beast('Test Thing', text);
    expect(readings(card).every((r) => r === 'understood')).toBe(true);
    expect(card.extra.map(explainAbility).join(' ')).toContain(words);
  });
});
describe('at the table', () => {
  it('a creature card left your graveyard', () => {
    for (const text of ['Return target creature card from your graveyard to your hand.', 'Return target sorcery card from your graveyard to your hand.']) {
      const t = tableOf([[bell('At the beginning of each end step, if a creature card left your graveyard this turn')], []], { ...hand(sorcery('Test Dig', text)), graveyards: [[ox(), sorcery('Test Rite', 'You gain 1 life.')], []] });
      t.cast(0, 'Test Dig', aimAt([text.includes('creature') ? 'Test Ox' : 'Test Rite']));
      expect(gained(t, 0, () => until(t, 'end', t.sc.state.turn.number))).toBe(text.includes('creature') ? 1 : 0);
    }
  });
  it('noncombat damage last turn', () => {
    for (const n of [0, 1]) {
      const t = tableOf([[], []], { ...hand(sorcery('Test Spark', n ? 'Test Spark deals 2 damage to target player.' : 'Target player loses 2 life.')), graveyards: [[beast('Test Thing', TEXTS[1]![0])], []] });
      t.cast(0, 'Test Spark', aimAt([1]));
      until(t, 'draw', t.sc.state.turn.number + 1);
      expect(t.names(t.hand(0)).includes('Test Thing')).toBe(n === 1);
    }
  });
  it('a power that is not the base power', () => {
    for (const grown of [true, false]) {
      const t = tableOf([[bell('Whenever a Zombie you control dies, if its power was different from its base power'), beast('Test Ghoul', '', '2/2', 'Zombie')], []],
        hand(sorcery('Test Growth', 'Target creature gets +1/+1 until end of turn.'), sorcery('Test End', 'Destroy target creature.')));
      if (grown) t.cast(0, 'Test Growth', aimAt(['Test Ghoul']));
      expect(gained(t, 0, () => t.cast(0, 'Test End', aimAt(['Test Ghoul'])))).toBe(grown ? 1 : 0);
    }
  });
  it('cast, but not from the hand', () => {
    const t = tableOf([[beast('Test Thing', TEXTS[3]![0])], []], { ...hand(ox('Test Plain'), sorcery('Test Call', 'You may cast target creature card from your graveyard without paying its mana cost.')), graveyards: [[ox('Test Ghost')], []] });
    t.cast(0, 'Test Plain');
    t.cast(0, 'Test Call', both(aimAt(['Test Ghost']), say(true)));
    expect([now(t, 'Test Plain').power, now(t, 'Test Ghost').power]).toEqual([2, 4]);
  });
  it('the player who attacked you in their last turn', () => {
    for (const attacked of [true, false]) {
      const t = tableOf([[beast('Test Thing', TEXTS[4]![0])], [ox('Test Raider'), charm('Test Idol', 'Creatures you control have vigilance.')]], { turn: { active: 1, step: 'main1', priority: 1 } });
      if (attacked) fight(t, [['Test Raider', 0]]);
      until(t, 'main1', t.sc.state.turn.number + 1);
      fight(t, [['Test Thing', 1]], [], aimAt(['Test Idol']));
      expect(now(t, 'Test Idol').zone).toBe(attacked ? 'exile' : 'battlefield');
    }
  });
  it('out of a graveyard: a copy of one of them', () => {
    const t = tableOf([[charm('Test Thing', TEXTS[5]![0])], []], { ...hand(ox('Test Plain'), sorcery('Test Rise', 'Return target creature card from your graveyard to the battlefield.')), graveyards: [[ox('Test Ghost')], []] });
    t.cast(0, 'Test Plain');
    t.cast(0, 'Test Rise', aimAt(['Test Ghost']));
    expect([countNamed(t, 'Test Plain'), countNamed(t, 'Test Ghost')]).toEqual([1, 2]);
  });
  it('out of exile', () => {
    const t = tableOf([[charm('Test Thing', TEXTS[6]![0]), ox()], []], hand(sorcery('Test Blink', 'Exile target creature, then return it to the battlefield under its owner\'s control.'), ox('Test Plain')));
    t.cast(0, 'Test Plain');
    const before = t.hand(0).length;
    t.cast(0, 'Test Blink', aimAt(['Test Ox']));
    expect(t.hand(0).length).toBe(before);
  });
  it('a player with more lands', () => {
    for (const lands of [0, 30]) {
      const t = tableOf([[beast('Test Thing', TEXTS[7]![0])], Array.from({ length: lands }, () => basic('Forest', 'Test Wood'))]);
      fight(t, [['Test Thing', 1]]);
      expect(now(t, 'Test Thing').zone).toBe(lands > 0 ? 'hand' : 'battlefield');
    }
  });
  it('a companion of a Doctor', () => {
    const t = tableOf([[bell("Whenever you cast a Doctor spell or creature spell with doctor's companion")], []], hand(ox(), written('Test Friend', 'Creature — Human', '{1}', "Doctor's companion", { pt: '1/1' }), beast('Test Medic', '', '2/2', 'Doctor')));
    expect(['Test Ox', 'Test Friend', 'Test Medic'].map((n) => gained(t, 0, () => t.cast(0, n)))).toEqual([0, 1, 1]);
  });
  it('a land of a kind, or a permanent of a colour, is tapped', () => {
    const t = tableOf([[charm('Test Thing', TEXTS[9]![0])], [basic('Mountain', 'Test Peak'), written('Test Imp', 'Creature — Imp', '{B}', '', { pt: '1/1' }), ox()]], hand(sorcery('Test Still', 'Tap all creatures. Tap all lands your opponents control.')));
    const before = t.life(1);
    t.cast(0, 'Test Still');
    expect(before - t.life(1)).toBe(2);
  });
  it('one of the same name', () => {
    const t = tableOf([[beast('Test Thing', TEXTS[10]![0]), ox()], []]);
    const before = t.hand(0).length;
    fight(t, [['Test Thing', 1], ['Test Ox', 1]]);
    expect(t.hand(0).length).toBe(before + 1);
  });
});
