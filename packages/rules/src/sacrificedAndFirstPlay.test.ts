// What was sacrificed, spoken of by the "When you do" after it (CR 603.12, 608.2h), and cards of a kind
// put into your graveyard for the first time each turn (CR 603.2).
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import type { CardSpec } from './testing/scenario.js';
import { basic, creature, sorcery } from './testing/scenario.js';
import type { PlayTable } from './testing/play.js';
import { aimAt, both, pick, playTable, readCard, readings, written } from './testing/play.js';

const spell = (name: string, text: string): CardSpec => readCard(name, 'Sorcery', '{1}', text);
const zone = (t: PlayTable, name: string): string => t.sc.find(name).zone;

describe('"Sacrifice a creature. When you do, ... the sacrificed creature\'s toughness"', () => {
  const scales = (): CardSpec => spell('Test Scales', "Sacrifice a creature. When you do, all creatures get -X/-X until end of turn, where X is the sacrificed creature's toughness.");
  it('its toughness as it last was, counters included', () => {
    const t = playTable({ hands: [[scales()], []], battlefield: [[creature('Test Ant', '{1}', 1, 2)], [creature('Test Bee', '{1}', 3, 3), creature('Test Cow', '{1}', 4, 4)]] });
    t.sc.find('Test Ant').counters['+1/+1'] = 1;
    t.cast(0, 'Test Scales', pick('Test Ant'));
    expect([zone(t, 'Test Ant'), zone(t, 'Test Bee'), zone(t, 'Test Cow')]).toStrictEqual(['graveyard', 'graveyard', 'battlefield']);
  });
  it('the one sacrificed then, not one sacrificed in between', () => {
    const outlet = readCard('Test Altar', 'Artifact', '{1}', 'Sacrifice a creature: You gain 1 life.');
    const t = playTable({ hands: [[scales()], []], battlefield: [[creature('Test Ant', '{1}', 1, 1), creature('Test Ox', '{1}', 5, 5), outlet], [creature('Test Bee', '{1}', 3, 3)]] });
    t.d.act(0, { t: 'cast', obj: t.sc.id('Test Scales'), face: 'front' });
    // Until the "When you do" ability is on the stack.
    while (zone(t, 'Test Ant') === 'battlefield') {
      const p = t.sc.state.pending?.prompts[0];
      if (!p) { t.d.pass(t.sc.state.turn.priority as number); continue; }
      t.d.act(p.seat, { t: 'answer', prompt: p.id, answer: pick('Test Ant')(p, t) ?? p.default });
    }
    t.activate(0, 'Test Altar', 0, pick('Test Ox'));
    t.settle();
    expect([zone(t, 'Test Ox'), zone(t, 'Test Bee')]).toStrictEqual(['graveyard', 'battlefield']);
  });
  it('nothing to sacrifice: nothing follows', () => {
    const t = playTable({ hands: [[scales()], []], battlefield: [[], [creature('Test Bee', '{1}', 1, 1)]] });
    t.cast(0, 'Test Scales');
    expect(zone(t, 'Test Bee')).toBe('battlefield');
  });
  it('a target of the second ability is chosen after the sacrifice', () => {
    const t = playTable({ hands: [[spell('Test Rite', "Sacrifice a creature. When you do, target creature gets +X/+0 until end of turn, where X is the sacrificed creature's power.")], []], battlefield: [[creature('Test Ant', '{1}', 3, 1), creature('Test Bee', '{1}', 1, 1)], []] });
    t.cast(0, 'Test Rite', both(pick('Test Ant'), aimAt(['Test Bee'])));
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Test Bee')).power).toBe(4);
  });
  it('two sacrificed: "the sacrificed creature" is not one, and is not read', () => {
    for (const s of ["Sacrifice two creatures. When you do, all creatures get -X/-X until end of turn, where X is the sacrificed creature's toughness.", "Draw a card. When you do, you gain life equal to the sacrificed creature's toughness."]) expect(readings(written('Test Odd', 'Sorcery', '{1}', s)), s).toContain('none');
  });
});

describe('"Whenever one or more land cards are put into your graveyard from anywhere for the first time each turn"', () => {
  const crawl = (): CardSpec => readCard('Test Crawl', 'Enchantment', '{2}{G}', 'Whenever one or more land cards are put into your graveyard from anywhere for the first time each turn, you gain 1 life.');
  const mill = (name: string): CardSpec => spell(name, 'Mill two cards.');
  const table = (top: CardSpec[], ...more: CardSpec[]): PlayTable => playTable({ hands: [[mill('Grind One'), mill('Grind Two'), mill('Grind Three'), ...more], []], battlefield: [more.length > 0 ? [] : [crawl()], []], libraries: [top, []] });
  it('once for several at a time, and once a turn', () => {
    const t = table([basic('Forest'), basic('Forest'), basic('Forest'), basic('Forest')]);
    t.cast(0, 'Grind One');
    expect(t.life(0)).toBe(41);
    t.cast(0, 'Grind Two');
    expect(t.life(0)).toBe(41);
  });
  it('other cards do not use the time up', () => {
    const t = table([sorcery('Spare A', '{1}'), sorcery('Spare B', '{1}'), basic('Forest'), basic('Forest')]);
    t.cast(0, 'Grind One');
    expect(t.life(0)).toBe(40);
    t.cast(0, 'Grind Two');
    expect(t.life(0)).toBe(41);
  });
  it('a land put there before the ability was: the first time is over', () => {
    const t = table([basic('Forest'), basic('Forest'), basic('Forest'), basic('Forest')], crawl());
    t.cast(0, 'Grind One');
    t.cast(0, 'Test Crawl');
    t.cast(0, 'Grind Two');
    expect(t.life(0)).toBe(40);
  });
  it('what the log cannot tell is not read', () => {
    for (const s of ['Whenever one or more red cards are put into your graveyard from anywhere for the first time each turn, draw a card.', "Whenever one or more cards are put into an opponent's graveyard from anywhere for the first time each turn, draw a card."]) expect(readings(written('Test Odd', 'Enchantment', '{1}', s)), s).toContain('none');
  });
});
