// Cascade (effects/copies.ts cascade, copyKeywords.ts; CR 702.85, 608.2g, 202.3e), as a keyword,
// given to spells by a permanent, and given for a turn: invented cards written as rules text,
// compiled, and played through engine.apply.
import { describe, expect, it } from 'vitest';
import type { GameEvent } from './events.js';
import type { GameState, Seat } from './state.js';
import { aimAt, both, playTable, say, written, type Chooser, type PlayTable, readCard } from './testing/play.js';
import { basic, expectInvariants, type CardSpec } from './testing/scenario.js';

const vanilla = (name: string, cost: string, pt = '2/2', type = 'Creature — Beast'): CardSpec => written(name, type, cost, '', { pt });
const forest = (name: string): CardSpec => basic('Forest', name);
const sip = (name = 'Test Sip'): CardSpec => readCard(name, 'Instant', '{U}', 'Draw a card.');
const kinds = (events: readonly GameEvent[], k: string) => events.filter((ev) => ev.e.k === k).map((ev) => ev.e);
const CASCADE = 'deciding whether to cast the card cascade found';
const names = (t: PlayTable, zone: 'library' | 'exile' | 'graveyard' | 'hand', seat: Seat = 0): string[] => {
  const s: GameState = t.sc.state;
  const ids = zone === 'exile' ? s.zones.exile : s.zones[zone][seat] ?? [];
  return t.names(ids);
};
/** The library from the bottom up. */
const fromBottom = (t: PlayTable, n: number): string[] => names(t, 'library').slice(0, n);
const tumbler = readCard('Test Tumbler', 'Creature — Ogre', '{3}{R}', 'Cascade (When you cast this spell, exile cards from the top of your library until you exile a nonland card that costs less. You may cast it without paying its mana cost. Put the exiled cards on the bottom of your library in a random order.)', '3/3');

