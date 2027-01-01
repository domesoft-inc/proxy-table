// What died or entered this turn counted by a description, what a token just created gains or has, a
// mode never chosen twice, lands that share a name and "if X is 5 or more", from invented card text.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { advance, mainOf } from './testing/advance.js';
import { aimAt, countNamed, playTable, readCard, type Chooser } from './testing/play.js';
import { basic, type CardSpec } from './testing/scenario.js';
import { compileText } from './text/compile.js';

const deck = (n = 8): CardSpec[] => Array.from({ length: n }, (_x, i) => basic('Forest', 'Spare Forest ' + i));
const spell = (name: string, text: string, cost = '{R}'): CardSpec => readCard(name, 'Sorcery', cost, text);
const bear = (name: string, type = 'Bear', pt = '2/2') => readCard(name, 'Creature — ' + type, '{G}', '', pt);
const automatic = (text: string, isSpell = true): boolean => compileText(text, { isSpell }).every((a) => a.conf === 'understood');
const mode = (n: number): Chooser => (p) => (p.body.k === 'modes' ? { k: 'modes', modes: [n] } : undefined);
const purge = spell('Purge', 'Destroy target creature.');

describe('what died or entered this turn (CR 700.4, 608.2h)', () => {
  it('reads kinds, whose they were and how many; not what nobody can say of the dead', () => {
    for (const text of ['Draw a card for each nontoken creature that died this turn.', 'If two or more creatures entered the battlefield under your control this turn, draw a card.',
      'You gain X life, where X is one plus the number of creatures you had enter the battlefield under your control this turn.']) expect([text, automatic(text)]).toStrictEqual([text, true]);
    for (const text of ['If two or more tapped creatures died this turn, draw a card.', 'Draw a card for each creature with a counter on it that died this turn.']) expect([text, automatic(text)]).toStrictEqual([text, false]);
    // An ability that is always on asks the turn's log too, but only for what is printed on them (CR 613.1).
    expect(automatic('As long as another Elf died under your control this turn, ~ has flying.', false)).toBe(true);
    expect(automatic('As long as a creature with power 4 or greater died under your control this turn, ~ has flying.', false)).toBe(false);
  });
  it('counts creatures as they were when they died, by kind and controller', () => {
    const t = playTable({ pools: ['RRRRRR', ''], hands: [[spell('Purge A', 'Destroy target creature.'), spell('Purge B', 'Destroy target creature.'), spell('Purge C', 'Destroy target creature.'),
      spell('Count', 'You gain 1 life for each Elf that died this turn. You gain 10 life for each creature that died under your control this turn. You gain 100 life for each nontoken Human that died this turn.')], []],
    battlefield: [[bear('Mine', 'Elf')], [bear('Theirs', 'Elf'), bear('Other', 'Human')]], libraries: [deck(), deck()] });
    const life = t.life(0);
    t.cast(0, 'Purge A', aimAt(['Mine']));
    t.cast(0, 'Purge B', aimAt(['Theirs']));
    t.cast(0, 'Purge C', aimAt(['Other']));
    t.cast(0, 'Count');
    expect(t.life(0) - life).toBe(112);
  });
  it('"another Human died": not the source, and only this turn', () => {
    const cook = readCard('Cook', 'Creature — Human', '{G}', 'At the beginning of your end step, if another Human died under your control this turn, you gain 5 life.', '1/1');
    const play = (kill: boolean): number => {
      const t = playTable({ pools: ['R', ''], hands: [[purge], []], battlefield: [[cook, bear('Helper', 'Human')], [bear('Far', 'Human')]], libraries: [deck(), deck()] });
      const life = t.life(0);
      t.cast(0, 'Purge', aimAt([kill ? 'Helper' : 'Far']));
      advance(t, mainOf(0, t.sc.state.turn.number));
      return t.life(0) - life;
    };
    expect([play(true), play(false)]).toStrictEqual([5, 0]);
  });
  it('counts what entered under your control, tokens too, though it has left since', () => {
    const t = playTable({ pools: ['GRRR', ''], hands: [[bear('New'), purge, spell('Pair', 'Create two 1/1 red Goblin creature tokens.'), spell('Count', 'You gain 1 life for each creature you had enter the battlefield under your control this turn. You gain 10 life for each nontoken creature that entered the battlefield under your control this turn.')], []], battlefield: [[bear('Old')], []], libraries: [deck(), deck()] });
    const life = t.life(0);
    t.cast(0, 'New');
    t.cast(0, 'Purge', aimAt(['New']));
    t.cast(0, 'Pair');
    t.cast(0, 'Count');
    expect(t.life(0) - life).toBe(13);
  });
});

