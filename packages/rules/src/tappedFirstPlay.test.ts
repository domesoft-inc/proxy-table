// "If it's the first time that creature has become tapped this turn" (CR 603.2h), "Lands you control enter untapped"
// (CR 614.1d, 616.1), "each tapped creature its controller controls" (CR 608.2h), "named ~" (CR 201.2).
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { aimAt, playTable, readCard, readings, written } from './testing/play.js';
import { basic, creature } from './testing/scenario.js';

const deck = Array.from({ length: 12 }, () => basic('Forest'));
const tapper = readCard('Test Rope', 'Instant', '{W}', 'Tap target creature.');
const ant = creature('Test Ant', '{G}', 1, 1);
const cow = creature('Test Cow', '{1}{G}', 3, 3);

describe('the first time it has become tapped this turn', () => {
  const captain = readCard('Test Captain', 'Creature — Human', '{2}{W}', "Whenever a creature you control becomes tapped during your turn, if it's the first time that creature has become tapped this turn, untap it.", '2/2');
  it('untaps each creature once', () => {
    const t = playTable({ battlefield: [[captain, ant, cow], []], hands: [[tapper, tapper, tapper], []], libraries: [deck, deck] });
    const tap = (name: string): boolean => { const [r] = t.sc.state.zones.hand[0] ?? []; t.d.act(0, { t: 'cast', obj: r as string, face: 'front' }); t.settle(aimAt([name])); return t.sc.find(name).status.tapped; };
    expect([tap('Test Ant'), tap('Test Ant'), tap('Test Cow')]).toStrictEqual([false, true, false]);
  });
  it('is not read of another event', () => {
    expect(readings(written('Test Odd', 'Creature — Cat', '{W}', "Whenever a creature you control attacks, if it's the first time that creature has become tapped this turn, untap it.", { pt: '1/1' }))).not.toContain('understood');
  });
});

describe('"Lands you control enter untapped"', () => {
  const scout = readCard('Test Scout', 'Creature — Insect', '{G}', 'Lands you control enter untapped.', '1/1');
  const bog = readCard('Test Bog', 'Land', '', '~ enters tapped.\n{T}: Add {B}.');
  const growth = readCard('Test Growth', 'Sorcery', '{G}', 'Search your library for a basic land card, put it onto the battlefield tapped, then shuffle.');
  const play = (mine: boolean) => {
    const t = playTable({ battlefield: mine ? [[scout], []] : [[], [scout]], hands: [[bog, growth], []], libraries: [[basic('Island')], deck] });
    t.d.act(0, { t: 'playLand', obj: t.sc.id('Test Bog'), face: 'front' });
    t.settle();
    t.cast(0, 'Test Growth', (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.slice(0, 1) } : undefined));
    return [t.sc.find('Test Bog').status.tapped, t.sc.find('Island').status.tapped];
  };
  it('its own words and those of a spell give way; only for its controller', () => {
    expect([play(true), play(false)]).toStrictEqual([[false, false], [true, true]]);
  });
});

it('"for each tapped creature its controller controls": of the player whose creature is enchanted', () => {
  const stasis = readCard('Test Stasis', 'Enchantment — Aura', '{1}{U}', 'Enchant creature\nWhen ~ enters, remove enchanted creature from combat. Then draw a card for each tapped creature its controller controls.');
  const t = playTable({ battlefield: [[creature('Test Own', '{G}', 1, 1)], [ant, cow, creature('Test Bee', '{G}', 1, 1)]], hands: [[stasis], []], libraries: [deck, deck] });
  for (const n of ['Test Own', 'Test Ant', 'Test Cow']) t.sc.find(n).status.tapped = true;
  t.cast(0, 'Test Stasis', aimAt(['Test Cow']));
  expect(t.hand(0).length).toBe(2);
});

it('"each creature you control named ~": those with its name, and no others', () => {
  const clone = readCard('Test Double', 'Creature — Human', '{1}{W}', '{0}: Each creature you control named ~ gets +1/+0 until end of turn.', '1/1');
  const t = playTable({ battlefield: [[clone, clone, ant], [clone]], libraries: [deck, deck] });
  const there = t.sc.state.zones.battlefield;
  t.d.act(0, { t: 'activate', obj: there[0] as string, ability: 0 });
  t.settle();
  expect(there.map((id) => t.names([id])[0] + ' ' + chars(t.sc.state, t.sc.lib, id).power)).toStrictEqual(['Test Double 2', 'Test Double 2', 'Test Ant 1', 'Test Double 1']);
});
