// The same meaning in other words, for what sameWordsMost.ts leaves among the most played cards.
// Each pair says what the card does, no more and no less.
type Pair = readonly [RegExp, string | ((...m: string[]) => string)];

export const SAME_NEXT: readonly Pair[] = [
  // Which of them is said as it is done (CR 608.2d), and then the counters come off all of them.
  [/\b([Rr])emove all counters from any number of (?!target\b)([^.\n"]+?)\./g, (_all, r, what) => (r === 'R' ? 'Choose' : 'choose') + ' any number of ' + what + '. Remove all counters from them.'],
  // The X is paid as it resolves, when the target is long chosen: only a payment of that card's mana value brings back a card "with mana value X" (CR 107.3f, 603.3d).
  [/\byou may pay \{X\}\. If you do, return ((?:another )?target [^.\n"]*?) card with mana value X from your graveyard to (the battlefield|your hand)\./g, 'choose $1 card in your graveyard. You may pay {X}, where X is its mana value. If you do, return it to $2.'],
];
