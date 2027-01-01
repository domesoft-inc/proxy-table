// Replacement effects in general (CR 614, 616), read from invented card text and played through
// engine.apply: "instead" of a zone change, token and counter doubling, damage, life, cards drawn,
// scry, and the order of two effects on one event, which the affected player chooses (CR 616.1).
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import type { GameEvent } from './events.js';
import { isAutomatic } from './effects.js';
import type { Prompt } from './prompts.js';
import { aimAt, both, fight, playTable, written, type Chooser, readCard, countersOf } from './testing/play.js';
import { basic, placed, type CardSpec } from './testing/scenario.js';
import { compileText } from './text/compile.js';
import { explainAbility } from './text/explain.js';
import { withoutSpans } from './text/testing.js';

const kinds = (events: readonly GameEvent[], k: string) => events.filter((ev) => ev.e.k === k).map((ev) => ev.e);
/** An invented card every line of which the reader understands and the engine carries out itself. */
const plain = (name: string, pt: string, type = 'Creature — Soldier') => written(name, type, '{1}', '', { pt });
const payPlan: Chooser = (prompt) => (prompt.body.k === 'pay' ? { k: 'pay', plan: prompt.body.plan } : undefined);
const isOrder = (p: Prompt): boolean => p.body.k === 'replacement';
/** Answers the question about the order with the option that has these words. */
const first = (words: RegExp): Chooser => (prompt) => {
  if (prompt.body.k !== 'replacement') return undefined;
  const k = prompt.body.options.findIndex((x) => words.test(x));
  if (k < 0) throw new Error('no such option: ' + prompt.body.options.join(' | '));
  return { k: 'replacement', choice: k };
};
const all = (...cs: Chooser[]): Chooser => (p, t) => { for (const c of cs) { const a = c(p, t); if (a) return a; } return undefined; };
type T = ReturnType<typeof playTable>;
const orders = (t: T): Prompt[] => t.asked.filter(isOrder);
const onField = (t: T, name: string): number => t.sc.all(name, { zone: 'battlefield' }).length;
const zoneOf = (t: T, name: string): string => t.sc.find(name).zone;

const bolt = (n = 3, name = 'Test Bolt') => readCard(name, 'Instant', '{R}', name + ' deals ' + n + ' damage to any target.');

/** Across the table: something that makes something of each ..., so that more of them is not plainly better and the order is asked for (ruling 9b, plainlyBetter.ts). */
const envy = (event: string) => readCard('Test Envy', 'Enchantment', '{W}', event + ', you draw a card.');
const MORE_COUNTERS = 'Whenever one or more +1/+1 counters are put on a creature';
const MORE_LIFE = 'Whenever an opponent gains life';
const MORE_TOKENS = 'Whenever an opponent creates a token';
const spare = (): CardSpec[] => Array.from({ length: 9 }, (_x, i) => basic('Forest', 'Deep Wood ' + i));

