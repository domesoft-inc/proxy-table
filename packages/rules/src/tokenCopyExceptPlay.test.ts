// Tokens that are copies, with exceptions (CR 707.9), of several things at once, and of what a cost
// took (CR 608.2h), played through the engine.
import { describe, expect, it } from 'vitest';
import { isAutomatic } from './effects/automatic.js';
import { chars } from './characteristics.js';
import { aimAt, both, pick, playTable, readCard, written, type PlayTable } from './testing/play.js';
import { basic, creature, placed } from './testing/scenario.js';

/** The tokens on the battlefield as they are: name, size, colours, types. */
const tokens = (t: PlayTable) => t.sc.state.zones.battlefield.filter((id) => t.sc.state.objects[id]?.kind === 'token').map((id) => chars(t.sc.state, t.sc.lib, id));
const looks = (t: PlayTable): string[] => tokens(t).map((d) => [d.name, d.power + '/' + d.toughness, d.colors.join(''), [...d.supertypes, ...d.types, ...d.subtypes].join(' '), d.keywords.join(' ')].join('|')).sort();
const reads = (type: string, text: string): boolean => { const a = written('Test Words', type, '{1}', text).extra; return a.length > 0 && a.every(isAutomatic); };
const ox = readCard('Test Ox', 'Legendary Creature — Ox', '{G}', 'Trample', '4/4');
const elk = readCard('Test Elk', 'Creature — Elk', '{1}{W}', 'Vigilance', '2/3');

describe('exceptions of a token copy (CR 707.9)', () => {
  it('a size, and a colour and type besides its own', () => {
    const t = playTable({ battlefield: [[placed(readCard('Test Pump', 'Artifact', '{1}', "{0}: Create a token that's a copy of another target creature you control, except it's a 1/1 red Balloon creature in addition to its other colors and types and it has flying and haste."), {}), placed(elk, {})], []] });
    t.activate(0, 'Test Pump', 0, aimAt(['Test Elk']));
    const [made] = tokens(t);
    expect([made?.power, made?.toughness, [...made?.colors ?? []].sort(), made?.subtypes, [...made?.keywords ?? []].sort()]).toStrictEqual([1, 1, ['R', 'W'], ['Elk', 'Balloon'], ['flying', 'haste', 'vigilance']]);
  });
  it('without "colors", the colour said is the only one', () => {
    const t = playTable({ hands: [[readCard('Test Mold', 'Sorcery', '{1}', "Create a token that's a copy of target creature, except it's a 3/3 black Zombie creature in addition to its other types.")], []], battlefield: [[placed(elk, {})], []] });
    t.cast(0, 'Test Mold', aimAt(['Test Elk']));
    expect(looks(t)).toStrictEqual(['Test Elk|3/3|B|creature Elk Zombie|vigilance']);
  });
  it('legendary; and several tokens that are creatures besides', () => {
    const t = playTable({ hands: [[readCard('Test Seal', 'Sorcery', '{1}', "Create a token that's a copy of target creature, except it's legendary."), readCard('Test Wake', 'Sorcery', '{1}', "Choose target land. Create three tokens that are copies of it, except they're 3/3 creatures in addition to their other types and they have vigilance.")], []],
      battlefield: [[placed(elk, {}), placed(basic('Forest', 'Test Grove'), {})], []] });
    t.cast(0, 'Test Seal', aimAt(['Test Elk']));
    expect(looks(t)).toStrictEqual(['Test Elk|2/3|W|legendary creature Elk|vigilance']);
    t.cast(0, 'Test Wake', aimAt(['Test Grove']));
    expect(tokens(t).filter((d) => d.name === 'Test Grove').map((d) => [d.power, d.types.includes('land'), d.types.includes('creature')])).toStrictEqual([[3, true, true], [3, true, true], [3, true, true]]);
  });
  it('a copy of the creature of an event, not legendary', () => {
    const t = playTable({ hands: [[readCard('Test Zap', 'Instant', '{R}', 'Destroy target creature.')], []],
      battlefield: [[placed(readCard('Test Host', 'Creature — Human', '{1}', "Whenever another legendary creature you control dies, create a token that's a copy of that creature, except it's not legendary and it's a 2/2 black Zombie in addition to its other colors and types.", '1/1'), {}), placed(ox, {})], []] });
    t.cast(0, 'Test Zap', aimAt(['Test Ox']));
    expect(looks(t)).toStrictEqual(['Test Ox|2/2|GB|creature Ox Zombie|trample']);
  });
  it('is not read where a word of the exception is not', () => {
    for (const s of ["except it's a shiny 1/1", "except it's 1/1 in addition to its other colors and types", "except it's named Bob and loses all abilities", "except it's legendary on Tuesdays"]) {
      expect(reads('Instant', "Create a token that's a copy of target creature, " + s + '.')).toBe(false);
    }
  });
});

