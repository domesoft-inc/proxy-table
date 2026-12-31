// Cards looked at and exiled face down (CR 406.3): who may know them, and who may play them for how long,
// played from invented card text.
import { describe as suite, expect, it } from 'vitest';
import { fight, pick, playTable, readings, written, type Chooser, type PlayTable } from './testing/play.js';
import { basic, creature, sorcery, type CardSpec } from './testing/scenario.js';
import { eventsFor, viewFor } from './view.js';
import type { GameEvent } from './events.js';

const deck = (tag: string, n = 6): CardSpec[] => Array.from({ length: n }, (_x, i) => basic('Forest', tag + ' Wood ' + (i + 1)));
const witch = written('Test Hex Maker', 'Creature \u{2014} Human Hero', '{4}', 'Flying\nWhenever Test Hex Maker deals combat damage to a player, look at the top two cards of your library, then exile them face down. Then you may cast a Hero or noncreature spell from among cards exiled with Test Hex Maker without paying its mana cost.', { pt: '2/2' });
const seer = written('Test Card Seer', 'Creature \u{2014} Human', '{2}', '{0}: Look at the top card of your library. You may exile it face down.\n{0}: Until end of turn, you may play cards exiled with Test Card Seer. Spells you cast this way cost {2} less to cast.', { pt: '1/1' });
const thief = written('Test Tape Thief', 'Creature \u{2014} Human', '{2}', "Whenever Test Tape Thief deals combat damage to a player, look at the top card of that player's library, then exile it face down. You may play it for as long as it remains exiled. Mana of any type can be spent to cast a spell this way.", { pt: '1/1' });
const extract = written('Test Power Drain', 'Sorcery', '{3}', "Look at the top card of each player's library, then exile those cards face down. You may play them without paying their mana costs for as long as they remain exiled.");
const spell = (name: string, cost = '{2}{U}'): CardSpec => written(name, 'Sorcery', cost, 'You gain 3 life.');
const say = (yes: boolean): Chooser => (prompt) => (prompt.body.k === 'yesNo' ? { k: 'yesNo', yes } : undefined);

/** Whether what a seat is sent of the events names the card anywhere: in the card, in what it was before it moved, in a note. */
const named = (events: readonly GameEvent[], name: string): boolean => JSON.stringify(events).includes(JSON.stringify(name).slice(1, -1));
/** Whether the card in exile is known to a seat: by the view, or by what the events it is sent show of it. */
function told(t: PlayTable, events: readonly GameEvent[], seat: number | null, name: string): boolean {
  const id = t.sc.id(name);
  const shown = viewFor(t.sc.state, t.sc.lib, seat).exile.find((o) => o.id === id)?.def?.name === name;
  const sent = named(eventsFor(t.sc.state, t.sc.lib, seat, events), name);
  if (sent && !shown) throw new Error('an event tells seat ' + String(seat) + ' of a card its view hides');
  return shown;
}
const inExile = (t: PlayTable): string[] => t.names(t.sc.state.zones.exile);

