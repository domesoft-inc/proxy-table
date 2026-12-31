// One of two things to pay, keyword actions that are an offer, and "unless" after an instruction, read
// and played (grammar/offers.ts; CR 118.12, 701.48, 701.61, 701.63, 701.70, 608.2c).
import { describe, expect, it } from 'vitest';
import { countNamed, countersOf, pick, playTable, readCard, readings, say, both, written, type Chooser, type PlayTable } from './testing/play.js';
import { basic } from './testing/scenario.js';

const creature = (name: string, text = '', pt = '2/2', types = 'Bear'): ReturnType<typeof readCard> => readCard(name, 'Creature — ' + types, '{G}', text, pt);
const sorcery = (text: string, name = 'Test Letter'): ReturnType<typeof readCard> => readCard(name, 'Sorcery', '{B}', text);
const land = basic('Forest');
const bear = creature('Test Bear');
const LIBS = [[land, land, land], [land, land, land]];
const trinket = readCard('Test Trinket', 'Artifact', '{1}', '');
const sip = sorcery('You gain 1 life.', 'Test Sip');
const gulp = sorcery('You gain 1 life.', 'Test Gulp');
const isIn = (t: PlayTable, zone: 'battlefield', name: string): boolean => t.names(t.sc.state.zones[zone]).includes(name);
const yard = (t: PlayTable, seat: number): string[] => t.names(t.sc.state.zones.graveyard[seat] ?? []).sort();
/** Answers the yes/no questions in this order. */
const inOrder = (...yes: boolean[]): Chooser => {
  let i = 0;
  return (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: yes[i++] ?? false } : undefined);
};
const askedOf = (t: PlayTable): number[] => t.asked.filter((p) => p.body.k === 'yesNo').map((p) => p.seat);

describe('read whole', () => {
  it.each([
    'When ~ enters, you may sacrifice an artifact or discard a card. If you do, draw a card.',
    'When ~ enters, you may discard a card or pay {2}. When you do, destroy target artifact.',
    'When ~ enters, you may forage. When you do, return target permanent card from your graveyard to your hand.',
    'When ~ enters, target opponent loses 3 life unless they sacrifice a nonland permanent of their choice or discard a card.',
    'Whenever ~ attacks, you lose 1 life and ~ endures 1.',
    'When ~ enters, sacrifice it unless {U} was spent to cast it.',
    'At the beginning of your upkeep, sacrifice ~ unless you pay {1} for each card in your hand.',
    'When ~ enters, any player may sacrifice two creatures of their choice. If a player does, sacrifice ~.',
  ])('%s', (text) => {
    expect(readings(written('Test Card', 'Creature — Bear', '{1}', text, { pt: '1/1' }))).toStrictEqual(['understood']);
  });

  it.each([
    'When ~ enters, you may sacrifice a creature and discard a card or pay {2}. If you do, draw a card.',
    'When ~ enters, target creature endures 2.',
    'When ~ enters, put a -1/-1 counter on target creature. Its controller loses 3 life unless they sacrifice another nonland permanent of their choice or discard a card.',
    'When ~ enters, target creature gains flying until end of turn unless you control a Swamp.',
    'When ~ enters, any player may pay half their life, rounded up. If a player does, sacrifice ~.',
  ])('left by hand: %s', (text) => {
    expect(readings(written('Test Card', 'Creature — Bear', '{1}', text, { pt: '1/1' }))).not.toContain('understood');
  });
});