describe('what a token just created gains or has', () => {
  it('reads only what follows the creating', () => {
    for (const text of ['Create two 1/1 red Goblin creature tokens. They gain haste.', 'Populate. The token created this way gains haste.', 'Create a 1/1 red Goblin creature token. It has "When this token dies, draw a card."']) expect([text, automatic(text)]).toStrictEqual([text, true]);
    for (const text of ['Draw a card. Those tokens gain haste.', 'Draw a card. It has "When this token dies, draw a card."']) expect([text, automatic(text)]).toStrictEqual([text, false]);
  });
  it('each of several copies gains haste and is exiled later', () => {
    const t = playTable({ pools: ['R', ''], hands: [[spell('Order', 'Create two tokens that are copies of target creature you control. They gain haste. Exile them at the beginning of the next end step.')], []], battlefield: [[bear('A')], []], libraries: [deck(), deck()] });
    t.cast(0, 'Order', aimAt(['A']));
    const quick = (): number => t.sc.state.zones.battlefield.filter((id) => chars(t.sc.state, t.sc.lib, id).keywords.includes('haste')).length;
    expect([countNamed(t, 'A'), quick()]).toStrictEqual([3, 2]);
    advance(t, mainOf(0, t.sc.state.turn.number));
    expect([countNamed(t, 'A'), t.sc.find('A').zone]).toStrictEqual([1, 'battlefield']);
  });
  it('what it has is part of the token: a copy of it has it too', () => {
    const t = playTable({ pools: ['RR', ''], hands: [[spell('Make', 'You may create a 0/1 colorless Spawn creature token. It has "Sacrifice this token: You gain 1 life."'), spell('Twin', "Create a token that's a copy of target creature you control.")], []], libraries: [deck(), deck()] });
    t.cast(0, 'Make', (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined));
    t.cast(0, 'Twin', aimAt(['Spawn']));
    const abilities = t.sc.state.zones.battlefield.map((id) => chars(t.sc.state, t.sc.lib, id).abilities.length);
    expect(abilities).toStrictEqual([1, 1]);
  });
});

it('a mode is never chosen twice while the permanent stays (CR 700.2)', () => {
  const kit = readCard('Kit', 'Artifact', '{1}', '{0}: Choose one that hasn\'t been chosen —\n• You gain 1 life.\n• You gain 10 life.');
  const t = playTable({ battlefield: [[kit], []], libraries: [deck(), deck()] });
  const life = t.life(0);
  t.activate(0, 'Kit', 0, mode(1));
  advance(t, mainOf(0, t.sc.state.turn.number));
  const offered: string[][] = [];
  t.activate(0, 'Kit', 0, (p) => { if (p.body.k === 'modes') offered.push(p.body.texts); return undefined; });
  expect(t.life(0) - life).toBe(11);
  expect(() => t.activate(0, 'Kit', 0)).toThrow(/already been chosen/);
});

it('"three or more lands with the same name" (CR 201.2)', () => {
  const map1 = readCard('Map', 'Artifact', '{1}', '{0}: You gain 1 life. Activate only if you control three or more lands with the same name.');
  const play = (names: string[]) => {
    const t = playTable({ battlefield: [[map1, ...names.map((n) => basic('Forest', n))], [basic('Forest', 'Same')]], libraries: [deck(), deck()] });
    const life = t.life(0);
    t.activate(0, 'Map', 0);
    return t.life(0) - life;
  };
  expect(play(['Same', 'Same', 'Same', 'Else'])).toBe(1);
  expect(() => play(['Same', 'Same', 'Else', 'Another'])).toThrow();
});

it('"if X is 5 or more" is the X that was announced (CR 107.3a)', () => {
  const play = (x: number) => {
    const t = playTable({ pools: ['RRRRRRRR', ''], hands: [[spell('Rally', 'Create X 1/1 white Soldier creature tokens. If X is 5 or more, destroy all other creatures.', '{X}{R}')], []], battlefield: [[], [bear('Foe')]], libraries: [deck(), deck()] });
    t.cast(0, 'Rally', (p) => (p.body.k === 'x' ? { k: 'x', x } : undefined));
    return [t.sc.state.zones.battlefield.filter((id) => chars(t.sc.state, t.sc.lib, id).subtypes.includes('Soldier')).length, t.sc.find('Foe').zone];
  };
  expect([play(4), play(5)]).toStrictEqual([[4, 'battlefield'], [5, 'graveyard']]);
  // An X said only by "where X is" is that amount (laterXPlay.test.ts plays it).
  expect(automatic('Draw X cards, where X is the number of lands you control. If X is 5 or more, draw a card.')).toBe(true);
});