suite('cards exiled face down', () => {
  it('are read; an exile of a card nobody looked at in the same words is not widened', () => {
    for (const c of [witch, seer, thief, extract]) expect(new Set(readings(c))).toStrictEqual(new Set(['understood']));
    expect(readings(written('Test Odd', 'Sorcery', '{1}', "Look at the top card of each player's library, then put them into their hands."))).not.toContain('understood');
    expect(readings(written('Test Odd', 'Sorcery', '{1}', 'Until end of turn, you may play cards exiled with Test Odd. Spells you cast this way cost {2} more to cast.'))).not.toContain('understood');
  });

  it('a spell of the kind said from among all of them, also those of an earlier time; never a card of another kind', () => {
    const t = playTable({ battlefield: [[witch], []], libraries: [[creature('Test Young Hero', '{1}', 1, 1, { subtypes: ['Hero'] }), spell('Test First'), ...deck('A')], deck('B')] });
    const events = fight(t, [['Test Hex Maker', 1]], [], pick('Test Young Hero'));
    expect(t.sc.find('Test Young Hero').zone).toBe('battlefield');
    expect(inExile(t)).toStrictEqual(['Test First']);
    // The one left is known to the player who looked, and to nobody else.
    expect([0, 1, null].map((seat) => told(t, events, seat, 'Test First'))).toStrictEqual([true, false, false]);
    const offered = t.asked.find((p) => p.body.k === 'chooseObjects');
    expect(offered?.private).toBe(true);
  });

  it('a card of another player is hidden from its owner and from who watches, and may be played with any mana', () => {
    const t = playTable({ pools: ['GGG', ''], battlefield: [[thief], []], libraries: [deck('A'), [spell('Test Secret'), ...deck('B')]] });
    const events = fight(t, [['Test Tape Thief', 1]]);
    expect(inExile(t)).toStrictEqual(['Test Secret']);
    expect([0, 1, null].map((seat) => told(t, events, seat, 'Test Secret'))).toStrictEqual([true, false, false]);
    // And a name that did slip out would be seen here: the events as they are, before anything is left out for a seat.
    const raw = events.filter((e) => e.e.k === 'zone' && e.e.lki !== null).map((e) => (e.e.k === 'zone' && e.e.lki ? { ...e, e: { ...e.e, card: null, new: null, lki: { ...e.e.lki, name: 'Test Secret' } } } : e));
    expect(named(raw, 'Test Secret')).toBe(true);
  });

  it('the leave to play it: the one who looked, not the owner; public once it is cast', () => {
    const t = playTable({ battlefield: [[thief, basic('Swamp', 'Test Bog A'), basic('Swamp', 'Test Bog B')], []], libraries: [deck('A'), [spell('Test Secret', '{G}{G}'), ...deck('B')]] });
    fight(t, [['Test Tape Thief', 1]]);
    expect(() => t.cast(1, 'Test Secret')).toThrow();
    t.cast(0, 'Test Secret');
    expect([t.sc.find('Test Secret').zone, t.sc.find('Test Secret').owner, t.life(0)]).toStrictEqual(['graveyard', 1, 43]);
  });

  it('one of each library, for nothing: a land is played, a spell is cast, and only the player who looked sees them', () => {
    const t = playTable({ hands: [[extract], []], battlefield: [[], []], libraries: [[basic('Island', 'Test Isle'), ...deck('A')], [spell('Test Secret'), ...deck('B')]] });
    const events = t.cast(0, 'Test Power Drain');
    expect([...inExile(t)].sort()).toStrictEqual(['Test Isle', 'Test Secret']);
    expect([0, 1, null].map((seat) => told(t, events, seat, 'Test Secret'))).toStrictEqual([true, false, false]);
    t.d.act(0, { t: 'playLand', obj: t.sc.id('Test Isle'), face: 'front' });
    expect(t.sc.find('Test Isle').zone).toBe('battlefield');
    t.cast(0, 'Test Secret');
    expect(t.life(0)).toBe(43);
    expect(t.sc.find('Test Secret').zone).toBe('graveyard');
    expect(t.sc.find('Test Secret').owner).toBe(1);
  });

  it('cards exiled with it, for the turn: also one exiled after the leave began, for {2} less', () => {
    const t = playTable({ pools: ['U', ''], battlefield: [[seer], []], libraries: [[spell('Test Reading'), ...deck('A')], deck('B')] });
    t.activate(0, 'Test Card Seer', 1);
    const events = t.activate(0, 'Test Card Seer', 0, say(true));
    expect([0, 1, null].map((seat) => told(t, events, seat, 'Test Reading'))).toStrictEqual([true, false, false]);
    t.cast(0, 'Test Reading');
    expect(t.sc.find('Test Reading').zone).toBe('graveyard');
  });
});
