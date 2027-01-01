// What a condition or an amount asks of the game (text/grammar/conditionFacts.ts, kinds.ts), read and
// played with invented cards: kinds of cards in a graveyard, devotion to two colours, basic land types,
// a party, a crime, damage dealt, and "it's attacking" (CR 205.2a, 700.5a, 700.8, 700.13, 611.3a).
import { describe, expect, it } from 'vitest';
import { isAutomatic } from './effects.js';
import { chars } from './characteristics.js';
import { compileText } from './text/compile.js';
import { aimAt, blockChoices, countNamed, fight, playTable, readCard, type PlayTable } from './testing/play.js';
import { advance, mainOf } from './testing/advance.js';
import { basic } from './testing/scenario.js';

const auto = (text: string, isSpell = false): boolean => compileText(text, { isSpell }).every((a) => a.conf === 'understood' && isAutomatic(a));
const of = (t: PlayTable, name: string) => chars(t.sc.state, t.sc.lib, t.sc.id(name));
const pt = (t: PlayTable, name: string): (number | null)[] => [of(t, name).power, of(t, name).toughness];
const bear = readCard('Test Bear', 'Creature — Bear', '{1}{G}', '', '2/2');
const relic = readCard('Test Relic', 'Artifact', '{1}', '');
const golem = readCard('Test Golem', 'Artifact Creature — Golem', '{3}', '', '1/1');
const note = readCard('Test Note', 'Instant', '{U}', 'You gain 1 life.');
const rite = readCard('Test Rite', 'Sorcery', '{2}{B}', 'You gain 1 life.');
const library = [bear, bear, bear, bear];
const bolt = readCard('Test Bolt', 'Instant', '{R}', 'Test Bolt deals 3 damage to any target.');

describe('reading', () => {
  it.each([
    'As long as there are four or more card types among cards in your graveyard, ~ gets +1/+1.',
    '~ has flying as long as an instant card and a sorcery card are in your graveyard.',
    "~ has flying as long as there's a Lesson card in your graveyard.",
    '~ gets +1/+1 as long as no opponent controls a creature.',
    "~ gets +1/+1 as long as you've committed a crime this turn.",
    "~ has hexproof as long as it hasn't dealt damage yet.",
    "~ has first strike as long as it's attacking.",
    '~ has first strike during your turn.',
    'As long as you control another Elf, you may play an additional land on each of your turns.',
    "As long as your devotion to red and green is less than seven, ~ isn't a creature.",
    '~ gets +1/+1 for each basic land type among lands you control.',
    // "It" is each of those creatures (itselfStaticPlay.test.ts).
    "Each untapped creature you control gets +0/+2 as long as it's not attacking.",
  ])('is read: %s', (text) => expect(auto(text)).toBe(true));

  it.each([
    '~ gets +1/+1 as long as there are four or more card colors among cards in your graveyard.',
    '~ gets +1/+1 as long as an opponent has committed a crime this turn.',
    "~ has first strike as long as it's lonely.",
    '~ gets +1/+1 for each basic land type among cards in your graveyard.',
    '~ has first strike during your best turn.',
    // Of the spell on the stack, not of the permanent.
    'This spell has ripple 2 as long as there are four or more card types among cards in your graveyard.',
  ])('is left by hand: %s', (text) => expect(auto(text)).toBe(false));
});

describe('kinds of cards in the graveyard', () => {
  const hound = readCard('Test Hound', 'Creature — Dog', '{1}{B}', 'Delirium — This creature gets +2/+1 as long as there are four or more card types among cards in your graveyard.', '1/1');
  it('counts each card type once, and only yours', () => {
    const three = playTable({ battlefield: [[hound], []], graveyards: [[golem, golem, note], [rite]] });
    expect(pt(three, 'Test Hound')).toStrictEqual([1, 1]);
    const four = playTable({ battlefield: [[hound], []], graveyards: [[golem, note, rite], []] });
    expect(pt(four, 'Test Hound')).toStrictEqual([3, 2]);
  });
  it('counts different mana values', () => {
    const sage = readCard('Test Sage', 'Creature — Human', '{B}', 'As long as there are three or more mana values among cards in your graveyard, this creature gets +2/+2.', '1/1');
    expect(pt(playTable({ battlefield: [[sage], []], graveyards: [[golem, rite, note], []] }), 'Test Sage')).toStrictEqual([1, 1]);
    expect(pt(playTable({ battlefield: [[sage], []], graveyards: [[golem, note, bear], []] }), 'Test Sage')).toStrictEqual([3, 3]);
  });
});

