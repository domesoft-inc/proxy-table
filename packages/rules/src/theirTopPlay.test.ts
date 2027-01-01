// The top of another player's library: looked at with one card taken and the rest put away ("look at the top four cards
// of target opponent's library, exile one of them face down, then put the rest on the bottom ..."), and cards exiled
// from it face down (CR 406.3, 401.4). Who may see them, who may play them, where the rest go.
import { describe, expect, it } from 'vitest';
import { aimAt, both, fight, pick, playedWhole, readings, say, written } from './testing/play.js';
import type { Chooser, PlayTable } from './testing/play.js';
import { basic, type CardSpec } from './testing/scenario.js';
import { eventsFor, viewFor } from './view.js';
import type { GameEvent } from './events.js';

const spell = (name: string, cost = '{G}{G}'): CardSpec => written(name, 'Sorcery', cost, 'You gain 3 life.');
const wood = (tag: string, n = 6): CardSpec[] => Array.from({ length: n }, (_x, i) => basic('Forest', tag + ' Wood ' + (i + 1)));
const bogs = [basic('Swamp', 'Test Bog A'), basic('Swamp', 'Test Bog B')];
const entering = (text: string): CardSpec => written('Test Host', 'Enchantment', '{0}', 'When ~ enters, ' + text);
const biting = (text: string): CardSpec => written('Test Biter', 'Creature — Rat', '{0}', 'Whenever ~ deals combat damage to a player, ' + text, { pt: '1/1' });
const named = (events: readonly GameEvent[], name: string): boolean => JSON.stringify(events).includes(name);
/** Whether each of the two players, and one who only watches, knows the card in exile. */
const known = (t: PlayTable, events: readonly GameEvent[], name: string): boolean[] => ([0, 1, null] as const).map((seat) => {
  const id = t.sc.id(name);
  const shown = viewFor(t.sc.state, t.sc.lib, seat).exile.find((o) => o.id === id)?.def?.name === name;
  if (!shown && named(eventsFor(t.sc.state, t.sc.lib, seat, events), name)) throw new Error('an event tells of a card the view hides');
  return shown;
});
const library = (t: PlayTable, seat: 0 | 1): string[] => t.names(t.sc.state.zones.library[seat] ?? []).reverse();

const GONTI = "look at the top three cards of target opponent's library, exile one of them face down, then put the rest on the bottom of that library in a random order. You may cast that card for as long as it remains exiled, and mana of any type can be spent to cast that spell.";
const THIEF = "look at the top three cards of that player's library, exile one of them face down, then put the rest into their graveyard. You may cast that card for as long as it remains exiled, and mana of any type can be spent to cast that spell.";

describe('near misses stay by hand', () => {
  it.each([
    "look at the top three cards of your library, exile one of them face down, then put the rest on the bottom of that library in a random order.",
    "look at the top three cards of target opponent's library, exile one of them face down, then put the rest on the bottom of your library in a random order.",
    "look at the top three cards of target opponent's library, put one of them face down, then put the rest on the bottom of that library in a random order.",
    "exile the top card of target opponent's library face down. You may look at and play those permanents.",
  ])('%s', (text) => expect(readings(entering(text))).not.toEqual(['understood']));
});

