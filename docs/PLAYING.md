# Playing Proxy Table

Proxy Table is an online card table for your homemade cards. One friend, the **host**, runs the game
server; everyone else joins. It shuffles, draws, untaps, keeps life totals and shows what you can cast.
At a **Free table** it never stops you from making a play. At a **Rules table** the game also runs the
rules, and you can still put anything right by hand.

The group plays with the **Windows app**.

## The Windows app

1. Download the setup file from the [Releases page](https://github.com/domesoft-inc/proxy-table/releases)
   and run it. Windows warns that the program is not signed: choose **More info**, then **Run anyway**.
2. The first time, press **Download** to get the group's cards. If you already have them in Cockatrice,
   press **I already have these in a Cockatrice folder** and only what differs is downloaded.
3. Type your name. The app looks for whoever is hosting and shows the list of rooms.

You do not need Cockatrice, and you have no folder to look after: each time it starts, the app fetches
new and changed cards. **Re-scan cards** on the main menu does the same without a restart. When a new
version is out, the app offers it: press **Update and restart**. Afterwards it shows what changed, once;
**What's new** on the main menu shows it again.

**Hosting from the app.** If nobody is hosting, press **Host a game** on the main menu. It needs
Tailscale, a free program, with an account of your own; the app tells you each step. Friends who only
play do not need it. Keep the app open while you play: the server stops when it closes. The first time,
send the address it shows to whoever keeps the group's card folder, so that everyone's app finds you.
Until then friends can type it under **Use a different address**.

**What the host receives.** The host's app only receives your name, your chat messages, the names, set
codes and collector numbers of cards, and the playmat picture you choose. At a rules table it also gets
the rules text of your deck's cards. Card pictures never leave your computer.

## Decks and commander

- Decks come from two places: the `decks` folder of your Cockatrice folder (decks in sub-folders are not
  listed), and the decks you built in this app's deck editor (see "Building decks" below). The ones you
  built here are marked "My deck".
- Pick your deck from the list (type in the search box to find it by its name or its commander's). Each
  deck shows its commander (with its picture when you have one), card count and colours. If it has a commander zone, the commander
  is filled in. Otherwise choose one from the list, or play without. You can have up to 4.
- Side boards and token lists are not used. A deck can hold up to 400 cards. A commander that is also in the deck list is counted once.
- Cards missing from your card database are counted on the deck ("1 missing"), named once you pick it,
  and show as placeholders.

## Building decks

The **Deck editor** button on the main menu opens a deck builder that works like Cockatrice's visual
deck editor. It uses the cards the app downloaded: the normal card database and your group's
custom sets.

**Where your decks are kept.** Decks you build here are saved by the app, on this computer, as
"My decks". They save by themselves a moment after every change. Nothing is ever written into a
Cockatrice folder by itself. To move a deck to another computer or into Cockatrice, press **Export .cod**
and choose where to save it. **Export all**, under "Open…", saves every deck into a folder you pick.

**Your decks as files.** Every deck you save is also written as a `.cod` file, in the app's own folder. Under
"Open…", **Open folder** shows you the files, and **⋯** beside a deck, then **Show file in folder**, shows
that one. To have them somewhere else, press **Choose another folder…**. It works the other way too: put
a `.cod` file in that folder and it shows up in My decks when you next come back to the app. Edit a file
there and its deck takes the change (**Undo** takes it back). If you also changed that deck in the app, the
file becomes a second deck, so that neither is lost. The app never writes over or removes a file you put
there yourself: if you change that deck in the app, it writes its own copy beside yours. Deleting a deck
removes the file the app wrote for it, unless you have edited it since. **Use the app's own folder** goes
back, and leaves the files in the other folder where they are.

Older versions kept these copies in **Proxy Table Decks** in your Documents without asking. The app no
longer uses that folder. Your decks are all still in the app, so you can delete it if you do not want
the files, or choose it as your folder for copies to go on as before.

**The screen** has three parts, with bars between them that you can drag:

- On the left, four tabs: **Visual Deck View** (your deck as cards in columns), **Visual Database
  Display** (every card you can add), **Deck Analytics** and **Sample Hand**.
- In the middle, **Card Info**: the picture and full text of the card you are pointing at, its other
  side if it has one, the tokens it makes, every printing of it, and whether a rules game plays the
  card for you.
- On the right, **Deck**: the name, the commander, and the list.

In a narrow window the three parts become tabs (Cards, Card, Deck).

**Hiding what you don't use.** The **View** button lists the card panel, the deck panel and every tab.
Untick one to hide it, and tick it to bring it back. **Cut Helper**, **Flashcards** and **Combos**
start unticked. **Reset layout** puts everything back as it started.

**Finding cards.** Type part of a name in the search box. The buttons under it narrow the list by
colour, name, type, set, and anything else ("Filters"). "Custom only" shows only your group's own
cards, "No tokens" hides tokens, and "Fits commander" hides cards outside your commander's colours. The
**?** button lists the search shortcuts, for example `t:creature c:rg mv<=3` for red or green creatures
that cost three or less. The **Table** / **Visual** button switches between a list and pictures.

**Adding cards.**

- In the list: double-click a card, or move with the arrow keys and press **Enter**. **Ctrl+Enter** or
  **Shift+Enter** adds to the sideboard. **+** and **-** add and remove a copy.
- In the pictures: click adds one, right-click removes one, Ctrl+click is for the sideboard.
- Or drag a card onto the deck.
- In the Visual Deck View, the box at the top adds a card by name.
- To let go of the selected card, click it again, click an empty spot, or press **Esc**.

**The commander.** Select a card and press **Commander**, or drag it onto the Commander box. A second
box appears for a partner. The big number shows how many cards you have out of 100, counting the
commander.

**The deck list.** Each card has **−** and **+**, and you can type the number of copies. **Swap** moves
a card between the main deck and the sideboard; right-click a card for more (maybeboard, set as
commander, remove). The "Maybeboard" is for cards you are still thinking about: it is kept with the deck
in this app but is not played. "Group by" and "Sort" change how the list is arranged.
**Undo** and **Redo** (Ctrl+Z, Ctrl+Y) step through your changes, and **History** lists them.

**Deck Analytics** shows the mana curve, how many coloured mana symbols your cards ask for against how
many lands make each colour, card types, average mana value and land count. The **Commander deck check**
tells you in plain words about a deck that is not 100 cards, has two copies of a card, or has cards
outside your commander's colours. It also says when a card of the deck can bring in a card from outside the
game, and what our house rule allows then. It is advice only: you can save and play any deck. The box above
the keywords narrows them to one card type. "In a rules game" counts how many of your cards the rules table
plays for you, partly, or leaves to you.

**Tokens** (in the tokens tab) lists what your deck can make. Pick the art you want, or **Random** for a
different art on each token you make.

**Sample Hand** draws seven cards from the deck so you can see what an opening hand looks like, and
works out the chance of drawing a card.

**Cut Helper** shows two cards of your deck at a time. Keep one and a copy of the other moves to the
maybeboard, until the deck is down to the size you set. Undo brings a card back.

**Flashcards** shows a card's name; say what it does, then press **Show answer**. Cards you did not
know come round again.

**Combos** is where you name cards that work together and see the chance of having drawn them all by
each turn. Combos are kept on this computer, for each deck, and are not part of an exported file.

**Opening, importing and exporting.**

- **Open…** lists My decks and the decks in your Cockatrice folder. Opening a Cockatrice deck makes a
  copy in My decks; the file in the folder is never changed. Here you can also duplicate, export or
  delete a deck (the ⋯ button beside it). Each deck shows its banner card, or else its commander, and
  you can search by deck or commander name.
- **Import…** takes a pasted list (lines like `1 Card Name`, with optional headings Commander, Deck,
  Sideboard) or a `.cod` or `.txt` file. If a name is not in your card database you are shown the
  closest names to pick from.
- **Export .cod** saves the deck as a Cockatrice deck file, where you choose. **Copy as text** gives the list as text
  to paste somewhere else.

**Playing a deck you built.** Nothing more to do: when you join a room, My decks are in the deck list
next to the Cockatrice ones.


## Create, join or watch a room

After your cards have loaded you see the **list of rooms** on this server. It updates by itself:
there is nothing to reload, and no code to type or pass on. Everyone connected to the same host
sees the same list.

Each room shows its name, whether it is a **Free table** or a **Rules table**, who the host is, how many
of the 4 seats are taken and by whom (a crossed-out name is a player who is disconnected), how many
people are watching, whether it is **Waiting to start** or **In progress**, and how long ago it was made.

1. Type **your name**. It is remembered for next time. No two players in a room can have the same name.
2. To start a new room, press **Create room** at the top. Choose **Free table** or **Rules table**, give
   the room a name if you like (otherwise it is called "*your name*'s room"), and press **Create room**.
   You are now in its waiting room as the host, and your friends see the room appear in their list.
3. To play in a friend's room, press **Join** on its row. Join is there while a seat is free and the
   game has not started.
4. To only look, press **Watch** on any row, started or not. You need no name and no deck. A watcher
   sees what every player at the table can see: no hands, no library cards, no face-down cards. A
   watcher cannot move anything or write in the chat. Up to 8 people can watch a room, and the players
   see "2 watching" at the top.

   At the top of the side panel a watcher can choose **View**: press a player's name there, or on the
   table, to see the table from their side; you start on the first player's side. On a free table
   **Whole table** shows nobody's side. You see that player's hand, and the menus and windows they
   open, unless they turn that off (below). A see-through pointer with their name shows where
   their mouse is, and the card they point at is lit up and shown large beside it.

   Boxes under **Spectator controls**:
   - **Show their menus and windows:** on unless you untick it.
   - **Large card preview:** shows the card they point at as large as your own. On unless unticked.
   - **Show all player cursors:** everyone's pointer at once, not only the player you are watching.
     On **Whole table** tick this to see any pointers.
   - **Auto-follow active turn:** the view moves to whoever's turn it is as each turn starts. Pick
     another player and you stay with them until the next turn.

   Reloading the page brings you back to the same room and side.
5. In the waiting room, pick your deck. Each player has a plate that shows **Deck chosen** or
   **Choosing a deck…**, whether they are connected, and their commander's card (point at it to see
   it larger); the line beside
   **Ready up** says whom it is waiting for. The top of the waiting room names the room and its host.
   If the host leaves before the start, the next player becomes the host.
6. In the waiting room anyone can change the **game settings**, and everyone sees them:
   - **Starting life:** 20, 30 or 40. It is 40 unless changed.
   - **Untap automatically** at the start of a turn, and **draw automatically** in the draw step. Both
     are on.
   - **The first player skips the first draw:** on, until someone unticks it.
7. When you have a deck, press **Ready up**. The game starts by itself once **everyone** has. Choosing
   another deck takes back your Ready, and changing a setting takes back everyone's. There is a
   **Room chat** beside the settings, a **Deck editor** button at the top (its menu has **Send to a
   player…**, which opens a box to tick any number of players and decks), and a **Chat** tab at the table next to **Log**. Rooms hold up to 4 players, and nobody new
   can take a seat after the start (they can still watch). The room stays in the list as
   **In progress**. You can start alone to try things out.

**What watchers see of your hand.** Watchers see your hand, your side panel (log, chat and
card) and the windows you open, with your mouse over them, the cards you drag and the cards you
enlarge, including a search of your library. It is on from the start. To stop it, untick **Let
watchers see my hand, side panel and open windows** under **Settings**, **Gameplay**, **Watchers**; it
takes effect at once and stays off until you tick it again. The log tells the table when a hand is
shown or hidden, and your hand says **Watchers can see your hand** while somebody is watching. Anyone
can watch a room without a name, so an opponent who opens a second window could read your hand while
it is ticked. Watchers can always see where your mouse is on the table and which table card it
is on, but not which card in your hand unless the box is ticked.

**When a player is out** (no life, 10 poison, or 21 damage from one commander; in a rules game, when
the game says so) their side of the table is struck through in red with their name, then slowly
closes while the others grow into its place. Press their
**Out:** label at the top of the board to look at their cards again.

**Leave room** (in a game: **Leave**) always brings you back to the list of rooms.

The waiting room also shows a link that opens the game straight at that room. With your name already
known it walks right in; otherwise it marks the room in the list.

If something goes wrong:

- A dropped connection reconnects by itself. So does the table after your computer sleeps or the
  network comes back.
- Reloading the page brings you back to your seat. If you type a different name when you come back,
  your seat takes the new name (unless another player in the room already has it).
- If a room refuses you (it is full, or the name is taken), you go back to the list of rooms with the reason.
- If the host restarted the program, the old rooms are gone. You are back on the list of rooms with a
  note saying that the room is no longer open; create a new one.
- After the start, if you closed the app or it crashed, open it again and type the
  **same name**. Your room now has a **Rejoin** button: press it. You don't need your deck. The log tells everyone that your seat was
  rejoined from a new browser. Anyone who can open the game's address and types your name could do this
  while you are disconnected, so give the address only to friends.
- If it says you are still connected, the server hasn't noticed yet that you left. Close other tabs of
  the game, wait a minute and try again.
- Before the start, **Leave room** gives up your seat, and a seat whose player has been disconnected for
  60 seconds is freed. So if you dropped out before the start, just join again as usual (if the room
  says it is full, wait a minute). After the start your seat is kept while someone else is still in the game:
  press **Leave**, and the room in the list has a **Rejoin** button for you.
- If the player whose turn it is has disconnected, anyone can press **Pass turn** for them. The log says it
  was done for a disconnected player.
- A room with no player connected disappears from the list at once. If everyone pressed **Leave**, it is
  closed there and then. If the connections just dropped, a game that has started waits five minutes so
  that reloading the page, or a computer that went to sleep for a moment, still gets you back. A room
  that has not started yet waits only two minutes, and each seat in it is freed after 60 seconds as above.
- A rules game that has been decided leaves the list at once. Closing your rewards (**Continue**) shows
  the table again, with a bar at the top that takes you home: press **Back to the main menu**, or it
  goes by itself after a minute. If the result is wrong, press **Stay at the table** and put it right
  with a fix.
- To play another game, everyone leaves and someone creates a new room.

## Playing against the computer (J.A.R.V.I.S.)

Nobody online, and a deck to try? Press **Play against J.A.R.V.I.S.** on the first screen. That opens
a **Rules table** with him in the second seat. He brings his own deck. Pick yours and press
**Ready up**.

This game runs on your own computer, so it **needs no server**: nobody has to be hosting. Nobody else
can join or watch it, and it is not saved: if you leave or reload the page, it is gone. To have friends
watch or join, open a room as described above.

**Only two or three of you tonight?** Open a **Rules table** as usual, let your friends join, and press
**Play against J.A.R.V.I.S.** in the waiting room before the start. He takes the empty seat. He lays out one of the built-in playmats, and anyone watching can see his
hand unless the host closes it.

In the waiting room the host has a **Computer player** box:

- **His deck.** Most often he builds a new one from your card library, and now and then he plays a
  preconstructed deck. The box says which, and who leads it. **Another of his own** makes him pick
  again. **Copy my deck** gives him yours, and **Choose another deck** any deck in your list.
  If your deck folder has files whose names start with `J.A.R.V.I.S. plays ` (for example
  `J.A.R.V.I.S. plays Goblins.cod`), he often picks one of those.
- **His playmat** is one of the built-in ones, picked at random. To give him others, make a folder called `playmats` beside `decks`
  in your card folder and put pictures there whose names start with `J.A.R.V.I.S. ` (for example
  `J.A.R.V.I.S. city.png`). He takes one of them each time he sits down. Everyone at the table sees it.
- **Plays:** **Gentle** misses things and takes his time; **Steady** plays as well as he can.
- **Makes remarks:** untick it if you would rather he kept quiet.
- **Watchers see his hand:** on unless the host unticks it. Anyone who presses **Watch** on the room
  can sit behind him: they press his name under **View** and see the table from his side, with the
  cards in his hand. It never shows them
  anyone else's hand. His plate says **Open hand**, so the whole table knows. Untick it when it
  matters: a player could watch in a second window.
- **Add another computer player** seats one of his colleagues as well (Veronica,
  E.D.I.T.H. or F.R.I.D.A.Y.), to test a deck in a pod. They play as he does, and each can have her own
  decks and mats: `Veronica plays Faeries.cod`, `Veronica roses.png`. **Remove** frees the seat.

In a room on the server, friends can still join a free seat before the start, or watch.

Good to know:

- He cannot see your hand or your library. He sees what a person in his seat would.
- **Cosmetics.** Each computer player wears a card back, borders, effects and emotes picked at random
  from everything in the Store. It has no level, no challenges and no XP of its own.
- **Personality.** Each one gets its own at random; you cannot pick it. Some are kind, some are **very
  rude**: rude, mean and evil ones swear at you. They answer the chat, and each other.
- **Personalities**, **Bot chat** and **Bot cosmetics** can each be turned off.
- **Your own lines (desktop app):** put a text file named `bot-lines.txt` in the group's shared card
  folder to give computer players more to say. `docs/bot-lines.example.txt` shows how to write it. It can be as
  big as you like: the app only reads small random pieces of it when you add a computer player, so
  nobody downloads the whole file. It needs an internet connection; without one, the built-in lines
  are used.
- None of this changes how they play; only **Plays: Gentle / Steady** does.
- After a game everyone, watchers too, can open each player's XP receipt, with levels by the names.
  For a computer player they see how its game went (damage dealt, cards drawn and so on) instead.
- Alone against computer players it is practice: no XP, no Pizza Rolls, no challenges, and nothing in
  your match history. As soon as **two people** play, the game counts for both of them, however many
  computer players fill the other seats. Finished games count in the deck editor's **Record** tab, where
  you can show or hide games against the computer.
- If the table waits on you for a long time a computer player may ring your bell, now and then. Not when
  it is told to be quiet.
- He never does anything by hand. When one of **his** cards has a part the game cannot do itself, that
  part is not done, and he says so in the log each time: which card, and the words that were left
  out. If you care, do it for him with a fix. When the game is unsure how to read one of his cards,
  he does not use that reading: the card then counts as one to do by hand. Your own cards that need
  a hand work as they always do.
- He needs a Rules table.

### J.A.R.V.I.S. and Veronica in the commentary booth

Any Rules table can have two commentators, with or without computer players. J.A.R.V.I.S. calls the big plays, and
Veronica says what everybody is thinking. The host ticks **J.A.R.V.I.S. and Veronica commentate this game** in the
waiting room, or during the game under **Settings**, **Display and Sound**, **Commentary**.

- You hear them, and read them along the top of the table. Everyone gets the same lines at the same time, watchers too.
- Names of players and cards are written and not spoken.
- They remember the game: who started it, who owes whom, and who was nearly dead when they won.
- **They swear.** **Keep it clean** stops that.
- They only know what the whole table can see. They never give away a hand.
- Nobody has to wait for them: small plays go unmentioned, and if a lot happens at once they pick the best of it.
- Each player can turn off **Hear their voices** or **Show what they say** in the same place. **Commentary** under
  **Sound** sets how loud they are.

## Your profile: level, Pizza Rolls and chests

Your level, XP, win streak, Pizza Rolls, challenges, chests and everything you have bought are your
**profile**. It is saved on your own computer. There is nothing to sign in to: open the app and it is
there. Under the list of rooms the main screen shows your level and Pizza Rolls, with your
**Inventory** and **Match History**. Your chests are in the Inventory, on its **Chests** tab. Once
you unlock the challenge board it appears down the right side of the main screen. It starts with
three challenges and gains one more every ten levels (four at level 10, five at level 20), until it
holds ten at level 70. Ten is the most it ever holds. If yours was longer in an earlier version, the
first ten stay on it. You can
use the Store, the Inventory and your chests whether or not anybody is hosting.

**New screens arrive as drops.** The **Sportsbook** (level 1) and the **Casino** (level 10) stay hidden
until a finished game hands them to you, on its results screen. If you were already past the level, your
next game does it. A level that adds a challenge to your board says so there too.

**When a rules game ends** you get your own results screen. Scroll down to see all of it, then press
**Continue**.

- **Victory or Defeat**, how long the game ran, and everyone's final life.
- **Card backs:** each player's card back is shown beside their name, and yours is tucked behind your
  MVP card.
- **Match MVP:** the one card of yours that stood out, with its picture and why it won, for example
  "Dealt 18 total damage" or "Survived 7 turns & resurrected 3 times". It weighs damage dealt, damage
  survived, turns on the battlefield, casts, abilities used and returns from the graveyard. A land only
  counts if it fought. Everyone sees their own MVP, never anybody else's.
- **Experience receipt:** your XP added up line by line, any win streak, and your Pizza Roll payout.
- **Match statistics:** damage, spells, creatures, cards, turns and mana. A gold **+XP** tag marks the
  numbers that add to your match score. The other numbers are just for bragging. Only so much of each
  counts in one game, so an endless combo wins you the game but not a fortune: damage up to 80 and 40 times
  dealing it, each for every opponent, 120 cards drawn, 100 spells, 100 cards sent to the graveyard, 40 cards
  exiled, 40 lands and 30 cards brought back. The tag says **max** when you went past that.
- **Advanced Statistics:** the button under the match statistics opens more than 200 further numbers, in
  sections: card awards, firsts, combat, mana, luck, and you against each opponent. The ones
  that stood out pay bonus XP, listed under **Bonus XP** beside your other XP. The
  desktop app saves them to the group's Google Drive after each game and keeps no copy on your computer
  once they are there. Without internet they wait and go up later.

XP is for playing. A game that ends before one whole turn gives nothing, nor does one in which you never
played a card, attacked or used an ability. If a **Fix…** decided it (someone ended the game by hand, you
took half your own life or more that way and lost, or did it to a computer player and won), you are paid for
last place and for what you did, with no win, streak or bonus XP, and winning bets only give their stake
back. Bonus XP asks that you played on about half of your turns; conceding gives none for coming through
unharmed. Never losing a creature and never taking combat damage pay only from the fourth round on, and the
second only if somebody attacked you. Anything you can do over and over, such as placing counters or
flipping coins, pays 100 bonus XP at most in a game.

Longer games pay more for where you finish, up to 60 rounds. A challenge "across your games" counts only so
much from any one game: for what the match score counts, as much as it does there, and 100 of most other things.

**Win streaks** multiply your match XP by how many games you have won in a row, with no limit. Everyone in
the room sees them: a 🔥 by the player's name in the waiting room and in the Bookie Zone.

"Mana made" counts mana your cards produced. "Your longest turn" includes the time others spent
answering during it. A free table has no end and no rules to count with, so it has no results screen.

- **Only games played with rules count,** with at least two players.
- **Changing your name is fine.** Your profile has its own hidden ID, so in the deck editor's **Record**
  tab, under **Who you played**, you stay one person for everyone who played you. For games played
  before this, or with someone on an older app, pick **Same person as…** to join two rows; **Separate**
  undoes it. Only your own screen changes. A backup keeps your ID, a brand new profile does not.
- **Match History** on the main screen lists those games: who played, with which commanders, final life,
  how long it took and what you earned. A free table never ends by itself, so it is not listed.
- **Stay until the game ends.** If you close the app or leave before it is over and do not come back,
  that game does not count for you.
- **Back it up now and then:** **Settings** > **Profile** > **Back up my profile**. If your computer dies, or
  you move to a new one, use **Restore a backup** there.
- **Uninstalling:** if you tick "delete application data", your profile is deleted too. Back it up
  first.
- Progress from before this was added is not carried over.

## The casino

The casino stays hidden until you reach **level 10**. The game that gets you there, or your next one if you are
already past it, drops a **Casino Chip** on your receipt, and from then on **Casino**, the button with the poker chip on the main screen, opens the doors to a casino you walk around in.

- Walk with **W A S D** or the up and down arrows, and hold **Shift** to run. Click the picture to look around with
  the mouse. The left and right arrows turn you too.
- **Esc** opens the menu, with the way back to the game, the **Games list**, **Settings** and the way out. In the app, **F11** fills
  the whole screen, anywhere, and brings the window back.
- Walk up to a machine or a table and press **E** (or click) to play it, and **E** again to leave it. While you
  play, hold the right mouse button and move the mouse to turn the view round the game.
- Most tables have two views, such as from your chair and from above: press **V** or the **View** button to change.
  Each game remembers the one you left it on.
- Everything is in one big room: the tables stand round the fountain, with the card tables to the left and the board
  games to the right, and the slots, races, arcade games and TVs line the walls. A sign hangs over every table.
- Friends who are in the casino on the same game server walk around with you, with their names over their heads
  and the game they are playing. How someone looks goes by their name, so a friend looks the same each time. With no server you have the place to yourself.
- You play right there, at the machine or table itself, so anyone who walks up behind you sees your game as
  you play it. A machine for one can only be watched while somebody is on it; play the same game from the
  **Games list** in the menu meanwhile.
- **Open tables:** Blackjack, Roulette, the card tables and the board games have no table to set up first. Walk up, press **E**
  and you are in a chair; a friend who walks up sits down beside you, and everyone leaves when they like.
- At Battleship, Tic-Tac-Toe, Air Hockey, Billiards and the Marble Race you open a table instead, and a friend who
  walks up is offered **Join**.
- **Games list**, in the menu, shows every game on one board instead: click one to play it. The casino then
  opens that way until you press **Walk the floor**. A computer that cannot draw the 3D floor always gets
  the board.
- **The two TVs**, one on the left wall and one on the right, each play a YouTube video of their own that everyone in the casino on your game server sees and hears, so two groups can watch two things. Walk
  up, press **E**, type what you are looking for and click a video, or paste a YouTube link. In a web browser only
  a link works. Anyone can change it or turn it off. A TV gets louder as you come closer, and between the two
  you hear both. The casino's music makes way for them. **Your volume for this TV** changes that one, for you only. Some videos may not be played outside YouTube: pick another.
- **The jukebox** beside the exit turns the casino's music off, or up and down, for you only. Its slider is
  the music volume of **Settings** > **Display and sound**: move one and the other moves too.

There is no real money in it. Playing alone works with nobody hosting;
playing with friends needs your game server. Beside each game played
with Pizza Rolls are your own stats: how often you have played, and the rolls spent and gained.

- **Plinko:** pick a bet and drop a ball down the pegs. It falls and bounces like a real one, and the
  slot it lands in multiplies your bet. Choose 1, 5, 10 or 25 balls a press, and press **Drop** as often
  as you like, even while others are still falling; each ball costs one bet.
- **Scratch cards:** you cannot buy them. From level 10, finishing a game of Magic can drop some: one
  for winning and one more for every 30 points of match score, up to six. They come in thirty
  rarities, and the rarer the card the more Pizza Rolls it pays. Drag across the card to scratch it;
  three money bags win the rolls, about one card in five. About one card in five is themed (Magic,
  Skyrim, NBA or America), and three treasure chests on one of those win something out of that chest.
  That happens to about one card in a hundred.
- **Minesweeper:** free to play. Clear every square that has no mine. The fields are 9×9 (pays 15),
  16×16 (100), 30×30 (250), 50×50 (750) and 100×100 (1,000). Right-click, or press **Flag**, to mark a mine.
  The whole field always fits on screen, so
  the squares get small on the biggest ones. On those you will sometimes have to guess.
- **Marble Race:** type how many marbles race (from 2 to as many as you like), the number of the
  marble you think will win, how much to bet (any amount you have, or **All in**)
  and how long the course is (about 15, 30 or 60 seconds). Only one marble wins, so the more there are
  the more it pays. Past 3,000 marbles each one you see stands for a pack. Every course is new, mixed from more than 1,000
  obstacles: windmills, cannons, buzzsaws, trapdoors, half pipes, ski jumps, slime, moon gravity and many more.
  The marbles are heavy glass: they roll, pick up speed and shoot off curved ramps. In every race the
  whole field has to get through **the Tumblers**, big turning circles with gaps in them, and **the Big
  Squeeze**, one giant funnel with a single way out.
  Now and then the course forks left and right, and one side may hide a pad that shoots a marble down
  ahead. Leaving during a race loses
  your bet.
  With **With friends**, up to four of you race on your game server: anyone can change the marbles or
  the length, each backs a marble and bet of their own, and it starts when all press **Ready**.
  The race fills the window; **Show the controls** puts it back in its place.
- **Gravy Downs:** horse races on the big screen on the right-hand wall. Pick one of eight horses and a bet (a button, or
  your own amount up to 1,000 typed in the box), and press
  **And they're off!** The favourite pays 3.8 times your bet, the outsider 30.7 times. Everyone near the screen sees
  the race. One player bets at a time.
- **Roulette:** pick a chip and click the table to bet, on as many places as you like; right-click takes a chip
  back. Click the line between two numbers to bet on both, or the corner where four meet to bet on all four.
  A single number pays 35 to 1, two numbers 17 to 1, four numbers 8 to 1, a dozen or a column 2 to 1, and red, black, odd, even, low and high 1 to
  1. The wheel has one zero. Up to six can stand at the table in the casino, and everyone plays the same ball:
  when one of you presses **Spin**, the others have eight seconds for their last bets.
- **Video Poker:** bet and get five cards. Click the ones to keep, then **Draw** changes the others once. A pair
  of jacks or better gives your bet back, and a royal flush pays 800 times the bet.
- **Claw Machine:** steer the claw over a capsule with **W A S D** or the arrow keys and press **Space**. Each
  capsule holds a cosmetic from the Store, and the panel says which one is under the claw. A grab costs 50
  Pizza Rolls, and the claw nearly always lets go on the way: even a good grab wins only 1 time in 100, and
  down to 1 in 750 for the rarest. What you win goes to your **Inventory**.
- **Tic-Tac-Toe:** play the computer (easy, or one that never loses), take turns on one screen, or
  open a table and play a friend on your game server. A win pays 10 Pizza Rolls
  against the easy computer and 50 against the other one or a friend. The other one never loses, so
  its 50 is there to be dreamed of.
- **Higher or lower:** guess whether the next card is higher or lower. Each right guess grows the pot.
  Cash out whenever you like; one wrong guess (an equal card too) loses it.
- **Wheel of Fortune:** bet at least 50 and spin. It can multiply your bet, give some or none of it
  back, or give a chest.
  Beside it is the **featured prize**, one item from the Store that changes every six hours, with a countdown.
  A lucky spin stops on the gold star and wins it: the panel says how long the odds are, and they are longer
  the rarer the item. Each one can be won once: after that the space stays empty until the next is due.
  The changes come at the same moment for everyone, every six hours from midnight UTC, by your computer's clock.
- **Battleship:** hide five ships, then take turns firing. To place them, click a ship
  in the tray, move it over the sea, left click to set it down and right click to rotate it. Play the computer (beating easy pays 25
  Pizza Rolls, medium 50, hard 100, or switch to just for fun) or a friend on your game server.
  Under the enemy sea, a list shows which of their ships you have sunk and which are still afloat.
- **Air Hockey:** drag your mallet; first to seven goals wins. Play the computer (25, 50 or 100 for a
  win, or just for fun) or a friend.
  In both games against a friend, whoever opens the table names a wager (0 for fun), both press
  **Ready**, and the winner takes both stakes. Getting up or losing your connection in the middle of a
  game loses it.
- **Billiards:** 8-ball for two to four, not played for rolls. Choose **Play a friend**, then one of
  you opens a table and the others sit down at it; you all need to be on the same game server. With
  three or four you play as two sides, and partners take their side's shots in turn. **Practice on this
  screen** lets two people take turns on one computer. Point where you want the cue ball to go, set the
  strength and click. After a foul the other side puts the cue ball where they like. Sink your own
  group, then the black.

### The arcade games

A round costs 30 Pizza Rolls, a race 60. Every game has four goals, shown before you start: **Bronze** gives
back what you paid, **Silver** pays twice that and **Gold** four times. **Platinum** is hard to reach: it pays what Gold
does and puts a chest in your Inventory that can hold an item of any theme. After a chest, that game gives no other for
6 hours: Platinum still pays its Pizza Rolls, and the machine shows the time left. Other games are not held up. Your best score is kept. How to play is on the
machine. You play alone, against the computer in the races, and anyone who walks up sees your game.

- **Redline Harbor** (cars), **Canyon Howl** (motorbikes) and **Crust Cup** (karts): three laps against seven rivals.
  Steer with **A** and **D**, brake with **S**. **Space** is nitro, or in the karts uses what you found in a box.
  Fourth place wins Bronze, second Silver and first Gold. Win by a wide margin, 10 to 15 metres, for Platinum.
- **Lantern Lagoon:** fish from a rowboat by night. **A** and **D** row, the mouse lowers the lamp. Two or three fish
  hauled up together are worth much more. Mind the jellyfish and the eels.
- **Buzzer Beater:** basketball against the clock. Hold the mouse button to wind up and let go to shoot.
- **Hail Mary Heat:** throw footballs through the rings, some of which move.
- **Lucky Lane:** roll nine balls up the ramp into the rings.
- **Dragon's Hoard:** a coin pusher. Drop 25 coins and push the pile over the front.
- **Goblin Bonk:** hit the goblins as they pop up, but not the cook.
- **Mana Halo:** stop the racing light on the great lamp.
- **Ogre's Bell:** the power fills and drains beside the tower; strike when there is plenty of it. A little luck comes into it.
- **Dragon Barrow:** shoot the draugr with the mouse, reload with **Space**, and shout with **W** when you have earned it.
- **Step Riot:** press the arrows to the beat.
- **Tilt Tower:** drop each floor squarely on the last.
- **Raccoon Rush:** cross the roads and rivers.
- **Star Skirmish:** fly, dodge and shoot down the waves.

### Card tables

- **Poker:** Texas Hold'em, Omaha, Seven-Card Stud and Five-Card Draw each have a table of their own, for up to six. Buy
  chips with 100 to 5,000 Pizza Rolls to sit down. The blinds are 5 and 10 (at Stud, everyone puts in a small ante). When you
  get up, the chips in front of you turn back into Pizza Rolls; getting up during a hand gives up what you have
  already bet. Hands follow each other for as long as somebody plays.
- **Uno** and **Phase 10** are just for fun: no buy-in, nothing to win. At Uno, the name of whoever is to play glows, with an arrow above it.
- **Phase 10** can be played as the classic game, or as **Masters** (make the phases in any order, and hold a card back),
  **Flip** (cards with two sides) or **Twist** (a board of bonus phases). Choose how many phases you play to as well: 10, 20, 30, 40 or 50.

### Board games

**Monopoly**, **Chess**, **Checkers**, **Chinese Checkers**, **Connect 4**, **Go**, **Othello**, **Backgammon**,
**Dominoes**, **Yahtzee**, **Trouble**, **Candyland**, **Jenga**, **Break the Ice**, **Operation**, **Hungry Hungry
Hippos**, **I Spy**, **Mancala**, **Cornerstones**, **Mystery Guest**, **The Gizmo**, **Spellwright**,
**The Quizzard’s Tower**, **Steamways**, **Fortune’s Road** and
**Hearth & Harbour**. They are free and pay nothing.

- Sit down, wait for your friends, and press **Start**. Nobody around? Press **+** beside **Computer players** to add one. You only
  get computer players if you ask for them.
- **Coming late is fine:** whoever walks up during a game takes over a free chair or one the computer plays. If you
  leave, your chair stays free for the next one, and the others can let the computer play it.
- **How to play** at each table gives its rules in a few lines. Some tables have choices before you start, such as the
  size of the Go board.
- While others wait for you there is a clock on your turn; when it runs out, a move is made for you.
- **Monopoly** is the full game for 2 to 8: streets, stations, auctions, houses and hotels, mortgages, jail, both decks of cards and
  trading. Click a property on the board to read its deed.
- **Jenga** and **Operation** want a steady hand: hold the left mouse button and move slowly. At Jenga, hold the right
  button to look all the way round the tower, and use the wheel to come closer.
- **I Spy** has five books of ten pages: Toy Chest, Wizard's Study, Night Market, Under the Sea and Haunted Attic.
  Everyone at the table searches the same picture.
- **Mancala** has three sets of rules to choose from: Kalah, Oware and Avalanche.
- **Cornerstones:** lay your stones so that they touch only at the corners. Turn a stone with **R** and flip it with **F**.
  Its add-ons are buried gems, ruins, and one leap for each player.
- **Mystery Guest:** ask questions to find out which guest the other holds, a friend or the computer. Pick a question from the
  list or type your own. There are three guest lists: a masked ball, lagoon monsters and robots.
- **Spellwright:** lay crossing words. Click the square where your word starts, click it again to go down instead of across,
  then click your tiles. The button says what the word is worth. With the spells add-on everyone has three spells, each once.
- **The Quizzard’s Tower:** answer questions to climb. Pick a subject and how hard it may be: a harder question takes you
  further up, or further down if you are wrong. There are packs on Magic, Skyrim, the NBA and food.
- **Hearth & Harbour:** settle the isles with houses, cities and roads, and trade for what you lack. Pick what to build below
  the board, then click one of the lights. Your cards lie on the right, and the sheet on the left says what everything costs.
  There are four maps, three of them with ships, and up to six can play. **Cities and raiders** adds guards, progress cards
  and a fleet that comes to burn a city. **Harbour life** adds fish and a harbourmaster. You can switch both on.
- **Steamways:** lay track from city to city and join the two ends of your tickets. Take carriages from the cards on the
  right, and click a track to see what it costs. There are four maps: the league’s cities, Europe, the Skyrim holds and five
  realms of magic. Stations and passengers are add-ons.
- **Fortune’s Road:** spin the wheel, drive, and see what becomes of you. There are three lives to lead: in town, in a realm
  of magic and in the basketball league. Pets, fame and secret goals are add-ons.
- **The Gizmo** shouts for one of its parts: click that part, or press its number, before its lamps go out. Hand it
  round, play all at once, or play back its tune. Two add-ons bring more parts. You can play it on your own.

### Slot machines

There are two machines, each standing in the casino under the **Slots** sign.

#### Pizza Roll Slots

- Pick a bet of 10, 25, 50 or 100 and press **Spin**. There are no free spins.
- Three alike pay the most, three pizza rolls most of all (250 times your bet). Any two alike give your
  bet back. What everything pays is beside the buttons (**How it pays** hides
  it) and on the front of the machine.
- Over many spins you get back a bit less than you put in, so games stay the best way to earn.
- Three in a row plays a jingle and the machine spits out pizza rolls. Its sounds follow the card
  sounds volume in **Settings**.
- The spin is decided and saved as soon as you press it; closing the app does not undo it.

#### Ogre Stomp

- Five reels, three rows. Pick a bet of 10, 25, 50 or 100 and press **Stomp!** A symbol pays when it
  is on three or more reels in a row from the left, once for every way it lines up. The screen shows
  the pay table.
- Six golden anvils at once spin the wheel. It gives a jackpot (Mini, Minor, Major or Grand: 5, 20, 80
  or 500 times your bet) or six free spins:
  - **Fort:** anvils build huts, towers and castles. Afterwards the ogre stomps each one and you get
    what was hidden under it.
  - **Rockfall:** boulders fall on the reels and count as any symbol.
  - **Forge:** every anvil pays at once.
- **Skip ahead** hurries through a bonus. The whole round is decided and saved as soon as you press
  **Stomp!**, so you lose nothing by skipping or leaving.

### Blackjack

- Type any bet you like, up to all your Pizza Rolls (or press **All in**), and press **Deal**. Get closer to 21 than the dealer without going
  over. Aces count 1 or 11; jacks, queens and kings count 10.
- **Hit** takes a card, **Stand** ends your turn, **Double** doubles the bet for exactly one more card.
- A win pays your bet, an ace with a ten dealt pays one and a half times, a tie gives the bet back.
- The dealer stands on 17. There is no splitting or insurance yet.
- A hand you leave half played is still there when you come back.
- **The table is open:** up to four play the same dealer. You start as soon as you sit down, and a friend can sit
  down beside you at any time; then everyone presses **Bet** and you play your
  hands in turn. Whoever has not bet after 30 seconds sits that hand out, and whoever takes more than
  45 seconds to move stands. Getting up in the middle of a hand loses the bet.

## Your inventory and card cosmetics

**Inventory** on the main screen holds everything you have bought or won from chests. It works with
nobody hosting.

- **Borders, auras, entrances and attacks go on cards.** Open the **Deck editor**, pick a card, and
  choose its **Cosmetics** tab. The card then wears them in every deck that uses it, including decks
  from your Cockatrice folder. Your Cockatrice files are not changed.
- Each one you own goes on one card. To put it on another card, the app asks and then moves it. To
  have it on two cards, use **Buy another** in the Store, or win a second one from a chest.
- **In a game,** you see your borders and auras in your hand and command zone. Other players see them
  once the card is on the battlefield. Entrances play when the card arrives.
- **Attacks** play when the card attacks in a rules game. At a free table, right-click your card on
  the battlefield on your turn and choose **Attack (player) with this**. The card is
  marked **⚔ (player)** for everyone until the turn passes, so different creatures can attack different
  players. **Stop attacking** takes it back. Nothing else happens by itself: tap and do damage yourself.
- **Emojis and sounds:** each has a wheel of up to 6. Set them up in your Inventory, where you can
  also change the keys. In a game, **V** opens emojis and **C** opens sounds.
- **UI themes and card backs** are equipped from the Inventory. A theme changes only your screen. A
  card back is seen by everyone at the table: on your library, your hand and your face-down cards, and
  it takes the stage whenever you shuffle.
- **Everyone starts with nothing.** Buy things with Pizza Rolls or win them from chests.
- To turn effects off: **Settings** > **Display and Sound** > **Card effects**. This also takes away the moving pictures on
  cards with keywords such as flying or haste (wings, flames and the like); the small keyword icons
  in the card's corner stay.
- A change to a card's cosmetics during a game shows from your next game.

## Playing

- **Start:** 7 cards each, a random first player, and the starting life chosen in the waiting room.
- **Mulligan:** the button above your hand. You draw 7 new cards, then drag as many cards as you have
  mulligans onto your library to put them on the bottom.
- **Turn number:** the bar at the bottom right counts turns of the whole table: **Turn 2** begins when
  everyone has had one turn. Hold the mouse over it to see the number of turns for everybody, which is
  what the log counts.
- **Turns:** the active player clicks the phase names or **Next**, and **Pass turn** to finish. The next
  player's cards untap and they draw, unless that was turned off in the settings.
- **Play a card:** drag it from your hand to the battlefield, or double-click it.
- **Tap or untap:** click a card on your battlefield. The app never taps your lands for you. Every card
  arrives untapped, also a land that says it enters tapped: tap it yourself.
- **Everything else:** right-click your card. Move it anywhere (including the top or bottom of your
  library), turn it face down, transform it, add counters, make its tokens, reveal it.
- **Two-sided cards:** a card in your hand that has another side shows a round **⟲** button. Press it
  to read the other side, and again to come back. Only your screen changes.
- **Enchantments and Equipment:** right-click your card, choose **Attach to…**, then click any card on
  the table, yours or anyone's. A purple chain joins the two. **Take it off** is in the same menu. In a
  rules game the chain appears by itself.
- **Power and toughness** are written on every creature, counters included.
- **Library:** click it to draw, look at the top cards (scry), mill, search or shuffle. Dragging a card
  onto the library puts it on top; hold **Shift**, before you start dragging or during the drag, to put it
  on the bottom.
- **Graveyard and exile:** click to look through them. Opponents' piles have buttons on their area, and they stay usable while a pile is open. **Esc** closes
  the pile viewer, the look or search panel and the token picker.
- **Life and counters:** the **−** and **+** buttons (hold Shift for 5). **+ Counter** has poison, energy,
  experience and commander damage.
- **Commander:** it waits in the **Command** box. Each time it leaves that box, 2 is added to its tax. The tax shows as a badge hanging below the commander. You
  can correct the tax by right-clicking it while it is in the box.
- **Also:** **Token…** (type two letters to search), **d6**, **d20**, **Coin** (the log says heads or tails),
  **Reveal hand**, and chat.
- **Reveal:** a revealed card stays revealed to everyone when it is drawn or put back, until you press
  **Hide** or shuffle. The banner that says what you are revealing has **Hide**, which ends the reveal for
  everyone, and **✕**, which only closes the banner for you. An opponent's revealed cards sit beside their
  battlefield.
- **Log:** long lists of revealed or milled cards end with "and N more". Putting a card of your library
  somewhere else in it says that you rearrange your library, and closing a search without shuffling says so
  too; neither names a card. If you pass the turn for a
  disconnected player, the log says so.
- **Undo** takes back your last action, only while nobody else has done anything since. It can't undo the
  start, a shuffle, a mulligan, a draw, looking at or searching your library, a mill, a reveal, or a pass
  or phase change that drew you a card. Those would take back something another player has already seen, or roll the dice again.
- Point at any card to see it large. Beside it, a small box for each keyword on that card (flying, ward,
  scry and so on) says what it means: first the card's own keywords, then those its text only mentions, such as one
  it gives to another creature. In a rules game there is also a box for a keyword something else gave the card. A
  keyword your group invented is explained too, if one of your cards explains it in brackets. Untick **Explain the
  card's keywords beside it** in **Settings**, **Board**, to do without the boxes. The deck editor's card panel has
  them under the card.
- In a rules game the large copy of a permanent also says, in its lower corner, its power and toughness now
  when they are not the printed ones, the damage on it and its counters.
- The **Card** tab on the right shows the card you last pointed at or clicked, with its full text.

**Finding your way around the table**

- Each player has a **seat plate**: name, life, cards in hand and library, their graveyard, exile and
  command zone, and counters. A gold outline and the words **active** or **your turn** show whose turn it
  is; **⚠ disconnected** marks a player who lost their connection. A small swatch beside the name shows
  the player's playmat.
- Battlefields are sorted into rows: creatures in front, other permanents, lands at the back. Identical
  cards share one **pile** with a number (**×3**); click the number to spread them out, Shift-click the
  pile to tap or untap all of them, or right-click for **Tap all**. Hold the pointer over the number for a
  reminder. To break one pile up, right-click it and choose **Split into single cards**. How you split or stack your own cards is what the other players and watchers see too. Copies with
  the same counters that are tapped alike can be stacked by hand: right-click one and choose **Stack all
  identical copies**. Tokens of one name share a pile whatever their art. To never have piles, untick **Stack identical cards into one pile** under **Settings**, **Gameplay**.
- **Several cards at once:** hold **Ctrl** and click each card (a click on a pile takes all of it). Then
  right-click any of them to tap, untap or move them all together. A click elsewhere or **Esc** lets go.
- **A token's color:** tick it under **Fix… → Create tokens**. The token shows its colors as small
  symbols, and in its frame when it has no picture. No symbol means it is colorless.
- **Another of the same token:** right-click it and choose **Duplicate token**. The new one is untapped
  and has no counters.
- A **tapped** card lies on its side with room of its own and a small turning-arrow mark in its corner.
- When a battlefield gets crowded, its cards become small **tiles**: the picture (or the card's colour)
  with its name on one line and its power and toughness. Point at a tile to read the whole card.
- A card with no picture is drawn as a card: a frame in its colour, its name and cost, its type, its
  text and its power and toughness. A card that is not in your card database says so quietly
  ("Not in your card database").
- **The Card tab:** drag the bar under the card art to make the art bigger or smaller (double-click it to
  reset), and drag the panel's left edge for a wider panel.
- The right side of the screen has tabs: **Log**, **Chat** (where you type; `/whisper` opens a box to send one player a private message, which is all a watcher can send), **Card** and **Mana** (a rules game
  has no **Mana** tab: the game works out your mana itself). The turn bar sits under them. The **▸** button
  folds the side panel away; the turn bar (in a rules game, the dock and the stack) then floats in the
  bottom right corner, and **◂ Log** brings the panel back.
- **Card names in the log** are underlined. Point at one to see the card large, as on the table.
- The **log** shows a line repeated in a row once with a count ("Dan taps Island ×3"), and a divider at
  the start of each turn ("Turn 4 · Dan").
- **Graveyard, exile and command zone viewers** show the cards in a grid, newest first, with how many
  there are. From six cards on, a box lets you filter them by name or type (for example "creature").
- **Menus work with the keyboard:** the arrow keys move, **Enter** picks, **Esc** closes. Your library,
  graveyard and exile piles can be reached with **Tab** and opened with **Enter**.
- Nearly everything makes a sound: drawing, playing a card, turning it sideways, tapping for mana (each
  colour sounds different), attacks, combat damage, life going up or down, phases and turns. Buttons give a soft thud. If it
  gets on your nerves, tick **Mute** beside **Button press** in **Settings** > **Display and Sound**
  (that only changes it for you). Set the other volumes there too, or use your own sound files.
- There is quiet music on the home screen and in the deck editor, and a lighter tune while you wait
  in a room for the game to start. In a game it plays one of eight songs,
  and everyone in the room hears the same one, watchers too (a game against the computer picks its own
  at random). It starts calm and grows more dramatic as cards hit the table and there are attacks,
  hits and cards heading to graveyards and exile, then settles again over about one round of the table.
  It stays tense once a player is down to half the starting life or the game reaches its seventh turn,
  and stays in battle once a player is down to a quarter. A heartbeat
  joins at 5 life or less (or when poison or commander damage is nearly fatal), and at 0 or less, while
  you are still in the game, the music turns heavenly. If you are watching, you hear what the player you
  are watching hears. It may start only after your first click. **Music** in **Settings** > **Display and Sound** has its own volume and
  **Mute**.
- When it becomes your turn you hear a sound. If you are in another tab or window at that moment, the
  tab's title flashes **Your move — Room …** until you come back. In a rules game the same happens
  whenever the game waits for you, also on someone else's turn (with a softer chime).

## What can I cast?

Under your life total, **Can make** shows how much mana your untapped cards can still make, with the
colours beside it. A card that makes either of two colours is counted under both. A **+** means some
card may make more than the number says.

In a rules game, **Floating** stands above it: the mana you have already made and can spend right now,
with how much of each colour. The two are never added together: tap a land, and its mana moves from
**Can make** to **Floating**. Floating mana you do not spend is lost when the step or phase ends, unless
a card says otherwise. Point at it to see whether some of it is snow mana or can only be spent on
certain things. An opponent's floating mana shows beside their name while they have any.

Cards in your hand (and your commander) are marked using your **untapped** cards:

| Look | Meaning |
| --- | --- |
| Green glow | You can cast it now |
| Yellow glow | Check it yourself: the app can't read this card, it has no mana cost listed, or the app can't read one of your mana cards |
| Dimmed, with a note | Not enough mana, or a color is missing |

It is only a hint and never blocks you. It includes commander tax, and a two-part card glows if either
half can be cast. It ignores summoning sickness, and does not work out cost reductions or increases from
card text.

## Cards the app can't read: "Set what this taps for…"

Some cards make mana in a way the app can't work out (for example "any color in your commander's color
identity"). The **Mana** panel at the side lists those on your battlefield.

1. Right-click the card on your battlefield and choose **Set what this taps for…** (or press **Set** next
   to it in the Mana panel).
2. Pick the colors one tap can make, and how many (×1 to ×5), then press **Save**. Or press **Any
   color** or **No mana**: those save at once.

A land or rock with a second mana ability the app can't read still counts for the part it can read, but cards that look short glow yellow rather than dimmed, and it is listed in the Mana panel so you can set it. You can do this for any of your cards on the battlefield, also one the app reads wrongly. The setting is
remembered for that card name, on this computer. **Export** saves all your settings to a file and **Import** loads one, so one
person can set them up and share the file.

One tap makes that many mana of **one** of the colors you picked. It can't say "one blue **and** one black"
(the Signets): pick both colors with ×1.

Cards that often need setting are the two-colour Signets, and cards that copy what other lands make, such
as Exotic Orchard, Fellwar Stone and Reflecting Pool.

With a commander chosen, Command Tower, Arcane Signet and Path of Ancestry work by themselves: they make
the colors of your commander. Without a commander they need setting too.

## Playing with rules

When you press **Create room**, you choose between two ways to play: **Free table** (you move the cards,
nothing is enforced) and **Rules table** (the game enforces turns, mana and combat). The person who
creates the room decides; the list of rooms says which kind each room is, and everyone sees "This room
plays with the rules engine" in the waiting room. With **Free table** you get the normal table, where nothing is ever checked.

**In the waiting room**

- Pick your deck as usual. The app also sends the rules text of your deck's cards (never the pictures),
  so the game can read them. If the deck is not taken, the reason stays in red in **Your deck**.
- **Deck check** gives advice for Commander (deck size, colours, more than one copy). The game starts
  anyway: it is only advice. Everyone sees how many things each deck has to look at.
- **How the game reads your deck** sorts your cards into three groups:
  - **The game does these for you**: it understands every line and carries it out itself (targets,
    tokens, counters, drawing, equipping, auras, triggered abilities going on the stack and resolving).
  - **The game reads these, but you do part by hand**: it does what it can; when it reaches a part it
    cannot do, it stops and shows you that part.
  - **You do these by hand**: the game knows the card's name, cost, type and power, but not what its
    text does. When it would do something, you do it.
  Each group opens and closes and shows how many cards it holds; the bar above them shows the three
  together. Under each card is what the game read on each line. "By hand" is fine, nothing is lost.
  **Decks as the game reads them** counts every player's deck in the same three groups.
- The host (the first seat) can load a **card-reading file** that tells the game how to read cards it
  gets wrong. It is optional; see **When the game reads a card wrongly** below.
- Two settings appear: **Answer for a disconnected player after** (the game gives their usual answer
  once they have been away that long) and **Turn timer per decision** (off unless you choose one).

**At the table**

- **The dock** is the box at the bottom right, under the log. It always tells you what the game is
  waiting for: "You have priority", "Your move", or "Waiting on Bob and Cat". When it waits on you, the
  big button and your own name plate get a gold ring and the plate says **⏳ waiting**; after half a minute
  the dock says "Waiting on you".
- **The row of dots** at the top of the dock is the turn, one dot per step, left to right; the two wider
  dots are your main phases. The lit dot is the step you are in (hold the pointer over a dot for its
  name). A dot with a gold ring is a **stop**: a step where the game pauses for you even when you have
  nothing to do. Click a dot to add or remove a stop. On your own turn the rings are the stops for your
  turns; on someone else's turn they are the stops for other players' turns. **Stops…** has the rest.
- **The big button always says what it will do**: **Pass**, **Keep**, **Pay**, **Confirm targets**,
  **Attack with 2**, **No blocks**, **Done** and so on. **Space** (or **Enter**) presses it.
  When a card offers to play another card for free, the big button does nothing: click **Yes** or **No**
  (or press **1** or **2**), so that you cannot turn it down by accident.
- Under it are three buttons that pass for you, past all your stops:
  - **Pass to end of turn** means "I am done for this turn". On your own turn it goes to the next
    player without asking you to attack (unless one of your creatures has to). On someone else's turn it
    passes the rest of that turn.
  - **Pass until your turn** does the same until your next turn begins.
  - **Pass until something happens** passes until an opponent casts or activates something, one of your
    own abilities triggers, you are attacked, the game asks you something (such as whether you attack), or
    your turn begins. Then it is over. Steps, draws and lands do not count.

  The first two wait when an opponent casts or activates something, when you or a planeswalker of yours
  is attacked, and when the game asks you something only you can answer (blocks, a target, a discard). Pass or
  answer, and they go on by themselves. The dock says what stopped them, such as "Stopped: Bob cast a
  spell". While one is on, a single button takes the place of the three: press it (or **N**) to stop
  passing. What you turned off under **Stops…** (opponents' spells, being attacked) does not hold up the
  first two either.
- **Cancel** appears while you
  are casting something and takes it back. **Undo** is lit while you can take back your last action.
- **Infinite loop detected** pops up when you have played the same loop three times by hand. The order within
  a round may differ, as long as you do the same things and each round changes the same. Triggers may be left waiting
  on the stack: they resolve first, then the loop is repeated. Type how many
  times to repeat it, and the others are shown the loop and what it does each time. You can go up to
  9,007,199,254,740,991 for loops that change life, counters or damage. Loops that make tokens go up to
  the same number of tokens, and loops that make mana up to 1,000 mana. A loop that draws or mills goes up to
  as many times as the library has cards for, and one that leaves something for later each time ("at the beginning of the next
  end step") up to about 500 times. Where every round has to be played it can take a while: **Fix…** or **Undo** ends it. You can keep playing with the pop-up open;
  **Not now** shrinks it to the **Repeat this loop…** button. When everyone
  chooses **Let it run**, the game plays it that many times. If anyone chooses **Respond now**, nothing is
  repeated: the loop goes on only until that player can act. They can also type a number and choose
  **Respond after that**: the loop runs that many times, and then they can act. If several players want to
  respond, the earliest one decides; those who typed the same number each get their chance. It stops early when a player is out or something comes
  out differently. **Undo** takes the whole of it back, unless hidden cards were shown or somebody chose **Respond now** or **Respond after that**. The **×** puts the
  offer away for the turn. Loops with dice, shuffling or extra turns are not offered.
- **A token with a gold ×2B on it** stands for that many tokens; point at it for the exact number. They attack
  together. Blocking, tapping, sacrificing or targeting takes just one of them. To attack with only some,
  right-click it and choose **Take some out of the stack…** first. An ability that should trigger for each
  of them does, however many there are.
- **A trigger with a gold ×2B on it** stands for that many triggers. When everyone passes, all of them resolve. A
  question is asked once and holds for all of them. If it needs a target you can choose several, and they share the
  triggers evenly. To do something before all of them have resolved, right-click it and choose
  **Split it, to act on the way…** first: the part you split off resolves first. Countering or copying takes just one. Where each trigger has to be played by
  itself, for example with a coin flip, the game plays up to 10,000 and then tells you in the log how many are left: pass to
  go on, or fix the rest by hand.
- **A loop that never ends** and that nobody can lose to makes the game a draw. Everyone is asked: **Agree to a
  draw**, or **I can stop it now**. If you can stop it, for example by sacrificing one of its cards, you can also type how
  often it is repeated first and choose **I stop it after that**. One player who can stop it is enough to play on. They
  get a chance to act each time it comes round. If the loop is still going after three more rounds, everyone is asked again.
- **Fix…**, **Stops…** and **More** (dice, coin, Concede) are in the last row. The **?** shows the keys.
- Cards you can play glow green. Click one to play it: a land, a spell, an ability. A card with several
  choices opens a small menu at the card. Lands on your battlefield glow when they can make mana: click
  to tap them. Identical lands sit in one pile: a click taps one of them, **Shift-click taps the whole
  pile**.
- **Paying.** When you cast a spell, a box in the middle of the board shows the cost as mana symbols (the ones your floating mana
  already covers are faded), and the lands the game would tap are marked **Auto** on the table.
  Press **Pay** to let it tap them. Or click lands yourself: each click taps one and its mana floats; a
  click on the land you tapped last takes that tap back. **Pay from my pool** pays with exactly the mana
  that is floating. **Cancel** takes the spell back.
- **A card from outside the game** (a "wish", or **learn**): the question lets you search all the cards on
  your computer that the effect allows, in the same way as the deck editor's search box. Click one and press
  the big button. By our house rule it may also be a card outside your commander's colours, or one with the
  same name as a card in your deck. Cards outside your commander's colours are left out until you tick the
  box under the pictures. To take nothing, press **Choose none**.
- **Questions** (keeping your hand, targets, attackers, blockers, paying, choices) appear in a box in
  the middle of the board. Drag its title to move it off cards you want to click. To see more of the
  table through it, lower **Pop-up opacity** under **Settings**, **Board**, **Pop-ups**. Point at a card's
  name in the box and its picture follows your mouse.
  The cards and players you can pick glow on the table and everything else dims: click them, or use the
  names in the box. Numbered answers can also be picked with the number keys.
- **Attacking.** Click the creatures that attack; **Attack with everything** (or **B**) picks them all.
  With more than one opponent, the first opponent is marked **⚔ attacking here** from the start, and the
  dock's **Aimed at** row shows the same name in red. To attack someone else, click their name plate (or
  their name in the dock) first: the creatures you click next attack that player. Then press the big
  button.
- **Blocking.** Click one of your creatures, then the attacker it blocks. Then press the big button.
  Each attacker shows its power and toughness with everything that changes them, and the box adds up the
  damage you take from the attackers you have not blocked.
- **Vehicles.** Click the Vehicle and choose **Crew**. The game asks which of your untapped creatures to
  tap: each name shows its power, and the dock adds them up as you pick. Creatures that came in this
  turn may crew. The Vehicle is a creature until the end of the turn. When you can crew one, the game
  stops for you at the start of your combat, and again before blocks when you are attacked. Pass to
  carry on without crewing.
- **Battles.** A battle arrives with its **defense** (the ⛨ number) and, for a Siege, one of your
  opponents **protecting** it (with several opponents, you pick). Attack it like a player: click the
  Siege (your own too) or its name in the dock, then the creatures. Only the protecting player can block
  for it. Damage, from attacks or spells, takes defense away. When a Siege runs out, it is exiled and
  you are asked whether to cast its other side for free. If the card does not say its defense, the game
  asks you.
- **Suspend.** A card with suspend in your hand offers **Suspend** next to **Cast** whenever you could
  cast it. It goes to exile, face up, with its time counters. The game takes one counter off at each of
  your upkeeps and casts the card for free when the last one comes off.
- **Arrows** show what is going on: red from each attacker to the player it attacks, light blue from each
  blocker to the creature it blocks, gold from a spell on the stack to its targets. Dashed arrows are
  what you have picked but not confirmed yet.
- **The stack** appears above the dock whenever something is waiting to happen, newest on top (the top
  one happens first), with who controls each spell or ability and what it targets. Point at one to light
  up its targets on the table; click it to read the card in the **Card** tab. A trigger has a **Skip**
  button, for one that shouldn't happen or has got stuck: it leaves the stack and does nothing more.
  Anything it had already done stays; anyone at the table can press it.

**Keys** (they do nothing while you are typing in a box)

| Key | What it does |
| --- | --- |
| **Space** or **Enter** | Presses the big button |
| **Esc** | Backs out: closes what is open, lets go of a blocker, cancels the spell you are casting |
| **E** | Pass to end of turn, without attacking |
| **N** | Pass until something happens; while the game passes for you, stop passing |
| **B** | While choosing attackers: attack with everything |
| **1** to **9** | Picks the answer with that number |
| **Z** or **U** | Undo, while Undo is offered |
| **F** | Shows the other face of the card under the pointer (only on your screen) |
| **?** | Shows this list |

**More about the table**

- **Doing part of a card by hand.** When the game reaches text it cannot do, the dock says
  "the game cannot do this by itself" with the words in question. Do what they say with **Fix…** (or the
  buttons in the box, such as Draw a card or Create a token…), then press **Done**. The rest of the card
  carries on. If a card resolves and nothing on the table changed, the log says so ("… changes nothing as
  it resolves"): if it should have done something, put it right with **Fix…**.
- **Searching your library.** When a card has you search, the question shows the cards you may take as
  pictures, in alphabetical order. Type in the box to narrow them down, click the ones you want (or press
  **1** to **9** for the first nine), then press **Confirm**. Tick **Also show the cards you cannot choose** to
  see the rest of your library. Cards you look at from the top stay in the order they lie in.
- When you ask to see cards of your library yourself, they appear in a panel along the bottom of the table.
  **Done** hides it; it comes back when the cards change.
- The log says which card did it: "Test Murder destroys Test Bear", "Test Bear gets two +1/+1 counters
  from Test Boon", and who crewed a Vehicle with which creatures. A free table has no rules, so there the
  log says only what each player did.
- **Syphon** is the group's own keyword: whenever the creature deals combat damage, it gets a +1/+1
  counter and each creature it damaged gets a -1/-1 counter.
- **A step you choose by hand stays put.** Your skip settings do not pass it: the game waits until you
  press **Move to Next Step**. Going back to before combat
  lets your creatures attack again; damage already dealt stays.
- The log folds the steps of each turn under a heading ("Turn 5 · Ann"). Untick **Every step** above
  the log to hide the routine steps, land taps and cards that left the game.
- If the game refuses something (for example a second land dragged onto the battlefield in one turn), a
  red note over the top of your hand says why. **Do it anyway** (when it is offered) does it anyway
  (everyone sees that in the log); **Fix by hand…** opens the fix window. The note goes away by itself
  after your next action that works, or with **Esc**.
- **Speed** ("Start your engines!") shows next to a player's name and goes up by itself. To set it by
  hand, use *Set a player's speed* in the fix panel.
- **Day and night**: once a card makes it day or night, the word stands next to the turn number, and the
  game changes it by itself: after a turn in which its player cast no spell it becomes night, after one
  with two spells or more it becomes day. Werewolves turn over with it. To set it by hand, use *Make it
  day or night* in the fix panel.
- **Mutate:** cast the card and choose its mutate cost, then the creature it joins; as it resolves you are
  asked whether it goes on top. The two are one creature from then on. A label on it names the cards
  underneath, and the enlarged card shows their text too. When it dies or goes to your library you
  say in which order the cards lie there. To put it right, right-click the creature:
  *Merge with…* or *Take the merged cards apart*.
- **Dungeons and the initiative** show next to a player's name: the room they are in (hold the pointer over
  it to read what it did and where it leads), the dungeons they have completed, and who has the initiative.
  Where a dungeon parts, you are asked which way to go. To put any of it right, right-click the player.
- **The monarch, the city's blessing, an enduring story and emblems** show next to a player's name; hold the pointer over
  one to read what it does. The game keeps track of them by itself: the monarch draws a card at the end
  of their turn, and a creature that deals combat damage to the monarch makes its controller the
  monarch. To give or take one by hand, right-click the player.
- **Fix…** (and right-click on any card or player) puts anything right: move a card anywhere, tap,
  counters, damage, power and toughness, life, poison, commander damage, mana, tokens, control, combat,
  the stack, whose turn it is. Every fix is written in the log for everyone. **Go to a step** takes the
  game to any step of the turn, back as well as forward, also in the middle of an attack: attackers and
  blockers leave the fight (and untap when you go back), what is on the stack stays, and the log says
  what was undone. If a card had given somebody an extra turn or an extra combat that had not
  started yet, changing whose turn it is by hand cancels it, and the log says so.
- A card that says "As this enters, choose a color" (or a creature type, a card name, a player, an
  opponent, or one of two words such as "Dawn or Dusk") asks you as it comes onto the battlefield. What
  you chose is written on the card for everyone ("chose red") and is forgotten when the card leaves. If
  the card got there some other way, or you picked the wrong thing, **Fix…** has **Set what was chosen as
  it entered**.
- **A card that says a player wins or loses the game** never does it by itself. The player whose card it is
  gets one question, with the card's words and who would win or lose: **No** (the usual answer) leaves the
  game as it is, **Yes** does what the card says. A Yes given by mistake can be taken back by anyone: **Fix…**,
  then **Take back a win or loss**, also when the game is already over. This works until the game goes on.
- When a card changes what a spell costs, the payment box shows the changed cost and a line **Changed** that
  says by how much and which card did it.
- When a card says players can't do something (gain life, draw, cast a kind of spell, play a land), the game
  does not offer it and says which card stops it. **Fix…** is never stopped by such a card.
- **Undo** appears while you can take back your last action: only until someone else acts, and never after
  a draw, a shuffle, a reveal, a mulligan, or anything that lets somebody look at a hidden card, such as
  taking a face-down creature. A fix that drew, shuffled or showed cards cannot be undone
  either.
- **Concede** (under **More**) leaves the game: you lose and the others play on. Your cards leave the game with you.
- If a player disconnects and the game waits for them, **Answer for …** gives their usual answer so the
  game can go on. They press **Rejoin** on the room in the list to come back.
- **Out of the game?** You stay at the table and watch the others, like someone who pressed **Watch**. Under
  **View** you choose whom to follow; players who are out stay in the list in grey. Press your own name to
  see your own side again, where you can chat and where **Fix…** can bring you back. You still get your XP and Pizza Rolls when the
  game ends.
- **Card art** is the printing its owner put in the deck, for everybody at the table. A custom card's picture
  shows only if you have that picture too.
- **Watch** in the list of rooms lets someone follow a rules game without a seat; they see a hand only
  if its player allows it (see **What watchers see of your hand**). The
  dock then only says whom the game is waiting for: there is nothing to press, and a watcher is never
  called with a sound or a flashing tab.

**When the game reads a card wrongly**

1. Put it right at the table straight away: **Do it anyway**, **Fix…** or right-click the card. Nobody has
   to stop the game, and everyone sees the fix in the log.
2. Tell the host which card it was and what went wrong. The host can load a card-reading file in the
   waiting room of the next game that tells the game how to read it. Until then, play that card by hand.

**Report a card**

When a card misbehaves in a rules game, save what happened and keep playing. It takes a few seconds
and does not pause or change the game.

1. Right-click the card (or the spell or ability on the stack) and pick **Report this card…**. The same
   button is beside **Fix…** when the game asks you to do something by hand.
2. If you like, say what went wrong, and pick **Did nothing**, **Did the wrong thing**, **Had to do it by
   hand**, **Wouldn't let me** or **Other**.
3. Press **Save** or Enter. The dock says **Report saved**.

To hand your reports on, leave the game and press **Card reports** at the top of the first screen. There
you can delete one, **Clear all**, or **Save all to a file** and send that file to whoever fixes the cards.

A report holds the card, how the game read it, and what you could see of the game then: the turn, the
stack, counters, attached cards and the newest lines of the log. It holds no hands, no libraries, no
hidden cards and no chat. Your note is saved as you typed it. Reports stay on your own computer until
you send the file yourself. The app keeps the newest 200. The free table has no card reports.

## Table extras

- **More deck analytics:** under **What it does**, what your removal and counterspells can deal with,
  what you can do at instant speed, and cards that reward something beside the cards that supply it.
  Under **Odds**, lands that enter tapped, and your average mana and creature power by turn. These
  are estimates read from card text and sample games.
- **Evil score:** how annoying a deck is to play against, from 0.00 to 100.00, only for fun. **Deck
  Analytics**, **Evil score** shows it with the worst offenders, and each card's own score, 0.00 to 10.00, stands
  under its picture in the deck editor. It is an estimate from the card text; for well-known cards it also
  counts how much players everywhere mind them. A commander counts more than other cards. You also
  see it on each deck you can choose in the waiting room. The others see yours only if you tick **Show my
  deck's evil score to everyone in the waiting room** under **Settings**, **Gameplay**. A computer player's
  score is always shown to everyone.
- **Casting odds:** in the deck editor, **Deck Analytics**, **Odds** shows the chance of being able
  to cast your commander by each turn, and the cards you are least likely to cast on time. It
  counts lands only, not mana rocks or creatures.

- **A UI theme's boxes:** to make them more solid or more see-through, move **Box opacity** under
  **Settings**, **Display and Sound**, **UI theme boxes**.

The gear button (**Settings**) has three tabs:

- **Gameplay:** in a rules game, the steps where the game stops for you. The free table has nothing to
  set here, because it never stops or corrects a play.
- **Board:**
  - **Card size:** a slider that makes the cards on the table, in your hand and in the enlarged copy
    bigger or smaller together. **Fit the window** lets the size follow the size of your window again.
    A crowded battlefield still makes its cards smaller to fit.
  - **Enlarged card:** turn the large copy of the card under the pointer on or off, and the boxes beside it
    that explain the card's keywords.
  - **Animations:** **Full** (cards slide, turn, arrive and fade away as they leave), **Minimal** (only
    tapping, untapping and highlights move) or **Off**. If your computer is set to reduce motion, it
    starts at Off. The app remembers your choice.
  - **Layout:** fold the side panel away, and **Reset layout**.
  - **Playmat:** pick a built-in mat or use your own picture. It can be a moving one: a GIF or an
    animated WebP of up to 4 MB, no more than 1080 pixels wide or tall. A still picture can be any
    size up to 20 MB, because it is shrunk for you; a moving one is sent to the others as it is, so it
    may take a few seconds to show up for them. With **Motion** set to **Minimal** or **Off** you see
    one still frame.
- **Display and Sound:** **Fill the screen** (press Esc to come back), the volumes, and your own sound
  files. The sounds include **Your turn starts** and, in a rules game, a softer chime for **The table
  needs you on another turn** (when the game waits on you during someone else's turn).

- **Ring a bell:** the 🔔 on another player's name plate chimes for them and flashes their plate, to get
  their attention. A message says who rang. You can ring once every five seconds. Watchers cannot ring.
  A rude, mean or evil computer player rings yours over and over, and the notice says which one and why (you are slow, or you insulted it). Ring a computer player's bell and it answers in the chat; turning **Bot chat** off stops it.
- **Ping a card:** right-click any card on the battlefield, yours or anyone's, and choose **Ping this
  card**. It chimes and flashes on everyone's screen for a few seconds and the log says which card it was.
- **Time taken:** beside each name, ⏱ counts how long the game has been waiting on that player: at the
  free table during their turn, in a rules game whenever they have something to decide. It stops while
  nobody is connected.
- **The monarch (free table):** the small crown beside a name makes that player the monarch, and takes
  the crown from whoever had it. Click the lit crown to take it off. Each takes two
  clicks, so that a stray one does nothing: the first asks **Sure?**. Everyone sees the crowning, and a
  stolen crown flies to its new owner. The free table does not draw the monarch's card for you.
- **Big plays:** when someone else puts a card onto the battlefield (or, in a rules game, casts a
  spell), it is shown large for a moment. Lands, tokens and face-down cards are left out. Turn it off
  under **Settings, Display and Sound, Big plays**.
- **New card:** the card you have just drawn glows in your hand until you point at it or your turn
  passes (in a rules game, also when you pass priority).
- **Free mulligans:** in the waiting room, **Game settings, Opening hand** sets how many mulligans cost
  no card. **Usual rule** means none at a free table, and in a rules game the first one when three or
  more are playing.
- **Why can't I play this?** In a rules game, point at or click a card in your hand: the **Card** tab
  lists every reason it cannot be played right now (whose turn it is, mana, colours, targets and so on).
  At a free table nothing is ever refused; the Card tab only says whether your mana would cover it.
- **Card backs:** the back you have equipped shows on your library, your hand as others see it, your
  face-down cards (even on someone else's side), your seat in the waiting room, and when you shuffle,
  search or look through your library.

Drag the borders between panels to resize them. Opponents' hands show as card backs, and on your turn
**Attack** tells an opponent you are attacking them.
Command Tower and similar cards count your commander's colours. A token you send to exile plays the exile
sound. Your playmat picture is held by the host only while someone in the room is connected: your app
sends it again each time you join. Each room may hold about 22 MB of playmat pictures.

## Known issues

**Mana and highlights**

- A Treasure, or anything else you sacrifice for mana, counts every time it is untapped. After using it,
  move it off the battlefield yourself.
- If a card has a second mana ability the app can't read, only the part it can read is counted. Cards
  you seem unable to cast then glow yellow, not dimmed.
- When some mana source can't be read, a card with X in its cost says "X of at least N": the real
  limit may be higher.
- A cost written `{P}` is treated as any one mana (colorless too), or 2 life. That is a guess. A few unusual cost symbols just glow yellow.
- Face-down cards never count as mana.

**The table**

- A picture that fails to load shows as a drawn card face and is asked for again after about 10 seconds
  (then after longer waits). A card that is missing from your card database gets no picture lookup at all.
- Token pictures are a best guess; some tokens show as a drawn card face.
- When an opponent's token leaves the battlefield you hear the "destroyed" sound, even if it was
  exiled: the game log does not say where it went.

**Connection**

- If the host restarts the program, all games are gone. You go back to the list of rooms and are told so.
- A chat message that could not be sent because you were disconnected stays in the box, with an error.

**Your folder**

- **Re-scan cards** on the main menu fetches what is new in the group's shared folder and reads your
  cards and decks again. It says what changed; nothing needs restarting. A deck file that was saved or
  changed since the last scan shows "cannot be read any more" until you re-scan.
- Custom pictures must be in a sub-folder of `pics\CUSTOM`; loose files there are not found.

## Host settings

For whoever runs the server by itself (`npm run server`, or the packaged `ProxyTable.exe`) instead of
hosting from the app. Set these as environment variables before starting. The ones in the table take a whole number, except `HOST`; a wrong
number stops the program with a message.

| Setting | Meaning | Default |
| --- | --- | --- |
| `PORT` | Port to listen on | 8787 |
| `HOST` | The one network address to listen on; `127.0.0.1` means this computer only | every address |
| `MAX_ROOMS` | Rooms open at once. When full, a room nobody is connected to is removed to make space | 500 |
| `ROOM_TTL_MS` | How long a started game whose connections all dropped waits for someone to come back, in milliseconds. It is not listed meanwhile. At most 2147483647 (about 24 days) | 300000 (5 minutes) |
| `MAX_SOCKETS_PER_ADDRESS` | Connections at once from one address | 20 |
| `MAX_ROOM_CREATES_PER_MINUTE` | New rooms one address may make per minute | 10 |
| `SOLO_ROOM_TTL_MS` | How long a room with one person waits after they drop, in milliseconds. Never longer than `ROOM_TTL_MS` | 300000 (5 minutes) |
| `MAX_PLAYMAT_BYTES_PER_ROOM` | Room for all the playmat pictures of one room, in bytes. All rooms together have 64 MB, which has no setting | 22373728 (four of the largest moving pictures) |

`STATIC_DIR` (a folder) serves the web client from that folder instead of the built-in one. The window
says so if that folder has no `index.html`. Files whose names start with a dot, and links that lead out of
that folder, are not served.

Through a Tailscale Funnel every player counts as the same address, so they share the two limits for one
address. Hosting from the app raises them to 200 connections and 60 new rooms a minute; a server you start
yourself behind a Funnel needs them raised here.

An unexpected error is written in the window and the program keeps running, so games are not lost. If a
game then misbehaves, close the window and start again.

## The Bookie Zone: betting on your games

Your first finished game from level 1 unlocks the **Sportsbook**. From then on you can bet Pizza Rolls in the
**Bookie Zone**, a den run by a goblin with too many teeth. In an online game it opens by itself once
everyone has a deck and is ready. You have **two minutes**; the game starts sooner when everyone has
locked in. The host can switch the zone off in the room's **Game settings**.

1. Click any outcome to put it on your **bet slip**. You can bet on anyone at the table, also against
   yourself. The box at the top searches every bet.
2. Choose **Parlay** or **Singles**. Singles are separate bets. A parlay puts 2 to 10 picks on one stake:
   all of them must come in, and the pay multiplies, up to 100 times the stake. Once you
   have a pick, the bets it already settles turn gray: with exactly 24 life, every range of that player's life;
   with 10 to 19 tokens, "made 20 or more". Picks that only go together, such as many spells and many in
   one turn, can share a parlay and pay a little less. Singles have no such limit.
3. Type a stake, or use **+25**, **+100** or **All in**, and place it. You can have 20 bets on a game.
   **✕** takes one back until you lock in or the time runs out.
4. Press **Lock in my bets**. **Change my mind** undoes that while there is still time.

**Play without betting** skips it all, and a knight has something to say about that. Bets you had already
placed come back, and the others see that you refused to gamble. **Back to room** takes everyone back to
the waiting room and gives back every bet. Once the game has started bets are locked, and leaving a game
before it is decided loses them. People watching can bet too, if they join before the game starts.

- **The match:** who wins, how many rounds, how long it takes, and what the whole table adds up to.
- **Players:** life at the end, how they go out, who draws first blood, yes-or-no moments and more.
- **Battle stats:** damage, attacks, spells, tokens, mana, draws and most other numbers of the results screen.
- **Grudges:** what one player does to another.
- **Unhinged:** the longest shots on the board.
- **Parlays:** ready-made ones from the bookie.
- **Decks:** each deck's mana curve and what it holds, in numbers. It never names the cards.

Most bets need a rules table. A free table has fewer, because nothing there counts the plays.

No bet pays more than 100 times its stake, and one wild game moves a player's odds only so far.

A winning bet also earns XP, a tenth of the Pizza Rolls it pays, with no limit.

At least one whole turn has to be played. If the game ends before that, every bet is called off: your
Pizza Rolls come back and no bet gives XP. Bonus XP needs that one turn too.

Each outcome shows its chance, what it multiplies your stake by and what you would win. The odds come
from everyone's earlier games and from what is in the decks, so early on they are mostly a plain guess.
In the desktop app your earlier games are read from the group's Google Drive. A bet nobody can
judge (for example the figures of a computer player) gives your stake back.

A rules game settles your bets by itself, and the end screen adds them to your Pizza Roll payout:
what you won or lost, and what the game came to altogether, which can be less than nothing. Your bets do not show
while you play. At the free table, a **Settle wagers** button comes up at the bottom left after everyone's second turn: click it, press **The game is over** and say who won.
