// The most-played cards that were still by hand, one construct each, read from invented text and played once.
import { expect, it } from 'vitest';
import { chars } from './characteristics.js';
import type { Action } from './actions.js';
import { apply } from './engine.js';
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
