// "For each {B} in a cost, you may pay 2 life rather than pay that mana" (CR 107.4e-f, 118.9): costs of spells, abilities,
// mana abilities and effects; and nothing of it where a rule keeps players from paying life for spells and abilities (CR 101.2).
import { describe, expect, it } from 'vitest';
import { legalActions } from './engine.js';
import type { PlayTable } from './testing/play.js';
import { playedWhole, readCard, readings, say, written } from './testing/play.js';
import type { CardSpec } from './testing/scenario.js';
import { basic } from './testing/scenario.js';

const TEXT = 'For each {B} in a cost, you may pay 2 life rather than pay that mana.';
const imp = readCard('Test Imp', 'Enchantment', '{4}', TEXT);
const warden = readCard('Test Warden', 'Enchantment', '{W}', "Players can't pay life or sacrifice creatures to cast spells or activate abilities.");
const spell = (cost: string, text = 'You gain 1 life.') => readCard('Test Card', 'Sorcery', cost, text);
const table = (c: CardSpec, pool: string, more: CardSpec[] = [], theirs: CardSpec[] = [], mine: CardSpec[] = [imp]): PlayTable =>
  playedWhole({ pools: [pool, pool], hands: [[c], [readCard('Test Other', 'Instant', '{B}', 'You gain 1 life.')]], battlefield: [[...mine, ...more], theirs], libraries: [[basic('Plains')], []] });
const may = (t: PlayTable, name: string, seat = 0): boolean => legalActions(t.sc.state, t.sc.lib, seat).some((h) => h.obj !== null && t.names([h.obj])[0] === name);
const after = (t: PlayTable): number[] => { t.cast(0, 'Test Card'); return [t.life(0), t.sc.state.players[0]!.pool.length]; };

describe('life for black mana', () => {
  it('is read for one color, and explained', () => {
    expect(readings(written('Test Odd', 'Enchantment', '{1}', 'For each {2} in a cost, you may pay 2 life rather than pay that mana.'))).not.toContain('understood');
    expect(readings(written('Test Odd', 'Enchantment', '{1}', 'For each {B} in a cost, you may pay 3 life rather than pay that mana.'))).not.toContain('understood');
  });
  it('pays each {B} with 2 life where the mana is not there, and with the mana where it is', () => {
    expect(after(table(spell('{1}{B}{B}'), 'W'))).toEqual([37, 0]);
    expect(after(table(spell('{1}{B}{B}'), 'WB'))).toEqual([39, 0]);
    expect(after(table(spell('{1}{B}{B}'), 'WBB'))).toEqual([41, 0]);
    expect(may(table(spell('{1}{B}'), ''), 'Test Card')).toBe(false);
    expect(may(table(spell('{B}{R}'), 'W'), 'Test Card')).toBe(false);
    expect(may(table(spell('{B}'), '', [], [], []), 'Test Card')).toBe(false);
  });
  it('the black half of a hybrid symbol too', () => {
    expect(after(table(spell('{B/R}'), ''))).toEqual([39, 0]);
    expect(after(table(spell('{2/B}'), 'W'))).toEqual([39, 1]);
    expect(may(table(spell('{G/R}'), ''), 'Test Card')).toBe(false);
  });
  it('is only for whoever controls it, and needs the life', () => {
    expect(may(table(spell('{B}'), ''), 'Test Other', 1)).toBe(false);
    const poor = table(spell('{B}{B}'), '');
    poor.sc.state.players[0]!.life = 3;
    expect(may(poor, 'Test Card')).toBe(false);
  });
  it('pays for abilities, mana abilities and what an effect asks', () => {
    const t = table(spell('{B}'), '', [readCard('Test Rock', 'Artifact', '{1}', '{B}, {T}: You gain 5 life.')]);
    t.activate(0, 'Test Rock', 0);
    expect(t.life(0)).toBe(43);
    const m = table(spell('{G}{G}'), '', [readCard('Test Filter', 'Land', '', '{G/B}, {T}: Add {G}{G}.')]);
    m.d.act(0, { t: 'manaAbility', obj: m.sc.id('Test Filter'), ability: 0, choice: null });
    expect([m.life(0), m.sc.state.players[0]!.pool.length]).toEqual([38, 2]);
    const e = table(spell('{W}', 'You may pay {B}. If you do, you gain 10 life.'), 'W');
    e.cast(0, 'Test Card', say(true));
    expect(e.life(0)).toBe(48);
  });
});