describe('"instead" of dying (CR 614.1a, 614.6)', () => {
  const mourner = () => readCard('Test Mourner', 'Creature — Soldier', '{1}', 'When Test Mourner dies, you gain 5 life.', '2/2');
  const reaper = () => readCard('Test Reaper', 'Enchantment', '{B}', 'If a creature an opponent controls would die, exile it instead.');
  const warden = () => readCard('Test Warden', 'Enchantment', '{W}', 'Once each turn, if a creature you control would die, instead return it to the battlefield tapped.');

  it('"if a creature an opponent controls would die, exile it instead": it never is in a graveyard, so it did not die', () => {
    const t = playTable({ hands: [[bolt()], []], battlefield: [[reaper(), plain('My Guard', '2/2')], [mourner()]] });
    t.cast(0, 'Test Bolt', both(payPlan, aimAt(['Test Mourner'])));
    expect(zoneOf(t, 'Test Mourner')).toBe('exile');
    expect(t.life(1)).toBe(40);
    expect(orders(t)).toStrictEqual([]);
  });

  it('the description says whose creature: its controller\'s own is not exiled', () => {
    const t = playTable({ hands: [[bolt()], []], battlefield: [[reaper(), plain('My Guard', '2/2')], []] });
    t.cast(0, 'Test Bolt', both(payPlan, aimAt(['My Guard'])));
    expect(zoneOf(t, 'My Guard')).toBe('graveyard');
  });

  it('"instead return it to the battlefield tapped": a new object, tapped and undamaged, and no "dies" trigger (CR 614.6, 400.7)', () => {
    const t = playTable({ hands: [[bolt()], []], battlefield: [[warden(), mourner()], []] });
    const before = t.sc.id('Test Mourner');
    t.cast(0, 'Test Bolt', both(payPlan, aimAt(['Test Mourner'])));
    const back = t.sc.find('Test Mourner');
    expect([back.zone, back.status.tapped, back.damage]).toStrictEqual(['battlefield', true, 0]);
    expect(back.id).not.toBe(before);
    expect(t.life(0)).toBe(40);
  });

  it('coming back is entering (CR 400.7): its "enters" ability triggers, and the log says there was no death', () => {
    const medic = readCard('Test Medic', 'Creature — Soldier', '{W}', 'When Test Medic enters, you gain 2 life.', '1/1');
    const t = playTable({ hands: [[bolt()], []], battlefield: [[warden(), medic], []] });
    const events = t.cast(0, 'Test Bolt', both(payPlan, aimAt(['Test Medic'])));
    expect(t.life(0)).toBe(42);
    expect((kinds(events, 'note') as { text: string }[]).map((n) => n.text)).toContain('Test Medic returned to the battlefield instead of dying.');
    expect(t.sc.state.zones.graveyard[0]?.map((id) => t.names([id])[0])).toStrictEqual(['Test Bolt']);
  });

  it('"once each turn": the second death of the turn is a death, and the next turn it applies again', () => {
    const t = playTable({
      hands: [[bolt(3, 'First Bolt'), bolt(3, 'Second Bolt')], [bolt(3, 'Their Bolt')]],
      battlefield: [[warden(), mourner(), plain('My Guard', '2/2')], [basic('Mountain')]],
      libraries: [[basic('Forest', 'Spare One')], [basic('Forest', 'Spare Two')]],
    });
    t.cast(0, 'First Bolt', both(payPlan, aimAt(['My Guard'])));
    expect(zoneOf(t, 'My Guard')).toBe('battlefield');
    t.cast(0, 'Second Bolt', both(payPlan, aimAt(['Test Mourner'])));
    expect(zoneOf(t, 'Test Mourner')).toBe('graveyard');
    expect(t.life(0)).toBe(45);
    t.d.run((s) => s.turn.active === 1 && s.turn.step === 'main1' && !s.pending && s.turn.priority === 1);
    t.cast(1, 'Their Bolt', both(payPlan, aimAt(['My Guard'])));
    expect(zoneOf(t, 'My Guard')).toBe('battlefield');
  });

  it('"return it to the battlefield with a +1/+1 counter on it", for the creatures the description fits', () => {
    const shrine = readCard('Test Shrine', 'Enchantment', '{G}', 'If a legendary creature you control would die, instead return it to the battlefield with a +1/+1 counter on it.');
    const hero = written('Test Hero', 'Legendary Creature — Soldier', '{1}', '', { pt: '2/2' });
    const t = playTable({ hands: [[bolt(3, 'First Bolt'), bolt(3, 'Second Bolt')], []], battlefield: [[shrine, hero, plain('My Guard', '2/2')], []] });
    t.cast(0, 'First Bolt', both(payPlan, aimAt(['Test Hero'])));
    expect([zoneOf(t, 'Test Hero'), countersOf(t, 'Test Hero'), t.sc.find('Test Hero').status.tapped]).toStrictEqual(['battlefield', 1, false]);
    t.cast(0, 'Second Bolt', both(payPlan, aimAt(['My Guard'])));
    expect(zoneOf(t, 'My Guard')).toBe('graveyard');
  });

  it('a spell\'s "If that creature would die this turn, exile it instead" lasts the turn and is about that creature only', () => {
    const pyre = readCard('Test Pyre', 'Instant', '{R}', 'Test Pyre deals 1 damage to target creature. If that creature would die this turn, exile it instead.');
    const t = playTable({
      hands: [[pyre, bolt(3, 'First Bolt'), bolt(3, 'Second Bolt')], []], battlefield: [[], [plain('Their Guard', '3/3'), plain('Their Scout', '1/3')]],
      libraries: [[basic('Forest', 'Spare One')], [basic('Forest', 'Spare Two')]],
    });
    t.cast(0, 'Test Pyre', both(payPlan, aimAt(['Their Guard'])));
    expect(t.sc.state.replacements).toHaveLength(1);
    t.cast(0, 'First Bolt', both(payPlan, aimAt(['Their Scout'])));
    expect(zoneOf(t, 'Their Scout')).toBe('graveyard');
    t.cast(0, 'Second Bolt', both(payPlan, aimAt(['Their Guard'])));
    expect(zoneOf(t, 'Their Guard')).toBe('exile');
    t.d.run((s) => s.turn.active === 1 && s.turn.step === 'main1' && !s.pending);
    expect(t.sc.state.replacements).toStrictEqual([]);
  });

  describe('two effects on one death: the controller of the creature says which applies first (CR 616.1)', () => {
    const table = () => playTable({ hands: [[bolt(3, 'First Bolt'), bolt(3, 'Second Bolt')], []], battlefield: [[warden(), mourner(), plain('My Guard', '2/2')], [reaper()]] });

    it('exile first: it is exiled, and then it no longer dies, so the other effect does not apply (CR 616.1e) and is not used up', () => {
      const t = table();
      t.cast(0, 'First Bolt', all(payPlan, aimAt(['Test Mourner']), first(/Test Reaper/)));
      expect(orders(t).map((p) => [p.seat, p.body.k === 'replacement' ? p.body.options.length : 0])).toStrictEqual([[0, 2]]);
      expect(zoneOf(t, 'Test Mourner')).toBe('exile');
      // The "once each turn" effect was not applied: it still is there for the next death, which asks again.
      t.cast(0, 'Second Bolt', all(payPlan, aimAt(['My Guard']), first(/Test Warden/)));
      expect(zoneOf(t, 'My Guard')).toBe('battlefield');
    });

    it('return first: it comes back tapped, and is not exiled', () => {
      const t = table();
      t.cast(0, 'First Bolt', all(payPlan, aimAt(['Test Mourner']), first(/Test Warden/)));
      expect(orders(t)).toHaveLength(1);
      expect([zoneOf(t, 'Test Mourner'), t.sc.find('Test Mourner').status.tapped]).toStrictEqual(['battlefield', true]);
      expect(t.sc.state.zones.exile).toStrictEqual([]);
      // Used for this turn: the next death has one effect only, and nobody is asked.
      t.cast(0, 'Second Bolt', all(payPlan, aimAt(['My Guard'])));
      expect(zoneOf(t, 'My Guard')).toBe('exile');
      expect(orders(t)).toHaveLength(1);
    });

    it('the engine never picks: while the question is open nothing has moved', () => {
      const t = table();
      t.d.act(0, { t: 'cast', obj: t.sc.id('First Bolt'), face: 'front' });
      for (let i = 0; i < 50 && !(t.sc.state.pending && t.sc.state.pending.prompts[0]?.body.k === 'replacement'); i++) {
        const p = t.sc.state.pending?.prompts[0];
        if (p) { const a = all(payPlan, aimAt(['Test Mourner']))(p, t) ?? p.default; t.d.act(p.seat, { t: 'answer', prompt: p.id, answer: a }); }
        else t.d.pass(t.sc.state.turn.priority ?? 0);
      }
      expect(t.sc.state.pending?.prompts[0]?.body.k).toBe('replacement');
      expect(zoneOf(t, 'Test Mourner')).toBe('battlefield');
      expect(t.sc.state.usedReplacements).toBeUndefined();
    });

    it('a self-replacement effect goes first without a question (CR 614.15, 616.1a)', () => {
      const t = table();
      const s = t.sc.state;
      s.replacements.push({
        id: 'rp-test', source: null, controller: 1, event: 'zoneChange', match: { to: ['graveyard'] }, apply: { k: 'moveInstead', to: 'hand' },
        optional: false, self: true, repeatable: false, duration: 'untilEOT', createdTurn: s.turn.number, objs: [t.sc.id('Test Mourner')],
      });
      t.cast(0, 'First Bolt', all(payPlan, aimAt(['Test Mourner'])));
      expect(orders(t)).toStrictEqual([]);
      expect(zoneOf(t, 'Test Mourner')).toBe('hand');
    });
  });
});

