// Planeswalkers from card text to the table (CR 306, 606, 704.5i): what a player's deck goes
// through. Every card here is invented and written as rules text; nothing is given as data.
import { describe, expect, it } from 'vitest';
import type { Action } from './actions.js';
import { chars } from './characteristics.js';
import { defaultAnswer, legalActions, viewFor, waitingOn } from './index.js';
import { makeDef } from './library.js';
import type { Prompt } from './prompts.js';
import type { Seat } from './state.js';
import { aimAt, playTable, readings, written, type PlayTable } from './testing/play.js';
import { basic, creature, defInput } from './testing/scenario.js';
import { loyaltyCost } from './text/normalize.js';

const MINUS = '\u{2212}';
const EN = '\u{2013}';
const sage = (loyalty: string | undefined, cost = '{2}{U}'): ReturnType<typeof written> => written(
  'Test Sage', 'Legendary Planeswalker \u{2014} Sage', cost,
  '+1: Draw a card.\n' + MINUS + 'X: Test Sage deals X damage to any target.\n[' + EN + '3]: Create two 2/2 blue Bird creature tokens with flying.',
  loyalty === undefined ? {} : { loyalty },
);
const bear = creature('Test Bear', '{1}{G}', 2, 2);
const lands = (n: number) => Array.from({ length: n }, () => basic('Island'));

const loyaltyOf = (t: PlayTable, name = 'Test Sage'): number | undefined => t.sc.find(name, { zone: 'battlefield' }).counters.loyalty;
const ability = (t: PlayTable, text: string, name = 'Test Sage'): number =>
  chars(t.sc.state, t.sc.lib, t.sc.id(name)).abilities.findIndex((a) => a.ir.span.text.includes(text));
const offered = (t: PlayTable, seat: Seat): Action[] => legalActions(t.sc.state, t.sc.lib, seat).map((h) => h.action);

/** Takes defaults (no attacks, passes) until it is that seat's first main phase with nothing going on. */
function toMainOf(t: PlayTable, seat: Seat, choose: (p: Prompt) => Action | undefined = () => undefined): void {
  for (let i = 0; i < 400; i++) {
    const s = t.sc.state;
    if (s.turn.active === seat && s.turn.step === 'main1' && !s.pending && s.zones.stack.length === 0 && i > 0) return;
    const w = waitingOn(s)[0];
    if (!w) throw new Error('nobody to wait for');
    const prompt = s.pending?.prompts.find((p) => p.seat === w.seat);
    const action = (prompt ? choose(prompt) : undefined) ?? defaultAnswer(s, t.sc.lib, w.seat);
    if (!action) throw new Error('no default');
    t.d.act(w.seat, action);
  }
  throw new Error('the turn did not come');
}

