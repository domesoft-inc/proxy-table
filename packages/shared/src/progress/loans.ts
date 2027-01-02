// The loan shark: money at once, a fee on top, and half as much again every quarter of an hour. Pure;
// `now` is milliseconds, and nothing is added up until somebody asks.

export const LOAN_MS = 15 * 60 * 1000;
/** What a debt is multiplied by every `LOAN_MS`. */
export const LOAN_GROWS = 1.5;
/** A debt stops growing at so many times what was lent: after that it is only a question of knees. */
export const LOAN_MOST = 50;
export const LOANS = [
  { id: 'pocket', name: 'Pocket change', lend: 100, fee: 0.25 },
  { id: 'favour', name: 'A small favour', lend: 500, fee: 0.3 },
  { id: 'serious', name: 'Serious dough', lend: 2_500, fee: 0.35 },
  { id: 'roller', name: 'High roller', lend: 10_000, fee: 0.4 },
  { id: 'knees', name: 'Both kneecaps', lend: 50_000, fee: 0.5 },
] as const;
export type LoanId = (typeof LOANS)[number]['id'];
export const loanKind = (id: unknown): (typeof LOANS)[number] | undefined => LOANS.find((l) => l.id === id);

export interface Loan {
  id: LoanId;
  /** What is owed since `at`, without what has grown on it. */
  owed: number;
  at: number;
  /** When it was taken. */
  from: number;
}
export const loanStart = (id: LoanId): number => Math.ceil(loanKind(id)!.lend * (1 + loanKind(id)!.fee));

const grown = (loan: Loan, now: number): number => Math.max(0, Math.floor((now - loan.at) / LOAN_MS));
/** What a loan comes to now. */
export function owedOn(loan: Loan, now: number): number {
  const most = loanKind(loan.id)!.lend * LOAN_MOST;
  if (loan.owed >= most) return loan.owed;
  // No more steps than reach the top, however long ago it was.
  return Math.min(most, Math.ceil(loan.owed * LOAN_GROWS ** Math.min(40, grown(loan, now))));
}
export const debtOf = (loans: readonly Loan[] | undefined, now: number): number => (loans ?? []).reduce((sum, l) => sum + owedOn(l, now), 0);
/** Milliseconds until it grows again; 0 when it has stopped growing. */
export const growsIn = (loan: Loan, now: number): number => (owedOn(loan, now) >= loanKind(loan.id)!.lend * LOAN_MOST ? 0 : LOAN_MS - (Math.max(0, now - loan.at) % LOAN_MS));

/** An hour after a loan is taken he no longer waits to be paid: a visit to the casino costs half the purse. */
export const LATE_MS = 60 * 60 * 1000;
export const isLate = (loan: Loan, now: number): boolean => now - loan.from >= LATE_MS;

/** Pays `amount` off one loan, as much of it as there is; what is left goes on growing from the same quarter of an hour. Returns what was taken. */
export function payOff(p: { rolls: number; loans?: Loan[] }, id: LoanId, amount: number, now: number): number {
  const loan = p.loans?.find((l) => l.id === id);
  if (!loan) return 0;
  const owed = owedOn(loan, now);
  const paid = Math.min(Math.floor(amount), owed, p.rolls);
  if (!(paid > 0)) return 0;
  p.rolls -= paid;
  const rest: Loan = { ...loan, owed: owed - paid, at: loan.at + grown(loan, now) * LOAN_MS };
  p.loans = p.loans!.flatMap((l) => (l.id !== id ? [l] : rest.owed ? [rest] : []));
  if (!p.loans.length) delete p.loans;
  return paid;
}

/** What his boys take at the door: half the purse, for the loans that are late, the oldest first. */
export function shakeDown(p: { rolls: number; loans?: Loan[]; shaken?: number }, now: number): number {
  const late = (p.loans ?? []).filter((l) => isLate(l, now)).sort((a, b) => a.from - b.from);
  // Once an hour at the most, however often you go in and out.
  if (!late.length || (p.shaken !== undefined && now >= p.shaken && now - p.shaken < LATE_MS)) return 0;
  let left = Math.floor(p.rolls / 2);
  let took = 0;
  for (const { id } of late) {
    const paid = payOff(p, id, left, now);
    left -= paid;
    took += paid;
  }
  if (took) p.shaken = now;
  return took;
}

/** After going bankrupt he lends nothing for so long. */
export const BROKE_MS = 7 * 24 * 60 * 60 * 1000;

/** Loans from a saved profile. */
export function loansOf(raw: unknown): Loan[] {
  const seen = new Set<string>();
  return (Array.isArray(raw) ? raw : []).flatMap((l: unknown): Loan[] => {
    const { id, owed, at, from } = (l && typeof l === 'object' ? l : {}) as Record<string, unknown>;
    if (!loanKind(id) || seen.has(id as string) || !Number.isSafeInteger(owed) || (owed as number) <= 0 || typeof at !== 'number' || !Number.isFinite(at)) return [];
    seen.add(id as string);
    return [{ id: id as LoanId, owed: owed as number, at, from: typeof from === 'number' && Number.isFinite(from) ? from : at }];
  });
}
