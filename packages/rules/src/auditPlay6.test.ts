// An audit by play of static abilities, costs and choices that were already read: sizes by a hand, what an Equipment
// is given, buyback and cumulative upkeep, blocks "as though", one graveyard, costs by target, amplify, static goad.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import type { Seat } from './state.js';
import { basic, placed } from './testing/scenario.js';
import type { CardSpec } from './testing/scenario.js';
import { aimAt, blockChoices, both, countersOf, fight, pick, playTable, readCard, say, written } from './testing/play.js';
import type { Chooser, PlayTable } from './testing/play.js';
import { advance } from './testing/advance.js';

const being = (name: string, text = '', pt = '2/2', kind = 'Beast', cost = '{1}') => readCard('Test ' + name, 'Creature — ' + kind, cost, text, pt);
const paper = written('Card Back', 'Sorcery', '{U}', 'You gain 1 life.');
const papers = (n: number): CardSpec[] => Array.from({ length: n }, () => paper);
const size = (t: PlayTable, name: string): (number | null)[] => { const c = chars(t.sc.state, t.sc.lib, t.sc.id(name)); return [c.power, c.toughness]; };
const zone = (t: PlayTable, name: string): string => t.sc.find(name).zone;
/** Goes on until seat's next main phase of a later turn. */
const untilMain = (t: PlayTable, seat: Seat, choose?: Chooser): void => {
  const was = t.sc.state.turn.number;
  for (let i = 0; i < 400; i++) {
    t.settle(choose);
    const { number, step, active, priority } = t.sc.state.turn;
    if (number > was && step === 'main1' && active === seat) return;
    if (priority !== null) t.d.pass(priority);
  }
  throw new Error('that turn never came');
};

describe('sizes by the cards in a hand', () => {
  it('four less for each, and an Aura counts the hand of its own controller', () => {
    const t = playTable({ hands: [papers(2), papers(1)], battlefield: [[being('Slag', '~ gets -4/-4 for each card in your hand.', '9/9')], []] });
    expect(size(t, 'Test Slag')).toEqual([1, 1]);
    const aura = readCard('Test Plate', 'Enchantment — Aura', '{W}', 'Enchant creature\nEnchanted creature gets +1/+1 for each card in your hand.');
    const u = playTable({ hands: [[aura, ...papers(3)], papers(1)], battlefield: [[], [being('Ox')]] });
    u.cast(0, 'Test Plate', aimAt(['Test Ox']));
    expect(size(u, 'Test Ox')).toEqual([5, 5]);
  });
});

describe('an Equipment given what its creature gets', () => {
  it('every artifact is an Equipment with that ability, for as long as the one that says so is there', () => {
    const smith = being('Smith', 'Noncreature, non-Equipment artifacts you control are Equipment in addition to their other types and have "Equipped creature gets +1/+0" and equip {1}.');
    const cup = readCard('Test Cup', 'Artifact', '{1}', '{T}: You gain 1 life.');
    const t = playTable({ battlefield: [[smith, cup, being('Ox')], []] });
    const equip = chars(t.sc.state, t.sc.lib, t.sc.id('Test Cup')).abilities.findIndex((a) => a.ir.kind === 'activated' && JSON.stringify(a.ir.effect).includes('attach'));
    t.activate(0, 'Test Cup', equip, aimAt(['Test Ox']));
    expect([size(t, 'Test Ox'), t.sc.find('Test Cup').attachedTo]).toEqual([[3, 2], { obj: t.sc.id('Test Ox') }]);
    // It keeps its own ability, and an Equipment that was one before is given nothing (CR 613.6).
    t.activate(0, 'Test Cup', 0);
    expect(t.life(0)).toBe(41);
    const blade = playTable({ battlefield: [[smith, readCard('Test Blade', 'Artifact — Equipment', '{1}', 'Equip {2}')], []] });
    expect(chars(blade.sc.state, blade.sc.lib, blade.sc.id('Test Blade')).abilities.some((a) => a.origin.k === 'effect')).toBe(false);
  });
  it('gives a triggered ability on, too', () => {
    const rune = readCard('Test Rune', 'Enchantment — Aura Rune', '{U}', 'Enchant permanent\nAs long as enchanted permanent is an Equipment, it has "Equipped creature has flying and \'Whenever this creature attacks, you gain 3 life.\'"');
    const blade = readCard('Test Blade', 'Artifact — Equipment', '{1}', 'Equip {1}');
    const t = playTable({ battlefield: [[being('Ox'), placed(blade, { attachedTo: 'Test Ox' }), placed(rune, { attachedTo: 'Test Blade' })], []] });
    fight(t, [['Test Ox', 1]]);
    expect([t.life(0), t.life(1)]).toEqual([43, 38]);
  });
});

