// Trigger events only a few cards print (text/grammar/eventsScarce.ts, explainScarce.ts; CR 603.2), from card text to the table.
import { describe, expect, it } from 'vitest';

import { advance } from './testing/advance.js';
import type { PlayTable } from './testing/play.js';
import { aimAt, countersOf, fight, playedWhole, readings, written } from './testing/play.js';
import { basic, creature } from './testing/scenario.js';
import type { CardSpec, ScenarioOptions } from './testing/scenario.js';
import { explainAbility } from './text/explain.js';

const wood = (tag: string): CardSpec[] => Array.from({ length: 12 }, (_x, i) => basic('Forest', tag + i));
/** An enchantment that gains its controller 1 life each time. */
const bell = (event: string): CardSpec => written('Test Bell', 'Enchantment', '{1}', event + ', you gain 1 life.');
const table = (mine: CardSpec[], theirs: CardSpec[] = [], more: ScenarioOptions = {}): PlayTable => {
  for (const c of [...mine, ...theirs]) expect(readings(c).filter((r) => r !== 'understood')).toEqual([]);
  return playedWhole({ battlefield: [mine, theirs], libraries: [wood('A'), wood('B')], turn: { active: 0, step: 'main1', priority: 0 }, ...more });
};
/** How often the bell rang while this was done. */
const rings = (t: PlayTable, seat: 0 | 1, go: () => void): number => { const before = t.life(seat); go(); return t.life(seat) - before; };

describe('the events are read, and said as the card says them', () => {
  it.each([
    'Whenever the first noncreature spell of a turn is cast',
    'Whenever you cast your first instant or sorcery spell from your graveyard each turn',
    'Whenever you activate a boast ability',
    'Whenever you activate an eternalize or embalm ability',
    "Whenever you activate Test Bell's outlast ability",
    'Whenever equipped creature blocks two or more creatures',
    'Whenever an artifact you control is sacrificed or destroyed',
    'Whenever the final chapter ability of a Saga you control triggers',
    'Whenever you attack with creatures with total power 8 or greater for the first time each turn',
    'Whenever you put one or more +1/+1 counters on one or more other creatures you control',
    'Whenever one or more other permanents phase out',
    'Whenever Test Bell deals damage to one or more creatures',
    'Whenever Test Bell deals combat damage to one or more blocking creatures',
    'Whenever a source an opponent controls deals damage to you or a permanent you control',
    'Whenever one or more cards are put into exile from graveyards and/or the battlefield during your turn',
    'Whenever one or more other cards are put into exile from anywhere',
    'Whenever a land you control enters from anywhere other than your hand',
  ])('%s', (event) => {
    const card = bell(event);
    expect(readings(card)).toEqual(['understood']);
    const said = explainAbility(card.extra[0]!).toLowerCase();
    for (const word of ['first', 'boast', 'embalm', 'outlast', 'blocks 2', 'destroyed', 'final chapter', 'phase out', 'one or more', 'you or a', 'graveyards and/or', 'anywhere', 'blocking']) {
      if (event.toLowerCase().replace('two', '2').includes(word)) expect(said).toContain(word);
    }
  });
});

