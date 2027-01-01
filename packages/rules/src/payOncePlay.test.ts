// "You may pay X life, where X is ... . Do this only once each turn" (CR 107.3c, 603.2h), a card cast from
// the graveyard for a card discarded as well (CR 118.8, 601.2f), one or more opponents losing life, colours
// among permanents and spells cast (CR 105.2), and "non-Aura enchantment" as one of a list (CR 205.3).
import { describe, expect, it } from 'vitest';
import { countersOf, countNamed, playTable, readCard, readings, say, written, type Chooser } from './testing/play.js';
import { basic, creature, placed } from './testing/scenario.js';

const sage = () => readCard('Test Sage', 'Creature — Wizard', '{1}{W}', "Whenever you cast a noncreature spell, you may pay X life, where X is that spell's mana value. If you do, create a 1/1 colorless Hero creature token and put X +1/+1 counters on it. Do this only once each turn.", '2/2');
const robot = () => readCard('Test Robot', 'Creature — Robot', '{1}', 'Flying\nYou may cast this card from your graveyard by discarding a card in addition to paying its other costs.', '2/2');
const seer = () => readCard('Test Seer', 'Creature — Wizard', '{1}{B}', 'Whenever one or more opponents lose life, you may cast target instant or sorcery card from your graveyard. If that spell would be put into your graveyard, exile it instead. Do this only once each turn.', '2/2');
const family = () => readCard('Test Family', 'Instant', '{W}', "You draw X cards and gain X life, where X is the number of colors among permanents you control and spells you've cast this turn.");
const steed = () => readCard('Test Steed', 'Sorcery', '{W}', 'Return target artifact, creature, or non-Aura enchantment card from your graveyard to the battlefield.');
const sorcery = (name: string, cost: string, text: string) => readCard(name, 'Sorcery', cost, text);
const lands = (...names: string[]) => names.map((n) => placed(basic(n as 'Island'), {}));
const cards = (n: number) => Array.from({ length: n }, () => basic('Island'));

describe('pay X life, once each turn', () => {
  const start = () => playTable({ battlefield: [[placed(sage(), {}), ...lands('Island', 'Island', 'Island', 'Island', 'Island', 'Island')], []],
    hands: [[sorcery('Test Three', '{2}{U}', 'You gain 1 life.'), sorcery('Test Two', '{1}{U}', 'You gain 1 life.')], []] });
  it('the mana value of the spell is paid and is the X of the counters', () => {
    const t = start(); const before = t.life(0);
    t.cast(0, 'Test Three', say(true));
    expect(t.life(0)).toBe(before - 3 + 1);
    expect(countersOf(t, 'Hero')).toBe(3);
    t.cast(0, 'Test Two', say(true));
    expect(t.life(0)).toBe(before - 3 + 2);
    expect(countNamed(t, 'Hero')).toBe(1);
  });
  it('declined, it may still be done for the next spell', () => {
    const t = start(); const before = t.life(0);
    t.cast(0, 'Test Three', say(false));
    expect(countNamed(t, 'Hero')).toBe(0);
    t.cast(0, 'Test Two', say(true));
    expect(t.life(0)).toBe(before - 2 + 2);
    expect(countersOf(t, 'Hero')).toBe(2);
  });
});

describe('cast from the graveyard by discarding a card as well', () => {
  it('costs the mana and a card from hand', () => {
    const t = playTable({ battlefield: [lands('Island'), []], hands: [[basic('Swamp')], []], graveyards: [[robot()], []] });
    t.cast(0, 'Test Robot');
    expect(countNamed(t, 'Test Robot')).toBe(1);
    expect(t.hand(0)).toHaveLength(0);
  });
  it('not with an empty hand', () => {
    const t = playTable({ battlefield: [lands('Island'), []], graveyards: [[robot()], []] });
    expect(() => t.cast(0, 'Test Robot')).toThrow();
  });
});

describe('one or more opponents lose life', () => {
  it('once for all of them, cast from the graveyard and exiled; once each turn', () => {
    const t = playTable({ players: 3, battlefield: [[placed(seer(), {}), ...lands('Swamp', 'Swamp', 'Swamp', 'Swamp')], [], []],
      hands: [[sorcery('Test Drain', '{B}', 'Each opponent loses 1 life.')], [], []], graveyards: [[sorcery('Test Old', '{B}', 'You gain 5 life.')], [], []] });
    let offers = 0; const before = t.life(0);
    const yes: Chooser = (p) => { if (p.body.k !== 'yesNo') return undefined; offers += 1; return { k: 'yesNo', yes: true }; };
    t.cast(0, 'Test Drain', yes);
    expect(offers).toBe(1);
    expect(t.life(0)).toBe(before + 5);
    expect(t.names(t.sc.state.zones.exile)).toStrictEqual(['Test Old']);
  });
});

describe('colors among permanents and spells cast this turn', () => {
  it('each color once, the spell itself and those cast before it counted', () => {
    const t = playTable({ battlefield: [[placed(creature('Test Elf', '{G}', 1, 1), {}), ...lands('Plains', 'Mountain')], []],
      hands: [[sorcery('Test Spark', '{R}', 'You gain 0 life.'), family()], []], libraries: [cards(9), []] });
    t.cast(0, 'Test Spark');
    const before = t.life(0);
    t.cast(0, 'Test Family');
    expect(t.hand(0)).toHaveLength(3);   // green, red, white
    expect(t.life(0)).toBe(before + 3);
  });
});

describe('non-Aura enchantment in a list', () => {
  const aura = () => readCard('Test Aura', 'Enchantment — Aura', '{W}', 'Enchant creature\nEnchanted creature gets +1/+1.');
  const shrine = () => readCard('Test Shrine', 'Enchantment', '{W}', 'Creatures you control get +1/+1.');
  const offered = (yard: ReturnType<typeof aura>[]) => {
    const t = playTable({ battlefield: [lands('Plains'), []], hands: [[steed()], []], graveyards: [yard, []] });
    let from: string[] = [];
    t.cast(0, 'Test Steed', (p) => { if (p.body.k === 'targets') from = JSON.stringify(p.body).match(/"obj":"[^"]+"/g)?.map((m) => t.names([m.slice(7, -1)])[0]!) ?? []; return undefined; });
    return [...new Set(from)].sort();
  };
  it('the Aura is no target, everything else on the list is', () => {
    expect(offered([aura(), shrine(), creature('Test Elf', '{G}', 1, 1), basic('Island')])).toStrictEqual(['Test Elf', 'Test Shrine']);
  });
});

describe('near misses stay with the players', () => {
  it.each([
    'Whenever you cast a noncreature spell, you may pay X life. If you do, draw a card.',
    'Whenever one or more opponents lose life, exile it.',
    'You may cast this card from your graveyard by juggling a card in addition to paying its other costs.',
  ])('%s', (text) => {
    expect(readings(written('Test Odd', 'Creature — Bird', '{3}{U}', text, { pt: '2/2' }))).toStrictEqual(['none']);
  });
});