describe('amounts by kind', () => {
  it('devotion to two colours counts a symbol of both once (CR 700.5a)', () => {
    const god = readCard('Test Idol', 'Enchantment Creature — God', '{R/G}{R}{G}', "As long as your devotion to red and green is less than four, Test Idol isn't a creature.", '5/5');
    const alone = playTable({ battlefield: [[god], []] });
    expect(of(alone, 'Test Idol').types).not.toContain('creature');
    expect(of(playTable({ battlefield: [[god, bear], []] }), 'Test Idol').types).toContain('creature');
  });
  it('basic land types: two of one land type are one', () => {
    const kavu = readCard('Test Kavu', 'Creature — Kavu', '{R}', 'Domain — This creature gets +1/+1 for each basic land type among lands you control.', '1/1');
    const t = playTable({ battlefield: [[kavu, basic('Forest'), basic('Forest', 'Test Wood'), basic('Island')], [basic('Swamp')]] });
    expect(pt(t, 'Test Kavu')).toStrictEqual([3, 3]);
  });
  it('a cost less by the party: a creature fills one place only (CR 700.8)', () => {
    const deed = readCard('Test Deed', 'Sorcery', '{4}{B}', 'This spell costs {1} less to cast for each creature in your party.\nYou gain 3 life.');
    const both = readCard('Test Both', 'Creature — Cleric Rogue', '{B}', '', '1/1');
    const cleric = readCard('Test Cleric', 'Creature — Cleric', '{W}', '', '1/1');
    const left = (field: typeof bear[]): number => {
      const t = playTable({ battlefield: [field, []], hands: [[deed], []], pools: ['BBBBB', ''] });
      t.cast(0, 'Test Deed');
      return (t.sc.state.players[0]?.pool ?? []).length;
    };
    expect(left([])).toBe(0);
    expect(left([cleric, both])).toBe(2);
    expect(left([cleric, { ...cleric, card: { ...cleric.card, name: 'Test Priest' } }, both])).toBe(2);
  });
});

describe('what happened', () => {
  const outlaw = readCard('Test Outlaw', 'Creature — Human Rogue', '{B}', "This creature gets +2/+0 as long as you've committed a crime this turn.", '1/1');
  it('a crime is aiming at an opponent or what is theirs, not at your own (CR 700.13)', () => {
    const t = playTable({ libraries: [library, library], battlefield: [[outlaw, golem], []], hands: [[bolt, { ...bolt, card: { ...bolt.card, name: 'Test Shock' } }], []] });
    t.cast(0, 'Test Shock', aimAt(['Test Golem']));
    expect(pt(t, 'Test Outlaw')).toStrictEqual([1, 1]);
    t.cast(0, 'Test Bolt', aimAt([1]));
    expect(pt(t, 'Test Outlaw')).toStrictEqual([3, 1]);
    advance(t, mainOf(1, t.sc.state.turn.number));
    expect(pt(t, 'Test Outlaw')).toStrictEqual([1, 1]);
  });
  it('"it hasn\'t dealt damage yet" ends with its first damage, for good; "it\'s attacking" with the combat', () => {
    const drake = readCard('Test Drake', 'Creature — Drake', '{U}', "This creature has hexproof as long as it hasn't dealt damage yet.\nThis creature has flying as long as it's attacking.", '2/2');
    const t = playTable({ libraries: [library, library], battlefield: [[drake], [bear]] });
    expect(of(t, 'Test Drake').keywords).toStrictEqual(['hexproof']);
    expect(blockChoices(t, [['Test Drake', 1]])).toStrictEqual({});
    fight(t, []);
    expect(t.life(1)).toBe(38);
    expect(of(t, 'Test Drake').keywords).toStrictEqual([]);
    advance(t, mainOf(1, t.sc.state.turn.number));
    expect(of(t, 'Test Drake').keywords).toStrictEqual([]);
  });
  it('"it" after a change of the enchanted creature is that creature, not the Aura', () => {
    const veil = compileText("Enchanted creature has shroud as long as it's untapped.", {})[0];
    expect(veil).toMatchObject({ conf: 'understood', cond: { c: 'is', what: { t: 'enchanted' }, filter: { tapped: false } } });
  });
  it('"during your turn" after the change', () => {
    const guard = readCard('Test Guard', 'Creature — Human', '{W}', 'This creature has first strike during your turn.', '1/1');
    const t = playTable({ libraries: [library, library], battlefield: [[guard], []] });
    expect(of(t, 'Test Guard').keywords).toStrictEqual(['firstStrike']);
    advance(t, mainOf(1, t.sc.state.turn.number));
    expect(of(t, 'Test Guard').keywords).toStrictEqual([]);
    expect(countNamed(t, 'Test Guard')).toBe(1);
  });
});
