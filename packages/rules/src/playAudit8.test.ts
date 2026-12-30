// Readings that played as if right and were not, found by playing what real cards print, each with
// invented cards: the eighth list of the audit by play.
import { describe, expect, it } from 'vitest';
import { advance, mainOf } from './testing/advance.js';
import { aimAt, both, fight, playTable, readCard, say, type Chooser, type PlayTable } from './testing/play.js';
import { basic, creature, type CardSpec } from './testing/scenario.js';

const ox = (name = 'Test Ox', p = 2, t = 2): CardSpec => creature(name, '{1}', p, t);
const being = (name: string, type: string, pt: string, text = '', cost = '{1}'): CardSpec => readCard(name, 'Creature — ' + type, cost, text, pt);
const spell = (name: string, text: string): CardSpec => readCard(name, 'Instant', '{0}', text);
const lands = (n: number): CardSpec[][] => Array.from({ length: n }, () => Array.from({ length: 8 }, () => basic('Plains')));
const board = (t: PlayTable): string[] => t.names(t.sc.state.zones.battlefield);
const yard = (t: PlayTable, seat: number): string[] => t.names(t.sc.state.zones.graveyard[seat] ?? []);
const exiled = (t: PlayTable): string[] => t.names(t.sc.state.zones.exile);
/** A library from its top card down. */
const library = (t: PlayTable, seat: number): string[] => t.names([...(t.sc.state.zones.library[seat] ?? [])].reverse());
const questions = (t: PlayTable): string[] => t.asked.flatMap((p) => (p.body.k === 'yesNo' ? [p.body.text] : []));
const doom = spell('Test Doom', 'Destroy target permanent.');

describe('-1/-1 counters from wither and infect are put on by the player who controls the source (CR 120.3d)', () => {
  const clerk = being('Test Clerk', 'Cleric', '2/1', 'At the beginning of each end step, if you put a counter on a creature this turn, investigate.');
  const bout = (own: CardSpec[], theirs: CardSpec[], attack: string, block: string): PlayTable => {
    const t = playTable({ libraries: lands(2), battlefield: [own, theirs] });
    fight(t, [[attack, 1]], [[block, attack]]);
    advance(t, mainOf(1, 3));
    return t;
  };
  for (const kw of ['Wither', 'Infect']) {
    it('"if you put a counter on a creature this turn" sees it: ' + kw, () => {
      expect(board(bout([clerk, being('Test Imp', 'Imp', '1/1', kw)], [ox('Test Wall', 0, 5)], 'Test Imp', 'Test Wall'))).toContain('Clue');
    });
  }
  it('not when the source is an opponent\'s, and not for damage of the common kind', () => {
    expect(board(bout([clerk, ox('Test Ox', 1, 5)], [being('Test Imp', 'Imp', '0/5', 'Wither\nTest Imp gets +1/+0.')], 'Test Ox', 'Test Imp'))).not.toContain('Clue');
    expect(board(bout([clerk, ox('Test Ox', 1, 5)], [ox('Test Wall', 0, 5)], 'Test Ox', 'Test Wall'))).not.toContain('Clue');
  });
  it('"whenever you put one or more counters on a creature" triggers', () => {
    const guard = being('Test Guard', 'Artificer', '2/3', 'Whenever you put one or more counters on a creature, you gain 1 life.');
    const t = playTable({ libraries: lands(2), battlefield: [[guard, being('Test Imp', 'Imp', '2/2', 'Wither')], [ox('Test Wall', 0, 5)]] });
    fight(t, [['Test Imp', 1]], [['Test Wall', 'Test Imp']]);
    expect([t.life(0), t.sc.find('Test Wall').counters]).toStrictEqual([41, { '-1/-1': 2 }]);
  });
});

describe('"when ~ dies, ... another target card from your graveyard" is another than the card ~ became (CR 400.7)', () => {
  const knight = (text: string): CardSpec => being('Test Knight', 'Knight', '5/6', text);
  const returns = 'When ~ dies, you may exile it. If you do, put another target card from your graveyard on top of your library.';
  const die = (graves: CardSpec[], text = returns, choose: Chooser = () => undefined): PlayTable => {
    const t = playTable({ libraries: lands(2), hands: [[], [doom]], graveyards: [graves, []], battlefield: [[knight(text)], []], turn: { active: 1 } });
    t.cast(1, 'Test Doom', both(choose, say(true)));
    return t;
  };
  it('it is not among the legal targets; the other card goes on top and it is exiled', () => {
    const t = die([ox('Test Elk'), ox('Test Hart')], returns, (p, x) => (p.body.k === 'targets' && p.seat === 0 ? aimAt(['Test Hart'])(p, x) : undefined));
    expect(t.asked.flatMap((p) => (p.body.k === 'targets' && p.seat === 0 ? p.body.legal.map((l) => l.map((x) => ('obj' in x ? x.obj : x.player))) : []))[0]?.length).toBe(2);
    expect([library(t, 0)[0], exiled(t), yard(t, 0)]).toStrictEqual(['Test Hart', ['Test Knight'], ['Test Elk']]);
  });
  it('alone in the graveyard there is no target: nothing is asked and it stays there (CR 603.3d)', () => {
    const t = die([]);
    expect([questions(t), exiled(t), yard(t, 0)]).toStrictEqual([[], [], ['Test Knight']]);
  });
  it('without "another" it may be the one', () => {
    expect(t0().hand(0).length).toBe(1);
  });
  const t0 = (): PlayTable => die([], "When ~ dies, return target creature card from your graveyard to your hand.");
});
