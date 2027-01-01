// Wordings of the preconstructed decks, played: descriptions by commander and owner, facts of the
// turn, a condition on another cost, whole graveyards and abilities that trigger again (CR 903.3,
// 603.4, 118.9, 404.1, 603.2d). Invented cards only; text/preconWordings.test.ts has the reading.
import { describe, expect, it } from 'vitest';
import { playableActions } from './casting.js';
import { chars } from './characteristics.js';
import type { GameState } from './state.js';
import { advance } from './testing/advance.js';
import { aimAt, countNamed, fight, playTable, readCard, type Chooser, type PlayTable } from './testing/play.js';
import { asCommander, basic, type CardSpec } from './testing/scenario.js';

const deck = (n = 10): CardSpec[] => Array.from({ length: n }, (_x, i) => basic('Forest', 'Spare Forest ' + i));
const way = (re: RegExp): Chooser => (p) => (p.title === 'choosing how to cast a spell' && p.body.k === 'modes' ? { k: 'modes', modes: [p.body.texts.findIndex((o) => re.test(o))] } : undefined);
const derived = (t: PlayTable, name: string) => chars(t.sc.state, t.sc.lib, t.sc.id(name));
const canCast = (t: PlayTable, seat: number, name: string): boolean => playableActions(t.sc.state, t.sc.lib, seat).some((h) => h.action.t === 'cast' && h.action.obj === t.sc.id(name));
const endOf = (turn: number) => (s: GameState): boolean => s.turn.number > turn && !s.pending;
const ability = (t: PlayTable, name: string): number => derived(t, name).abilities.findIndex((a) => a.ir.kind === 'activated');

describe('commander creatures (CR 903.3)', () => {
  it('a pump and a target count only a commander', () => {
    const banner = readCard('Test Banner', 'Artifact', '{1}', 'Commander creatures you control get +2/+2.\n{0}: Target commander gains flying until end of turn.');
    const chief = asCommander(readCard('Test Chief', 'Legendary Creature — Human', '{W}', '', '2/2'));
    const squire = readCard('Test Squire', 'Creature — Human', '{W}', '', '2/2');
    const t = playTable({ battlefield: [[banner, chief, squire], []] });
    expect([derived(t, 'Test Chief').power, derived(t, 'Test Squire').power]).toStrictEqual([4, 2]);
    t.activate(0, 'Test Banner', ability(t, 'Test Banner'), (p) => {
      if (p.body.k === 'targets') expect(p.body.legal[0]).toStrictEqual([{ obj: t.sc.id('Test Chief') }]);
      return undefined;
    });
    expect(derived(t, 'Test Chief').keywords).toContain('flying');
  });
});

describe('facts of the turn', () => {
  const keeper = () => readCard('Test Keeper', 'Creature — Elf', '{G}', 'At the beginning of your end step, if a card left your graveyard this turn, you gain 3 life.\n{0}: Exile target card from a graveyard.', '1/1');
  it.each([['mine', 0, 43], ["an opponent's", 1, 40]])('a card that left a graveyard, %s', (_whose, seat, life) => {
    const old = readCard('Test Relic', 'Artifact', '{1}', '');
    const t = playTable({ battlefield: [[keeper()], []], graveyards: seat === 0 ? [[old], []] : [[], [old]], libraries: [deck(), deck()] });
    const turn = t.sc.state.turn.number;
    t.activate(0, 'Test Keeper', ability(t, 'Test Keeper'), aimAt(['Test Relic']));
    expect(t.sc.find('Test Relic').zone).toBe('exile');
    advance(t, endOf(turn));
    expect(t.life(0)).toBe(life);
  });
  const grower = () => readCard('Test Grower', 'Creature — Elf', '{G}', 'At the beginning of your end step, if you put a counter on a creature this turn, you gain 3 life.\n{0}: Put a +1/+1 counter on target creature.\n{0}: Put a charge counter on target artifact.', '1/1');
  it.each([['a creature', 'Test Grower', 0, 43], ['an artifact', 'Test Relic', 1, 40], ['nothing', null, 0, 40]])('a counter put on %s', (_what, on, which, life) => {
    const t = playTable({ battlefield: [[grower(), readCard('Test Relic', 'Artifact', '{1}', '')], []], libraries: [deck(), deck()] });
    const turn = t.sc.state.turn.number;
    if (on !== null) t.activate(0, 'Test Grower', ability(t, 'Test Grower') + which, aimAt([on]));
    advance(t, endOf(turn));
    expect(t.life(0)).toBe(life);
  });
  it('the number of opponents attacked this turn', () => {
    const rider = readCard('Test Rider', 'Creature — Human', '{R}', 'Whenever you attack, you gain X life, where X is the number of opponents you attacked this turn.', '2/2');
    const second = readCard('Test Page', 'Creature — Human', '{R}', '', '2/2');
    const t = playTable({ players: 3, battlefield: [[rider, second], [], []], libraries: [deck(), deck(), deck()] });
    fight(t, [['Test Rider', 1], ['Test Page', 2]]);
    expect(t.life(0)).toBe(42);
  });
});

