// Amounts said of what is attached, of counters, of colours, of the spell just cast and of an
// opponent's side (CR 122.1, 105.2, 202.3, 301.5, 303.4), proliferating and supporting X (CR 701.34,
// 701.41), and tokens told in two sentences (CR 111.3): read from invented card text and played.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import type { KeywordId } from './ir.js';
import { hasKeyword } from './state.js';
import { aimAt, both, countersOf, pick, playTable, readCard, readings, say, written, type Chooser, type PlayTable } from './testing/play.js';
import { basic, placed } from './testing/scenario.js';

const being = (name: string, text = '', pt = '2/2', type = 'Creature — Soldier') => written(name, type, '{1}', text, { pt });
const now = (t: PlayTable, name: string) => chars(t.sc.state, t.sc.lib, t.sc.id(name));
const can = (t: PlayTable, name: string, kw: KeywordId): boolean => hasKeyword(now(t, name), kw);
const ofX = (n: number): Chooser => (p) => (p.body.k === 'x' ? { k: 'x', x: n } : undefined);
const veil = readCard('Test Veil', 'Enchantment — Aura', '{1}', 'Enchant creature\nEnchanted creature gets +1/+1 for each Aura you control that\'s attached to a creature.');
const ribbon = readCard('Test Ribbon', 'Enchantment — Aura', '{1}', 'Enchant creature');
const sash = readCard('Test Sash', 'Enchantment — Aura', '{1}', 'Enchant creature');

describe('amounts', () => {
  it('for each Aura or Equipment attached to it', () => {
    const t = playTable({ battlefield: [[being('Test Bearer', '~ gets +2/+2 for each Aura and Equipment attached to it.'.replaceAll('~', 'Test Bearer')), being('Test Other')], []], hands: [[ribbon, sash], []] });
    t.cast(0, 'Test Ribbon', aimAt(['Test Bearer']));
    expect(now(t, 'Test Bearer').power).toBe(4);
    t.cast(0, 'Test Sash', aimAt(['Test Other']));
    expect(now(t, 'Test Bearer').power).toBe(4);
  });

  it('for each Aura you control that is attached to a creature', () => {
    const t = playTable({ battlefield: [[being('Test Bearer'), being('Test Other')], []], hands: [[veil, ribbon], []] });
    t.cast(0, 'Test Veil', aimAt(['Test Bearer']));
    expect(now(t, 'Test Bearer').power).toBe(3);
    t.cast(0, 'Test Ribbon', aimAt(['Test Other']));
    expect(now(t, 'Test Bearer').power).toBe(4);
  });

  it('for each colour among your permanents, for each kind of counter, and twice a number', () => {
    const red = readCard('Test Ember', 'Creature — Elemental', '{R}', '', '1/1');
    const both2 = readCard('Test Dusk', 'Creature — Elemental', '{R}{W}', '', '1/1');
    const t = playTable({ battlefield: [[red, both2, being('Test Prism', 'Test Prism gets +1/+1 for each color among permanents you control.'), placed(being('Test Jar', '{0}: You gain 1 life for each kind of counter on Test Jar.'), { counters: { '+1/+1': 2, charge: 1 } })], []],
      hands: [[readCard('Test Count', 'Sorcery', '{1}', 'You gain X life, where X is twice the number of creatures you control.')], []] });
    expect(now(t, 'Test Prism').power).toBe(4);
    const life = t.life(0);
    t.cast(0, 'Test Count');
    expect(t.life(0) - life).toBe(8);
    t.activate(0, 'Test Jar', 0);
    expect(t.life(0) - life).toBe(10);
  });

  it('costs less by the most artifacts one opponent has', () => {
    const relic = (n: string) => readCard(n, 'Artifact', '{1}', '');
    const cheap = readCard('Test Envy', 'Sorcery', '{5}', 'This spell costs {X} less to cast, where X is the greatest number of artifacts an opponent controls.\nYou gain 1 life.');
    expect(readings(cheap)).toStrictEqual(['understood', 'understood']);
    const t = playTable({ players: 3, battlefield: [[], [relic('Relic A'), relic('Relic B')], [relic('Relic C')]], hands: [[cheap], [], []], pools: ['RRR', '', ''] });
    const life = t.life(0);
    t.cast(0, 'Test Envy');
    expect(t.life(0) - life).toBe(1);
  });

  it('the mana spent on, the colours of and the power of the spell just cast (CR 202.3, 601.2h)', () => {
    const t = playTable({ battlefield: [[readCard('Test Kiln', 'Enchantment', '{1}', 'Whenever you cast a noncreature spell, you gain X life, where X is the amount of mana spent to cast that spell.'),
      readCard('Test Lens', 'Enchantment', '{1}', 'Whenever you cast a sorcery spell, Test Lens deals X damage to each opponent, where X is the number of colors that spell is.'),
      readCard('Test Judge', 'Enchantment', '{1}', "Whenever you cast a creature spell, you gain 1 life. If that spell's power is 4 or greater, you gain 10 life.")], []],
      hands: [[readCard('Test Blend', 'Sorcery', '{1}{R}{W}', 'Draw a card.'), being('Test Brute', '', '4/4'), being('Test Imp', '', '1/1')], []], libraries: [[basic('Plains'), basic('Plains')], []] });
    const [mine, theirs] = [t.life(0), t.life(1)];
    t.cast(0, 'Test Blend');
    expect([t.life(0) - mine, theirs - t.life(1)]).toStrictEqual([3, 2]);
    t.cast(0, 'Test Brute');
    expect(t.life(0) - mine).toBe(14);
    t.cast(0, 'Test Imp');
    expect(t.life(0) - mine).toBe(15);
  });

  it('for each equipped creature, and if there are thirty or more counters', () => {
    const hoop = readCard('Test Hoop', 'Artifact — Equipment', '{1}', 'Equip {0}');
    const tally = readCard('Test Tally', 'Sorcery', '{1}', 'You gain 5 life for each equipped creature you control.');
    const vast = (n: string) => readCard(n, 'Sorcery', '{1}', 'If there are thirty or more counters among artifacts and creatures you control, you gain 7 life.');
    const t = playTable({ battlefield: [[placed(being('Test Heap'), { counters: { '+1/+1': 29 } }), being('Test Bearer'), hoop], []], hands: [[tally, vast('Test Vast'), vast('Test Vaster')], []] });
    const life = t.life(0);
    t.cast(0, 'Test Tally');
    t.cast(0, 'Test Vast');
    expect(t.life(0) - life).toBe(0);
    t.sc.find('Test Hoop').counters.charge = 1;
    t.cast(0, 'Test Vaster');
    expect(t.life(0) - life).toBe(7);
  });

  it('is not read of what the engine does not know', () => {
    expect(readings(being('Test Oddity', 'Test Oddity gets +1/+1 for each Aura attached to nothing.'))).toStrictEqual(['none']);
    expect(readings(written('Test Oddity', 'Sorcery', '{1}', 'You gain X life, where X is the amount of mana spent to cast that spell.'))).toStrictEqual(['none']);
  });
});

