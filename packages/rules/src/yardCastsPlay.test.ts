// Casting from a graveyard once each turn at a cost or with something said of the permanent, what is
// cast or entered from there, and mana and keywords a permanent adds, with invented cards.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { readManaAbility } from './mana.js';
import { advance, mainOf } from './testing/advance.js';
import { aimAt, both, countersOf, countNamed, fight, pick, playTable, readCard, readings, written, type PlayTable } from './testing/play.js';
import { basic } from './testing/scenario.js';

const C = 'Creature — Beast';
const beast = (name: string, text = '', pt = '2/2', type = C, cost = '{1}') => readCard(name, type, cost, text, pt);
const reading = (text: string, type = 'Creature — Test') => readings(written('Test Reader', type, '{1}', text, { pt: '1/1' }));
const zone = (t: PlayTable, name: string) => t.sc.find(name).zone;
const options = (t: PlayTable, name: string, ability = 0) => readManaAbility(t.sc.state, t.sc.lib, chars(t.sc.state, t.sc.lib, t.sc.id(name)), ability)?.options.map((o) => o.join(''));

describe('once during each of your turns, from your graveyard (CR 601.2a, 601.2f)', () => {
  it('an additional cost is paid, and the permission is used up for the turn', () => {
    const gate = readCard('Test Gate', 'Enchantment', '{1}', 'Once during each of your turns, you may cast a permanent spell from your graveyard by sacrificing a land in addition to paying its other costs.');
    const t = playTable({ battlefield: [[gate, basic('Forest', 'Test Grove'), basic('Forest', 'Test Wood')], []], graveyards: [[beast('Test Dead'), beast('Test Gone')], []] });
    t.cast(0, 'Test Dead', pick('Test Grove'));
    expect([zone(t, 'Test Dead'), zone(t, 'Test Grove'), zone(t, 'Test Wood')]).toStrictEqual(['battlefield', 'graveyard', 'battlefield']);
    expect(() => t.cast(0, 'Test Gone')).toThrow();
  });
  it('cannot be used when the cost cannot be paid', () => {
    const gate = readCard('Test Gate', 'Enchantment', '{1}', 'Once during each of your turns, you may cast a creature spell from your graveyard by exiling three other cards from your graveyard in addition to paying its other costs.');
    const yard = (n: number) => playTable({ battlefield: [[gate], []], graveyards: [[beast('Test Dead'), ...Array.from({ length: n }, (_x, i) => basic('Forest', 'Yard ' + i))], []] });
    expect(() => yard(2).cast(0, 'Test Dead')).toThrow();
    const t = yard(3);
    t.cast(0, 'Test Dead', pick('Yard 0', 'Yard 1', 'Yard 2'));
    expect([zone(t, 'Test Dead'), t.sc.state.zones.exile.length]).toStrictEqual(['battlefield', 3]);
  });
  it('what was cast this way enters tapped, and what was cast from the hand does not', () => {
    const shop = readCard('Test Shop', 'Enchantment', '{1}', 'Once during each of your turns, you may cast an artifact spell from your graveyard. If you cast a spell this way, that artifact enters tapped.');
    const t = playTable({ battlefield: [[shop], []], graveyards: [[readCard('Test Gear', 'Artifact', '{1}', '')], []], hands: [[readCard('Test Cog', 'Artifact', '{1}', '')], []] });
    t.cast(0, 'Test Gear'); t.cast(0, 'Test Cog');
    expect([t.sc.find('Test Gear').status.tapped, t.sc.find('Test Cog').status.tapped]).toStrictEqual([true, false]);
  });
  it('a cost read in part is not read at all', () => {
    expect(reading('Once during each of your turns, you may cast a creature spell from your graveyard by juggling in addition to paying its other costs.', 'Enchantment')).not.toStrictEqual(['understood']);
    expect(reading('Once during each of your turns, you may cast an artifact spell from your graveyard. If you cast a spell this way, that artifact enters dancing.', 'Enchantment')).not.toStrictEqual(['understood']);
  });
});

