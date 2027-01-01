// Amounts by speed, damage prevented by what is controlled, two legends of one name, a spell countered if it was kicked, whole
// graveyards returned (CR 404.2, 601.2f, 613.4c, 615.1, 702.33d, 702.179f, 704.5j).
import { expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { aimAt, countNamed, fight, pick, playedWhole, readCard } from './testing/play.js';
import { creature, placed } from './testing/scenario.js';

const ox = creature('Ox', '{0}', 2, 2);
const elk = creature('Elk', '{0}', 3, 3);

it('speed makes creatures larger and spells cheaper', () => {
  const driver = readCard('Driver', 'Creature — Human', '{0}', 'Other creatures you control get +X/+0, where X is your speed.\nNoncreature spells you cast cost {X} less to cast, where X is your speed.', '1/1');
  const song = readCard('Song', 'Sorcery', '{3}', 'You gain 1 life.');
  const t = playedWhole({ hands: [[song], []], battlefield: [[driver, ox], []], pools: ['C', ''] });
  (t.sc.state.players[0] as { speed?: number }).speed = 2;
  expect(chars(t.sc.state, t.sc.lib, t.sc.id('Ox')).power).toBe(4);
  t.cast(0, 'Song');
  expect(t.life(0)).toBe(41);
});

it('as much of the damage as there are creatures', () => {
  const shield = readCard('Targe', 'Artifact — Equipment', '{0}', 'If a source would deal damage to equipped creature, prevent X of that damage, where X is the number of creatures you control.\nEquip {0}');
  const t = playedWhole({ battlefield: [[placed(shield, { attachedTo: 'Ox' }), ox, creature('Boar', '{0}', 1, 1)], [creature('Giant', '{0}', 3, 4)]] });
  fight(t, [['Ox', 1]], [['Giant', 'Ox']]);
  // Two of the three are prevented.
  expect([countNamed(t, 'Ox'), t.sc.find('Ox').damage]).toEqual([1, 1]);
});

it('two of the name, not three', () => {
  const twin = readCard('Twin', 'Legendary Creature — Human', '{0}', 'If there are exactly two permanents named Twin on the battlefield, the "legend rule" doesn\'t apply to them.', '2/1');
  const clone = readCard('Mirror', 'Sorcery', '{0}', "Create a token that's a copy of target creature.");
  const t = playedWhole({ hands: [[clone], []], battlefield: [[twin], []] });
  t.cast(0, 'Mirror');
  expect(countNamed(t, 'Twin')).toBe(2);
  const three = playedWhole({ hands: [[clone], []], battlefield: [[twin, twin], []] });
  three.cast(0, 'Mirror');
  expect(countNamed(three, 'Twin')).toBe(1);
});

it('a creature of theirs they choose', () => {
  const dread = readCard('Dread', 'Sorcery', '{0}', 'Target opponent puts a creature card of their choice from their graveyard onto the battlefield under your control.');
  const t = playedWhole({ hands: [[dread], []], graveyards: [[], [ox, elk]] });
  t.cast(0, 'Dread', pick('Elk'));
  expect([t.sc.find('Elk').zone, t.sc.find('Elk').controller, t.sc.find('Ox').zone]).toEqual(['battlefield', 0, 'graveyard']);
  expect(t.asked.find((p) => p.body.k === 'chooseObjects')?.seat).toBe(1);
});

it('countered only if kicked', () => {
  const trick = readCard('Trick', 'Instant', '{0}', 'Counter target spell if it was kicked.');
  const gift = readCard('Gift', 'Sorcery', '{0}', 'Kicker {1}\nYou gain 3 life. If this spell was kicked, draw a card.');
  const play = (kick: boolean): number => {
    const t = playedWhole({ hands: [[gift], [trick]], libraries: [[ox], []] });
    t.put(0, 'Gift', (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: kick } : undefined));
    t.d.act(0, { t: 'pass' } as never);
    t.cast(1, 'Trick', aimAt(['Gift']));
    return t.life(0);
  };
  expect([play(false), play(true)]).toEqual([43, 40]);
});

it('every creature and every creature card go home, and the dead come back smaller', () => {
  const quake = readCard('Quake', 'Sorcery', '{0}', "Return all creatures on the battlefield and all creature cards in graveyards to their owners' hands.");
  const t = playedWhole({ hands: [[quake], []], battlefield: [[ox], []], graveyards: [[], [elk]] });
  t.cast(0, 'Quake');
  expect([t.names(t.hand(0)), t.names(t.hand(1))]).toEqual([['Ox'], ['Elk']]);
  const revival = readCard('Ash', 'Sorcery', '{0}', 'Each player returns each creature card from their graveyard to the battlefield with an additional -1/-1 counter on it.');
  const u = playedWhole({ hands: [[revival], []], graveyards: [[ox], [elk]] });
  u.cast(0, 'Ash');
  expect([u.sc.find('Ox').controller, u.sc.find('Elk').controller, u.sc.find('Elk').counters['-1/-1']]).toEqual([0, 1, 1]);
});

it('all go to who owns them', () => {
  const home = readCard('Home', 'Sorcery', '{0}', 'Each player gains control of all permanents they own.');
  const t = playedWhole({ hands: [[home], []], battlefield: [[placed(ox, { controller: 1 })], [placed(readCard('Relic', 'Artifact', '{0}', ''), { controller: 0 })]] });
  t.cast(0, 'Home');
  expect(['Ox', 'Relic'].map((n) => chars(t.sc.state, t.sc.lib, t.sc.id(n)).controller)).toEqual([0, 1]);
});
