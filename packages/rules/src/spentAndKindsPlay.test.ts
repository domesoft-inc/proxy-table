// Mana of a color spent on the spell (adamant), "an opponent controls no ...", outlaws, creature types with one
// word for one and many, and keywords opponents' creatures can't have: read and played with invented cards.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { isAutomatic } from './effects.js';
import { compileText } from './text/compile.js';
import { explainAbility } from './text/explain.js';
import { countersOf, countNamed, playTable, readCard, type PlayTable } from './testing/play.js';

const auto = (text: string): boolean => compileText(text).every((a) => a.conf === 'understood' && isAutomatic(a));
const said = (text: string): string => compileText(text).map((a) => explainAbility(a)).join(' ');
const has = (t: PlayTable, name: string, kw: string): boolean => (chars(t.sc.state, t.sc.lib, t.sc.id(name)).keywords as readonly string[]).includes(kw);
const card = (name: string, sub: string, text = ''): ReturnType<typeof readCard> => readCard(name, 'Creature — ' + sub, '{G}', text, '1/1');

describe('reading', () => {
  it.each([
    'If at least three blue mana was spent to cast ~, ~ enters with a +1/+1 counter on it.',
    '~ enters with a +1/+1 counter on it if at least three mana of the same color was spent to cast it.',
    '~ enters tapped and with three charge counters on it.',
    '~ costs {1} less to cast if an opponent controls no basic lands.',
    '~ costs {U} less to cast if an opponent cast two or more spells this turn.',
    'Creatures your opponents control lose flying and can\'t have or gain flying.',
    'Other Merfolk you control get +1/+1.',
    'Other outlaws you control have haste.',
  ])('is read: %s', (text) => expect(auto(text)).toBe(true));
  it.each([
    'If at least three curious mana was spent to cast ~, ~ enters with a +1/+1 counter on it.',
    // Whose mana it was is asked of the entering spell alone.
    'Each other creature you control enters with an additional +1/+1 counter on it if at least three blue mana was spent to cast it.',
    '~ enters with a +1/+1 counter on it if mana from a Treasure was spent to cast it.',
    "Creatures your opponents control lose flying and can't have or gain trample.",
    '~ costs {1} less to cast if an opponent controls no luck.',
  ])('is not read: %s', (text) => expect(auto(text)).toBe(false));
  it('an outlaw is one of five types and none of its own (CR 700.12)', () => {
    expect(said('Outlaws you control have haste.')).toBe('Assassins, Mercenaries, Pirates, Rogues, and Warlocks you control have haste.');
    expect(JSON.stringify(compileText('Outlaws you control have haste.'))).not.toContain('Outlaw"');
    expect(said('Other Merfolk you control get +1/+1.')).toBe('Other Merfolk permanents you control get +1/+1.');
  });
});

describe('play', () => {
  it('adamant: three of the color, by what was paid', () => {
    const paladin = readCard('Test Paladin', 'Creature — Knight', '{3}{U}', 'Adamant — If at least three blue mana was spent to cast this spell, this creature enters with a +1/+1 counter on it.', '3/3');
    const same = readCard('Test Walker', 'Artifact Creature — Golem', '{3}', 'Adamant — If at least three mana of the same color was spent to cast this spell, this creature enters with a +1/+1 counter on it.', '2/2');
    const play = (c: typeof paladin, pool: string): number => { const t = playTable({ hands: [[c], []], pools: [pool, ''] }); t.cast(0, c.card.name); return countersOf(t, c.card.name); };
    expect([play(paladin, 'UUUG'), play(paladin, 'UUGG')]).toEqual([1, 0]);
    expect([play(same, 'RRR'), play(same, 'RRG'), play(same, 'CCC')]).toEqual([1, 0, 0]);
    // Put onto the battlefield without being cast it has none.
    expect(countersOf(playTable({ battlefield: [[paladin], []] }), 'Test Paladin')).toBe(0);
  });
  it('adamant on a sorcery', () => {
    const fruit = readCard('Test Fruit', 'Sorcery', '{2}{B}', 'You gain 2 life.\nAdamant — If at least three black mana was spent to cast this spell, create a Food token.');
    const foods = (pool: string): number => { const t = playTable({ hands: [[fruit], []], pools: [pool, ''] }); t.cast(0, 'Test Fruit'); expect(t.life(0)).toBe(42); return countNamed(t, 'Food'); };
    expect([foods('BBB'), foods('BBR')]).toEqual([1, 0]);
  });
  it('cheaper while one opponent has no basic land', () => {
    const maul = readCard('Test Maul', 'Sorcery', '{1}{B}', 'This spell costs {1} less to cast if an opponent controls no basic lands.\nYou gain 1 life.');
    const forest = readCard('Test Woods', 'Basic Land — Forest', '', '');
    const table = (...lands: (typeof forest)[][]): PlayTable => playTable({ players: 3, hands: [[maul], [], []], battlefield: [[], ...lands], pools: ['B', '', ''] });
    const t = table([forest], []);
    t.cast(0, 'Test Maul');
    expect(t.life(0)).toBe(41);
    expect(() => table([forest], [forest]).cast(0, 'Test Maul')).toThrow();
  });
  it('outlaws, and types with one word for both', () => {
    const t = playTable({ battlefield: [[card('Test Boss', 'Pirate', 'Other outlaws you control have haste.'), card('Test Rogue', 'Rogue'), card('Test Elf', 'Elf'),
      card('Test Lord', 'Merfolk', 'Other Merfolk you control get +1/+0 and have flying.'), card('Test Swimmer', 'Merfolk')], [card('Test Their Rogue', 'Rogue')]] });
    expect(['Test Boss', 'Test Rogue', 'Test Elf', 'Test Their Rogue'].filter((n) => has(t, n, 'haste'))).toEqual(['Test Rogue']);
    expect(['Test Lord', 'Test Swimmer', 'Test Elf'].filter((n) => has(t, n, 'flying'))).toEqual(['Test Swimmer']);
  });
  it("what can't be had is not gained later either (CR 113.11)", () => {
    const wing = readCard('Test Wing', 'Instant', '{G}', 'Target creature gains flying until end of turn.');
    const t = playTable({ hands: [[wing], []], battlefield: [[card('Test Arch', 'Archetype', "Creatures your opponents control lose flying and can't have or gain flying.")], [card('Test Bird', 'Bird', 'Flying')]] });
    expect(has(t, 'Test Bird', 'flying')).toBe(false);
    t.cast(0, 'Test Wing', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: t.sc.id('Test Bird') }]] } : undefined));
    expect(has(t, 'Test Bird', 'flying')).toBe(false);
  });
});