describe('Cascade (CR 702.85)', () => {
  const library = (): CardSpec[] => [forest('Top Forest'), vanilla('Test Giant', '{5}{G}{G}', '7/7'), vanilla('Test Peer', '{2}{G}{G}', '4/4'), sip(), forest('Low Forest A'), forest('Low Forest B')];

  it('exiles from the top until a nonland card of lesser mana value, casts it free, and puts the rest on the bottom', () => {
    const t = playTable({ hands: [[tumbler], []], libraries: [library(), [forest('Their Forest')]] });
    const events = t.cast(0, 'Test Tumbler', say(true));
    // Lands and cards that do not cost less (a mana value of 4 is not less than 4) were passed over.
    expect(t.asked.filter((p) => p.title === CASCADE).map((p) => (p.body.k === 'yesNo' ? p.body.text : ''))).toStrictEqual(['Cascade: cast Test Sip without paying its mana cost?']);
    // The card was cast (CR 702.85a): a cast event of its own, for nothing, and it resolved before the spell with cascade.
    const casts = kinds(events, 'cast');
    expect(casts).toHaveLength(2);
    expect(names(t, 'graveyard')).toStrictEqual(['Test Sip']);
    expect(t.sc.find('Test Tumbler').zone).toBe('battlefield');
    // The three others went to the bottom; Test Sip drew the card that was under it.
    expect(fromBottom(t, 3).sort()).toStrictEqual(['Test Giant', 'Test Peer', 'Top Forest']);
    expect(names(t, 'hand')).toStrictEqual(['Low Forest A']);
    expect(names(t, 'library')).toHaveLength(4);
    expect(names(t, 'exile')).toStrictEqual([]);
    expect(t.asked.some((p) => p.body.k === 'pay' && p.title !== undefined && /Sip/.test(JSON.stringify(p)))).toBe(false);
    expectInvariants(t.sc.state, t.sc.lib);
  });

  it('declined: the card found goes to the bottom with the others', () => {
    const t = playTable({ hands: [[tumbler], []], libraries: [library(), [forest('Their Forest')]] });
    const events = t.cast(0, 'Test Tumbler', say(false));
    expect(kinds(events, 'cast')).toHaveLength(1);
    expect(fromBottom(t, 4).sort()).toStrictEqual(['Test Giant', 'Test Peer', 'Test Sip', 'Top Forest']);
    expect(names(t, 'library').slice(4)).toStrictEqual(['Low Forest B', 'Low Forest A']);
    expect(names(t, 'exile')).toStrictEqual([]);
  });

  it('nothing found: the whole library is exiled and comes back, and nothing is asked', () => {
    const t = playTable({ hands: [[tumbler], []], libraries: [[forest('Top Forest'), vanilla('Test Giant', '{5}{G}{G}', '7/7'), forest('Low Forest A')], [forest('Their Forest')]] });
    const events = t.cast(0, 'Test Tumbler', say(true));
    expect(t.asked.some((p) => p.title === CASCADE)).toBe(false);
    expect(kinds(events, 'zone').filter((e) => 'to' in e && e.to === 'exile')).toHaveLength(3);
    expect(names(t, 'library').sort()).toStrictEqual(['Low Forest A', 'Test Giant', 'Top Forest']);
    expect(t.sc.find('Test Tumbler').zone).toBe('battlefield');
  });

  it('an empty library: nothing happens', () => {
    const t = playTable({ hands: [[tumbler], []], libraries: [[], [forest('Their Forest')]] });
    t.cast(0, 'Test Tumbler', say(true));
    expect(t.sc.find('Test Tumbler').zone).toBe('battlefield');
  });

  it("only the caster's own library is touched", () => {
    const t = playTable({ hands: [[tumbler], []], libraries: [library(), [sip('Their Sip'), forest('Their Forest')]] });
    t.cast(0, 'Test Tumbler', say(true));
    expect(names(t, 'library', 1)).toHaveLength(2);
  });

  it('the order on the bottom comes from the seeded generator: the same game gives the same order, another seed another', () => {
    const many = (): CardSpec[] => [...Array.from({ length: 9 }, (_x, i) => forest('Forest ' + i)), sip(), forest('Low Forest')];
    const run = (seed: number): string[] => {
      const t = playTable({ seed, hands: [[tumbler], []], libraries: [many(), [forest('Their Forest')]] });
      t.cast(0, 'Test Tumbler', say(false));
      return fromBottom(t, 10);
    };
    const a = run(7);
    expect(run(7)).toStrictEqual(a);
    expect([...a].sort()).toStrictEqual([...Array.from({ length: 9 }, (_x, i) => 'Forest ' + i), 'Test Sip'].sort());
    const orders = new Set([1, 2, 3, 4, 5, 6, 7, 8].map((seed) => run(seed).join(',')));
    expect(orders.size).toBeGreaterThan(4);
  });

  it('a spell that needs a target asks for it as it is cast; with none it is not offered (CR 601.2c)', () => {
    const dart = readCard('Test Dart', 'Instant', '{R}', 'Test Dart deals 1 damage to target creature.');
    const t = playTable({ hands: [[tumbler], []], battlefield: [[], [vanilla('Test Mite', '{G}', '1/1')]], libraries: [[dart, forest('Low Forest')], [forest('Their Forest')]] });
    t.cast(0, 'Test Tumbler', both(say(true), aimAt(['Test Mite'])));
    expect(t.sc.find('Test Mite').zone).toBe('graveyard');
    const u = playTable({ hands: [[tumbler], []], libraries: [[dart, forest('Low Forest')], [forest('Their Forest')]] });
    u.cast(0, 'Test Tumbler', say(true));
    expect(u.asked.some((p) => p.title === CASCADE)).toBe(false);
    expect(names(u, 'library').sort()).toStrictEqual(['Low Forest', 'Test Dart']);
  });

  it('the X of the spell counts while it is on the stack (CR 202.3e); the X of the card found is 0 (CR 107.3b)', () => {
    const surge = readCard('Test Surge', 'Sorcery', '{X}{R}', 'Cascade\nYou gain X life.');
    const lib = (): CardSpec[] => [vanilla('Test Peer', '{2}{G}{G}', '4/4'), vanilla('Test Cub', '{1}{G}'), forest('Low Forest')];
    const x = (n: number): Chooser => (p) => (p.body.k === 'x' ? { k: 'x', x: n } : undefined);
    // X = 4: the mana value is 5, and the first card (4) is less.
    const t = playTable({ hands: [[surge], []], libraries: [lib(), [forest('Their Forest')]] });
    t.cast(0, 'Test Surge', both(x(4), say(true)));
    expect(t.sc.find('Test Peer').zone).toBe('battlefield');
    expect(t.life(0)).toBe(44);
    // X = 2: the mana value is 3; the first card is passed over and the second (2) is found.
    const u = playTable({ hands: [[surge], []], libraries: [lib(), [forest('Their Forest')]] });
    u.cast(0, 'Test Surge', both(x(2), say(true)));
    expect([u.sc.find('Test Peer').zone, u.sc.find('Test Cub').zone]).toStrictEqual(['library', 'battlefield']);
    // A card with X found by cascade is cast with X = 0.
    const v = playTable({ hands: [[tumbler], []], libraries: [[readCard('Test Spark', 'Sorcery', '{X}{R}', 'You gain X life. Draw a card.'), forest('Low Forest')], [forest('Their Forest')]] });
    v.cast(0, 'Test Tumbler', say(true));
    expect(v.asked.some((p) => p.body.k === 'x')).toBe(false);
    expect([v.life(0), names(v, 'hand')]).toStrictEqual([40, ['Low Forest']]);
  });

  it('a card with cascade found by cascade cascades again: it was cast (CR 702.85a)', () => {
    const small = readCard('Test Skipper', 'Creature — Imp', '{1}{R}', 'Cascade', '1/1');
    const t = playTable({ hands: [[tumbler], []], libraries: [[small, forest('Mid Forest'), vanilla('Test Gnat', '{G}', '1/1'), forest('Low Forest')], [forest('Their Forest')]] });
    t.cast(0, 'Test Tumbler', say(true));
    expect(['Test Tumbler', 'Test Skipper', 'Test Gnat'].map((n) => t.sc.find(n).zone)).toStrictEqual(['battlefield', 'battlefield', 'battlefield']);
    expect(t.asked.filter((p) => p.title === CASCADE)).toHaveLength(2);
  });

  it('a spell countered in response still cascades: the ability is on the stack by itself (CR 702.85a)', () => {
    const no = readCard('Test No', 'Instant', '{U}{U}', 'Counter target spell.');
    const t = playTable({ hands: [[tumbler], [no]], libraries: [library(), [forest('Their Forest')]] });
    t.put(0, 'Test Tumbler');
    // The trigger is on the stack above the spell; seat 1 counters the spell under it.
    expect(t.sc.state.zones.stack).toHaveLength(2);
    const spell = t.sc.state.zones.stack[0] as string;
    t.d.pass(0);
    t.cast(1, 'Test No', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: spell }]] } : p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined));
    expect(t.sc.find('Test Tumbler').zone).toBe('graveyard');
    // Its mana value as it last was on the stack: 4, so Test Sip was found and cast.
    expect(names(t, 'graveyard').sort()).toStrictEqual(['Test Sip', 'Test Tumbler']);
  });
});

