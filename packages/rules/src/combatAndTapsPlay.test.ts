// Played: a creature that assigns no combat damage (CR 510.1), power doubled (CR 701.10b), mana added
// for whoever taps a land (CR 605.1b), one card of either description found (CR 701.23a), and an "if"
// behind the instruction that asks about its target (CR 608.2c).
import { describe, expect, it } from 'vitest';
import { aimAt, fight, pick, playTable, read, readCard, readings, written, type Chooser } from './testing/play.js';
import { basic, placed } from './testing/scenario.js';

const yes: Chooser = (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined);
const man = (name: string, pt: string, text = ''): ReturnType<typeof readCard> => readCard(name, 'Creature — Human', '{1}', text, pt);
const seat = (text: string): ReturnType<typeof readCard> => readCard('Test Seat', 'Enchantment', '{1}', text);

describe('near misses stay by hand', () => {
  it.each([
    'Whenever ~ attacks, it assigns no damage this turn.', 'Whenever ~ attacks, target player assigns no combat damage this turn.',
    'Whenever a player taps a creature for mana, that player adds {G}.', 'Whenever a player taps a land for mana, that player adds one mana of any type.',
    "Whenever ~ attacks, double its power until your next turn's end.",
    'When ~ enters, search your library for a basic land card or an artifact creature card, reveal it, put it into your hand, then shuffle.',
    "Whenever ~ attacks, up to two target creatures get +1/+0 until end of turn if it's red.",
  ])('%s', (text) => {
    expect(readings(written('Test Card', 'Creature — Elf', '{1}', text, { pt: '1/1' }))).not.toContain('understood');
  });
});

describe('no combat damage', () => {
  it('unblocked it deals none and the other thing happens; blocked it deals its damage as ever', () => {
    const sneak = man('Test Sneak', '3/3', "Whenever ~ attacks and isn't blocked, it assigns no combat damage this turn and defending player loses 5 life.");
    const free = playTable({ battlefield: [[sneak, man('Test Ally', '1/1')], [man('Test Wall', '0/3')]] });
    fight(free, [['Test Sneak', 1], ['Test Ally', 1]]);
    expect(free.life(1)).toBe(34);
    const met = playTable({ battlefield: [[sneak], [man('Test Wall', '0/3')]] });
    fight(met, [['Test Sneak', 1]], [['Test Wall', 'Test Sneak']]);
    expect([met.life(1), met.sc.find('Test Wall').zone]).toStrictEqual([40, 'graveyard']);
  });
});

it('power doubled is what it is as this is carried out, toughness left alone', () => {
  const t = playTable({ battlefield: [[man('Test Rager', '3/2', 'Whenever ~ attacks, double its power until end of turn.')], []] });
  fight(t, [['Test Rager', 1]]);
  expect(t.life(1)).toBe(34);
});

describe('a land tapped for mana by any player', () => {
  const tap = (t: ReturnType<typeof playTable>, s: 0 | 1, name: string): number => { t.d.act(s, { t: 'manaAbility', obj: t.sc.id(name), ability: 0, choice: null }); return t.sc.state.players[s]!.pool.length; };
  it('adds for the one who taps it, and only for lands of the kind named', () => {
    const t = playTable({ pools: ['', ''], battlefield: [[basic('Forest'), basic('Swamp')], [seat('Whenever a player taps a Swamp for mana, that player adds an additional {B}.')]] });
    expect([tap(t, 0, 'Forest'), tap(t, 0, 'Swamp')]).toStrictEqual([1, 3]);
    const all = playTable({ pools: ['', ''], battlefield: [[basic('Forest')], [seat('Whenever a player taps a land for mana, that player adds one mana of any type that land produced.')]] });
    tap(all, 0, 'Forest');
    expect(all.sc.state.players.map((p) => p.pool.map((u) => u.type).join(''))).toStrictEqual(['GG', '']);
  });
});

it('a basic land card or a Gate card: either, and no other land', () => {
  const gate = readCard('Test Gate', 'Land — Gate', '', '{T}: Add {C}.');
  const other = readCard('Test Cave', 'Land — Cave', '', '{T}: Add {C}.');
  const t = playTable({ libraries: [[gate, other, basic('Forest'), man('Test Man', '1/1')], []], hands: [[readCard('Test Path', 'Sorcery', '{G}', 'Search your library for a basic land card or a Gate card, reveal it, put it into your hand, then shuffle.')], []] });
  let from: string[] = [];
  t.cast(0, 'Test Path', (p, x) => { if (p.body.k !== 'chooseObjects') return undefined; from = t.names(p.body.from); return pick('Test Gate')(p, x); });
  expect([from.sort(), t.sc.find('Test Gate').zone]).toStrictEqual([['Forest', 'Test Gate'], 'hand']);
});

it('"you may destroy target creature if it\'s tapped" of an event about something else: the target is asked about', () => {
  const t = playTable({ hands: [[man('Test One', '1/1'), man('Test Two', '1/1')], []], battlefield: [[seat("Whenever you cast a creature spell, you may destroy target creature if it's tapped.")], [man('Test Up', '1/1'), placed(man('Test Down', '1/1'), { tapped: true })]] });
  t.cast(0, 'Test One', (p, x) => aimAt(['Test Up'])(p, x) ?? yes(p, x));
  t.cast(0, 'Test Two', (p, x) => aimAt(['Test Down'])(p, x) ?? yes(p, x));
  expect([t.sc.find('Test Up').zone, t.sc.find('Test Down').zone]).toStrictEqual(['battlefield', 'graveyard']);
});

it('exiled and returned turned over; with the card already gone nothing comes back, least of all the creature that died (CR 400.7)', () => {
  const healer = read(written('Test Healer', 'Creature — Human', '{1}', "Whenever another creature you control dies, exile ~, then return her to the battlefield transformed under her owner's control.", { pt: '2/2', back: man('Test Risen', '4/4') }));
  const t = playTable({ hands: [[readCard('Test Doom', 'Instant', '{B}', 'Destroy all creatures.'), readCard('Test Kill', 'Instant', '{B}', 'Destroy target creature.')], []], battlefield: [[healer, man('Test Ally', '1/1')], []] });
  t.cast(0, 'Test Kill', aimAt(['Test Ally']));
  expect(t.names(t.sc.state.zones.battlefield)).toStrictEqual(['Test Risen']);
  const u = playTable({ hands: [[readCard('Test Doom', 'Instant', '{B}', 'Destroy all creatures.')], []], battlefield: [[healer, man('Test Ally', '1/1')], []] });
  u.cast(0, 'Test Doom');
  expect(u.sc.state.zones.battlefield).toHaveLength(0);
});
