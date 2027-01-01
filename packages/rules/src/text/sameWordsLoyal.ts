// What loyalty abilities and a few spells print in words of their own, written the way the reader knows it (sameWords.ts says when these are used).
type Pair = readonly [RegExp, string | ((...found: string[]) => string)];

export const SAME_LOYAL: readonly Pair[] = [
  [/\b(At the beginning of (?:the upkeep of enchanted land's controller|enchanted land's controller's upkeep), destroy) that land unless /g, '$1 enchanted land unless '],
  [/\b(lose all land types and abilities), and they gain "/g, '$1 and have "'],
  [/\bAn opponent chooses target creature they control\. Create a token that's a copy of that creature\. (?:That token|It) gains haste until end of turn\. Exile (?:the|that) token at /g, "Create a token that's a copy of target creature of an opponent's choice they control. That token gains haste until end of turn. Exile it at "],
  [/\b([Tt]arget [a-z]+) of your choice\b/g, '$1'],
  [/\b([Tt]he next time a source of your choice would deal [^.]*? this turn, that )source deals that damage to ([^.]*? instead)/g, '$1damage is dealt to $2'],
  [/\b(Destroy all creatures target opponent controls\. ~ deals damage to that player equal to) their total power\./g, '$1 the total power of creatures destroyed this way.'],
  [/\bPay any amount of mana\. Look at the top that many cards of your library, then /g, 'You may pay {X}. Look at the top X cards of your library, then '],
  [/\bCreate ([A-Z][A-Za-z' ]*?), a legendary ([a-z]+ [A-Z][a-z]+ artifact token) with /g, 'Create a legendary $2 named $1 with '],
  [/\bChoose target artifact card in a graveyard or artifact on the battlefield\. Create (two|three) tokens that are copies of it\./g, 'Create $1 tokens that are copies of target artifact or artifact card in a graveyard.'],
  [/\bAt the end of the first combat phase on your turn, /g, "At end of combat on your turn, if it's the first combat phase of the turn, "],
  [/\bbecomes an? ((?:[A-Z][a-z]+ )+creature) with power and toughness each equal to (the number of loyalty counters on )(?:him|her|it) and gains indestructible\. (?:He|She|It)'s still a planeswalker\./g, "becomes an X/X $1 in addition to its other types and gains indestructible, where X is $2~."],
  [/\b(becomes an? [A-Z][A-Za-z ]+ with base power and toughness \d+\/\d+ and) (?=protection from )/g, '$1 has '],
  [/\bYou may have creatures you control assign their combat damage this turn as though they weren't blocked\./g, 'Creatures you control gain "You may have this creature assign its combat damage as though it weren\'t blocked" until end of turn.'],
  [/(?<=\bWhen you exile a nonland card this way, [^.\n]* deals damage equal to )the exiled card's (?=mana value)/g, 'its '],
  [/\b(When you lose control of )the (?=creature, |artifact, )/g, '$1that '],
  // --- cards exiled with a permanent, said in other words (CR 607.2a) ---
  [/\bChoose a card at random that was exiled with ([^.\n]+)\. Put that card into its owner's hand\./g, "Return a card exiled with $1 at random to its owner's hand."],
  [/\bChoose a card exiled with ([^.\n]+)\. You may play that card this turn\./g, 'You may play a card exiled with $1 this turn.'],
  [/\breturn the exiled cards to their owner's graveyard\./g, "put all cards exiled with ~ into their owners' graveyards."],
  [/\bput a card you own exiled with ([^.\n]+) into your hand\./g, "return a card you own exiled with $1 to its owner's hand."],
  [/\bif there are cards exiled with (?:it|~), you may play one of them without paying its mana cost\./g, 'you may play the exiled card without paying its mana cost.'],
  // "Remove a +1/+1 counter or a charge counter from ...", "discard a Mountain card or a red card": one of two costs (CR 118.12a), each said whole.
  [/\bRemove an? ([^ ,:]+ counter) or an? ([^ ,:]+ counter) (from [^:,]+?)(?=:)/g, 'Remove a $1 $3 or remove a $2 $3'],
  [/\bDiscard an? ([a-zA-Z]+ card) or an? ([a-zA-Z]+ card)(?=:)/g, 'Discard a $1 or discard a $2'],
  [/\bChoose a color\. Target player adds (two|three|four) mana of the chosen color for each ([a-z]+) sacrificed this way\./g, (_a: string, n: string, kind: string) => 'Target player adds X mana of any one color, where X is ' + ({ two: 'twice', three: 'three times', four: 'four times' } as Record<string, string>)[n] + ' the number of ' + kind + 's sacrificed this way.'],
  // "Target opponent may pay {2}. If they don't, they lose 2 life": the opponent it was offered to.
  [/(\b[Tt]arget (?:opponent|player) may [^.\n]*\. If (?:they don't|that player doesn't), )they (lose|discard|draw|sacrifice)\b/g, '$1that player $2s'],
];
