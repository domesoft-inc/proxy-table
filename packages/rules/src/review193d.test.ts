// Cards a review of the card reader found carried out wrongly: each case is an invented card whose words
// were read as something else, played to the end.
import { describe, expect, it } from 'vitest';
import { aimAt, both, pick, playTable, readCard, say, type PlayTable } from './testing/play.js';
import { basic, creature, type CardSpec } from './testing/scenario.js';

const ox = (name: string, cost = '{1}', p = 2, t = 2): CardSpec => creature('Test ' + name, cost, p, t);
const spell = (name: string, text: string, cost = '{0}'): CardSpec => readCard('Test ' + name, 'Instant', cost, text);
const thing = (name: string, type: string, text: string, cost = '{1}'): CardSpec => readCard('Test ' + name, type, cost, text);
const lands = (n = 9): CardSpec[] => Array.from({ length: n }, () => basic('Plains'));
const where = (t: PlayTable, ...names: string[]): string[] => names.map((name) => t.sc.find('Test ' + name).zone);

describe('G34: "cards you don\'t own with stash counters on them"', () => {
  const bones = readCard('Test Bones', 'Creature — Skeleton Rogue', '{B}', "Whenever an opponent discards a card, exile it with a stash counter on it.\nDuring your turn, you may play cards you don't own with stash counters on them from exile, and mana of any type can be spent to cast those spells.", '1/3');
  it("are never your own, whoever put the counter there (CR 108.3)", () => {
    const rot = (): CardSpec => spell('Rot', 'Each player discards a card.');
    const t = playTable({ libraries: [lands(), lands()], hands: [[rot(), thing('Mine', 'Artifact', '')], [thing('Theirs', 'Artifact', '')]], battlefield: [[bones], [bones]], pools: ['GG', ''] });
    t.cast(0, 'Test Rot');
    expect(where(t, 'Mine', 'Theirs')).toStrictEqual(['exile', 'exile']);
    expect(() => t.d.act(0, { t: 'cast', obj: t.sc.id('Test Mine'), face: 'front' })).toThrow();
    t.d.act(0, { t: 'cast', obj: t.sc.id('Test Theirs'), face: 'front' });
    t.settle();
    expect(where(t, 'Mine', 'Theirs')).toStrictEqual(['exile', 'battlefield']);
  });
});

describe('G35: "cast a nonlegendary spell from your hand without paying its mana cost"', () => {
  it('offers neither a legendary card nor a land', () => {
    const table = (words: string): string[] => {
      const t = playTable({ libraries: [lands(), lands()], hands: [[spell('Gift', words), readCard('Test Queen', 'Legendary Creature — Elf', '{5}', '', '5/5'), ox('Ox', '{4}'), basic('Forest'), thing('Dove', 'Artifact', '', '{3}')], []] });
      const offered: string[] = [];
      t.cast(0, 'Test Gift', both((p) => { if (p.body.k === 'chooseObjects') offered.push(...t.names(p.body.from)); return undefined; }, say(true), pick('Test Ox')));
      expect(where(t, 'Ox')).toStrictEqual(['battlefield']);
      return offered;
    };
    expect(table('Cast a nonlegendary spell from your hand without paying its mana cost.')).toStrictEqual(['Test Ox', 'Test Dove']);
    expect(table('Cast a nonartifact spell from your hand without paying its mana cost.')).toStrictEqual(['Test Queen', 'Test Ox']);
    expect(table('Cast a spell from your hand without paying its mana cost.')).toStrictEqual(['Test Queen', 'Test Ox', 'Test Dove']);
  });
});

describe('G36: "as though it were mana of any color"', () => {
  const casts = (cost: string, how: string): boolean => {
    const t = playTable({ libraries: [lands(), [ox('Prize', cost), ...lands()]], hands: [[spell('Theft', "Exile the top card of target opponent's library. You may play that card for as long as it remains exiled, and " + how + ' to cast that spell.')], []], pools: ['R', ''] });
    t.cast(0, 'Test Theft', aimAt([1]));
    // (What cannot be paid is either refused at once or asked for with nothing to answer.)
    try { t.d.act(0, { t: 'cast', obj: t.sc.id('Test Prize'), face: 'front' }); t.settle(); } catch { return false; }
    return t.sc.find('Test Prize').zone === 'battlefield';
  };
  const color = 'you may spend mana as though it were mana of any color';
  const type = 'mana of any type can be spent';
  it('pays for a color, not for {C}; "any type" pays for both (CR 609.4b, 118.14)', () => {
    expect([casts('{U}', color), casts('{C}', color), casts('{U}', type), casts('{C}', type)]).toStrictEqual([true, false, true, true]);
  });
});

describe('G37: "exile target permanent. If it was a creature, you gain 3 life"', () => {
  it('is worked out with nothing left to do by hand (CR 608.2h)', () => {
    const gained = (what: string): number => {
      const t = playTable({ libraries: [lands(), lands()], hands: [[spell('Ban', 'Exile target permanent. If it was a creature, you gain 3 life.')], []], battlefield: [[], [ox('Ox'), thing('Orb', 'Artifact', '')]] });
      t.cast(0, 'Test Ban', aimAt([what]));
      expect(t.asked.map((p) => p.body.k)).toStrictEqual(['targets']);
      return t.life(0) - 40;
    };
    expect([gained('Test Ox'), gained('Test Orb')]).toStrictEqual([3, 0]);
  });
});