describe('buyback with something other than mana', () => {
  it('is paid with a land, and the card comes back; without it, it does not', () => {
    const mist = readCard('Test Mist', 'Sorcery', '{G}', 'Buyback—Sacrifice a land.\nYou gain 2 life.');
    for (const yes of [true, false]) {
      const t = playTable({ hands: [[mist], []], battlefield: [[basic('Forest')], []] });
      t.cast(0, 'Test Mist', both(say(yes), pick('Forest')));
      expect([t.life(0), zone(t, 'Test Mist'), zone(t, 'Forest')]).toEqual(yes ? [42, 'hand', 'graveyard'] : [42, 'graveyard', 'battlefield']);
    }
  });
});

describe('cumulative upkeep', () => {
  const lands = (kind: 'Swamp' | 'Island', n: number) => Array.from({ length: n }, (_x, i) => basic(kind, 'Soil ' + i));
  const libraries = [papers(8), papers(8)];
  it('both halves of the cost once for each age counter, at its controller\'s upkeep only', () => {
    const dark = readCard('Test Dark', 'Enchantment', '{B}', 'Cumulative upkeep—Pay {B} and 1 life.');
    const t = playTable({ battlefield: [[dark, ...lands('Swamp', 3)], []], libraries, pools: ['', ''] });
    untilMain(t, 1, say(true));
    expect([countersOf(t, 'Test Dark', 'age'), t.life(0)]).toEqual([0, 40]);
    untilMain(t, 0, say(true));
    expect([countersOf(t, 'Test Dark', 'age'), t.life(0)]).toEqual([1, 39]);
    untilMain(t, 0, say(true));
    expect([countersOf(t, 'Test Dark', 'age'), t.life(0), zone(t, 'Test Dark')]).toEqual([2, 37, 'battlefield']);
  });
  it('part of it is not paid: one card for two age counters is kept and the permanent goes', () => {
    const riddle = being('Riddle', 'Cumulative upkeep—Discard a card.', '4/4');
    const t = playTable({ battlefield: [[placed(riddle, { counters: { age: 1 } })], []], hands: [[paper], []], libraries });
    untilMain(t, 0, say(true));
    // The one it had and the one of the draw step.
    expect([zone(t, 'Test Riddle'), t.hand(0).length]).toEqual(['graveyard', 2]);
  });
  it('mana that is added is there in that upkeep', () => {
    const fire = readCard('Test Braid', 'Enchantment', '{R}', 'Cumulative upkeep—Add {R}.');
    const t = playTable({ battlefield: [[placed(fire, { counters: { age: 2 } })], []], libraries, pools: ['', ''] });
    const was = t.sc.state.turn.number;
    // Stops in the upkeep, as soon as the third age counter is on it and nothing waits.
    advance(t, (g) => g.turn.number > was && g.turn.active === 0 && g.turn.step === 'upkeep' && g.zones.stack.length === 0 && !g.pending && countersOf(t, 'Test Braid', 'age') === 3, say(true));
    expect([t.sc.state.players[0]!.pool.map((m) => m.type), zone(t, 'Test Braid')]).toEqual([['R', 'R', 'R'], 'battlefield']);
  });
});

it('reinforce X at instant speed, on the turn of another player (CR 702.77a)', () => {
  const hope = readCard('Test Hope', 'Instant', '{W}', 'You gain 1 life.\nReinforce X—{X}{W}');
  const t = playTable({ hands: [[hope], []], battlefield: [[being('Ox')], []], turn: { active: 1 } });
  t.d.pass(1);
  t.activate(0, 'Test Hope', 1, both((p) => (p.body.k === 'x' ? { k: 'x', x: 3 } : undefined), aimAt(['Test Ox'])));
  expect([countersOf(t, 'Test Ox'), zone(t, 'Test Hope')]).toEqual([3, 'graveyard']);
});