describe('"Legendary spells you cast have cascade." (CR 702.85a)', () => {
  const banner = readCard('Test Banner', 'Enchantment', '{2}{R}', 'Legendary spells you cast have cascade.');
  const hero = vanilla('Test Hero', '{2}{W}{W}', '3/3', 'Legendary Creature — Human Knight');
  const lib = (): CardSpec[] => [forest('Top Forest'), vanilla('Test Cub', '{1}{G}'), forest('Low Forest')];

  it('a legendary spell cascades by its own mana value; another spell does not', () => {
    const u = playTable({ hands: [[vanilla('Test Peer', '{2}{G}{G}', '4/4')], []], battlefield: [[banner], []], libraries: [lib(), [forest('Their Forest')]] });
    u.cast(0, 'Test Peer', say(true));
    expect(u.asked.some((p) => p.title === CASCADE)).toBe(false);
    expect(names(u, 'library')).toHaveLength(3);
    const t = playTable({ hands: [[hero], []], battlefield: [[banner], []], libraries: [lib(), [forest('Their Forest')]] });
    t.cast(0, 'Test Hero', say(true));
    expect([t.sc.find('Test Hero').zone, t.sc.find('Test Cub').zone]).toStrictEqual(['battlefield', 'battlefield']);
    expect(names(t, 'library').sort()).toStrictEqual(['Low Forest', 'Top Forest']);
  });

  it("an opponent's legendary spell does not", () => {
    const saga = readCard('Test Saying', 'Legendary Instant', '{1}{W}', 'You gain 3 life.');
    const t = playTable({ hands: [[], [saga]], battlefield: [[banner], []], libraries: [lib(), [vanilla('Their Cub', '{1}{G}'), forest('Their Forest')]] });
    t.d.pass(0);
    t.cast(1, 'Test Saying', say(true));
    expect(t.asked.some((p) => p.title === CASCADE)).toBe(false);
    expect(t.life(1)).toBe(43);
    expect([names(t, 'library'), names(t, 'library', 1)].map((l) => l.length)).toStrictEqual([3, 2]);
  });
});

