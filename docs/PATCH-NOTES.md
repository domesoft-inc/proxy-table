# Patch notes

The app shows these to players after an update. Add a note with one command, not by hand:

`node scripts/patch-note.mjs new "Evil score" "See how annoying your deck is to play against."`

- The kinds are `important` (the player has to do something), `new`, `better` and `fixed`.
- Say what the player can do now or will notice, in a sentence or two. Leave out how it works, and
  whatever only we would notice. Details go in `docs/PLAYING.md`.
- The same title again replaces the note. A change to something still listed here changes its note.
- The first note after a release: run `node scripts/patch-note.mjs released 0.1.24` before it.

## Next version

### New

- **Voices in the booth:** J.A.R.V.I.S. and Veronica can be heard now, and say something different each game. Mute them or set how loud they are in Settings.

### Better

- **Music sooner, on less memory:** Songs and sounds get ready in about half the time, and the home screen needs much less memory for its music.
- **Keyword search:** In the card workshop, Keywords now puts names that start with what you typed at the top.
- **Crowds of tokens:** Making or losing hundreds of tokens at once takes the game much less time to work out.

### Fixed

- **Creatures with no abilities:** Cards that ask for a creature with no abilities, or count them, now see the abilities other cards give or take away.
- **Rare card rulings:** Damage dealt at a later step now reaches a player. Creatures that only attack in a group now count against one that only attacks alone.

## 0.1.28

### Better

- **More cards play themselves:** Fourteen more cards work in rules games, such as ones that swap life totals or give each opponent a different creature.

### Fixed

- **Planeswalker conditions:** In rules games, a planeswalker's "Activate only if" now has to be true before the ability can be used.

## 0.1.27

### New

- **Win streaks on show:** The waiting room and the Bookie Zone show how many games in a row each player has won.

### Better

- **Casino skill games:** A round now costs what Bronze pays: 30 Pizza Rolls, or 60 for a race. After a Platinum chest, that game gives no other for 6 hours.
- **Library in the log:** At the free table the log says when a library is rearranged, and when a search ends without a shuffle. It never names a card.
- **Fair pay for endless combos:** Each thing you do counts only up to a limit towards XP and Pizza Rolls, so a billion tokens wins the game but not a fortune.
- **Coming through unharmed:** Its bonus XP needs four rounds. Never taking combat damage now pays 1,000 XP, and only if somebody attacked you.
- **Betting limits:** A bet pays up to 100 times its stake. One wild game no longer throws off the odds on a player.

### Fixed

- **Choosing blockers:** Attackers stay lit and show their real power and toughness. The box adds up the damage you have not blocked yet.
- **Evil score:** A homemade card with the name of a real one now counts with its own text in a deck's score.
- **Uncounterable spells:** A spell that can't be countered only under a condition is now read, and the game follows it.
- **Face-down cards and Undo:** You can't undo an action that let somebody look at a hidden card, such as taking a face-down creature.
- **Order of damage effects:** When damage is both redirected and doubled, the affected player now chooses which happens first.
- **Rare card wordings:** About sixty rare wordings and rulings now play as the card says, such as melee, secret votes and copies as they enter.

## 0.1.26

### Important

- **Proxy Table Decks folder:** The app no longer updates it. Your decks are safe. To keep using it, choose it again under Open… in the deck editor.

### New

- **Evil score:** See how annoying each deck is to play against, from 0 to 100. Only you see yours, unless you share it in Settings.
- **Endless combos:** Play a loop three times, then type how often to repeat it. Opponents can let it run or respond.
- **Floating mana:** In rules games, the mana you have made but not spent yet shows under your life total.
- **Your decks as files:** Every deck is also kept as a .cod file. In the deck editor, press Open…, then Open folder.
- **What's new:** You see these notes once after each update. The home screen has a button to read them again.
- **More cards play themselves:** About 9,000 more cards now work in rules games without needing a fix.

### Better

- **Big games are faster:** Huge token armies no longer slow the table. Past 100 alike, most become one card with a number on it.
- **Searching your library:** One window with pictures in alphabetical order, a filter box and number keys.
- **Saving files:** Exports ask where to save. The app no longer puts anything in Documents by itself.
- **Mulligans:** The question now says how many cards you would really keep.
- **Memory:** Long games with music on use much less of it.
- **Huge token stacks:** Every token in a stack now triggers, even with billions of them. Triggers share one spot on the stack with a gold count.

### Fixed

- **Top of a library:** Cards you look at or reveal are shown with the top card first.
- **Export all:** It no longer hangs when two decks have the same very long name.
- **Casino:** The featured prize moves again.
- **Paying costs:** In rules games, a card or counter used up for mana no longer also pays the rest of the same cost.
- **Match statistics:** Attacks, tokens made and creatures lost count every token of a stack, and the biggest single hit is what one of them dealt.
- **Small card wordings, read right:** Rules games: about twenty rare wordings now do what the card says, such as melee, secret votes, shared draws and returned Auras.

## 0.1.25

### New

- **Keyword help:** Point at a card to read what its keywords mean, beside the enlarged card and in the deck editor.

### Fixed

- **Passing:** The pass buttons no longer give up at an opponent's spell: they wait for you, say why, and go on. Your own attack is skipped.