describe('where no life may be paid for spells and abilities', () => {
  it('the life is not offered and the mana still pays', () => {
    expect(may(table(spell('{1}{B}'), 'W', [], [warden]), 'Test Card')).toBe(false);
    expect(after(table(spell('{1}{B}'), 'WB', [], [warden]))).toEqual([41, 0]);
    expect(may(table(spell('{2/B}'), 'W', [], [warden]), 'Test Card')).toBe(false);
    expect(after(table(spell('{2/B}'), 'WW', [], [warden]))).toEqual([41, 0]);
    const rock = readCard('Test Rock', 'Artifact', '{1}', '{B}, {T}: You gain 5 life.');
    expect(may(table(spell('{B}'), 'W', [rock], [warden]), 'Test Rock')).toBe(false);
    const paid = table(spell('{B}'), 'B', [rock], [warden]);
    paid.activate(0, 'Test Rock', 0);
    expect([paid.life(0), paid.sc.state.players[0]!.pool.length]).toEqual([45, 0]);
    const filter = readCard('Test Filter', 'Land', '', '{G/B}, {T}: Add {G}{G}.');
    expect(may(table(spell('{G}'), '', [filter], [warden]), 'Test Filter')).toBe(false);
    expect(may(table(spell('{G}'), '', [filter]), 'Test Filter')).toBe(true);
  });
  it('an effect may still ask for it', () => {
    const e = table(spell('{W}', 'You may pay {B}. If you do, you gain 10 life.'), 'W', [], [warden]);
    e.cast(0, 'Test Card', say(true));
    expect(e.life(0)).toBe(48);
  });
  it('a way to cast that costs life instead of the mana is gone, the mana cost stays', () => {
    const swamp = basic('Swamp');
    const dark = spell('{3}{B}', "If you control a Swamp, you may pay 4 life rather than pay this spell's mana cost.\nYou gain 1 life.");
    expect(may(table(dark, '', [swamp], [], []), 'Test Card')).toBe(true);
    expect(may(table(dark, '', [swamp], [warden], []), 'Test Card')).toBe(false);
    expect(after(table(dark, 'WWWB', [swamp], [warden], []))).toEqual([41, 0]);
    const fort = readCard('Test Fort', 'Artifact', '{B}', 'You may look at the top card of your library any time.\nYou may play lands and cast spells from the top of your library. If you cast a spell this way, pay life equal to its mana value rather than pay its mana cost.');
    for (const ban of [[], [warden]]) {
      const t = playedWhole({ pools: ['WWWWWW', ''], battlefield: [[fort], ban], libraries: [[spell('{2}{W}')], []] });
      expect(may(t, 'Test Card')).toBe(ban.length === 0);
    }
    const less = readCard('Test Defiler', 'Creature — Horror', '{4}', 'As an additional cost to cast black permanent spells, you may pay 2 life. Those spells cost {B} less to cast if you paid life this way. This effect reduces only the amount of black mana you pay.', '4/4');
    const beast = readCard('Test Card', 'Creature — Beast', '{1}{B}', '', '2/2');
    expect(may(table({ ...beast, card: { ...beast.card, colors: ['B'] } }, 'W', [less], [], []), 'Test Card')).toBe(true);
    expect(may(table({ ...beast, card: { ...beast.card, colors: ['B'] } }, 'W', [less], [warden], []), 'Test Card')).toBe(false);
  });
});