describe('one copy of each', () => {
  it('of the creatures you control, with an exception', () => {
    const t = playTable({ hands: [[readCard('Test Crowd', 'Sorcery', '{1}', "For each nontoken creature you control, create a token that's a copy of that creature, except it isn't legendary.")], []], battlefield: [[placed(ox, {}), placed(elk, {})], [placed(creature('Test Yak', '{1}', 5, 5), {})]] });
    t.cast(0, 'Test Crowd');
    expect(looks(t)).toStrictEqual(['Test Elk|2/3|W|creature Elk|vigilance', 'Test Ox|4/4|G|creature Ox|trample']);
  });
  it('of the creatures target player controls', () => {
    const t = playTable({ hands: [[readCard('Test Mob', 'Sorcery', '{1}', "For each creature target player controls, create a token that's a copy of that creature.")], []], battlefield: [[placed(elk, {})], [placed(creature('Test Yak', '{1}', 5, 5), {}), placed(creature('Test Emu', '{1}', 1, 5), {})]] });
    t.cast(0, 'Test Mob', aimAt([1]));
    expect(tokens(t).map((d) => [d.name, d.controller]).sort()).toStrictEqual([['Test Emu', 0], ['Test Yak', 0]]);
  });
  it('of the cards exiled this way, and none where none was', () => {
    const raise = readCard('Test Raise', 'Sorcery', '{1}', "Exile up to two target creature cards from your graveyard. For each card exiled this way, create a token that's a copy of that card, except it's a 4/4 black Zombie.");
    const t = playTable({ hands: [[raise], []], graveyards: [[elk, ox], []], battlefield: [[], []] });
    t.cast(0, 'Test Raise', aimAt(['Test Elk', 'Test Ox']));
    expect(looks(t)).toStrictEqual(['Test Elk|4/4|B|creature Zombie|vigilance', 'Test Ox|4/4|B|legendary creature Zombie|trample']);
    const none = playTable({ hands: [[raise], []], graveyards: [[elk], []] });
    none.cast(0, 'Test Raise', aimAt([]));
    expect(tokens(none)).toStrictEqual([]);
  });
  it('X of each of X targets', () => {
    const t = playTable({ hands: [[readCard('Test Many', 'Sorcery', '{X}{G}', 'For each of X target permanents, create X tokens that are copies of that permanent.')], []], battlefield: [[placed(elk, {})], [placed(creature('Test Yak', '{1}', 5, 5), {})]] });
    t.cast(0, 'Test Many', both((p) => (p.body.k === 'x' ? { k: 'x', x: 2 } : undefined), aimAt(['Test Elk', 'Test Yak'])));
    expect(tokens(t).map((d) => d.name).sort()).toStrictEqual(['Test Elk', 'Test Elk', 'Test Yak', 'Test Yak']);
  });
});

describe('a copy of what the cost took (CR 608.2h)', () => {
  it('the sacrificed creature, as it last was on the battlefield', () => {
    const altar = readCard('Test Altar', 'Artifact', '{1}', '{0}, Sacrifice another Elk: Create two tokens that are copies of the sacrificed creature.');
    const t = playTable({ battlefield: [[placed(altar, {}), placed(elk, {})], []] });
    t.activate(0, 'Test Altar', 0, pick('Test Elk'));
    expect(looks(t)).toStrictEqual(['Test Elk|2/3|W|creature Elk|vigilance', 'Test Elk|2/3|W|creature Elk|vigilance']);
    // A token that is given up is nothing any more, and is copied all the same.
    t.activate(0, 'Test Altar', 0);
    expect(looks(t)).toHaveLength(3);
  });
  it('the exiled card, and an ability it counts by', () => {
    const jar = readCard('Test Jar', 'Artifact', '{1}', '{0}, Exile a creature card from your graveyard: Create a token that\'s a copy of the exiled card, except it\'s a 0/0 Construct artifact in addition to its other types and it has "This token gets +1/+1 for each Construct you control." It gains haste until end of turn.');
    const t = playTable({ battlefield: [[placed(jar, {})], []], graveyards: [[elk, ox], []] });
    t.activate(0, 'Test Jar', 0, pick('Test Elk'));
    expect(looks(t)).toStrictEqual(['Test Elk|1/1|W|creature artifact Elk Construct|vigilance haste']);
    expect(t.sc.find('Test Ox').zone).toBe('graveyard');
  });
  it('two things sacrificed leave open which is meant: by hand', () => {
    expect(reads('Artifact', "{T}, Sacrifice a creature and a land: Create a token that's a copy of the sacrificed creature.")).toBe(false);
    expect(reads('Artifact', "{T}: Create a token that's a copy of the sacrificed creature.")).toBe(false);
    expect(reads('Artifact', "{T}: Create a token that's a copy of the exiled card.")).toBe(false);
  });
});
