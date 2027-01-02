import { describe, expect, it } from 'vitest';
import { BROKE_MS, LATE_MS, LOANS, LOAN_MOST, LOAN_MS, debtOf, growsIn, loanStart, owedOn } from './loans.js';
import { applyAction, freshProfile, normalizeProfile, type Profile, type ProfileAction } from './profile.js';
import { rank, readCard, scoreCard } from './scores.js';

const random = (): number => 0.5;
const T = 1_800_000_000_000;
const act = (p: Profile, action: ProfileAction, now = T): ReturnType<typeof applyAction> => applyAction(p, action, now, random);

describe('the loan shark', () => {
  it('lends at once, with a fee on top, each loan once', () => {
    const p = freshProfile();
    expect(act(p, { k: 'borrow', loan: 'favour' }).ok).toBe(true);
    expect([p.rolls, debtOf(p.loans, T)]).toEqual([500, 650]);
    expect(act(p, { k: 'borrow', loan: 'favour' }).ok).toBe(false);
    expect(act(p, { k: 'borrow', loan: 'pocket' }).ok).toBe(true);
    expect(act(p, { k: 'borrow', loan: 'nothing' as 'pocket' }).ok).toBe(false);
    expect(normalizeProfile(JSON.parse(JSON.stringify(p))).loans).toEqual(p.loans);
  });

  it('adds half as much again every quarter of an hour, to every loan, up to a limit', () => {
    for (const { id, lend } of LOANS) {
      const loan = { id, owed: loanStart(id), at: T, from: T };
      expect(owedOn(loan, T + LOAN_MS - 1)).toBe(loan.owed);
      expect(owedOn(loan, T + LOAN_MS)).toBe(Math.ceil(loan.owed * 1.5));
      expect(owedOn(loan, T + 4 * LOAN_MS)).toBe(Math.ceil(loan.owed * 1.5 ** 4));
      expect(owedOn(loan, T + 1e12)).toBe(lend * LOAN_MOST);
      expect([growsIn(loan, T + LOAN_MS * 1.5), growsIn(loan, T + 1e12)]).toEqual([LOAN_MS / 2, 0]);
      // A clock put back takes nothing off.
      expect(owedOn(loan, T - 1e9)).toBe(loan.owed);
    }
  });

  it('takes part of a debt, and the rest goes on growing at the same minute', () => {
    const p = freshProfile();
    act(p, { k: 'borrow', loan: 'favour' });
    const later = T + LOAN_MS + 60_000;
    expect(act(p, { k: 'repay', loan: 'favour', amount: 475 }, later)).toEqual({ ok: true, prize: 475 });
    expect([p.rolls, debtOf(p.loans, later)]).toEqual([25, 500]);
    expect(debtOf(p.loans, T + 2 * LOAN_MS)).toBe(750);
    p.rolls = 5000;
    act(p, { k: 'repay', loan: 'favour', amount: 1e9 }, T + 2 * LOAN_MS);
    expect([p.rolls, p.loans]).toEqual([4250, undefined]);
    for (const amount of [-5, 0, NaN]) expect(act(p, { k: 'repay', loan: 'favour', amount }).ok).toBe(false);
  });

  it('sends his boys to the door after an hour, for half the purse, and not twice in an hour', () => {
    const p = freshProfile();
    act(p, { k: 'borrow', loan: 'serious' });
    expect(act(p, { k: 'shakeDown' }, T + LATE_MS - 1).prize).toBe(0);
    expect(act(p, { k: 'shakeDown' }, T + LATE_MS).prize).toBe(1250);
    expect(act(p, { k: 'shakeDown' }, T + LATE_MS + 5000).prize).toBe(0);
    expect(p.rolls).toBe(1250);
  });

  it('lets you go bankrupt when he is after you, and lends nothing for a week', () => {
    const p = freshProfile();
    act(p, { k: 'borrow', loan: 'roller' });
    expect(act(p, { k: 'bankrupt' }).ok).toBe(false);
    expect(act(p, { k: 'bankrupt' }, T + LATE_MS)).toEqual({ ok: true, prize: 10_000 });
    expect([p.rolls, p.loans]).toEqual([0, undefined]);
    expect(act(p, { k: 'borrow', loan: 'pocket' }, T + LATE_MS + BROKE_MS - 1).ok).toBe(false);
    expect(act(p, { k: 'borrow', loan: 'pocket' }, T + LATE_MS + BROKE_MS).ok).toBe(true);
  });
});

describe('the monitors', () => {
  it('count what each game is about', () => {
    const p = freshProfile();
    p.casinoStats = { roulette: { plays: 3, spent: 100, gained: 20 }, hoops: { plays: 2, spent: 60, gained: 0, best: 77 }, gridiron: { plays: 9, spent: 270, gained: 0, best: 2400 }, mines: { plays: 4, spent: 0, gained: 50, money: 2 } };
    act(p, { k: 'won', game: 'chess' });
    act(p, { k: 'won', game: 'chess' });
    act(p, { k: 'borrow', loan: 'pocket' });
    // A score made when the game still paid for clicking is no score any more.
    expect(scoreCard(p, T)).toEqual({ roulette: -80, hoops: 77, mines: 2, chess: 2, shark: 125 });
    expect(normalizeProfile(JSON.parse(JSON.stringify(p))).wins).toEqual({ chess: 2 });
    expect(act(p, { k: 'won', game: '__proto__' }).ok).toBe(false);
  });

  it('put the winners on top and who lost the most below', () => {
    const players = [['Ann', 50], ['Bob', -900], ['Cy', 700], ['Di', -20], ['Ed', 0]].map(([name, v]) => ({ name: name as string, card: { slots: v as number, hoops: v as number } }));
    expect(rank('ogre', players, 2)).toEqual({ best: [{ name: 'Cy', value: 700 }, { name: 'Ann', value: 50 }], worst: [{ name: 'Bob', value: -900 }, { name: 'Di', value: -20 }] });
    expect(rank('hoops', players)).toEqual({ best: [{ name: 'Cy', value: 700 }, { name: 'Ann', value: 50 }], worst: [] });
  });

  it('take nothing from another player that is no card', () => {
    expect(readCard({ slots: -5, chess: 2 })).toEqual({ slots: -5, chess: 2 });
    for (const bad of [null, [], 'x', { slots: 1.5 }, { slots: '5' }, { 'Bad Name': 1 }, Object.fromEntries(Array.from({ length: 121 }, (_, i) => [`k${i}`, 1]))]) expect(readCard(bad)).toBeNull();
  });
});
