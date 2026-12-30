// Prevention shields that are used up (CR 615.7), read from invented card text and played
// through engine.apply: how much they stop, what leaves them alone (CR 615.12), who decides when
// there is something to decide (CR 615.7, 616.1) and the trigger that waits on one (CR 615.13).
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import type { GameEvent } from './events.js';
import type { Prompt } from './prompts.js';
import { aimAt, both, fight, playTable, written, type Chooser, readCard } from './testing/play.js';
import { basic } from './testing/scenario.js';

const kinds = (events: readonly GameEvent[], k: string) => events.filter((ev) => ev.e.k === k).map((ev) => ev.e);
const plain = (name: string, pt: string, text = '') => written(name, 'Creature — Soldier', '{1}', text, { pt });
const payPlan: Chooser = (prompt) => (prompt.body.k === 'pay' ? { k: 'pay', plan: prompt.body.plan } : undefined);
const shieldsLeft = (t: ReturnType<typeof playTable>): number[] => (t.sc.state.shields ?? []).filter((s) => s.left !== undefined).map((s) => s.left as number);
const isShieldPrompt = (p: Prompt): boolean => p.title === 'choosing which damage to prevent';
/** Picks the option of a shield prompt whose text has these words. */
const choose = (words: RegExp): Chooser => (prompt) => {
  if (!isShieldPrompt(prompt) || prompt.body.k !== 'modes') return undefined;
  const k = prompt.body.texts.findIndex((x) => words.test(x));
  if (k < 0) throw new Error('no such option: ' + prompt.body.texts.join(' | '));
  return { k: 'modes', modes: [k] };
};

const ward = () => readCard('Test Ward', 'Instant', '{W}', 'Prevent the next 3 damage that would be dealt to target creature this turn.');
const bolt = (n: number, name = 'Test Bolt') => readCard(name, 'Instant', '{R}', name + ' deals ' + n + ' damage to any target.');

describe('a shield is used up (CR 615.7)', () => {
  it('it stops that much and no more, over as many events as it takes', () => {
    const t = playTable({ hands: [[ward(), bolt(2, 'Small Bolt'), bolt(4, 'Big Bolt')], []], battlefield: [[plain('Mine One', '5/5')], []] });
    t.cast(0, 'Test Ward', both(payPlan, aimAt(['Mine One'])));
    expect(shieldsLeft(t)).toStrictEqual([3]);
    const first = t.cast(0, 'Small Bolt', both(payPlan, aimAt(['Mine One'])));
    expect(t.sc.find('Mine One').damage).toBe(0);
    expect(shieldsLeft(t)).toStrictEqual([1]);
    expect(kinds(first, 'prevented')).toMatchObject([{ n: 2 }]);
    t.cast(0, 'Big Bolt', both(payPlan, aimAt(['Mine One'])));
    expect(t.sc.find('Mine One').damage).toBe(3);
    expect(shieldsLeft(t)).toStrictEqual([0]);
    // Nothing was to be decided on the way.
    expect(t.asked.filter(isShieldPrompt)).toStrictEqual([]);
  });

  it('"to any target": a player is shielded the same way', () => {
    const veil = readCard('Test Veil', 'Instant', '{W}', 'Prevent the next 3 damage that would be dealt to any target this turn.');
    const t = playTable({ hands: [[veil, bolt(5)], []] });
    t.cast(0, 'Test Veil', both(payPlan, aimAt([0])));
    t.cast(0, 'Test Bolt', both(payPlan, aimAt([0])));
    expect(t.life(0)).toBe(38);
  });

  it('damage that can\'t be prevented leaves the shield as it is (CR 615.12)', () => {
    const sure = readCard('Sure Bolt', 'Instant', '{R}', "Sure Bolt deals 2 damage to any target. This damage can't be prevented.");
    const t = playTable({ hands: [[ward(), sure], []], battlefield: [[plain('Mine One', '5/5')], []] });
    t.cast(0, 'Test Ward', both(payPlan, aimAt(['Mine One'])));
    t.cast(0, 'Sure Bolt', both(payPlan, aimAt(['Mine One'])));
    expect(t.sc.find('Mine One').damage).toBe(2);
    expect(shieldsLeft(t)).toStrictEqual([3]);
  });

  it('it is gone with the turn', () => {
    const t = playTable({ hands: [[ward()], [bolt(2)]], battlefield: [[plain('Mine One', '5/5')], [basic('Mountain')]], libraries: [[basic('Forest', 'Spare One')], [basic('Forest', 'Spare Two')]] });
    t.cast(0, 'Test Ward', both(payPlan, aimAt(['Mine One'])));
    t.d.run((s) => s.turn.active === 1 && s.turn.step === 'main1' && !s.pending && s.turn.priority === 1);
    expect(shieldsLeft(t)).toStrictEqual([3]);   // still in the list, of a turn that is over
    t.cast(1, 'Test Bolt', both(payPlan, aimAt(['Mine One'])));
    expect(t.sc.find('Mine One').damage).toBe(2);
  });
});

