// The casino's menu, and a hand at the blackjack table.
import { describe, expect, it, vi } from 'vitest';
import { profile, resetLocal, changeLocal } from '../progress/profile.js';
import { asFake } from '../testing/fakeDom.js';
import { useFakeDom } from '../testing/tableKit.js';
import { setMotionLevel } from '../ui/motion.js';
import { openCasino } from './casino.js';
import { openPlinko } from './plinko.js';
import { deal } from './sound.js';

// Every sound, as the games' own timers may ring any of them after a test is done.
vi.mock('./sound.js');

useFakeDom();

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

describe('the casino', () => {
  it('offers the games, plays a hand of blackjack and comes back to the menu', async () => {
    resetLocal();
    changeLocal((p) => void (p.rolls = 100));
    // The deck in order: you A and 3, the dealer 2 and 4.
    vi.spyOn(Math, 'random').mockReturnValue(0.999999);
    const root = document.createElement('div');
    openCasino(root, () => {});
    const el = asFake(root);
    const press = (name: string) => el.find(name, (x) => x.classList.contains(name)).click();
    expect(el.textContent).toContain('Pizza Roll Slots');
    el.find('blackjack', (x) => x.classList.contains('cs-game-blackjack')).click();
    el.find('refill', (x) => x.tagName.toLowerCase() === 'button' && x.textContent.startsWith('Test: add')).click();
    expect(el.textContent).toContain('1,000,100 Pizza Rolls');
    changeLocal((p) => void (p.rolls = 100));
    press('cs-deal');
    await settle();
    expect(profile().rolls).toBe(75);
    expect(el.textContent).toContain('Hit or stand?');
    expect(el.textContent).toContain('Hands played1');
    press('cs-stand');
    await settle();
    // The dealer draws 5 and 6 to 17; your A and 3 make 14.
    expect(el.textContent).toContain('The dealer wins. You lose 25.');
    el.find('back', (x) => x.textContent === '← Back').click();
    expect(el.textContent).toContain('Pizza Roll Slots');
    vi.restoreAllMocks();
  });
});

describe('the slot machines', () => {
  it('are both on the board; opens Ogre Stomp, pays a spin and comes back', async () => {
    resetLocal();
    changeLocal((p) => void (p.rolls = 100));
    const root = document.createElement('div');
    openCasino(root, () => {});
    const el = asFake(root);
    const press = (name: string) => el.find(name, (x) => x.classList.contains(name)).click();
    expect(el.textContent).toContain('Pizza Roll Slots');
    press('cs-game-ogre');
    expect(el.textContent).toContain('Six golden anvils spin the wheel.');
    // Ten on every cell of the last reels: nothing rare.
    vi.spyOn(Math, 'random').mockReturnValue(0.999999);
    press('og-spin');
    await settle();
    expect(profile().casinoStats?.slots?.plays).toBe(1);
    el.find('back', (x) => x.textContent === '← Back').click();
    // Back in the lobby, with the game you left still on the stage and your spin on its record.
    expect(el.find('name', (x) => x.classList.contains('cs-lobby-name')).textContent).toBe('Ogre Stomp');
    expect(el.find('record', (x) => x.classList.contains('cs-lobby-record')).textContent).toContain('Times spun: 1');
    press('cs-lobby-play');
    expect(el.textContent).toContain('Six golden anvils spin the wheel.');
    el.find('back', (x) => x.textContent === '← Back').click();
    vi.restoreAllMocks();
  });
});

describe('higher or lower', () => {
  it('deals once, with the sound of a card', async () => {
    resetLocal();
    changeLocal((p) => void (p.rolls = 100));
    vi.mocked(deal).mockClear();
    const root = document.createElement('div');
    openCasino(root, () => {});
    const el = asFake(root);
    const press = (name: string) => el.find(name, (x) => x.classList.contains(name)).click();
    press('cs-game-hilo');
    press('cs-deal');
    await settle();
    expect(el.textContent).toContain('Higher or lower?');
    expect(el.textContent).not.toContain('Finish the run first.');
    expect(deal).toHaveBeenCalledTimes(1);
  });
});

describe('plinko', () => {
  it('starts a new count after a run whose last balls could not be paid for', async () => {
    resetLocal();
    setMotionLevel('off');
    changeLocal((p) => void (p.rolls = 25));
    const root = document.createElement('div');
    openPlinko(root, () => {});
    const el = asFake(root);
    const press = (words: string) => el.find(words, (x) => x.tagName.toLowerCase() === 'button' && x.textContent === words).click();
    // Every ball wins less than it cost: one of the five is paid for, and the rest are not.
    vi.spyOn(Math, 'random').mockReturnValue(0.1);
    press('5');
    press('Drop 5');
    for (let i = 0; i < 20; i++) await settle();
    expect(profile().rolls).toBeLessThan(25);
    expect(el.textContent).toContain('Not enough Pizza Rolls for that bet.');
    changeLocal((p) => void (p.rolls = 1000));
    press('1');
    press('Drop');
    for (let i = 0; i < 5; i++) await settle();
    expect(el.textContent).not.toMatch(/\d balls:/);
    expect(el.textContent).toContain('of your 25 back');
    setMotionLevel(null);
    vi.restoreAllMocks();
  });
});

describe('billiards', () => {
  it('sets up a practice table and comes back to the floor', () => {
    const root = document.createElement('div');
    openCasino(root, () => {});
    const el = asFake(root);
    el.find('billiards', (x) => x.classList.contains('cs-game-billiards')).click();
    el.find('practice', (x) => x.classList.contains('cs-practice')).click();
    expect(el.textContent).toContain('Player 1 to break. Player 1: point and click.');
    el.find('back', (x) => x.textContent === '← Back').click();
    expect(el.textContent).toContain('Billiards');
  });
});
