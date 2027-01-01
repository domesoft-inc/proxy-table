// The same meaning in other words, for what sameWordsMost.ts leaves among the most played cards.
// Each pair says what the card does, no more and no less.
type Pair = readonly [RegExp, string | ((...m: string[]) => string)];

export const SAME_NEXT: readonly Pair[] = [
  // Which of them is said as it is done (CR 608.2d), and then the counters come off all of them.
  [/\b([Rr])emove all counters from any number of (?!target\b)([^.\n"]+?)\./g, (_all, r, what) => (r === 'R' ? 'Choose' : 'choose') + ' any number of ' + what + '. Remove all counters from them.'],
  // The X is paid as it resolves, when the target is long chosen: only a payment of that card's mana value brings back a card "with mana value X" (CR 107.3f, 603.3d).
  [/\byou may pay \{X\}\. If you do, return ((?:another )?target [^.\n"]*?) card with mana value X from your graveyard to (the battlefield|your hand)\./g, 'choose $1 card in your graveyard. You may pay {X}, where X is its mana value. If you do, return it to $2.'],
  // One counter on each of two targets, at the same time.
  [/\bput (an? [^.\n"]*? counter) on each of (up to one target [^.,\n"]+? and up to one target [^.,\n"]+?)\./g, 'choose $2. Put $1 on each of them.'],
  [/\b(put a [a-z ]*card) with mana value less than or equal to the number of ([a-z]+ you control) onto the battlefield from your hand or graveyard( with [^.\n"]*?)?\./g, '$1 with mana value X or less from your hand or graveyard onto the battlefield$3, where X is the number of $2.'],
  // Two sentences about one creature, the second for as long as this lasts.
  [/\b(suspect target [^.\n"]+?\. )As long as (~|this [a-z]+) remains on the battlefield, that creature is also goaded\./gi, '$1That creature is goaded for as long as $2 remains on the battlefield.'],
  [/\ball goaded and\/or suspected creatures\b/g, 'all creatures that are goaded or suspected'],
  // "They" are the attackers, and no players are named.
  [/^(Whenever one or more [^.,\n]*? you control attack, )they (gain|get)\b/gm, '$1those creatures $2'],
  [/\b(you may exchange control of (?:~|this [a-z]+) and that spell\. If you do, you may choose new targets for )the spell\b/g, '$1it'],
  [/\b(Target player adds [^.\n"]*\. The next [a-z ]*spell )they cast\b/g, '$1that player casts'],
  [/\bland cards that have different names, exile them\b/g, 'land cards that each have different names, exile them'],
  [/\bchoose a card at random exiled with (~|this [a-z]+) and put it onto the battlefield\b/g, 'put a card exiled with $1 at random onto the battlefield'],
  [/\b(Whenever a mana ability of (~|this [a-z]+) resolves, put )a number of (\+1\/\+1 counters) on it equal to the amount of mana \2 produced\b/g, '$1that many $3 on $2'],
  // One condition on what may be done while the cards are there.
  [/\b(Look at the top [a-z]+ cards of your library and exile them face down\. )For as long as they remain exiled, you may play them (if you control [^.\n"]+)\./g, '$1You may play them for as long as they remain exiled $2.'],
  [/\. Then reveal cards from the top of your library until you reveal\b/g, '. Reveal cards from the top of your library until you reveal'],
  [/\b([Cc]hoose an? ([a-z]+) you control\. )Then search your library for ([^.\n"]+? cards?) which have the same name as the chosen \2\b/g, '$1Search your library for $3 with the same name as that $2'],
  // Nothing else there could be sacrificed: "it" is the one the trigger is about.
  [/\b(When(?:ever)? (~|this [a-z]+) (?:deals combat damage to (?:a player|an opponent)|attacks|enters), you may pay (?:\{[^}]+\})+ and sacrifice )it\b/g, '$1$2'],
];