describe('one of them exiled face down', () => {
  it('known to the one who looked only, who may cast it with any mana; the rest under the library', () => {
    const t = playedWhole({ pools: ['', ''], hands: [[entering(GONTI)], []], battlefield: [bogs, []], libraries: [wood('A'), [spell('Test Secret'), ...wood('B')]] });
    const events = t.cast(0, 'Test Host', both(aimAt([1]), pick('Test Secret')));
    expect(known(t, events, 'Test Secret')).toEqual([true, false, false]);
    expect([library(t, 1)[0], library(t, 1).length, library(t, 0).length]).toEqual(['B Wood 3', 6, 6]);
    // Nobody learns which cards went under the library.
    expect([1, null].map((s) => named(eventsFor(t.sc.state, t.sc.lib, s as 1 | null, events), 'B Wood 1'))).toEqual([false, false]);
    expect(() => t.cast(1, 'Test Secret')).toThrow();
    t.cast(0, 'Test Secret');
    expect([t.life(0), t.sc.find('Test Secret').zone, t.sc.find('Test Secret').owner]).toEqual([43, 'graveyard', 1]);
  });
  it('the rest into the graveyard of the player dealt damage; "cast" plays no land', () => {
    const t = playedWhole({ battlefield: [[biting(THIEF)], []], libraries: [wood('A'), wood('B')] });
    fight(t, [['Test Biter', 1]], [], pick('B Wood 2'));
    expect([t.names(t.sc.state.zones.exile), t.names(t.sc.state.zones.graveyard[1] ?? []).sort(), library(t, 1).length]).toEqual([['B Wood 2'], ['B Wood 1', 'B Wood 3'], 3]);
    expect(() => t.d.act(0, { t: 'playLand', obj: t.sc.id('B Wood 2'), face: 'front' })).toThrow();
  });
  it('fewer cards than it looks at, and none', () => {
    const run = (cards: CardSpec[]): string[] => {
      const t = playedWhole({ hands: [[entering(GONTI)], []], libraries: [wood('A'), cards] });
      t.cast(0, 'Test Host', aimAt([1]));
      return t.names(t.sc.state.zones.exile);
    };
    expect([run([spell('Test Secret')]), run([])]).toEqual([['Test Secret'], []]);
  });
});

describe('the other places', () => {
  it('one into their graveyard, the rest back on top in the order chosen', () => {
    const t = playedWhole({ hands: [[entering("look at the top three cards of target opponent's library. Put one of those cards into that player's graveyard and the rest on top of their library in any order.")], []], libraries: [wood('A'), wood('B')] });
    const order: Chooser = (p) => (p.body.k === 'chooseObjects' && p.body.from.length === 2 ? { k: 'chooseObjects', objs: [...p.body.from].reverse() } : undefined);
    t.cast(0, 'Test Host', both(aimAt([1]), order, pick('B Wood 1')));
    expect([t.names(t.sc.state.zones.graveyard[1] ?? []), library(t, 1).slice(0, 3)]).toEqual([['B Wood 1'], ['B Wood 3', 'B Wood 2', 'B Wood 4']]);
  });
  it('one into their graveyard and nothing said of the rest: it stays', () => {
    const t = playedWhole({ hands: [[entering("look at the top two cards of target player's library. Put one of them into their graveyard.")], []], libraries: [wood('A'), wood('B')] });
    t.cast(0, 'Test Host', both(aimAt([0]), pick('A Wood 2')));
    expect([t.names(t.sc.state.zones.graveyard[0] ?? []), library(t, 0).slice(0, 2)]).toEqual([['A Wood 2'], ['A Wood 1', 'A Wood 3']]);
  });
  it('any number of them exiled, none too', () => {
    const run = (...names: string[]): string[] => {
      const t = playedWhole({ hands: [[entering("look at the top three cards of target player's library. Exile any number of those cards, then put the rest back in any order.")], []], libraries: [wood('A'), wood('B')] });
      // (Which are exiled, then, as a question of its own, the order of the others.)
      t.cast(0, 'Test Host', both(aimAt([1]), (p, u) => (p.body.k === 'chooseObjects' && p.body.min > 0 ? undefined : pick(...names)(p, u))));
      return t.names(t.sc.state.zones.exile);
    };
    expect([run('B Wood 1', 'B Wood 3'), run()]).toEqual([['B Wood 1', 'B Wood 3'], []]);
  });
  it('of your own library: one exiled face up and played this turn, the rest under it; X may be 0', () => {
    const host = entering('look at the top X cards of your library, where X is the total amount of life your opponents lost this turn. Exile one of those cards and put the rest on the bottom of your library in a random order. You may play the exiled card this turn.');
    const run = (lost: number): PlayTable => {
      const drain = written('Test Drain', 'Sorcery', '{0}', 'Target opponent loses ' + lost + ' life.');
      const t = playedWhole({ hands: [[drain, host], []], libraries: [wood('A'), wood('B')] });
      if (lost > 0) t.cast(0, 'Test Drain', aimAt([1]));
      t.cast(0, 'Test Host', pick('A Wood 2'));
      return t;
    };
    const t = run(3);
    expect([t.names(t.sc.state.zones.exile), library(t, 0)[0], library(t, 0).length]).toEqual([['A Wood 2'], 'A Wood 4', 5]);
    t.d.act(0, { t: 'playLand', obj: t.sc.id('A Wood 2'), face: 'front' });
    expect(t.sc.find('A Wood 2').zone).toBe('battlefield');
    expect(library(run(0), 0).length).toBe(6);
  });
});

