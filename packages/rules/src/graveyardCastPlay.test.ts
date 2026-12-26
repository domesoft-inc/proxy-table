// "Once during each of your turns, you may cast a Dragon creature spell from your graveyard." and
// "Whenever you cast a Dragon creature spell from your graveyard, it gains "When this creature
// dies, exile it."" (CR 601.2a, 601.3, 400.7a), from invented card text.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { isAutomatic } from './effects.js';
import { legalActions } from './engine.js';
import type { GameState, Seat } from './state.js';
import { advance, mainOf } from './testing/advance.js';
import { aimAt, playTable, written, type PlayTable } from './testing/play.js';
import { basic, type CardSpec } from './testing/scenario.js';
import { explainAbility } from './text/explain.js';

const warlock = (): CardSpec => {
  const card = written('Test Warlock', 'Legendary Creature — Lizard Warlock', '{1}{B}{R}',
    'Menace\n{T}: Add two mana in any combination of colors. Spend this mana only to cast Dragon creature spells.\nOnce during each of your turns, you may cast a Dragon creature spell from your graveyard.\nWhenever you cast a Dragon creature spell from your graveyard, it gains "When this creature dies, exile it."', { pt: '3/3' });
  expect(card.extra.map((a) => [a.conf, isAutomatic(a)])).toStrictEqual(card.extra.map(() => ['understood', true]));
  return card;
};
const dragon = (name: string, text = ''): CardSpec => written(name, 'Creature — Dragon', '{2}{R}', text, { pt: '3/3' });
const ogre = written('Buried Ogre', 'Creature — Ogre', '{2}{R}', '', { pt: '3/3' });
const doom = (name: string): CardSpec => written(name, 'Instant', '{1}{B}', 'Destroy target creature.');
const deck = (n = 10): CardSpec[] => Array.from({ length: n }, (_x, i) => basic('Forest', 'Spare Forest ' + i));
const offered = (t: PlayTable, seat: Seat, name: string): boolean => legalActions(t.sc.state, t.sc.lib, seat).some((h) => h.action.t === 'cast' && h.action.obj === t.sc.id(name));
const refill = (t: PlayTable, seat: Seat): void => { for (const c of 'RRRBBB') t.sc.state.players[seat]!.pool.push({ type: c as 'R', snow: false, source: null, restriction: null }); };

describe('the reader', () => {
  it('says both lines back', () => {
    const lines = warlock().extra.map((a) => explainAbility(a));
    expect(lines[2]).toBe('Once during each of your turns, you may cast a Dragon creature spell from your graveyard.');
    expect(lines[3]).toBe('Whenever you cast a Dragon creature spell from your graveyard, it gains "When ~ dies, exile it.".');
  });
});

describe('once during each of your turns, a Dragon creature spell from your graveyard', () => {
  it('a Dragon creature card is offered, another kind of card is not; after one cast, no second this turn; again on the next turn', () => {
    const t = playTable({ battlefield: [[warlock()], []], graveyards: [[dragon('Buried Wyrm'), dragon('Second Wyrm'), ogre], []], libraries: [deck(), deck()] });
    expect([offered(t, 0, 'Buried Wyrm'), offered(t, 0, 'Second Wyrm'), offered(t, 0, 'Buried Ogre')]).toStrictEqual([true, true, false]);
    t.cast(0, 'Buried Wyrm');
    expect(t.sc.find('Buried Wyrm').zone).toBe('battlefield');
    refill(t, 0);
    expect(offered(t, 0, 'Second Wyrm')).toBe(false);
    expect(t.d.refuse(0, { t: 'cast', obj: t.sc.id('Second Wyrm'), face: 'front' })).not.toBe('');
    advance(t, mainOf(0, t.sc.state.turn.number));
    refill(t, 0);
    expect(offered(t, 0, 'Second Wyrm')).toBe(true);
  });

  it('not during another player\'s turn, even a spell that could be cast then', () => {
    const quick = dragon('Quick Wyrm', 'Flash');
    const t = playTable({ battlefield: [[warlock()], []], graveyards: [[quick], []], libraries: [deck(), deck()] });
    expect(offered(t, 0, 'Quick Wyrm')).toBe(true);
    const theirTurn = (s: GameState): boolean => s.turn.active === 1 && s.turn.priority === 0 && !s.pending;
    advance(t, theirTurn);
    refill(t, 0);
    expect(offered(t, 0, 'Quick Wyrm')).toBe(false);
  });

  it('when the spell may be cast does not change: not while something is on the stack', () => {
    const bolt = written('Test Bolt', 'Instant', '{R}', 'Test Bolt deals 1 damage to any target.');
    const t = playTable({ hands: [[bolt], []], battlefield: [[warlock()], []], graveyards: [[dragon('Buried Wyrm')], []] });
    t.put(0, 'Test Bolt', aimAt([1]));
    expect(offered(t, 0, 'Buried Wyrm')).toBe(false);
  });

  it('an opponent\'s graveyard is not yours', () => {
    const t = playTable({ battlefield: [[warlock()], []], graveyards: [[], [dragon('Their Wyrm')]] });
    expect(offered(t, 0, 'Their Wyrm')).toBe(false);
    expect(offered(t, 1, 'Their Wyrm')).toBe(false);
  });
});

describe('it gains "When this creature dies, exile it." (CR 400.7a)', () => {
  it('the permanent the spell becomes has the ability: when it dies, it is exiled', () => {
    const t = playTable({ hands: [[doom('Test Doom')], []], battlefield: [[warlock()], []], graveyards: [[dragon('Buried Wyrm')], []] });
    t.cast(0, 'Buried Wyrm');
    const d = chars(t.sc.state, t.sc.lib, t.sc.id('Buried Wyrm'));
    expect(d.abilities.some((a) => a.ir.kind === 'triggered' && a.ir.when.ev === 'dies')).toBe(true);
    t.cast(0, 'Test Doom', aimAt(['Buried Wyrm']));
    expect(t.sc.find('Buried Wyrm').zone).toBe('exile');
  });

  it('a Dragon cast from the hand gains nothing, and dies to the graveyard', () => {
    const t = playTable({ hands: [[dragon('Hand Wyrm'), doom('Test Doom')], []], battlefield: [[warlock()], []] });
    t.cast(0, 'Hand Wyrm');
    t.cast(0, 'Test Doom', aimAt(['Hand Wyrm']));
    expect(t.sc.find('Hand Wyrm').zone).toBe('graveyard');
  });

  it('countered: the ability is not the spell\'s to use, and the card goes to the graveyard', () => {
    const negate = written('Test Negate', 'Instant', '{1}{U}', 'Counter target spell.');
    const t = playTable({ hands: [[], [negate]], battlefield: [[warlock()], []], graveyards: [[dragon('Buried Wyrm')], []] });
    t.put(0, 'Buried Wyrm');
    for (let i = 0; i < 20 && t.sc.state.turn.priority !== 1; i++) {
      if (t.sc.state.pending) t.d.answerDefault(t.sc.state.pending.prompts[0]!.seat);
      else t.d.pass(0);
    }
    t.cast(1, 'Test Negate', aimAt(['Buried Wyrm']));
    expect(t.sc.find('Buried Wyrm').zone).toBe('graveyard');
  });
});
