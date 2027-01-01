import { describe, expect, it } from 'vitest';
import { aimAt, countersOf, playTable, readCard, readings, written, type PlayTable } from './testing/play.js';
import { artifact, creature } from './testing/scenario.js';
import { SPLICE_TITLE } from './promptTitles.js';

// Splice (CR 702.47).
const ox = creature('Test Ox', '{W}', 2, 2);
const spark = readCard('Test Spark', 'Instant — Arcane', '{1}{R}', 'Test Spark deals 2 damage to any target.\nSplice onto Arcane {1}{R} (Reminder.)');
const bloom = readCard('Test Bloom', 'Instant — Arcane', '{G}', 'Put a +1/+1 counter on target creature.\nSplice onto Arcane {G}');
const calm = readCard('Test Calm', 'Sorcery', '{W}', 'You gain 1 life.');
const lore = readCard('Test Lore', 'Instant', '{U}', 'You gain 5 life.\nSplice onto instant or sorcery {2}{U}');

/** Splices these cards by name, then aims. */
const splice = (names: string[], aims: Parameters<typeof aimAt>) => (p: Parameters<ReturnType<typeof aimAt>>[0], t: PlayTable) =>
  (p.title === SPLICE_TITLE && p.body.k === 'chooseObjects' ? { k: 'chooseObjects' as const, objs: names.map((n) => t.sc.id(n)) } : aimAt(...aims)(p, t));

describe('splice (CR 702.47)', () => {
  it('adds the text of the card shown after the spell\'s own, each with a target of its own, and the card stays in hand', () => {
    const t = playTable({ hands: [[bloom, spark]], battlefield: [[ox]] });
    t.cast(0, 'Test Bloom', splice(['Test Spark'], [['Test Ox'], [1]]));
    expect([countersOf(t, 'Test Ox'), t.life(1)]).toStrictEqual([1, 38]);
    expect([t.sc.find('Test Spark').zone, t.sc.find('Test Bloom').zone]).toStrictEqual(['hand', 'graveyard']);
  });
  it('costs the splice cost more', () => {
    const t = playTable({ pools: ['GRR', ''], hands: [[bloom, spark]], battlefield: [[ox]] });
    let pay = '';
    t.put(0, 'Test Bloom', (p, x) => { if (p.body.k === 'pay') pay = JSON.stringify(p.body); return splice(['Test Spark'], [['Test Ox'], [1]])(p, x); });
    expect(pay).toContain('spliced with Test Spark');
    expect(t.sc.state.players[0]!.pool).toHaveLength(0);
  });
  it('is asked of its caster alone, and only for a spell of that quality', () => {
    const t = playTable({ hands: [[calm, spark]] });
    t.cast(0, 'Test Calm');
    expect(t.asked.some((p) => p.title === SPLICE_TITLE)).toBe(false);
    const u = playTable({ hands: [[calm, lore]] });
    u.cast(0, 'Test Calm', splice(['Test Lore'], []));
    expect(u.life(0)).toBe(46);
    const asked = u.asked.find((p) => p.title === SPLICE_TITLE && p.body.k === 'chooseObjects');
    expect(asked?.private).toBe(true);
  });
  it('is not offered when what it would do has no target (CR 702.47b)', () => {
    const t = playTable({ hands: [[spark, bloom]] });
    t.cast(0, 'Test Spark', splice([], [[1]]));
    expect(t.asked.find((p) => p.title === SPLICE_TITLE)?.body).toMatchObject({ from: [], max: 0 });
    expect(t.life(1)).toBe(38);
  });
  it('is read with a cost that is no mana, and only onto what the rules name', () => {
    expect(readings(written('Test Rite', 'Instant — Arcane', '{B}', 'Draw a card.\nSplice onto Arcane—Exile four cards from your graveyard.'))).toStrictEqual(['understood', 'understood']);
    expect(readings(written('Test Rite', 'Instant — Arcane', '{B}', 'Splice onto creature {1}{B}'))).not.toContain('understood');
  });
});

describe('spliced onto an overloaded spell (CR 702.47b, 702.96a)', () => {
  const burst = readCard('Test Burst', 'Instant — Arcane', '{U}', "Tap target creature you don't control.\nOverload {1}{U}");
  const chill = readCard('Test Chill', 'Instant — Arcane', '{U}', 'Test Chill deals 1 damage to target creature.\nSplice onto Arcane {U}');
  const swap = readCard('Test Swap', 'Instant — Arcane', '{U}', 'Exchange control of target artifact you control and target artifact an opponent controls.\nSplice onto Arcane {U}');
  const cast = (over: boolean, ...hand: string[]) => {
    const t = playTable({ hands: [[burst, chill, swap, lore]], battlefield: [[ox, artifact('Test Cog', '{1}')], [creature('Test Elk', '{1}', 2, 3), creature('Test Cow', '{1}', 2, 3), artifact('Test Cup', '{1}')]] });
    let offered: string[] = [];
    t.cast(0, 'Test Burst', (p, x) => {
      if (p.title === SPLICE_TITLE && p.body.k === 'chooseObjects') { offered = x.names(p.body.from).sort(); return { k: 'chooseObjects', objs: hand.map((n) => x.sc.id(n)) }; }
      if (p.body.k === 'modes' && p.title === 'choosing how to cast a spell') return { k: 'modes', modes: [p.body.texts.findIndex((s) => /overload/i.test(s) === over)] };
      return p.body.k === 'targets' ? { k: 'targets', chosen: over ? [] : [[{ obj: x.sc.id('Test Elk') }], ...(hand.includes('Test Chill') ? [[{ obj: x.sc.id('Test Cow') }]] : [])] } : undefined;
    });
    return { offered, hurt: ['Test Ox', 'Test Elk', 'Test Cow'].map((n) => t.sc.find(n).damage), tapped: ['Test Elk', 'Test Cow'].map((n) => t.sc.find(n).status.tapped), life: t.life(0) };
  };
  it('the spliced text says "each" for "target" too', () => {
    expect(cast(true, 'Test Chill')).toMatchObject({ hurt: [1, 1, 1], tapped: [true, true], life: 40 });
    expect(cast(false, 'Test Chill')).toMatchObject({ hurt: [0, 0, 1], tapped: [true, false], life: 40 });
  });
  it('a text that targets nothing is added as it is, and one that makes no sense with "each" is not offered', () => {
    expect(cast(true, 'Test Lore')).toMatchObject({ offered: ['Test Chill', 'Test Lore'], life: 45 });
    expect(cast(false, 'Test Lore').offered).toStrictEqual(['Test Chill', 'Test Lore', 'Test Swap']);
  });
});
