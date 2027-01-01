// The most-played cards that were still by hand, one construct each, read from invented text and played once.
import { expect, it } from 'vitest';
import { chars } from './characteristics.js';
import type { Action } from './actions.js';
import { apply } from './engine.js';
import { aimAt, both, countersOf, fight, pick, playedWhole, readCard, say, type Chooser, type PlayTable } from './testing/play.js';
import type { GameState } from './state.js';
import { compileText } from './text/compile.js';
import { placed } from './testing/scenario.js';

const of = (t: PlayTable, name: string) => chars(t.sc.state, t.sc.lib, t.sc.id(name));
const being = (name: string, pt = '2/2', text = '', type = 'Creature — Bear', cost = '{1}{G}') => readCard(name, type, cost, text, pt);
const spell = (text: string, cost = '{1}{G}', name = 'Test Spell', type = 'Sorcery') => readCard(name, type, cost, text);
const thing = (name: string, text: string, type = 'Artifact', cost = '{2}') => readCard(name, type, cost, text);
const understood = (text: string, isSpell = true) => compileText(text, { isSpell }).every((a) => a.conf === 'understood');

it("counters that can't be removed pay for nothing (CR 118.3)", () => {
  const keep = thing('Nightmare', "Stun counters can't be removed from permanents your opponents control.");
  const play = (text: string, mine: boolean): string | null => {
    const ox = placed(being('Ox', '2/2', text), { counters: { stun: 2 } } as never);
    const t = playedWhole({ battlefield: mine ? [[keep, ox], []] : [[keep], [ox]] });
    if (!mine) t.d.act(0, { t: 'pass' });
    const a: Action = text.includes('Add') ? { t: 'manaAbility', obj: t.sc.id('Ox'), ability: 0, choice: null } : { t: 'activate', obj: t.sc.id('Ox'), ability: 0 };
    const r = apply(t.sc.state, t.sc.lib, mine ? 0 : 1, a, t.sc.state.v);
    return r.ok ? null : r.reason;
  };
  for (const text of ['Remove a stun counter from this creature: You gain 3 life.', 'Remove a stun counter from a creature you control: You gain 3 life.', 'Remove a stun counter from this creature: Add {G}.']) {
    expect(play(text, true)).toBeNull();
    expect(play(text, false)).toMatch(/can't be removed|not enough|cannot|can't be paid/i);
  }
});

const names = (t: PlayTable, zone: 'hand' | 'library' | 'graveyard', seat: number) => t.names(t.sc.state.zones[zone][seat] ?? []);
const exiled = (t: PlayTable) => t.names(t.sc.state.zones.exile);
const top = (t: PlayTable, seat: number, n: number) => names(t, 'library', seat).slice(-n).reverse();
/** Passes, answering with choose, until the game is at such a moment with an empty stack. */
const until = (t: PlayTable, at: (s: GameState) => boolean, choose: Chooser = () => undefined): void => {
  for (let i = 0; i < 400 && !(at(t.sc.state) && t.sc.state.zones.stack.length === 0 && t.sc.state.pending === null); i++) {
    if (t.sc.state.pending || t.sc.state.zones.stack.length > 0) { t.settle(choose); continue; }
    t.d.act(t.sc.state.turn.priority ?? 0, { t: 'pass' });
  }
};
const gain = (name: string, n: number, cost = '{U}') => readCard(name, 'Instant', cost, 'You gain ' + n + ' life.');
const land = (name: string, text = '', type = 'Land') => readCard(name, type, '', text);