describe('exiled face down from the top', () => {
  it('of your own library, for as long as another ability of the permanent says', () => {
    const insight = written('Test Host', 'Enchantment', '{0}', 'When ~ enters, exile the top card of your library face down. You may look at that card for as long as it remains exiled.\nOnce during each of your turns, you may play a land or cast a spell from among cards exiled with ~ without paying its mana cost.');
    const t = playedWhole({ pools: ['', ''], hands: [[insight], []], libraries: [[spell('Test Secret'), ...wood('A')], wood('B')] });
    const events = t.cast(0, 'Test Host');
    expect(known(t, events, 'Test Secret')).toEqual([true, false, false]);
    t.cast(0, 'Test Secret');
    expect(t.life(0)).toBe(43);
  });
  it('two cards: a land is played and a spell cast, by whoever may look at them', () => {
    const t = playedWhole({ pools: ['', ''], hands: [[entering("exile the top two cards of target opponent's library face down. You may look at and play those cards for as long as they remain exiled, and you may spend mana as though it were mana of any color to cast those spells.")], []], battlefield: [bogs, []], libraries: [wood('A'), [spell('Test Secret'), ...wood('B')]] });
    const events = t.cast(0, 'Test Host', aimAt([1]));
    expect([known(t, events, 'Test Secret'), known(t, events, 'B Wood 1')]).toEqual([[true, false, false], [true, false, false]]);
    t.d.act(0, { t: 'playLand', obj: t.sc.id('B Wood 1'), face: 'front' });
    t.cast(0, 'Test Secret');
    expect([t.sc.find('B Wood 1').controller, t.life(0)]).toEqual([0, 43]);
  });
  it('without a word about mana its colors are needed', () => {
    const t = playedWhole({ pools: ['', ''], hands: [[entering("exile the top card of target opponent's library face down. You may look at and play that card for as long as it remains exiled.")], []], battlefield: [bogs, []], libraries: [wood('A'), [spell('Test Secret'), ...wood('B')]] });
    t.cast(0, 'Test Host', aimAt([1]));
    expect(() => t.cast(0, 'Test Secret')).toThrow();
  });
  it('one of each opponent', () => {
    const t = playedWhole({ players: 3, hands: [[entering("exile the top card of each opponent's library face down. You may look at and play those cards for as long as they remain exiled.")], [], []], libraries: [wood('A'), wood('B'), wood('C')] });
    t.cast(0, 'Test Host');
    expect(t.names(t.sc.state.zones.exile).sort()).toEqual(['B Wood 1', 'C Wood 1']);
  });
  it('only looked at: another ability of the permanent lets you play them', () => {
    const rogue = written('Test Biter', 'Creature — Rat', '{0}', "Whenever ~ deals combat damage to a player, exile the top card of that player's library face down. You may look at it for as long as it remains exiled.\nAs long as you control an artifact, you may play cards exiled with ~, and you may spend mana as though it were mana of any color to cast those spells.", { pt: '1/1' });
    const run = (artifact: boolean): number => {
      const t = playedWhole({ pools: ['', ''], battlefield: [[rogue, ...bogs, ...(artifact ? [written('Test Cog', 'Artifact', '{1}', '')] : [])], []], libraries: [wood('A'), [spell('Test Secret'), ...wood('B')]] });
      const events = fight(t, [['Test Biter', 1]]);
      expect(known(t, events, 'Test Secret')).toEqual([true, false, false]);
      t.cast(0, 'Test Secret');
      return t.life(0);
    };
    expect(run(true)).toBe(43);
    expect(() => run(false)).toThrow();
  });
  it('of your own library, for this turn', () => {
    const t = playedWhole({ hands: [[entering('exile the top card of your library face down. You may look at that card for as long as it remains exiled. You may play that card this turn.')], []], libraries: [wood('A'), wood('B')] });
    const events = t.cast(0, 'Test Host', say(true));
    expect(known(t, events, 'A Wood 1')).toEqual([true, false, false]);
    t.d.act(0, { t: 'playLand', obj: t.sc.id('A Wood 1'), face: 'front' });
    expect(t.sc.find('A Wood 1').zone).toBe('battlefield');
  });
});
