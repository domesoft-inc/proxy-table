// Smaller wordings, each from invented card text: a share of the creatures sacrificed (CR 107.1a, 701.21), the
// card sacrificed as a cost spoken of afterwards (CR 608.2k), "empower Jace" (CR 701.71a), counters removed from
// among permanents by an effect (CR 118.12), and a card found that may enter (CR 701.23).
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { playTable, readCard, written, type PlayTable } from './testing/play.js';
import { basic, expectInvariants, type CardSpec } from './testing/scenario.js';

const beast = (name: string): CardSpec => written(name, 'Creature \u{2014} Ox', '{1}', '', { pt: '2/2' });
const herd = (n: number): CardSpec[] => Array.from({ length: n }, (_, i) => beast('Test Ox ' + (i + 1)));
const onField = (t: PlayTable, seat: number): string[] => t.sc.state.zones.battlefield.filter((id) => t.sc.state.objects[id]!.controller === seat).map((id) => t.names([id])[0]!).sort();
const reads = (type: string, text: string): boolean => { try { readCard('Test Reader', type, '{1}', text); return true; } catch { return false; } };

describe('a share of the creatures they control', () => {
  const left = (n: number, words: string): number => {
    const t = playTable({ battlefield: [[], herd(n)], hands: [[readCard('Test Toll', 'Sorcery', '{1}', 'Each opponent sacrifices ' + words + '.')], []] });
    t.cast(0, 'Test Toll');
    return onField(t, 1).length;
  };
  it('a tenth, rounded up; half, rounded up or down', () => {
    expect([left(1, 'a tenth of the creatures they control of their choice, rounded up'), left(11, 'a tenth of the creatures they control of their choice, rounded up'), left(0, 'a tenth of the creatures they control of their choice, rounded up')]).toStrictEqual([0, 9, 0]);
    expect([left(5, 'half the creatures they control of their choice, rounded up'), left(5, 'half the creatures they control of their choice, rounded down')]).toStrictEqual([2, 3]);
  });
  it('not without the rounding', () => { expect(reads('Sorcery', 'Each opponent sacrifices half the creatures they control of their choice.')).toBe(false); });
});

describe('"that card", sacrificed as the cost', () => {
  const altar = readCard('Test Altar', 'Artifact', '{1}', "{0}, Sacrifice another nontoken creature: Return that card to the battlefield under its owner's control at the beginning of the next end step.");
  it('comes back at the next end step', () => {
    const t = playTable({ battlefield: [[altar, beast('Test Ox')], []], libraries: [[basic('Forest', 'S1')], [basic('Forest', 'S2')]] });
    t.activate(0, 'Test Altar', 0, (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: [t.sc.id('Test Ox')] } : undefined));
    expect(onField(t, 0)).toStrictEqual(['Test Altar']);
    for (let i = 0; i < 40 && onField(t, 0).length < 2; i++) { if (t.sc.state.pending) t.settle(); else t.d.pass(t.sc.state.turn.priority!); }
    expect(onField(t, 0)).toStrictEqual(['Test Altar', 'Test Ox']);
    expectInvariants(t.sc.state, t.sc.lib);
  });
  it('is not read with nothing sacrificed', () => { expect(reads('Artifact', '{4}: Return that card to your hand.')).toBe(false); });
});

describe('empower Jace', () => {
  const lore = (n: number): CardSpec => readCard('Test Lore ' + n, 'Sorcery', '{1}', 'Empower Jace ' + n + '.');
  it('makes the token, then the counters go on the one there is', () => {
    const t = playTable({ hands: [[lore(2), lore(3)], []], libraries: [[1, 2, 3, 4].map((n) => basic('Forest', 'Spare ' + n)), []] });
    t.cast(0, 'Test Lore 2');
    t.cast(0, 'Test Lore 3');
    const jaces = t.sc.state.zones.battlefield.map((id) => chars(t.sc.state, t.sc.lib, id)).filter((d) => d.subtypes.includes('Jace'));
    expect(t.asked.filter((p) => p.body.k !== 'pay')).toStrictEqual([]);
    expect(jaces.map((d) => [d.types, d.colors, d.loyalty])).toStrictEqual([[['planeswalker'], ['U'], 5]]);
    t.d.act(0, { t: 'activate', obj: jaces[0]!.id, ability: 1 });
    t.settle();
    expect([t.hand(0).length, t.sc.state.objects[jaces[0]!.id]!.counters.loyalty]).toStrictEqual([1, 2]);
  });
});

describe('you may remove counters from among permanents', () => {
  const chief = readCard('Test Chief', 'Enchantment', '{1}', 'Whenever you gain life, you may remove three quest counters from among permanents you control. When you do, put a +1/+1 counter on each creature you control and they gain vigilance until end of turn.');
  const run = (on: number): [number, boolean] => {
    const t = playTable({ battlefield: [[chief, beast('Test Ox')], []], hands: [[readCard('Test Balm', 'Sorcery', '{1}', 'You gain 1 life.')], []] });
    t.sc.state.objects[t.sc.id('Test Chief')]!.counters = { quest: on };
    t.sc.state.objects[t.sc.id('Test Ox')]!.counters = { quest: 1 };
    t.cast(0, 'Test Balm', (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined));
    const ox = chars(t.sc.state, t.sc.lib, t.sc.id('Test Ox'));
    return [ox.power ?? 0, ox.keywords.includes('vigilance')];
  };
  it('three in all, or nothing happens', () => { expect([run(2), run(1)]).toStrictEqual([[3, true], [2, false]]); });
});

describe('a card found that may enter', () => {
  const seek = readCard('Test Seek', 'Sorcery', '{1}', "Search your library for a Plains card and reveal it. If an opponent controls more lands than you, you may put that card onto the battlefield tapped. If you don't put the card onto the battlefield, put it into your hand. Then shuffle.");
  const run = (theirs: number, yes: boolean): [string[], string[], boolean] => {
    const t = playTable({ battlefield: [[], Array.from({ length: theirs }, (_, i) => basic('Island', 'Isle ' + i))], hands: [[seek], []], libraries: [[basic('Forest', 'Spare'), basic('Plains', 'Test Mead')], []] });
    t.cast(0, 'Test Seek', (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.slice(0, 1) } : p.body.k === 'yesNo' ? { k: 'yesNo', yes } : undefined));
    return [onField(t, 0), t.names(t.hand(0)), t.asked.some((p) => p.body.k === 'yesNo')];
  };
  it('asks only while the condition holds; otherwise it goes to the hand', () => {
    expect(run(1, true)).toStrictEqual([['Test Mead'], [], true]);
    expect(run(1, false)).toStrictEqual([[], ['Test Mead'], true]);
    expect(run(0, true)).toStrictEqual([[], ['Test Mead'], false]);
  });
});

describe('at end of combat on your turn', () => {
  it('is read, and other times are not', () => {
    expect(reads('Creature', 'At end of combat on your turn, if you attacked this turn, create a Treasure token for each opponent you attacked.')).toBe(true);
    expect(reads('Creature', 'At end of combat on your birthday, draw a card.')).toBe(false);
  });
});