describe('blocks as though', () => {
  it('given by an Aura, and flying is still flying for one that only sees shadow', () => {
    const web = readCard('Test Web', 'Enchantment — Aura', '{G}', "Enchant creature\nEnchanted creature gets +1/+1, has reach, and can block creatures with shadow as though they didn't have shadow.");
    const seer = being('Seer', '~ can block creatures with shadow as though it had shadow.');
    const t = playTable({ battlefield: [[being('Shade', 'Shadow'), being('High Shade', 'Flying, shadow'), being('Elk')], [being('Ox'), placed(web, { attachedTo: 'Test Ox' }), seer]] });
    const may = blockChoices(t, [['Test Shade', 1], ['Test High Shade', 1], ['Test Elk', 1]]);
    expect(may['Test Ox']!.sort()).toEqual(['Test Elk', 'Test High Shade', 'Test Shade']);
    expect(may['Test Seer']!.sort()).toEqual(['Test Elk', 'Test Shade']);
  });
});

describe('cards of one graveyard', () => {
  it('X of them; and creatures of another player come back under your control until the end step', () => {
    const feast = readCard('Test Feast', 'Sorcery', '{X}{B}', 'Exile X target cards from a single graveyard.');
    const graves = [[being('Mine')], [being('A'), being('B'), being('C')]];
    const t = playTable({ hands: [[feast], []], graveyards: graves });
    t.cast(0, 'Test Feast', both((p) => (p.body.k === 'x' ? { k: 'x', x: 2 } : undefined), aimAt(['Test A', 'Test C'])));
    expect(['Test Mine', 'Test A', 'Test B', 'Test C'].map((n) => zone(t, n))).toEqual(['graveyard', 'exile', 'graveyard', 'exile']);
    const pull = readCard('Test Pull', 'Sorcery', '{B}', 'Put up to two target creature cards from a single graveyard onto the battlefield under your control. They gain haste until end of turn. Sacrifice them at the beginning of the next end step.');
    const u = playTable({ hands: [[pull], []], graveyards: graves, libraries: [papers(5), papers(5)] });
    u.cast(0, 'Test Pull', aimAt(['Test A', 'Test B']));
    expect(['Test A', 'Test B'].map((n) => [zone(u, n), u.sc.find(n).controller])).toEqual([['battlefield', 0], ['battlefield', 0]]);
    fight(u, [['Test A', 1], ['Test B', 1]]);
    expect(u.life(1)).toBe(36);
    untilMain(u, 1);
    expect(['Test A', 'Test B'].map((n) => zone(u, n))).toEqual(['graveyard', 'graveyard']);
  });
  it('a player who shuffles none of their cards in, and one who shuffles two', () => {
    const past = readCard('Test Past', 'Instant', '{U}', 'Target player shuffles up to three target cards from their graveyard into their library.');
    const table = () => playTable({ hands: [[past], []], graveyards: [[being('Mine')], [being('A'), being('B')]] });
    const none = table();
    none.cast(0, 'Test Past', aimAt([1], []));
    expect(zone(none, 'Test A')).toBe('graveyard');
    const two = table();
    two.cast(0, 'Test Past', aimAt([1], ['Test A', 'Test B']));
    expect(two.names(two.sc.state.zones.library[1]!).sort()).toEqual(['Test A', 'Test B']);
    expect(() => table().cast(0, 'Test Past', aimAt([1], ['Test Mine']))).toThrow();
  });
});

describe('of your choice', () => {
  it('all permanents of one color, of all players, lands of none', () => {
    const wash = readCard('Test Wash', 'Sorcery', '{U}', "Return all permanents of the color of your choice to their owners' hands.");
    const t = playTable({ hands: [[wash], []], battlefield: [[being('Red', '', '2/2', 'Ox', '{R}'), basic('Island')], [being('Blue', '', '2/2', 'Ox', '{U}'), being('Both', '', '2/2', 'Ox', '{U}{R}')]] });
    t.cast(0, 'Test Wash', (p) => (p.body.k === 'chooseColor' ? { k: 'chooseColor', color: 'R' } : undefined));
    expect(['Test Red', 'Island', 'Test Blue', 'Test Both'].map((n) => zone(t, n))).toEqual(['hand', 'battlefield', 'battlefield', 'hand']);
  });
  it('second from the top of an empty library is the top', () => {
    const oust = readCard('Test Oust', 'Sorcery', '{W}', "Put target creature into its owner's library second from the top. Its controller gains 3 life.");
    const t = playTable({ hands: [[oust], []], battlefield: [[], [being('Ox')]] });
    t.cast(0, 'Test Oust', aimAt(['Test Ox']));
    expect([zone(t, 'Test Ox'), t.life(1)]).toEqual(['library', 43]);
  });
});

