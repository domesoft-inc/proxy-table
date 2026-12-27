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

  it('two such permissions on one permanent are each used up by themselves', () => {
    const hall = written('Test Hall', 'Enchantment', '{G}', 'Once during each of your turns, you may cast a Dragon spell from your graveyard.\nOnce during each of your turns, you may cast an Ogre spell from your graveyard.');
    const t = playTable({ battlefield: [[hall], []], graveyards: [[dragon('Buried Wyrm'), dragon('Second Wyrm'), ogre, written('Second Ogre', 'Creature — Ogre', '{2}{R}', '', { pt: '3/3' })], []], libraries: [deck(), deck()] });
    t.cast(0, 'Buried Wyrm');
    refill(t, 0);
    expect([offered(t, 0, 'Second Wyrm'), offered(t, 0, 'Buried Ogre'), offered(t, 0, 'Second Ogre')]).toStrictEqual([false, true, true]);
    t.cast(0, 'Buried Ogre');
    refill(t, 0);
    expect(t.sc.find('Buried Ogre').zone).toBe('battlefield');
    expect([offered(t, 0, 'Second Wyrm'), offered(t, 0, 'Second Ogre')]).toStrictEqual([false, false]);
  });

  it('an opponent\'s graveyard is not yours', () => {
    const t = playTable({ battlefield: [[warlock()], []], graveyards: [[], [dragon('Their Wyrm')]] });
    expect(offered(t, 0, 'Their Wyrm')).toBe(false);
    expect(offered(t, 1, 'Their Wyrm')).toBe(false);
  });
});

describe('what a copy of a permanent spell was given, the token it becomes keeps (CR 400.7a, 707.10f)', () => {
  it('"target creature spell gains haste until end of turn" on the copy: the token has haste, the card has not', () => {
    const mirror = written('Test Mirrorer', 'Enchantment', '{2}{G}', 'Whenever you cast a creature spell, copy that spell.');
    const rush = written('Test Rush', 'Instant', '{R}', 'Target creature spell gains haste until end of turn.');
    expect(rush.extra.map((a) => [a.conf, isAutomatic(a)])).toStrictEqual([['understood', true]]);
    const t = playTable({ hands: [[ogre, rush], []], battlefield: [[mirror], []], libraries: [deck(), deck()] });
    t.put(0, 'Buried Ogre');
    let copy: string | undefined;
    for (let i = 0; i < 50 && copy === undefined; i++) {
      const s = t.sc.state;
      copy = Object.values(s.objects).find((o) => o.kind === 'spellCopy')?.id;
      if (copy !== undefined) break;
      const p = s.pending?.prompts[0];
      if (p) t.d.act(p.seat, { t: 'answer', prompt: p.id, answer: p.default });
      else if (s.turn.priority !== null) t.d.pass(s.turn.priority);
    }
    expect(copy).toBeDefined();
    t.cast(0, 'Test Rush', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: copy as string }]] } : undefined));
    const made = Object.values(t.sc.state.objects).filter((o) => o.zone === 'battlefield' && t.names([o.id])[0] === 'Buried Ogre');
    expect(made.map((o) => o.kind).sort()).toStrictEqual(['card', 'token']);
    const haste = (kind: string): boolean => chars(t.sc.state, t.sc.lib, made.find((o) => o.kind === kind)!.id).keywords.includes('haste');
    expect([haste('token'), haste('card')]).toStrictEqual([true, false]);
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

