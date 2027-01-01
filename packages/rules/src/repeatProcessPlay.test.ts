import { describe, expect, it } from 'vitest';
import { isAutomatic } from './effects/automatic.js';
import { creature, sorcery } from './testing/scenario.js';
import { playTable, written } from './testing/play.js';

// "Repeat the following process X times", "repeat this process six more times", "you may repeat this process any number of times" (CR 608.2c).

const reads = (text: string): boolean => written('Test Words', 'Sorcery', '{X}{1}', text).extra.map(isAutomatic).join() === 'true';
const costly = (n: number) => Array.from({ length: n }, () => sorcery('Test Page', '{2}'));

describe('reading them', () => {
  it.each([
    ['Repeat the following process X times. Each opponent loses 3 life unless that player sacrifices a nonland permanent of their choice or discards a card.'],
    ["Each opponent may discard a card. If they don't, they lose 3 life. Repeat this process six more times."],
    ['Reveal the top card of your library and put that card into your hand. You lose life equal to its mana value. You may repeat this process any number of times.'],
  ])('%s', (text) => { expect(reads(text)).toBe(true); });
  it.each([
    ['Repeat the following process X times.'],
    ['You lose 1 life. Repeat this process until you draw a land card.'],
    ['You lose 1 life. Repeat this process for each land you control.'],
    ['Repeat this process six more times.'],
  ])('leaves by hand %s', (text) => { expect(reads(text)).toBe(false); });
});

describe('playing them', () => {
  it.each([[0, 20], [1, 17], [3, 11]])('X is %i: life %i', (x, life) => {
    const Storm = written('Test Storm', 'Sorcery', '{X}', 'Repeat the following process X times. Each opponent loses 3 life unless that player sacrifices a nonland permanent of their choice or discards a card.');
    const t = playTable({ hands: [[Storm]], life: [20, 20] });
    t.cast(0, 'Test Storm', (p) => (p.body.k === 'x' ? { k: 'x', x } : undefined));
    expect([t.life(0), t.life(1)]).toStrictEqual([20, life]);
  });

  it('each round is paid or not on its own', () => {
    const Storm = written('Test Storm', 'Sorcery', '{X}', 'Repeat the following process X times. Each opponent loses 3 life unless that player sacrifices a nonland permanent of their choice or discards a card.');
    const t = playTable({ hands: [[Storm], costly(1)], battlefield: [[], [creature('Test Mouse', '{1}', 1, 1)]], life: [20, 20] });
    t.cast(0, 'Test Storm', (p) => (p.body.k === 'x' ? { k: 'x', x: 3 } : p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined));
    expect([t.life(1), t.hand(1).length, t.names(t.sc.state.zones.battlefield)]).toStrictEqual([17, 0, []]);
  });

  it('six more times is seven in all', () => {
    const Lesson = written('Test Lesson', 'Sorcery', '{1}', "Each opponent may discard a card. If they don't, they lose 1 life. Repeat this process six more times.");
    const t = playTable({ hands: [[Lesson], costly(2)], life: [20, 20] });
    t.cast(0, 'Test Lesson', (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined));
    expect([t.life(1), t.hand(1).length]).toStrictEqual([15, 0]);
  });

  it('goes on for as long as the player says so', () => {
    const Greed = written('Test Greed', 'Instant', '{1}', 'Reveal the top card of your library and put that card into your hand. You lose life equal to its mana value. You may repeat this process any number of times.');
    const t = playTable({ hands: [[Greed]], libraries: [costly(8)], life: [20, 20] });
    let asked = 0;
    t.cast(0, 'Test Greed', (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: ++asked < 4 } : undefined));
    expect([asked, t.hand(0).length, t.life(0)]).toStrictEqual([4, 4, 12]);
    expect(t.asked.flatMap((p) => (p.body.k === 'yesNo' ? [p.body.text] : []))[0]).toMatch(/repeat this process/i);
  });
});