describe('"As you cast spells from your hand this turn, they gain cascade." (CR 702.85a, 603.7b)', () => {
  const frenzy = readCard('Test Frenzy', 'Sorcery', '{R}', 'As you cast spells from your hand this turn, they gain cascade.');
  const lib = (): CardSpec[] => [vanilla('Test Gnat', '{G}', '1/1'), forest('Mid Forest'), vanilla('Test Flea', '{G}', '1/1'), forest('Low Forest')];

  it('each spell cast from hand afterwards this turn cascades; the card cascade casts (from exile) does not', () => {
    const t = playTable({ hands: [[frenzy, vanilla('Test Cub', '{1}{G}')], []], libraries: [lib(), [forest('Their Forest')]] });
    t.cast(0, 'Test Frenzy');
    expect(t.asked.some((p) => p.title === CASCADE)).toBe(false);
    t.cast(0, 'Test Cub', say(true));
    expect(t.asked.filter((p) => p.title === CASCADE)).toHaveLength(1);
    expect([t.sc.find('Test Gnat').zone, t.sc.find('Test Flea').zone]).toStrictEqual(['battlefield', 'library']);
  });

  it('not on a later turn', () => {
    const t = playTable({ hands: [[frenzy, vanilla('Test Cub', '{1}{G}')], []], battlefield: [[forest('Own Forest A'), forest('Own Forest B')], []], libraries: [[...lib(), ...Array.from({ length: 6 }, (_x, i) => forest('Deep Forest ' + i))], Array.from({ length: 6 }, (_x, i) => forest('Their Forest ' + i))] });
    t.cast(0, 'Test Frenzy');
    const turn = t.sc.state.turn.number;
    t.d.run((s) => s.turn.active === 0 && s.turn.number > turn && s.turn.step === 'main1' && s.turn.priority === 0 && !s.pending && s.zones.stack.length === 0, 4000);
    expect(t.sc.state.turn.number).toBeGreaterThan(turn);
    t.cast(0, 'Test Cub', say(true));
    expect(t.asked.some((p) => p.title === CASCADE)).toBe(false);
    expect(t.sc.find('Test Cub').zone).toBe('battlefield');
  });
});