describe('riot given to a creature spell: the permanent it becomes is asked riot\'s choice (CR 702.136a-b, 400.7a)', () => {
  const drum = () => written('Test Drum', 'Enchantment', '{R}', 'Whenever you cast a creature spell, it gains "Riot".');
  const rioter = () => written('Test Rioter', 'Creature — Warrior', '{1}{R}', 'Riot', { pt: '2/2' });
  const riotQuestion = (p: { body: { k: string; text?: string } }): boolean => p.body.k === 'yesNo' && /^Riot:/.test(p.body.text ?? '');
  const yes = (p: { body: { k: string } }) => (p.body.k === 'yesNo' ? { k: 'yesNo' as const, yes: true } : undefined);

  it('a spell that gained riot is asked once; printed riot alone once; both together twice', () => {
    expect(drum().extra.map((a) => [a.conf, isAutomatic(a)])).toStrictEqual([['understood', true]]);
    const given = playTable({ hands: [[ogre], []], battlefield: [[drum()], []], libraries: [deck(), deck()] });
    given.cast(0, 'Buried Ogre', yes);
    expect(given.asked.filter(riotQuestion).map((p) => p.seat)).toStrictEqual([0]);
    expect(given.sc.find('Buried Ogre').counters).toStrictEqual({ '+1/+1': 1 });
    const printed = playTable({ hands: [[rioter()], []], libraries: [deck(), deck()] });
    printed.cast(0, 'Test Rioter', yes);
    expect(printed.asked.filter(riotQuestion)).toHaveLength(1);
    expect(printed.sc.find('Test Rioter').counters).toStrictEqual({ '+1/+1': 1 });
    const two = playTable({ hands: [[rioter()], []], battlefield: [[drum()], []], libraries: [deck(), deck()] });
    two.cast(0, 'Test Rioter', yes);
    expect(two.asked.filter(riotQuestion)).toHaveLength(2);
    expect(two.sc.find('Test Rioter').counters).toStrictEqual({ '+1/+1': 2 });
  });

  it('riot given to a copy of a creature spell: the token it becomes is asked once, the card is not', () => {
    const mirror = written('Test Mirrorer', 'Enchantment', '{2}{G}', 'Whenever you cast a creature spell, copy that spell.');
    const rouse = written('Test Rouse', 'Instant', '{R}', 'Target creature spell gains riot until end of turn.');
    expect(rouse.extra.map((a) => [a.conf, isAutomatic(a)])).toStrictEqual([['understood', true]]);
    const t = playTable({ hands: [[ogre, rouse], []], battlefield: [[mirror], []], libraries: [deck(), deck()] });
    t.put(0, 'Buried Ogre');
    let copy: string | undefined;
    for (let i = 0; i < 50 && copy === undefined; i++) {
      const s = t.sc.state;
      copy = Object.values(s.objects).find((o) => o.kind === 'spellCopy')?.id;
      if (copy !== undefined) break;
      const p = s.pending?.prompts[0];
      if (p) t.d.act(p.seat, { t: 'answer', prompt: p.id, answer: p.default });
      else if (s.turn.priority !== null) t.d.pass(s.turn.priority);
    }
    expect(copy).toBeDefined();
    t.cast(0, 'Test Rouse', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: copy as string }]] } : yes(p)));
    const made = Object.values(t.sc.state.objects).filter((o) => o.zone === 'battlefield' && t.names([o.id])[0] === 'Buried Ogre');
    expect(t.asked.filter(riotQuestion)).toHaveLength(1);
    expect(made.map((o) => [o.kind, o.counters]).sort()).toStrictEqual([['card', {}], ['token', { '+1/+1': 1 }]]);
  });
});