describe('tokens (CR 111.1, 614.1a)', () => {
  const banner = () => readCard('Test Banner', 'Enchantment', '{W}', 'If one or more tokens would be created under your control, twice that many of those tokens are created instead.');
  const drill = () => readCard('Test Drill', 'Enchantment', '{W}', 'If one or more creature tokens would be created under your control, twice that many of those tokens are created instead.');
  const captain = () => readCard('Test Captain', 'Enchantment', '{W}', 'If one or more tokens would be created under your control, those tokens plus an additional 1/1 white Soldier creature token are created instead.');
  const muster = () => readCard('Test Muster', 'Sorcery', '{G}', 'Create two 2/2 green Bear creature tokens.');
  const hoard = () => readCard('Test Hoard', 'Sorcery', '{R}', 'Create a Treasure token.');

  it('"twice that many of those tokens"', () => {
    const t = playTable({ hands: [[muster()], []], battlefield: [[banner()], []] });
    t.cast(0, 'Test Muster', payPlan);
    expect(onField(t, 'Bear')).toBe(4);
    expect(orders(t)).toStrictEqual([]);
  });

  it('only under your control, and "creature tokens" leaves a Treasure alone', () => {
    const t = playTable({ hands: [[hoard()], [muster()]], battlefield: [[drill()], [basic('Forest')]], libraries: [[basic('Forest', 'Spare One')], [basic('Forest', 'Spare Two')]] });
    t.cast(0, 'Test Hoard', payPlan);
    expect(onField(t, 'Treasure')).toBe(1);
    t.d.run((s) => s.turn.active === 1 && s.turn.step === 'main1' && !s.pending && s.turn.priority === 1);
    t.cast(1, 'Test Muster', payPlan);
    expect(onField(t, 'Bear')).toBe(2);
  });

  it('"those tokens plus an additional 1/1 white Soldier creature token"', () => {
    const t = playTable({ hands: [[hoard()], []], battlefield: [[captain()], []] });
    t.cast(0, 'Test Hoard', payPlan);
    expect([onField(t, 'Treasure'), onField(t, 'Soldier')]).toStrictEqual([1, 1]);
    const made = t.sc.find('Soldier');
    expect(chars(t.sc.state, t.sc.lib, made.id)).toMatchObject({ power: 1, toughness: 1, colors: ['W'], types: ['creature'] });
  });

  describe('doubling and "plus an additional": the player creating them says which applies first (CR 616.1)', () => {
    const table = () => playTable({ hands: [[muster()], []], battlefield: [[banner(), captain()], [envy(MORE_TOKENS)]], libraries: [spare(), spare()] });

    it('doubling first: four Bears and one Soldier', () => {
      const t = table();
      t.cast(0, 'Test Muster', all(payPlan, first(/Test Banner/)));
      expect(orders(t).map((p) => p.seat)).toStrictEqual([0]);
      expect([onField(t, 'Bear'), onField(t, 'Soldier')]).toStrictEqual([4, 1]);
    });

    it('the additional token first: it is doubled too (CR 616.1e), four Bears and two Soldiers', () => {
      const t = table();
      t.cast(0, 'Test Muster', all(payPlan, first(/Test Captain/)));
      expect(orders(t)).toHaveLength(1);
      expect([onField(t, 'Bear'), onField(t, 'Soldier')]).toStrictEqual([4, 2]);
    });

    it('each effect applies once to the event (CR 614.5): the tokens the second adds are not doubled again by the first', () => {
      const t = playTable({ hands: [[muster()], []], battlefield: [[banner(), { ...banner(), card: { ...banner().card, name: 'Other Banner' } }], []] });
      t.cast(0, 'Test Muster', all(payPlan, first(/Other Banner/)));
      expect(onField(t, 'Bear')).toBe(8);
      // Two that both double give eight in any order: nobody is asked.
      expect(orders(t)).toHaveLength(0);
    });
  });
});