describe('"to you and/or permanents you control": one shield for the player and all they control', () => {
  const guard = () => readCard('Test Paladin', 'Creature — Knight', '{2}', '{W}{W}: Prevent the next 2 damage that would be dealt to you and/or permanents you control this turn.', '2/2');

  it('whatever is hit first uses it', () => {
    const t = playTable({ hands: [[bolt(1, 'First Bolt'), bolt(3, 'Second Bolt')], []], battlefield: [[guard(), plain('Mine One', '5/5')], []] });
    t.activate(0, 'Test Paladin', 0, payPlan);
    t.cast(0, 'First Bolt', both(payPlan, aimAt(['Mine One'])));
    expect(t.sc.find('Mine One').damage).toBe(0);
    t.cast(0, 'Second Bolt', both(payPlan, aimAt([0])));
    expect(t.life(0)).toBe(38);
    expect(shieldsLeft(t)).toStrictEqual([0]);
  });

  it('two attackers at once and a shield for one of them: the player who would be dealt the damage chooses (CR 615.7)', () => {
    const t = playTable({
      battlefield: [[plain('Red Raider', '2/2'), plain('Blue Raider', '2/2')], [guard()]],
    });
    // Seat 1 holds priority in seat 0's turn to raise the shield.
    t.d.pass(0);
    t.activate(1, 'Test Paladin', 0, payPlan);
    expect(shieldsLeft(t)).toStrictEqual([2]);
    const events = fight(t, [['Red Raider', 1], ['Blue Raider', 1]], [], choose(/Blue Raider/));
    const asked = t.asked.filter(isShieldPrompt);
    expect(asked.map((p) => p.seat)).toStrictEqual([1]);
    expect(asked[0]?.body.k === 'modes' ? asked[0].body.texts.length : 0).toBe(2);
    const dealt = kinds(events, 'damage') as { src: string; n: number }[];
    expect(dealt.map((d) => [t.names([d.src])[0], d.n])).toStrictEqual([['Red Raider', 2]]);
    expect(t.life(1)).toBe(38);
  });

  it('enough for everything at once: nothing is asked', () => {
    const t = playTable({ battlefield: [[plain('Red Raider', '1/1'), plain('Blue Raider', '1/1')], [guard()]] });
    t.d.pass(0);
    t.activate(1, 'Test Paladin', 0, payPlan);
    fight(t, [['Red Raider', 1], ['Blue Raider', 1]]);
    expect(t.asked.filter(isShieldPrompt)).toStrictEqual([]);
    expect(t.life(1)).toBe(40);
  });
});

