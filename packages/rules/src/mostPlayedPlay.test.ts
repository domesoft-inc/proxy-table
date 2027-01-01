// The most-played cards that were still by hand, one construct each, read from invented text and played once.
import { expect, it } from 'vitest';
import { chars } from './characteristics.js';
import type { Action } from './actions.js';
import { apply, legalActions } from './engine.js';
import { aimAt, both, countersOf, countNamed, fight, pick, playedWhole, readCard, say, type Chooser, type PlayTable } from './testing/play.js';
import { castWays } from './castWays.js';
import type { GameObject, GameState } from './state.js';
import { goadedBy, ruleBoard } from './rules.js';
import { matchesFilter } from './triggers.js';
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

it('an artifact traded with one in the same graveyard, or nothing at all (CR 608.2b)', () => {
  const text = "{T}: Choose target artifact a player controls and target artifact card in that player's graveyard. If both targets are still legal as this ability resolves, that player simultaneously sacrifices the artifact and returns the artifact card to the battlefield.";
  expect(understood(text, false)).toBe(true);
  const play = (aim: string[][], gone = ''): PlayTable => {
    const t = playedWhole({
      battlefield: [[being('Smith', '1/1', text), thing('Mine', '')], [thing('Cup', ''), thing('Vat', '')]], graveyards: [[thing('Ours', '')], [thing('Golem', '')]],
      hands: [[], [readCard('Snap', 'Instant', '{R}', 'Destroy target artifact.')]],
    } as never);
    t.d.act(0, { t: 'activate', obj: t.sc.id('Smith'), ability: 0 });
    const ask = t.sc.state.pending?.prompts[0];
    if (ask) t.d.act(0, { t: 'answer', prompt: ask.id, answer: aimAt(...aim)(ask, t) as never });
    if (gone) { t.d.act(0, { t: 'pass' }); t.cast(1, 'Snap', aimAt([gone])); }
    t.settle();
    return t;
  };
  const done = play([['Cup'], ['Golem']]);
  expect(of(done, 'Golem').controller).toBe(1);
  expect(names(done, 'graveyard', 1)).toEqual(['Cup']);
  // The graveyard is that of who controls the artifact.
  expect(() => play([['Cup'], ['Ours']])).toThrow();
  const not = play([['Cup'], ['Golem']], 'Cup');
  expect(names(not, 'graveyard', 1).sort()).toEqual(['Cup', 'Golem', 'Snap']);
});

it('a player who controls such an artifact draws or gains life in their turn (CR 603.2)', () => {
  const text = 'Whenever an opponent who controls an artifact named Twin draws a card during their turn, you draw a card.\nWhenever an opponent who controls an artifact named Twin gains life during their turn, you gain that much life.';
  const play = (has: boolean, active: 0 | 1): PlayTable => {
    const t = playedWhole({ turn: { active, number: 4, priority: active }, hands: [[], [readCard('Gift', 'Instant', '{U}', 'Draw a card. You gain 3 life.')]], libraries: [[being('A')], [being('B')]], battlefield: [[thing('Twin', text)], [thing(has ? 'Twin' : 'Other', '')]] } as never);
    if (active === 0) t.d.act(0, { t: 'pass' });
    t.cast(1, 'Gift');
    return t;
  };
  const got = play(true, 1);
  expect([got.life(0), names(got, 'hand', 0)]).toEqual([43, ['A']]);
  for (const t of [play(false, 1), play(true, 0)]) expect([t.life(0), names(t, 'hand', 0)]).toEqual([40, []]);
});

it('a land token that is every basic land type (CR 205.3i)', () => {
  const t = playedWhole({ hands: [[being('Maker', '3/3', "When this creature enters, create a tapped colorless land token named Anywhere that's every basic land type.")], []] });
  t.cast(0, 'Maker');
  expect(of(t, 'Anywhere').subtypes.slice().sort()).toEqual(['Forest', 'Island', 'Mountain', 'Plains', 'Swamp']);
  expect([of(t, 'Anywhere').types, t.sc.find('Anywhere').status.tapped]).toEqual([['land'], true]);
});

it('one spell a turn for nothing, from the hand or the top of the library', () => {
  const text = 'You may look at the top card of your library any time.\nYou may play lands and cast spells from the top of your library.\nOnce during each of your turns, you may cast a spell from your hand or the top of your library without paying its mana cost.';
  const play = (): PlayTable => playedWhole({ pools: ['', ''], hands: [[gain('Hand', 3, '{5}{U}')], []], libraries: [[gain('Top', 5, '{5}{U}'), gain('Next', 7, '{5}{U}')], []], battlefield: [[thing('One', text, 'Enchantment')], []] } as never);
  // Whether it may be cast for nothing at all (the mana is not there for anything else).
  const may = (t: PlayTable, name: string): boolean => {
    const o = [...(t.sc.state.zones.hand[0] ?? []), ...(t.sc.state.zones.library[0] ?? [])].find((id) => t.names([id])[0] === name) as string;
    const d = chars(t.sc.state, t.sc.lib, o);
    return castWays(t.sc.state, t.sc.lib, 0, t.sc.state.objects[o] as GameObject, d, d.abilities.map((x) => x.ir), d.manaCost, false).some((w) => w.way?.cost === 'free' || (w.way?.cost === 'alt' && !w.way.alt?.mana && w.way.alt?.parts.length === 0));
  };
  const a = play();
  expect([may(a, 'Hand'), may(a, 'Top'), may(a, 'Next')]).toEqual([true, true, false]);
  a.cast(0, 'Hand');
  expect([a.life(0), may(a, 'Top')]).toEqual([43, false]);
  const b = play();
  b.cast(0, 'Top');
  expect([b.life(0), may(b, 'Hand'), may(b, 'Next')]).toEqual([45, false, false]);
});

it('control exchanged, and then what was received is paid for or given up (CR 701.12)', () => {
  const text = 'When this creature enters, exchange control of this creature and target creature an opponent controls. If you do, you get {E}{E}{E}, then sacrifice that creature unless you pay an amount of {E} equal to its mana value.';
  expect(understood(text, false)).toBe(true);
  const play = (cost: string, pays: boolean): PlayTable => {
    const t = playedWhole({ hands: [[being('Drake', '3/2', text)], []], battlefield: [[], [being('Prize', '5/5', '', 'Creature — Ox', cost)]] });
    t.cast(0, 'Drake', both(aimAt(['Prize']), say(pays)));
    return t;
  };
  const kept = play('{2}', true);
  expect([of(kept, 'Drake').controller, of(kept, 'Prize').controller]).toEqual([1, 0]);
  const dear = play('{7}', true);
  expect([of(dear, 'Drake').controller, names(dear, 'graveyard', 1)]).toEqual([1, ['Prize']]);
  expect(names(play('{2}', false), 'graveyard', 1)).toEqual(['Prize']);
});

it("control not exchanged: this creature is given up, even with its target gone", () => {
  const text = "When this creature enters, exchange control of this creature and up to one target creature an opponent controls. If you don't or can't make an exchange, sacrifice this creature. This ability still resolves if its target becomes illegal.";
  expect(understood(text, false)).toBe(true);
  const play = (aim: string[], snap = false): PlayTable => {
    const t = playedWhole({ hands: [[being('Drake', '3/3', text)], [readCard('Snap', 'Instant', '{R}', 'Destroy target creature.')]], battlefield: [[], [being('Prize', '5/5')]] });
    t.put(0, 'Drake');
    t.d.pass(0); t.d.pass(1);
    const ask = t.sc.state.pending?.prompts[0];
    if (ask) t.d.act(0, { t: 'answer', prompt: ask.id, answer: { k: 'targets', chosen: [aim.map((n) => ({ obj: t.sc.id(n) }))] } });
    if (snap) { t.d.act(0, { t: 'pass' }); t.cast(1, 'Snap', aimAt(['Prize'])); }
    t.settle();
    return t;
  };
  const swapped = play(['Prize']);
  expect([of(swapped, 'Drake').controller, of(swapped, 'Prize').controller]).toEqual([1, 0]);
  for (const t of [play([]), play(['Prize'], true)]) expect(names(t, 'graveyard', 0)).toEqual(['Drake']);
});

it('a card exiled and played, for life in place of its mana cost (CR 118.9)', () => {
  const text = "Exile the top card of each player's library. Until end of turn, you may play one of those cards. If you cast a spell this way, pay life equal to its mana value rather than paying its mana cost.";
  expect(understood(text)).toBe(true);
  const t = playedWhole({ pools: ['G', ''], hands: [[spell(text, '{G}')], []], libraries: [[gain('Own', 9, '{3}{U}')], [gain('Theirs', 20, '{5}{U}')]] } as never);
  t.cast(0, 'Test Spell');
  expect(exiled(t).sort()).toEqual(['Own', 'Theirs']);
  t.cast(0, 'Theirs', say(true));
  expect(t.life(0)).toBe(54);
  expect(apply(t.sc.state, t.sc.lib, 0, { t: 'cast', obj: t.sc.id('Own'), face: 'front' }, t.sc.state.v).ok).toBe(false);
});

it("lands an effect puts under an opponent's control (CR 305.1)", () => {
  const text = "Whenever one or more lands enter under an opponent's control without being played, you may gain 2 life. Do this only once each turn.";
  const t = playedWhole({ turn: { active: 1, number: 4, priority: 1 }, hands: [[], [land('Played'), readCard('Ramp', 'Sorcery', '{G}', 'Put a land card from your hand onto the battlefield.'), land('Put')]], battlefield: [[being('Gnome', '1/1', text)], []] } as never);
  t.d.act(1, { t: 'playLand', obj: t.sc.id('Played') } as never);
  t.settle();
  expect(t.life(0)).toBe(40);
  t.cast(1, 'Ramp', both(pick('Put'), say(true)));
  expect(t.life(0)).toBe(42);
});