describe('counters (CR 122.6, 614.1a)', () => {
  const gardener = () => readCard('Test Gardener', 'Enchantment', '{G}', 'If one or more +1/+1 counters would be put on a creature you control, that many plus one +1/+1 counters are put on it instead.');
  const doubler = () => readCard('Test Doubler', 'Enchantment', '{G}', 'If one or more +1/+1 counters would be put on a creature you control, twice that many +1/+1 counters are put on it instead.');
  const growth = (name = 'Test Growth') => readCard(name, 'Instant', '{G}', 'Put two +1/+1 counters on target creature.');

  it('"that many plus one", on your creatures only', () => {
    const t = playTable({ hands: [[growth('First Growth'), growth('Second Growth')], []], battlefield: [[gardener(), plain('My Guard', '2/2')], [plain('Their Guard', '2/2')]] });
    t.cast(0, 'First Growth', both(payPlan, aimAt(['My Guard'])));
    t.cast(0, 'Second Growth', both(payPlan, aimAt(['Their Guard'])));
    expect([countersOf(t, 'My Guard'), countersOf(t, 'Their Guard')]).toStrictEqual([3, 2]);
  });

  it('a permanent that enters with counters gets them the same way (CR 122.6a), and other kinds of counter are left alone', () => {
    const sprout = readCard('Test Sprout', 'Creature — Plant', '{G}', 'Test Sprout enters with two +1/+1 counters on it.', '0/0');
    const wither = readCard('Test Wither', 'Instant', '{B}', 'Put a -1/-1 counter on target creature.');
    const t = playTable({ hands: [[sprout, wither], []], battlefield: [[doubler(), plain('My Guard', '2/2')], []] });
    t.cast(0, 'Test Sprout', payPlan);
    expect(countersOf(t, 'Test Sprout')).toBe(4);
    t.cast(0, 'Test Wither', both(payPlan, aimAt(['My Guard'])));
    expect(countersOf(t, 'My Guard', '-1/-1')).toBe(1);
  });

  describe('doubling and "plus one": the controller of the creature says which applies first (CR 616.1)', () => {
    const table = () => playTable({ hands: [[], [growth()]], battlefield: [[gardener(), doubler(), plain('My Guard', '2/2')], [envy(MORE_COUNTERS)]], libraries: [spare(), spare()] });

    it('plus one first: (2 + 1) x 2 = 6', () => {
      const t = table();
      t.d.pass(0);
      t.cast(1, 'Test Growth', all(payPlan, aimAt(['My Guard']), first(/Test Gardener/)));
      // The spell is the opponent's; the creature's controller is asked.
      expect(orders(t).map((p) => p.seat)).toStrictEqual([0]);
      expect(countersOf(t, 'My Guard')).toBe(6);
    });

    it('doubling first: 2 x 2 + 1 = 5', () => {
      const t = table();
      t.d.pass(0);
      t.cast(1, 'Test Growth', all(payPlan, aimAt(['My Guard']), first(/Test Doubler/)));
      expect(countersOf(t, 'My Guard')).toBe(5);
    });
  });
});

