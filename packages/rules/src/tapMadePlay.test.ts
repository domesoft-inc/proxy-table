// "If you tap a permanent for mana, it produces twice as much of that mana instead" and its kind (tapMade.ts,
// text/grammar/manaMade.ts; CR 106.12b, 605.1b, 614.1a), read from invented card text and played.
import { describe, expect, it } from 'vitest';
import { landsCouldProduce } from './couldProduce.js';
import { playTable, readCard, readings, written, type PlayTable } from './testing/play.js';
import { basic, land, placed } from './testing/scenario.js';

const conf = (text: string, type = 'Enchantment'): string[] => readings(written('Test Sun', type, '{2}', text));
const sun = (text: string, name = 'Test Sun') => readCard(name, 'Enchantment', '{2}', text);
const pool = (t: PlayTable, seat = 0): string => t.sc.state.players[seat]!.pool.map((u) => u.type).sort().join('');
const tap = (t: PlayTable, name: string, choice: number | null = null, seat = 0, ability = 0) => t.d.act(seat, { t: 'manaAbility', obj: t.sc.id(name), ability, choice });
const TWICE = 'If you tap a permanent for mana, it produces twice as much of that mana instead.';
const THRICE = 'If you tap a basic land for mana, it produces three times as much of that mana instead.';
const table = (texts: string[], more: Parameters<typeof playTable>[0] = {}) => playTable({ pools: ['', ''],
  battlefield: [[...texts.map((x, i) => sun(x, 'Test Sun ' + i)), basic('Forest', 'Test Wood'), land('Test Port', ['U', 'W'])], [basic('Forest', 'Test Glade')]], ...more });

describe('reading', () => {
  it.each([
    TWICE, THRICE,
    'If a land is tapped for mana, it produces {B} instead of any other type and amount.',
    'If a land is tapped for two or more mana, it produces {C} instead of any other type and amount.',
    'If a land is tapped for mana, it produces colorless mana instead of any other type.',
    'If a basic land you control is tapped for mana, it produces mana of a color of your choice instead of any other type.',
    'If tapped for mana, Plains produce {R}, Swamps produce {G}, Mountains produce {W}, and Forests produce {B} instead of any other type.',
    'Each spell a player casts costs {1} more to cast for each other spell that player has cast this turn.',
  ])('is read: %s', (text) => expect(conf(text)).toStrictEqual(['understood']));
  it.each([
    'If you tap a permanent for mana, it produces twice as much mana of your choice instead.',
    'If a land is tapped for mana, it produces mana of a color of your choice instead of any other type.',
    'If a land is tapped for mana, it produces {B} instead of any other colour.',
    'If a card is tapped for fun, it produces {B} instead of any other type.',
  ])('is not read: %s', (text) => expect(conf(text)).toStrictEqual(['none']));
  it('is read for one turn, of everybody only', () => {
    expect(conf('Until end of turn, whenever a player taps an Island for mana, that player adds an additional {U}.', 'Instant')).toStrictEqual(['understood']);
    expect(conf('Until end of turn, if a player taps a nonbasic land for mana, it produces colorless mana instead of any other type.', 'Instant')).toStrictEqual(['understood']);
    expect(conf('Until end of turn, whenever a player taps an Island for mana, that player adds an additional card.', 'Instant')).not.toStrictEqual(['understood']);
  });
});

