// What each of several players does by themselves (CR 101.4, StepIR eachDoes), from invented card text.
import { describe, expect, it } from 'vitest';
import { aimAt, fight, pick, playTable, readCard, type Chooser } from './testing/play.js';
import { basic, type CardSpec } from './testing/scenario.js';
import { compileText } from './text/compile.js';

const deck = (n = 8): CardSpec[] => Array.from({ length: n }, (_x, i) => basic('Forest', 'Spare Forest ' + i));
const spell = (text: string): CardSpec => readCard('Test Order', 'Sorcery', '{R}', text);
const automatic = (text: string): boolean => compileText(text, { isSpell: true }).every((a) => a.conf === 'understood');
/** Only these seats say yes; everything else is answered by the default. */
const yes = (...seats: number[]): Chooser => (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: seats.includes(p.seat) } : undefined);
/** Each seat picks this card when it is offered cards. */
const picks = (names: Record<number, string>): Chooser => (p, t) => (p.body.k === 'chooseObjects' && names[p.seat] !== undefined ? pick(names[p.seat] as string)(p, t) : undefined);
const bear = (name: string, pt = '2/2') => readCard(name, 'Creature — Bear', '{1}{G}', '', pt);

describe('each player does something by themselves', () => {
  it('reads it only where every word is understood and "who does" follows an offer', () => {
    for (const text of ['Each player may discard their hand and draw five cards.', 'Each opponent who controls an artifact loses 2 life.', 'Each player searches their library for a basic land card, puts it onto the battlefield tapped, then shuffles.',
      "Each opponent may sacrifice a creature of their choice. Each opponent who doesn't loses 2 life."]) expect([text, automatic(text)]).toStrictEqual([text, true]);
    for (const text of ["Each player who doesn't loses 2 life.", 'Draw a card. Each opponent who does draws a card.', 'Each opponent who juggles loses 2 life.', 'Each opponent who controls a creature destroys target creature.', 'Each player may juggle.']) expect([text, automatic(text)]).toStrictEqual([text, false]);
  });
  it('each decides for themselves whether to discard their hand and draw', () => {
    const t = playTable({ players: 3, pools: ['R', '', ''], hands: [[spell('Each player may discard their hand and draw five cards. Then ~ deals 5 damage to each opponent who discarded their hand this way.'), bear('A')], [bear('B1'), bear('B2')], [bear('C')]], libraries: [deck(), deck(), deck()] });
    const life = [0, 1, 2].map((s) => t.life(s));
    t.cast(0, 'Test Order', yes(0, 1));
    expect([0, 1, 2].map((s) => t.hand(s).length)).toStrictEqual([5, 5, 1]);
    expect([0, 1, 2].map((s) => (life[s] ?? 0) - t.life(s))).toStrictEqual([0, 5, 0]);
  });
  it('all decide before anybody does anything, in turn order (CR 101.4)', () => {
    const t = playTable({ players: 3, pools: ['R', '', ''], hands: [[spell('Each player may discard their hand and draw five cards.'), basic('Plains')], [basic('Plains')], [basic('Plains')]], libraries: [deck(), deck(), deck()] });
    const seen: [number, number[]][] = [];
    t.cast(0, 'Test Order', (p, on) => { if (p.body.k === 'yesNo') seen.push([p.seat, [0, 1, 2].map((s) => on.hand(s).length)]); return yes(0, 2)(p, on); });
    expect(seen).toStrictEqual([[0, [1, 1, 1]], [1, [1, 1, 1]], [2, [1, 1, 1]]]);
    expect([0, 1, 2].map((s) => t.hand(s).length)).toStrictEqual([5, 1, 5]);
  });
  it('only players of whom it is true draw, judged before anything changes', () => {
    const t = playTable({ pools: ['R', ''], hands: [[spell('Each player who controls a creature with power 4 or greater draws a card. Then destroy all creatures.')], []], battlefield: [[bear('Small')], [bear('Big', '4/4')]], libraries: [deck(), deck()] });
    t.cast(0, 'Test Order');
    expect([t.hand(0).length, t.hand(1).length, t.sc.find('Big').zone]).toStrictEqual([0, 1, 'graveyard']);
  });
  it('each player searches and shuffles their own library', () => {
    const t = playTable({ pools: ['R', ''], hands: [[spell('Each player searches their library for a basic land card, puts it onto the battlefield, then shuffles.')], []], libraries: [[basic('Swamp', 'My Swamp')], [basic('Island', 'Their Island')]] });
    t.cast(0, 'Test Order', picks({ 0: 'My Swamp', 1: 'Their Island' }));
    expect([t.sc.find('My Swamp'), t.sc.find('Their Island')].map((o) => [o.zone, o.controller])).toStrictEqual([['battlefield', 0], ['battlefield', 1]]);
  });
  it('those who sacrificed nothing lose life, one with nothing to sacrifice among them', () => {
    const t = playTable({ players: 4, pools: ['R', '', '', ''], hands: [[spell("Each opponent may sacrifice a creature of their choice. Each opponent who doesn't loses 2 life.")], [], [], []], battlefield: [[], [bear('B')], [bear('C')], []], libraries: [deck(), deck(), deck(), deck()] });
    const life = [0, 1, 2, 3].map((s) => t.life(s));
    t.cast(0, 'Test Order', yes(1, 3));
    expect([t.sc.find('B').zone, t.sc.find('C').zone]).toStrictEqual(['graveyard', 'battlefield']);
    expect([0, 1, 2, 3].map((s) => (life[s] ?? 0) - t.life(s))).toStrictEqual([0, 0, 2, 2]);
  });
  it('what all of them discarded is one "this way"', () => {
    const text = 'Each player may discard a card. If a creature card was discarded this way, you gain 3 life. Then if a noncreature card was discarded this way, you gain 10 life.';
    const play = (seats: number[]): number => {
      const t = playTable({ pools: ['R', ''], hands: [[spell(text), bear('A')], [basic('Island', 'B')]], libraries: [deck(), deck()] });
      const life = t.life(0);
      t.cast(0, 'Test Order', yes(...seats));
      return t.life(0) - life;
    };
    expect([play([]), play([0]), play([1]), play([0, 1])]).toStrictEqual([0, 3, 10, 13]);
  });
  it('an opponent who lost life this turn sacrifices, another does not', () => {
    const t = playTable({ players: 3, hands: [[spell('Each opponent who lost life this turn sacrifices a creature with the greatest power among creatures they control.')], [], []], battlefield: [[bear('Mine'), basic('Mountain')], [bear('B small'), bear('B big', '5/5')], [bear('C')]], libraries: [deck(), deck(), deck()] });
    fight(t, [['Mine', 1]]);
    t.cast(0, 'Test Order');
    expect(['B small', 'B big', 'C'].map((n) => t.sc.find(n).zone)).toStrictEqual(['battlefield', 'graveyard', 'battlefield']);
  });
  it('"that land\'s controller" may search after it was destroyed', () => {
    const t = playTable({ pools: ['R', ''], hands: [[spell("Destroy target land. That land's controller may search their library for a basic land card, put it onto the battlefield, then shuffle.")], []], battlefield: [[], [basic('Swamp', 'Old Swamp')]], libraries: [deck(), [basic('Island', 'New Island')]] });
    t.cast(0, 'Test Order', (p, tt) => yes(1)(p, tt) ?? picks({ 1: 'New Island' })(p, tt) ?? aimAt(['Old Swamp'])(p, tt));
    expect([t.sc.find('Old Swamp').zone, t.sc.find('New Island').zone, t.sc.find('New Island').controller]).toStrictEqual(['graveyard', 'battlefield', 1]);
  });
});