describe('damage (CR 120, 614.1a)', () => {
  const forge = () => readCard('Test Forge', 'Enchantment', '{R}', 'If a source you control would deal damage to a permanent or player, it deals that much damage plus 1 to that permanent or player instead.');
  const fury = () => readCard('Test Fury', 'Enchantment', '{R}', 'If a source you control would deal damage to a permanent or player, it deals double that damage instead.');

  it('"that much damage plus 1", for your sources only', () => {
    const t = playTable({ hands: [[bolt(3, 'My Bolt')], [bolt(3, 'Their Bolt')]], battlefield: [[forge()], []] });
    t.cast(0, 'My Bolt', both(payPlan, aimAt([1])));
    expect(t.life(1)).toBe(36);
    t.d.pass(0);
    t.cast(1, 'Their Bolt', both(payPlan, aimAt([0])));
    expect(t.life(0)).toBe(37);
  });

  it('combat damage too, and "to a player" does not fit damage to a creature', () => {
    const horn = readCard('Test Horn', 'Enchantment', '{R}', 'If a creature you control would deal combat damage to a player, it deals that much damage plus 2 instead.');
    const t = playTable({ battlefield: [[horn, plain('Red Raider', '2/2'), plain('Blue Raider', '2/2')], [plain('Their Wall', '0/5')]] });
    fight(t, [['Red Raider', 1], ['Blue Raider', 1]], [['Their Wall', 'Blue Raider']]);
    expect(t.life(1)).toBe(36);
    expect(t.sc.find('Their Wall').damage).toBe(2);
  });

  describe('"plus 1" and "double": the player the damage would be dealt to says which applies first (CR 616.1)', () => {
    const table = () => playTable({ hands: [[bolt()], []], battlefield: [[forge(), fury()], []] });

    it('plus 1 first: (3 + 1) x 2 = 8', () => {
      const t = table();
      t.cast(0, 'Test Bolt', all(payPlan, aimAt([1]), first(/Test Forge/)));
      expect(orders(t).map((p) => p.seat)).toStrictEqual([1]);
      expect(t.life(1)).toBe(32);
    });

    it('double first: 3 x 2 + 1 = 7', () => {
      const t = table();
      t.cast(0, 'Test Bolt', all(payPlan, aimAt([1]), first(/Test Fury/)));
      expect(t.life(1)).toBe(33);
    });

    it('in combat the defending player is asked the same way', () => {
      const t = playTable({ battlefield: [[forge(), fury(), plain('Red Raider', '2/2')], []] });
      fight(t, [['Red Raider', 1]], [], first(/Test Fury/));
      expect(orders(t).map((p) => p.seat)).toStrictEqual([1]);
      expect(t.life(1)).toBe(35);
    });
  });

  describe('a change beside prevention of part of the damage (CR 616.1)', () => {
    const ward = () => readCard('Test Ward', 'Instant', '{W}', 'Prevent the next 2 damage that would be dealt to target creature this turn.');
    const table = () => playTable({ hands: [[bolt()], [ward()]], battlefield: [[fury()], [plain('Their Guard', '9/9')]] });
    const shielded = (t: T): void => { t.d.pass(0); t.cast(1, 'Test Ward', both(payPlan, aimAt(['Their Guard']))); };

    it('prevention first: (3 - 2) x 2 = 2', () => {
      const t = table();
      shielded(t);
      t.cast(1 - 1, 'Test Bolt', all(payPlan, aimAt(['Their Guard']), first(/prevention/)));
      expect(orders(t).map((p) => p.seat)).toStrictEqual([1]);
      expect(t.sc.find('Their Guard').damage).toBe(2);
    });

    it('doubling first: 3 x 2 - 2 = 4', () => {
      const t = table();
      shielded(t);
      t.cast(0, 'Test Bolt', all(payPlan, aimAt(['Their Guard']), first(/Test Fury/)));
      expect(t.sc.find('Their Guard').damage).toBe(4);
    });
  });

  it('an effect a spell makes for a while: "until your next upkeep ..." ends then', () => {
    const tempo = readCard('Test Tempo', 'Sorcery', '{R}', 'Until your next upkeep, if a source you control would deal damage to a permanent or player, it deals that much damage plus 1 to that permanent or player instead.');
    const t = playTable({
      hands: [[tempo, bolt(3, 'First Bolt'), bolt(3, 'Second Bolt')], []], battlefield: [[basic('Mountain')], []],
      libraries: [[basic('Forest', 'Spare One'), basic('Forest', 'Spare Three')], [basic('Forest', 'Spare Two')]],
    });
    t.cast(0, 'Test Tempo', payPlan);
    t.cast(0, 'First Bolt', both(payPlan, aimAt([1])));
    expect(t.life(1)).toBe(36);
    t.d.run((s) => s.turn.active === 0 && s.turn.number > 3 && s.turn.step === 'main1' && !s.pending && s.turn.priority === 0);
    expect(t.sc.state.replacements).toStrictEqual([]);
    t.cast(0, 'Second Bolt', both(payPlan, aimAt([1])));
    expect(t.life(1)).toBe(33);
  });

  it('"If that creature would deal combat damage to a player this turn, it deals that much damage plus 2 instead": that creature only', () => {
    const charge = readCard('Test Charge', 'Sorcery', '{R}', 'Target creature you control gets +2/+2 and gains trample until end of turn.\nIf that creature would deal combat damage to a player this turn, it deals that much damage plus 2 instead.');
    const t = playTable({ hands: [[charge], []], battlefield: [[plain('Red Raider', '2/2'), plain('Blue Raider', '2/2')], []] });
    t.cast(0, 'Test Charge', both(payPlan, aimAt(['Red Raider'])));
    fight(t, [['Red Raider', 1], ['Blue Raider', 1]]);
    // 2 + 2 from the pump, plus 2; the other creature deals its 2.
    expect(t.life(1)).toBe(40 - 6 - 2);
  });
});

