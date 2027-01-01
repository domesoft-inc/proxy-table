// Keywords a permanent has because cards elsewhere have them, each with its own quality (CR 611.3a, 702.14a, 702.16a),
// and creature types said of cards that are not on the battlefield as well (CR 205.1b).
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { compileText } from './text/compile.js';
import { explainAbility } from './text/explain.js';
import { placed } from './testing/scenario.js';
import { aimAt, playTable, readCard } from './testing/play.js';
import type { PlayTable } from './testing/play.js';

const says = (text: string): string => compileText(text, { isSpell: false }).map((a) => (a.conf === 'understood' ? explainAbility(a) : a.conf)).join(' / ');
const being = (name: string, text = '', pt = '2/2', kind = 'Beast', cost = '{1}') => readCard('Test ' + name, 'Creature — ' + kind, cost, text, pt);
const keywords = (t: PlayTable, name: string): string[] => [...chars(t.sc.state, t.sc.lib, t.sc.id(name)).keywords].sort();

it.each([
  ['As long as a creature card with landwalk is in a graveyard, ~ has landwalk.', '~ has each kind of landwalk that a creature card in a graveyard has.'],
  ['As long as an exiled creature card with a blood counter on it has reach, ~ has reach.', '~ has reach if an exiled creature card with a blood counter on it has it.'],
  ["Other creatures you control are Assassins in addition to their other types. The same is true for creature spells you control and creature cards you own that aren't on the battlefield.",
    'Other creatures you control are Assassins in addition to their other types, and so are your creature spells and cards in other zones.'],
])('reads %s', (text, said) => expect(says(text)).toBe(said));

it.each([
  // Two different keywords; a permanent, which other effects may change; creatures that are not yours.
  'As long as a card exiled with ~ has protection, equipped creature has reach.',
  'As long as an artifact has protection, ~ has protection.',
  "Creatures your opponents control are Assassins in addition to their other types. The same is true for creature spells you control and creature cards you own that aren't on the battlefield.",
])('leaves %s', (text) => expect(compileText(text, { isSpell: false }).every((a) => a.conf === 'understood')).toBe(false));

describe('keywords of cards elsewhere', () => {
  const red = readCard('Test Zap', 'Instant', '{R}', '~ deals 2 damage to target creature.');
  const eat = readCard('Test Banish', 'Instant', '{W}', 'Exile target card from a graveyard.');
  it('of any graveyard, each protection with its colour, and no longer once the card is gone', () => {
    const wanderer = being('Wanderer', 'As long as a creature card with flying is in a graveyard, ~ has flying. The same is true for fear, landwalk, protection, and trample.');
    const t = playTable({
      hands: [[eat], [red]], battlefield: [[wanderer], []],
      graveyards: [[being('Saint', 'Flying, protection from red')], [being('Diver', 'Islandwalk'), readCard('Test Wing', 'Artifact', '{1}', 'Trample')]],
    });
    expect(keywords(t, 'Test Wanderer')).toEqual(['flying', 'islandwalk', 'protection']);
    t.d.pass(0);
    expect(() => t.cast(1, 'Test Zap', aimAt(['Test Wanderer']))).toThrow();
    const u = playTable({ hands: [[eat], []], battlefield: [[wanderer], []], graveyards: [[being('Saint', 'Flying, protection from red')], []] });
    u.cast(0, 'Test Banish', aimAt(['Test Saint']));
    expect(keywords(u, 'Test Wanderer')).toEqual([]);
  });
  it('of the cards an Equipment exiled, given to the creature that holds it', () => {
    const virtue = readCard('Test Virtue', 'Artifact — Equipment', '{1}', 'Whenever equipped creature dies, exile it.\nAs long as a card exiled with ~ has flying, equipped creature has flying. The same is true for haste, and protection.\nEquip {1}');
    const kill = readCard('Test Murder', 'Sorcery', '{B}', 'Destroy target creature.');
    const t = playTable({ hands: [[kill], []], battlefield: [[being('Bird', 'Flying, vigilance'), being('Ox'), placed(virtue, { attachedTo: 'Test Bird' })], []] });
    t.cast(0, 'Test Murder', aimAt(['Test Bird']));
    expect(t.sc.find('Test Bird').zone).toBe('exile');
    t.activate(0, 'Test Virtue', chars(t.sc.state, t.sc.lib, t.sc.id('Test Virtue')).abilities.findIndex((a) => a.ir.kind === 'activated'), aimAt(['Test Ox']));
    expect(keywords(t, 'Test Ox')).toEqual(['flying']);
  });
});

it('creature cards and spells are of the type too, and the cards that ask find them', () => {
  const magister = being('Magister', "Other creatures you control are Assassins in addition to their other types. The same is true for creature spells you control and creature cards you own that aren't on the battlefield.\nWhenever you cast an Assassin spell, you gain 2 life.", '2/2', 'Human');
  const t = playTable({ hands: [[being('Ox')], [being('Yak')]], battlefield: [[magister, being('Cat')], [being('Dog')]] });
  const kinds = (name: string): boolean => chars(t.sc.state, t.sc.lib, t.sc.id(name)).subtypes.includes('Assassin');
  expect(['Test Magister', 'Test Cat', 'Test Ox', 'Test Yak', 'Test Dog'].map(kinds)).toEqual([false, true, true, false, false]);
  t.cast(0, 'Test Ox');
  expect(t.life(0)).toBe(42);
});
