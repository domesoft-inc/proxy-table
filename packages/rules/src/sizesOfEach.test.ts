// Sizes worked out for each permanent by itself (its counters, colors, others with its name), and of the opponents:
// the highest life, what they own in exile or hold, what the player being attacked controls (CR 613.4, 508.5).
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { compileText } from './text/compile.js';
import { explainAbility } from './text/explain.js';
import { basic, placed } from './testing/scenario.js';
import { aimAt, fight, playTable, readCard } from './testing/play.js';
import type { PlayTable } from './testing/play.js';

const said = (text: string): string[] => (readCard('Test Card', 'Creature — Beast', '{1}', text, '2/2').extra ?? []).map((a) => (a.conf === 'understood' ? explainAbility(a) : a.conf));
const being = (name: string, text = '', pt = '1/1', cost = '{1}') => readCard('Test ' + name, 'Creature — Beast', cost, text, pt);
const rule = (text: string) => readCard('Test Rule', 'Enchantment', '{1}', text);
const sizeOf = (t: PlayTable, id: string): string => { const c = chars(t.sc.state, t.sc.lib, id); return c.power + '/' + c.toughness; };
const size = (t: PlayTable, name: string): string => sizeOf(t, t.sc.id(name));

it.each([
  ["Creatures you don't control get -1/-1 for each slime counter on them.", 'Each creature an opponent controls gets -X/-X, where X is the number of slime counters on it.'],
  ['Each other multicolored creature you control gets +1/+1 for each of its colors.', 'Each other multicolored creature you control gets +X/+X, where X is the number of its colors.'],
  ['Each nontoken creature you control gets +1/+1 for each other creature you control with the same name as that creature.', 'Each nontoken creature you control gets +X/+X, where X is the number of other creatures you control with the same name as it.'],
  ['Creatures you control have base power and toughness each equal to the number of creatures you control.', 'Creatures you control have base power and toughness each equal to the number of creatures you control.'],
  ["~'s power and toughness are each equal to half the highest life total among your opponents, rounded up.", "~'s power and toughness are each equal to half the highest life total among your opponents, rounded up."],
  ['~ gets +1/+1 for each card your opponents own in exile.', '~ gets +1/+1 for each card your opponents own in exile.'],
  ['As long as ~ is attacking, it gets +X/+0, where X is the number of lands defending player controls.', '~ gets +X/+0, where X is the number of lands defending player controls as long as ~ is attacking.'],
  ["Each creature you control but don't own gets +2/+2.", "Creatures you control but don't own get +2/+2."],
])('reads %s', (text, want) => expect(said(text)).toEqual([want]));

it.each([
  'Enchanted creature gets +X/+0, where X is the number of lands defending player controls.',
  'Creatures you control get +1/+1 for each land defending player controls.',
  '~ gets +1/+1 for each creature card your opponents own in exile.',
  "~'s power and toughness are each equal to the number of cards exiled with ~.",
  'Whenever ~ attacks, creatures you control get +1/+1 until end of turn for each of their colors.',
])('leaves %s', (text) => expect(compileText(text, { isSpell: false }).every((a) => a.conf === 'understood')).toBe(false));

