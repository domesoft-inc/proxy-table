// The casino's menu, and a hand at the blackjack table.
import { describe, expect, it, vi } from 'vitest';
import { profile, resetLocal, changeLocal } from '../progress/profile.js';
import { asFake } from '../testing/fakeDom.js';
import { useFakeDom } from '../testing/tableKit.js';
import { openCasino } from './casino.js';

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
    expect(el.textContent).toContain('Slot machine');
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
    expect(el.textContent).toContain('Slot machine');
    vi.restoreAllMocks();
  });
});

describe('the slot machines', () => {
  it('lists both, opens Ogre Stomp, pays a spin and comes back', async () => {
    resetLocal();
    changeLocal((p) => void (p.rolls = 100));
    const root = document.createElement('div');
    openCasino(root, () => {});
    const el = asFake(root);
    const press = (name: string) => el.find(name, (x) => x.classList.contains(name)).click();
    press('cs-game-slots');
    expect(el.textContent).toContain('Pizza Roll Slots');
    press('cs-game-ogre');
    expect(el.textContent).toContain('Six golden anvils spin the wheel.');
    // Ten on every cell of the last reels: nothing rare.
    vi.spyOn(Math, 'random').mockReturnValue(0.999999);
    press('og-spin');
    await settle();
    expect(profile().casinoStats?.slots?.plays).toBe(1);
    el.find('back', (x) => x.textContent === '← Back').click();
    expect(el.textContent).toContain('Ogre Stomp');
    el.find('back', (x) => x.textContent === '← Back').click();
    expect(el.textContent).toContain('Battleship');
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