it('a counterspell for less against what targets a big creature of yours (CR 601.2f)', () => {
  const text = 'This spell costs {7} less to cast if it targets a spell or ability that targets a creature you control with power 7 or greater.\nCounter target spell or ability that targets a permanent you control.';
  const play = (pt: string): PlayTable => {
    const t = playedWhole({ turn: { active: 1, number: 4, priority: 1 }, pools: ['', 'R'], hands: [[readCard('Nope', 'Instant', '{7}', text)], [readCard('Snap', 'Instant', '{R}', 'Destroy target creature.')]], battlefield: [[being('Whale', pt)], []] } as never);
    t.put(1, 'Snap', aimAt(['Whale']));
    t.d.act(1, { t: 'pass' });
    return t;
  };
  const t = play('8/8');
  t.cast(0, 'Nope', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: t.sc.state.zones.stack[0] as string }]] } : undefined));
  expect(names(t, 'graveyard', 1)).toEqual(['Snap']);
  expect(of(t, 'Whale').power).toBe(8);
  const small = play('6/6');
  expect(() => small.cast(0, 'Nope', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: small.sc.state.zones.stack[0] as string }]] } : undefined))).toThrow();
});

it("any number of a player's lands out of exile (CR 406.3)", () => {
  const text = 'When you cast this spell, target opponent exiles the top two cards of their library, then you may put any number of land cards that player owns from exile onto the battlefield under your control.';
  const t = playedWhole({ hands: [[being('Sower', '5/8', text)], []], libraries: [[], [land('New'), being('Body'), land('Rest')]], exile: [[land('Ours')], [land('Old')]] } as never);
  t.cast(0, 'Sower', both(aimAt([1]), say(true), (p, x) => { if (p.body.k !== 'chooseObjects') return undefined; expect(x.names(p.body.from).sort()).toEqual(['New', 'Old']); return { k: 'chooseObjects', objs: p.body.from }; }));
  expect([of(t, 'New').controller, of(t, 'Old').controller, exiled(t).sort()]).toEqual([0, 0, ['Body', 'Ours']]);
});

it('a copy of each card exiled with it, cast for nothing (CR 707.12)', () => {
  const text = 'Whenever you cast your first instant or sorcery spell each turn, exile an instant or sorcery card at random from your graveyard. Then copy each card exiled with this enchantment. You may cast any number of the copies without paying their mana costs.';
  const t = playedWhole({ hands: [[gain('Now', 1)], []], graveyards: [[gain('Old', 5)], []], battlefield: [[thing('Guns', text, 'Enchantment')], []] } as never);
  t.cast(0, 'Now', both(say(true), (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.slice(0, p.body.max) } : undefined)));
  expect([t.life(0), exiled(t)]).toEqual([46, ['Old']]);
});

it('protection from what was cast this turn (CR 702.16)', () => {
  expect(understood('Flying, protection from spells and from permanents that were cast this turn\nMadness—Pay six {C}.', false)).toBe(true);
  const cast = { types: ['creature' as const], enteredThisTurn: true as const, trait: { wasCast: true as const } };
  const t2 = playedWhole({ hands: [[being('New', '2/2', '', 'Creature — Bear', '{G}')], []], battlefield: [[being('Old', '2/2')], []] });
  t2.cast(0, 'New');
  expect(['New', 'Old'].map((n) => matchesFilter(t2.sc.state, cast, of(t2, n), { controller: 0, source: null }, t2.sc.lib))).toEqual([true, false]);
});

it('a copy of one of those that came from a graveyard (CR 603.2c, 608.2d)', () => {
  const text = "Whenever one or more other creatures you control enter, if they entered or were cast from a graveyard, create a token that's a copy of one of them. This ability triggers only once each turn.";
  const t = playedWhole({ hands: [[being('Hand', '1/1'), spell('Return all creature cards from your graveyard to the battlefield.', '{B}', 'Rise')], []], graveyards: [[being('One', '3/3'), being('Two', '4/4')], []], battlefield: [[being('Diviner', '1/1', text)], []] } as never);
  t.cast(0, 'Hand');
  expect(countNamed(t, 'Hand')).toBe(1);
  t.cast(0, 'Rise', pick('Two'));
  expect([countNamed(t, 'One'), countNamed(t, 'Two')]).toEqual([1, 2]);
});

it('counters for those who want them, and what comes with them', () => {
  const goads = 'At the beginning of your end step, each player may put two +1/+1 counters on a creature they control. Goad each creature that had counters put on it this way.';
  const truce = "At the beginning of your upkeep, each player may put two +1/+1 counters on a creature they control. If a player does, creatures that player controls can't attack you or planeswalkers you control until your next turn.";
  const a = playedWhole({ battlefield: [[being('Ant', '2/2', goads)], [being('Ox', '3/3')]] });
  until(a, (s) => s.turn.step === 'end', (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: p.seat === 1 } : undefined));
  expect([countersOf(a, 'Ant'), countersOf(a, 'Ox')]).toEqual([0, 2]);
  expect(goadedBy(a.sc.state, ruleBoard(a.sc.state, a.sc.lib), of(a, 'Ox')).size).toBe(1);
  const b = playedWhole({ players: 3, turn: { step: 'untap', active: 0, number: 4 }, battlefield: [[being('Advokist', '1/4', truce)], [being('Ox', '3/3')], [being('Cat', '3/3')]] } as never);
  until(b, (s) => s.turn.step === 'main1', (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: p.seat === 1 } : undefined));
  expect([countersOf(b, 'Ox'), countersOf(b, 'Cat')]).toEqual([2, 0]);
  expect(b.sc.state.combatRules?.filter((r) => r.rule.k === 'cantAttackYou').length).toBe(1);
});

it('damage that is prevented, whatever prevents it (CR 615.13)', () => {
  const t = playedWhole({ hands: [[being('Squire', '1/1', 'When this creature enters, prevent all damage that would be dealt to you this turn.\nWhenever damage that would be dealt to you is prevented, put that many +1/+1 counters on this creature.')], [readCard('Bolt', 'Instant', '{R}', 'Bolt deals 3 damage to any target.')]] });
  t.cast(0, 'Squire');
  t.d.act(0, { t: 'pass' });
  t.cast(1, 'Bolt', aimAt([0]));
  expect([t.life(0), countersOf(t, 'Squire')]).toEqual([40, 3]);
  const u = playedWhole({ hands: [[], [readCard('Bolt', 'Instant', '{R}', 'Bolt deals 3 damage to any target.')]], battlefield: [[being('Squire', '1/1', 'Whenever damage that would be dealt to you is prevented, put that many +1/+1 counters on this creature.'), thing('Wall', 'If a source would deal damage to you, prevent 1 of that damage.', 'Enchantment')], []] });
  u.d.act(0, { t: 'pass' });
  u.cast(1, 'Bolt', aimAt([0]));
  expect([u.life(0), countersOf(u, 'Squire')]).toEqual([38, 1]);
});

it('a copy that fades unless what it copies fades already (CR 707.9)', () => {
  const text = "You may have this creature enter as a copy of any creature on the battlefield, except it has vanishing 3 if that creature doesn't have vanishing.";
  const play = (model: string, ability: string): PlayTable => {
    const t = playedWhole({ hands: [[being('Shape', '0/0', text, 'Creature — Shapeshifter', '{U}')], []], battlefield: [[], [being(model, '4/4', ability)]] });
    t.cast(0, 'Shape', both(say(true), pick(model)));
    return t;
  };
  const mine = (t: PlayTable) => t.sc.state.zones.battlefield.map((id) => chars(t.sc.state, t.sc.lib, id)).find((d) => d.controller === 0);
  const plain = mine(play('Ox', ''));
  expect([plain?.name, plain?.counters.time]).toEqual(['Ox', 3]);
  expect(mine(play('Fader', 'Vanishing 2'))?.counters.time).toBe(2);
});

it('another player than the one who cast it (CR 115.1)', () => {
  const text = "Whenever a player casts their first spell each turn, choose another target player. Lord deals damage equal to that spell's mana value to the chosen player.";
  const t = playedWhole({ players: 3, hands: [[gain('Song', 1, '{2}{U}'), gain('Two', 1, '{2}{U}')], [], []], battlefield: [[readCard('Lord', 'Creature — Human', '{3}{B}', text, '5/5')], [], []] } as never);
  let legal: unknown = null;
  t.cast(0, 'Song', (p) => { if (p.body.k !== 'targets') return undefined; legal = p.body.legal; return { k: 'targets', chosen: [[{ player: 2 }]] }; });
  expect(legal).toEqual([[{ player: 1 }, { player: 2 }]]);
  t.cast(0, 'Two');
  expect([t.life(0), t.life(1), t.life(2)]).toEqual([42, 40, 37]);
});

it('a land that loses all it was while it has such a counter (CR 305.7)', () => {
  const text = 'Whenever this creature attacks, put a blight counter on target land. For as long as that land has a blight counter on it, it loses all land types and abilities and has "{T}: Add {C}."';
  const t = playedWhole({ hands: [[spell('Remove all counters from target permanent.', '{0}', 'Clean')], []], battlefield: [[being('God', '5/5', text)], [land('Wood', '', 'Basic Land — Forest')]] });
  fight(t, [['God', 1]], [], aimAt(['Wood']));
  const d = of(t, 'Wood');
  expect([d.subtypes, d.abilities.length, countersOf(t, 'Wood', 'blight')]).toEqual([[], 1, 1]);
  t.cast(0, 'Clean', aimAt(['Wood']));
  expect(of(t, 'Wood').subtypes).toEqual(['Forest']);
});