describe('what spells cost', () => {
  const zap = readCard('Test Zap', 'Instant', '{R}', '~ deals 1 damage to any target.');
  const spill = readCard('Test Spill', 'Instant', '{R}', '~ deals 1 damage to each of up to two targets.');
  const snap = readCard('Test Snap', 'Instant', '{R}', '~ deals 1 damage to any target.');
  const casts = (t: PlayTable, seat: Seat, name: string, choose?: Chooser): boolean => { try { t.cast(seat, name, choose); return true; } catch { return false; } };
  it('{2} more once, however many of yours it targets', () => {
    const ward = readCard('Test Ward', 'Enchantment', '{W}', 'Spells your opponents cast that target you or a permanent you control cost {2} more to cast.');
    const table = (pool: string) => playTable({ hands: [[], [spill, zap]], battlefield: [[ward, being('Ox')], [being('Elk')]], pools: ['', pool], turn: { active: 1 } });
    expect(casts(table('RCC'), 1, 'Test Spill', aimAt([0, 'Test Ox']))).toBe(true);
    expect(casts(table('RC'), 1, 'Test Spill', aimAt([0, 'Test Ox']))).toBe(false);
    expect(casts(table('R'), 1, 'Test Zap', aimAt(['Test Elk']))).toBe(true);
  });
  it('the first of each opponent, each their own, and not yours', () => {
    const tax = readCard('Test Tax', 'Enchantment', '{W}', 'The first noncreature spell each opponent casts each turn costs {1} more to cast.');
    const table = (pools: string[]) => playTable({ players: 3, hands: [[], [zap, spill], [snap]], battlefield: [[tax], [], []], pools, turn: { active: 1 } });
    expect(casts(table(['', 'R', '']), 1, 'Test Zap', aimAt([0]))).toBe(false);
    const t = table(['R', 'RCR', 'RC']);
    expect([casts(t, 1, 'Test Zap', aimAt([0])), casts(t, 1, 'Test Spill', aimAt([0]))]).toEqual([true, true]);
    t.d.pass(1);
    // The other opponent's first is still their first.
    expect(casts(t, 2, 'Test Snap', aimAt([0]))).toBe(true);
    expect(t.sc.state.players[2]!.pool).toHaveLength(0);
  });
});

describe('amplify', () => {
  it('a 0/0 lives when cards are shown, and dies when none are (CR 702.38a, 704.5f)', () => {
    const rot = being('Remains', 'Amplify 1 (As this creature enters, put a +1/+1 counter on it for each Zombie card you reveal in your hand.)', '0/0', 'Zombie');
    const table = () => playTable({ hands: [[rot, being('Zed', '', '2/2', 'Zombie')], []] });
    const t = table();
    t.cast(0, 'Test Remains', pick('Test Zed'));
    expect([zone(t, 'Test Remains'), size(t, 'Test Remains')]).toEqual(['battlefield', [1, 1]]);
    const no = table();
    no.cast(0, 'Test Remains', pick());
    expect(zone(no, 'Test Remains')).toBe('graveyard');
  });
});

describe('goaded by a static ability', () => {
  const boss = being('Boss', "Creatures your opponents control with power less than ~'s power are goaded.", '3/3');
  const table = (players: number) => playTable({ players, battlefield: [[boss], [being('Ox')], ...(players > 2 ? [[]] : [])], turn: { active: 1 } });
  it('attacks each combat, and somebody else when there is one (CR 701.15b)', () => {
    expect(() => fight(table(3), [])).toThrow();
    expect(() => fight(table(3), [['Test Ox', 0]])).toThrow();
    const t = table(3);
    fight(t, [['Test Ox', 2]]);
    expect(t.life(2)).toBe(38);
    // With nobody else, it attacks the one who goads.
    const two = table(2);
    fight(two, [['Test Ox', 0]]);
    expect(two.life(0)).toBe(38);
  });
});