describe('a shield beside another prevention effect (CR 616.1)', () => {
  it('the controller of the permanent says which applies first, and the shield is kept when the other stops it all', () => {
    const stone = readCard('Test Stoneskin', 'Creature — Golem', '{2}', 'Prevent all damage that would be dealt to Test Stoneskin.', '2/2');
    const keep = playTable({ hands: [[ward(), bolt(2)], []], battlefield: [[stone], []] });
    keep.cast(0, 'Test Ward', both(payPlan, aimAt(['Test Stoneskin'])));
    keep.cast(0, 'Test Bolt', both(payPlan, aimAt(['Test Stoneskin']), choose(/other prevention/)));
    expect(keep.asked.filter(isShieldPrompt).map((p) => p.seat)).toStrictEqual([0]);
    expect(keep.sc.find('Test Stoneskin').damage).toBe(0);
    expect(shieldsLeft(keep)).toStrictEqual([3]);

    const spend = playTable({ hands: [[ward(), bolt(2)], []], battlefield: [[readCard('Test Stoneskin', 'Creature — Golem', '{2}', 'Prevent all damage that would be dealt to Test Stoneskin.', '2/2')], []] });
    spend.cast(0, 'Test Ward', both(payPlan, aimAt(['Test Stoneskin'])));
    spend.cast(0, 'Test Bolt', both(payPlan, aimAt(['Test Stoneskin']), choose(/Use the shield/)));
    expect(spend.sc.find('Test Stoneskin').damage).toBe(0);
    expect(shieldsLeft(spend)).toStrictEqual([1]);
  });

  it('two shields on one creature: its controller says which is used', () => {
    const t = playTable({ hands: [[ward(), readCard('Test Ward Two', 'Instant', '{W}', 'Prevent the next 1 damage that would be dealt to target creature this turn.'), bolt(1)], []], battlefield: [[plain('Mine One', '5/5')], []] });
    t.cast(0, 'Test Ward', both(payPlan, aimAt(['Mine One'])));
    t.cast(0, 'Test Ward Two', both(payPlan, aimAt(['Mine One'])));
    t.cast(0, 'Test Bolt', both(payPlan, aimAt(['Mine One']), choose(/next 1 damage/)));
    expect(t.asked.filter(isShieldPrompt).length).toBe(1);
    expect(shieldsLeft(t)).toStrictEqual([3, 0]);
  });
});

describe('"When damage is prevented this way" (CR 615.13, 603.7)', () => {
  const warden = () => readCard('Test Warden', 'Creature — Giant', '{3}',
    'Whenever one or more creatures an opponent controls attack you, prevent the first 2 combat damage that would be dealt to you this turn. When damage is prevented this way, tap target attacking creature and put a stun counter on it.', '1/1');

  it('one ability: the shield is made as you are attacked, and its trigger waits for it to prevent something', () => {
    const card = warden();
    expect(card.extra.length).toBe(1);
    const t = playTable({ battlefield: [[plain('Red Raider', '3/3')], [card]] });
    const events = fight(t, [['Red Raider', 1]], [], aimAt(['Red Raider']));
    expect(t.life(1)).toBe(39);
    expect(kinds(events, 'prevented')).toMatchObject([{ n: 2, to: { player: 1 } }]);
    expect(t.sc.find('Red Raider').counters.stun).toBe(1);
  });

  it('nothing prevented, nothing triggers: noncombat damage passes a combat shield', () => {
    const t = playTable({ hands: [[bolt(2)], []], battlefield: [[plain('Red Raider', '3/3'), basic('Mountain')], [warden(), plain('Wall One', '0/6')]] });
    const events = fight(t, [['Red Raider', 1]], [['Wall One', 'Red Raider']]);
    expect(kinds(events, 'prevented')).toStrictEqual([]);
    expect(t.sc.find('Red Raider').counters.stun ?? 0).toBe(0);
    t.cast(0, 'Test Bolt', both(payPlan, aimAt([1])));
    expect(t.life(1)).toBe(38);
    expect(shieldsLeft(t)).toStrictEqual([2]);
  });

  it('attacking somebody else makes no shield', () => {
    const t = playTable({ players: 3, battlefield: [[plain('Red Raider', '3/3')], [warden()], []] });
    fight(t, [['Red Raider', 2]]);
    expect(shieldsLeft(t)).toStrictEqual([]);
    expect(t.life(2)).toBe(37);
  });
});

it('a fight asks about shields too (CR 701.14, 615.7)', () => {
  const brawl = readCard('Test Brawl', 'Sorcery', '{G}', 'Target creature you control fights target creature you don\'t control.');
  const t = playTable({ hands: [[ward(), brawl], []], battlefield: [[plain('Mine One', '4/4')], [plain('Their One', '4/4')]] });
  t.cast(0, 'Test Ward', both(payPlan, aimAt(['Mine One'])));
  t.cast(0, 'Test Brawl', both(payPlan, aimAt(['Mine One'], ['Their One'])));
  expect(chars(t.sc.state, t.sc.lib, t.sc.id('Mine One')).toughness).toBe(4);
  expect(t.sc.find('Mine One').damage).toBe(1);
  expect(t.sc.find('Their One').zone).toBe('graveyard');
});