it('a player who may block with one creature only (CR 509.1b)', () => {
  const t = playedWhole({ battlefield: [[being('Cat', '3/2', "Whenever this creature attacks, each opponent can't block with more than one creature this combat."), being('Dog', '2/2')], [being('A', '1/1'), being('B', '1/1')]] });
  expect(() => fight(t, [['Cat', 1], ['Dog', 1]], [['A', 'Cat'], ['B', 'Dog']])).toThrow(/more than one creature/);
  const u = playedWhole({ battlefield: [[being('Cat', '3/2', "Whenever this creature attacks, each opponent can't block with more than one creature this combat."), being('Dog', '2/2')], [being('A', '1/1'), being('B', '1/1')]] });
  fight(u, [['Cat', 1], ['Dog', 1]], [['A', 'Dog']]);
  expect(names(u, 'graveyard', 1)).toEqual(['A']);
});

it('mana for what the countered spell was paid with (CR 608.2h)', () => {
  const text = 'Counter target spell. If you control a Wizard, add an amount of {C} equal to the amount of mana spent to cast that spell at the beginning of your next main phase.';
  const t = playedWhole({ turn: { active: 1, number: 4, priority: 1 }, hands: [[readCard('Sculpt', 'Instant', '{U}', text)], [gain('Big', 9, '{3}{U}')]], battlefield: [[being('Mage', '1/1', '', 'Creature — Wizard')], []], libraries: [[being('A'), being('B')], [being('C'), being('D')]] } as never);
  t.put(1, 'Big');
  t.d.act(1, { t: 'pass' });
  t.cast(0, 'Sculpt', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: t.sc.state.zones.stack[0] as string }]] } : undefined));
  expect(t.life(1)).toBe(40);
  for (let i = 0; i < 300 && !(t.sc.state.turn.step === 'main1' && t.sc.state.turn.active === 0 && (t.sc.state.players[0]?.pool.length ?? 0) > 0); i++) { if (t.sc.state.pending) t.settle(); else t.d.act(t.sc.state.turn.priority ?? 0, { t: 'pass' }); }
  expect((t.sc.state.players[0]?.pool ?? []).map((u) => u.type).join('')).toBe('CCCC');
});

it("one more upkeep after a player's first (CR 500.9)", () => {
  const text = "Enchant player\nAt the beginning of enchanted player's first upkeep each turn, that player gets an additional upkeep step after this step.";
  const t = playedWhole({ turn: { step: 'main1', active: 1, number: 4 }, hands: [[], [readCard('Haze', 'Enchantment — Aura', '{2}{U}', text)]], battlefield: [[thing('Bell', 'At the beginning of your upkeep, you gain 1 life.')], []], libraries: [[being('A'), being('B')], []] } as never);
  t.cast(1, 'Haze', aimAt([0]));
  until(t, (s) => s.turn.step === 'main1' && s.turn.active === 0);
  expect([t.life(0), t.hand(0).length]).toEqual([42, 1]);
});

it('creatures that nobody paid for (CR 601.2h)', () => {
  const text = 'Whenever Sly and/or one or more other nontoken creatures you control enter, if none of them were cast or no mana was spent to cast them, draw a card.';
  const t = playedWhole({ hands: [[readCard('Sly', 'Legendary Creature — Ninja', '{U}{B}', text, '2/3'), being('Free', '1/1', '', 'Creature — Bear', '{0}'), being('Paid'), spell('Put a creature card from your hand onto the battlefield.', '{G}', 'Lure'), being('Lured')], []], libraries: [[being('A'), being('B')], []] } as never);
  const left = (): number => (t.sc.state.zones.library[0] ?? []).length;
  t.cast(0, 'Sly');
  t.cast(0, 'Paid');
  expect(left()).toBe(2);
  t.cast(0, 'Free');
  expect(left()).toBe(1);
  t.cast(0, 'Lure', pick('Lured'));
  expect(left()).toBe(0);
});

it('of the creatures that dealt the damage, and no other (CR 701.21a)', () => {
  const text = 'Whenever one or more creatures deal combat damage to you, each opponent sacrifices a creature of their choice that dealt combat damage to you this turn.';
  const t = playedWhole({ turn: { step: 'main1', active: 1, number: 4 }, battlefield: [[being('King', '5/3', text)], [being('Small', '1/1'), being('Home', '1/1')]] } as never);
  fight(t, [['Small', 0]], []);
  expect([t.life(0), names(t, 'graveyard', 1)]).toEqual([39, ['Small']]);
});

it('all that came into the graveyard of an enchanted player this turn (CR 404.1)', () => {
  const text = 'Enchant player\nAt the beginning of each end step, enchanted player mills X cards, where X is the number of cards put into their graveyard from anywhere this turn.';
  const deck = ['A', 'B', 'C', 'D', 'E', 'F'].map((n) => being(n));
  const t = playedWhole({ hands: [[readCard('Frayed', 'Enchantment — Aura', '{2}{U}', text), spell('Target player mills two cards.', '{U}', 'Glimpse'), spell('You mill a card.', '{U}', 'Own')], []], libraries: [[being('Mine'), being('Mine 2')], deck] });
  t.cast(0, 'Frayed', aimAt([1]));
  t.cast(0, 'Glimpse', aimAt([1]));
  t.cast(0, 'Own');
  until(t, (s) => s.turn.step === 'end' && s.zones.stack.length === 0);
  expect([names(t, 'graveyard', 1).sort(), names(t, 'library', 0)]).toEqual([['A', 'B', 'C', 'D'], ['Mine 2']]);
});

it('each player the creature attacked this turn loses (CR 104.3e)', () => {
  const text = 'At the beginning of your end step, if you have at least 15 life more than your starting life total, each player this creature attacked this turn loses the game.';
  const play = (life: number): boolean[] => {
    const deck = (): ReturnType<typeof being>[] => [being('A'), being('B')];
    const t = playedWhole({ players: 3, life: [life, 40, 40], battlefield: [[being('Fate', '2/6', text), being('Other')], [], []], libraries: [deck(), deck(), deck()] } as never);
    t.sc.state.settings.startingLife = 40;
    fight(t, [['Fate', 1], ['Other', 2]], []);
    until(t, (s) => s.turn.active !== 0, say(true));
    return t.sc.state.players.map((p) => p.status === 'lost');
  };
  expect(play(60)).toEqual([false, true, false]);
  expect(play(54)).toEqual([false, false, false]);
});

it('counters for what each creature has over its base power (CR 208.4b)', () => {
  const text = "Whenever Ahau attacks, for each creature you control with power greater than that creature's base power, put a number of +1/+1 counters on that creature equal to the difference.";
  const t = playedWhole({ battlefield: [[readCard('Ahau', 'Legendary Creature — Cat', '{2}{G}{W}', text, '3/4'), placed(being('Grown', '2/2'), { counters: { '+1/+1': 3 } } as never), being('Plain', '2/2')], []] });
  fight(t, [['Ahau', 1]], []);
  expect(['Ahau', 'Grown', 'Plain'].map((n) => countersOf(t, n, '+1/+1'))).toEqual([0, 6, 0]);
});

it('up to so many counters, some of them left out (CR 601.2d)', () => {
  const text = 'At the beginning of each end step, if you gained life this turn, distribute up to that many +1/+1 counters among any number of other target creatures.';
  const t = playedWhole({ hands: [[gain('Song', 5)], []], battlefield: [[being('Horn', '2/2', text), being('Ox'), being('Elk')], []], libraries: [[being('A')], [being('B')]] });
  t.cast(0, 'Song');
  until(t, (s) => s.turn.step === 'end', both(aimAt(['Ox', 'Elk']), (p) => (p.body.k === 'divide' ? { k: 'divide', amounts: [1, 2] } : undefined)));
  expect(t.asked.find((p) => p.body.k === 'divide')?.body).toMatchObject({ total: 5, upTo: true });
  expect(['Horn', 'Ox', 'Elk'].map((n) => countersOf(t, n, '+1/+1'))).toEqual([0, 1, 2]);
});

it('ten cards instead of two for the same players (CR 608.2c)', () => {
  const text = "At the beginning of your upkeep, any number of target players each mill two cards. If you're the monarch, each of those players mills four cards instead.";
  const play = (crowned: boolean): number[] => {
    const deck = (): ReturnType<typeof being>[] => Array.from({ length: 7 }, (_x, k) => being('Card ' + k));
    const t = playedWhole({ turn: { step: 'untap', active: 0, number: 3 }, battlefield: [[thing('Court', text, 'Enchantment')], []], libraries: [deck(), deck()], } as never);
    if (crowned) t.sc.state.monarch = 0;
    until(t, (s) => s.turn.step === 'draw', aimAt([0, 1]));
    return [0, 1].map((seat) => names(t, 'graveyard', seat).length);
  };
  expect(play(false)).toEqual([2, 2]);
  expect(play(true)).toEqual([4, 4]);
});

it('a truce ends when either one attacks the other (CR 508.3a)', () => {
  const text = "Enchant opponent\nAt the beginning of enchanted opponent's end step, you and that player each draw a card.\nWhen you attack enchanted opponent or a planeswalker they control or when they attack you or a planeswalker you control, sacrifice this Aura.";
  const play = (active: number, to: number): string[] => {
    const t = playedWhole({ players: 3, turn: { step: 'main1', active, number: 4 }, hands: [[], [], []], battlefield: [[being('Mine'), readCard('Truce', 'Enchantment — Aura', '{1}{W}', text)], [being('Theirs')], [being('Third')]] } as never);
    const truce = t.sc.state.objects[t.sc.id('Truce')] as GameObject;
    truce.attachedTo = { player: 1 };
    fight(t, [[active === 0 ? 'Mine' : active === 1 ? 'Theirs' : 'Third', to]], []);
    return names(t, 'graveyard', 0);
  };
  expect(play(0, 1)).toEqual(['Truce']);
  expect(play(0, 2)).toEqual([]);
  expect(play(1, 0)).toEqual(['Truce']);
  expect(play(1, 2)).toEqual([]);
  expect(play(2, 0)).toEqual([]);
});

