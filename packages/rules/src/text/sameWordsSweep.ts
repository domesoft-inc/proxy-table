// Texts that say what the reader knows in other words (sameWords.ts says when they are used): the wordings one or two cards print, of cards
// that have nothing else left to read.
type Pair = readonly [RegExp, string | ((...found: string[]) => string)];

export const SAME_SWEEP: readonly Pair[] = [
  // The choice and what hangs on it, each an ability of its own (CR 614.12, 702.14a).
  [/^(As [^\n,.]+ enters, choose a basic land type at random\.) (?=[^\n.]+ has landwalk of the chosen type\.$)/gm, '$1\n'],
  // The turn of the upkeep it waits for (CR 603.7): what begins then ends with that turn.
  [/(\bAt the beginning of your next upkeep, choose a basic land type)\. ((?:~|This creature) gains [^\n.]+ until )the end of that turn\./g, '$1, then $2end of turn.'],
  // Two halves, each while its own condition holds (CR 604.3a, 611.3a).
  [/^(As long as (?:~|this creature) isn't attacking, )its( power and toughness are each equal to [^\n.]+\.) (As long as (?:~|this creature) is attacking, )its( power and toughness are each equal to [^\n.]+\.)$/gm, "$1~'s$2\n$3~'s$4"],
  [/^(During your turn, ~'s power and toughness are each equal to [^\n.]+\.) (During turns other than yours, ~) ?'s power and toughness are each (\d+)\.$/gm, '$1\n$2 has base power and toughness $3/$3.'],
  // Said of each of them as it enters (CR 614.1c): "you didn't cast it" is the same of one that enters under your control.
  [/^(Each [^\n.]*creature you control) that wasn't cast from your hand (enters with [^\n.]+ on it)\.$/gm, "$1 $2 if you didn't cast it from your hand."],
  // The same creatures: those in combat with it (CR 509.1g).
  [/\btarget creature that's blocking (it|~|this creature)\b/g, 'target creature blocking $1'],
  // So many, each of their choice (CR 701.21a).
  [/^(Target opponent|Target player|Each opponent|Each player) sacrifices an? (creature|land|artifact|enchantment|permanent) of their choice for each ((?:creature|land|artifact|enchantment|permanent|card)) ([^\n.,]+)\.$/gm,
    "$1 sacrifices X $2s of their choice, where X is the number of $3s $4."],
  // Two things in one sentence, each an ability of its own (CR 113.6b, 601.2f, 601.3).
  [/^You may cast (~|this card) from your graveyard if you pay (\{\d\}) more to cast it for each other (creature card) in your graveyard\.$/gm, 'You may cast ~ from your graveyard.\n~ costs $2 more to cast from your graveyard for each other $3 in your graveyard.'],
  [/^You may cast (~|this card) from your graveyard, but not from anywhere else\.$/gm, 'You may cast ~ from your graveyard.\n~ can be cast only from your graveyard.'],
  // "This way" is by its escape, and it enters no other way with them (CR 702.138d).
  [/^((?:~|This creature) escapes with [^\n.]+ on it\.) When it enters this way, /gm, '$1\nWhen ~ enters, if it escaped, '],
  [/^Except for creatures named ([^\n.]+?) and artifact creatures, creatures you control can't attack\.$/gm, "Nonartifact creatures you control not named $1 can't attack."],
];
