// Readings of the card-text reader played out: what X is to a card count made from it, bounds of a changed roll, a process
// after another, counters put by one instruction, who a permanent entered under, permanent types, and what a countered spell targeted.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { aimAt, countersOf, written } from './testing/play.js';
import type { CardSpec } from './testing/scenario.js';
import { creature } from './testing/scenario.js';
import { charm, gained, instant, ox, sorcery, tableOf } from './testing/wordingTable.js';

const conf = (type: string, text: string): string[] => written('Test Word', type, '{2}', text, type.startsWith('Creature') ? { pt: '1/1' } : {}).extra.map((a) => a.conf);
const form = (type: string, text: string): string => JSON.stringify(written('Test Word', type, '{2}', text).extra);

describe('"mana value X or less" from among a number of cards made from X (CR 107.3a)', () => {
  const deck = (): CardSpec[] => [1, 2, 3, 4, 5, 6, 7, 8].map((n) => creature('Test Cost ' + n, '{' + n + '}', 1, 1));
  const offered = (count: string): string[] => {
    const t = tableOf([[], []], { hands: [[written('Test Dig', 'Sorcery', '{X}', 'Exile the top ' + count + ' cards of your library. You may cast a spell with mana value X or less from among them without paying its mana cost.')], []], libraries: [deck(), deck()] });
    let seen: string[] = [];
    t.cast(0, 'Test Dig', (p, at) => {
      if (p.body.k === 'x') return { k: 'x', x: 3 };
      if (p.body.k === 'chooseObjects') seen = at.names(p.body.from);
      return undefined;
    });
    return seen;
  };
  it.each(['X', 'twice X', 'X plus two'])('the top %s cards: X is what was paid', (count) => { expect(offered(count).sort()).toEqual(['Test Cost 1', 'Test Cost 2', 'Test Cost 3']); });
  it('a number the text says X is stays the one of the moment the cards were taken', () => {
    expect(form('Sorcery', 'Exile the top X cards of your library, where X is the number of cards in your hand. You may cast a spell with mana value X or less from among them without paying its mana cost.')).toContain('"bound":"takenX"');
  });
});

it('"up to zero spells" offers no card', () => {
  expect(conf('Sorcery', 'Exile the top five cards of your library. You may cast up to zero spells from among them without paying their mana costs.')).not.toContain('understood');
  expect(conf('Sorcery', 'Exile the top five cards of your library. You may cast up to two spells from among them without paying their mana costs.')).toEqual(['understood']);
});

describe('"becomes ... of your choice" is read only where the engine changes it (CR 105.3, 205.3m)', () => {
  it.each([
    ['Target creature card in your graveyard becomes the color of your choice until end of turn.', false],
    ['Target creature card in your graveyard becomes blue until end of turn.', false],
    ['Choose a creature type other than Wall. Target creature card in your graveyard becomes that type until end of turn.', false],
    ['Target creature becomes the color of your choice until end of turn.', true],
    ['Target spell becomes the color of your choice.', true],
    ['Target spell or permanent becomes the color of your choice.', true],
    ['Choose a creature type other than Wall. Target creature becomes that type until end of turn.', true],
  ])('%s', (text, read) => { expect(conf('Instant', text)[0] === 'understood').toBe(read); });
});

describe('"you can\'t cast more than one spell this way each turn" says nothing of lands', () => {
  const cards = (what: string): string => '{T}: Exile the top card of your library.\nYou may ' + what + " from among cards exiled with ~. You can't cast more than one spell this way each turn.";
  it('with lands besides it is left to the players', () => { expect(conf('Artifact', cards('play lands and cast spells')).at(-1)).not.toBe('understood'); });
  it('of spells alone it is read', () => { expect(conf('Artifact', cards('cast spells')).at(-1)).toBe('understood'); });
  it('a limit on both is read', () => { expect(conf('Artifact', '{T}: Exile the top card of your library.\nOnce each turn, you may play a land or cast a spell from among cards exiled with ~.').at(-1)).toBe('understood'); });
});

describe('the rows of a results table after something was added to or taken off the roll (CR 706.2, 706.3)', () => {
  const LIFE = 'Roll a d20 and %s the number of cards in your hand.\n%t | You gain 1 life.';
  /** For a dozen seeds: what the die came to with four other cards in hand, and whether the row was carried out. */
  const rolls = (how: string, row: string): [number, boolean][] => Array.from({ length: 24 }, (_x, seed) => {
    const t = tableOf([[], []], { seed: seed + 1, hands: [[sorcery('Test Wager', LIFE.replace('%s', how).replace('%t', row)), ...['A', 'B', 'C', 'D'].map((n) => ox('Test Ox ' + n))], []] });
    const before = t.life(0);
    const result = t.cast(0, 'Test Wager').flatMap((e) => (e.e.k === 'roll' ? [e.e.result] : []))[0] as number;
    return [result, t.life(0) > before];
  });
  it('played: "1+" past what the die shows, "1—9" not below 1', () => {
    const open = rolls('add', '1+');
    expect(open.some(([n]) => n > 20)).toBe(true);
    expect(open.every(([, did]) => did)).toBe(true);
    const low = rolls('subtract', '1—9');
    expect(low.some(([n]) => n < 1)).toBe(true);
    for (const [n, did] of low) expect(did, String(n)).toBe(n >= 1 && n <= 9);
  });
  it('an open row has no end, and the first row has a beginning', () => {
    expect(form('Sorcery', 'Roll a d20 and add the number of cards in your hand.\n1+ | You gain 1 life.')).toContain('{"c":"compare","a":{"bound":"rolled"},"cmp":">=","b":1}');
    const low = form('Sorcery', 'Roll a d20 and subtract the number of cards in your hand.\n1—9 | You gain 1 life.\n10—20 | You gain 2 life.');
    expect(low).toContain('[{"c":"compare","a":{"bound":"rolled"},"cmp":">=","b":1},{"c":"compare","a":{"bound":"rolled"},"cmp":"<=","b":9}]');
    expect(form('Sorcery', 'Roll a d20.\n1—9 | You gain 1 life.\n10—20 | You gain 2 life.')).toContain('{"c":"compare","a":{"bound":"rolled"},"cmp":"<=","b":9}');
  });
});