it('an equip ability for what the card itself calls worthy (CR 702.6e)', () => {
  const text = "Equip worthy {1} (A creature is worthy if it's a legendary non-Villain that's red and/or white.)";
  const god = (name: string, type: string, cost: string) => readCard(name, type, cost, '', '2/2');
  const t = playedWhole({ battlefield: [[thing('Hammer', text, 'Legendary Artifact — Equipment'), god('Good', 'Legendary Creature — God', '{R}'), god('Bad', 'Legendary Creature — God Villain', '{R}'), god('Plain', 'Creature — God', '{W}'), god('Blue', 'Legendary Creature — God', '{U}')], []] });
  let legal: unknown = null;
  const act = legalActions(t.sc.state, t.sc.lib, 0).find((h) => h.action.t === 'activate' && h.action.obj === t.sc.id('Hammer'))?.action;
  t.activate(0, 'Hammer', act?.t === 'activate' ? act.ability : 0, (p) => { if (p.body.k === 'targets') legal = p.body.legal; return undefined; });
  expect(legal === null || JSON.stringify(legal) === JSON.stringify([[{ obj: t.sc.id('Good') }]])).toBe(true);
  expect(of(t, 'Good').id).toBe((t.sc.state.objects[t.sc.id('Hammer')]?.attachedTo as { obj: string }).obj);
});

it('a copy of a permanent spell with more than it says (CR 707.10f)', () => {
  const text = 'Whenever you cast a spell from exile, copy it. You may choose new targets for the copy. If it\'s a permanent spell, the copy gains haste and "At the beginning of the end step, sacrifice this permanent."';
  const t = playedWhole({ hands: [[spell('Exile the top card of your library. You may play that card this turn.', '{R}', 'Look'), spell('Exile the top card of your library. You may play that card this turn.', '{R}', 'Look 2')], []], battlefield: [[being('Boar', '4/6', text)], []], libraries: [[being('Ox'), gain('Song', 3), being('Z')], []] });
  t.cast(0, 'Look');
  t.cast(0, 'Ox');
  const two = () => t.sc.state.zones.battlefield.map((id) => chars(t.sc.state, t.sc.lib, id)).filter((d) => d.name === 'Ox');
  expect(two().map((d) => d.keywords.includes('haste')).sort()).toEqual([false, true]);
  t.cast(0, 'Look 2');
  t.cast(0, 'Song');
  expect(t.life(0)).toBe(46);
  until(t, (s) => s.turn.step === 'end');
  expect(two()).toHaveLength(1);
});

it('one spell of each card type from among exiled cards (CR 205.2a, 611.2a)', () => {
  const text = 'Exile the top six cards of your library. You may put a land card from among them onto the battlefield. Until end of turn, for each nonland card type, you may cast a spell of that type from among the exiled cards without paying its mana cost.';
  const deck = [being('Ox'), being('Elk'), land('Glade'), readCard('Golem', 'Artifact Creature — Golem', '{5}', '', '3/3'), gain('Song', 2), gain('Hymn', 4), being('Under')];
  const t = playedWhole({ hands: [[spell(text, '{6}{U}{U}', 'Augur')], []], libraries: [deck, []] });
  t.cast(0, 'Augur', pick('Glade'));
  expect(of(t, 'Glade').zone).toBe('battlefield');
  const castable = (): string[] => legalActions(t.sc.state, t.sc.lib, 0).flatMap((h) => (h.action.t === 'cast' ? t.names([h.action.obj]) : [])).sort();
  expect(castable()).toEqual(['Elk', 'Golem', 'Hymn', 'Ox', 'Song']);
  t.cast(0, 'Song');
  expect(castable()).toEqual(['Elk', 'Golem', 'Ox']);
  t.cast(0, 'Ox');
  // Only as the artifact spell now: both creatures were not.
  expect(castable()).toEqual(['Golem']);
  t.cast(0, 'Golem');
  expect(castable()).toEqual([]);
  expect([t.life(0), exiled(t).sort()]).toEqual([42, ['Elk', 'Hymn']]);
});

it('a table that gives X (CR 706.3)', () => {
  const text = '{4}, {T}: Roll a d20. Each opponent exiles cards from the top of their library until they exile an instant or sorcery card, then shuffles the rest into their library. You may cast up to X instant and/or sorcery spells from among cards exiled this way without paying their mana costs.\n1—9 | X is one.\n10—19 | X is two.\n20 | X is three.';
  const wand = thing('Wand', text);
  const t = playedWhole({ players: 3, battlefield: [[wand], [], []], libraries: [[], [land('L1'), gain('One', 1), gain('Later', 9)], [land('L2'), gain('Two', 2)]] } as never);
  t.activate(0, 'Wand', 0, (p, x) => (p.body.k === 'chooseObjects' && p.body.from.length > 0 ? { k: 'chooseObjects', objs: p.body.from.slice(0, 1) } : p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : void x));
  const rolled = JSON.stringify(t.sc.state.objects).length > 0 ? t.life(0) - 40 : 0;
  // One of them, or both with a 10 or more.
  expect([1, 2, 3]).toContain(rolled);
  expect([names(t, 'library', 1).sort(), names(t, 'library', 2)]).toEqual([['L1', 'Later'], ['L2']]);
  expect(exiled(t)).toHaveLength(rolled === 3 ? 0 : 1);
});

it("a spell out of another player's hand (CR 608.2g, 400.2)", () => {
  const text = "Whenever this creature deals combat damage to a player, look at that player's hand. You may cast a spell from among those cards without paying its mana cost.";
  const t = playedWhole({ battlefield: [[being('Oni', '4/4', text)], []], hands: [[], [being('Ox', '5/5'), land('Glade'), gain('Song', 2)]] });
  fight(t, [['Oni', 1]], [], (p) => (p.body.k === 'chooseObjects' && p.body.max === 1 ? { k: 'chooseObjects', objs: p.body.from.filter((id) => t.names([id])[0] === 'Ox') } : undefined));
  const ox = of(t, 'Ox');
  expect([ox.controller, ox.owner, ox.zone, names(t, 'hand', 1).sort()]).toEqual([0, 1, 'battlefield', ['Glade', 'Song']]);
  const q = t.asked.find((p) => p.title === 'choosing a card to cast');
  expect([q?.seat, q?.private]).toEqual([0, true]);
});

it('an ability copied X times, which no copy is made of (CR 707.10)', () => {
  const text = "{X}{X}, {T}: Copy target activated or triggered ability you control X times. You may choose new targets for the copies. This ability can't be copied and X can't be 0.";
  const t = playedWhole({ battlefield: [[being('Mime', '2/4', text), being('Mime 2', '2/4', text), thing('Bell', '{0}: You gain 3 life.')], []] });
  const index = (name: string): number => { const a = legalActions(t.sc.state, t.sc.lib, 0).find((h) => h.action.t === 'activate' && h.action.obj === t.sc.id(name))?.action; return a?.t === 'activate' ? a.ability : 0; };
  t.d.act(0, { t: 'activate', obj: t.sc.id('Bell'), ability: 0 });
  const bell = t.sc.state.zones.stack[0] as string;
  t.activate(0, 'Mime', index('Mime'), (p) => (p.body.k === 'x' ? { k: 'x', x: 2 } : p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: bell }]] } : undefined));
  until(t, () => true);
  expect(t.life(0)).toBe(49);
});

it('a choice that hands a spell to somebody else (CR 701.55a)', () => {
  const text = 'Each opponent faces a villainous choice — They exile cards from the top of their library until they exile a nonland card, then you may cast that card without paying its mana cost, or that player exiles the top four cards of their library and ~ deals damage equal to the total mana value of those exiled cards to that player.'.replaceAll('~', 'Snare');
  const play = (mode: number): PlayTable => {
    const t = playedWhole({ hands: [[spell(text, '{2}{R}{R}', 'Snare')], []], libraries: [[], [land('L1'), being('Ox', '5/5', '', 'Creature — Ox', '{3}{G}'), being('Elk'), being('Cat'), being('Dog')]] });
    t.cast(0, 'Snare', both((p) => (p.body.k === 'modes' ? { k: 'modes', modes: [mode] } : undefined), say(true)));
    return t;
  };
  const a = play(0);
  expect([of(a, 'Ox').controller, exiled(a), a.life(1)]).toEqual([0, ['L1'], 40]);
  const b = play(1);
  expect([exiled(b).length, b.life(1)]).toEqual([4, 32]);
});

it('one more combat for some creatures only (CR 500.8, 508.1c)', () => {
  const text = 'Whenever this creature deals combat damage to a player, untap all lands you control. After this phase, there is an additional combat phase. Only land creatures can attack during that combat phase.';
  const t = playedWhole({ battlefield: [[being('Bumi', '5/4', text), being('Rested'), readCard('Walker', 'Land Creature — Dryad', '', '', '1/1')], []] });
  t.d.act(0, { t: 'pass' });
  until(t, (s) => s.turn.step === 'endCombat', (p) => (p.body.k === 'attackers' ? { k: 'attackers', attacks: [{ id: t.sc.id('Bumi'), target: { player: 1 } }] } : undefined));
  let offered: string[] = [];
  until(t, (s) => s.turn.step === 'main2', (p) => { if (p.body.k === 'attackers') offered = t.names(p.body.options.map((o) => o.id)); return undefined; });
  expect([t.life(1), offered]).toEqual([35, ['Walker']]);
});