it('cards drawn this turn are kept for life or put back (CR 119.4)', () => {
  const text = 'At the beginning of your draw step, you may draw two additional cards. If you do, choose two cards in your hand drawn this turn. For each of those cards, pay 4 life or put the card on top of your library.';
  const play = (keep: string[]): PlayTable => {
    const t = playedWhole({ turn: { step: 'upkeep', active: 0, number: 3 }, hands: [[being('Old')], []], libraries: [[being('C'), being('A'), being('B'), being('D')], []], battlefield: [[thing('Books', text, 'Enchantment')], []] } as never);
    until(t, (s) => s.turn.step === 'main1', both(say(true), (p, x) => (p.body.k !== 'chooseObjects' ? undefined
      : { k: 'chooseObjects', objs: /top of your library/.test(p.body.text) ? p.body.from.filter((id) => !keep.includes(x.names([id])[0] as string)) : p.body.from.filter((id) => ['A', 'B'].includes(x.names([id])[0] as string)) })));
    // What was in the hand before is not among them.
    expect(t.asked.some((p) => p.body.k === 'chooseObjects' && t.names(p.body.from).includes('Old'))).toBe(false);
    return t;
  };
  const both2 = play(['A', 'B']);
  expect([both2.life(0), names(both2, 'hand', 0).sort()]).toEqual([32, ['A', 'B', 'C', 'Old']]);
  const one = play(['B']);
  expect([one.life(0), names(one, 'hand', 0).sort(), top(one, 0, 1)]).toEqual([36, ['B', 'C', 'Old'], ['A']]);
});

it('a countered spell for another one of a different name (CR 608.2c)', () => {
  const text = 'Counter target spell. Choose 1, 2, or 3 at random. Its controller mills that many cards, then exiles cards from the top of their library until they exile a nonland card with a different name than that spell. They may cast that card without paying its mana cost. Then they put the exiled cards on the bottom of their library in a random order.';
  const filler = ['F1', 'F2', 'F3'].map((n) => land(n));
  const t = playedWhole({ turn: { active: 1, number: 4, priority: 1 }, hands: [[spell(text, '{1}{R}', 'Trick', 'Instant')], [gain('Big', 20)]], libraries: [[], [...filler, gain('Big', 20), gain('Small', 5), gain('Last', 7)]] } as never);
  t.d.act(1, { t: 'cast', obj: t.hand(1)[0] as string, face: 'front' });
  const paying = t.sc.state.pending?.prompts[0];
  if (paying) t.d.act(1, { t: 'answer', prompt: paying.id, answer: paying.default });
  t.d.act(1, { t: 'pass' });
  t.cast(0, 'Trick', both((p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: t.sc.state.zones.stack[0] as string }]] } : undefined), say(true)));
  const milled = names(t, 'graveyard', 1).filter((n) => n.startsWith('F')).length;
  expect(milled).toBeGreaterThan(0);
  expect(t.life(1)).toBe(45);
  // The lands and the card with that very name went under the library; the card not reached is on top.
  expect(top(t, 1, 1)).toEqual(['Last']);
  expect(names(t, 'library', 1).sort()).toEqual(['Big', ...filler.slice(0, 3 - milled).map(() => 'F'), 'Last'].map((x) => x).sort().map((x) => (x === 'F' ? expect.stringMatching(/^F/) : x)));
  expect(exiled(t)).toEqual([]);
});

it('cards exiled until one is taken or two are alike', () => {
  const text = 'Exile the top card of your library. You may put that card into your hand unless it has the same name as another card exiled this way. Repeat this process until you put a card into your hand or you exile two cards with the same name, whichever comes first.';
  const play = (want: string | null, cards: string[]): PlayTable => {
    const t = playedWhole({ hands: [[spell(text)], []], libraries: [cards.map((n) => being(n)), []] } as never);
    t.cast(0, 'Test Spell', (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: want !== null && p.body.text.includes('exiled ' + want + '.') } : undefined));
    return t;
  };
  const took = play('C', ['A', 'B', 'C', 'D']);
  expect([names(took, 'hand', 0), exiled(took).sort(), top(took, 0, 1)]).toEqual([['C'], ['A', 'B'], ['D']]);
  const alike = play(null, ['A', 'B', 'A', 'D']);
  expect([names(alike, 'hand', 0), exiled(alike).sort(), top(alike, 0, 1)]).toEqual([[], ['A', 'A', 'B'], ['D']]);
  expect(exiled(play(null, ['A', 'B'])).sort()).toEqual(['A', 'B']);
});

