// Keywords that another card gives to what is on the battlefield: outlast, extort, modular, toxic and read ahead, freerunning
// given to spells, and cumulative upkeep of one mana or another, from card text to the table.
import { describe, expect, it } from 'vitest';
import type { CardSpec, ScenarioOptions } from './testing/scenario.js';
import { basic } from './testing/scenario.js';
import type { PlayTable } from './testing/play.js';
import { aimAt, both, fight, playTable, readCard, readings, say, written } from './testing/play.js';
import { chars } from './characteristics.js';
import { playableActions } from './casting.js';

const woods = Array.from({ length: 10 }, (_x, i) => basic('Forest', 'Spare Wood ' + i));
const table = (opts: ScenarioOptions): PlayTable => playTable({ libraries: [woods, woods], ...opts });
const rule = (text: string): CardSpec => readCard('Test Ledger', 'Enchantment', '{1}', text);
const cub = (name: string, type = 'Creature — Bear'): CardSpec => readCard(name, type, '{G}', '', '2/2');
const murder = readCard('Test Murder', 'Instant', '{B}', 'Destroy target creature.');

describe('Keywords given to other permanents (CR 611.3a)', () => {
  it('outlast (CR 702.107a), only while the creature has no such counter', () => {
    const t = table({ battlefield: [[rule('Each creature you control without a +1/+1 counter on it has outlast {G}.'), cub('Test Bear')], []] });
    const bear = t.sc.id('Test Bear');
    const offered = (): number => playableActions(t.sc.state, t.sc.lib, 0).filter((h) => h.obj === bear && h.action.t === 'activate').length;
    t.sc.find('Test Bear').controlSinceTurn = -1;
    expect(offered()).toBe(1);
    t.d.act(0, { t: 'activate', obj: bear, ability: 0 });
    t.settle();
    expect([t.sc.find('Test Bear').counters, t.sc.find('Test Bear').status.tapped, offered()]).toStrictEqual([{ '+1/+1': 1 }, true, 0]);
  });
  it('extort once for each creature that has it (CR 702.101b)', () => {
    const t = table({ hands: [[cub('Test Cub')], []], battlefield: [[rule('Creatures you control have extort.'), cub('Test Bear'), cub('Test Ox')], []] });
    t.cast(0, 'Test Cub', say(true));
    expect([t.life(0), t.life(1)]).toStrictEqual([42, 38]);
  });
  it('extort printed without its reminder text', () => {
    const t = table({ hands: [[cub('Test Cub')], []], battlefield: [[readCard('Test Priest', 'Creature — Cleric', '{1}', 'Extort', '1/1')], []] });
    t.cast(0, 'Test Cub', say(true));
    expect([t.life(0), t.life(1)]).toStrictEqual([41, 39]);
  });
  it('modular 1: what enters gets the counter, and hands its counters on as it dies (CR 702.43a)', () => {
    const golem = (name: string): CardSpec => readCard(name, 'Artifact Creature — Golem', '{1}', '', '1/1');
    const t = table({ hands: [[golem('Test Golem'), murder], []], battlefield: [[rule('Other artifact creatures you control have modular 1.'), golem('Test Relic')], []] });
    t.cast(0, 'Test Golem');
    expect(t.sc.find('Test Golem').counters).toStrictEqual({ '+1/+1': 1 });
    t.cast(0, 'Test Murder', both((p, x) => (p.body.k === 'targets' ? aimAt([x.sc.find('Test Golem').zone === 'battlefield' ? 'Test Golem' : 'Test Relic'])(p, x) : undefined), say(true)));
    expect(t.sc.find('Test Relic').counters).toStrictEqual({ '+1/+1': 1 });
  });
  it('a token that enters gets the counter too', () => {
    const t = table({ hands: [[readCard('Test Forge', 'Sorcery', '{1}', 'Create two 1/1 colorless Golem artifact creature tokens.')], []], battlefield: [[rule('Artifact creatures you control have modular 1.')], []] });
    t.cast(0, 'Test Forge');
    expect(t.sc.state.zones.battlefield.map((id) => chars(t.sc.state, t.sc.lib, id)).filter((d) => d.types.includes('creature')).map((d) => d.power)).toStrictEqual([2, 2]);
  });
  it('toxic adds to the toxic a creature has (CR 702.164b)', () => {
    const viper = readCard('Test Viper', 'Creature — Snake', '{G}', 'Toxic 1', '2/2');
    const fang = readCard('Test Fang', 'Artifact — Equipment', '{1}', 'Equipped creature gets +0/+2 and has toxic 2.\nEquip {1}');
    const t = table({ battlefield: [[viper, fang], []] });
    t.sc.find('Test Fang').attachedTo = { obj: t.sc.id('Test Viper') };
    fight(t, [['Test Viper', 1]]);
    expect([t.life(1), t.sc.state.players[1]!.poison]).toStrictEqual([38, 3]);
  });
  it('read ahead: a Saga that enters asks for its chapter (CR 702.155a)', () => {
    const saga = readCard('Test Saga', 'Enchantment — Saga', '{1}', 'I — You gain 1 life.\nII — You gain 5 life.\nIII — Draw a card.');
    for (const [given, life] of [[true, 45], [false, 41]] as const) {
      const t = table({ hands: [[saga], []], battlefield: [given ? [rule('Sagas you control have read ahead.')] : [], []] });
      t.cast(0, 'Test Saga', (p) => (p.body.k === 'chooseNumber' ? { k: 'chooseNumber', n: 2 } : undefined));
      expect([t.life(0), t.sc.find('Test Saga').counters]).toStrictEqual([life, { lore: given ? 2 : 1 }]);
    }
  });
  it('freerunning given to spells (CR 702.173a)', () => {
    const blade = readCard('Test Blade', 'Creature — Assassin', '{4}{B}', '', '3/3');
    for (const [type, spent] of [['Creature — Assassin', 1], ['Creature — Bear', 5]] as const) {
      const t = table({ hands: [[blade], []], battlefield: [[rule('Assassin spells you cast have freerunning {B}.'), cub('Test Striker', type)], []] });
      fight(t, [['Test Striker', 1]]);
      t.d.run((s) => s.turn.step === 'main2' && s.turn.priority === 0, 100);
      t.sc.state.players[0]!.pool = table({}).sc.state.players[0]!.pool;
      const before = t.sc.state.players[0]!.pool.length;
      t.cast(0, 'Test Blade', (p) => { if (p.body.k !== 'modes') return undefined; const i = p.body.texts.findIndex((x) => /freerunning/.test(x)); return i < 0 ? undefined : { k: 'modes', modes: [i] }; });
      expect(before - t.sc.state.players[0]!.pool.length).toBe(spent);
    }
  });
});

it('cumulative upkeep of one mana or another: either for each age counter (CR 702.24a)', () => {
  const owl = written('Test Owl', 'Creature — Bird', '{1}', 'Cumulative upkeep {W} or {U}', { pt: '1/1' });
  expect(readings(owl)).toStrictEqual(readings(written('Test Owl', 'Creature — Bird', '{1}', 'Cumulative upkeep {W/U}', { pt: '1/1' })));
  expect(owl.extra.map((a) => ({ ...a, span: null }))).toStrictEqual(written('Test Owl', 'Creature — Bird', '{1}', 'Cumulative upkeep {W/U}', { pt: '1/1' }).extra.map((a) => ({ ...a, span: null })));
});

it('leaves by hand what is given in words the reader does not know', () => {
  for (const text of ['Creatures you control have outlast {2} or {G}.', 'Creatures you control have extort twice.', 'Creatures you control have toxic value 2.'])
    expect(readings(written('Test Odd', 'Enchantment', '{1}', text)), text).not.toContain('understood');
});