it('X doubled, and copied where it was paid (CR 107.3, 107.3m)', () => {
  const text = "Whenever you cast a permanent spell with a mana cost that contains {X}, double the value of X.\nWhenever you cast an instant or sorcery spell or activate an ability, if that spell's mana cost or that ability's activation cost contains {X}, copy that spell or ability. You may choose new targets for the copy.";
  const hydra = readCard('Hydra', 'Creature — Hydra', '{X}{G}', 'This creature enters with X +1/+1 counters on it.', '0/0');
  const t = playedWhole({ battlefield: [[thing('Bloom', text, 'Enchantment', '{2}{G}'), thing('Well', '{X}, {T}: You gain X life.'), thing('Bell', '{1}: You gain 10 life.')], []], hands: [[hydra, readCard('Gush', 'Sorcery', '{X}{U}', 'You gain X life.'), gain('Song', 1)], []], pools: ['U'.repeat(20) + 'G'.repeat(9), ''] } as never);
  const x3: Chooser = (p) => (p.body.k === 'x' ? { k: 'x', x: 3 } : undefined);
  t.cast(0, 'Hydra', x3);
  expect(countersOf(t, 'Hydra')).toBe(6);
  t.cast(0, 'Gush', x3);
  expect(t.life(0)).toBe(46);
  t.cast(0, 'Song');
  expect(t.life(0)).toBe(47);
  t.activate(0, 'Well', 0, x3);
  expect(t.life(0)).toBe(53);
  t.activate(0, 'Bell', 0);
  expect(t.life(0)).toBe(63);
});

it('a discard put on top of the library instead, if its player likes (CR 614.1a, 701.9c)', () => {
  const leng = 'If an effect causes you to discard a card, discard it, but you may put it on top of your library instead of into your graveyard.';
  expect(understood(leng, false)).toBe(true);
  const put = (n: number): Chooser => (p) => (p.body.k === 'replacement' ? { k: 'replacement', choice: n } : undefined);
  const play = (n: number, text = 'Discard a card.') => {
    const t = playedWhole({ battlefield: [[thing('Shelf', leng)], []], hands: [[spell(text), being('Ox')], []], libraries: [[land('Rock')], []] });
    t.cast(0, 'Test Spell', put(n));
    return [t.names(t.sc.state.zones.graveyard[0] ?? []), t.names(t.sc.state.zones.library[0] ?? [])];
  };
  expect(play(0)).toEqual([['Test Spell'], ['Rock', 'Ox']]);
  expect(play(1)[1]).toEqual(['Rock']);
  // Not of a cost (CR 118.12 and the word "effect").
  const t = playedWhole({ battlefield: [[thing('Shelf', leng), thing('Mill', 'Discard a card: You gain 1 life.')], []], hands: [[being('Ox')], []], libraries: [[land('Rock')], []] });
  t.activate(0, 'Mill', 0);
  expect(names(t, 'graveyard', 0)).toEqual(['Ox']);
});

it('what adapts once more (CR 701.46)', () => {
  const t = playedWhole({ battlefield: [[being('Cub', '1/1', '{1}: Adapt 2.'), being('Aide', '1/1', '{T}: The next time target creature adapts this turn, it adapts as though it had no +1/+1 counters on it.')], []] });
  t.activate(0, 'Cub', 0); t.activate(0, 'Cub', 0);
  expect(countersOf(t, 'Cub')).toBe(2);
  t.activate(0, 'Aide', 0, aimAt(['Cub']));
  t.activate(0, 'Cub', 0); t.activate(0, 'Cub', 0);
  expect(countersOf(t, 'Cub')).toBe(4);
});

it('creatures that enter as something more (CR 614.1c)', () => {
  const t = playedWhole({ battlefield: [[being('Brewer', '2/4', "Each other creature you control enters with a number of additional +1/+1 counters on it equal to this creature's power and as a Mutant in addition to its other types.")], []], hands: [[being('Ox'), spell('Create a 1/1 green Saproling creature token.'), spell('Destroy target creature.', '{1}{B}', 'Doom')], []] });
  t.cast(0, 'Ox'); t.cast(0, 'Test Spell');
  expect([of(t, 'Ox').subtypes, countersOf(t, 'Ox')]).toEqual([['Bear', 'Mutant'], 2]);
  expect([of(t, 'Saproling').subtypes, countersOf(t, 'Saproling')]).toEqual([['Saproling', 'Mutant'], 2]);
  t.cast(0, 'Doom', aimAt(['Brewer']));
  expect(of(t, 'Ox').subtypes).toEqual(['Bear', 'Mutant']);
});

it('the type of mana noted (CR 106.1b)', () => {
  const gem = thing('Gem', "{1}, {T}: Put a charge counter on this artifact. Note the type of mana spent to pay this activation cost. Activate only if there are no charge counters on this artifact.\n{T}, Remove a charge counter from this artifact: Add one mana of this artifact's last noted type.", 'Artifact', '{0}');
  const t = playedWhole({ battlefield: [[gem], []], pools: ['U', ''] } as never);
  t.activate(0, 'Gem', 0);
  const o = t.sc.state.objects[t.sc.id('Gem')] as GameObject;
  expect([o.chosen?.noted, countersOf(t, 'Gem', 'charge')]).toEqual(['U', 1]);
  o.status.tapped = false;
  t.d.act(0, { t: 'manaAbility', obj: o.id, ability: 1, choice: null });
  expect(t.sc.state.players[0]?.pool.map((m) => m.type)).toEqual(['U']);
});

it("other planeswalkers' loyalty abilities (CR 613.1f)", () => {
  const all = readCard('Elder', 'Legendary Planeswalker — Elder', '{3}{B}', '~ has all loyalty abilities of all other planeswalkers on the battlefield.\n[+1]: You draw a card.', undefined);
  expect(all.extra.every((a) => a.conf === 'understood')).toBe(true);
  const t = playedWhole({ battlefield: [[{ ...all, counters: { loyalty: 4 } } as never], [{ ...readCard('Sage', 'Planeswalker — Sage', '{2}{U}', '[+2]: You gain 3 life.\n[−1]: Draw a card.'), counters: { loyalty: 3 } } as never]], libraries: [[being('Ox')], []] });
  expect(of(t, 'Elder').abilities.filter((a) => a.ir.kind === 'activated').length).toBe(3);
  expect(of(t, 'Sage').abilities.length).toBe(2);
});

it('a creature that comes back as a face-down land (CR 708.2a)', () => {
  const t = playedWhole({ battlefield: [[being('Warden', '3/3', "Whenever another nontoken creature you control dies, you may return it to the battlefield face down under its owner's control. It's a Forest land."), being('Ox', '2/2', 'Flying')], []], hands: [[spell('Destroy target creature.', '{1}{B}', 'Doom'), spell('Return target creature to its owner\'s hand.', '{1}{U}', 'Lift')], []] });
  const mine = (): string[] => t.sc.state.zones.battlefield.filter((id) => t.sc.state.objects[id]?.status.faceDown);
  t.cast(0, 'Doom', both(aimAt(['Ox']), say(true)));
  const down = chars(t.sc.state, t.sc.lib, mine()[0] as string);
  expect([mine().length, down.types, down.subtypes, down.power, down.name, down.keywords, down.abilities.map((a) => a.ir.kind)]).toEqual([1, ['land'], ['Forest'], null, '', [], ['activated']]);
  expect(legalActions(t.sc.state, t.sc.lib, 0).some(({ action: a }) => a.t === 'manaAbility' && a.obj === down.id)).toBe(true);
});

it('a card of each card type among those revealed (CR 205.2a)', () => {
  const text = 'When this creature enters, reveal the top ten cards of your library. For each card type, you may put a card of that type from among the revealed cards into your hand. Put the rest on the bottom of your library in a random order.';
  const lib = [being('Ox'), being('Elk'), land('Rock'), thing('Golem', '', 'Artifact Creature — Golem'), ...Array.from({ length: 6 }, (_, i) => land('Hill ' + i)), being('Deep')];
  const t = playedWhole({ hands: [[being('Seer', '7/7', text)], []], libraries: [lib, []] });
  t.cast(0, 'Seer', (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.filter((id) => ['Ox', 'Golem', 'Rock'].includes(t.names([id])[0] as string)) } : undefined));
  expect(names(t, 'hand', 0).sort()).toEqual(['Golem', 'Ox', 'Rock']);
  expect(top(t, 0, 1)).toEqual(['Deep']);
});

const back = "When ~ leaves the battlefield, return the exiled cards to their owners' hands.";
const life = (t: PlayTable, seat: number) => t.sc.state.players[seat]?.life;
const exileBoth = 'When ~ enters, you may exile up to three other target creatures from the battlefield and/or creature cards from graveyards.\n' + back;
it('creatures of the battlefield and creature cards of graveyards as targets of one word (CR 115.2)', () => {
  const t = playedWhole({ battlefield: [[], [being('Ox'), being('Cow')]], hands: [[being('Warden', '5/6', exileBoth), spell('Destroy target creature.', '{1}{B}', 'Doom')], []], graveyards: [[being('Elk'), land('Rock')], []], pools: ['GGGGGBBB', ''] } as never);
  let seen: string[] = [];
  const three: Chooser = (p) => {
    if (p.body.k !== 'targets') return undefined;
    seen = (p.body.legal[0] ?? []).flatMap((c) => ('obj' in c ? t.names([c.obj]) : []));
    return aimAt(['Ox', 'Elk'])(p, t);
  };
  t.cast(0, 'Warden', both(three, say(true)));
  expect(seen.sort()).toEqual(['Cow', 'Elk', 'Ox']);
  expect(exiled(t).sort()).toEqual(['Elk', 'Ox']);
  t.cast(0, 'Doom', aimAt(['Warden']));
  expect([names(t, 'hand', 0), names(t, 'hand', 1)]).toEqual([['Elk'], ['Ox']]);
});

it('whenever it trains (CR 702.149c)', () => {
  const t = playedWhole({ battlefield: [[being('Scout', '1/2', 'Training\nWhenever this creature trains, you gain 3 life.'), being('Ox', '4/4')], []] });
  fight(t, [['Scout', 1], ['Ox', 1]], []);
  expect([countersOf(t, 'Scout'), life(t, 0)]).toEqual([1, 43]);
});

