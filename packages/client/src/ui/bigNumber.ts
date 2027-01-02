// Life totals and counters after a loop (rules/src/loops.ts) can have sixteen digits: too wide for a
// player's plate or a card. The exact number belongs in the tooltip.
const short = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 2 });

/** 40, 99999, then 1.5M, 9T. */
export const bigNumber = (n: number): string => (Math.abs(n) < 100_000 ? String(n) : short.format(n));