describe('counters one instruction puts, one of them of a kind chosen (CR 608.2c, 603.2c)', () => {
  const watch = charm('Test Watch', 'Whenever one or more counters are put on a creature you control, you gain 1 life.');
  it('are put there once', () => {
    const t = tableOf([[watch, ox()], []], { hands: [[sorcery('Test Gift', 'Put two +1/+1 counters and a flying or lifelink counter on target creature.')], []] });
    expect(gained(t, 0, () => t.cast(0, 'Test Gift', aimAt(['Test Ox'])))).toBe(1);
    expect([countersOf(t, 'Test Ox'), countersOf(t, 'Test Ox', 'flying')]).toEqual([2, 1]);
  });
  it('two instructions put them there twice', () => {
    const t = tableOf([[watch, ox()], []], { hands: [[sorcery('Test Gift', 'Put two +1/+1 counters on target creature. Put a flying or lifelink counter on it.')], []] });
    expect(gained(t, 0, () => t.cast(0, 'Test Gift', aimAt(['Test Ox'])))).toBe(2);
  });
});

describe('a process repeated before another one begins (CR 608.2c)', () => {
  it('is carried out as often as it says', () => {
    const t = tableOf([[], []], { hands: [[sorcery('Test Rounds', 'Draw a card. Repeat this process two more times. Repeat the following process three times. You gain 1 life.')], []] });
    const before = t.hand(0).length;
    expect(gained(t, 0, () => t.cast(0, 'Test Rounds'))).toBe(3);
    expect(t.hand(0).length - before).toBe(2);
  });
});

describe('"if it entered under your control" is about the moment it entered (CR 110.2a, 603.4)', () => {
  const bell = charm('Test Bell', 'Whenever a creature enters, if it entered under your control, you gain 1 life.');
  const take = (): CardSpec => instant('Test Take', 'Gain control of target creature.');
  it('whoever controls it as the ability resolves', () => {
    const t = tableOf([[bell], []], { hands: [[ox()], [take()]] });
    expect(gained(t, 0, () => {
      t.put(0, 'Test Ox');
      while (t.sc.find('Test Ox').zone === 'stack') t.d.pass(t.sc.state.turn.priority as number);
      expect(t.sc.state.zones.stack.length).toBe(1);
      t.d.pass(0);
      t.cast(1, 'Test Take', aimAt(['Test Ox']));
    })).toBe(1);
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Test Ox')).controller).toBe(1);
  });
  it('not of one that entered under another player', () => {
    const t = tableOf([[bell], []], { hands: [[], [ox()]], turn: { active: 1, step: 'main1', priority: 1 } });
    expect(gained(t, 0, () => t.cast(1, 'Test Ox'))).toBe(0);
  });
});

describe('permanent types among cards in a graveyard (CR 110.4)', () => {
  const yard = (): CardSpec[] => [written('Test Cup', 'Artifact', '{1}', ''), ox(), written('Test Spark', 'Instant', '{1}', ''), written('Test Rite', 'Sorcery', '{1}', '')];
  it.each([['three', 'permanent', 0], ['two', 'permanent', 1], ['four', 'card', 1]])('%s or more %s types', (n, kind, want) => {
    const t = tableOf([[], []], { graveyards: [yard(), []], hands: [[sorcery('Test Count', 'If there are ' + n + ' or more ' + kind + ' types among cards in your graveyard, you gain 1 life.')], []] });
    expect(gained(t, 0, () => t.cast(0, 'Test Count'))).toBe(want);
  });
});

describe('"if that spell targeted a creature you control", of a spell countered before (CR 608.2h)', () => {
  it.each([
    ['Counter target spell. If that spell targeted a creature you control, you gain 1 life.', 'Test Ox', 1],
    ['Counter target spell. If that spell targeted a creature you control, you gain 1 life.', 'Their Ox', 0],
    ['Counter target spell. Discard a card. If that spell targeted a creature you control, you gain 1 life.', 'Test Ox', 1],
    ['Counter target spell. Discard a card. If that spell targeted a creature you control, you gain 1 life.', 'Their Ox', 0],
  ])('%s (%s)', (text, at, want) => {
    const t = tableOf([[ox()], [ox('Their Ox')]], { hands: [[instant('Test Stop', text), ox('Test Spare')], [instant('Test Poke', 'Target creature gets -1/-1 until end of turn.')]], turn: { active: 1, step: 'main1', priority: 1 } });
    t.put(1, 'Test Poke', aimAt([at]));
    t.d.pass(1);
    expect(gained(t, 0, () => t.cast(0, 'Test Stop', aimAt(['Test Poke'])))).toBe(want);
  });
});