it("a permanent that can't be sacrificed this turn (CR 701.21)", () => {
  const t = playedWhole({ battlefield: [[being('Ox'), thing('Altar', 'Sacrifice a creature: You gain 1 life.')], []], hands: [[spell("Untap target creature. It can't be sacrificed this turn.", '{G}', 'Keep')], [spell('Target player sacrifices a creature.', '{B}', 'Edict', 'Instant')]] });
  t.cast(0, 'Keep', aimAt(['Ox']));
  expect(legalActions(t.sc.state, t.sc.lib, 0).some(({ action: a }) => a.t === 'activate' && a.obj === t.sc.id('Altar'))).toBe(false);
  t.d.act(0, { t: 'pass' }); t.cast(1, 'Edict', aimAt([0] as never));
  expect(of(t, 'Ox').zone).toBe('battlefield');
});

it('if you do, of the offer a won flip makes (CR 705)', () => {
  const text = 'Flip a coin. If you lose the flip, ~ deals 1 damage to you. If you win the flip, you may sacrifice a creature. If you do, draw a card.';
  expect(understood(text)).toBe(true);
  const won = new Set<string>();
  for (let seed = 1; seed < 12; seed++) {
    const t = playedWhole({ seed, battlefield: [[being('Ox')], []], hands: [[spell(text)], []], libraries: [[being('Elk')], []] } as never);
    t.cast(0, 'Test Spell', say(true));
    const gone = !t.sc.state.zones.battlefield.includes(t.sc.id('Ox'));
    expect([names(t, 'hand', 0), life(t, 0)]).toEqual(gone ? [['Elk'], 40] : [[], 39]);
    won.add(String(gone));
  }
  expect(won.size).toBe(2);
});

it('two chosen players, and the other of them (CR 607.2d)', () => {
  const text = 'As this creature enters, choose two players.\nWhenever damage is dealt to one of the chosen players, the other chosen player also loses that much life.';
  const t = playedWhole({ players: 3, hands: [[being('Sower', '5/5', text), spell('~ deals 3 damage to target player.', '{R}', 'Bolt'), spell('~ deals 2 damage to target player.', '{R}', 'Shock')], [], []], battlefield: [[], [], []] } as never);
  let n = 0;
  t.cast(0, 'Sower', (p) => (p.body.k === 'choosePlayer' ? { k: 'choosePlayer', seat: [1, 2][n++] as number } as never : undefined));
  const o = t.sc.state.objects[t.sc.id('Sower')] as GameObject;
  expect([o.chosen?.player, o.chosen?.second]).toEqual([1, 2]);
  t.cast(0, 'Bolt', aimAt([1] as never));
  expect([0, 1, 2].map((s) => life(t, s))).toEqual([40, 37, 37]);
  t.cast(0, 'Shock', aimAt([2] as never));
  expect([0, 1, 2].map((s) => life(t, s))).toEqual([40, 35, 35]);
});

it("the total of one or more dice, and mana that pays nothing generic (CR 107.4b, 706.2)", () => {
  const box = thing('Box', 'Whenever you roll one or more dice, put a number of charge counters on this artifact equal to the result.');
  const t = playedWhole({ battlefield: [[box], []], hands: [[spell('Roll a d20.')], []] });
  const rolled = t.cast(0, 'Test Spell').flatMap((e) => (e.e.k === 'roll' ? [e.e.result] : []));
  expect([countersOf(t, 'Box', 'charge')]).toEqual(rolled);
  const well = being('Well', '5/5', "{T}: Add {W}{U}{B}{R}{G}. This mana can't be spent to pay generic mana costs.");
  const spells = [gain('Typed', 1, '{W}{U}{B}'), gain('Generic', 1, '{2}{W}')];
  const u = playedWhole({ battlefield: [[well], []], hands: [spells, []], pools: ['', ''] } as never);
  const can = (v: PlayTable, name: string): boolean => legalActions(v.sc.state, v.sc.lib, 0).some(({ action: a }) => a.t === 'cast' && a.obj === v.sc.id(name));
  expect([can(u, 'Typed'), can(u, 'Generic')]).toEqual([true, false]);
  const w = playedWhole({ battlefield: [[well, land('Dell', '{T}: Add {W}.'), land('Dale', '{T}: Add {W}.')], []], hands: [spells, []], pools: ['', ''] } as never);
  w.cast(0, 'Generic');
  expect(life(w, 0)).toBe(41);
});

it('damage to a permanent or player, and to that permanent or player (CR 120.1)', () => {
  const text = 'Whenever another source you control deals exactly 1 damage to a permanent or player, ~ deals 2 damage to that permanent or player.';
  const ping = spell('~ deals 1 damage to any target.', '{R}', 'Ping');
  const t = playedWhole({ battlefield: [[being('Gunner', '2/3', text)], [being('Ox', '5/5')]], hands: [[ping, { ...ping, card: { ...ping.card, name: 'Pong' } }, spell('~ deals 2 damage to any target.', '{R}', 'Zap')], []] });
  t.cast(0, 'Ping', aimAt(['Ox']));
  expect((t.sc.state.objects[t.sc.id('Ox')] as GameObject).damage).toBe(3);
  t.cast(0, 'Pong', aimAt([1] as never));
  expect(life(t, 1)).toBe(37);
  t.cast(0, 'Zap', aimAt([1] as never));
  expect(life(t, 1)).toBe(35);
});

it('a card searched for and weighed against the one sacrificed (CR 701.23, 608.2h)', () => {
  const text = "Sacrifice an artifact. If you do, search your library for an artifact card. If that card's mana value is less than or equal to the sacrificed artifact's mana value, put it onto the battlefield. If it's greater, you may pay {X}, where X is the difference. If you do, put it onto the battlefield. If you don't, put it into its owner's graveyard. Then shuffle.";
  const go = (cost: string, pay: boolean, pool = 'UUUUUU') => {
    const t = playedWhole({ battlefield: [[thing('Cup', '', 'Artifact', '{2}')], []], hands: [[spell(text, '{U}{U}')], []], libraries: [[thing('Engine', '', 'Artifact', cost), land('Rock')], []], pools: [pool, ''] } as never);
    t.cast(0, 'Test Spell', both(say(pay), (p) => (p.body.k === 'chooseObjects' && p.body.from.includes(t.sc.id('Engine')) ? { k: 'chooseObjects', objs: [t.sc.id('Engine')] } : undefined)));
    return [of(t, 'Engine').zone, t.sc.state.players[0]?.pool.length, of(t, 'Cup').zone];
  };
  expect(go('{2}', false)).toEqual(['battlefield', 4, 'graveyard']);
  expect(go('{5}', true)).toEqual(['battlefield', 1, 'graveyard']);
  expect(go('{5}', false)).toEqual(['graveyard', 4, 'graveyard']);
  expect(go('{5}', true, 'UUU')).toEqual(['graveyard', 1, 'graveyard']);
});

it('for each opponent a copy that attacks that opponent (CR 508.4)', () => {
  const text = "When this creature enters, exile up to one other target creature you control until this creature leaves the battlefield.\nWhenever this creature attacks, for each opponent, create a tapped token that's a copy of the exiled card attacking that opponent. At the beginning of your next end step, sacrifice those tokens.";
  const t = playedWhole({ players: 3, battlefield: [[being('Ox', '3/3')], [], []], hands: [[being('Breaker', '4/4', 'Haste\n' + text)], [], []] } as never);
  t.cast(0, 'Breaker', aimAt(['Ox']));
  fight(t, [['Breaker', 1]], []);
  expect([0, 1, 2].map((s) => life(t, s))).toEqual([40, 33, 37]);
});

it('up to one target card of each opponent cast for nothing (CR 115.1, 608.2g)', () => {
  const text = "When this creature enters, for each opponent, you may cast up to one target instant or sorcery card from that player's graveyard without paying its mana cost. If a spell cast this way would be put into a graveyard, exile it instead.";
  const t = playedWhole({ players: 3, hands: [[being('Titan', '5/5', text)], [], []], graveyards: [[], [gain('Tonic', 3), gain('Brew', 9)], [gain('Draught', 5)]], battlefield: [[], [], []] } as never);
  t.cast(0, 'Titan', both(aimAt(['Tonic', 'Draught']), (p) => (p.body.k === 'chooseObjects' && p.body.from.length > 0 ? { k: 'chooseObjects', objs: p.body.from.slice(0, 1) } : undefined), say(true)));
  expect(life(t, 0)).toBe(48);
  expect(exiled(t).sort()).toEqual(['Draught', 'Tonic']);
});

it('an Aura that moves to another opponent at random (CR 303.4k, 701.3)', () => {
  const text = 'Enchant player\nWhenever enchanted player casts a noncreature spell, roll a d6. This Aura deals damage to that player equal to the result. Then attach this Aura to another one of your opponents chosen at random.';
  const play = (players: number) => {
    const t = playedWhole({ players, hands: [[readCard('Hex', 'Enchantment — Aura Curse', '{1}{R}{R}', text)], [gain('Tonic', 1)], [], []].slice(0, players), battlefield: [[], [], [], []].slice(0, players) } as never);
    t.cast(0, 'Hex', aimAt([1] as never));
    t.d.act(0, { t: 'pass' });
    const rolled = t.cast(1, 'Tonic').flatMap((e) => (e.e.k === 'roll' ? [e.e.result] : []));
    expect(life(t, 1)).toBe(41 - (rolled[0] as number));
    return (t.sc.state.objects[t.sc.id('Hex')] as GameObject).attachedTo;
  };
  expect(play(3)).toEqual({ player: 2 });
  expect(play(2)).toEqual({ player: 1 });
});

