// Rules about casting from invented card text (CR 101.2, 601.2f, 118.8):
//  - "Your opponents can't cast spells during your turn.";
//  - "Spells your opponents cast that target this creature cost an additional 3 life to cast.";
//  - a colored-only reduction as the spell is really paid for.
import { describe, expect, it } from 'vitest';
import { whyNot } from './casting.js';
import { isAutomatic } from './effects.js';
import { legalActions } from './engine.js';
import type { GameState, Seat } from './state.js';
import { advance } from './testing/advance.js';
import { aimAt, both, playTable, written, type PlayTable } from './testing/play.js';
import { basic, type CardSpec } from './testing/scenario.js';
import { explainAbility } from './text/explain.js';

const read = (name: string, type: string, cost: string, text: string, pt?: string): CardSpec => {
  const card = written(name, type, cost, text, pt === undefined ? {} : { pt });
  expect(card.extra.map((a) => [a.conf, isAutomatic(a)]), name).toStrictEqual(card.extra.map(() => ['understood', true]));
  return card;
};
const deck = (n = 10): CardSpec[] => Array.from({ length: n }, (_x, i) => basic('Forest', 'Spare Forest ' + i));
const offered = (t: PlayTable, seat: Seat, name: string): boolean => legalActions(t.sc.state, t.sc.lib, seat).some((h) => h.action.t === 'cast' && h.action.obj === t.sc.id(name));
const bolt = (name: string): CardSpec => written(name, 'Instant', '{R}', name + ' deals 1 damage to any target.');

describe('"Your opponents can\'t cast spells during your turn."', () => {
  const lord = (): CardSpec => read('Test Elder', 'Legendary Creature — Elder Dragon', '{4}{G}{W}', 'This spell can\'t be countered.\nFlying, lifelink\nYour opponents can\'t cast spells during your turn.', '5/7');

  it('says the line back', () => {
    expect(explainAbility(lord().extra[3]!)).toBe("Your opponents can't cast spells as long as it's your turn.");
  });

  it('on its controller\'s turn an opponent with priority is offered no spell, and its controller is', () => {
    const t = playTable({ hands: [[bolt('My Bolt')], [bolt('Their Bolt')]], battlefield: [[lord()], []], libraries: [deck(), deck()] });
    expect(offered(t, 0, 'My Bolt')).toBe(true);
    t.put(0, 'My Bolt', aimAt([1]));
    t.d.pass(0);
    // Seat 1 has priority with a spell on the stack, and red mana floating.
    expect(t.sc.state.turn.priority).toBe(1);
    expect(offered(t, 1, 'Their Bolt')).toBe(false);
    expect(t.d.refuse(1, { t: 'cast', obj: t.sc.id('Their Bolt'), face: 'front' })).not.toBe('');
  });

  it('on the opponent\'s own turn they cast as usual', () => {
    const t = playTable({ hands: [[], [bolt('Their Bolt')]], battlefield: [[lord()], []], libraries: [deck(), deck()] });
    const theirMain = (s: GameState): boolean => s.turn.active === 1 && s.turn.step === 'main1' && s.turn.priority === 1 && !s.pending && s.zones.stack.length === 0;
    advance(t, theirMain);
    t.sc.state.players[1]!.pool.push({ type: 'R', snow: false, source: null, restriction: null });
    expect(offered(t, 1, 'Their Bolt')).toBe(true);
  });

  it('without the Dragon the opponent may answer on that turn', () => {
    const t = playTable({ hands: [[bolt('My Bolt')], [bolt('Their Bolt')]] });
    t.put(0, 'My Bolt', aimAt([1]));
    t.d.pass(0);
    expect(offered(t, 1, 'Their Bolt')).toBe(true);
  });
});

