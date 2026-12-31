# Patch notes

What changed for players, newest first. The app shows these notes after an update and under **What's new**,
so they are written for players. A change that players will notice adds its line under **Next version** in the
same pull request. A release leaves that heading as it is: the app shows it as the version it is. The first
notes after a release turn it into the released number, `## 0.1.24`, and start a new **Next version** above it.

Only headings, lists, bold and `code` are shown as such (`packages/client/src/ui/patchNotesText.ts`).

## Next version

In short: every deck has an evil score, endless combos can be repeated with one number, passing until your
turn works, your decks are files you can open the folder of, the app leaves your Documents folder alone,
searching your library is one window, and long games with music on use less memory.

### If you used the Proxy Table Decks folder, read this

- Your decks are all still in the app. Nothing was moved or deleted.
- The files in **Documents\Proxy Table Decks** stay as they are, but the app no longer updates them and no
  longer reads changes you make there.
- To go on as before, open the deck editor, press "Open…", then **Choose another folder…**, and
  choose that same folder.
- If you do not need the files, you can delete the folder.

### Evil score

- **How annoying is your deck to play against?** Every deck now has an evil score from 0.00 to 100.00, from
  **Pure of Heart** to **Evil Incarnate**. It is only for fun: any deck can be played.
- **Long turns, misery and denial count the most:** extra turns, mass discard and sacrifice, stealing cards,
  destroying lands and stopping others from casting. A plain removal spell or counterspell counts a little.
- **Your deck's title and score** stand above its cards in the deck editor and follow every change you make.
  Click them to see your worst offenders in **Deck Analytics**.
- **Every card has a score from 0.00 to 10.00**, with a title and the reasons. Point at a card in the deck
  editor and look under its picture. Homemade cards are scored too, from their text.
- **In the waiting room** you see the score of each deck you can choose. Only you see it, until you tick **Show
  my deck's evil score to everyone in the waiting room** under **Settings**, **Gameplay**. Computer players
  always show theirs.
- The scores are estimates. If a card's score looks wrong, tell us which one.

### Faster big games

- **Less waiting on crowded tables.** With hundreds of tokens on the table, each play is handled four to five times
  quicker. Ordinary tables are a little quicker too.
- **Big token armies stay quick, however you made them.** Once you have more than 100 tokens that are exactly
  alike, 20 stay on their own and the rest become one card with a number on it. This happens between plays,
  never in combat.
- **Much less to send.** Updates of the table are compressed, which helps most on slow connections.

### Your files go where you choose

- **Documents is left alone.** The app used to put a copy of every deck and every edited set file in
  Documents\Proxy Table Decks without asking. It no longer has access to Documents by itself, only to
  files and folders you pick.
- **Export .cod** and **Save as .txt** (it was called "Download as .txt") ask where to save the deck.
- **Export all** asks for a folder and puts every deck there. It never replaces a file: if another file
  has the same name, the new one gets a number.
- **Exporting your mana settings** asks where to save them.
- **Your decks as files, where you can find them.** Every deck is also kept as a `.cod` file in the app's own
  folder. Under "Open…", **Open folder** shows them, and **⋯** then **Show file in folder** shows one deck's
  file. The decks of your Cockatrice folder have an **Open folder** button too.
  - **Choose another folder…** keeps the files where you like. Deck files you put there are added to My
    decks, and the ones you exported there before are recognised, not added twice.
  - **Use the app's own folder** goes back. Files already in the other folder stay.
  - A Cockatrice folder cannot be chosen: Proxy Table never changes those.
  - If a file cannot be written, the app says which folder it was. Your deck is still saved in the app.
- **Card workshop:** **Copy current XMLs** asks where to put the copies, and **Files to upload** shows the
  edited set files in the app's own folder. The workshop makes no second copy any more.

### Endless combos (rules games)

- **Show it three times, then say how often.** When you have played the same loop three times, **Infinite loop
  detected** pops up and asks how many times to repeat it. Loops that change life, counters or damage go up
  to 9,007,199,254,740,991. Loops that make tokens go up to 2,147,483,647 tokens, made in a single step, and
  loops that make mana up to 1,000. Loops that move cards go up to 500, because each round has to be played. **Not now** shrinks the pop-up to a button.