it("one more mana of the chosen color from a land's ability, tapped or not (CR 605.1b)", () => {
  const sun = thing('Sun', "As Sun enters, choose a color.\nWhenever a land's ability causes you to add one or more mana of the chosen color, add an additional one mana of that color.", 'Artifact', '{1}');
  const t = playedWhole({ pools: ['C', ''], hands: [[sun], []], battlefield: [[land('Two', '{T}: Add {R}{R}.'), land('Either', '{T}: Add {G} or {R}.'), land('Gone', 'Sacrifice Gone: Add {R}.'), being('Elf', '1/1', '{T}: Add {R}.')], []] });
  t.cast(0, 'Sun', (p) => (p.body.k === 'chooseColor' ? { k: 'chooseColor', color: 'R' } : undefined));
  const make = (name: string, choice: number | null = null, ability = 0): string => {
    const before = t.sc.state.players[0]?.pool.length ?? 0;
    t.d.act(0, { t: 'manaAbility', obj: t.sc.id(name), ability, choice });
    return (t.sc.state.players[0]?.pool ?? []).slice(before).map((u) => u.type).join('');
  };
  expect([make('Two'), make('Gone'), make('Elf')]).toEqual(['RRR', 'RR', 'R']);
  expect(make('Either', 1, 0)).toBe('RR');
});

it('mana once a turn, as much as a player has Islands', () => {
  const text = "At the beginning of each of your main phases, if you haven't added mana with this ability this turn, you may add X mana of any one color, where X is the number of Islands target opponent controls.";
  const island = (n: string) => land(n, '', 'Basic Land — Island');
  const play = (n: number, yes: (turn: number) => boolean): { t: PlayTable; asked: number } => {
    const t = playedWhole({ turn: { step: 'upkeep', active: 0, number: 3 }, pools: ['', ''], libraries: [[being('X'), being('Y')], []], battlefield: [[thing('Rug', text, 'Enchantment')], ['I1', 'I2', 'I3'].slice(0, n).map(island)] } as never);
    let asked = 0;
    until(t, (s) => s.turn.step === 'end', (p) => { if (p.body.k !== 'yesNo') return undefined; asked++; return { k: 'yesNo', yes: yes(asked) }; });
    return { t, asked };
  };
  expect(play(3, () => true).asked).toBe(1);
  expect(play(3, (k) => k === 2).asked).toBe(2);
});

it('red sources that dealt noncombat damage this turn', () => {
  const text = '{T}: Add {R}.\n{2}{R}, {T}: Draw a card. Activate only if red sources you controlled dealt 4 or more noncombat damage this turn and only as a sorcery.';
  const bolt = (name: string, n: number, cost: string) => readCard(name, 'Instant', cost, name + ' deals ' + n + ' damage to any target.');
  const t = playedWhole({ hands: [[bolt('Blue', 9, '{U}'), bolt('Red', 2, '{R}'), bolt('Red Two', 2, '{R}')], []], libraries: [[being('A')], []], battlefield: [[land('Temple', text)], [being('Ox', '9/9')]] } as never);
  const can = (): boolean => apply(t.sc.state, t.sc.lib, 0, { t: 'activate', obj: t.sc.id('Temple'), ability: 1 }, t.sc.state.v).ok;
  expect(can()).toBe(false);
  t.cast(0, 'Blue', aimAt([1]));
  t.cast(0, 'Red', aimAt([1]));
  expect(can()).toBe(false);
  t.cast(0, 'Red Two', aimAt(['Ox']));
  expect(can()).toBe(true);
  t.activate(0, 'Temple', 1);
  expect(names(t, 'hand', 0)).toEqual(['A']);
});

it('the card just discarded is cast for nothing', () => {
  const text = 'Whenever Siren deals combat damage to a player, put a chorus counter on it. Draw a card, then discard a card. If there are two or more chorus counters on Siren, you may cast the discarded card without paying its mana cost.';
  const play = (had: number): PlayTable => {
    const t = playedWhole({ pools: ['', ''], hands: [[gain('Song', 5)], []], libraries: [[being('A')], []], battlefield: [[placed(being('Siren', '1/1', text), { counters: had > 0 ? { chorus: had } : {} } as never)], []] } as never);
    fight(t, [['Siren', 1]], [], both(say(true), pick('Song')));
    t.settle(both(say(true), pick('Song')));
    return t;
  };
  const no = play(0);
  expect([no.life(0), countersOf(no, 'Siren', 'chorus'), names(no, 'graveyard', 0)]).toEqual([40, 1, ['Song']]);
  const yes = play(1);
  expect([yes.life(0), countersOf(yes, 'Siren', 'chorus')]).toEqual([45, 2]);
});