const lib = Array.from({ length: 4 }, () => basic('Forest'));
describe('from the top of the library with haste, and a card for another cost', () => {
  it('the creature cast this way has haste until end of turn', () => {
    const den = readCard('Test Den', 'Enchantment', '{1}', 'You may look at the top card of your library any time.\nYou may cast creature spells with power 4 or greater from the top of your library. If you cast a creature spell this way, it gains haste until end of turn.');
    const t = playTable({ battlefield: [[den], []], libraries: [[beast('Test Giant', '', '4/4'), ...lib], lib] });
    t.cast(0, 'Test Giant');
    const fast = () => chars(t.sc.state, t.sc.lib, t.sc.id('Test Giant')).keywords.includes('haste');
    expect(fast()).toBe(true);
    advance(t, (s) => s.turn.active === 1 && s.turn.step === 'main1');
    expect(fast()).toBe(false);
  });
  it('a card cast from the graveyard for another mana cost, and only for that', () => {
    const lesson = readCard('Test Lesson', 'Sorcery', '{W}', 'You gain 2 life.\nYou may cast this card from your graveyard by paying {2}{W} rather than paying its mana cost.');
    const t = playTable({ graveyards: [[lesson], []], pools: ['WWW', ''] });
    t.cast(0, 'Test Lesson');
    expect(t.life(0)).toBe(42);
    expect(() => playTable({ graveyards: [[lesson], []], pools: ['WW', ''] }).cast(0, 'Test Lesson')).toThrow();
  });
});

describe('entered or cast from a graveyard (CR 400.7, 603.2c)', () => {
  const watcher = beast('Test Watcher', 'Whenever one or more creatures you control enter, if one or more of them entered from a graveyard or was cast from a graveyard, put two +1/+1 counters on this creature.');
  const gate = readCard('Test Gate', 'Enchantment', '{1}', 'Once during each of your turns, you may cast a creature spell from your graveyard.');
  const raise = readCard('Test Raise', 'Sorcery', '{1}', 'Return target creature card from your graveyard to the battlefield.');
  it('both ways count, and entering from the hand does not', () => {
    const t = playTable({ battlefield: [[watcher, gate], []], graveyards: [[beast('Test Dead'), beast('Test Gone')], []], hands: [[beast('Test Fresh'), raise], []] });
    t.cast(0, 'Test Fresh');
    expect(countersOf(t, 'Test Watcher')).toBe(0);
    t.cast(0, 'Test Dead');
    expect(countersOf(t, 'Test Watcher')).toBe(2);
    t.cast(0, 'Test Raise', aimAt(['Test Gone']));
    expect(countersOf(t, 'Test Watcher')).toBe(4);
  });
});

describe('how a player is attacked (CR 508.1)', () => {
  const toll = beast('Test Toll', 'Whenever an opponent attacks with creatures, if two or more of those creatures are attacking you and/or planeswalkers you control, that opponent loses 3 life and you draw a card.');
  const three = [beast('Raider A'), beast('Raider B'), beast('Raider C')];
  it('counts only the attackers of you and your planeswalkers', () => {
    for (const [at, lost] of [[[1, 1, 2], 3], [[1, 2, 2], 0]] as const) {
      const t = playTable({ players: 3, battlefield: [three, [toll], []], libraries: [lib, lib, lib] });
      fight(t, three.map((c, i) => [c.card.name, at[i] as number]));
      expect([t.life(0), t.hand(1).length]).toStrictEqual([40 - lost, lost / 3]);
    }
  });
  it('"if none of those creatures attacked you"', () => {
    const kind = beast('Test Kindness', 'Whenever another player attacks with two or more creatures, they draw a card if none of those creatures attacked you.');
    for (const [at, drawn] of [[[2, 2, 2], 1], [[1, 2, 2], 0]] as const) {
      const t = playTable({ players: 3, battlefield: [three, [kind], []], libraries: [lib, lib, lib] });
      fight(t, three.map((c, i) => [c.card.name, at[i] as number]));
      expect(t.hand(0).length).toBe(drawn);
    }
    expect(reading('Whenever a creature dies, draw a card if none of those creatures attacked you.')).not.toStrictEqual(['understood']);
  });
  it('"attacks the monarch": that player is the monarch', () => {
    const spear = readCard('Test Spear', 'Artifact — Equipment', '{1}', 'Whenever equipped creature attacks the monarch, destroy target tapped nonland permanent that player controls.\nEquip {0}');
    const crowning = readCard('Test Crowning', 'Sorcery', '{0}', 'Target player becomes the monarch.');
    for (const crowned of [true, false]) {
      const t = playTable({ players: 3, battlefield: [[beast('Test Knight'), spear], [readCard('Test Relic', 'Artifact', '{1}', '{T}: Add {C}.')], []], hands: [[crowning], [], []], libraries: [lib, lib, lib] });
      const equip = chars(t.sc.state, t.sc.lib, t.sc.id('Test Spear')).abilities.findIndex((a) => a.ir.kind === 'activated');
      t.activate(0, 'Test Spear', equip, aimAt(['Test Knight']));
      t.cast(0, 'Test Crowning', aimAt([crowned ? 1 : 2]));
      t.sc.find('Test Relic').status.tapped = true;
      fight(t, [['Test Knight', 1]], [], aimAt(['Test Relic']));
      expect(zone(t, 'Test Relic')).toBe(crowned ? 'graveyard' : 'battlefield');
    }
  });
});