describe('another cost on a condition (CR 118.9)', () => {
  const bolt = () => readCard('Test Dark Gift', 'Instant', '{3}{B}', "If you control a Swamp, you may pay 4 life rather than pay this spell's mana cost.\nDraw a card.");
  it('life instead of mana, with the Swamp only', () => {
    const t = playTable({ hands: [[bolt()], []], battlefield: [[basic('Swamp', 'Test Bog')], []], libraries: [deck(), deck()] });
    t.sc.find('Test Bog').status.tapped = true;
    t.cast(0, 'Test Dark Gift', way(/life/));
    expect([t.life(0), t.hand(0).length]).toStrictEqual([36, 1]);
    const dry = playTable({ pools: ['', ''], hands: [[bolt()], []], battlefield: [[], []], libraries: [deck(), deck()] });
    expect(canCast(dry, 0, 'Test Dark Gift')).toBe(false);
  });
  it('for nothing with a commander', () => {
    const spell = () => readCard('Test Free Gift', 'Instant', '{3}{U}', 'If you control a commander, you may cast this spell without paying its mana cost.\nDraw a card.');
    const chief = asCommander(readCard('Test Chief', 'Legendary Creature — Human', '{W}', '', '2/2'));
    const t = playTable({ pools: ['', ''], hands: [[spell()], []], battlefield: [[chief], []], libraries: [deck(), deck()] });
    t.cast(0, 'Test Free Gift', way(/without paying/));
    expect(t.sc.find('Test Free Gift').zone).toBe('graveyard');
    const without = playTable({ pools: ['', ''], hands: [[spell()], []], libraries: [deck(), deck()] });
    expect(canCast(without, 0, 'Test Free Gift')).toBe(false);
  });
  it('spells as though they had flash, while the condition holds', () => {
    const wind = readCard('Test Wind', 'Artifact Creature — Bird', '{1}', 'As long as this creature is tapped, you may cast spells as though they had flash.', '1/1');
    const slow = readCard('Test Slow', 'Sorcery', '{0}', 'You gain 1 life.');
    const t = playTable({ hands: [[slow], []], battlefield: [[wind], []], libraries: [deck(), deck()] });
    advance(t, (s) => s.turn.step === 'end' && s.turn.priority !== null && !s.pending);
    expect(canCast(t, 0, 'Test Slow')).toBe(false);
    t.sc.find('Test Wind').status.tapped = true;
    expect(canCast(t, 0, 'Test Slow')).toBe(true);
  });
});

describe('instructions', () => {
  it("each opponent's graveyard and all graveyards", () => {
    const old = (n: number) => readCard('Test Relic ' + n, 'Artifact', '{1}', '');
    const tomb = readCard('Test Tomb', 'Artifact', '{1}', "{0}: Exile each opponent's graveyard.\n{0}: Exile all graveyards.");
    const t = playTable({ players: 3, battlefield: [[tomb], [], []], graveyards: [[old(1)], [old(2)], [old(3)]] });
    const at = ability(t, 'Test Tomb');
    t.activate(0, 'Test Tomb', at);
    expect([1, 2, 3].map((n) => t.sc.find('Test Relic ' + n).zone)).toStrictEqual(['graveyard', 'exile', 'exile']);
    t.activate(0, 'Test Tomb', at + 1);
    expect(t.sc.find('Test Relic 1').zone).toBe('exile');
  });
  it('"its controller investigates": the Clue is that player\'s (CR 701.16a)', () => {
    const doom = readCard('Test Doom', 'Sorcery', '{0}', 'Destroy target creature. Its controller investigates.');
    const t = playTable({ hands: [[doom], []], battlefield: [[], [readCard('Test Ox', 'Creature — Ox', '{W}', '', '2/2')]] });
    t.cast(0, 'Test Doom', aimAt(['Test Ox']));
    const clue = t.sc.find('Clue');
    expect([countNamed(t, 'Clue'), clue.controller]).toStrictEqual([1, 1]);
  });
});

describe('an ability triggers an additional time for what caused it (CR 603.2d)', () => {
  const again = (what: string, verb: string) => readCard('Test Echo Hall', 'Artifact', '{1}', 'If ' + what + ' ' + verb + ' causes a triggered ability of a permanent you control to trigger, that ability triggers an additional time.');
  const watcher = () => readCard('Test Watcher', 'Creature — Elf', '{G}', 'Whenever a creature you control enters, you gain 1 life.\nWhenever a creature you control attacks, you gain 10 life.', '1/1');
  const cub = () => readCard('Test Cub', 'Creature — Bear', '{0}', '', '1/1');
  it.each([['a creature', 'entering', 42], ['a land', 'entering', 41], ['a creature', 'attacking', 41]])('%s %s', (what, verb, life) => {
    const t = playTable({ hands: [[cub()], []], battlefield: [[again(what, verb), watcher()], []] });
    t.cast(0, 'Test Cub');
    expect(t.life(0)).toBe(life);
  });
  it.each([['a creature', 'attacking', 60], ['a creature', 'entering', 50]])('an attack, with %s %s', (what, verb, life) => {
    const t = playTable({ battlefield: [[again(what, verb), watcher()], []], libraries: [deck(), deck()] });
    fight(t, [['Test Watcher', 1]]);
    expect(t.life(0)).toBe(life);
  });
  it('an opponent\'s permanent does not trigger again', () => {
    const t = playTable({ hands: [[cub()], []], battlefield: [[watcher()], [again('a creature', 'entering')]] });
    t.cast(0, 'Test Cub');
    expect(t.life(0)).toBe(41);
  });
});