describe('"Spells your opponents cast that target this creature cost an additional 3 life to cast."', () => {
  const terror = (): CardSpec => read('Test Terror', 'Creature — Dragon', '{3}{R}{R}', 'Flying\nSpells your opponents cast that target this creature cost an additional 3 life to cast.', '5/4');
  const bear = written('Test Bear', 'Creature — Bear', '{1}{G}', '', { pt: '2/2' });
  const theirMain = (s: GameState): boolean => s.turn.active === 1 && s.turn.step === 'main1' && s.turn.priority === 1 && !s.pending && s.zones.stack.length === 0;
  const table = (): PlayTable => {
    const t = playTable({ hands: [[bolt('My Bolt')], [bolt('Their Bolt'), bolt('Other Bolt')]], battlefield: [[terror(), bear], []], libraries: [deck(), deck()] });
    advance(t, theirMain);
    for (const c of 'RR') t.sc.state.players[1]!.pool.push({ type: c as 'R', snow: false, source: null, restriction: null });
    return t;
  };

  it('says the line back', () => {
    expect(explainAbility(terror().extra[1]!)).toBe('Spells your opponents cast that target ~ cost an additional 3 life to cast.');
  });

  it('an opponent\'s spell that targets it costs 3 life more; one that targets something else does not', () => {
    const t = table();
    let said: string[] = [];
    t.cast(1, 'Their Bolt', (p, tt) => { if (p.body.k === 'pay') said = p.body.changes ?? []; return aimAt(['Test Terror'])(p, tt); });
    expect(said).toStrictEqual(['3 life more (Test Terror)']);
    expect(t.life(1)).toBe(37);
    expect(t.sc.find('Test Terror').damage).toBe(1);
    t.cast(1, 'Other Bolt', aimAt(['Test Bear']));
    expect(t.life(1)).toBe(37);
  });

  it('its controller\'s own spell that targets it costs nothing more', () => {
    const t = playTable({ hands: [[bolt('My Bolt')], []], battlefield: [[terror()], []] });
    t.cast(0, 'My Bolt', aimAt(['Test Terror']));
    expect(t.life(0)).toBe(40);
    expect(t.sc.find('Test Terror').damage).toBe(1);
  });

  it('a player with less than 3 life is not offered it as a target, and another target costs nothing more (CR 601.2h, 119.4; issue 66)', () => {
    const t = table();
    t.sc.state.players[1]!.life = 2;
    expect(offered(t, 1, 'Their Bolt')).toBe(true);
    t.d.act(1, { t: 'cast', obj: t.sc.id('Their Bolt'), face: 'front' });
    const targets = t.sc.state.pending!.prompts[0]!;
    if (targets.body.k !== 'targets') throw new Error('not asked for targets');
    const legal = targets.body.legal[0]!;
    expect(legal).not.toContainEqual({ obj: t.sc.id('Test Terror') });
    expect(legal).toContainEqual({ obj: t.sc.id('Test Bear') });
    expect(legal).toContainEqual({ player: 0 });
    // Naming it all the same is refused, and nothing is paid.
    expect(t.d.refuse(1, { t: 'answer', prompt: targets.id, answer: aimAt(['Test Terror'])(targets, t)! })).toMatch(/not a legal target/);
    t.d.act(1, { t: 'answer', prompt: targets.id, answer: aimAt(['Test Bear'])(targets, t)! });
    t.settle();
    expect(t.life(1)).toBe(2);
    expect(t.sc.find('Test Bear').damage).toBe(1);
  });

  it('with exactly 3 life it is offered: the life can be paid', () => {
    const t = table();
    t.sc.state.players[1]!.life = 3;
    t.d.act(1, { t: 'cast', obj: t.sc.id('Their Bolt'), face: 'front' });
    const targets = t.sc.state.pending!.prompts[0]!;
    expect(targets.body.k === 'targets' ? targets.body.legal[0] : []).toContainEqual({ obj: t.sc.id('Test Terror') });
  });

  it('a spell that could only target it is not offered to a player who cannot pay the life, and the reason says so', () => {
    const snare = written('Test Snare', 'Instant', '{R}', 'Test Snare deals 1 damage to target creature with flying.');
    const t = playTable({ hands: [[], [snare]], battlefield: [[terror(), bear], []], libraries: [deck(), deck()] });
    advance(t, theirMain);
    t.sc.state.players[1]!.pool.push({ type: 'R', snow: false, source: null, restriction: null });
    expect(offered(t, 1, 'Test Snare')).toBe(true);
    expect(whyNot(t.sc.state, t.sc.lib, 1, t.sc.id('Test Snare'))).toStrictEqual([]);
    t.sc.state.players[1]!.life = 2;
    expect(offered(t, 1, 'Test Snare')).toBe(false);
    expect(whyNot(t.sc.state, t.sc.lib, 1, t.sc.id('Test Snare'))).toStrictEqual(['You cannot pay what it costs more to target the only things it could target.']);
    // Its controller pays nothing more, whatever their life.
    const mine = playTable({ hands: [[snare], []], battlefield: [[terror()], []], libraries: [deck(), deck()] });
    mine.sc.state.players[0]!.life = 1;
    expect(offered(mine, 0, 'Test Snare')).toBe(true);
  });

  it('a modal spell with another mode that needs no such target is still offered, and that mode is the one suggested (CR 700.2, 601.2c)', () => {
    const charm = read('Test Charm', 'Instant', '{R}', 'Choose one —\n• Test Charm deals 1 damage to target creature with flying.\n• Draw a card.');
    const t = playTable({ hands: [[], [charm]], battlefield: [[terror()], []], libraries: [deck(), deck()] });
    advance(t, theirMain);
    t.sc.state.players[1]!.pool.push({ type: 'R', snow: false, source: null, restriction: null });
    t.sc.state.players[1]!.life = 2;
    expect(offered(t, 1, 'Test Charm')).toBe(true);
    expect(whyNot(t.sc.state, t.sc.lib, 1, t.sc.id('Test Charm'))).toStrictEqual([]);
    const hand = t.sc.state.zones.hand[1]!.length;
    // Every question answered as suggested: it draws a card for the one that left the hand.
    t.cast(1, 'Test Charm');
    expect(t.sc.find('Test Charm').zone).toBe('graveyard');
    expect(t.sc.state.zones.hand[1]!.length).toBe(hand);
    expect([t.life(1), t.sc.find('Test Terror').damage]).toStrictEqual([2, 0]);
  });

  it('life lost after the target was chosen: the payment is refused, and the cast is taken back (CR 119.4)', () => {
    const t = table();
    t.d.act(1, { t: 'cast', obj: t.sc.id('Their Bolt'), face: 'front' });
    const targets = t.sc.state.pending!.prompts[0]!;
    t.d.act(1, { t: 'answer', prompt: targets.id, answer: aimAt(['Test Terror'])(targets, t)! });
    t.sc.state.players[1]!.life = 2;
    const pay = t.sc.state.pending!.prompts[0]!;
    expect(pay.body).toMatchObject({ k: 'pay', cost: { parts: [{ k: 'life', n: 3 }] } });
    // The payment cannot be made: the question is asked again, until the cast is cancelled.
    t.d.act(1, { t: 'answer', prompt: pay.id, answer: pay.default });
    expect(t.sc.state.pending?.prompts[0]?.body.k).toBe('pay');
    expect(t.life(1)).toBe(2);
    t.d.act(1, { t: 'cancel' });
    // Everything is as it was before the cast (CR 734.1), which in this test is before the life went.
    expect(t.life(1)).toBe(40);
    expect(t.sc.find('Test Terror').damage).toBe(0);
    expect(t.sc.find('Their Bolt').zone).toBe('hand');
  });
});

