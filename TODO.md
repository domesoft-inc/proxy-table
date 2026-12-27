# To do

Open work as of 2026-12-22. Remove an item when it is done; the history is in git.

## Reported 24 December 2026

Being fixed on `bugfix-reports`. Tick an item when its tests pass; remove it when it is merged.

- [x] A two-sided card can be turned over in hand, so both sides can be read.
- [x] Creatures always show their power and toughness in the large badge, on both tables.
- [x] An enchantment or Equipment is visibly chained to the card it is on, whoever's it is.
  - [x] Free table: "Attach to..." puts your card on any permanent.
- [x] Vehicles cannot be crewed in time: with the usual stops the game never stops where crewing
      matters, neither before attacks are declared nor before blocks (`priority.ts`).
- [x] Battles (Sieges) do nothing: no defense counters, no protector, cannot be attacked or damaged,
      never defeated, and "When this Siege enters" is unread.
- [x] Enchantments on other players' creatures (Eriette of the Charmed Apple):
  - [x] "Can't attack you or planeswalkers you control" is unread.
  - [x] "Creatures that are enchanted by an Aura you control" is unread.
  - [x] Goad Auras are unread.
  - [x] Role tokens are never made, and the one-Role rule is missing (CR 111.10, 704.5y).

- [x] Free table: different creatures can attack different opponents.
- [x] Spectators see the players' playmats.
- [x] A keyword compendium: a Keywords tab, and each card's keywords under it.
- [x] The card art on the right can be made bigger.
- [x] Rules table: a Skip button on triggers.

## Reported 24 December 2026, after 0.1.5

- [x] A Match History of finished rules games, on the main screen.
- [x] Everyone is taken back to the main menu after a decided game.
- [x] Finished and abandoned rooms are closed and leave the list at once.
- [x] Watchers choose whose side to look from, see that hand when its player allows it, and see the
  card that player points at (was playtest item 13).

## Spectator mode (asked for 24 December 2026)

- [x] Watchers switch sides by a player's name, can follow the active turn, and come back to the same
  side after a reload.
- [x] Players' pointers are shown to watchers, one or all of them.
- [ ] "Missing playmats" could not be reproduced: watchers saw both mats in every case tried. If it
  happens again, note who was watching, from what (browser or desktop app and its version), and
  whether **Hide other players' playmats** was ticked there.

## Log and Syphon (asked for 25 December 2026)

- Done, not yet released: rules games name the card behind each thing that happens, and say who
  crewed what; card names in the log can be pointed at; the Syphon keyword.
- A free table has no rules, so it cannot say which card affected which.
- Decided: only the spelling "Syphon" is the keyword; "Siphon" on a card is not.

## Group favourites (asked for 25 December 2026)

- Done, not yet released: ringing a player's bell, the large pop-up for cards others play, the glow on
  a newly drawn card, free mulligans in the room settings, the reasons a card cannot be cast (rules
  games), and card backs shown in more places.
- The card back on the end-of-game summary belongs to the scoreboard work.
- [ ] Try them in a real game with the group.

## From playtests (20 and 21 December 2026)

Taken from the group's own notes. Priorities are theirs where they gave one. Causes marked "guess"
have not been looked into yet.

Wanted, in the group's order:
10. Very high: a bell button to ding another player.
11. A played card should pop up large enough that nobody skips past it by mistake.
14. Low: make it obvious which card was just drawn.
15. Low: house rules in the room settings, starting with how many free mulligans.
16. Very low: suggest "keep" or "mulligan" for an opening hand (lands and ramp).
17. Ideas: a playmat slideshow from a folder of pictures; see the table from another player's side
    by clicking their board, or follow whoever's turn it is. (Watchers can now do both; a player
    cannot.)

Already there: a Commander deck check (asked for as "super low priority"). The waiting room of a
rules table and the deck editor both list what makes a deck illegal, including colour identity.
It is advice only and does not yet run for a free table.

## Rules engine

State and design are in `docs/RULES-ENGINE.md`; what the text reader cannot read yet is counted in
`packages/rules/src/text/gaps.ts`.

- Needs a playtest by people. Scripted browser games with the real decks were played on
  22 December; what they found and is still open is in the next list.
- Coverage work is on `feature/engine-coverage`; the plan and its measurements are kept outside the
  repo by whoever runs it. Not built yet: convoke, phasing. Each resolves by hand.
  (Built: cloak, meld, the monarch, the city's blessing and ascend, emblems, Auras on players, and state
  triggers whose effect takes their own source away; any other state trigger resolves by hand.)
- Simplified on purpose (see the stage notes in the design doc): dependencies between continuous
  effects (CR 613.8), distinct targets (601.2c), sagas (714.4), "choose another player" read as
  "choose an opponent".
- Prompt kinds never seen in a real browser: divide, chooseColor, chooseType, confirmReading.
  Unit tests cover them.