describe('play', () => {
  it('multiplies, once for each such effect, and only what its controller taps', () => {
    const t = table([TWICE, THRICE]);
    tap(t, 'Test Wood');
    expect(pool(t)).toBe('GGGGGG');
    tap(t, 'Test Port', 1);
    expect(pool(t)).toBe('GGGGGGWW');
    t.d.pass(0);
    tap(t, 'Test Glade', null, 1);
    expect(pool(t, 1)).toBe('G');
  });
  it('does not multiply what another ability adds, and leaves abilities without {T} alone', () => {
    const t = table([TWICE, 'Whenever a player taps a land for mana, that player adds an additional {R}.']);
    tap(t, 'Test Wood');
    expect(pool(t)).toBe('GGR');
    const u = playTable({ pools: ['', ''], battlefield: [[sun(TWICE), readCard('Test Altar', 'Artifact', '{2}', 'Sacrifice Test Altar: Add {G}.')], []] });
    tap(u, 'Test Altar');
    expect(pool(u)).toBe('G');
  });
  it('is counted on by a payment', () => {
    const t = table([TWICE], { hands: [[readCard('Test Oak', 'Artifact', '{4}', '')], []] });
    t.cast(0, 'Test Oak');
    expect(t.sc.find('Test Oak').zone).toBe('battlefield');
  });
  it('makes another type of it, and of a lot just one where it says so', () => {
    const rock = readCard('Test Rock', 'Land', '', '{T}: Add {C}{C}.');
    const only = (text: string) => { const t = playTable({ pools: ['', ''], battlefield: [[sun(text), rock, basic('Forest', 'Test Wood')], []] }); tap(t, 'Test Rock'); const a = pool(t); tap(t, 'Test Wood'); return [a, pool(t).replace(a, '')]; };
    expect(only('If a land is tapped for mana, it produces {B} instead of any other type and amount.')).toStrictEqual(['B', 'B']);
    expect(only('If a land is tapped for mana, it produces {B} instead of any other type.')).toStrictEqual(['BB', 'B']);
    expect(only('If a land is tapped for two or more mana, it produces {R} instead of any other type and amount.')).toStrictEqual(['R', 'G']);
  });
  it('offers the colours of a choice, and says what the lands could produce', () => {
    const t = table(['If a basic land you control is tapped for mana, it produces mana of a color of your choice instead of any other type.']);
    expect(landsCouldProduce(t.sc.state, t.sc.lib, 0, { lands: 'you', of: 'color' }).sort()).toStrictEqual(['B', 'G', 'R', 'U', 'W']);
    expect(landsCouldProduce(t.sc.state, t.sc.lib, 1, { lands: 'you', of: 'color' })).toStrictEqual(['G']);
    tap(t, 'Test Wood', 0);
    expect(pool(t)).toBe('W');
  });
  it('multiplies mana whose amount is worked out as it resolves', () => {
    const t = playTable({ pools: ['', ''], battlefield: [[sun(TWICE), placed(readCard('Test Well', 'Artifact', '{2}', '{T}, Remove X charge counters from Test Well: Add X mana of any one color.'), { counters: { charge: 3 } })], []] });
    t.activate(0, 'Test Well', 0, (p) => (p.body.k === 'x' ? { k: 'x', x: 3 } : undefined));
    expect(pool(t)).toMatch(/^(.)\1{5}$/);
  });
  it('lasts for the turn when a spell makes it, for every player', () => {
    const tide = readCard('Test Tide', 'Instant', '{0}', 'Until end of turn, whenever a player taps an Island for mana, that player adds an additional {U}.');
    const t = playTable({ pools: ['', ''], hands: [[tide], []], battlefield: [[basic('Island', 'Test Isle'), basic('Forest', 'Test Wood')], [basic('Island', 'Test Bay')]] });
    t.cast(0, 'Test Tide');
    tap(t, 'Test Isle');
    tap(t, 'Test Wood');
    expect(pool(t)).toBe('GUU');
    t.d.pass(0);
    tap(t, 'Test Bay', null, 1);
    expect(pool(t, 1)).toBe('UU');
    for (let i = 0; i < 40 && t.sc.state.turn.active === 0; i++) { t.settle(); if (t.sc.state.turn.priority !== null) t.d.pass(t.sc.state.turn.priority); }
    expect(t.sc.state.playerRules ?? []).toHaveLength(0);
  });
  it('makes each next spell dearer for the one who casts it', () => {
    const tax = sun('Each spell a player casts costs {1} more to cast for each other spell that player has cast this turn.');
    const zero = (n: string) => readCard(n, 'Instant', '{0}', 'You gain 1 life.');
    const t = playTable({ pools: ['C', ''], battlefield: [[tax], []], hands: [[zero('A'), zero('B'), zero('C')], [zero('D')]] });
    t.cast(0, 'A');
    t.cast(0, 'B');
    expect(pool(t)).toBe('');
    t.d.pass(0);
    t.cast(1, 'D');
    expect(t.sc.find('D').zone).toBe('graveyard');
    expect(() => t.cast(0, 'C')).toThrow();
  });
});