describe('a target that costs more with another target that costs less (CR 601.2c, 601.2f)', () => {
  const rival = read('Marked Rival', 'Artifact', '{2}', 'As Marked Rival enters the battlefield, choose a player.\nSpells you cast that target the chosen player cost {1} less to cast.');
  const thorn = read('Test Thorn', 'Creature — Plant', '{1}{G}', 'Spells your opponents cast that target this creature cost {1} more to cast.', '2/2');
  const jab = read('Twin Jab', 'Instant', '{R}', 'Twin Jab deals 1 damage to target creature and 1 damage to target player.');
  const red = { type: 'R' as const, snow: false, source: null, restriction: null };

  it('the creature is offered when the spell can also target the player who makes it cost that much less: {R} pays for both', () => {
    const t = playTable({ hands: [[rival, jab], []], battlefield: [[], [thorn]], libraries: [deck(), deck()] });
    t.cast(0, 'Marked Rival', (p) => (p.body.k === 'choosePlayer' ? { k: 'choosePlayer', seat: 1 } : undefined));
    t.sc.state.players[0]!.pool = [{ ...red }];
    expect(offered(t, 0, 'Twin Jab')).toBe(true);
    expect(whyNot(t.sc.state, t.sc.lib, 0, t.sc.id('Twin Jab'))).toStrictEqual([]);
    let said: string[] = [];
    t.cast(0, 'Twin Jab', both(aimAt(['Test Thorn'], [1]), (p) => { if (p.body.k === 'pay') said = p.body.changes ?? []; return undefined; }));
    expect(said).toHaveLength(2);
    expect([t.sc.find('Test Thorn').damage, t.life(1), t.sc.state.players[0]!.pool.length]).toStrictEqual([1, 39, 0]);
  });

  it('with no such reduction the creature costs {1} more than the caster has, and the spell that could only target it is not offered', () => {
    const t = playTable({ pools: ['R', ''], hands: [[jab], []], battlefield: [[], [thorn]], libraries: [deck(), deck()] });
    expect(offered(t, 0, 'Twin Jab')).toBe(false);
    t.sc.state.players[0]!.pool.push({ ...red });
    expect(offered(t, 0, 'Twin Jab')).toBe(true);
  });
});

