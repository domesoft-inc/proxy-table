# Playing Proxy Table

Proxy Table is an online card table for your homemade cards. One friend, the **host**, runs the game
server; everyone else joins. It shuffles, draws, untaps, keeps life totals and shows what you can cast.
At a **Free table** it never stops you from making a play. At a **Rules table** the game also runs the
rules, and you can still put anything right by hand.

There are two ways to play: the **Windows app**, which is the simplest, and a **web browser**.

## The Windows app

1. Download the setup file from the [Releases page](https://github.com/domesoft-inc/proxy-table/releases)
   and run it. Windows warns that the program is not signed: choose **More info**, then **Run anyway**.
2. The first time, press **Download** to get the group's cards. If you already have them in Cockatrice,
   press **I already have these in a Cockatrice folder** and only what differs is downloaded.
3. Type your name. The app looks for whoever is hosting and shows the list of rooms.

You do not need Cockatrice, and you have no folder to look after: each time it starts, the app fetches
new and changed cards. **Re-scan cards** on the main menu does the same without a restart. When a new
version is out, the app offers it: press **Update and restart**.

**Hosting from the app.** If nobody is hosting, press **Host a game** on the main menu. It needs
Tailscale, a free program, with an account of your own; the app tells you each step. Friends who only
play do not need it. Keep the app open while you play: the server stops when it closes. The first time,
send the address it shows to whoever keeps the group's card folder, so that everyone's app finds you.
Until then friends can type it under **Use a different address**.

App players can skip to [Decks and commander](#decks-and-commander). The next sections are for
playing in a browser.

## What browser players need

- **Google Chrome or Microsoft Edge** on a computer. Firefox, Safari, phones and tablets are not
  supported.
- **Your Cockatrice folder**, with the group's custom sets and your decks. Keep your sets up to date
  (see [Updating cards and sets](#updating-cards-and-sets)): a card you don't have shows as a plain
  placeholder, or, if a real card has the same name, as that real card with no warning.
- **Internet**, for pictures of real cards (they come from Scryfall). Pictures of your custom cards come
  from your own computer.

Someone has to host: from the app (above), or with `ProxyTable.exe`, a single file with everything
inside.

## Hosting with ProxyTable.exe

1. Put `ProxyTable.exe` anywhere, for example on the Desktop, and double-click it.
2. Windows may ask questions the first time:
   - **"Windows protected your PC"**: the program is not signed. If you got it from someone you trust,
     choose **More info**, then **Run anyway**.
   - **A firewall question**: choose **Allow**. If it offers kinds of network, include **Private
     networks**. Windows may call the program "Node.js JavaScript Runtime", which is the engine inside
     it. If you press Cancel, friends cannot connect: see **Friends can't connect?** below.
3. A black window appears, like this (your numbers will differ):

   ```
   Proxy Table server is running.
     On this computer: http://localhost:8787
     On your network:  http://192.168.1.20:8787
   ```

4. **Leave that window open while you play.** Closing it ends every game.

To check that it works, open the "On this computer" address in Chrome or Edge.

**"Port 8787 is already in use"**: usually the program is already running in another window. Use that
one, or close it. If something else is using the port, pick another number: open the folder that holds
`ProxyTable.exe`, click the address bar at the top, type `cmd`, press Enter, then type these two lines:

```
set PORT=9000
.\ProxyTable.exe
```

Then use `9000` instead of `8787` in every address.

## Connecting friends

### Same Wi-Fi or home network

Everyone opens the **On your network** address, for example `http://192.168.1.20:8787`. If the window
lists several, try the one starting with `192.168.` or `10.` first. The browser may say "Not secure";
that is expected for an address like this.

The host can open the same address, or `http://localhost:8787`.

### Friends can't connect?

If the game opens on the host's computer but a friend's browser only waits and gives up, Windows
Firewall is usually the reason. On the host's computer:

1. **Make your home network Private.** Open **Settings > Network & internet**, click your Wi-Fi or
   Ethernet connection, and set **Network profile type** to **Private**. Windows often marks a home
   network as Public, and permission for private networks does not apply there. Only do this for a
   network you trust.
2. **Allow the program.** Open **Allow an app through Windows Firewall** from the Start menu and press
   **Change settings** first (until then nothing can be ticked). Find **Node.js JavaScript Runtime** or
   ProxyTable and tick it under **Private**. If neither is listed, use **Allow another app** and pick
   `ProxyTable.exe`.

Also check that the friend is on the same network (not a guest Wi-Fi) and typed the **On your network**
address.

### Over the internet

Tailscale and Cloudflare are other companies' tools. The host installs them and follows their
instructions.

**1. Tailscale Funnel (recommended).** Friends install nothing, and the address is the same every time.
This is what **Host a game** in the Windows app does for you. By hand:

- The host installs Tailscale and signs in with a free account. Your computer's name in Tailscale
  becomes part of the address, which anyone can look up, so don't use your real name there.
- With `ProxyTable.exe` running, open a PowerShell window and run:

  ```
  tailscale funnel 8787
  ```

- The first time it shows a web page where you turn Funnel on. The address can then take a few minutes
  to start working.
- Everyone opens the `https://` address it prints, the host too. Press Ctrl+C in that window when you
  are done, and the address stops working.
- Whoever has the address can see every room and join or watch, so send it only to friends.

**2. A private network with Tailscale.** Only people you invite can reach your computer.

- The host and each friend install Tailscale and sign in, each with their own account.
- The host shares their computer with each friend (in Tailscale's admin page: Machines, your computer,
  Share). Each friend accepts the invitation.
- Start `ProxyTable.exe` with Tailscale running. Friends open `http://` + the host's Tailscale address +
  `:8787`. That address starts with `100.`; Tailscale shows it, and the Proxy Table window should list
  it too.

**3. A Cloudflare quick tunnel.** Friends install nothing.

- The host installs Cloudflare's `cloudflared`, starts `ProxyTable.exe`, then in a second window runs:

  ```
  cloudflared tunnel --url http://localhost:8787
  ```

- It prints an address ending in `trycloudflare.com`. Everyone opens that.
- Anyone who has the address can reach your server while the tunnel runs, so send it only to friends.
  Cloudflare does not promise these free tunnels will stay up.
- The address is new each time. Your browser treats it as a different website, so it won't remember
  your folder, name, deck or mana settings (Export them from the table before closing, below).
- The server sees everyone behind the tunnel (or Funnel) as one visitor, so its limits (20 connections
  at once, 10 new rooms a minute) are shared by the whole group. That is enough for four players.

**4. Port forwarding (least safe).** On your router, forward TCP port 8787 to the host computer. Friends
open `http://` + your public IP address + `:8787`. Anyone on the internet can then reach the program,
nothing is encrypted, and there is no lock: whoever opens the address sees the list of rooms and can
join or watch any of them. Remove the forwarding when you are done.

## Choose your Cockatrice folder

The first screen asks for your Cockatrice folder. It is usually:

```
%LOCALAPPDATA%\Cockatrice\Cockatrice
```

This is inside AppData, which is hidden. In the folder window, click the address bar at the top, paste
the line above, press Enter, then confirm. It is the folder that holds `cards.xml`, `customsets`,
`decks` and `pics`.

- If you opened a friend's address (`http://...`), there is one button, **Choose Cockatrice folder**.
  The browser may call this an **upload** and ask you to confirm uploading a lot of files. Your files
  are not uploaded: the page only reads them on your computer.
- On `localhost` or an `https://` address there are two. **Choose Cockatrice folder** lets the browser
  remember the folder (next time you may see **Use the last folder**). If the browser refuses to open
  the folder, press **Choose folder another way**.

The first time takes longer, because the whole card database is read. It is then saved in your browser.

The host's program only receives your name, your chat messages, the names, set codes and collector
numbers of cards, and the playmat picture you choose. At a rules table it also gets the rules text of
your deck's cards. Card pictures never leave your computer.

## Updating cards and sets

The Windows app does this for you. In a browser, your own Cockatrice folder is used, so update that,
then press **Re-scan cards** on the main menu.

- **New official cards:** in Cockatrice, **Help**, **Check for Card Updates…**, and follow the steps.
- **A custom set that changed:** in Cockatrice, **Card Database**, **Open custom sets folder**. Copy the
  new `.xml` over the old one, with the same file name. Don't use **Add custom sets/cards** for this: it
  adds a second copy beside the old one.
- **Its pictures:** **Card Database**, **Open custom image folder**. Put them in that set's own
  sub-folder, for example `pics\CUSTOM\My Set\My Card.png`. Loose files are not found. A picture is
  named after its card (jpg, jpeg, png or webp), with `_` for characters Windows does not allow.
- **Everyone needs every set in play.** To share one, zip the set's `.xml` and its picture folder.
- **Decks:** save the deck before the game starts. It cannot change during a game.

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
deck editor. It uses the cards in your Cockatrice folder: the normal card database and your group's
custom sets.

**Where your decks are kept.** Decks you build here are saved in this browser, on this computer, as
"My decks". They save by themselves a moment after every change (the top right corner says "Saved in
this browser"). Nothing is ever written into your Cockatrice folder. To have a deck in Cockatrice too, or
on another computer, press **Export .cod** and move the downloaded file into your Cockatrice `decks`
folder. Clearing the browser's site data deletes My decks, so export the ones you care about ("Open…"
has an **Export all** button).

In the desktop app, every deck you save is also written as a `.cod` file into a folder named
**Proxy Table Decks** in your Documents. It works the other way too: put a `.cod` file in that folder
and it shows up in My decks when you next come back to the app. Edit a file there and its deck takes
the change (**Undo** takes it back). If you also changed that deck in the app, the file becomes a second
deck, so that neither is lost. The app never writes over or removes a file you put there yourself: if
you change that deck in the app, it writes its own copy beside yours. Deleting a deck removes the
file the app wrote for it, unless you have edited it since.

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
outside your commander's colours. It is advice only: you can save and play any deck. The box above the
keywords narrows them to one card type. "In a rules
game" counts how many of your cards the rules table plays for you, partly, or leaves to you.

**Tokens** (in the tokens tab) lists what your deck can make. Pick the art you want, or **Random** for a
different art on each token you make.

**Sample Hand** draws seven cards from the deck so you can see what an opening hand looks like, and
works out the chance of drawing a card.

**Cut Helper** shows two cards of your deck at a time. Keep one and a copy of the other moves to the
maybeboard, until the deck is down to the size you set. Undo brings a card back.

**Flashcards** shows a card's name; say what it does, then press **Show answer**. Cards you did not
know come round again.

**Combos** is where you name cards that work together and see the chance of having drawn them all by
each turn. Combos are kept in this browser, for each deck, and are not part of an exported file.

**Opening, importing and exporting.**

- **Open…** lists My decks and the decks in your Cockatrice folder. Opening a Cockatrice deck makes a
  copy in My decks; the file in the folder is never changed. Here you can also duplicate, export or
  delete a deck (the ⋯ button beside it). Each deck shows its banner card, or else its commander, and
  you can search by deck or commander name.
- **Import…** takes a pasted list (lines like `1 Card Name`, with optional headings Commander, Deck,
  Sideboard) or a `.cod` or `.txt` file. If a name is not in your card database you are shown the
  closest names to pick from.
- **Export .cod** downloads the deck as a Cockatrice deck file. **Copy as text** gives the list as text
  to paste somewhere else.

**Playing a deck you built.** Nothing more to do: when you join a room, My decks are in the deck list
next to the Cockatrice ones.


## Create, join or watch a room

After your folder has loaded you see the **list of rooms** on this server. It updates by itself:
there is nothing to reload, and no code to type or pass on. Everyone who can open the game's address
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

**What watchers see of your hand.** Watchers see your hand, your side panel (log, card, keywords and
chat box) and the windows you open, with your mouse over them, the cards you drag and the cards you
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
- Reloading the page brings you back to your seat. On an `http://` address you choose the folder again
  first. If you type a different name when you come back, your seat takes the new name (unless another
  player in the room already has it).
- If a room refuses you (it is full, or the name is taken), you go back to the list of rooms with the reason.
- If the host restarted the program, the old rooms are gone. You are back on the list of rooms with a
  note saying that the room is no longer open; create a new one.
- After the start, if you closed the tab or the browser crashed, open the address again and type the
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
- **Level and kit.** Each computer player has a hidden player level, shown only on the end-of-game screen, from 1 to 1,000,000 (usually near the
  players' own, very high ones rare), and wears the card backs, borders and emotes someone of that
  level would have collected.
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

## Your profile: level, Pizza Rolls and chests

Your level, XP, win streak, Pizza Rolls, challenges, chests and everything you have bought are your
**profile**. It is saved on your own computer. There is nothing to sign in to: open the app and it is
there. Under the list of rooms the main screen shows your level and Pizza Rolls, with your
**Inventory** and **Match History**. Your chests are in the Inventory, on its **Chests** tab. Once
you unlock the challenge board it appears down the right side of the main screen. It starts with
three challenges and gains one more every ten levels (four at level 10, five at level 20). You can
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
  numbers that add to your match score. The other numbers are just for bragging.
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
unharmed.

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
- If you play in a web browser instead of the app, the profile is kept in that browser, separately for
  each web address. Clearing the browser's data erases it.
- Progress from before this was added is not carried over.

## The casino

The casino stays hidden until you reach **level 10**. The game that gets you there, or your next one if you are
already past it, drops a **Casino Chip** on your receipt, and from then on **Casino**, the button with the poker chip on the main screen, opens the casino floor: click a game to play it. There is no real money
in it. Playing alone works with nobody hosting;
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
  the more it pays. Past 3,000 marbles each one you see stands for a pack. Every course is new, mixed from 80 kinds of
  obstacle: windmills, cannons, buzzsaws, trapdoors, flippers, slime, moon gravity and many more. Leaving during a race loses
  your bet.
  With **With friends**, up to four of you race on your game server: anyone can change the marbles or
  the length, each backs a marble and bet of their own, and it starts when all press **Ready**.
  The race fills the window; **Show the controls** puts it back in its place.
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

### Slot machine

- Pick a bet of 10, 25, 50 or 100 and press **Spin**. There are no free spins.
- Three alike pay the most, three pizza rolls most of all (250 times your bet). Any two alike give your
  bet back. The screen shows the whole pay table.
- Over many spins you get back a bit less than you put in, so games stay the best way to earn.
- Three in a row plays a jingle and the machine spits out pizza rolls. Its sounds follow the card
  sounds volume in **Settings**.
- The spin is decided and saved as soon as you press it; closing the app does not undo it.

### Blackjack

- Type any bet you like, up to all your Pizza Rolls (or press **All in**), and press **Deal**. Get closer to 21 than the dealer without going
  over. Aces count 1 or 11; jacks, queens and kings count 10.
- **Hit** takes a card, **Stand** ends your turn, **Double** doubles the bet for exactly one more card.
- A win pays your bet, an ace with a ten dealt pays one and a half times, a tie gives the bet back.
- The dealer stands on 17. There is no splitting or insurance yet.
- A hand you leave half played is still there when you come back.
- **With friends:** up to four sit at one table against the same dealer. One of you presses **With
  friends** and opens a table, the others sit down at it, and everyone presses **Bet**. You play your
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
- **Log:** long lists of revealed or milled cards end with "and N more". If you pass the turn for a
  disconnected player, the log says so.
- **Undo** takes back your last action, only while nobody else has done anything since. It can't undo the
  start, a shuffle, a mulligan, a draw, looking at or searching your library, a mill, a reveal, or a pass
  or phase change that drew you a card. Those would take back something another player has already seen, or roll the dice again.
- Point at any card to see it large: just the card, with nothing written under it. The **Card** tab on the right shows the card you last pointed at or clicked, with its
  full text.

**Finding your way around the table**

- Each player has a **seat plate**: name, life, cards in hand and library, their graveyard, exile and
  command zone, and counters. A gold outline and the words **active** or **your turn** show whose turn it
  is; **⚠ disconnected** marks a player who lost their connection. A small swatch beside the name shows
  the player's playmat.
- Battlefields are sorted into rows: creatures in front, other permanents, lands at the back. Identical
  cards share one **pile** with a number (**×3**); click the number to spread them out, Shift-click the
  pile to tap or untap all of them, or right-click for **Tap all**. Hold the pointer over the number for a
  reminder. To break one pile up, right-click it and choose **Split into single cards**. Copies with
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
- **Keywords:** the **Card** tab lists the shown card's keywords; click one to read what it means. The
  **Keywords** tab has them all, with a search box. Drag the bar under the card art to make the art
  bigger or smaller (double-click it to reset), and drag the panel's left edge for a wider panel.
- The right side of the screen has tabs: **Log**, **Chat** (where you type; `/whisper` opens a box to send one player a private message, which is all a watcher can send), **Card**, **Keywords** and **Mana** (a rules game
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
  at random). It starts calm and grows more dramatic when there are attacks, big hits or lots of cards heading to graveyards and exile, then settles again. A heartbeat
  joins at 5 life or less (or when poison or commander damage is nearly fatal), and at 0 or less, while
  you are still in the game, the music turns heavenly. If you are watching, you hear what the player you
  are watching hears. It starts after your first click if your
  browser holds it back. **Music** in **Settings** > **Display and Sound** has its own volume and
  **Mute**.
- When it becomes your turn you hear a sound. If you are in another tab or window at that moment, the
  tab's title flashes **Your move — Room …** until you come back. In a rules game the same happens
  whenever the game waits for you, also on someone else's turn (with a softer chime).

## What can I cast?

Under your life total, **Mana** shows how much you can spend now: what your untapped cards can make,
plus any mana already floating, with the colours beside it. A card that makes either of two colours
is counted under both. A **+** means some card may make more than the number says.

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
remembered for that card name, in your browser. **Export** saves all your settings to a file and **Import** loads one, so one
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

- Pick your deck as usual. The page also sends the rules text of your deck's cards (never the pictures),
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
- Under it: **Pass to end of turn** keeps passing for you until the turn ends; **Pass until your
  turn** keeps passing until your next turn begins; **Pass until something happens** keeps passing until
  something changes (press the button again to stop). The first two still stop if an opponent casts
  something. **Cancel** appears while you
  are casting something and takes it back. **Undo** is lit while you can take back your last action.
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
| **E** | Pass to end of turn |
| **N** | Pass until something happens; again to stop passing |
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
- When the game lets you see cards of your library (a search, or a look you asked for), they appear in a
  panel along the bottom of the table. **Done** hides it; it comes back when the cards change.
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
- **The monarch, the city's blessing and emblems** show next to a player's name; hold the pointer over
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
  a draw, a shuffle, a reveal or a mulligan. A fix that drew, shuffled or showed cards cannot be undone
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
  - **Enlarged card:** turn the large copy of the card under the pointer on or off.
  - **Animations:** **Full** (cards slide, turn, arrive and fade away as they leave), **Minimal** (only
    tapping, untapping and highlights move) or **Off**. If your computer is set to reduce motion, it
    starts at Off. Your browser remembers your choice.
  - **Layout:** fold the side panel away, and **Reset layout**.
  - **Playmat:** pick a built-in mat or use your own picture.
- **Display and Sound:** **Fill the screen** (press Esc to come back), the volumes, and your own sound
  files. The sounds include **Your turn starts** and, in a rules game, a softer chime for **The table
  needs you on another turn** (when the game waits on you during someone else's turn).

- **Ring a bell:** the 🔔 on another player's name plate chimes for them and flashes their plate, to get
  their attention. A message says who rang. You can ring once every five seconds. Watchers cannot ring.
  A rude, mean or evil computer player rings yours over and over, and the notice says which one and why (you are slow, or you insulted it). Ring a computer player's bell and it answers in the chat; turning **Bot chat** off stops it.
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
sound. Your playmat picture is held by the host only while someone in the room is connected: your browser
sends it again each time you join. Each room may hold about 1.4 MB of playmat pictures.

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

- After updating cards, a custom set, pictures or a deck in Cockatrice, go to the main menu and press
  **Re-scan cards**. It says what changed; nothing needs restarting. On an `http://` address (or with
  **Choose folder another way**) it asks you to choose the folder again, because the app sees your
  files as they were when you chose it. In the Windows app it also fetches what is new in the group's
  shared folder. A deck that was saved or changed after you chose the folder shows "cannot be read any
  more" until you re-scan.
- Custom pictures must be in a sub-folder of `pics\CUSTOM`; loose files there are not found.
- Only the folder you choose is read. If you moved your decks or pictures elsewhere in Cockatrice's
  settings, they are not found.

## Host settings

For whoever runs `ProxyTable.exe` or `npm run server`. Set these as environment variables before
starting (as with `PORT` above). The ones in the table take a whole number, except `HOST`; a wrong
number stops the program with a message.

| Setting | Meaning | Default |
| --- | --- | --- |
| `PORT` | Port to listen on | 8787 |
| `HOST` | The one network address to listen on; `127.0.0.1` means this computer only | every address |
| `MAX_ROOMS` | Rooms open at once. When full, a room nobody is connected to is removed to make space | 500 |
| `ROOM_TTL_MS` | How long a started game whose connections all dropped waits for someone to come back, in milliseconds. It is not listed meanwhile | 300000 (5 minutes) |
| `MAX_SOCKETS_PER_ADDRESS` | Connections at once from one address | 20 |
| `MAX_ROOM_CREATES_PER_MINUTE` | New rooms one address may make per minute | 10 |

`STATIC_DIR` (a folder) serves the web client from that folder instead of the built-in one. The window
says so if that folder has no `index.html`. Files whose names start with a dot, and links that lead out of
that folder, are not served.

Two limits have no setting here yet: the 5 minutes for a one-player game, and how much of the 64 MB
allowance for playmat pictures one room may use (about 1.4 MB).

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
   all of them must come in, and the pay multiplies, with no top limit. Picks that go together pay less, and
   picks that cannot both happen are refused.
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