describe('one of two things to pay (CR 118.12)', () => {
  const herald = creature('Test Herald', 'When ~ enters, you may sacrifice an artifact or discard a card. If you do, draw a card.');
  const start = (): PlayTable => playTable({ hands: [[herald, land], []], libraries: LIBS, battlefield: [[trinket], []] });

  it('the first is offered, and paying it is enough', () => {
    const t = start();
    t.cast(0, 'Test Herald', both(inOrder(true), pick('Test Trinket')));
    expect([yard(t, 0), t.hand(0).length, askedOf(t)]).toStrictEqual([['Test Trinket'], 2, [0]]);
  });

  it('the second is offered to one who declines the first', () => {
    const t = start();
    t.cast(0, 'Test Herald', both(inOrder(false, true), pick('Forest')));
    expect([yard(t, 0), t.hand(0).length, isIn(t, 'battlefield', 'Test Trinket')]).toStrictEqual([['Forest'], 1, true]);
  });

  it('neither: nothing is drawn', () => {
    const t = start();
    t.cast(0, 'Test Herald', say(false));
    expect([yard(t, 0), t.hand(0).length]).toStrictEqual([[], 1]);
  });

  it('"unless they ..." asks the opponent, and costs them life only when they do neither', () => {
    const toll = sorcery('Target opponent loses 3 life unless they sacrifice a nonland permanent of their choice or discard a card.');
    const make = (): PlayTable => playTable({ hands: [[toll], [land]], battlefield: [[], [bear, land]] });
    const paid = make();
    paid.cast(0, 'Test Letter', both(inOrder(false, true), pick('Forest')));
    expect([paid.life(1), yard(paid, 1), askedOf(paid)]).toStrictEqual([40, ['Forest'], [1, 1]]);
    const refused = make();
    refused.cast(0, 'Test Letter', say(false));
    expect([refused.life(1), refused.life(0), yard(refused, 1)]).toStrictEqual([37, 40, []]);
  });

  it('"each opponent ... unless that player ...": each decides for themselves (CR 101.4)', () => {
    const toll = sorcery('Each opponent loses 3 life unless that player sacrifices a nonland permanent of their choice or discards a card.');
    const t = playTable({ players: 3, hands: [[toll], [land], []], battlefield: [[bear], [], [bear]] });
    t.cast(0, 'Test Letter', both((p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: p.seat === 1 } : undefined), pick('Forest')));
    expect([t.life(0), t.life(1), t.life(2)]).toStrictEqual([40, 40, 37]);
  });

  it('forage: three cards of the graveyard, or a Food (CR 701.61a)', () => {
    const cook = creature('Test Cook', 'When ~ enters, you may forage. If you do, draw a card.');
    const t = playTable({ hands: [[cook], []], libraries: LIBS, graveyards: [[land, land, land, bear], []] });
    t.cast(0, 'Test Cook', both(say(true), pick('Forest', 'Forest', 'Forest')));
    expect([yard(t, 0), t.hand(0).length]).toStrictEqual([['Test Bear'], 1]);
    const few = playTable({ hands: [[cook], []], libraries: LIBS, graveyards: [[land, land], []] });
    few.cast(0, 'Test Cook', say(true));
    expect([yard(few, 0).length, few.hand(0).length]).toStrictEqual([2, 0]);
  });

  it('"any player may ...": the first who does decides it', () => {
    const hex = creature('Test Hex', 'When ~ enters, any player may sacrifice a land of their choice. If a player does, sacrifice ~.');
    const t = playTable({ hands: [[hex], []], battlefield: [[land], [land]] });
    t.cast(0, 'Test Hex', both((p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: p.seat === 1 } : undefined), pick('Forest')));
    expect([isIn(t, 'battlefield', 'Test Hex'), yard(t, 0), yard(t, 1)]).toStrictEqual([false, ['Test Hex'], ['Forest']]);
  });
});