describe('the events at the table', () => {
  const draw = (n: number): CardSpec => written('Test Ritual ' + n, 'Sorcery', '{1}', 'Draw a card.');
  it('the first noncreature spell of a turn, whoever casts it; a creature spell does not count', () => {
    const t = table([], [bell('Whenever the first noncreature spell of a turn is cast')], { hands: [[draw(1), draw(2), creature('Test Ox', '{1}', 2, 2)], []] });
    expect(rings(t, 1, () => t.cast(0, 'Test Ox'))).toBe(0);
    expect(rings(t, 1, () => t.cast(0, 'Test Ritual 1'))).toBe(1);
    expect(rings(t, 1, () => t.cast(0, 'Test Ritual 2'))).toBe(0);
  });
  it('the first sorcery from the graveyard each turn: one from hand before it does not use it up', () => {
    const back = (n: number): CardSpec => written('Test Echo ' + n, 'Sorcery', '{1}', 'Draw a card.\nFlashback {1}');
    const t = table([bell('Whenever you cast your first instant or sorcery spell from your graveyard each turn')], [], { hands: [[draw(1)], []], graveyards: [[back(1), back(2)], []] });
    expect(rings(t, 0, () => t.cast(0, 'Test Ritual 1'))).toBe(0);
    expect(rings(t, 0, () => t.cast(0, 'Test Echo 1'))).toBe(1);
    expect(rings(t, 0, () => t.cast(0, 'Test Echo 2'))).toBe(0);
  });
  it('a boast ability, and no other (CR 702.142)', () => {
    const bard = written('Test Bard', 'Creature — Human Warrior', '{R}', 'Boast — {0}: Draw a card.\n{0}: Draw a card.', { pt: '2/2' });
    const t = table([bell('Whenever you activate a boast ability'), bard]);
    fight(t, [['Test Bard', 1]]);
    expect(rings(t, 0, () => t.activate(0, 'Test Bard', 1))).toBe(0);
    expect(rings(t, 0, () => t.activate(0, 'Test Bard', 0))).toBe(1);
  });
  it('an embalm ability (CR 702.128), and the outlast ability of a creature itself (CR 702.107)', () => {
    const cat = written('Test Cat', 'Creature — Cat', '{W}', 'Embalm {1}', { pt: '1/1' });
    const monk = written('Test Monk', 'Creature — Human Monk', '{W}', 'Outlast {1}\nWhenever you activate Test Monk\'s outlast ability, you gain 3 life.', { pt: '1/1' });
    const t = table([bell('Whenever you activate an eternalize or embalm ability'), monk], [], { graveyards: [[cat], []] });
    expect(rings(t, 0, () => t.activate(0, 'Test Cat', 1))).toBe(1);
    expect(rings(t, 0, () => t.activate(0, 'Test Monk', 0))).toBe(3);
    expect(countersOf(t, 'Test Monk')).toBe(1);
  });
  it.each([[2, 1], [1, 0]] as const)('blocks two or more creatures: %i attackers', (n, want) => {
    const wall = written('Test Wall', 'Creature — Wall', '{1}', 'Test Wall can block an additional creature each combat.\nWhenever Test Wall blocks two or more creatures, you gain 1 life.', { pt: '0/9' });
    const t = table([creature('Test Ox', '{1}', 2, 2), creature('Test Elk', '{1}', 2, 2)], [wall]);
    const herd = ['Test Ox', 'Test Elk'].slice(0, n).map((name) => t.sc.id(name));
    expect(rings(t, 1, () => advance(t, (g) => g.turn.step === 'main2', (p) => (p.body.k === 'attackers' ? { k: 'attackers', attacks: herd.map((id) => ({ id, target: { player: 1 } })) }
      : p.body.k === 'blockers' ? { k: 'blockers', blocks: [{ id: t.sc.id('Test Wall'), attackers: herd }] } : undefined)))).toBe(want);
  });
  it('sacrificed or destroyed', () => {
    const rock = (n: number): CardSpec => written('Test Rock ' + n, 'Artifact', '{1}', 'Sacrifice Test Rock ' + n + ': Draw a card.');
    const t = table([bell('Whenever an artifact you control is sacrificed or destroyed'), rock(1), rock(2), rock(3)], [], { hands: [[written('Test Smash', 'Sorcery', '{1}', 'Destroy target artifact.'), written('Test Lift', 'Sorcery', '{1}', 'Exile target artifact.')], []] });
    expect(rings(t, 0, () => t.activate(0, 'Test Rock 1', 0))).toBe(1);
    expect(rings(t, 0, () => t.cast(0, 'Test Smash', aimAt(['Test Rock 2'])))).toBe(1);
    expect(rings(t, 0, () => t.cast(0, 'Test Lift', aimAt(['Test Rock 3'])))).toBe(0);
  });
  it('the final chapter of a Saga (CR 714.2d), not an earlier one', () => {
    const saga = written('Test Saga', 'Enchantment — Saga', '{1}', 'I — Draw a card.\nII — Draw a card.');
    const t = table([bell('Whenever the final chapter ability of a Saga you control triggers')], [], { hands: [[saga, written('Test Page', 'Sorcery', '{1}', 'Put a lore counter on target Saga you control.')], []] });
    expect(rings(t, 0, () => t.cast(0, 'Test Saga'))).toBe(0);
    expect(rings(t, 0, () => t.cast(0, 'Test Page', aimAt(['Test Saga'])))).toBe(1);
  });
  it('counters on several creatures at once ring once', () => {
    const grow = written('Test Rain', 'Sorcery', '{1}', 'Put a +1/+1 counter on each creature you control.');
    const t = table([bell('Whenever you put one or more +1/+1 counters on one or more other creatures you control'), creature('Test Ox', '{1}', 2, 2), creature('Test Elk', '{1}', 2, 2)], [], { hands: [[grow], []] });
    expect(rings(t, 0, () => t.cast(0, 'Test Rain'))).toBe(1);
  });
  it('several phase out at once: once', () => {
    const t = table([bell('Whenever one or more other permanents phase out'), creature('Test Ox', '{1}', 2, 2), creature('Test Elk', '{1}', 2, 2)], [], { hands: [[written('Test Mist', 'Instant', '{1}', 'Creatures you control phase out.')], []] });
    expect(rings(t, 0, () => t.cast(0, 'Test Mist'))).toBe(1);
  });
  it('damage to several creatures at once rings once', () => {
    const drake = written('Test Drake', 'Creature — Drake', '{1}', '{1}: Test Drake deals 1 damage to each other creature.\nWhenever Test Drake deals damage to one or more creatures, you gain 1 life.', { pt: '3/3' });
    const t = table([drake, creature('Test Ox', '{1}', 2, 2)], [creature('Test Elk', '{1}', 2, 2)]);
    expect(rings(t, 0, () => t.activate(0, 'Test Drake', 0))).toBe(1);
  });
  it('damage to you or a permanent of yours by an opponent, each time', () => {
    const bolt = (n: number): CardSpec => written('Test Bolt ' + n, 'Instant', '{1}', 'Test Bolt ' + n + ' deals 1 damage to any target.');
    const t = table([], [bell('Whenever a source an opponent controls deals damage to you or a permanent you control'), creature('Test Elk', '{1}', 2, 2)], { hands: [[bolt(1), bolt(2), bolt(3)], []] });
    expect(rings(t, 1, () => t.cast(0, 'Test Bolt 1', aimAt([1])))).toBe(0);   // 1 lost, 1 gained
    expect(rings(t, 1, () => t.cast(0, 'Test Bolt 2', aimAt(['Test Elk'])))).toBe(1);
    expect(rings(t, 1, () => t.cast(0, 'Test Bolt 3', aimAt([0])))).toBe(0);
  });
  it('cards exiled from graveyards or the battlefield, once for all of them; not one from a hand', () => {
    const sweep = written('Test Broom', 'Sorcery', '{1}', "Exile target player's graveyard.");
    const t = table([bell('Whenever one or more cards are put into exile from graveyards and/or the battlefield during your turn'), creature('Test Ox', '{1}', 2, 2)], [],
      { hands: [[sweep, written('Test Lift', 'Sorcery', '{1}', 'Exile target creature.')], []], graveyards: [[], [creature('Test Elk', '{1}', 2, 2), creature('Test Hen', '{1}', 1, 1)]] });
    expect(rings(t, 0, () => t.cast(0, 'Test Broom', aimAt([1])))).toBe(1);
    expect(rings(t, 0, () => t.cast(0, 'Test Lift', aimAt(['Test Ox'])))).toBe(1);
  });
  it('a land from the library, not one from hand', () => {
    const t = table([bell('Whenever a land you control enters from anywhere other than your hand')], [], { hands: [[written('Test Seed', 'Sorcery', '{1}', 'Mill a card, then put a land card milled this way onto the battlefield.'), basic('Plains', 'P')], []] });
    expect(rings(t, 0, () => { t.d.act(0, { t: 'playLand', obj: t.sc.id('P'), face: 'front' }); t.settle(); })).toBe(0);
    expect(rings(t, 0, () => t.cast(0, 'Test Seed'))).toBe(1);
  });
  it('attacks with total power 8 or greater: one attack of 9 rings, one of 7 does not', () => {
    for (const [power, want] of [[5, 1], [3, 0]] as const) {
      const t = table([bell('Whenever you attack with creatures with total power 8 or greater for the first time each turn'), creature('Test Ox', '{1}', power, 2), creature('Test Elk', '{1}', 4, 2)]);
      expect(rings(t, 0, () => fight(t, [['Test Ox', 1], ['Test Elk', 1]]))).toBe(want);
    }
  });
});