describe('a planeswalker written as card text', () => {
  it('reads every loyalty line, whatever stands for the minus sign', () => {
    const card = sage('5');
    expect(readings(card)).toStrictEqual(['understood', 'understood', 'understood']);
    expect(card.extra.map((a) => (a.kind === 'activated' ? [a.loyalty, a.loyaltyX ?? null, a.timing, a.limit] : null))).toStrictEqual([
      [1, null, 'sorcery', 'oncePerTurn'], [0, '-', 'sorcery', 'oncePerTurn'], [-3, null, 'sorcery', 'oncePerTurn'],
    ]);
  });

  it.each([
    ['+1: Draw a card.', '+1: Draw a card.'],
    ['0: Draw a card.', '0: Draw a card.'],
    ['-3: Draw a card.', '-3: Draw a card.'],
    ['\u{2014}3: Draw a card.', '-3: Draw a card.'],
    ['[+1]: Draw a card.', '+1: Draw a card.'],
    ['[0]: Draw a card.', '0: Draw a card.'],
    ['[-7]: Draw a card.', '-7: Draw a card.'],
    ['[ \u{2014} 7 ] : Draw a card.', '-7: Draw a card.'],
    ['-X: Draw X cards.', '-X: Draw X cards.'],
    ['[+x]: Draw a card.', '+X: Draw a card.'],
    ['X: not a loyalty cost', 'X: not a loyalty cost'],
    ['[3: not closed', '[3: not closed'],
    ['{T}: Add {G}.', '{T}: Add {G}.'],
  ])('the loyalty cost of %j is written %j for the reader', (line, expected) => {
    expect(loyaltyCost(line)).toBe(expected);
  });

  it('lives a whole life: cast, +1, attacked, -X, the last ability, and the graveyard at 0 (CR 306.5b, 606, 306.8, 704.5i)', () => {
    const t = playTable({ hands: [[sage('5')], []], battlefield: [[], [bear]], libraries: [lands(8), lands(8)] });
    // Cast: it enters with its printed loyalty in counters, and stays (CR 306.5b).
    t.cast(0, 'Test Sage');
    expect(loyaltyOf(t)).toBe(5);
    expect(viewFor(t.sc.state, t.sc.lib, 1).battlefield.find((o) => o.def?.name === 'Test Sage')).toMatchObject({ counters: { loyalty: 5 }, rules: { loyalty: 5, types: ['planeswalker'] } });
    // Its abilities are offered, the ones it can pay for (CR 606.6): -3 yes, with 5 loyalty.
    const plus = ability(t, '+1');
    const minusX = ability(t, 'X:');
    const last = ability(t, '3]');
    expect(offered(t, 0)).toEqual(expect.arrayContaining([{ t: 'activate', obj: t.sc.id('Test Sage'), ability: plus }, { t: 'activate', obj: t.sc.id('Test Sage'), ability: last }]));
    // +1: a counter goes on as the cost (CR 606.4), then the ability resolves.
    t.activate(0, 'Test Sage', plus);
    expect(loyaltyOf(t)).toBe(6);
    expect(t.hand(0)).toHaveLength(1);
    // Only one loyalty ability of it each turn (CR 606.3), and none is offered any more.
    expect(t.d.refuse(0, { t: 'activate', obj: t.sc.id('Test Sage'), ability: last })).toMatch(/already activated this turn/);
    expect(offered(t, 0).filter((a) => a.t === 'activate')).toStrictEqual([]);

    // The opponent's turn: not at instant speed (CR 606.3), and the Bear attacks it (CR 506.2, 306.8).
    toMainOf(t, 1);
    t.d.pass(1);
    expect(t.d.refuse(0, { t: 'activate', obj: t.sc.id('Test Sage'), ability: plus })).toMatch(/your own turn|main phase/);
    toMainOf(t, 0, (p) => (p.body.k === 'attackers' && p.seat === 1
      ? { t: 'answer', prompt: p.id, answer: { k: 'attackers', attacks: [{ id: t.sc.id('Test Bear'), target: { obj: t.sc.id('Test Sage') } }] } } : undefined));
    expect(loyaltyOf(t)).toBe(4);
    expect(t.life(0)).toBe(40);

    // -X: X is announced, at most the loyalty it has; that many counters come off as the cost.
    t.d.act(0, { t: 'activate', obj: t.sc.id('Test Sage'), ability: minusX });
    const x = t.sc.state.pending?.prompts[0] as Prompt;
    expect(x.body).toStrictEqual({ k: 'x', max: 4 });
    expect(t.d.refuse(0, { t: 'answer', prompt: x.id, answer: { k: 'x', x: 5 } })).toMatch(/at most 4/);
    t.d.act(0, { t: 'answer', prompt: x.id, answer: { k: 'x', x: 1 } });
    t.settle(aimAt([1]));
    expect(loyaltyOf(t)).toBe(3);
    expect(t.life(1)).toBe(39);

    // The last ability, on a later turn: all three counters. It resolves, and the planeswalker
    // with no loyalty is put into its owner's graveyard (CR 704.5i).
    toMainOf(t, 1);
    toMainOf(t, 0);
    t.activate(0, 'Test Sage', ability(t, '3]'));
    expect(t.sc.all('Bird', { zone: 'battlefield' })).toHaveLength(2);
    expect(t.sc.all('Test Sage', { zone: 'battlefield' })).toHaveLength(0);
    expect(t.sc.find('Test Sage').zone).toBe('graveyard');
  });

  it('cannot pay for a minus it has not the loyalty for (CR 606.6)', () => {
    const t = playTable({ hands: [[sage('2')], []] });
    t.cast(0, 'Test Sage');
    const last = ability(t, '3]');
    expect(offered(t, 0)).not.toContainEqual({ t: 'activate', obj: t.sc.id('Test Sage'), ability: last });
    expect(t.d.refuse(0, { t: 'activate', obj: t.sc.id('Test Sage'), ability: last })).toBe('Test Sage has 2 loyalty, not the 3 that ability costs.');
  });

  it('loses loyalty to damage from a spell (CR 306.8, 120.3c)', () => {
    const bolt = written('Test Bolt', 'Instant', '{R}', 'Test Bolt deals 3 damage to any target.');
    const t = playTable({ hands: [[sage('5')], [bolt]] });
    t.cast(0, 'Test Sage');
    t.d.pass(0);
    t.cast(1, 'Test Bolt', aimAt(['Test Sage']));
    expect(loyaltyOf(t)).toBe(2);
  });
});

