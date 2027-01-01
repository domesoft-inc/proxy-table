// Wordings of much-played cards, read from invented text and played (text/sameWordsPlayed.ts and what it leads to).
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { aimAt, both, countersOf, fight, pick, playedWhole, readCard, say, type Chooser, type PlayTable } from './testing/play.js';

const size = (t: PlayTable, name: string) => { const d = chars(t.sc.state, t.sc.lib, t.sc.id(name)); return [d.power, d.toughness]; };
const has = (t: PlayTable, name: string, kw: string) => (chars(t.sc.state, t.sc.lib, t.sc.id(name)).keywords as readonly string[]).includes(kw);
const being = (name: string, pt = '2/2', text = '', type = 'Creature — Bear') => readCard(name, type, '{1}{G}', text, pt);
const spell = (text: string, cost = '{1}{G}', name = 'Test Spell') => readCard(name, 'Sorcery', cost, text);
const thing = (name: string, text: string, type = 'Artifact') => readCard(name, type, '{2}', text);
const zone = (t: PlayTable, z: 'graveyard' | 'hand' | 'library', seat: number) => t.names(t.sc.state.zones[z][seat] ?? []);
/** Casts for nothing whatever is offered, one after another. */
const takeFirst: Chooser = (p) => (p.body.k === 'chooseObjects' && p.body.from.length > 0 && /copy/.test(p.body.text) ? { k: 'chooseObjects', objs: p.body.from.slice(0, 1) } : undefined);

describe('one thing said another way (text/sameWordsPlayed.ts)', () => {
  it('a player with an empty hand, two counters on each of two creatures', () => {
    const t = playedWhole({ hands: [[spell('Each opponent with no cards in hand loses 10 life.')], []], battlefield: [[being('Bear A'), being('Queen', '2/2', '{1}: Another target creature gains indestructible until end of turn. Put a +1/+1 counter and a lifelink counter on that creature and a +1/+1 counter and a lifelink counter on Queen.')], []] });
    t.cast(0, 'Test Spell');
    expect([t.life(0), t.life(1)]).toEqual([40, 30]);
    t.activate(0, 'Queen', 0, aimAt(['Bear A']));
    expect([size(t, 'Bear A'), size(t, 'Queen'), countersOf(t, 'Queen', 'lifelink'), has(t, 'Bear A', 'indestructible')]).toEqual([[3, 3], [3, 3], 1, true]);
  });
  it('a creature with its size doubled and trample; one equipped on its turn', () => {
    const t = playedWhole({ hands: [[spell('Choose target creature you control. Until end of turn, double its power and toughness and it gains trample.')], []], battlefield: [[being('Bear A', '3/2'), being('Hero', '2/2', 'During your turn, as long as Hero is equipped, it has double strike and indestructible.'), thing('Test Blade', 'Equipped creature gets +1/+0.\nEquip {1}', 'Artifact — Equipment')], []] });
    t.cast(0, 'Test Spell', aimAt(['Bear A']));
    expect([size(t, 'Bear A'), has(t, 'Bear A', 'trample'), has(t, 'Hero', 'double strike')]).toEqual([[6, 4], true, false]);
    t.activate(0, 'Test Blade', 1, aimAt(['Hero']));
    expect(has(t, 'Hero', 'double strike') || has(t, 'Hero', 'doubleStrike')).toBe(true);
  });
});

describe('copies of several exiled cards (CR 707.12)', () => {
  const gain = (name: string, n: number) => readCard(name, 'Instant', '{U}', 'You gain ' + n + ' life.');
  it('each of them is cast once', () => {
    const t = playedWhole({ hands: [[spell('Exile target instant or sorcery card from your graveyard and target instant or sorcery card from an opponent\'s graveyard. Copy those cards. Cast the copies if able without paying their mana costs. Exile Test Spell.')], []], graveyards: [[gain('Gain A', 3)], [gain('Gain B', 5)]] });
    t.cast(0, 'Test Spell', both(aimAt(['Gain A'], ['Gain B']), takeFirst));
    expect(t.life(0)).toBe(48);
    expect([zone(t, 'graveyard', 0), zone(t, 'graveyard', 1)]).toEqual([[], []]);
  });
  it('one with the target, any number when overloaded', () => {
    const mastery = spell('Exile target card that\'s an instant or sorcery from your graveyard. For each card exiled this way, copy it, and you may cast the copy without paying its mana cost. Exile Test Spell.\nOverload {5}{R}{R}{R}', '{3}{R}');
    const play = (over: boolean) => {
      const t = playedWhole({ hands: [[mastery], []], graveyards: [[gain('Gain A', 3), gain('Gain B', 5), gain('Gain C', 7)], []] });
      t.cast(0, 'Test Spell', both(aimAt(['Gain A']), say(true), takeFirst, (p) => (p.body.k === 'modes' && over ? { k: 'modes', modes: [1] } : undefined)));
      return t;
    };
    const one = play(false);
    expect([one.life(0), zone(one, 'graveyard', 0)]).toEqual([43, ['Gain B', 'Gain C']]);
    const all = play(true);
    expect([all.life(0), zone(all, 'graveyard', 0)]).toEqual([55, []]);
    expect(all.asked.filter((p) => p.body.k === 'chooseObjects' && p.body.from.length > 0).length).toBe(2);
  });
});
void fight; void pick;
