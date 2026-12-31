// Keyword actions said as instructions, played (text/grammar/keywordDeeds.ts): bolster (CR 701.39),
// manifest dread (CR 701.62) and suspect (CR 701.60, suspect.ts).
import { describe, expect, it } from 'vitest';
import { hasKeyword } from './state.js';
import { chars } from './characteristics.js';
import { aimAt, countersOf, fight, pick, playTable, readCard, readings, written, type PlayTable } from './testing/play.js';
import { explainAbility } from './text/explain.js';
import { basic } from './testing/scenario.js';

const lib = Array.from({ length: 12 }, () => basic('Forest'));
const man = (name: string, pt: string): ReturnType<typeof readCard> => readCard(name, 'Creature — Human', '{1}', '', pt);
const spell = (text: string, name = 'Test Deed'): ReturnType<typeof readCard> => readCard(name, 'Instant', '{1}', text);
const look = (t: PlayTable, name: string): ReturnType<typeof chars> => chars(t.sc.state, t.sc.lib, t.sc.id(name));

describe('near misses stay by hand', () => {
  it.each([
    'When ~ enters, target opponent manifests dread.', 'When ~ enters, suspect target player.', "When ~ enters, suspect target creature card in your graveyard.",
    'When ~ enters, bolster.', 'Whenever you manifest dread, draw a card.', "Enchanted creature can't become suspected.",
  ])('%s', (text) => {
    expect(readings(written('Test Card', 'Creature — Elf', '{1}', text, { pt: '1/1' }))).not.toContain('understood');
  });
});

describe('bolster (CR 701.39a)', () => {
  it('goes on the creature of yours with the least toughness; one of theirs does not count', () => {
    const t = playTable({ hands: [[spell('Bolster 2.')], []], battlefield: [[man('Test Oak', '1/4'), man('Test Reed', '3/2')], [man('Test Weed', '1/1')]] });
    t.cast(0, 'Test Deed');
    expect([countersOf(t, 'Test Oak'), countersOf(t, 'Test Reed'), countersOf(t, 'Test Weed')]).toStrictEqual([0, 2, 0]);
  });
  it('tied for it: the player says which, and only among those', () => {
    const t = playTable({ hands: [[spell('Bolster 1.')], []], battlefield: [[man('Test Oak', '1/4'), man('Test Reed', '3/2'), man('Test Rush', '1/2')], []] });
    let from: string[] = [];
    t.cast(0, 'Test Deed', (p, x) => { if (p.body.k === 'chooseObjects') from = t.names(p.body.from); return pick('Test Rush')(p, x); });
    expect([from.sort(), countersOf(t, 'Test Rush')]).toStrictEqual([['Test Reed', 'Test Rush'], 1]);
  });
});

describe('manifest dread (CR 701.62a)', () => {
  it('one of the top two face down, the other into the graveyard; what follows is about the first', () => {
    const t = playTable({ libraries: [[man('Test First', '4/4'), man('Test Second', '5/5'), ...lib], lib], hands: [[spell('Manifest dread, then put two +1/+1 counters and a trample counter on that creature.')], []] });
    let asked = false;
    t.cast(0, 'Test Deed', (p, x) => { if (p.body.k !== 'chooseObjects') return undefined; asked = true; expect([p.seat, p.private]).toStrictEqual([0, true]); return pick('Test Second')(p, x); });
    expect(asked).toBe(true);
    const down = t.sc.state.zones.battlefield.map((id) => t.sc.state.objects[id]!).filter((o) => o.status.faceDown);
    expect(down.map((o) => [o.counters['+1/+1'], o.counters.trample, chars(t.sc.state, t.sc.lib, o.id).power])).toStrictEqual([[2, 1, 4]]);
    expect(t.names(t.sc.state.zones.graveyard[0]!)).toContain('Test First');
  });
  it('with one card left that one, with none nothing', () => {
    const t = playTable({ libraries: [[man('Test First', '4/4')], lib], hands: [[spell('Manifest dread.'), spell('Manifest dread.', 'Test Again')], []] });
    t.cast(0, 'Test Deed');
    t.cast(0, 'Test Again');
    expect(t.sc.state.zones.battlefield).toHaveLength(1);
  });
});

describe('suspected (CR 701.60c)', () => {
  const table = (): PlayTable => playTable({
    hands: [[spell('Suspect target creature.'), spell('All suspected creatures are no longer suspected.', 'Test Pardon'), spell('Destroy target suspected creature.', 'Test Arrest'), spell('Target creature loses all abilities until end of turn.', 'Test Hush')], []],
    battlefield: [[man('Test Crook', '2/2')], [man('Test Guard', '2/2'), man('Test Saint', '2/2')]],
  });
  it('has menace and cannot block, until it is suspected no longer', () => {
    const t = table();
    t.cast(0, 'Test Deed', aimAt(['Test Guard']));
    expect(hasKeyword(look(t, 'Test Guard'), 'menace')).toBe(true);
    t.cast(0, 'Test Pardon');
    expect(look(t, 'Test Guard').abilities).toHaveLength(0);
  });
  it('refused as a blocker; not suspected it could block', () => {
    expect(() => fight(table(), [['Test Crook', 1]], [['Test Guard', 'Test Crook']])).not.toThrow();
    const t = table();
    t.cast(0, 'Test Deed', aimAt(['Test Guard']));
    expect(() => fight(t, [['Test Crook', 1]], [['Test Guard', 'Test Crook']])).toThrow();
  });
  it('a later loss of all abilities takes them away, and it is still suspected', () => {
    const t = table();
    t.cast(0, 'Test Deed', aimAt(['Test Guard']));
    t.cast(0, 'Test Hush', aimAt(['Test Guard']));
    expect(look(t, 'Test Guard').abilities).toHaveLength(0);
    t.cast(0, 'Test Arrest', aimAt(['Test Guard']));
    expect(t.sc.find('Test Guard').zone).toBe('graveyard');
  });
});

it.each([
  ["Whenever ~ attacks, if it's not suspected, you may suspect it.", "Whenever ~ attacks, if it's not suspected, you may suspect it."],
  ["Whenever ~ attacks, destroy target creature if it's white or blue.", "Whenever ~ attacks, choose target creature. If it's white or blue, destroy it."],
])('says so: %s', (text, words) => {
  expect(explainAbility(readCard('Test Card', 'Creature — Elf', '{1}', text, '1/1').extra[0]!)).toBe(words);
});
