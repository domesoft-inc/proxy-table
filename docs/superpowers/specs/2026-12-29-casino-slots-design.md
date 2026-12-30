# Casino: slot machine

Approved 2026-12-29, from a playable mockup.

## Intent
Another way to win Pizza Rolls between matches. Slot machines first; other games may follow.

## Goals and non-goals
- Real stakes, and nobody stuck at zero rolls. Matches stay the main way to earn.
- No server, no real money.

## Approaches
- **Bets and daily free spins (chosen).**
- **Free spins only:** cannot lose, not much of a casino.
- **Bets only:** useless with no rolls.

## Design
- A **Casino** button on the main screen, beside Inventory and Match History.
- Three reels, one line. Bets of 10, 25, 50 or 100. Each day 5 free spins at a 25 bet, used first.
- Three alike pay the bet times: pizza roll 250, crown 75, flame 25, cheese 12, pepper 6, cards 6.
  Any two alike pay the bet back. Weights 1, 2, 3, 4, 5, 5 of 20: about 94% comes back in the long run.
- The spin is decided and saved in the profile before the reels stop.
- A day is the computer's own date; changing the clock is accepted.