describe('other words for what was known', () => {
  const read = (text: string, pt?: string): string[] => readings(written('Test Thing', pt ? 'Creature — Ox' : 'Enchantment', '{1}', text, pt ? { pt } : {}));
  it.each([
    ['At the beginning of your upkeep, sacrifice Test Thing unless you mill two cards.'],
    ['Whenever you cast an artifact spell, Test Thing becomes an artifact creature and gets +2/+2 until end of turn.'],
    ['Whenever Test Thing attacks, it gets +1/+0 until end of turn for each other attacking Test Thing.'],
    ["Whenever Test Thing attacks, target creature can't block this combat."],
    ['Whenever Test Thing deals combat damage to defending player, draw a card.'],
    ['Whenever you cycle Test Thing or cycle another card while Test Thing is on the battlefield, draw a card.'],
    ['Whenever you scry, choose one and Test Thing gets +1/+1 until end of turn.\n• Draw a card.\n• You gain 2 life.'],
  ])('%s', (text) => { expect(read(text, '2/2')).toEqual(text.includes(' or cycle another ') ? ['understood', 'understood'] : ['understood']); });
  it('"activate only as a sorcery" after one of two things to do is said of the whole ability (CR 602.5d)', () => {
    const body = (text: string): unknown => { const a = written('Test Thing', 'Artifact', '{1}', text).extra[0]!; return a.kind === 'activated' ? [a.conf, a.timing, a.limit, a.cond?.c] : a.kind; };
    expect(body('{1}: Put a lore counter on target Saga you control or remove one from it. Activate only as a sorcery.')).toEqual(['understood', 'sorcery', undefined, undefined]);
    expect(body('Boast — {1}: Put a lore counter on target Saga you control or remove one from it.')).toEqual(['understood', 'instant', 'oncePerTurn', 'attacked']);
  });
  it('two cards are milled, or it is sacrificed', () => {
    for (const yes of [true, false]) {
      const t = table([written('Test Thing', 'Enchantment', '{1}', 'Whenever you gain life, sacrifice Test Thing unless you mill two cards.')], [], { hands: [[written('Test Balm', 'Sorcery', '{1}', 'You gain 2 life.')], []] });
      t.cast(0, 'Test Balm', (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes } : undefined));
      expect([t.sc.state.zones.library[0]!.length, t.names(t.sc.state.zones.battlefield).includes('Test Thing')]).toEqual(yes ? [10, true] : [12, false]);
    }
  });
});