describe('keyword actions', () => {
  it('endure: the counters, or a Spirit as large (CR 701.63a)', () => {
    const elder = creature('Test Elder', 'When ~ enters, it endures 3.');
    const grown = playTable({ hands: [[elder], []] });
    grown.cast(0, 'Test Elder', say(true));
    expect([countersOf(grown, 'Test Elder'), grown.sc.state.zones.battlefield.length]).toStrictEqual([3, 1]);
    const spirit = playTable({ hands: [[elder], []] });
    spirit.cast(0, 'Test Elder', say(false));
    expect([countersOf(spirit, 'Test Elder'), countNamed(spirit, 'Spirit')]).toStrictEqual([0, 1]);
  });

  it('"it endures X" is said of the creature that entered; enduring 0 does nothing (CR 701.63b)', () => {
    const warden = creature('Test Warden', 'Whenever another nontoken creature you control enters, it endures X, where X is the number of counters on ~.');
    const t = playTable({ hands: [[bear], []], battlefield: [[warden], []] });
    t.sc.find('Test Warden').counters['+1/+1'] = 2;
    t.cast(0, 'Test Bear', say(true));
    expect([countersOf(t, 'Test Bear'), countersOf(t, 'Test Warden')]).toStrictEqual([2, 2]);
    const none = playTable({ hands: [[bear], []], battlefield: [[warden], []] });
    none.cast(0, 'Test Bear', say(false));
    expect([askedOf(none), none.sc.state.zones.battlefield.length]).toStrictEqual([[], 2]);
  });

  it('recruit: a Soldier for a nonland card only (CR 701.70a)', () => {
    const captain = creature('Test Captain', 'When ~ enters, recruit.');
    const t = playTable({ hands: [[captain, bear, land], []], libraries: LIBS });
    t.cast(0, 'Test Captain', pick('Test Bear'));
    expect(countNamed(t, 'Human Soldier')).toBe(1);
    const other = playTable({ hands: [[captain, bear, land], []], libraries: LIBS });
    other.cast(0, 'Test Captain', pick('Forest'));
    expect(countNamed(other, 'Human Soldier')).toBe(0);
  });

  it('learn: discard a card to draw one (CR 701.48a, 903.11)', () => {
    const tutor = creature('Test Tutor', 'When ~ enters, learn.');
    const t = playTable({ hands: [[tutor, land], []], libraries: LIBS });
    t.cast(0, 'Test Tutor', both(say(true), pick('Forest')));
    expect([yard(t, 0), t.hand(0).length]).toStrictEqual([['Forest'], 1]);
  });
});

describe('an instruction with its exception after it (CR 608.2c)', () => {
  it('"sacrifice it unless an opponent was dealt damage this turn"', () => {
    const brute = creature('Test Brute', 'When ~ enters, sacrifice it unless an opponent was dealt damage this turn.');
    const zap = sorcery('~ deals 1 damage to each opponent.', 'Test Zap');
    const early = playTable({ hands: [[brute, zap], []] });
    early.cast(0, 'Test Brute');
    expect(isIn(early, 'battlefield', 'Test Brute')).toBe(false);
    const late = playTable({ hands: [[brute, zap], []] });
    late.cast(0, 'Test Zap');
    late.cast(0, 'Test Brute');
    expect(isIn(late, 'battlefield', 'Test Brute')).toBe(true);
  });

  it('"..., then sacrifice ~ unless you pay {1} for each ... counter on it": the counter is put either way', () => {
    const cloud = readCard('Test Cloud', 'Enchantment', '{1}', 'Whenever you gain life, put a wind counter on ~, then sacrifice ~ unless you pay {1} for each wind counter on it.');
    const t = playTable({ hands: [[sip, gulp], []], libraries: LIBS, battlefield: [[cloud], []] });
    t.cast(0, 'Test Sip', say(true));
    expect(countersOf(t, 'Test Cloud', 'wind')).toBe(1);
    const before = t.sc.state.players[0]?.pool.length ?? 0;
    t.cast(0, 'Test Gulp', say(true));
    expect([countersOf(t, 'Test Cloud', 'wind'), before - (t.sc.state.players[0]?.pool.length ?? 0)]).toStrictEqual([2, 3]);
    const gone = playTable({ hands: [[sip], []], battlefield: [[cloud], []] });
    gone.cast(0, 'Test Sip', say(false));
    expect(isIn(gone, 'battlefield', 'Test Cloud')).toBe(false);
  });

  it('"if there are three or more ... counters on it, remove those counters and ..."', () => {
    const jar = readCard('Test Jar', 'Artifact', '{1}', 'Whenever you gain life, put a time counter on ~. Then if there are two or more time counters on it, remove those counters and draw a card.');
    const t = playTable({ hands: [[sip, gulp], []], libraries: LIBS, battlefield: [[jar], []] });
    t.cast(0, 'Test Sip');
    expect([countersOf(t, 'Test Jar', 'time'), t.hand(0).length]).toStrictEqual([1, 1]);
    t.cast(0, 'Test Gulp');
    expect([countersOf(t, 'Test Jar', 'time'), t.hand(0).length]).toStrictEqual([0, 1]);
  });
});
