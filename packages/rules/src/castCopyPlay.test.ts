// "Copy it. You may cast the copy" (CR 707.12): a copy of a card in exile is made and cast while the
// effect resolves; the card stays where it is. Played from invented card text.
import { describe as suite, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import type { GameEvent } from './events.js';
import { aimAt, both, fight, playTable, readings, written, type Chooser, type PlayTable } from './testing/play.js';
import { basic, creature, type CardSpec } from './testing/scenario.js';

const deck = (tag: string, n = 6): CardSpec[] => Array.from({ length: n }, (_x, i) => basic('Forest', tag + ' Wood ' + (i + 1)));
const echo = written('Test Echo Ox', 'Creature \u{2014} Ox', '{2}', 'Whenever Test Echo Ox attacks, exile up to one target instant or sorcery card from your graveyard and copy it. You may cast the copy without paying its mana cost.', { pt: '3/3' });
const cane = written('Test Blue Staff', 'Artifact \u{2014} Equipment', '{1}', 'Equipped creature gets +0/+2, is a Wizard in addition to its other types, and has "Whenever this creature attacks, exile up to one target instant or sorcery card from defending player\'s graveyard. If you do, copy it. You may cast the copy by paying {3} rather than paying its mana cost."\nEquip {0}');
const guest = written('Test Odd Guest', 'Creature \u{2014} Human Rogue', '{2}', 'When Test Odd Guest enters, for each graveyard with an instant or sorcery card in it, exile target instant or sorcery card from that graveyard. If two or more cards are exiled this way, choose one of them at random and copy it. You may cast the copy without paying its mana cost.', { pt: '1/1' });
const surge = written('Test Last Push', 'Sorcery', '{2}', "Exile target instant or sorcery card from your graveyard. Creatures you control get +X/+0 until end of turn, where X is that card's mana value. Whenever a creature you control deals combat damage to a player this turn, copy the exiled card. You may cast the copy without paying its mana cost.");
const gain = (name: string, n: number, cost = '{2}{U}'): CardSpec => written(name, 'Sorcery', cost, 'You gain ' + n + ' life.');
const watcher = written('Test Spell Counter', 'Creature \u{2014} Bird', '{1}', 'Whenever you cast a sorcery spell, put a +1/+1 counter on Test Spell Counter.', { pt: '1/1' });
const say = (yes: boolean): Chooser => (prompt) => (prompt.body.k === 'yesNo' ? { k: 'yesNo', yes } : undefined);
const where = (t: PlayTable, zone: 'exile' | 'stack'): string[] => t.names(t.sc.state.zones[zone]);
const casts = (events: readonly GameEvent[]): number => events.filter((e) => e.e.k === 'cast').length;

suite('a copy of an exiled card that is cast', () => {
  it('is read only of what this very effect exiled', () => {
    for (const c of [echo, cane, guest, surge]) expect(new Set(readings(c))).toStrictEqual(new Set(['understood']));
    for (const text of [
      'When Test Odd enters, copy it. You may cast the copy without paying its mana cost.',
      'When Test Odd enters, draw a card, then copy the exiled card. You may cast the copy without paying its mana cost.',
      'When Test Odd enters, copy it. You may cast the copy.',
      'Whenever Test Odd attacks, exile up to one target instant or sorcery card from your graveyard and copy it twice. You may cast the copies without paying their mana costs.',
    ]) expect(readings(written('Test Odd', 'Creature \u{2014} Bird', '{1}', text, { pt: '1/1' }))).not.toContain('understood');
    // For its mana cost, when nothing says otherwise (played in turnEventsPlay.test.ts).
    expect(new Set(readings(written('Test Odd', 'Creature \u{2014} Bird', '{1}', 'Whenever Test Odd attacks, exile up to one target instant or sorcery card from your graveyard and copy it. You may cast the copy.', { pt: '1/1' })))).toStrictEqual(new Set(['understood']));
  });

  it('is a spell its controller cast; the card stays in exile and the copy is gone', () => {
    const t = playTable({ battlefield: [[echo, watcher], []], graveyards: [[gain('Test Psalm', 4)], []], libraries: [deck('A'), deck('B')] });
    const events = fight(t, [['Test Echo Ox', 1]], [], both(aimAt(['Test Psalm']), say(true)));
    expect([t.life(0), where(t, 'exile'), where(t, 'stack')]).toStrictEqual([44, ['Test Psalm'], []]);
    expect(casts(events)).toBe(1);
    expect(t.sc.find('Test Spell Counter').counters).toStrictEqual({ '+1/+1': 1 });
    expect(t.sc.state.zones.graveyard[0]).toStrictEqual([]);
  });

  it('need not be cast: the card is exiled all the same, and there is no copy', () => {
    const t = playTable({ battlefield: [[echo], []], graveyards: [[gain('Test Psalm', 4)], []], libraries: [deck('A'), deck('B')] });
    const events = fight(t, [['Test Echo Ox', 1]], [], both(aimAt(['Test Psalm']), say(false)));
    expect([t.life(0), where(t, 'exile'), casts(events)]).toStrictEqual([40, ['Test Psalm'], 0]);
  });

  it('of the defending player\'s card, for {3}: its caster owns the copy', () => {
    const t = playTable({ pools: ['', ''], battlefield: [[creature('Test Bearer', '{1}', 1, 1), cane, ...['A', 'B', 'C'].map((x) => basic('Swamp', 'Test Bog ' + x))], []], graveyards: [[gain('Test Mine', 9)], [gain('Test Theirs', 4, '{6}{U}{U}')]], libraries: [deck('A'), deck('B')] });
    t.activate(0, 'Test Blue Staff', chars(t.sc.state, t.sc.lib, t.sc.id('Test Blue Staff')).abilities.findIndex((a) => a.ir.kind === 'activated'), aimAt(['Test Bearer']));
    fight(t, [['Test Bearer', 1]], [], both(aimAt(['Test Theirs']), say(true)));
    expect([t.life(0), where(t, 'exile')]).toStrictEqual([44, ['Test Theirs']]);
    expect(['A', 'B', 'C'].every((x) => t.sc.find('Test Bog ' + x).status.tapped)).toBe(true);
  });

  it('one of several at random, and only when there were two', () => {
    const t = playTable({ hands: [[guest], []], graveyards: [[gain('Test Mine', 4)], [gain('Test Theirs', 7)]], libraries: [deck('A'), deck('B')] });
    t.cast(0, 'Test Odd Guest', say(true));
    expect([...where(t, 'exile')].sort()).toStrictEqual(['Test Mine', 'Test Theirs']);
    expect([44, 47]).toContain(t.life(0));
    const one = playTable({ hands: [[guest], []], graveyards: [[], [gain('Test Theirs', 7)]], libraries: [deck('A'), deck('B')] });
    one.cast(0, 'Test Odd Guest', say(true));
    expect([where(one, 'exile'), one.life(0)]).toStrictEqual([['Test Theirs'], 40]);
  });

  it('again and again this turn, for each creature that deals the damage', () => {
    const t = playTable({ hands: [[surge], []], battlefield: [[creature('Test Runner A', '{1}', 1, 1), creature('Test Runner B', '{1}', 1, 1)], []], graveyards: [[gain('Test Psalm', 4)], []], libraries: [deck('A'), deck('B')] });
    t.cast(0, 'Test Last Push', aimAt(['Test Psalm']));
    fight(t, [['Test Runner A', 1], ['Test Runner B', 1]], [], say(true));
    expect([t.life(0), t.life(1), where(t, 'exile')]).toStrictEqual([48, 32, ['Test Psalm']]);
  });
});
