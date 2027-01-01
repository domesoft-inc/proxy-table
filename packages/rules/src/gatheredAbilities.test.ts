// "Has all activated abilities of ..." (CR 613.1f, 613.8a) and what the top card of a library or graveyard is (CR 401.6).
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { compileText } from './text/compile.js';
import { explainAbility } from './text/explain.js';
import { basic, placed } from './testing/scenario.js';
import type { CardSpec } from './testing/scenario.js';
import { aimAt, countersOf, playTable, readCard } from './testing/play.js';
import type { PlayTable } from './testing/play.js';

const says = (text: string): string => compileText(text, { isSpell: false }).map((a) => (a.conf === 'understood' ? explainAbility(a) : a.conf)).join(' / ');
const being = (name: string, text = '', pt = '2/2', kind = 'Beast', cost = '{1}') => readCard('Test ' + name, 'Creature — ' + kind, cost, text, pt);
const abilities = (t: PlayTable, name: string): string[] => chars(t.sc.state, t.sc.lib, t.sc.id(name)).abilities.filter((a) => a.ir.kind === 'activated').map((a) => explainAbility(a.ir));
const nth = (t: PlayTable, name: string, words: string): number => chars(t.sc.state, t.sc.lib, t.sc.id(name)).abilities.findIndex((a) => a.ir.kind === 'activated' && explainAbility(a.ir).includes(words));
const papers = (n: number): CardSpec[] => Array.from({ length: n }, (_x, i) => readCard('Card Back ' + i, 'Sorcery', '{U}', 'You gain 1 life.'));

it.each([
  ['~ has all activated abilities of all legendary creatures you control.', '~ has all activated abilities of all legendary creatures you control.'],
  ["~ has all activated abilities of creatures you control that don't have the same name as ~.", "~ has all activated abilities of all creatures you control that don't have the same name as ~."],
  ['~ has all activated abilities of each other creature with a +1/+1 counter on it.', '~ has all activated abilities of all other creatures with a +1/+1 counter on it.'],
  ['~ has all activated abilities of lands your opponents control except mana abilities.', '~ has all activated abilities of all lands your opponents control except mana abilities.'],
  ['As long as the top card of your library is an artifact or creature card, ~ has all activated abilities of that card.', '~ has all activated abilities of that card as long as the top card of your library is an artifact or creature card.'],
  ['As long as the top card of your library is black, ~ gets +2/+1.', '~ gets +2/+1 as long as the top card of your library is black.'],
])('reads %s', (text, said) => expect(says(text)).toBe(said));

it.each([
  // No card was named; a hidden card is no trigger's to ask; the top card of a graveyard is another thing.
  '~ has all activated abilities of that card.',
  'Whenever ~ attacks, if the top card of your library is black, draw a card.',
  'As long as the top card of your graveyard is a creature card, ~ has all activated abilities of that card.',
  '~ has all activated abilities of all creature cards in your graveyard with flying counters.',
])('leaves %s', (text) => expect(compileText(text, { isSpell: false }).every((a) => a.conf === 'understood')).toBe(false));

describe('all activated abilities of other permanents', () => {
  const mimic = being('Mimic', "~ has all activated abilities of creatures you control that don't have the same name as ~.");
  it('are used as its own, what others were given among them, and gone with their owner', () => {
    const grower = being('Grower', '{1}: Put a +1/+1 counter on ~.\nWhenever ~ attacks, draw a card.');
    const teacher = readCard('Test School', 'Enchantment', '{1}', 'Beasts you control have "{T}: You gain 3 life."');
    const t = playTable({ battlefield: [[mimic, grower, teacher], [being('Stranger', '{1}: You gain 9 life.')]] });
    // Its own from the school, the grower's two; nothing of the opponent's, nothing that is no activated ability.
    expect(abilities(t, 'Test Mimic').sort()).toEqual(['{1}: Put a +1/+1 counter on ~.', '{T}: You gain 3 life.', '{T}: You gain 3 life.']);
    t.activate(0, 'Test Mimic', nth(t, 'Test Mimic', 'counter'));
    expect([countersOf(t, 'Test Mimic'), countersOf(t, 'Test Grower')]).toEqual([1, 0]);
    const murder = readCard('Test Murder', 'Sorcery', '{B}', 'Destroy target creature.');
    const u = playTable({ hands: [[murder], []], battlefield: [[mimic, grower], []] });
    u.cast(0, 'Test Murder', aimAt(['Test Grower']));
    expect(abilities(u, 'Test Mimic')).toEqual([]);
  });
  it('loses them with its ability, and takes nothing from what has lost its own', () => {
    const grower = being('Grower', '{1}: Put a +1/+1 counter on ~.');
    const blank = readCard('Test Blank', 'Enchantment — Aura', '{U}', 'Enchant creature\nEnchanted creature loses all abilities.');
    for (const on of ['Test Mimic', 'Test Grower']) {
      const t = playTable({ battlefield: [[mimic, grower, placed(blank, { attachedTo: on })], []] });
      expect(abilities(t, 'Test Mimic')).toEqual([]);
    }
  });
  it('of cards it exiled, lands among them', () => {
    const forge = readCard('Test Forge', 'Artifact', '{1}', 'When ~ enters, if you cast it, exile target artifact or land.\n~ has all activated abilities of the exiled card.');
    const t = playTable({ hands: [[forge], []], battlefield: [[], [basic('Forest')]] });
    t.cast(0, 'Test Forge', aimAt(['Forest']));
    expect([t.sc.find('Forest').zone, abilities(t, 'Test Forge')]).toEqual(['exile', ['{T}: Add {G}.']]);
  });
});

describe('the top card of a library', () => {
  it('lends its abilities and sizes only while it is there', () => {
    const scout = being('Scout', 'Play with the top card of your library revealed.\nAs long as the top card of your library is a Beast card, ~ has all activated abilities of that card.');
    const night = being('Night', 'As long as the top card of your library is black, ~ and other Beasts you control get +2/+1 and have flying.');
    const top = being('Top', '{1}: You gain 4 life.', '1/1', 'Beast', '{B}');
    const drawn = readCard('Test Study', 'Sorcery', '{U}', 'Draw a card.');
    const t = playTable({ hands: [[drawn], []], battlefield: [[scout, night], []], libraries: [[top, ...papers(3)], papers(3)] });
    const seen = () => { const c = chars(t.sc.state, t.sc.lib, t.sc.id('Test Scout')); return [c.power, c.toughness, c.keywords.includes('flying'), abilities(t, 'Test Scout').length]; };
    expect(seen()).toEqual([4, 3, true, 1]);
    t.activate(0, 'Test Scout', nth(t, 'Test Scout', 'gain 4'));
    expect(t.life(0)).toBe(44);
    t.cast(0, 'Test Study');
    expect(seen()).toEqual([2, 2, false, 0]);
  });
});