- **Huge token boards stay fast.** Past a hundred tokens, one token with a gold number (×2B) stands for the
  others. They attack together, and count for everything that counts creatures. A block, a target or a
  sacrifice takes one of them. Right-click it to take some out.
- **Loops that never end are a draw.** When a loop goes on by itself and nobody is losing to it, everyone is
  asked whether the game is a draw. Anyone who can stop it says so, and play goes on.
- **Very large numbers are shortened** on the table (1.5M). Point at a life total to see all of it.
- **Everyone gets a say first.** The others see the loop and what each round does, and choose **Let it run** or
  **Respond now**, which stops it so that they can act. Or they type how many times it may run before they
  respond. If several players want to respond, the earliest one decides.
- It stops by itself when a player is out or a round comes out differently, and **Undo** takes it all back
  unless hidden cards were shown.

### Mana you have and mana you can make

- **Floating** (rules games) is new under your life total: the mana you have made and not spent yet, with how
  much of each color. It is lost when the step or phase ends, so check it before you pass.
- **Can make** is what the old **Mana** number was for: what your untapped cards can still make. Floating mana
  is no longer added to it.
- **Opponents' floating mana** shows on their plate, by color, while they have any.
- A lot of mana is shown as one symbol and a number, also in the box where you pay for a spell.

### Passing (rules games)

- **Pass until your turn** and **Pass to end of turn** work again. They used to end at the first spell an
  opponent cast. Now you may respond, and after you pass the waiting goes on.
- **Pass until something happens** now also works while an opponent's spell or ability is on the stack.

### Opening hands (rules games)

- **The question says how many cards you would keep.** After mulligans it used to say 7, and then asked you to
  put cards back. Now it says, for example, "Keep 5 of these 7 cards?" and what another mulligan would cost.

### Searching your library (rules games)

- **One window.** The cards are shown as pictures inside the question itself. The second window that
  covered it is gone.
- **Alphabetical order.** The cards you may take come first, by name.
- **The enlarged card** you get by pointing at a card is no longer hidden behind the question.
- **See the rest of your library** by ticking **Also show the cards you cannot choose**.
- **A filter box** appears for eight cards or more. Type a name or a type to narrow them down. What you
  have chosen is listed below the pictures, even when the filter hides it.
- **Keys 1 to 9** pick from the first nine cards you may choose.
- Point at a picture to see the card enlarged.
- Cards you look at from the top of your library, to scry for example, stay in the order they lie in, top first.
- When you may choose several cards, each shows its number in the order you picked them.
- Choosing cards from a graveyard or from exile works the same way.

### What's new, in the app

- After an update, the app shows what changed, once. **What's new** on the home screen shows it again, with
  the notes of earlier versions.

### Less memory in long games

- **Music:** making a song left a large amount of memory in use until the app was closed. It is now given
  back about ten seconds after the music is ready. In our test, with the same music loaded, that took
  memory use from 367 MB to 194 MB.
- **Cards with a border or aura** could stay in memory after they had left the table, most of all with the
  window minimised. They are let go now.
- **Waiting room and casino music** is let go when a game starts. It may take a moment to start again
  when you go back there.
- **Chest pictures** in the store are let go when you close the chests.
- **Button and card effect sounds** are made once and used again, instead of anew every time.

If the app's memory still climbs during a long game, please tell us how long you played and whether the
music was on.

### Fixed

- Cards you look at from the top of your library were shown bottom card first in rules games. The top card
  is now first.
- When another player reveals cards from the top of their library, the top card is first there too.
- **Export all** no longer hangs when two decks have the same very long name.
- The featured prize in the casino moves again. It was moving a thousand times too slowly, so it looked
  frozen.
- A card with a border or aura that left the screen and came back could have it drawn twice over.
- In the mana panel, an old "Import failed" message goes away as soon as you press Export.