describe('printed loyalty that is not a plain number', () => {
  it.each([
    ['4', { n: 4, star: false }],
    ['X', { n: 0, star: true }],
    ['*', { n: 0, star: true }],
    ['1d4+1', null],
    ['', null],
    [undefined, null],
  ])('loyalty %j in the card data is read as %j', (loyalty, expected) => {
    expect(makeDef(defInput(0, sage(loyalty))).faces[0]?.loyalty ?? null).toStrictEqual(expected);
  });

  it('a printed X is the X the spell was cast with (CR 107.3m)', () => {
    const t = playTable({ hands: [[sage('X', '{X}{U}')], []] });
    t.cast(0, 'Test Sage', (p) => (p.body.k === 'x' ? { k: 'x', x: 3 } : undefined));
    expect(loyaltyOf(t)).toBe(3);
    expect(t.asked.map((p) => p.body.k)).not.toContain('chooseNumber');
  });

  it.each([['1d4+1'], [undefined], ['*']])('with loyalty %j its controller is asked, and it does not die meanwhile', (loyalty) => {
    const t = playTable({ hands: [[sage(loyalty)], []] });
    t.d.act(0, { t: 'cast', obj: t.sc.id('Test Sage'), face: 'front' });
    for (let i = 0; i < 20 && t.sc.state.pending?.prompts[0]?.body.k !== 'chooseNumber'; i++) {
      const w = waitingOn(t.sc.state)[0];
      t.d.act(w!.seat, defaultAnswer(t.sc.state, t.sc.lib, w!.seat)!);
    }
    const prompt = t.sc.state.pending?.prompts[0] as Prompt;
    expect(prompt).toMatchObject({ seat: 0, body: { k: 'chooseNumber', min: 0 } });
    expect(t.sc.find('Test Sage').zone).toBe('battlefield');
    t.d.act(0, { t: 'answer', prompt: prompt.id, answer: { k: 'chooseNumber', n: 4 } });
    expect(loyaltyOf(t)).toBe(4);
    expect(t.sc.state.pending).toBeNull();
  });

  it('the question is asked again by the fix that re-asks, and its default keeps the planeswalker', () => {
    const t = playTable({ hands: [[sage(undefined)], []] });
    t.d.act(0, { t: 'cast', obj: t.sc.id('Test Sage'), face: 'front' });
    t.d.run((s) => s.pending?.prompts[0]?.body.k === 'chooseNumber', 20);
    const first = t.sc.state.pending?.prompts[0] as Prompt;
    t.d.act(1, { t: 'fix', op: { op: 'reaskPrompt' } });
    const again = t.sc.state.pending?.prompts[0] as Prompt;
    expect(again.body.k).toBe('chooseNumber');
    expect(again.id).not.toBe(first.id);
    t.d.answerDefault(0);
    expect(loyaltyOf(t)).toBe(1);
  });

  it('a printed loyalty of 0 is 0: it is put into the graveyard (CR 704.5i)', () => {
    const t = playTable({ hands: [[sage('0')], []] });
    t.cast(0, 'Test Sage');
    expect(t.sc.find('Test Sage').zone).toBe('graveyard');
  });

  it('a fix that puts one onto the battlefield gives it its loyalty too, and asks when it cannot tell', () => {
    const known = playTable({ hands: [[sage('5')], []] });
    known.d.act(0, { t: 'fix', op: { op: 'move', obj: known.sc.id('Test Sage'), to: 'battlefield', pos: 'top', controller: null, tapped: false } });
    expect(loyaltyOf(known)).toBe(5);
    const unknown = playTable({ hands: [[sage('X', '{X}{U}')], []] });
    unknown.d.act(0, { t: 'fix', op: { op: 'move', obj: unknown.sc.id('Test Sage'), to: 'battlefield', pos: 'top', controller: null, tapped: false } });
    expect(unknown.sc.state.pending?.prompts[0]).toMatchObject({ seat: 0, body: { k: 'chooseNumber' } });
    expect(unknown.sc.find('Test Sage').zone).toBe('battlefield');
  });

  it('a fix that adds loyalty counters while the question waits answers it', () => {
    const t = playTable({ hands: [[sage(undefined)], []] });
    t.d.act(0, { t: 'cast', obj: t.sc.id('Test Sage'), face: 'front' });
    t.d.run((s) => s.pending?.prompts[0]?.body.k === 'chooseNumber', 20);
    t.d.act(1, { t: 'fix', op: { op: 'counters', on: { obj: t.sc.id('Test Sage') }, kind: 'loyalty', delta: 6 } });
    t.d.answerDefault(0);
    expect(loyaltyOf(t)).toBe(6);
  });
});