describe('proliferate and support', () => {
  it('proliferates X times, each time with a choice of its own', () => {
    const t = playTable({ battlefield: [[placed(being('Test Heap'), { counters: { '+1/+1': 1 } })], []], hands: [[readCard('Test Spread', 'Sorcery', '{X}', 'Proliferate X times.')], []] });
    let asked = 0;
    t.cast(0, 'Test Spread', both(ofX(3), (p, tt) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: asked++ === 1 ? [] : [tt.sc.id('Test Heap')] } : undefined)));
    expect([asked, countersOf(t, 'Test Heap')]).toStrictEqual([3, 3]);
  });
  it('supports X', () => {
    const t = playTable({ battlefield: [[being('Test Aide'), being('Test Second')], []], hands: [[readCard('Test Rally', 'Sorcery', '{X}', 'Support X.')], []] });
    t.cast(0, 'Test Rally', both(ofX(2), aimAt(['Test Aide', 'Test Second'])));
    expect([countersOf(t, 'Test Aide'), countersOf(t, 'Test Second')]).toStrictEqual([1, 1]);
  });
});

describe('sentences that go on', () => {
  it('"It has ..." is part of the token just made (CR 111.3)', () => {
    const t = playTable({ battlefield: [[being('Test Aide')], []], hands: [[readCard('Test Brood', 'Sorcery', '{1}', 'You may create a 0/1 colorless Eldrazi Spawn creature token. It has "Sacrifice this token: Add {C}."'), readCard('Test Yard', 'Sorcery', '{1}', 'Create The Barge, a legendary 3/3 colorless Vehicle artifact token with flying and crew 2.')], []] });
    t.cast(0, 'Test Brood', say(true));
    expect(now(t, 'Eldrazi Spawn').abilities.some((a) => a.ir.kind === 'activated' && a.ir.mana)).toBe(true);
    t.cast(0, 'Test Yard');
    expect(now(t, 'The Barge')).toMatchObject({ types: ['artifact'], subtypes: ['Vehicle'], supertypes: ['legendary'] });
    t.activate(0, 'The Barge', now(t, 'The Barge').abilities.findIndex((a) => a.ir.kind === 'activated'), pick('Test Aide'));
    expect(now(t, 'The Barge')).toMatchObject({ types: ['artifact', 'creature'], power: 3, toughness: 3 });
  });
  it('"They gain ..." is every creature that got a counter', () => {
    const t = playTable({ battlefield: [[being('Test Aide'), being('Test Second'), readCard('Test Banner', 'Enchantment', '{1}', 'Whenever you cast an instant spell, put a +1/+1 counter on each creature you control. They gain vigilance until end of turn.')], [being('Test Foe')]], hands: [[readCard('Test Zap', 'Instant', '{1}', 'You gain 1 life.')], []] });
    t.cast(0, 'Test Zap');
    expect(['Test Aide', 'Test Second', 'Test Foe'].map((n) => can(t, n, 'vigilance'))).toStrictEqual([true, true, false]);
  });
  it('one, two, or three targets: not none', () => {
    const t = playTable({ battlefield: [[being('Test Aide'), being('Test Second')], []], hands: [[readCard('Test Lift', 'Sorcery', '{1}', 'One or two target creatures you control gain flying until end of turn.')], []] });
    t.cast(0, 'Test Lift', aimAt(['Test Aide', 'Test Second']));
    expect(JSON.stringify(t.asked.find((p) => p.body.k === 'targets')?.body)).toMatch(/"min":1,"max":2/);
    expect(can(t, 'Test Second', 'flying')).toBe(true);
  });
  it('exiles the discarded card from the graveyard, and it may be played', () => {
    const t = playTable({ battlefield: [[readCard('Test Attic', 'Enchantment', '{1}', 'Whenever you discard a card, you may exile that card from your graveyard. If you do, you may play that card this turn.')], []],
      hands: [[readCard('Test Toss', 'Sorcery', '{1}', 'Discard a card.'), being('Test Aide')], []] });
    t.cast(0, 'Test Toss', both(say(true), pick('Test Aide')));
    expect(t.sc.find('Test Aide').zone).toBe('exile');
    t.cast(0, 'Test Aide');
    expect(t.sc.find('Test Aide').zone).toBe('battlefield');
  });
});
