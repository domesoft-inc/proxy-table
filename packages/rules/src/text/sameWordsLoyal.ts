// What loyalty abilities and a few spells print in words of their own, written the way the reader knows it (sameWords.ts says when these are used).
type Pair = readonly [RegExp, string | ((...found: string[]) => string)];

export const SAME_LOYAL: readonly Pair[] = [
  [/\bAn opponent chooses target creature they control\. Create a token that's a copy of that creature\. (?:That token|It) gains haste until end of turn\. Exile (?:the|that) token at /g, "Create a token that's a copy of target creature of an opponent's choice they control. That token gains haste until end of turn. Exile it at "],
  [/\b([Tt]arget [a-z]+) of your choice\b/g, '$1'],
  [/\b([Tt]he next time a source of your choice would deal [^.]*? this turn, that )source deals that damage to ([^.]*? instead)/g, '$1damage is dealt to $2'],
  [/\b(Destroy all creatures target opponent controls\. ~ deals damage to that player equal to) their total power\./g, '$1 the total power of creatures destroyed this way.'],
  [/\bPay any amount of mana\. Look at the top that many cards of your library, then /g, 'You may pay {X}. Look at the top X cards of your library, then '],
  [/\bCreate ([A-Z][A-Za-z' ]*?), a legendary ([a-z]+ [A-Z][a-z]+ artifact token) with /g, 'Create a legendary $2 named $1 with '],
  [/\bChoose target artifact card in a graveyard or artifact on the battlefield\. Create (two|three) tokens that are copies of it\./g, 'Create $1 tokens that are copies of target artifact or artifact card in a graveyard.'],
  [/\bAt the end of the first combat phase on your turn, /g, "At end of combat on your turn, if it's the first combat phase of the turn, "],
  [/\bbecomes an? ((?:[A-Z][a-z]+ )+creature) with power and toughness each equal to (the number of loyalty counters on )(?:him|her|it) and gains indestructible\. (?:He|She|It)'s still a planeswalker\./g, "becomes an X/X $1 in addition to its other types and gains indestructible, where X is $2~."],
];