describe('vanishing given to a creature spell: the permanent it becomes enters with its time counters (CR 702.63a, 400.7a)', () => {
  const hourglass = () => written('Test Hourglass', 'Enchantment', '{R}', 'Whenever you cast a creature spell, it gains "Vanishing 3".');
  const fader = () => written('Test Fader', 'Creature — Warrior', '{1}{R}', 'Vanishing 2', { pt: '2/2' });

  it('a spell that gained vanishing 3 enters with three time counters; with vanishing 2 printed as well, five', () => {
    expect(hourglass().extra.map((a) => [a.conf, isAutomatic(a)])).toStrictEqual([['understood', true]]);
    const given = playTable({ hands: [[ogre], []], battlefield: [[hourglass()], []], libraries: [deck(), deck()] });
    given.cast(0, 'Buried Ogre');
    expect(chars(given.sc.state, given.sc.lib, given.sc.id('Buried Ogre')).keywords).toContain('vanishing');
    expect(given.sc.find('Buried Ogre').counters).toStrictEqual({ time: 3 });
    const printed = playTable({ hands: [[fader()], []], libraries: [deck(), deck()] });
    printed.cast(0, 'Test Fader');
    expect(printed.sc.find('Test Fader').counters).toStrictEqual({ time: 2 });
    const two = playTable({ hands: [[fader()], []], battlefield: [[hourglass()], []], libraries: [deck(), deck()] });
    two.cast(0, 'Test Fader');
    expect(two.sc.find('Test Fader').counters).toStrictEqual({ time: 5 });
  });

  it('an effect that adds a time counter adds one to all it enters with, printed and given together, not one to each (CR 614.12, 122.6a, 702.63c)', () => {
    const stretcher = () => written('Test Stretcher', 'Enchantment', '{G}', 'If one or more time counters would be put on a creature you control, that many plus one time counters are put on it instead.');
    expect(stretcher().extra.map((a) => [a.conf, isAutomatic(a)])).toStrictEqual([['understood', true]]);
    const printed = playTable({ hands: [[fader()], []], battlefield: [[stretcher()], []], libraries: [deck(), deck()] });
    printed.cast(0, 'Test Fader');
    expect(printed.sc.find('Test Fader').counters).toStrictEqual({ time: 3 });
    const given = playTable({ hands: [[ogre], []], battlefield: [[hourglass(), stretcher()], []], libraries: [deck(), deck()] });
    given.cast(0, 'Buried Ogre');
    expect(given.sc.find('Buried Ogre').counters).toStrictEqual({ time: 4 });
    const two = playTable({ hands: [[fader()], []], battlefield: [[hourglass(), stretcher()], []], libraries: [deck(), deck()] });
    two.cast(0, 'Test Fader');
    expect(two.sc.find('Test Fader').counters).toStrictEqual({ time: 6 });
  });

  it('two effects on the number of time counters: their order is asked once, for all it enters with (CR 616.1)', () => {
    const stretcher = () => written('Test Stretcher', 'Enchantment', '{G}', 'If one or more time counters would be put on a creature you control, that many plus one time counters are put on it instead.');
    const doubler = () => written('Test Redoubler', 'Enchantment', '{G}', 'If one or more time counters would be put on a creature you control, twice that many time counters are put on it instead.');
    const t = playTable({ hands: [[fader()], []], battlefield: [[hourglass(), stretcher(), doubler()], []], libraries: [deck(), deck()] });
    t.cast(0, 'Test Fader');
    expect(t.asked.filter((p) => p.body.k === 'replacement')).toHaveLength(1);
    // Five counters, plus one and doubled in one order or the other.
    expect([11, 12]).toContain(t.sc.find('Test Fader').counters.time);
  });

  it('vanishing given to a copy of a creature spell: the token it becomes enters with the counters, the card with none', () => {
    const mirror = written('Test Mirrorer', 'Enchantment', '{2}{G}', 'Whenever you cast a creature spell, copy that spell.');
    const wane = written('Test Wane', 'Instant', '{R}', 'Target creature spell gains "Vanishing 3" until end of turn.');
    expect(wane.extra.map((a) => [a.conf, isAutomatic(a)])).toStrictEqual([['understood', true]]);
    const t = playTable({ hands: [[ogre, wane], []], battlefield: [[mirror], []], libraries: [deck(), deck()] });
    t.put(0, 'Buried Ogre');
    let copy: string | undefined;
    for (let i = 0; i < 50 && copy === undefined; i++) {
      const s = t.sc.state;
      copy = Object.values(s.objects).find((o) => o.kind === 'spellCopy')?.id;
      if (copy !== undefined) break;
      const p = s.pending?.prompts[0];
      if (p) t.d.act(p.seat, { t: 'answer', prompt: p.id, answer: p.default });
      else if (s.turn.priority !== null) t.d.pass(s.turn.priority);
    }
    expect(copy).toBeDefined();
    t.cast(0, 'Test Wane', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: copy as string }]] } : undefined));
    const made = Object.values(t.sc.state.objects).filter((o) => o.zone === 'battlefield' && t.names([o.id])[0] === 'Buried Ogre');
    expect(made.map((o) => [o.kind, o.counters]).sort()).toStrictEqual([['card', {}], ['token', { time: 3 }]]);
  });
});