describe('life and cards (CR 119.9, 121.6, 614.11)', () => {
  const chalice = () => readCard('Test Chalice', 'Enchantment', '{W}', 'If you would gain life, you gain that much life plus 1 instead.');
  const font = () => readCard('Test Font', 'Enchantment', '{W}', 'If you would gain life, you gain twice that much life instead.');
  const salve = () => readCard('Test Salve', 'Instant', '{W}', 'You gain 3 life.');

  it('"that much life plus 1", for the life of a spell and of lifelink', () => {
    const healer = readCard('Test Healer', 'Creature — Cleric', '{W}', 'Lifelink', '2/2');
    const t = playTable({ hands: [[salve()], []], battlefield: [[chalice(), healer], []] });
    t.cast(0, 'Test Salve', payPlan);
    expect(t.life(0)).toBe(44);
    fight(t, [['Test Healer', 1]]);
    expect([t.life(0), t.life(1)]).toStrictEqual([47, 38]);
  });

  it('two effects on one gain: the player gaining says which applies first, both ways (CR 616.1)', () => {
    const table = () => playTable({ hands: [[salve()], []], battlefield: [[chalice(), font()], [envy(MORE_LIFE)]], libraries: [spare(), spare()] });
    const a = table();
    a.cast(0, 'Test Salve', all(payPlan, first(/Test Chalice/)));
    expect(orders(a).map((p) => p.seat)).toStrictEqual([0]);
    expect(a.life(0)).toBe(48);
    const b = table();
    b.cast(0, 'Test Salve', all(payPlan, first(/Test Font/)));
    expect(b.life(0)).toBe(47);
  });

  it('lifelink with two effects on the gain asks too, before anything else happens', () => {
    const healer = readCard('Test Healer', 'Creature — Cleric', '{W}', 'Lifelink', '2/2');
    const t = playTable({ battlefield: [[chalice(), font(), healer], [envy(MORE_LIFE)]], libraries: [spare(), spare()] });
    fight(t, [['Test Healer', 1]], [], first(/Test Font/));
    expect(orders(t).map((p) => p.seat)).toStrictEqual([0]);
    expect(t.life(0)).toBe(45);
  });

  const study = () => readCard('Test Study', 'Enchantment', '{U}', 'If you would draw a card, draw two cards instead.');
  const spares = (n: number, tag: string) => Array.from({ length: n }, (_x, i) => basic('Island', tag + ' ' + i));
  const insight = () => readCard('Test Insight', 'Sorcery', '{U}', 'Draw two cards.');

  it('"draw two cards instead": each card drawn, and the cards it adds are not replaced again by it (CR 614.5)', () => {
    const t = playTable({ hands: [[insight()], []], battlefield: [[study()], []], libraries: [spares(10, 'Mine'), spares(3, 'Theirs')] });
    const events = t.cast(0, 'Test Insight', payPlan);
    expect(t.hand(0)).toHaveLength(4);
    expect((kinds(events, 'draw') as { n: number }[]).map((d) => d.n)).toStrictEqual([4]);
  });

  it('two such effects: each applies to what the other made (CR 616.1e), and as the order changes nothing it is not asked for', () => {
    const other = { ...study(), card: { ...study().card, name: 'Other Study' } };
    const peek = readCard('Test Peek', 'Sorcery', '{U}', 'Draw a card.');
    const t = playTable({ hands: [[peek], []], battlefield: [[study(), other], []], libraries: [spares(10, 'Mine'), spares(3, 'Theirs')] });
    t.cast(0, 'Test Peek', all(payPlan, first(/Other Study/)));
    expect(orders(t)).toStrictEqual([]);
    expect(t.hand(0)).toHaveLength(4);
  });
});

describe('scry replaced, and a trigger that triggers again', () => {
  it('"If enchanted creature\'s controller would scry, that player loses 2 life instead": that player does not scry', () => {
    const wound = readCard('Test Wound', 'Enchantment — Aura', '{B}', "Enchant creature\nEnchanted creature gets -3/-0.\nWhenever enchanted creature's controller would scry, that player instead loses 2 life.");
    const omen = (name: string) => readCard(name, 'Sorcery', '{U}', 'Scry 2.');
    const t = playTable({
      hands: [[omen('My Omen')], [omen('Their Omen')]], battlefield: [[placed(wound, { attachedTo: 'Their Guard' })], [plain('Their Guard', '4/4'), basic('Island')]],
      libraries: [[basic('Forest', 'Spare One'), basic('Forest', 'Spare Three')], [basic('Forest', 'Spare Two'), basic('Forest', 'Spare Four'), basic('Forest', 'Spare Five')]],
    });
    t.cast(0, 'My Omen', payPlan);
    expect(t.asked.filter((p) => p.title === 'scrying')).toHaveLength(1);
    expect(t.life(0)).toBe(40);
    t.d.run((s) => s.turn.active === 1 && s.turn.step === 'main1' && !s.pending && s.turn.priority === 1);
    t.cast(1, 'Their Omen', payPlan);
    expect(t.asked.filter((p) => p.title === 'scrying')).toHaveLength(1);
    expect(t.life(1)).toBe(38);
  });

  it('"If a triggered ability of a Soldier you control triggers, that ability triggers an additional time" (CR 603.2d)', () => {
    const drum = readCard('Test Drum', 'Enchantment', '{R}', 'If a triggered ability of a Soldier you control triggers, that ability triggers an additional time.');
    const medic = (name: string, type: string) => readCard(name, type, '{W}', 'When ' + name + ' enters, you gain 2 life.', '1/1');
    const t = playTable({
      hands: [[medic('Test Medic', 'Creature — Soldier'), medic('Test Nurse', 'Creature — Cleric')], [medic('Their Medic', 'Creature — Soldier')]], battlefield: [[drum], [basic('Plains')]],
      libraries: [[basic('Forest', 'Spare One')], [basic('Forest', 'Spare Two')]],
    });
    t.cast(0, 'Test Medic', payPlan);
    expect(t.life(0)).toBe(44);
    t.cast(0, 'Test Nurse', payPlan);
    expect(t.life(0)).toBe(46);
    t.d.run((s) => s.turn.active === 1 && s.turn.step === 'main1' && !s.pending && s.turn.priority === 1);
    t.cast(1, 'Their Medic', payPlan);
    expect(t.life(1)).toBe(42);
  });
});

