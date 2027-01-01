// A spell whose later line changes what its first line does ("Threshold — If ..., instead ..."), said as one text the reader knows
// (sameWords.ts says when these are used), and other words for what one to three spells print.
type Pair = readonly [RegExp, string | ((...found: string[]) => string)];

/** The end of a paragraph, and the ability word of the next. */
const next = '(?:\\n(?:[A-Z][a-z]+(?: [a-z]+)? — )?| )';
const re = (text: string): RegExp => new RegExp(text.replaceAll('<next>', next), 'g');

export const SAME_WHOLE: readonly Pair[] = [
  // --- one line changed by the next ---
  // The creature is dealt the same either way, and its controller as well where the condition holds.
  [re("~ deals (\\d+) damage to target creature\\.<next>If ([^,.\\n]*), instead ~ deals \\1 damage to that creature and (\\d+) damage to that creature's controller\\."), "~ deals $1 damage to target creature. If $2, ~ deals $3 damage to that creature's controller."],
  [re('(~ deals \\d+ damage to each of up to three targets\\.)<next>~ deals (\\d+) damage to each of those permanents and/or players instead if ([^,.\\n]*)\\.'), '$1 If $3, ~ deals $2 damage to each of them instead.'],
  [re('(Destroy all enchantments\\.)<next>If ([^,.\\n]*), instead destroy all enchantments, then (return all cards in your graveyard destroyed this way to the battlefield\\.)'), '$1 If $2, $3'],
  [re("(Destroy all creatures\\. They can't be regenerated\\.)<next>If ([^,.\\n]*), instead destroy all creatures, then (create [^.\\n]*\\.) Creatures destroyed this way can't be regenerated\\."), '$1 If $2, $3'],
  [re('Exile target creature if it has mana value (\\d+) or less\\.<next>Exile that creature instead if its controller has three or more poison counters\\.'), 'Exile target creature if it has mana value $1 or less or its controller has three or more poison counters.'],
  [re('Search your library for (up to two basic [A-Z][a-z]+ cards)\\. If ([^,.\\n]*), instead search your library for (up to three land cards)\\. (Reveal those cards|Put those cards onto the battlefield tapped), (?:put them into your hand, )?then shuffle\\.'),
    (_all: string, few: string, when: string, many: string, does: string) => { const so = (what: string): string => 'search your library for ' + what + (does.startsWith('Reveal') ? ', reveal them, put them into your hand' : ', put them onto the battlefield tapped') + ', then shuffle.'; return 'If ' + when + ', ' + so(many) + ' Otherwise, ' + so(few); }],
  [re('Search your library for a basic land card, reveal it, put it into your hand, then shuffle\\.<next>You may put that card onto the battlefield instead of putting it into your hand if ([^,.\\n]*)\\.'),
    "Search your library for a basic land card, reveal it. If $1, you may put that card onto the battlefield. If you don't, put it into your hand. Then shuffle."],
  [re("Exile the top two cards of your library\\. If this spell's freerunning cost was paid, exile the top X cards of your library instead\\. You may play the exiled cards until the end of your next turn\\."),
    "If this spell's freerunning cost was paid, exile the top X cards of your library. You may play them until the end of your next turn. Otherwise, exile the top two cards of your library. You may play them until the end of your next turn."],
  [re('(Target creature gets -\\d/-0 until end of turn\\.)<next>(Draw a card\\.)<next>(If you cast this spell during your main phase, tap that creature and it doesn\'t untap[^.\\n]*\\.)'), '$1 $3 $2'],
  [re('It deals (\\d+) damage instead if that target is (white|blue|black|red|green) and/or (white|blue|black|red|green)\\.'), 'If that permanent is $2 or $3, ~ deals $1 damage to it instead.'],
  // Lines read together (grammar/tailWholeMore.ts).
  [re('(Put up to one other target card from your graveyard on top of your library\\.) Exile ~\\.<next>(If [^,.\\n]*, instead return those cards to your hand and exile ~\\.)'), '$1 $2'],
  [re('(Put the rest into your graveyard\\.)<next>(If [^,.\\n]*, (?:put up to|you may put) two creature cards )'), '$1 $2'],
  // --- other words ---
  // Said of the damage before it, whatever stands between (CR 615.12).
  [/( deals X damage to any target\.)( If a creature dealt damage this way would die this turn, exile it instead\.)( If you have no cards in hand, the damage can't be prevented\.)/g, '$1$3$2'],
  [/\bWhen the permanent you don't control dies this turn,/g, 'When that permanent dies this turn,'],
  [/\bThen for each opponent with three or more poison counters, you create another one of those tokens\./g, 'Create X tokens that are copies of that token, where X is the number of opponents who have three or more poison counters.'],
  [/\b([Tt]arget planeswalker you control deals damage equal to) its loyalty to /g, '$1 the number of loyalty counters on it to '],
  [/\bput any of those cards you didn't play into your graveyard\./g, 'put those cards into your graveyard.'],
  [/\b(Target opponent reveals their hand\. You choose a nonland card from it and exile that card\.)\n(?:Delirium — )?(If [^\n]*?, search that player's graveyard, hand, and library for any number of cards with the same name as) the exiled card, exile those cards, then that player shuffles\./g, '$1 $2 that card and exile them. Then that player shuffles.'],
  [/\bdeals damage equal to the exiled card's power to each creature and each planeswalker\./g, "deals damage equal to the exiled card's power to each creature and planeswalker."],
  [re('(Counter target instant or sorcery spell(?: that targets you)?\\.)<next>(If [^,.\\n]*, you may) copy the spell countered this way\\.'), '$1 $2 copy that spell.'],
  [/\b(a creature) of their choice (that attacked or blocked this turn\.[^.\n]* two of those creatures) of their choice instead\./g, '$1 $2 instead.'],
  [/\b([Tt]arget) white creature that's attacking or blocking\. If it was /g, '$1 attacking or blocking white creature. If it was '],
  [/\b[Ss]imultaneously untap all tapped creatures and tap all untapped creatures\./g, 'Each creature that is tapped becomes untapped and each that is untapped becomes tapped.'],
];