describe('each its own', () => {
  it('counters of the kind it names, on each', () => {
    const t = playTable({ battlefield: [[rule("Creatures you don't control get -1/-1 for each slime counter on them.")],
      [placed(being('Ox', '', '5/5'), { counters: { slime: 2, '+1/+1': 1 } }), being('Elk', '', '3/3')]] });
    expect([size(t, 'Test Ox'), size(t, 'Test Elk')]).toEqual(['4/4', '3/3']);
  });
  it('colors as they are by then, not as printed', () => {
    const herald = being('Herald', 'Each other multicolored creature you control gets +1/+1 for each of its colors.', '2/2', '{G}{W}');
    const paint = rule('Creatures you control are blue in addition to their other colors.');
    const board = [herald, being('Pair', '', '1/1', '{R}{G}'), being('One', '', '1/1', '{R}')];
    const sizes = (more: ReturnType<typeof rule>[]) => { const t = playTable({ battlefield: [[...board, ...more], []] }); return ['Test Herald', 'Test Pair', 'Test One'].map((n) => size(t, n)); };
    expect(sizes([])).toEqual(['2/2', '3/3', '1/1']);
    expect(sizes([paint])).toEqual(['2/2', '4/4', '3/3']);
  });
  it('others with its name', () => {
    const t = playTable({ battlefield: [[rule('Each nontoken creature you control gets +1/+1 for each other creature you control with the same name as that creature.'), being('Twin'), being('Twin'), being('Twin'), being('Elk')], [being('Twin')]] });
    const all = t.sc.state.zones.battlefield.filter((id) => t.names([id])[0] !== 'Test Rule').map((id) => t.names([id])[0] + ' ' + sizeOf(t, id));
    expect(all).toEqual(['Test Twin 3/3', 'Test Twin 3/3', 'Test Twin 3/3', 'Test Elk 1/1', 'Test Twin 1/1']);
  });
  it('base sizes, with counters on top of them', () => {
    const t = playTable({ battlefield: [[rule('Creatures you control have base power and toughness each equal to the number of creatures you control.'), being('Elk'), placed(being('Ox'), { counters: { '+1/+1': 1 } }), being('Bear')], []] });
    expect([size(t, 'Test Elk'), size(t, 'Test Ox')]).toEqual(['3/3', '4/4']);
  });
});

describe('of the opponents', () => {
  it('half the highest life total, rounded up, whatever yours is', () => {
    const lord = being('Lord', "~'s power and toughness are each equal to half the highest life total among your opponents, rounded up.", '*/*');
    const t = playTable({ players: 3, battlefield: [[lord], [], []] });
    t.sc.state.players[0]!.life = 90; t.sc.state.players[1]!.life = 7; t.sc.state.players[2]!.life = 25;
    expect(size(t, 'Test Lord')).toBe('13/13');
  });
  it('what they own in exile, not what you own there', () => {
    const horror = being('Horror', '~ gets +1/+1 for each card your opponents own in exile.');
    const banish = (name: string) => readCard(name, 'Instant', '{W}', 'Exile target creature.');
    const t = playTable({ hands: [[banish('Test Banish'), banish('Test Expel')], []], battlefield: [[horror, being('Elk')], [being('Ox')]] });
    t.cast(0, 'Test Banish', aimAt(['Test Ox']));
    expect(size(t, 'Test Horror')).toBe('2/2');
    t.cast(0, 'Test Expel', aimAt(['Test Elk']));
    expect(size(t, 'Test Horror')).toBe('2/2');
  });
  it('the lands of the player it attacks', () => {
    const rider = being('Rider', 'As long as ~ is attacking, it gets +X/+0, where X is the number of lands defending player controls.', '1/4');
    const lands = ['One', 'Two', 'Three'].map((n) => basic('Plains', n));
    const t = playTable({ players: 3, battlefield: [[rider, basic('Forest')], lands, [basic('Island')]] });
    expect(size(t, 'Test Rider')).toBe('1/4');
    fight(t, [['Test Rider', 1]]);
    expect([t.life(1), t.life(2), size(t, 'Test Rider')]).toEqual([36, 40, '1/4']);
  });
});

it('what it exiled itself, and no more', () => {
  const hearse = readCard('Test Hearse', 'Creature — Beast', '{2}', "{T}: Exile up to two target cards from a single graveyard.\nTest Hearse's power and toughness are each equal to the number of cards exiled with it.", '*/*');
  const t = playTable({ battlefield: [[placed(hearse, { counters: { '+1/+1': 1 } })], []], graveyards: [[], [being('Ox'), being('Elk'), being('Bear')]] });
  expect(size(t, 'Test Hearse')).toBe('1/1');
  t.activate(0, 'Test Hearse', 0, aimAt(['Test Ox', 'Test Elk']));
  expect(size(t, 'Test Hearse')).toBe('3/3');
});