describe('the questions follow the stage rule, and the rarer places counters are put', () => {
  const gardener = () => readCard('Test Gardener', 'Enchantment', '{G}', 'If one or more +1/+1 counters would be put on a creature you control, that many plus one +1/+1 counters are put on it instead.');
  const doubler = () => readCard('Test Doubler', 'Enchantment', '{G}', 'If one or more +1/+1 counters would be put on a creature you control, twice that many +1/+1 counters are put on it instead.');
  /** Carries the game on until a question about the order is open. */
  const untilOrder = (t: T, choose: Chooser): void => {
    for (let i = 0; i < 80 && !(t.sc.state.pending && t.sc.state.pending.prompts[0]?.body.k === 'replacement'); i++) {
      const p = t.sc.state.pending?.prompts[0];
      if (p) t.d.act(p.seat, { t: 'answer', prompt: p.id, answer: choose(p, t) ?? p.default });
      else t.d.pass(t.sc.state.turn.priority ?? 0);
    }
    expect(t.sc.state.pending?.prompts[0]?.body.k).toBe('replacement');
  };

  it('a question about a death that is asked again (a fix) is the same question, and its answer still decides', () => {
    const reaper = readCard('Test Reaper', 'Enchantment', '{B}', 'If a creature an opponent controls would die, exile it instead.');
    const warden = readCard('Test Warden', 'Enchantment', '{W}', 'Once each turn, if a creature you control would die, instead return it to the battlefield tapped.');
    const t = playTable({ hands: [[bolt()], []], battlefield: [[warden, plain('My Guard', '2/2')], [reaper]] });
    t.d.act(0, { t: 'cast', obj: t.sc.id('Test Bolt'), face: 'front' });
    untilOrder(t, all(payPlan, aimAt(['My Guard'])));
    const before = t.sc.state.pending?.prompts[0]?.body;
    t.d.act(1, { t: 'fix', op: { op: 'reaskPrompt' } });
    expect(t.sc.state.pending?.prompts[0]?.body).toStrictEqual(before);
    t.settle(first(/Test Reaper/));
    expect(zoneOf(t, 'My Guard')).toBe('exile');
  });

  it('a question about counters asked again is the same question', () => {
    const growth = readCard('Test Growth', 'Instant', '{G}', 'Put two +1/+1 counters on target creature.');
    const t = playTable({ hands: [[growth], []], battlefield: [[gardener(), doubler(), plain('My Guard', '2/2')], [envy(MORE_COUNTERS)]], libraries: [spare(), spare()] });
    t.d.act(0, { t: 'cast', obj: t.sc.id('Test Growth'), face: 'front' });
    untilOrder(t, all(payPlan, aimAt(['My Guard'])));
    expect(countersOf(t, 'My Guard')).toBe(0);
    const before = t.sc.state.pending?.prompts[0]?.body;
    t.d.act(1, { t: 'fix', op: { op: 'reaskPrompt' } });
    expect(t.sc.state.pending?.prompts[0]?.body).toStrictEqual(before);
    t.settle(first(/Test Doubler/));
    expect(countersOf(t, 'My Guard')).toBe(5);
  });

  it('a permanent entering with counters under two such effects: it is there with its own counters, its controller is asked at once, and the rest follows', () => {
    const sprout = readCard('Test Sprout', 'Creature — Plant', '{G}', 'Test Sprout enters with two +1/+1 counters on it.', '0/0');
    const t = playTable({ hands: [[sprout], []], battlefield: [[gardener(), doubler()], [envy(MORE_COUNTERS)]], libraries: [spare(), spare()] });
    t.cast(0, 'Test Sprout', all(payPlan, first(/Test Gardener/)));
    expect(orders(t).map((p) => p.seat)).toStrictEqual([0]);
    expect([zoneOf(t, 'Test Sprout'), countersOf(t, 'Test Sprout')]).toStrictEqual(['battlefield', 6]);
  });

  it('proliferate puts one more counter, which such an effect changes too (CR 701.34a)', () => {
    const spread = readCard('Test Spread', 'Sorcery', '{U}', 'Proliferate.');
    const t = playTable({ hands: [[spread], []], battlefield: [[gardener(), placed(plain('My Guard', '2/2'), { counters: { '+1/+1': 1 } })], []] });
    t.cast(0, 'Test Spread', all(payPlan, (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: [...p.body.from] } : undefined)));
    expect(countersOf(t, 'My Guard')).toBe(3);
  });
});

