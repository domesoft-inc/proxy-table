// What a permanent was as it left ("if it was enchanted or equipped") and historic cards played from the library or graveyard,
// from card text to the table.
import { describe, expect, it } from 'vitest';
import type { CardSpec, ScenarioOptions } from './testing/scenario.js';
import { basic } from './testing/scenario.js';
import type { PlayTable } from './testing/play.js';
import { aimAt, playTable, readCard, readings, written } from './testing/play.js';
import { playableActions } from './casting.js';
import { explainAbility } from './text/explain.js';

const woods = Array.from({ length: 10 }, (_x, i) => basic('Forest', 'Spare Wood ' + i));
const table = (opts: ScenarioOptions): PlayTable => playTable({ libraries: [woods, woods], ...opts });
const rule = (text: string): CardSpec => readCard('Test Ledger', 'Enchantment', '{1}', text);
const cub = (name: string, type = 'Creature — Bear'): CardSpec => readCard(name, type, '{G}', '', '2/2');
const murder = readCard('Test Murder', 'Instant', '{B}', 'Destroy target creature.');
const blade = readCard('Test Blade', 'Artifact — Equipment', '{1}', 'Equipped creature gets +2/+0.\nEquip {1}');
const mark = readCard('Test Mark', 'Enchantment — Aura', '{W}', 'Enchant creature\nEnchanted creature gets +1/+1.');
const could = (t: PlayTable, name: string): boolean => playableActions(t.sc.state, t.sc.lib, 0).some((h) => h.obj === t.sc.id(name) && (h.action.t === 'cast' || h.action.t === 'playLand'));

describe('"If it was enchanted or equipped" (CR 608.2h, 603.10a)', () => {
  const smith = readCard('Test Smith', 'Creature — Dwarf', '{R}', "Whenever another nontoken creature you control dies, if it was enchanted or equipped, return it to its owner's hand.", '1/1');
  it('asks what was attached to it as it died', () => {
    for (const [on, back] of [[blade, true], [mark, true], [null, false]] as const) {
      const t = table({ hands: [[murder], []], battlefield: [[smith, cub('Test Bear'), cub('Test Cub'), ...(on ? [on] : [])], []] });
      if (on) t.sc.find(on.card.name).attachedTo = { obj: t.sc.id('Test Bear') };
      t.cast(0, 'Test Murder', aimAt(['Test Bear']));
      expect(t.sc.find('Test Bear').zone).toBe(back ? 'hand' : 'graveyard');
    }
  });
  it('of what is still there it asks what is attached now', () => {
    const skald = readCard('Test Skald', 'Creature — Dwarf', '{R}', "Whenever this creature becomes tapped, if it's enchanted or equipped, you gain 1 life.", '1/1');
    for (const worn of [true, false]) {
      const t = table({ hands: [[readCard('Test Twist', 'Instant', '{U}', 'Tap target creature.')], []], battlefield: [[skald, cub('Test Bear'), blade], []] });
      t.sc.find('Test Blade').attachedTo = { obj: t.sc.id(worn ? 'Test Skald' : 'Test Bear') };
      t.cast(0, 'Test Twist', aimAt(['Test Skald']));
      expect(t.life(0)).toBe(worn ? 41 : 40);
    }
  });
  it('"if that creature was a Goblin ... instead" asks about what died, never about the card itself (CR 608.2c)', () => {
    const chief = readCard('Test Chief', 'Creature — Orc', '{R}', 'Whenever another creature you control dies, put a +1/+1 counter on Test Chief. If that creature was a Goblin or Orc, put two +1/+1 counters on Test Chief instead.', '1/1');
    for (const [type, n] of [['Creature — Goblin', 2], ['Creature — Bear', 1]] as const) {
      const t = table({ hands: [[murder], []], battlefield: [[chief, cub('Test Bear', type)], []] });
      t.cast(0, 'Test Murder', aimAt(['Test Bear']));
      expect(t.sc.find('Test Chief').counters, type).toStrictEqual({ '+1/+1': n });
    }
  });
  it('"if it was historic" (CR 700.6)', () => {
    const ward = readCard('Test Ward', 'Enchantment — Aura', '{U}', 'Enchant permanent\nWhen enchanted permanent leaves the battlefield, if it was historic, draw two cards.');
    for (const [type, n] of [['Legendary Creature — Bear', 2], ['Creature — Bear', 0]] as const) {
      const t = table({ hands: [[murder], []], battlefield: [[ward, cub('Test Bear', type)], []] });
      t.sc.find('Test Ward').attachedTo = { obj: t.sc.id('Test Bear') };
      t.cast(0, 'Test Murder', aimAt(['Test Bear']));
      expect(t.hand(0).length).toBe(n);
    }
  });
});