describe('a creature that turns into a planeswalker (CR 701.27, 306.5b)', () => {
  const lord = written('Test Lord', 'Legendary Planeswalker \u{2014} Lord', '', '+2: Each opponent loses 1 life.', { loyalty: '5' });
  const thrall = written('Test Thrall', 'Legendary Creature \u{2014} Vampire', '{1}{B}', '{1}: Transform Test Thrall.', { pt: '2/2', back: lord });

  it('its controller is asked how much loyalty it has, with the printed number as the suggestion, instead of it dying at once', () => {
    expect(readings(thrall)).toStrictEqual(['understood']);
    const t = playTable({ battlefield: [[thrall], []] });
    t.activate(0, 'Test Thrall', 0);
    expect(t.asked.filter((p) => p.body.k === 'chooseNumber').map((p) => p.default)).toStrictEqual([{ k: 'chooseNumber', n: 5 }]);
    const now = t.sc.state.zones.battlefield.map((id) => t.sc.state.objects[id]!);
    expect(now).toHaveLength(1);
    expect(now[0]).toMatchObject({ face: 'back', counters: { loyalty: 5 } });
    expect(chars(t.sc.state, t.sc.lib, now[0]!.id)).toMatchObject({ name: 'Test Lord', loyalty: 5 });
  });

  it('the fix that turns a card over asks too', () => {
    const t = playTable({ battlefield: [[thrall], []] });
    const id = t.sc.id('Test Thrall');
    t.d.act(1, { t: 'fix', op: { op: 'transform', obj: id } });
    expect(t.sc.state.pending?.prompts[0]).toMatchObject({ seat: 0, body: { k: 'chooseNumber' }, default: { k: 'chooseNumber', n: 5 } });
    t.d.act(0, { t: 'answer', prompt: t.sc.state.pending!.prompts[0]!.id, answer: { k: 'chooseNumber', n: 2 } });
    expect(t.sc.state.objects[id]).toMatchObject({ zone: 'battlefield', counters: { loyalty: 2 } });
  });
});
