# Casino slot machine plan

**Spec:** `docs/superpowers/specs/2026-12-29-casino-slots-design.md` (values are there).
Branch `feat/casino-slots`, stacked on `feat/player-id`. Executed inline.

## Review Focus
- A bet larger than the balance, or not one of the four: refused, nothing changes.
- Two open copies: free spins and rolls are not spent twice.
- A hand-edited `casino` field: falls back, the rest of the profile stays.
- Closing the screen mid-spin: the result is already saved.
- A spin on an unreadable profile writes nothing (as every change).

## Task 1: rules
`packages/shared/src/progress/casino.ts` (+test), `profile.ts`: `Profile.casino?: {day, used}`,
action `{k:'spin'; bet}`, `ActionResult.spin?: Spin {reels, stake, win, free}`; `freeSpinsLeft(p, now)`.

## Task 2: screen
`packages/client/src/casino/{casino.ts,casino.css}` (+test), `screens.ts` `openCasinoLayer()`,
button in `main.ts`, `docs/PLAYING.md`.

## Task 3: verify
`npm test`, `npm run typecheck`, try it in the browser.