Found in the scripted games of 22 December, still open:
1. A static ability written on the same line as a trigger ("As long as ~ has seven or more
   counters, it can't be blocked ...") is asked by hand each time the trigger resolves and never
   enforced. The card file has two abilities on one line; the reader could split them.
2. "As ~ enters, choose an opponent. ~ enters under their control" is unread and nothing is asked:
   the permanent silently enters under its owner (CR 614.12).
3. "As this land enters, choose a color" is never asked, and its "add one mana of the chosen
   color" goes on the stack as a by-hand step (CR 605.3: a mana ability does not use the stack).
4. "Counter target spell. Its controller loses life equal to its mana value": the counter works,
   the amount is asked by hand although the card reads as understood (CR 608.2h).
5. "You may pay {1}. If you do, ..." may still carry out the rest without the payment; the gate
   added for discards and sacrifices does not cover payments (CR 118.12). Check and close.
6. A creature exiled automatically whose return is by hand stays in exile until someone uses a
   fix. Honest, but easy to miss: say so in the prompt.
7. "This spell can't be countered" on a conditional line is asked as a by-hand step at resolution.
8. Card files with hard line breaks inside a sentence leave triggers that never fire.
9. Wording: yes/no prompts say "You may: move a card" where they should quote the card; a trigger
   removed for having no target logs "An ability triggers." with no source; a delayed return
   shows source "?"; the lose confirmation says "Seat 2" (`effects/gameEnd.ts`).
10. The modes prompt offers modes with no legal target and refuses only after Confirm.
11. A rules room refuses to start with one player while the waiting room suggests it can.
12. A rules game has no token menu ("More" holds dice, coin and concede only); tokens come from
    the fix window.
- A long random run once reported "newId: the generator keeps repeating itself" while casting
  (seed 144 of a 300-game scan, before the last fixes). Not reproduced since; not explained.
- Client: after a whole-library look fix the search panel returns on every library change until a
  shuffle fix; no yield action ("pass until something happens" stands in); the lobby summary and
  the deck report use different words; little animation.
- `npm test` takes about 25 s now, up from about 7 s. The property tests are the bulk.

## Server

1. Behind Tailscale Funnel every visitor reaches the server from 127.0.0.1, so everyone on the public
   link shares the 20-socket and 10-rooms-a-minute limits. Add `TRUST_LOOPBACK_PROXY`, an opt-in
   that trusts `X-Forwarded-For` when the connection comes from loopback (tailscale sets it in
   `ipn/ipnlocal/serve.go`, `addProxyForwardedHeaders`). Check it with a real Funnel.
2. `soloRoomTtlMs` (5 minutes) and `maxPlaymatBytesPerRoom` (about 1.4 MB) have no environment
   setting. Add them to `config.ts` and to the Host settings table in docs/PLAYING.md.
3. `applyMessage` could report whether anything changed, so the server need not hash every view.
4. Transforming to the original face by its ref leaves the card marked as transformed
   (`transform.ts`).
5. Someone with the link can still fill the 64 MB playmat allowance with dozens of open rooms.
6. The server log does not say where a token went, so an opponent's exiled token plays the
   "destroyed" sound.

## Client

1. At 1366x768 with four players the "You are revealing" banner covers opponents' names and Attack
   buttons until closed (`ui/styles.css`, `.reveal-banner`).
2. At 1366x768 the "tax N" badge is cut off in your own Command box (`.badge.tax`).
3. The look panel overlaps an opponent's pile buttons in the two-player layout.
4. After a refused action the log can stop following new lines until scrolled down (`ui/chat.ts`).
5. The "tokens.xml was not found" warning shows on every join screen: show it once, less loudly.
6. The demo (`?demo`) imports server source.

## Card data

1. Seven cost symbols from joke sets do not parse; those cards glow yellow.
2. Cards whose mana the app can't read need "Set what this taps for…" (list in docs/PLAYING.md).

## Needs a person

Decisions for Tyler:
- May a player act on an opponent's public cards (tap, take control)? The server refuses today,
  which the design's "never say no" rule forbids.
- Pass turn: the design says anyone may pass with the active player's confirmation; the code lets
  only the active player pass (anyone, if that player is disconnected).
- What a bare `{P}` cost means. Today: any one mana, or 2 life.
- Whether a name alone should stay enough to take back a disconnected seat (it shows that hand). With the
  room list, anyone who can open the address sees every room and its players' names.
- Watching a free table: the watcher's table is the ordinary one with the own area and the controls
  hidden by CSS; a rules table watched in a 480-pixel window is cramped.
- Whether uploaded playmats break the "no art on the server" rule.
- Whether the client should be hostable apart from the server.

Data:
- The real-data tests have only run against stand-in decks and without `tokens.xml`. Run them once
  against a full Cockatrice folder.
- Mickey Mouse Ring has no picture. Konahrik the Warlord 1 and 2 pictures look swapped.
- Tyler's Treasure, Food and Athlete tokens aren't linked from the cards that make them.

Hands-on:
- A real playtest with three or four people; sounds by ear; touch; Chrome's own folder window on
  Windows; building and running `ProxyTable.exe`; play over the Tailscale link; reconnect after a
  real sleep.
