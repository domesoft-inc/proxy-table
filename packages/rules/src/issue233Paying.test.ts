// What a cost may be paid with, and what is offered for paying it: findings put off from a review of the engine.
import { describe, expect, it } from 'vitest';
import { legalActions } from './engine.js';
import { tally } from './state.js';
import type { PlayTable } from './testing/play.js';
import { playTable, readCard, written } from './testing/play.js';
import type { CardSpec } from './testing/scenario.js';
import { basic, token } from './testing/scenario.js';

const may = (t: PlayTable, name: string, seat = 0): boolean => legalActions(t.sc.state, t.sc.lib, seat).some((h) => h.obj !== null && t.names([h.obj])[0] === name);
const reask = (t: PlayTable, seat = 0): void => { t.d.act(seat, { t: 'fix', op: { op: 'reaskPrompt' } }); };

describe('"for each {B} in a cost, you may pay 2 life" beside "mana of any type can be spent" (CR 609.4b, 107.4f)', () => {
  const imp = readCard('Test Imp', 'Enchantment', '{4}', 'For each {B} in a cost, you may pay 2 life rather than pay that mana.');
  const key = readCard('Test Key', 'Sorcery', '{0}', "Exile target card from an opponent's graveyard. You may cast it this turn, and mana of any type can be spent to cast that spell.");
  const table = (cost: string, pool: string, mine: CardSpec[] = [imp], type = 'Instant', text = 'You gain 1 life.'): PlayTable => {
    const t = playTable({ pools: [pool, ''], hands: [[key], []], graveyards: [[], [type === 'Instant' ? readCard('Test Loot', type, cost, text) : written('Test Loot', type, cost, text, { loyalty: '5' })]], battlefield: [mine, []] });
    t.cast(0, 'Test Key');
    expect(t.sc.find('Test Loot').zone).toBe('exile');
    return t;
  };
  it('the life is still offered for what was black, and for nothing else', () => {
    expect(may(table('{B}', ''), 'Test Loot')).toBe(true);
    expect(may(table('{1}{B}', 'G'), 'Test Loot')).toBe(true);
    expect(may(table('{G}', ''), 'Test Loot')).toBe(false);
    expect(may(table('{1}{B}', ''), 'Test Loot')).toBe(false);
    expect(may(table('{B}', '', []), 'Test Loot')).toBe(false);
  });
  it('and pays when it is cast', () => {
    for (const [cost, pool, life, left] of [['{B}', '', 39, 0], ['{1}{B}', 'G', 39, 0], ['{B}', 'G', 41, 0], ['{B}{B}', 'G', 39, 0]] as const) {
      const t = table(cost, pool);
      t.cast(0, 'Test Loot');
      expect([t.life(0), t.sc.state.players[0]!.pool.length]).toStrictEqual([life, left]);
    }
  });
  it('life paid for a {B} is not life paid for a Phyrexian symbol (CR 702.150a)', () => {
    for (const [cost, pool, life, loyalty] of [['{B}{U/P}', '', 36, 3], ['{B}{U/P}', 'G', 38, 5], ['{1}{B}', 'G', 38, 5]] as const) {
      const t = table(cost, pool, [imp], 'Legendary Planeswalker — Test', 'Compleated');
      t.cast(0, 'Test Loot');
      expect([t.life(0), t.sc.find('Test Loot').counters.loyalty]).toStrictEqual([life, loyalty]);
    }
  });
});

it('assist: the question how much may be asked again (CR 702.132a)', () => {
  const spell = readCard('Test Barn', 'Sorcery', '{5}{G}', "Assist (Another player can pay up to {3} of this spell's cost.)\nYou gain 4 life.");
  const forests = (n: number): CardSpec[] => Array<CardSpec>(n).fill(basic('Forest'));
  const u = playTable({ pools: ['', ''], hands: [[spell], []], battlefield: [forests(6), forests(4)] });
  u.d.act(0, { t: 'cast', obj: u.sc.id('Test Barn'), face: 'front' });
  while (u.sc.state.pending?.prompts[0]?.body.k !== 'chooseNumber') {
    const p = u.sc.state.pending!.prompts[0]!;
    u.d.act(0, { t: 'answer', prompt: p.id, answer: p.body.k === 'modes' ? { k: 'modes', modes: [0] } : p.default! });
  }
  reask(u);
  const p = u.sc.state.pending!.prompts[0]!;
  expect([p.seat, p.body.k]).toStrictEqual([1, 'chooseNumber']);
  u.settle((q) => (q.body.k === 'chooseNumber' ? { k: 'chooseNumber', n: 2 } : undefined));
  const tapped = (seat: number): number => u.sc.state.zones.battlefield.filter((id) => u.sc.state.objects[id]!.controller === seat && u.sc.state.objects[id]!.status.tapped).length;
  expect([u.life(0), tapped(0), tapped(1)]).toStrictEqual([44, 4, 2]);
});

describe('Emerge (CR 702.119c): each permanent that is not the same as another is a way of its own', () => {
  const deep = readCard('Test Deep One', 'Creature — Eldrazi', '{9}', 'Emerge {6}{U}', '5/6');
  const scout = token('Test Scout', 1, 1);
  const ways = (tokens: CardSpec[], change: (t: PlayTable, first: string) => void = () => undefined): number => {
    const t = playTable({ hands: [[deep], []], battlefield: [[...tokens, charm], []] });
    change(t, t.sc.state.zones.battlefield[0]!);
    let n = 0;
    t.cast(0, 'Test Deep One', (p) => { if (p.body.k === 'modes') n = Math.max(n, p.body.texts.filter((x) => /emerge/.test(x)).length); return undefined; });
    return n;
  };
  const charm = readCard('Test Charm', 'Artifact — Equipment', '{1}', 'Equipped creature has hexproof.\nEquip {1}');
  it('tokens that are alike are one way', () => { expect(ways([scout, scout, scout])).toBe(1); });
  it('one with something attached to it is another', () => {
    expect(ways([scout, scout], (t, first) => { t.sc.find('Test Charm').attachedTo = { obj: first }; })).toBe(2);
  });
  it('a stack of them is one way like the rest, and one of it is given up', () => {
    const t = playTable({ hands: [[deep], []], battlefield: [[scout, scout], []] });
    t.sc.state.objects[t.sc.state.zones.battlefield[1]!]!.many = 50;
    let n = 0;
    t.cast(0, 'Test Deep One', (p) => { if (p.body.k !== 'modes') return undefined; n = p.body.texts.filter((x) => /emerge/.test(x)).length; return { k: 'modes', modes: [p.body.texts.findIndex((x) => /emerge/.test(x))] }; });
    expect([n, tally(t.sc.all('Test Scout'))]).toStrictEqual([1, 50]);
  });
  it('one that has an ability more, or that an effect still to come is about, is another', () => {
    expect(ways([scout, scout], (t, first) => { t.d.act(0, { t: 'fix', op: { op: 'keyword', obj: first, kw: 'flying', grant: true, until: 'permanent' } }); })).toBe(2);
  });
});