describe('a line under an anchor word is not an ability that simply applies (text/anchors.ts, text/enterChoice.ts)', () => {
  it('"Dusk — If one or more tokens would be created ..." on a card that says "choose Dawn or Dusk": applied only while Dusk is the word chosen (CR 614.12b)', () => {
    const vigil = written('Test Vigil', 'Enchantment', '{W}',
      'As Test Vigil enters, choose Dawn or Dusk.\nDawn — Whenever a creature you control dies, you gain 1 life.\nDusk — If one or more tokens would be created under your control, twice that many of those tokens are created instead.');
    const lines = vigil.extra.slice(-2);
    expect(lines.map((a) => [a.kind, a.conf, isAutomatic(a), a.onlyIfWord])).toStrictEqual([['triggered', 'understood', true, 'Dawn'], ['replacement', 'understood', true, 'Dusk']]);
    const muster = readCard('Test Muster', 'Sorcery', '{G}', 'Create two 2/2 green Bear creature tokens.');
    const again = { ...muster, card: { ...muster.card, name: 'Test Muster Again' } };
    // Put there with no word chosen: neither line is an ability of the permanent.
    const t = playTable({ hands: [[muster, again], []], battlefield: [[vigil], []] });
    t.cast(0, 'Test Muster', payPlan);
    expect(onField(t, 'Bear')).toBe(2);
    t.d.act(0, { t: 'fix', op: { op: 'choice', obj: t.sc.id('Test Vigil'), chosen: { word: 'Dusk' } } });
    t.cast(0, 'Test Muster Again', payPlan);
    expect(onField(t, 'Bear')).toBe(2 + 4);
  });

  it('a word the card offers with no line of its own cannot be followed: the line under the other word stays partial', () => {
    const vigil = written('Test Vigil', 'Enchantment', '{W}',
      'As Test Vigil enters, choose Dawn or Dusk.\nDusk — If one or more tokens would be created under your control, twice that many of those tokens are created instead.');
    expect(vigil.extra.slice(-1).map((a) => [a.kind, a.conf, isAutomatic(a)])).toStrictEqual([['replacement', 'partial', false]]);
    const muster = readCard('Test Muster', 'Sorcery', '{G}', 'Create two 2/2 green Bear creature tokens.');
    const t = playTable({ hands: [[muster], []], battlefield: [[vigil], []] });
    t.cast(0, 'Test Muster', payPlan);
    expect(onField(t, 'Bear')).toBe(2);
  });

  it('an ability word that is no choice of the card is still only a label', () => {
    const rally = written('Test Rally', 'Enchantment', '{W}', 'Muster — If one or more tokens would be created under your control, twice that many of those tokens are created instead.');
    expect(rally.extra.map((a) => [a.conf, isAutomatic(a)])).toStrictEqual([['understood', true]]);
  });
});

describe('what the reader takes and what it leaves (grammar/replacement.ts)', () => {
  const READ: [string, boolean][] = [
    ['If ~ would die, exile it instead.', false],
    ['If another creature you control would die, exile it instead.', false],
    ['Once each turn, if a creature you control would die, instead return it to the battlefield tapped.', false],
    ['If a legendary creature you control would die, instead return it to the battlefield with a +1/+1 counter on it.', false],
    ['If one or more tokens would be created under your control, twice that many of those tokens are created instead.', false],
    ['If an effect would create one or more creature tokens under your control, it creates twice that many of those tokens instead.', false],
    ['If one or more tokens would be created under your control, those tokens plus an additional 1/1 white Soldier creature token are created instead.', false],
    ['If one or more tokens would be created under your control, create those tokens plus an additional Treasure token instead.', false],
    ['If one or more +1/+1 counters would be put on ~, twice that many +1/+1 counters are put on it instead.', false],
    ['If a red source you control would deal damage to a permanent or player, it deals that much damage plus 1 to that permanent or player instead.', false],
    ['If ~ would deal combat damage to a player, it deals double that damage to that player instead.', false],
    ['If a source would deal noncombat damage to you, it deals that much damage plus 2 instead.', false],
    ['If you would gain life, you gain twice that much life instead.', false],
    ['If you would draw a card, draw three cards instead.', false],
    ['If you would scry, you lose 2 life instead.', false],
    ['If a triggered ability of another creature you control triggers, that ability triggers an additional time.', false],
    ['If target creature would die this turn, exile it instead.', true],
    ['If a source you control would deal damage to a permanent or player this turn, it deals double that damage instead.', true],
    ['Until end of turn, if another red source you control would deal damage to a player, it deals that much damage plus 1 instead.', true],
  ];
  it.each(READ)('%s', (text, isSpell) => {
    const abs = compileText(text, { isSpell });
    expect(abs.map((a) => [a.conf, isAutomatic(a)]), text).toStrictEqual([['understood', true]]);
    // The round trip: what it says in words reads back as the same ability.
    const again = compileText(explainAbility(abs[0] as (typeof abs)[number]), { isSpell });
    expect(withoutSpans(again), explainAbility(abs[0] as (typeof abs)[number])).toStrictEqual(withoutSpans(abs));
  });

  const LEFT: [string, boolean][] = [
    // A replacement that targets, or that someone may decline: nobody would be asked (CR 115.1).
    ['If you would draw a card, you may instead untap target permanent.', false],
    ['If a creature you control would die, you may exile it instead.', false],
    // Counters of any kind: they are put in places this package does not watch (loyalty, lore, -1/-1).
    ['If one or more counters would be put on a permanent you control, twice that many counters are put on it instead.', false],
    // Two kinds in one line do not make a pair.
    ['If one or more +1/+1 counters would be put on a creature you control, twice that many charge counters are put on it instead.', false],
    // Other destinations, and what the sentence does not finish.
    ['If a creature you control would die, return it to your opponent\'s hand instead.', false],
    ['If a creature you control would die, instead return it to the battlefield transformed.', false],
    ['If you would draw a card, draw a card instead.', false],
    ['If you would gain life, you gain that much life plus X instead.', false],
    ['If one or more creatures would die this turn, exile them instead.', true],
  ];
  it.each(LEFT)('not automatic: %s', (text, isSpell) => {
    const abs = compileText(text, { isSpell });
    expect(abs.some((a) => isAutomatic(a)), JSON.stringify(abs.map((a) => a.kind))).toBe(false);
  });
});
