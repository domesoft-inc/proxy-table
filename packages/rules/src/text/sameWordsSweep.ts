// Texts that say what the reader knows in other words (sameWords.ts says when they are used): the wordings one or two cards print, of cards
// that have nothing else left to read.
type Pair = readonly [RegExp, string | ((...found: string[]) => string)];

export const SAME_SWEEP: readonly Pair[] = [
  // The choice and what hangs on it, each an ability of its own (CR 614.12, 702.14a).
  [/^(As [^\n,.]+ enters, choose a basic land type at random\.) (?=[^\n.]+ has landwalk of the chosen type\.$)/gm, '$1\n'],
  // The turn of the upkeep it waits for (CR 603.7): what begins then ends with that turn.
  [/(\bAt the beginning of your next upkeep, choose a basic land type)\. ((?:~|This creature) gains [^\n.]+ until )the end of that turn\./g, '$1, then $2end of turn.'],
];