it('a token that enters attacking the player attacked, a copy of what attacks them (CR 508.4)', () => {
  const text = "Whenever you attack a player, choose target nontoken creature that's attacking that player. Create a token that's a copy of that creature, except it's 1/1. The token enters tapped and attacking that player. Sacrifice it at the beginning of the next end step.";
  const t = playedWhole({ players: 3, battlefield: [[thing('Echo', text, 'Enchantment'), being('Ox', '4/4'), being('Elk', '3/3')], [], []] } as never);
  fight(t, [['Ox', 1], ['Elk', 2]], [], (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: p.body.legal.map((l) => l.slice(0, 1)) } : undefined));
  expect([1, 2].map((s) => life(t, s))).toEqual([35, 36]);
  expect(countNamed(t, 'Ox')).toBe(2);
});

it('a token copy of an Equipment whose equip ability costs less (CR 602.2b, 707.9a)', () => {
  const text = 'Whenever a nontoken Equipment you control enters, create a token that\'s a copy of it, except it has "This Equipment\'s equip abilities cost {2} less to activate." Sacrifice that token at the beginning of the next upkeep.';
  const t = playedWhole({ battlefield: [[being('Rose', '3/3', text), being('Ox')], []], hands: [[readCard('Pike', 'Artifact — Equipment', '{1}', 'Equipped creature gets +2/+0.\nEquip {3}')], []], pools: ['GG', ''] } as never);
  t.cast(0, 'Pike');
  const may = legalActions(t.sc.state, t.sc.lib, 0).flatMap(({ action: a }) => (a.t === 'activate' ? [t.sc.state.objects[a.obj]?.kind] : []));
  expect(may).toEqual(['token']);
});

it('a counter if you control another white permanent than these two', () => {
  const text = 'Gain control of target creature. Put a lifelink counter on it if you control a white permanent other than that creature or ~.';
  const white = (name: string) => being(name, '2/2', '', 'Creature — Bird', '{W}');
  const play = (mine: string[]) => { const t = playedWhole({ battlefield: [mine.map(white), [white('Owl')]], hands: [[spell(text)], []] }); t.cast(0, 'Test Spell', aimAt(['Owl'])); return [of(t, 'Owl').controller, countersOf(t, 'Owl', 'lifelink')]; };
  expect(play([])).toEqual([0, 0]);
  expect(play(['Jay'])).toEqual([0, 1]);
});

it('a copy of the one artifact or creature a spell targets, and of a creature for each flip won', () => {
  const t = playedWhole({ battlefield: [[thing('Lab', "Whenever you cast a spell that targets only a single artifact or creature you control, create a token that's a copy of that artifact or creature, except it's not legendary.", 'Enchantment'), being('Duke', '2/2', '', 'Legendary Creature — Bear')], []], hands: [[spell('Target creature gets +1/+1 until end of turn.', '{G}')], []] });
  t.cast(0, 'Test Spell', aimAt(['Duke']));
  expect(countNamed(t, 'Duke')).toBe(2);
  const march = "Whenever a nontoken creature you control enters, flip a coin until you lose a flip. For each flip you won, create a token that's a copy of that creature. Those tokens gain haste. Exile them at the beginning of the next end step.";
  const seen = new Set<number>();
  for (let seed = 1; seed < 9; seed++) {
    const u = playedWhole({ seed, battlefield: [[thing('March', march, 'Enchantment')], []], hands: [[being('Ox')], []] } as never);
    const won = u.cast(0, 'Ox').filter((e) => e.e.k === 'coin' && e.e.won).length;
    expect(countNamed(u, 'Ox')).toBe(1 + won);
    until(u, (s) => s.turn.step === 'cleanup' || s.turn.active === 1);
    expect(countNamed(u, 'Ox')).toBe(1);
    seen.add(won);
  }
  expect(seen.size).toBeGreaterThan(1);
});

it('what was destroyed that you controlled (CR 608.2h)', () => {
  const text = 'When this creature enters, for each player, destroy up to one target creature that player controls. If a creature you controlled was destroyed this way, put two +1/+1 counters on this creature.';
  const play = (aim: string[]) => { const t = playedWhole({ battlefield: [[being('Ox')], [being('Elk')]], hands: [[being('Junker', '2/2', text)], []] }); t.cast(0, 'Junker', aimAt(aim)); return countersOf(t, 'Junker'); };
  expect([play(['Ox', 'Elk']), play(['Elk'])]).toEqual([2, 0]);
});

it('what is put into a graveyard comes back at the next end step (CR 603.7c, 614.1a)', () => {
  const text = "If a permanent you control would be put into a graveyard from the battlefield this turn, exile it instead. Return it to the battlefield under its owner's control at the beginning of the next end step.";
  const t = playedWhole({ battlefield: [[being('Ox'), being('Elk')], [being('Cow')]], hands: [[spell(text, '{W}', 'Rescue', 'Instant'), spell('Destroy all creatures.', '{B}', 'Wrath')], []] });
  t.cast(0, 'Rescue'); t.cast(0, 'Wrath');
  expect([exiled(t).sort(), names(t, 'graveyard', 1)]).toEqual([['Elk', 'Ox'], ['Cow']]);
  until(t, (s) => s.turn.step === 'cleanup' || s.turn.active === 1);
  expect([of(t, 'Ox').zone, of(t, 'Elk').zone, exiled(t)]).toEqual(['battlefield', 'battlefield', []]);
});

it('permanents untapped together in your untap step (CR 502.3, 603.2c)', () => {
  const text = 'Whenever you untap one or more permanents during your untap step, put that many time counters on ~.';
  const down = (name: string) => placed(being(name), { tapped: true } as never);
  const t = playedWhole({ turn: { step: 'main2', active: 1, number: 2 }, battlefield: [[thing('Calendar', text), down('Ox'), down('Elk'), down('Cow')], [down('Hen')]], hands: [[spell('Untap target creature.', '{G}')], []], libraries: [[being('A'), being('B')], [being('C')]] } as never);
  until(t, (s) => s.turn.active === 0 && s.turn.step === 'main1');
  expect(countersOf(t, 'Calendar', 'time')).toBe(3);
});

it('two or more attackers at one player, and the one equipped with others (CR 508.1)', () => {
  const horn = thing('Horn', 'Whenever two or more creatures you control attack a player, you gain 5 life.');
  const go = (at: number[]) => { const t = playedWhole({ players: 3, battlefield: [[horn, being('Ox'), being('Elk')], [], []] } as never); fight(t, [['Ox', at[0] as number], ['Elk', at[1] as number]], []); return life(t, 0); };
  expect([go([1, 1]), go([1, 2])]).toEqual([45, 40]);
  const wand = readCard('Wand', 'Artifact — Equipment', '{2}', 'Whenever equipped creature attacks or blocks, it and Zombies you control gain deathtouch until end of turn.\nEquip {1}');
  const t = playedWhole({ battlefield: [[wand, being('Ox'), being('Ghoul', '2/2', '', 'Creature — Zombie'), being('Elk')], []] });
  const equip = legalActions(t.sc.state, t.sc.lib, 0).flatMap(({ action: a }) => (a.t === 'activate' ? [a.ability] : []))[0] as number;
  t.activate(0, 'Wand', equip, aimAt(['Ox']));
  fight(t, [['Ox', 1]], []);
  expect(['Ox', 'Ghoul', 'Elk'].map((n) => of(t, n).keywords.some((k) => JSON.stringify(k).includes('deathtouch')))).toEqual([true, true, false]);
});

it('a counter more for each one of a kind, and a return that is asked after (CR 614.1c)', () => {
  const t = playedWhole({ battlefield: [[being('Hound', '2/2', 'Whenever you cast your first Human creature spell each turn, that creature enters with an additional +1/+1 counter on it for each Dog and/or Wolf you control.', 'Creature — Wolf'), being('Pup', '1/1', '', 'Creature — Dog')], []], hands: [[being('Page', '1/1', '', 'Creature — Human', '{G}'), being('Squire', '1/1', '', 'Creature — Human', '{G}')], []] });
  t.cast(0, 'Page'); t.cast(0, 'Squire');
  expect([countersOf(t, 'Page'), countersOf(t, 'Squire')]).toEqual([2, 0]);
});

it('sent at somebody else until your next turn (CR 508.1d)', () => {
  const text = 'Until your next turn, each creature attacks each combat if able and attacks a player other than you if able.';
  const t = playedWhole({ players: 3, battlefield: [[], [being('Ox')], []], hands: [[spell(text)], [], []], libraries: [[being('A')], [being('B')], [being('C')]] } as never);
  t.cast(0, 'Test Spell');
  let body: unknown;
  until(t, (s) => s.turn.active === 1 && s.turn.step === 'main2', (p) => { if (p.body.k === 'attackers') body = p.body; return undefined; });
  expect([0, 1, 2].map((s) => life(t, s))).toEqual([40, 40, 38]);
  expect(JSON.stringify(body)).toContain(t.sc.id('Ox'));
});

it('a historic permanent that becomes a 7/7 Dinosaur as it enters (CR 614.1c)', () => {
  const t = playedWhole({ battlefield: [[being('Herd', '7/7', 'As a historic permanent you control enters, it becomes a 7/7 Dinosaur creature in addition to its other types.')], []], hands: [[thing('Cup', ''), being('Ox'), being('Duke', '2/3', '', 'Legendary Creature — Bear')], []] });
  t.cast(0, 'Cup'); t.cast(0, 'Ox'); t.cast(0, 'Duke');
  const is = (n: string) => { const d = of(t, n); return [[...d.types].sort(), d.subtypes, d.power, d.toughness]; };
  expect([is('Cup'), is('Ox'), is('Duke')]).toEqual([[['artifact', 'creature'], ['Dinosaur'], 7, 7], [['creature'], ['Bear'], 2, 2], [['creature'], ['Bear', 'Dinosaur'], 7, 7]]);
});

