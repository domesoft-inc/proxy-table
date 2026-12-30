// Casting a card from a graveyard or the hand while an effect resolves (CR 608.2g, 118.9), and
// "if that spell would be put into a graveyard, exile it instead" (CR 614.1a), with invented cards.
import { describe, expect, it } from 'vitest';
import { aimAt, both, playTable, readCard, readings, written, type Chooser, type PlayTable } from './testing/play.js';
import { basic } from './testing/scenario.js';

const spell = (name: string, cost: string, text = 'You gain 3 life.', type = 'Instant') => readCard(name, type, cost, text);
const scholar = (from: string, words = 'instant or sorcery card') => readCard('Test Scholar', 'Creature — Wizard', '{2}{U}',
  'When this creature enters, you may cast target ' + words + ' from ' + from + ' graveyard without paying its mana cost. If that spell would be put into ' + from + ' graveyard, exile it instead.', '2/2');
const yes: Chooser = (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined);
const no: Chooser = (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: false } : undefined);
const zoneOf = (t: PlayTable, name: string): string => t.sc.find(name).zone;
const read = (text: string, type = 'Creature — Test') => readings(written('Test Reader', type, '{1}', text, { pt: '1/1' }));

describe('casting from a graveyard while an effect resolves', () => {
  it('reads the wordings, and nothing that is no card in a graveyard', () => {
    expect(read('When this creature enters, you may cast target sorcery card with mana value 3 or less from your graveyard without paying its mana cost.')).toStrictEqual(['understood']);
    expect(read('When this creature enters, you may cast target creature without paying its mana cost.')).not.toStrictEqual(['understood']);
    expect(read("When this creature enters, you may cast target sorcery card from your graveyard without paying its mana cost. If that spell would be put into your graveyard, shuffle it into your library instead.")).not.toStrictEqual(['understood']);
  });
  it('casts it free, and exiles it as it resolves', () => {
    const t = playTable({ hands: [[scholar('your')], []], graveyards: [[spell('Test Balm', '{5}{W}')], []], pools: ['UUU', ''] });
    t.cast(0, 'Test Scholar', both(aimAt(['Test Balm']), yes));
    t.settle();
    expect([t.life(0), zoneOf(t, 'Test Balm')]).toStrictEqual([43, 'exile']);
  });
  it('casts another player\'s card, which is exiled for its owner; declined it stays', () => {
    const t = playTable({ hands: [[scholar('a')], []], graveyards: [[], [spell('Test Balm', '{5}{W}')]] });
    t.cast(0, 'Test Scholar', both(aimAt(['Test Balm']), yes));
    t.settle();
    expect([t.life(0), t.life(1), zoneOf(t, 'Test Balm'), t.sc.find('Test Balm').owner]).toStrictEqual([43, 40, 'exile', 1]);
    const u = playTable({ hands: [[scholar('a')], []], graveyards: [[], [spell('Test Balm', '{5}{W}')]] });
    u.cast(0, 'Test Scholar', both(aimAt(['Test Balm']), no));
    u.settle();
    expect([u.life(0), zoneOf(u, 'Test Balm')]).toStrictEqual([40, 'graveyard']);
  });
  it('without the last sentence it goes to its owner\'s graveyard', () => {
    const t = playTable({ hands: [[readCard('Test Clerk', 'Creature — Wizard', '{1}', 'When this creature enters, you may cast target instant card from your graveyard without paying its mana cost.', '1/1')], []], graveyards: [[spell('Test Balm', '{5}{W}')], []] });
    t.cast(0, 'Test Clerk', both(aimAt(['Test Balm']), yes));
    t.settle();
    expect([t.life(0), zoneOf(t, 'Test Balm')]).toStrictEqual([43, 'graveyard']);
  });
});

describe('casting from the hand while a spell resolves', () => {
  const bargain = readCard('Test Bargain', 'Sorcery', '{X}{R}', 'Test Bargain deals X damage to any target. You may cast a spell with mana value X or less from your hand without paying its mana cost.');
  it('offers the cards that fit and no others, to its caster alone', () => {
    const seen: string[][] = [];
    let secret: boolean | undefined;
    const pickIt: Chooser = (p, t) => {
      if (p.body.k !== 'chooseObjects') return undefined;
      seen.push(p.body.from.map((id) => t.sc.state.objects[id] === undefined ? '?' : id));
      secret = p.private;
      return { k: 'chooseObjects', objs: [t.sc.id('Cheap Balm')] };
    };
    const five = readCard('Test Fair', 'Sorcery', '{R}', 'You may cast a spell with mana value 2 or less from your hand without paying its mana cost.');
    const t = playTable({ hands: [[five, spell('Cheap Balm', '{1}{W}'), spell('Dear Balm', '{2}{W}'), basic('Forest', 'A Forest')], []] });
    const cheap = t.sc.id('Cheap Balm');
    t.cast(0, 'Test Fair', pickIt);
    t.settle();
    expect([seen, secret, t.life(0), zoneOf(t, 'Dear Balm')]).toStrictEqual([[[cheap]], true, 43, 'hand']);
  });
  it('X is the X of the spell', () => {
    expect(readings(written('Test Bargain', 'Sorcery', '{X}{R}', 'Test Bargain deals X damage to any target. You may cast a spell with mana value X or less from your hand without paying its mana cost.'))).toStrictEqual(['understood']);
    const offered: string[] = [];
    const t = playTable({ hands: [[bargain, spell('Cheap Balm', '{1}{W}'), spell('Dear Balm', '{2}{W}')], []], pools: ['RRR', ''] });
    t.cast(0, 'Test Bargain', both(aimAt([1]), (p, u) => {
      if (p.body.k === 'x') return { k: 'x', x: 2 };
      if (p.body.k !== 'chooseObjects') return undefined;
      offered.push(...p.body.from.map((id) => (id === u.sc.id('Cheap Balm') ? 'cheap' : 'dear')));
      return { k: 'chooseObjects', objs: [] };
    }));
    t.settle();
    expect([t.life(1), offered]).toStrictEqual([38, ['cheap']]);
  });
});
