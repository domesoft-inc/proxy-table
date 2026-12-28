// A handful of small wordings: sacrificing another creature as a choice, paying life inside an
// effect, "your commander", creatures dealt damage this turn, and a card exiling itself as it dies.
import { describe, expect, it } from 'vitest';
import { isAutomatic } from './effects/automatic.js';
import { explainAbility } from './text/explain.js';
import { aimAt, fight, playTable, pick, say, both, written } from './testing/play.js';
import { placed, type CardSpec } from './testing/scenario.js';

const creature = (name: string, text = '', pt = '2/2') => written(name, 'Creature — Soldier', '{1}', text, { pt });
const spell = (text: string) => read(written('Test Spell', 'Sorcery', '{0}', text));
const read = (c: CardSpec) => { for (const a of c.extra) { expect([a.conf, isAutomatic(a), a.span?.text]).toStrictEqual(['understood', true, a.span?.text]); expect(explainAbility(a)).not.toMatch(/undefined|\[object/); } return c; };
const lib = () => Array.from({ length: 5 }, (_, i) => creature('L' + i));

describe('sacrificing another creature as a choice', () => {
  const card = () => read(creature('Test Priest', 'When Test Priest enters, you may sacrifice another creature. If you do, draw a card.'));
  it('draws when one is given up', () => {
    const t = playTable({ hands: [[card()], []], battlefield: [[creature('Food')], []], libraries: [lib(), lib()] });
    t.cast(0, 'Test Priest', both(say(true), pick('Food')));
    expect([t.sc.find('Food').zone, t.hand(0).length, t.sc.find('Test Priest').zone]).toStrictEqual(['graveyard', 1, 'battlefield']);
  });
  it('nothing with no other creature', () => {
    const t = playTable({ hands: [[card()], []], libraries: [lib(), lib()] });
    t.cast(0, 'Test Priest', say(true));
    expect([t.hand(0).length, t.sc.find('Test Priest').zone]).toStrictEqual([0, 'battlefield']);
  });
});

describe('paying life inside an effect', () => {
  const card = () => read(written('Test Pact', 'Enchantment', '{B}', 'When Test Pact enters, you may pay 2 life. If you do, draw a card.'));
  it.each([[true, 38, 1], [false, 40, 0]])('%s', (yes, life, cards) => {
    const t = playTable({ hands: [[card()], []], libraries: [lib(), lib()] });
    t.cast(0, 'Test Pact', say(yes as boolean));
    expect([t.life(0), t.hand(0).length]).toStrictEqual([life, cards]);
  });
});

describe('"if you control your commander"', () => {
  const card = () => read(written('Test Aide', 'Enchantment', '{R}', 'When Test Aide enters, if you control your commander, you gain 3 life.'));
  it('not without', () => {
    const t = playTable({ hands: [[card()], []] });
    t.cast(0, 'Test Aide');
    expect(t.life(0)).toBe(40);
  });
});

describe('creatures that were dealt damage this turn', () => {
  it('only the hurt one goes', () => {
    const t = playTable({ hands: [[spell('Test Spell deals 1 damage to target creature. Then destroy each creature you don\'t control that was dealt damage this turn.')], []], battlefield: [[], [creature('Hurt'), creature('Whole')]] });
    t.cast(0, 'Test Spell', aimAt(['Hurt']));
    expect([t.sc.find('Hurt').zone, t.sc.find('Whole').zone]).toStrictEqual(['graveyard', 'battlefield']);
  });
});

describe('a creature exiling itself as it dies', () => {
  const card = () => read(creature('Test Phoenix', 'When Test Phoenix dies, you may gain 4 life. If you do, exile Test Phoenix from your graveyard.'));
  it.each([[true, 'exile', 44], [false, 'graveyard', 40]])('%s', (yes, zone, life) => {
    const t = playTable({ hands: [[spell('Destroy target creature.')], []], battlefield: [[card()], []] });
    t.cast(0, 'Test Spell', both(aimAt(['Test Phoenix']), say(yes as boolean)));
    expect([t.sc.find('Test Phoenix').zone, t.life(0)]).toStrictEqual([zone, life]);
  });
});