describe('attacks or becomes the target of a spell', () => {
  const wyrm = beast('Test Wyrm', 'Whenever this creature attacks or becomes the target of a spell, create a Treasure token.');
  it('an ability that targets it is not a spell', () => {
    const t = playTable({ battlefield: [[wyrm, readCard('Test Wand', 'Artifact', '{1}', '{0}: Target creature gets +1/+0 until end of turn.')], []], hands: [[readCard('Test Boost', 'Instant', '{1}', 'Target creature gets +1/+0 until end of turn.')], []] });
    t.activate(0, 'Test Wand', 0, aimAt(['Test Wyrm']));
    expect(countNamed(t, 'Treasure')).toBe(0);
    t.cast(0, 'Test Boost', aimAt(['Test Wyrm']));
    expect(countNamed(t, 'Treasure')).toBe(1);
    fight(t, [['Test Wyrm', 1]]);
    expect(countNamed(t, 'Treasure')).toBe(2);
  });
});

describe('mana and keywords a permanent adds', () => {
  it('"for {C}, add an additional {C}" of any permanent, and never of coloured mana (CR 605.1b)', () => {
    const t = playTable({ battlefield: [[readCard('Test Monument', 'Artifact', '{5}', 'Whenever you tap a permanent for {C}, add an additional {C}.'), readCard('Test Rock', 'Artifact', '{1}', '{T}: Add {C}{C}.\n{T}: Add {G}.')], []] });
    expect([options(t, 'Test Rock', 0), options(t, 'Test Rock', 1)]).toStrictEqual([['CCC'], ['G']]);
  });
  it('"an additional one mana of any color" from the enchanted land', () => {
    const t = playTable({ battlefield: [[basic('Forest', 'Test Grove')], []], hands: [[readCard('Test Growth', 'Enchantment — Aura', '{1}', 'Enchant land\nWhenever enchanted land is tapped for mana, its controller adds an additional one mana of any color.')], []] });
    t.cast(0, 'Test Growth', aimAt(['Test Grove']));
    expect(options(t, 'Test Grove')).toStrictEqual(['GW', 'GU', 'GB', 'GR', 'GG']);
  });
  it('one mana of each color among your permanents, all at once', () => {
    const elder = readCard('Test Elder', C, '{G}{W}', '{T}: For each color among permanents you control, add one mana of that color.', '0/3');
    const t = playTable({ battlefield: [[{ ...elder, card: { ...elder.card, colors: ['G', 'W'] } }], []] });
    expect(options(t, 'Test Elder')).toStrictEqual(['WG']);
  });
  it('"nonartifact spells you cast have improvise" (CR 702.126a)', () => {
    const statue = readCard('Test Statue', 'Artifact', '{3}', 'Nonartifact spells you cast have improvise.');
    const table = () => playTable({ battlefield: [[statue], []], hands: [[beast('Test Big', '', '4/4', C, '{1}{G}'), readCard('Test Engine', 'Artifact', '{2}', '')], []], pools: ['G', ''] });
    expect(() => table().cast(0, 'Test Engine')).toThrow();
    const t = table();
    t.cast(0, 'Test Big', pick('Test Statue'));
    expect([zone(t, 'Test Big'), t.sc.find('Test Statue').status.tapped]).toStrictEqual(['battlefield', true]);
  });
  it('flash for two kinds of spells, hexproof for you and yours', () => {
    const storm = beast('Test Storm', 'You may cast sorcery spells and Dragon spells as though they had flash.');
    const t = playTable({ battlefield: [[], [storm]], hands: [[], [readCard('Test Rite', 'Sorcery', '{1}', 'You gain 1 life.'), beast('Test Bear')]] });
    t.d.pass(0);
    expect(() => t.cast(1, 'Test Bear')).toThrow();
    t.cast(1, 'Test Rite');
    expect(t.life(1)).toBe(41);
    const voice = beast('Test Voice', 'You, planeswalkers you control, and other creatures you control have hexproof.');
    const u = playTable({ battlefield: [[], [voice, beast('Test Friend')]], hands: [[readCard('Test Bolt', 'Instant', '{1}', 'Test Bolt deals 3 damage to any target.')], []] });
    const [voiceId, friendId] = [u.sc.id('Test Voice'), u.sc.id('Test Friend')];
    let offered: string[] = [];
    try { u.cast(0, 'Test Bolt', both((p) => { if (p.body.k === 'targets') offered = JSON.stringify(p.body).match(/"obj":"[^"]+"|"player":\d/g) ?? []; return undefined; }, aimAt(['Test Voice']))); } catch { /* looked at below */ }
    expect(offered).toContain('"obj":"' + voiceId + '"');
    expect(offered).not.toContain('"obj":"' + friendId + '"');
    expect(offered).not.toContain('"player":1');
  });
});
void mainOf;
