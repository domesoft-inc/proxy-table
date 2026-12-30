import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { playTable, readings, written } from './testing/play.js';

const echoer = written('Loud Ghost', 'Creature — Spirit', '{W}', 'Echo {1}{W}', { pt: '2/2' });
const upkeeper = written('Hungry Fog', 'Enchantment', '{U}', 'Cumulative upkeep {1}');
const riser = written('Old Bones', 'Creature — Skeleton', '{B}', 'Unearth {B}', { pt: '1/1' });
const returner = written('Twice Born', 'Creature — Human Monk', '{G}', 'Eternalize {2}{G}', { pt: '1/1' });
const chalice = written('Deep Cup', 'Artifact', '{0}', 'Multikicker {2}\nDeep Cup enters with a charge counter on it for each time it was kicked.');
const again = written('Small Growth', 'Sorcery', '{G}', 'Buyback {1}\nYou gain 2 life.');
const filler = written('Card Back', 'Sorcery', '{U}', 'Draw a card.');

type Table = ReturnType<typeof playTable>;
const libraries = [Array(6).fill(filler), Array(6).fill(filler)];
const names = (t: Table, zone: 'battlefield' | 'exile' | 'graveyard'): string[] =>
  Object.values(t.sc.state.objects).filter((o) => o.zone === zone).map((o) => chars(t.sc.state, t.sc.lib, o.id).name).sort();
const nextMain = (t: Table): void => {
  const was = t.sc.state.turn.number;
  for (let i = 0; i < 80 && (t.sc.state.turn.number === was || t.sc.state.turn.step !== 'main1'); i++) { t.settle(); if (t.sc.state.turn.priority !== null) t.d.pass(t.sc.state.turn.priority); }
  t.settle();
};

describe('keywords written out', () => {
  it('are read', () => {
    expect([echoer, upkeeper, riser, returner, chalice, again].flatMap((c) => readings(c)).filter((c) => c !== 'understood')).toEqual([]);
  });

  it('asks for the echo once, at the next upkeep', () => {
    const t = playTable({ hands: [[echoer], []], libraries });
    t.cast(0, 'Loud Ghost');
    nextMain(t);
    nextMain(t);
    // Not paid by default: it is sacrificed at its controller's upkeep.
    expect(names(t, 'graveyard')).toContain('Loud Ghost');
  });

  it('grows the cumulative upkeep and sacrifices when it is not paid', () => {
    const t = playTable({ hands: [[upkeeper], []], libraries });
    t.cast(0, 'Hungry Fog');
    nextMain(t);
    nextMain(t);
    expect(names(t, 'graveyard')).toContain('Hungry Fog');
  });

  it('asks one more for each upkeep paid (CR 702.24a)', () => {
    const woods = [0, 1, 2].map((i) => written('Deep Wood ' + i, 'Basic Land — Forest', '', ''));
    const t = playTable({ hands: [[upkeeper], []], battlefield: [woods, []], libraries });
    t.cast(0, 'Hungry Fog');
    const asked: string[] = [];
    for (let i = 0; i < 200 && (t.sc.find('Hungry Fog').counters.age ?? 0) < 2; i++) {
      t.settle((p) => { if (p.body.k !== 'yesNo') return undefined; asked.push(p.body.text); return { k: 'yesNo', yes: true }; });
      if (t.sc.state.turn.priority !== null) t.d.pass(t.sc.state.turn.priority);
    }
    t.settle((p) => { if (p.body.k !== 'yesNo') return undefined; asked.push(p.body.text); return { k: 'yesNo', yes: true }; });
    expect(t.sc.find('Hungry Fog').counters.age).toBe(2);
    expect(asked).toHaveLength(2);
    expect(asked[0]).not.toBe(asked[1]);
  });

  it('brings an unearthed creature back until the end step, then exiles it', () => {
    const t = playTable({ graveyards: [[riser], []], libraries });
    t.activate(0, 'Old Bones', 0);
    expect(names(t, 'battlefield')).toEqual(['Old Bones']);
    nextMain(t);
    expect(names(t, 'exile')).toContain('Old Bones');
  });

  it('makes a 4/4 black token of an eternalized card', () => {
    const t = playTable({ graveyards: [[returner], []], libraries });
    t.activate(0, 'Twice Born', 0);
    const [token] = t.sc.state.zones.battlefield.map((id) => chars(t.sc.state, t.sc.lib, id));
    expect([token?.name, token?.power, token?.toughness, token?.colors]).toEqual(['Twice Born', 4, 4, ['B']]);
    expect(token?.subtypes).toEqual(expect.arrayContaining(['Zombie', 'Human', 'Monk']));
  });

  it('counts the multikicks, and returns a spell whose buyback was paid', () => {
    const t = playTable({ hands: [[chalice, again], []], libraries });
    t.cast(0, 'Deep Cup', (p) => (p.body.k === 'chooseNumber' ? { k: 'chooseNumber', n: 2 } : undefined));
    expect((t.sc.find('Deep Cup', { zone: 'battlefield' }) as { counters: Record<string, number> }).counters).toEqual({ charge: 2 });
    t.cast(0, 'Small Growth', (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined));
    expect(t.life(0)).toBe(42);
    expect(t.hand(0).length).toBe(1);
  });
});
