// What a player cast and from where (CR 601.2a), creature cards put into a graveyard, cards looked at while
// scrying (CR 701.22), a hand filled up to a number, and mana that somebody else adds (CR 106.4).
import { describe, expect, it } from 'vitest';
import { basic } from './testing/scenario.js';
import { both, countNamed, fight, pick, playTable, readCard } from './testing/play.js';

const bear = (name: string, text = '', pt = '2/2'): ReturnType<typeof readCard> => readCard(name, 'Creature — Bear', '{G}', text, pt);
const witness = (text: string): ReturnType<typeof readCard> => readCard('Test Witness', 'Enchantment', '{1}', text);
const spell = (name: string, text: string): ReturnType<typeof readCard> => readCard(name, 'Sorcery', '{R}', text);
const toEnd = (t: ReturnType<typeof playTable>): void => { t.d.run((s) => s.turn.step === 'cleanup' || s.turn.active === 1); };

describe('spells cast this turn', () => {
  const quiet = "At the beginning of your end step, if you haven't cast a spell from your hand this turn, you gain 5 life.";
  it('from your hand, or none', () => {
    for (const cast of [false, true]) {
      const t = playTable({ hands: [[spell('Test Spark', 'You gain 1 life.')], []], battlefield: [[witness(quiet)], []] });
      if (cast) t.cast(0, 'Test Spark');
      toEnd(t);
      expect(t.life(0)).toBe(cast ? 41 : 45);
    }
  });
  it('from a graveyard is not from your hand', () => {
    const t = playTable({ graveyards: [[spell('Test Spark', 'You gain 1 life.\nFlashback {R}')], []], battlefield: [[witness(quiet), readCard('Test Watcher', 'Enchantment', '{1}', "At the beginning of your end step, if you've cast a spell from anywhere other than your hand this turn, you gain 10 life.")], []] });
    t.cast(0, 'Test Spark');
    toEnd(t);
    expect(t.life(0)).toBe(56);
  });
  it('for each of them, and a creature and a noncreature spell', () => {
    const t = playTable({ hands: [[spell('Test Spark', 'You gain 1 life.'), bear('Test Bear', "When Test Bear enters, you gain 10 life for each spell you've cast this turn. If you've cast both a creature spell and a noncreature spell this turn, draw a card.")], []], libraries: [[bear('Test Cub')], []] });
    t.cast(0, 'Test Spark');
    t.cast(0, 'Test Bear');
    expect([t.life(0), t.hand(0).length]).toStrictEqual([61, 1]);
  });
});

describe('cards', () => {
  it('a creature card put into your graveyard from anywhere', () => {
    const text = 'At the beginning of your end step, if a creature card was put into your graveyard from anywhere this turn, you gain 5 life.';
    for (const [top, life] of [[bear('Test Cub'), 45], [basic('Forest'), 40]] as const) {
      const t = playTable({ hands: [[spell('Test Grind', 'Mill a card.')], []], battlefield: [[witness(text)], []], libraries: [[top], []] });
      t.cast(0, 'Test Grind');
      toEnd(t);
      expect(t.life(0)).toBe(life);
    }
  });
  it('an ability that resolved is no card in a graveyard (CR 113.1)', () => {
    const text = 'At the beginning of your end step, you gain X life, where X is the number of cards put into your graveyard from anywhere this turn.';
    for (const [spells, life] of [[['Test Spark'], 42], [[], 40]] as const) {
      const t = playTable({ hands: [[spell('Test Spark', 'You gain 1 life.')], []], battlefield: [[witness(text), bear('Test Cub', 'At the beginning of your upkeep, scry 1.'), bear('Test Elk', 'At the beginning of combat on your turn, scry 1.')], []], libraries: [[basic('Forest')], []] });
      for (const s of spells) t.cast(0, s);
      toEnd(t);
      expect(t.life(0)).toBe(life);
    }
  });
  it('fewer than three in hand: up to three', () => {
    const lib = ['A', 'B', 'C', 'D', 'E'].map((x) => bear('Test ' + x));
    const t = playTable({ hands: [[spell('Test Fill', 'If you have fewer than three cards in hand, draw cards equal to the difference.'), bear('Test Bear')], []], libraries: [lib, []] });
    t.cast(0, 'Test Fill');
    expect(t.hand(0).length).toBe(3);
  });
  it('as many as were looked at, never more than there were', () => {
    const lib = [bear('Test A'), bear('Test B')];
    const t = playTable({ hands: [[spell('Test Omen', 'Scry 3.')], []], libraries: [lib, []], battlefield: [[witness('Whenever you scry, you gain 5 life for each card looked at while scrying this way.'), bear('Test Bear', 'Whenever you scry, put a +1/+1 counter on each of up to X target creatures, where X is the number of cards looked at while scrying this way.')], [bear('Test Ox'), bear('Test Elk')]] });
    const maxes: number[] = [];
    t.cast(0, 'Test Omen', both((p) => { if (p.body.k === 'targets') maxes.push(...p.body.reqs.map((r) => r.max)); return undefined; }, pick()));
    expect([t.life(0), maxes]).toStrictEqual([50, [2]]);
  });
  it('found cards on top in the order of the choice, the first one highest', () => {
    const lib = [basic('Forest'), bear('Test A'), bear('Test B'), basic('Island')];
    const t = playTable({ hands: [[spell('Test Call', 'Search your library for up to three creature cards, reveal them, then shuffle and put those cards on top in any order.')], []], libraries: [lib, []] });
    const texts: string[] = [];
    t.cast(0, 'Test Call', (p) => {
      if (p.body.k !== 'chooseObjects') return undefined;
      texts.push(p.body.text);
      const named = (name: string): string => (p.body.k === 'chooseObjects' ? p.body.from : []).find((id) => t.names([id])[0] === name) as string;
      return { k: 'chooseObjects', objs: [named('Test B'), named('Test A')] };
    });
    expect(t.names([...(t.sc.state.zones.library[0] ?? [])].reverse().slice(0, 2))).toStrictEqual(['Test B', 'Test A']);
    expect(texts.join()).toContain('the first one you choose on top');
  });
  it('when you do, after a mill', () => {
    const t = playTable({ libraries: [[basic('Forest')], []], battlefield: [[bear('Test Bear', 'Whenever Test Bear attacks, mill a card. When you do, return target land card from your graveyard to the battlefield tapped.')], []] });
    fight(t, [['Test Bear', 1]]);
    expect(t.sc.find('Forest').zone).toBe('battlefield');
  });
});

describe('you and another player', () => {
  it('each creates a token; each gains that much life', () => {
    const t = playTable({ battlefield: [[bear('Test Bear', 'Whenever Test Bear deals combat damage to a player, you and that player each create a Treasure token.\nWhenever Test Bear deals combat damage to a player, you and that player each gain that much life.')], []] });
    fight(t, [['Test Bear', 1]]);
    expect([t.life(0), t.life(1), countNamed(t, 'Treasure')]).toStrictEqual([42, 40, 2]);
  });
  it('mana goes to the player who cast the spell', () => {
    const t = playTable({ hands: [[bear('Test Cub')], []], battlefield: [[], [witness('Whenever a player casts a creature spell, that player adds {G}.')]] });
    const got = t.cast(0, 'Test Cub').flatMap(({ e }) => (e.k === 'mana' && e.by === 1 ? [[e.seat, ...e.added]] : []));
    expect(got).toStrictEqual([[0, 'G']]);
  });
});
