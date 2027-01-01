// More texts that say a thing the reader knows in other words (sameWords.ts, which adds these to its own list and
// says when they are used). Each pair means exactly the same (CR 608.2c).

export const SAME_AS_TOO: readonly [RegExp, string | ((...found: string[]) => string)][] = [
  [/\b(with (?:power|toughness|mana value)) of that quality\b/g, '$1 of the chosen quality'],
  // An amount said after what it is put on, and "for each" after a group: the same number of them at once.
  [/\b([Pp]ut) (\+1\/\+1|-1\/-1) counters on (that creature|it|~) equal to its (power|toughness)\b/g, '$1 X $2 counters on $3, where X is its $4'],
  [/\b(that player sacrifices) an? ([a-z]+) of their choice for each ((?:[a-z]+|[+-]1\/[+-]1) counter) on (~|this \w+)\./g, '$1 X $2s of their choice, where X is the number of $3s on $4.'],
  [/\bput an additional ((?:[a-z]+|[+-]1\/[+-]1) counter on (?:it|~|that creature))\b/g, 'put a $1'],
  [/\bproliferate, then proliferate again\b/g, 'proliferate, then proliferate'],
  [/\b(under its owner's control at the beginning of) their (next (?:upkeep|end step))\b/g, "$1 its owner's $2"],
  [/\b([Tt]arget (?:attacking )?)equipped creature( you control| an opponent controls)?\b(?!'s)/g, "$1creature$2 that's equipped"],
  [/\bthat (?:doesn't|don't) have (an? (?:[a-z]+|[+-]1\/[+-]1) counter on (?:it|them))\b/g, 'without $1'],
  [/\b(creatures? you control) that (?:has|have) (an? (?:[a-z]+|[+-]1\/[+-]1) counter on (?:it|them))\b/g, '$1 with $2'],
  [/\b(may tap) another (untapped [A-Za-z]+ you control)\b(?! other)/g, '$1 an $2 other than ~'],
  [/\b(if your life total is less than your starting life total,) it (becomes equal to your starting life total)\b/g, '$1 your life total $2'],
  [/\bcards that have (mana value \d+)\b/g, 'cards with $1'],
  // One "until end of turn" for the two halves (CR 611.2a).
  [/\b(creatures (?:you control )?get [+-]\d+\/[+-]\d+) and ((?:[a-z]+ )+creatures (?:you control )?get [+-]\d+\/[+-]\d+ until end of turn)\b/g, '$1 until end of turn and $2'],
  [/\b(each player sacrifices) all ([a-z]+) they control except for (two|three|four|five|six)\b/g, (_all: string, who: string, what: string, n: string) => 'each player chooses ' + n + ' ' + what + ' they control, then sacrifices the rest'],
  [/\breturn to its owner's hand (each creature that player controls with power (?:greater|less) than the number of cards in )their hand\b/g, "return $1that player's hand to its owner's hand"],
  [/\b([Ww]henever one or more [^,.\n]*creatures[^,.\n]* attack), they gain\b/g, '$1, those creatures gain'],
  [/\b([Ww]hen ~ dies), it (deals (?:\d+|X) damage to an? [^,.\n]* chosen at random)\b/g, '$1, ~ $2'],
  [/\bdestroy both creatures\b/g, 'destroy that creature and ~'],
  [/\b([Dd]estroy all tokens created with ~)\. They can't be regenerated\./g, "$1. They can't be regenerated."],
  [/\b([Ww]henever you lose life, sacrifice) a permanent for each 1 life you lost\b/g, '$1 that many permanents'],
  [/\bput the exiled card into its owner's hand\b/g, "return the exiled card to its owner's hand"],
  // Your graveyard holds only cards you own (CR 400.3, 404.2).
  [/\b([Ww]henever (?:a|an|another) [^,.\n]* (?:is|are) put into your graveyard from the battlefield, (?:you may )?put that card )on top of your library\b/g, "$1on top of its owner's library"],
];