describe('a colored-only reduction when the spell is paid for (CR 118.7c, 601.2f)', () => {
  const shifter = read('Vast Shifter', 'Legendary Creature — Shapeshifter', '{7}', 'Changeling (This card is every creature type.)\nAs Vast Shifter enters, choose a creature type.\nSpells of the chosen type you cast cost {W}{U}{B}{R}{G} less to cast. This effect reduces only the amount of colored mana you pay.', '6/6');
  const big = written('Big Elf', 'Creature — Elf', '{4}{R}{W}{W}', '', { pt: '5/5' });

  it('{4}{R}{W}{W} is paid with {4}{W}, and the payment says why', () => {
    const t = playTable({ pools: ['WWWWWWW', ''], hands: [[shifter, big], []], libraries: [deck(), deck()] });
    t.cast(0, 'Vast Shifter', (p) => (p.body.k === 'chooseType' ? { k: 'chooseType', type: 'Elf' } : undefined));
    t.sc.state.players[0]!.pool = [];
    for (const c of 'GGGGW') t.sc.state.players[0]!.pool.push({ type: c as 'G', snow: false, source: null, restriction: null });
    let said: string[] = [];
    t.cast(0, 'Big Elf', (p) => { if (p.body.k === 'pay') said = p.body.changes ?? []; return undefined; });
    expect(said).toStrictEqual(['{W}{U}{B}{R}{G} less, colored mana only (Vast Shifter)']);
    expect(t.sc.find('Big Elf').zone).toBe('battlefield');
    expect(t.sc.state.players[0]!.pool).toHaveLength(0);
  });
});

