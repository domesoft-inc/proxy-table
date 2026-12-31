# Patch notes

What changed for players, newest first. The app shows these notes after an update and under **What's new**,
so they are written for players. A change that players will notice adds its line under **Next version** in the
same pull request. A release leaves that heading as it is: the app shows it as the version it is. The first
notes after a release turn it into the released number, `## 0.1.24`, and start a new **Next version** above it.

Only headings, lists, bold and `code` are shown as such (`packages/client/src/ui/patchNotesText.ts`).

## Next version

In short: every deck has an evil score, the app leaves your Documents folder alone and asks where to
save things, searching your library is one window instead of two, and long games with music on use less
memory.

### If you used the Proxy Table Decks folder, read this

- Your decks are all still in the app. Nothing was moved or deleted.
- The files in **Documents\Proxy Table Decks** stay as they are, but the app no longer updates them and no
  longer reads changes you make there.
- To go on as before, open the deck editor, press "Open…", then **Also keep copies in a folder…**, and
  choose that same folder.
- If you do not need the files, you can delete the folder.

### Evil score

- **How annoying is your deck to play against?** Every deck now has an evil score from 0.00 to 100.00, from
  **Pure of Heart** to **Evil Incarnate, Banned from Game Night**. It is only for fun: any deck can be played.
- **Long turns, misery and denial count the most:** extra turns, mass discard and sacrifice, stealing cards,
  destroying lands and stopping others from casting. A plain removal spell or counterspell counts a little.
- **Every card has a score from 0 to 10**, with the reasons. Point at a card in the deck editor and look under
  its picture. Homemade cards are scored too, from their text.
- **Deck Analytics** has a new **Evil score** section with your worst offenders.
- **In the waiting room** you see the score of each deck you can choose. Only you see it, until you tick **Show
  my deck's evil score to everyone in the waiting room** under **Settings**, **Gameplay**.
- The scores are estimates. If a card's score looks wrong, tell us which one.

### Your files go where you choose

- **Documents is left alone.** The app used to put a copy of every deck and every edited set file in
  Documents\Proxy Table Decks without asking. It no longer has access to Documents by itself, only to
  files and folders you pick.
- **Export .cod** and **Save as .txt** (it was called "Download as .txt") ask where to save the deck.
- **Export all** asks for a folder and puts every deck there. It never replaces a file: if another file
  has the same name, the new one gets a number.
- **Exporting your mana settings** asks where to save them.
- **Copies of your decks are up to you.** Under "Open…", **Also keep copies in a folder…** picks a folder
  where every deck is also kept as a `.cod` file. Deck files you put there are added to My decks,
  and the ones you exported there before are recognised, not added twice.
  - **Change folder…** picks another one, and **Stop keeping copies** ends it. Files already there stay.
  - A Cockatrice folder cannot be chosen: Proxy Table never changes those.
  - If a copy cannot be written, the app says which folder it was. Your deck is still saved in the app.
- **Card workshop:** **Copy current XMLs** asks where to put the copies, and **Files to upload** shows the
  edited set files in the app's own folder. The workshop makes no second copy any more.

### Searching your library (rules games)

- **One window.** The cards are shown as pictures inside the question itself. The second window that
  covered it is gone.
- **Alphabetical order.** The cards you may take come first, by name.
- **See the rest of your library** by ticking **Also show the cards you cannot choose**.
- **A filter box** appears for eight cards or more. Type a name or a type to narrow them down. What you
  have chosen is listed below the pictures, even when the filter hides it.
- **Keys 1 to 9** pick from the first nine cards you may choose.
- Point at a picture to see the card enlarged.
- Cards you look at from the top of your library, to scry for example, stay in the order they lie in.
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