describe('Historic cards from the library and the graveyard (CR 700.6, 601.2a, 305.1)', () => {
  const glass = readCard('Test Glass', 'Artifact', '{4}', 'You may look at the top card of your library any time.\nYou may play historic lands and cast historic spells from the top of your library.');
  const keep = basic('Forest', 'Test Keep');
  it('from the top of the library only what is historic', () => {
    const legend: CardSpec = readCard('Test Hall', 'Legendary Land', '', '{T}: Add {C}.');
    for (const [top, can] of [[blade, true], [cub('Test Hero', 'Legendary Creature — Bear'), true], [legend, true], [cub('Test Bear'), false], [keep, false]] as const) {
      const t = table({ battlefield: [[glass], []], libraries: [[top, ...woods], woods] });
      expect(could(t, top.card.name), top.card.name).toBe(can);
    }
  });
  it('one a turn from the graveyard, and what it gains', () => {
    const doctor = rule('Once during each of your turns, you may play a historic land or cast a historic permanent spell from your graveyard. If you do, it gains "If ~ would leave the battlefield, exile it instead of putting it anywhere else."');
    expect(explainAbility(doctor.extra[0]!)).toContain('you may play a historic permanent card from your graveyard. If you do, it gains');
    const hero = cub('Test Hero', 'Legendary Creature — Bear');
    const song = readCard('Test Song', 'Legendary Sorcery', '{G}', 'You gain 1 life.');
    const t = table({ hands: [[murder], []], battlefield: [[doctor], []], graveyards: [[hero, blade, cub('Test Bear'), song], []] });
    expect(['Test Hero', 'Test Blade', 'Test Bear', 'Test Song'].map((n) => could(t, n))).toStrictEqual([true, true, false, false]);
    t.cast(0, 'Test Hero');
    expect([t.sc.find('Test Hero').zone, could(t, 'Test Blade')]).toStrictEqual(['battlefield', false]);
    t.cast(0, 'Test Murder', aimAt(['Test Hero']));
    expect(t.sc.find('Test Hero').zone).toBe('exile');
  });
  it('a historic land takes the one use of the turn too, and gains the same', () => {
    const doctor = rule('Once during each of your turns, you may play a historic land or cast a historic permanent spell from your graveyard. If you do, it gains "If ~ would leave the battlefield, exile it instead of putting it anywhere else."');
    const hall = readCard('Test Hall', 'Legendary Land', '', '{T}: Add {C}.');
    const t = table({ hands: [[readCard('Test Wave', 'Instant', '{U}', "Return target permanent to its owner's hand.")], []], battlefield: [[doctor], []], graveyards: [[hall, basic('Forest', 'Test Keep'), blade], []] });
    expect([could(t, 'Test Hall'), could(t, 'Test Keep')]).toStrictEqual([true, false]);
    t.d.act(0, { t: 'playLand', obj: t.sc.id('Test Hall'), face: 'front' });
    t.settle();
    expect([t.sc.find('Test Hall').zone, could(t, 'Test Blade')]).toStrictEqual(['battlefield', false]);
    t.cast(0, 'Test Wave', aimAt(['Test Hall']));
    expect(t.sc.find('Test Hall').zone).toBe('exile');
  });
});

describe('What stays by hand', () => {
  it('other places and other conditions', () => {
    for (const text of ['You may play lands and cast historic spells from the middle of your library.', 'Whenever a creature dies, if it was enchanted or bewildered, draw a card.'])
      expect(readings(written('Test Odd', 'Enchantment', '{1}', text)), text).not.toContain('understood');
  });
});