describe('a colored-only reduction and hybrid symbols (CR 118.7c, 601.2b)', () => {
  const prism = read('Test Prism', 'Enchantment', '{G}', 'Spells you cast cost {W}{U} less to cast. This effect reduces only the amount of colored mana you pay.');

  it('{W}{U} less takes both symbols of {W/U}{W/B}, whichever is written first', () => {
    for (const cost of ['{W/U}{W/B}', '{W/B}{W/U}']) {
      const t = playTable({ pools: ['', ''], hands: [[written('Twin Cat', 'Creature — Cat', cost, '', { pt: '1/1' })], []], battlefield: [[prism], []], libraries: [deck(), deck()] });
      expect(offered(t, 0, 'Twin Cat'), cost).toBe(true);
      t.cast(0, 'Twin Cat');
      expect(t.sc.find('Twin Cat').zone, cost).toBe('battlefield');
    }
  });

  it('{W} less on {W/U}{W/B}: either symbol may be the one paid with white, so one blue or one black mana pays, in either printed order (issue 75)', () => {
    const lens = read('Test Lens', 'Enchantment', '{G}', 'Spells you cast cost {W} less to cast. This effect reduces only the amount of colored mana you pay.');
    for (const cost of ['{W/U}{W/B}', '{W/B}{W/U}']) {
      for (const mana of ['U', 'B', 'W'] as const) {
        const t = playTable({ pools: [mana, ''], hands: [[written('Twin Cat', 'Creature — Cat', cost, '', { pt: '1/1' })], []], battlefield: [[lens], []], libraries: [deck(), deck()] });
        expect(offered(t, 0, 'Twin Cat'), cost + ' with ' + mana).toBe(true);
        expect(whyNot(t.sc.state, t.sc.lib, 0, t.sc.id('Twin Cat')), cost + ' with ' + mana).toStrictEqual([]);
        t.cast(0, 'Twin Cat');
        expect(t.sc.find('Twin Cat').zone, cost + ' with ' + mana).toBe('battlefield');
        expect(t.sc.state.players[0]!.pool, cost + ' with ' + mana).toHaveLength(0);
      }
      // A color neither symbol takes does not pay, and nothing is free.
      const none = playTable({ pools: ['', ''], hands: [[written('Twin Cat', 'Creature — Cat', cost, '', { pt: '1/1' })], []], battlefield: [[lens], []], libraries: [deck(), deck()] });
      expect(offered(none, 0, 'Twin Cat'), cost).toBe(false);
      none.sc.state.players[0]!.pool.push({ type: 'R', snow: false, source: null, restriction: null });
      expect(offered(none, 0, 'Twin Cat'), cost + ' with R').toBe(false);
    }
  });

  it('as many symbols come off as can, however many ways there are to take them: eight of eight, in either printed order (CR 118.7c)', () => {
    const wide = read('Wide Prism', 'Enchantment', '{G}', 'Spells you cast cost {W}{W}{W}{W}{U}{U}{U}{U} less to cast. This effect reduces only the amount of colored mana you pay.');
    for (const cost of ['{W/U}{W/U}{W/U}{W/U}{W/B}{W/B}{W/B}{W/B}', '{W/B}{W/B}{W/B}{W/B}{W/U}{W/U}{W/U}{W/U}', '{W/U}{W/B}{W/U}{W/B}{W/U}{W/B}{W/U}{W/B}']) {
      const t = playTable({ pools: ['', ''], hands: [[written('Wide Cat', 'Creature — Cat', cost, '', { pt: '1/1' })], []], battlefield: [[wide], []], libraries: [deck(), deck()] });
      expect(offered(t, 0, 'Wide Cat'), cost).toBe(true);
      expect(whyNot(t.sc.state, t.sc.lib, 0, t.sc.id('Wide Cat')), cost).toStrictEqual([]);
      t.cast(0, 'Wide Cat');
      expect(t.sc.find('Wide Cat').zone, cost).toBe('battlefield');
    }
    // One symbol more than the reduction takes is still to be paid.
    const nine = '{W/U}{W/U}{W/U}{W/U}{W/B}{W/B}{W/B}{W/B}{W/B}';
    const t = playTable({ pools: ['', ''], hands: [[written('Wide Cat', 'Creature — Cat', nine, '', { pt: '1/1' })], []], battlefield: [[wide], []], libraries: [deck(), deck()] });
    expect(offered(t, 0, 'Wide Cat')).toBe(false);
    t.sc.state.players[0]!.pool.push({ type: 'B', snow: false, source: null, restriction: null });
    expect(offered(t, 0, 'Wide Cat')).toBe(true);
  });

  it('the outcome taken is one that can be paid with the life the spell costs besides: {U/R} for {R}, not {W/P} for life already owed (CR 119.4, 601.2f)', () => {
    const toll = read('Test Toll', 'Enchantment', '{B}', 'Spells you cast cost an additional 3 life to cast.');
    for (const cost of ['{W/U}{W/P}{U/R}', '{U/R}{W/P}{W/U}']) {
      const t = playTable({ pools: ['R', ''], hands: [[written('Odd Cat', 'Creature — Cat', cost, '', { pt: '1/1' })], []], battlefield: [[prism, toll], []], libraries: [deck(), deck()] });
      // 3 life to the Toll leaves 1: no 2 life for {W/P}, but the red mana pays {U/R}.
      t.sc.state.players[0]!.life = 4;
      expect(offered(t, 0, 'Odd Cat'), cost).toBe(true);
      t.cast(0, 'Odd Cat');
      expect(t.sc.find('Odd Cat').zone, cost).toBe('battlefield');
      expect(t.life(0), cost).toBe(1);
      expect(t.sc.state.players[0]!.pool, cost).toHaveLength(0);
    }
  });

  it('a color that fits no symbol takes nothing off: {W}{U} less leaves {B/R} of {W/B}{B/R}', () => {
    const t = playTable({ pools: ['', ''], hands: [[written('Odd Cat', 'Creature — Cat', '{W/B}{B/R}', '', { pt: '1/1' })], []], battlefield: [[prism], []], libraries: [deck(), deck()] });
    expect(offered(t, 0, 'Odd Cat')).toBe(false);
    t.sc.state.players[0]!.pool.push({ type: 'R', snow: false, source: null, restriction: null });
    expect(offered(t, 0, 'Odd Cat')).toBe(true);
  });
});