it('damage to a player who controls more lands (CR 603.2)', () => {
  const hawk = being('Hawk', '2/1', "Flying\nWhen this creature deals combat damage to a player who controls more lands than you, return it to its owner's hand. If you do, you may draw a card.");
  const go = (theirs: number) => { const t = playedWhole({ battlefield: [[hawk, land('Rock')], Array.from({ length: theirs }, (_, i) => land('Hill ' + i))], libraries: [[being('Ox')], []] }); fight(t, [['Hawk', 1]], [], say(true)); return names(t, 'hand', 0).sort(); };
  expect([go(1), go(2)]).toEqual([[], ['Hawk', 'Ox']]);
});

it('creature cards that were not put there this way (CR 608.2c)', () => {
  const text = "When this creature enters, if you cast it, each player sacrifices all other creatures they control. Then each player returns all creature cards from their graveyard that weren't put there this way to the battlefield.";
  const t = playedWhole({ battlefield: [[being('Ox')], [being('Cow')]], graveyards: [[being('Elk')], [being('Hen'), land('Rock')]], hands: [[being('Bringer', '6/6', text)], []] });
  t.cast(0, 'Bringer');
  expect(t.names(t.sc.state.zones.battlefield).sort()).toEqual(['Bringer', 'Elk', 'Hen']);
  expect([names(t, 'graveyard', 0), names(t, 'graveyard', 1).sort(), of(t, 'Hen').controller]).toEqual([['Ox'], ['Cow', 'Rock'], 1]);
});

it('a counter off each of any number, and a card exiled with what is sacrificed', () => {
  const saga = (name: string) => placed(thing(name, 'I, II, III — You gain 1 life.', 'Enchantment — Saga'), { counters: { lore: 2 } } as never);
  const t = playedWhole({ battlefield: [[being('Garnet', '2/2', 'Whenever ~ attacks, you may remove a lore counter from each of any number of Sagas you control. Put a +1/+1 counter on ~ for each lore counter removed this way.'), saga('One'), saga('Two')], []] });
  fight(t, [['Garnet', 1]], [], both(say(true), (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from } : undefined)));
  expect([countersOf(t, 'Garnet'), countersOf(t, 'One', 'lore'), countersOf(t, 'Two', 'lore')]).toEqual([2, 1, 1]);
  const abyss = 'Whenever a creature you control dies, each opponent chooses a creature they control and exiles it.\nAt the beginning of your end step, if a player controls no creatures, sacrifice ~, then put a creature card exiled with it onto the battlefield under your control with two additional +1/+1 counters on it.';
  const u = playedWhole({ battlefield: [[thing('Abyss', abyss, 'Enchantment'), being('Ox')], [being('Cow', '3/3')]], hands: [[spell('Destroy target creature.', '{B}', 'Doom')], []] });
  u.cast(0, 'Doom', aimAt(['Ox']));
  expect(exiled(u)).toEqual(['Cow']);
  until(u, (s) => s.turn.step === 'cleanup' || s.turn.active === 1);
  expect([of(u, 'Cow').controller, countersOf(u, 'Cow'), names(u, 'graveyard', 0).sort()]).toEqual([0, 2, ['Abyss', 'Doom', 'Ox']]);
});

it('opponents who each lose exactly 1 life: once for all of them (CR 603.2c)', () => {
  const t = playedWhole({ players: 3, battlefield: [[being('Kingpin', '2/2', 'Whenever one or more opponents each lose exactly 1 life, put a +1/+1 counter on ~. Exile the top card of your library. Until your next end step, you may play that card.')], [], []], libraries: [[being('Ox'), being('Elk'), being('Cow')], [], []],
    hands: [[spell('Each opponent loses 1 life.', '{B}', 'Drain'), spell('Each opponent loses 2 life.', '{B}', 'Bleed'), spell('You lose 1 life.', '{B}', 'Ache')], [], []] } as never);
  t.cast(0, 'Bleed'); t.cast(0, 'Ache');
  expect(countersOf(t, 'Kingpin')).toBe(0);
  t.cast(0, 'Drain');
  expect([countersOf(t, 'Kingpin'), exiled(t)]).toEqual([1, ['Ox']]);
  t.cast(0, 'Ox');
  expect(t.names(t.sc.state.zones.battlefield)).toContain('Ox');
});

it('cards exiled as long as the player dares (CR 202.3, 608.2c)', () => {
  const text = 'Shuffle your library. As many times as you choose, you may exile the top card of your library. If the total mana value of the cards exiled this way is 13 or less, you may cast any number of spells from among those cards without paying their mana costs.';
  const go = (often: number) => {
    const t = playedWhole({ hands: [[spell(text)], []], libraries: [Array.from({ length: 5 }, (_, i) => being('Ox ' + i, '2/2', '', undefined as never, '{5}')), []] });
    let n = 0;
    t.cast(0, 'Test Spell', (p) => (p.body.k === 'yesNo' && /Exile the top/.test(p.body.text) ? { k: 'yesNo', yes: n++ < often } : p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.slice(0, p.body.max) } : undefined));
    return [t.names(t.sc.state.zones.battlefield).filter((x) => x.startsWith('Ox')).length, exiled(t).length, names(t, 'library', 0).length];
  };
  expect([go(0), go(3)]).toEqual([[0, 0, 5], [0, 3, 2]]);
  expect(go(2)).toEqual([2, 0, 3]);
});

it('a copy that is a white Zombie only when embalmed (CR 702.128a, 707.9)', () => {
  const faces = being('Faces', '0/0', "You may have this creature enter as a copy of any creature on the battlefield, except if this creature was embalmed, the token has no mana cost, it's white, and it's a Zombie in addition to its other types.\nEmbalm {U}", 'Creature — Shapeshifter', '{2}{U}');
  const ox = being('Ox', '3/3', '', 'Creature — Ox', '{1}{G}');
  const is = (d: { name: string; colors: readonly string[]; subtypes: readonly string[]; manaValue: number }) => [d.name, d.colors, d.subtypes, d.manaValue];
  const look = (t: ReturnType<typeof playedWhole>) => t.sc.state.zones.battlefield.map((id) => chars(t.sc.state, t.sc.lib, id)).filter((d) => d.controller === 0).map(is);
  const a = playedWhole({ battlefield: [[], [ox]], hands: [[faces], []] }); a.cast(0, 'Faces');
  expect(look(a)).toEqual([['Ox', ['G'], ['Ox'], 2]]);
  const b = playedWhole({ battlefield: [[], [ox]], graveyards: [[faces], []] });
  b.activate(0, 'Faces', chars(b.sc.state, b.sc.lib, b.sc.find('Faces', { zone: 'graveyard' }).id).abilities.findIndex((a) => a.ir.kind === 'activated'));
  expect(look(b)).toEqual([['Ox', ['W'], ['Ox', 'Zombie'], 0]]);
});

it('counters moved from among creatures, as many of each as is said (CR 122.5)', () => {
  const t = playedWhole({ battlefield: [[placed(being('Ox'), { counters: { '+1/+1': 3 } } as never), placed(being('Elk'), { counters: { '+1/+1': 1, flying: 1 } } as never)], []], hands: [[being('Mover', '1/1', 'When this creature enters, put a hexproof counter on target creature. Then move any number of counters from among creatures you control onto that creature.')], []] });
  t.cast(0, 'Mover', both(aimAt(['Mover']), (p) => (p.body.k === 'chooseNumber' ? { k: 'chooseNumber', n: Math.min(p.body.max ?? 0, 2) } : undefined)));
  expect([t.sc.find('Mover').counters, t.sc.find('Ox').counters['+1/+1'], of(t, 'Elk').counters]).toEqual([{ hexproof: 1, '+1/+1': 3, flying: 1 }, 1, {}]);
});

it('one put onto the battlefield for one sacrificed, of the cards looked at (CR 608.2c)', () => {
  const text = "At the beginning of your end step, if you control a creature, look at the top three cards of your library. Then you may sacrifice a creature. If you do, you may put a creature card with mana value X or less from among those cards onto the battlefield, where X is 1 plus the sacrificed creature's mana value. Put the rest on the bottom of your library in a random order.";
  const go = (yes: boolean) => {
    const t = playedWhole({ battlefield: [[thing('Rite', text, 'Enchantment'), being('Ox')], []], libraries: [[being('Giant', '5/5', '', 'Creature — Giant', '{3}{G}'), being('Elk', '3/3', '', 'Creature — Elk', '{2}{G}'), land('Rock'), land('Deep')], []] });
    const seen: string[] = [];
    until(t, (s) => s.turn.active === 1, both((p, x) => { if (p.body.k === 'chooseObjects') seen.push(...x.names(p.body.from)); return undefined; }, both(say(yes), (p, x) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.filter((id) => ['Elk', 'Ox'].includes(x.names([id])[0] as string)).slice(0, Math.min(1, p.body.max)) } : undefined))));
    return [t.names(t.sc.state.zones.battlefield).sort(), names(t, 'library', 0).length, top(t, 0, 1), seen.includes('Deep')];
  };
  expect(go(true)).toEqual([['Elk', 'Rite'], 3, ['Deep'], false]);
  expect(go(false)).toEqual([['Ox', 'Rite'], 4, ['Deep'], false]);
});

it('life lost up to so much in the turn (CR 608.2h)', () => {
  const text = '−8: You get an emblem with "Whenever an opponent is dealt combat damage by one or more creatures you control, if that player lost less than 8 life this turn, they lose life equal to the difference."';
  const go = (pt: string) => {
    const t = playedWhole({ battlefield: [[placed(thing('Queen', text, 'Legendary Planeswalker — Queen', undefined as never), { counters: { loyalty: 8 } } as never), being('Ox', pt)], []] });
    t.activate(0, 'Queen', 0);
    fight(t, [['Ox', 1]], []);
    return life(t, 1);
  };
  expect([go('2/2'), go('9/9')]).toEqual([32, 31]);
});
