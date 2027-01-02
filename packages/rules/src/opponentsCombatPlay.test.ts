// "That many" kept for a later moment (CR 603.7c), and the beginning of combat on other players'
// turns with a limit on attacking some planeswalkers only (CR 507.1, 508.1c), read and played.
import { describe, expect, it } from 'vitest';
import { advance } from './testing/advance.js';
import { playTable, read, readCard, say, written, type Chooser, type PlayTable } from './testing/play.js';
import { basic, creature, placed, type CardSpec } from './testing/scenario.js';
import { waitingOn } from './engine.js';

const ox = (name: string): CardSpec => creature('Test ' + name, '{1}', 2, 2);
const lands = (n = 9): CardSpec[] => Array.from({ length: n }, () => basic('Plains'));
const there = (t: PlayTable, seat: number): string[] => t.names(t.sc.state.zones.battlefield.filter((id) => t.sc.state.objects[id]?.controller === seat)).sort();

describe('"exile all creatures you control. At the beginning of the next end step, reveal ... that many" (CR 603.7c, 608.2c)', () => {
  const words = 'Exile all creatures you control. At the beginning of the next end step, reveal cards from the top of your library until you reveal that many creature cards, put all creature cards revealed this way onto the battlefield, then shuffle the rest of the revealed cards into your library.';
  const swap = (mine: CardSpec[], library: CardSpec[]): PlayTable => {
    const t = playTable({ battlefield: [mine, [ox('Theirs')]], hands: [[readCard('Test Swap', 'Instant', '{0}', words)], []], libraries: [library, lands()] });
    t.cast(0, 'Test Swap');
    expect(there(t, 0)).toStrictEqual([]);
    advance(t, (s) => s.turn.active === 1 && s.turn.step === 'upkeep');
    return t;
  };
  it('as many as were exiled come at the end step', () => {
    const t = swap([ox('A'), ox('B')], [basic('Plains'), ox('C'), basic('Plains'), ox('D'), ox('E')]);
    expect([there(t, 0), there(t, 1)]).toStrictEqual([['Test C', 'Test D'], ['Test Theirs']]);
    expect(t.sc.state.zones.library[0]).toHaveLength(3);
  });
  it('none for none, and what there is when the library has fewer', () => {
    expect(there(swap([], [ox('C'), ox('D')]), 0)).toStrictEqual([]);
    expect(there(swap([ox('A'), ox('B'), ox('F')], [basic('Plains'), ox('C')]), 0)).toStrictEqual(['Test C']);
  });
  it('also of other things done to a whole group', () => {
    const t = playTable({ battlefield: [[ox('A'), ox('B')], [ox('C')]], hands: [[readCard('Test Rest', 'Sorcery', '{0}', 'Destroy all creatures. At the beginning of the next end step, draw that many cards.')], []], libraries: [lands(), lands()] });
    t.cast(0, 'Test Rest');
    expect(t.hand(0)).toHaveLength(0);
    advance(t, (s) => s.turn.active === 1 && s.turn.step === 'upkeep');
    expect(t.hand(0)).toHaveLength(3);
  });
});

/** Seat 1's options as it declares attackers in its own turn, by the name of what is attacked. */
function attackable(t: PlayTable, choose?: Chooser): string[] {
  advance(t, (s) => s.turn.active === 1 && s.pending?.prompts[0]?.body.k === 'attackers', choose);
  expect(waitingOn(t.sc.state)[0]?.seat).toBe(1);
  const body = t.sc.state.pending?.prompts[0]?.body;
  return body?.k === 'attackers' ? (body.options[0]?.targets ?? []).map((x) => ('player' in x ? 'seat ' + x.player : t.names([x.obj])[0] as string)).sort() : [];
}

describe('"at the beginning of combat on each opponent\'s turn" (CR 507.1, 603.2b)', () => {
  const walker = (name: string, type: string, text = ''): CardSpec => written('Test ' + name, 'Legendary Planeswalker — ' + type, '{1}', text, { loyalty: '4' });
  const here = (card: CardSpec) => placed(card, { counters: { loyalty: 4 } });
  const guard = "At the beginning of combat on each opponent's turn, they may pay {2}. If they don't, creatures they control can't attack Jaces you control this turn.";
  const table = (pools: string[] = ['', 'WW']): PlayTable => {
    const sage = read(walker('Sage', 'Jace', guard));
    const t = playTable({ battlefield: [[here(sage), here(walker('Other', 'Chandra'))], [ox('Ox'), basic('Plains'), basic('Plains')]], libraries: [lands(), lands()], pools });
    return t;
  };
  it('who does not pay cannot attack that kind of planeswalker, but anything else', () => {
    const t = table();
    expect(attackable(t, say(false))).toStrictEqual(['Test Other', 'seat 0']);
    const asked = t.asked.filter((p) => p.body.k === 'yesNo');
    expect(asked.map((p) => p.seat)).toStrictEqual([1]);
  });
  it('who pays can', () => {
    expect(attackable(table(), (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined))).toStrictEqual(['Test Other', 'Test Sage', 'seat 0']);
  });
  it('who cannot pay cannot attack it either, and it is over with the turn', () => {
    const sage = read(walker('Sage', 'Jace', "At the beginning of combat on each opponent's turn, creatures they control can't attack Jaces you control this turn."));
    const t = playTable({ battlefield: [[here(sage)], [ox('Ox')]], libraries: [lands(), lands()] });
    expect(attackable(t)).toStrictEqual(['seat 0']);
    advance(t, (s) => s.turn.active === 0 && s.turn.step === 'main1');
    expect(t.sc.state.combatRules ?? []).toStrictEqual([]);
  });
  it('all planeswalkers, and not on your own turn', () => {
    const t = playTable({ battlefield: [[thing("At the beginning of combat on each opponent's turn, creatures they control can't attack planeswalkers you control this turn."), here(walker('Sage', 'Jace'))], [ox('Ox')]], libraries: [lands(), lands()] });
    expect(attackable(t)).toStrictEqual(['seat 0']);
    expect(t.sc.state.combatRules).toHaveLength(1);
  });
  it('"on each player\'s turn", and "that player" is whose turn it is', () => {
    const t = playTable({ battlefield: [[thing("At the beginning of combat on each player's turn, that player draws a card.")], []], libraries: [lands(), lands()] });
    advance(t, (s) => s.turn.active === 1 && s.turn.step === 'upkeep');
    expect([t.hand(0).length, t.hand(1).length]).toStrictEqual([1, 0]);
    advance(t, (s) => s.turn.active === 1 && s.turn.step === 'end');
    expect([t.hand(0).length, t.hand(1).length]).toStrictEqual([1, 2]);
  });
  it('"tap target creature that player controls"', () => {
    const t = playTable({ battlefield: [[thing("At the beginning of combat on each opponent's turn, tap target creature that player controls."), ox('Mine')], [ox('Ox')]], libraries: [lands(), lands()] });
    advance(t, (s) => s.turn.active === 1 && s.turn.step === 'end');
    expect([t.sc.find('Test Ox').status.tapped, t.sc.find('Test Mine').status.tapped]).toStrictEqual([true, false]);
  });
});
const thing = (text: string): CardSpec => readCard('Test Thing', 'Enchantment', '{1}', text);