describe('"Spells you cast cost an additional 3 life to cast." (CR 118.8, 601.2f, 119.4)', () => {
  const toll = read('Test Toll', 'Enchantment', '{B}', 'Spells you cast cost an additional 3 life to cast.');

  it('a spell is offered only to a player who has the life for it', () => {
    const t = playTable({ hands: [[bolt('My Bolt')], [bolt('Their Bolt')]], battlefield: [[toll], []], libraries: [deck(), deck()] });
    t.sc.state.players[0]!.life = 2;
    expect(offered(t, 0, 'My Bolt')).toBe(false);
    t.sc.state.players[0]!.life = 3;
    expect(offered(t, 0, 'My Bolt')).toBe(true);
    t.sc.state.players[0]!.life = 5;
    t.cast(0, 'My Bolt', aimAt([1]));
    expect([t.life(0), t.life(1)]).toStrictEqual([2, 39]);
  });

  it('the reason said for a spell that cannot be cast is the life, not the mana that is there (CR 119.4)', () => {
    const t = playTable({ hands: [[bolt('My Bolt')], [bolt('Their Bolt')]], battlefield: [[toll], []], libraries: [deck(), deck()] });
    t.sc.state.players[0]!.life = 2;
    expect(whyNot(t.sc.state, t.sc.lib, 0, t.sc.id('My Bolt'))).toStrictEqual(['Not enough life: it costs 3 life and you have 2.']);
    // With neither the life nor the mana, both are said.
    t.sc.state.players[0]!.pool = [];
    expect(whyNot(t.sc.state, t.sc.lib, 0, t.sc.id('My Bolt'))).toStrictEqual(['Not enough life: it costs 3 life and you have 2.', 'Not enough mana: it costs 1 and you cannot make that much now.']);
    t.sc.state.players[0]!.life = 3;
    expect(whyNot(t.sc.state, t.sc.lib, 0, t.sc.id('My Bolt'))).toStrictEqual(['Not enough mana: it costs 1 and you cannot make that much now.']);
  });

  it('the back face of a modal double-faced card is offered by the same count (CR 712.8b, 601.2f)', () => {
    const front = written('Test Rite', 'Sorcery', '{1}{R}', 'Draw a card.', { back: written('Test Hound', 'Creature — Dog', '{R}', '', { pt: '2/1' }) });
    // The layout word of the Cockatrice card database for a modal double-faced card.
    const rite: CardSpec = { ...front, card: { ...front.card, layout: 'modal_dfc' }, back: { ...front.back!, card: { ...front.back!.card, layout: 'modal_dfc' } } };
    const t = playTable({ hands: [[rite], []], battlefield: [[toll], []], libraries: [deck(), deck()] });
    const faces = (): string[] => legalActions(t.sc.state, t.sc.lib, 0).flatMap((h) => (h.action.t === 'cast' && h.action.obj === t.sc.id('Test Rite') ? [h.action.face] : []));
    t.sc.state.players[0]!.life = 2;
    expect(faces()).toStrictEqual([]);
    t.sc.state.players[0]!.life = 3;
    expect(faces()).toStrictEqual(['front', 'back']);
  });
});
