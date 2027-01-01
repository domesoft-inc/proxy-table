// What spells and the effect part of abilities say in other words than the reader knows (sameWords.ts says when these are used), of wordings one to five cards print.
type Pair = readonly [RegExp, string | ((...found: string[]) => string)];

const COLORS = ['white', 'blue', 'black', 'red', 'green'];
/** "a card" and its like with the article its word asks for. */
const aOr = (what: string): string => (/^[aeiou]/i.test(what) ? 'an ' : 'a ') + what;

export const SAME_SPELLS: readonly Pair[] = [
  // --- one thing or another, and for whom ---
  [/\bdestroy the creature instead\./g, 'destroy that creature instead.'],
  [/\binstead only (creatures your opponents control) /g, 'instead $1 '],
  [/\bChoose (target spell or permanent[^.\n]*)\. Its owner (puts it on their choice of the top or bottom of their library)\./g, 'The owner of $1 $2.'],
  [/\b(dies this turn, )you (earthbend \d+)\b/g, '$1$2'],
  [/^(Counter target spell unless its controller pays (?:\{[^}\n]+\})+\.) That player (?=discards|loses|mills)/gm, '$1 Its controller '],
  [/^Create (\w+) ([^.\n"]*? creature tokens)\. If this spell's (\w+) cost was paid, they enter tapped and attacking\./gm, "If this spell's $3 cost was paid, create $1 $2 that are tapped and attacking. Otherwise, create $1 $2."],
  [/^(Creatures you control get \+\d+\/\+\d+ until end of turn\. [A-Z][a-z]+ you control get) an additional (\+\d+\/\+\d+ and gain )/gm, '$1 $2'],
  [/^(Destroy all|Tap all|Untap all) (blocking|attacking) creatures and all (blocked|blocking|attacking) creatures\./gm, '$1 $2 creatures. $1 $3 creatures.'],
  [/\btarget (white|blue|black|red|green) or (white|blue|black|red|green) creature that's attacking or blocking\b/g, "target attacking or blocking creature that's $1 or $2"],
  [/\bdeals damage equal to that (\w+)'s mana value to the \1's controller\./g, 'deals damage equal to its mana value to its controller.'],
  [/\b(deals damage to that \w+'s controller equal to the number of [a-z ]*?cards in) that player's graveyard\./g, '$1 their graveyard.'],
  [/\bTap and goad the chosen creatures\./g, 'Tap those creatures. Goad those creatures.'],
  // Of a choice each player has just made, those who did not (CR 608.2c).
  [/\b(Each player may sacrifice (an? [^.\n]*)\. [^\n]*?\beach player) who didn't sacrifice (?:a permanent|\2) this way\b/gi, "$1 who doesn't"],
  // --- each of five colors, each of several kinds ---
  [/\bFor each color, return up to one target ((?:[a-z]+ )?card) of that color from your graveyard to your hand\./g, (_all: string, card: string) => 'Return ' + COLORS.map((c, k) => (k === 4 ? 'and ' : '') + 'up to one target ' + c + ' ' + card).join(', ') + ' from your graveyard to your hand.'],
  [/\b([Rr])eturn (an?|up to one) (\w+ card) and (?:an?|up to one) (\w+ card) from your graveyard to your hand\./g, (_all: string, r: string, n: string, a: string, b: string) => r + 'eturn ' + n + ' ' + a + ' from your graveyard to your hand. Return ' + (n === 'up to one' ? 'up to one ' + b : aOr(b)) + ' from your graveyard to your hand.'],
  [/\bReturn an? (\w+) card from your graveyard to your hand, then do the same for ((?:\w+, )+and \w+)\./g, (_all: string, first: string, rest: string) => [first, ...rest.split(/, (?:and )?/)].map((k) => 'Return ' + aOr(k) + ' card from your graveyard to your hand.').join(' ')],
  // --- amounts said before or after what they are of ---
  [/\bdeals damage equal to ([^.\n]*?) to each of the chosen creatures\./g, 'deals X damage to each of those creatures, where X is $1.'],
  [/\b([Pp])ut (\+1\/\+1) counters on that token equal to (the number of [^.\n]*)\./g, '$1ut X $2 counters on that token, where X is $3.'],
  [/^((?:~|This (?:creature|spell)) deals (?:X|\d+) damage to each [^.,\n]*?) and (?:an additional (\d+)|(\d+) additional) damage to (each [^.\n]*)\./gm, (_all: string, first: string, n: string, m: string, to: string) => first + '. ~ deals ' + (n || m) + ' damage to ' + to + '.'],
  [/^(~|This creature) deals (\d+) damage to (each attacking creature) and (\d+) damage to (you and each creature you control)\./gm, '$1 deals $2 damage to $3. $1 deals $4 damage to $5.'],
  [/^(White|Blue|Black|Red|Green) creatures and (white|blue|black|red|green) creatures (can't (?:attack|block)[^.\n]*)\./gm, (_all: string, a: string, b: string, cant: string) => 'Creatures that are ' + a.toLowerCase() + ' or ' + b + ' ' + cant + '.'],
  // --- what was just returned or is a target ---
  [/\bEach of those creatures is an? ((?:white |blue |black |red |green )?)([A-Z][a-z]+) in addition to its other colors and types\./g, "They're $1$2s in addition to their other colors and types."],
  [/\bIf you return an? (\w+ card) to your hand this way, /g, 'If that card is a $1, '],
  [/^If (target creature) has ((?:power|toughness) \d+ or (?:greater|less)), it /gm, 'Choose $1. If that creature has $2, it '],
  [/\b([Ss]huffle your library), then exile the top (\w+) cards\./g, '$1. Exile the top $2 cards of your library.'],
  [/\bdeals (\d+) damage to each opponent\. Those players each discard /g, 'deals $1 damage to each opponent. Each opponent discards '],
  [/^((?:Spell mastery|Threshold|Hellbent|Ferocious|Addendum|Morbid) \u2014 )?(If [^.,\n]*(?: and\/or [^.,\n]*)?), also (?=regenerate |draw |create |untap )/gm, '$2, '],
  // "Repeat this process for instant cards with mana values 2 and 1": one search for all of them (CR 701.23h).
  [/\b([Ss])earch your library for an? (\w+) card with mana value (\d+), reveal it, and put it into your hand\. Then repeat this process for \2 cards with mana values (\d+) and (\d+)\. Then shuffle\./g,
    (_all: string, s: string, kind: string, a: string, b: string, c: string) => s + 'earch your library for ' + [a, b, c].map((n, k) => (k === 2 ? 'and ' : '') + aOr(kind) + ' card with mana value ' + n).join(', ') + ', reveal them, put them into your hand, then shuffle.'],
  [/^(Tap all [a-z]+ creatures\. Prevent all combat damage that would be dealt this turn\. Each attacking creature) and each blocking creature (doesn't untap during its controller's next untap step)\./gm, '$1 $2. Each blocking creature $2.'],
  // --- abilities of permanents ---
  [/\b(target creature) (~|this creature) is blocking\b/gi, '$1 blocked by $2'],
  [/\bDestroy it and (~|this creature) at end of combat\./g, 'Destroy it at end of combat. Destroy $1 at end of combat.'],
  [/\bChoose a color of (?:a card (in your graveyard)|a permanent (you control))\. Add one mana of that color\./g, (_all: string, yard: string, own: string) => 'Add one mana of any color among ' + (yard ? 'cards ' + yard : 'permanents ' + own) + '.'],
  [/\b(White|Blue|Black|Red|Green) creatures and (white|blue|black|red|green) creatures you control (gain|get) /g, (_all: string, a: string, b: string, verb: string) => 'Creatures you control that are ' + a.toLowerCase() + ' or ' + b + ' ' + verb + ' '],
  [/\bPrevent all combat damage (white|blue|black|red|green) creatures and (white|blue|black|red|green) creatures would deal this turn\./g, 'Prevent all combat damage that would be dealt by creatures that are $1 or $2 this turn.'],
  [/\b(Put target [a-z ]*? you own on (?:top|the bottom) of) your library\./g, "$1 its owner's library."],
  [/\bReturn (target [a-z ]*?) you both own and control to your hand\./g, "Return $1 you own and control to its owner's hand."],
  [/\b((?:deals \d+ damage to [^.\n]*?|gains shroud until end of turn)) and doesn't untap during your next untap step\./g, "$1. It doesn't untap during your next untap step."],
  [/\b(~|This creature) loses defender and gains ("[^"\n]*")/g, '$1 loses defender. It gains $2'],
  [/\b(If it's a [a-z]+ card, untap (?:~|this creature)) and it gets /g, '$1. It gets '],
  [/\bgains protection from instant spells and from sorcery spells\b/g, 'gains protection from instants and from sorceries'],
  [/\b([Tt])arget player (dealt (?:combat )?damage by (?:~|this creature) this turn|who lost life this turn) (?=loses |discards |mills )/g, (_all: string, t: string, who: string) => (t === 'T' ? 'Choose' : 'choose') + ' target player ' + (who.startsWith('dealt') ? 'who was ' : '') + who + '. That player '],
  // --- what becomes of things, said in one sentence or from the other side ---
  [/\bbecomes (white|blue|black|red|green) until end of turn and attacks this turn if able\./g, 'becomes $1 until end of turn. It attacks this turn if able.'],
  [/\bIf X was (\d+) or greater, /g, 'If X is $1 or more, '],
  [/\bin that creature's controller's hand\b/g, "in its controller's hand"],
  [/\bdiscards another card at random unless\b/g, 'discards a card at random unless'],
  [/\b(Target (?:opponent|player) sacrifices a (?:[a-z]+ or )?(?:[a-z]+ )?creature of their choice\.) If that player does, they /g, '$1 If a creature was sacrificed this way, that player '],
  [/\bwhere X is that excess damage\b/g, 'where X is the excess damage dealt this way'],
  [/\bthat player loses (\d+) life for each 1 life they gained\b/g, (_all: string, n: string) => 'that player loses ' + (n === '2' ? 'twice that much life' : n + ' life for each 1 life they gained')],
  [/^Unless target (player|opponent) pays ((?:\{[^}\n]+\})+), that player loses (\d+) life and you gain (\d+) life\./gm, 'Target $1 may pay $2. If that player doesn\'t, they lose $3 life and you gain $4 life.'],
  [/\bSacrifice a creature\. (~ deals damage equal to) that creature's power\b/g, "Sacrifice a creature. $1 the sacrificed creature's power"],
  // --- one thing said in two sentences, or the other way round ---
  [/\bChoose any target(?:\.|, then) ([^\n]*?)to that permanent or player\b/g, (_all: string, mid: string) => mid.charAt(0).toUpperCase() + mid.slice(1) + 'to any target'],
  [/\bChoose a creature with the least toughness among creatures you control and put (\w+) \+1\/\+1 counters on it\./g, (_all: string, n: string) => 'Bolster ' + n + '.'],
  [/\bfor each card named ([^.\n"]+?) in (?:each|all) graveyards?\b/g, 'for each card in all graveyards named $1'],
  [/\bFor each (creature that died|creature destroyed|land destroyed) this way, (that player creates [^.\n]*)\./g, (_all: string, each: string, makes: string) => makes.charAt(0).toUpperCase() + makes.slice(1) + ' for each ' + each + ' this way.'],
  [/\bIf it wasn't attacking, /g, "If it isn't attacking, "],
  [/\b(reveal an? [A-Z][a-z]+ card or) (nonland permanent card|creature card)\b/g, '$1 a $2'],
  [/\b([Rr])eturn a card from your graveyard to your hand for each card discarded this way\./g, '$1eturn X cards from your graveyard to your hand, where X is the number of cards discarded this way.'],
  [/\bDuring that player's next untap step, creatures they control don't untap\./g, "Creatures that player controls don't untap during that player's next untap step."],
  [/\b(Draw \w+ cards) instead if ([^.\n]*)\./g, (_all: string, draw: string, cond: string) => 'If ' + cond + ', d' + draw.slice(1) + ' instead.'],
  [/\b([Cc]reate a [^.\n"]*? token|[Pp]ut a \+1\/\+1 counter on target creature you control) if (you weren't the starting player)\./g, (_all: string, does: string, cond: string) => 'If ' + cond + ', ' + does.charAt(0).toLowerCase() + does.slice(1) + '.'],
  [/\b[Cc]reate an? ((?:white |blue |black |red |green )[A-Z][a-z]+ creature token)\. Its power is equal to that (?:creature|card)'s power and its toughness is equal to that (?:creature|card)'s toughness\./g, "Create a 0/0 $1 with power and toughness equal to that creature's."],
  // --- "... unless any player pays {2}", "unless a player pays 2 life": whoever wants to (CR 608.2d) ---
  [/\b(Target creature gets|(?:~|[Tt]his creature) gets|They get|That creature gets|Draw|[Dd]estroy) ([^.\n"]*?) unless any player pays ([^.\n]*?)\./g, (_all: string, verb: string, rest: string, cost: string) => 'Any player may pay ' + cost + '. If no one does, ' + verb.charAt(0).toLowerCase() + verb.slice(1) + ' ' + rest + '.'],
  [/\b((?:[Tt]hat|[Tt]arget) creature gets|[Tt]hey get|it gets) an additional ([+-]\d+\/[+-]\d+) until end of turn\b/g, '$1 $2 until end of turn'],
  [/^(Creatures you control)( get [^.\n]*\. Any player may pay [^.\n]*\. If no one does, )they get /gm, (_all: string, who: string, mid: string) => who + mid + 'creatures you control get '],
  [/\bThe controller of each of those (artifact|creature|enchantment|permanent|land)s gains life equal to its mana value\./g, 'For each $1 destroyed this way, its controller gains life equal to its mana value.'],
  [/\b([Pp]ut a [+-]\d\/[+-]\d counter on (?:it|that creature)) for each 1 damage prevented this way\./g, (_all: string, put: string) => 'For each 1 damage prevented this way, ' + put.charAt(0).toLowerCase() + put.slice(1) + '.'],
  [/\b(its controller sacrifices) another (land|creature) of their choice\./g, '$1 a $2 of their choice.'],
  [/\bthen draws as many cards as they discarded this way\./g, 'then draws a card for each card discarded this way.'],
  [/\b([Ee]ach land you control becomes) that type until end of turn\./g, '$1 the basic land type of your choice until end of turn.'],
  [/\bChoose a basic land type\. (Each land you control becomes the basic land type of your choice)/g, '$1'],
  [/\bSacrifice it at the beginning of the next end step if (it has mana value \d+ or less)\./g, 'At the beginning of the next end step, if $1, sacrifice it.'],
  [/\b([Pp]revent the next )(\d+) damage this way instead\b/g, '$1$2 damage that would be dealt this turn to any number of targets, divided as you choose instead'],
  [/\b([Pp]revent the next \w+ damage) that would be dealt to ([^.\n]*?) this turn by a source of your choice\./g, '$1 that a source of your choice would deal to $2 this turn.'],
  [/\bput ((?:a|an|one|two|three|\w+) [^.\n]*?) on that creature instead if ([^.\n]*?)\./gi, (_all: string, what: string, cond: string) => 'If ' + cond + ', put ' + what + ' on that creature instead.'],
  [/\bCreatures that were blocked by that creature this (turn|combat) gain\b/g, 'Each creature that was blocked by that creature this $1 gains'],
  [/\b(For each \w+ destroyed this way, )([^.\n]*? damage to) that (?:land|creature|artifact|permanent|enchantment)'s controller unless they pay ([^.\n]*?)\./g, "$1its controller may pay $3. If they don't, $2 its controller."],
];
