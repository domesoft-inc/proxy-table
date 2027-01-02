// The same meaning in other words, mostly of what an Aura is attached to and of "creature or planeswalker"; read after sameWordsRare.ts's.
// Each pair says what the card does, no more and no less.
type Pair = readonly [RegExp, string | ((...m: string[]) => string)];

/** What an Aura can be on, as the patterns here and in sameWordsMost.ts name it. */
export const HOST = '(creature|permanent|land|artifact|enchantment)';
const re = (s: string, flags = 'gm'): RegExp => new RegExp(s.replace(/HOST/g, HOST).replace(/SELF/g, '(?:~|[Tt]his Aura)'), flags);

export const SAME_FEW: readonly Pair[] = [
  [/\b(Remove X [\w-]+ counters from [^:\n]+: )Add an amount of \{C\} equal to X plus one\./g, '$1Add {C}, then add X {C}.'],
  [/^((?:\{[^}]+\})+, \{T\}: )[Tt]arget creature you control other than (?:~|[Tt]his creature) has (\w+) for as long as (~|[Tt]his creature) remains tapped\./gm, '$1Another target creature you control gains $2 for as long as $3 remains tapped.'],
  [/\bput a number of \+1\/\+1 counters on (it|that creature|target creature) equal to the number of colors it is\b/g, 'put a +1/+1 counter on $1 for each of its colors'],
  // What was prevented or replaced is one number, whoever it is said of (CR 615.5, 614.6).
  [/^(If a source would deal damage to ~, prevent that damage)\. The source's controller draws cards equal to the damage prevented this way\.$/gm, "$1 and that source's controller draws that many cards."],
  [/^(If ~ would deal combat damage to a player, instead )put that many (\+1\/\+1) counters on ~ and that player mills that many cards\.$/gm, '$1that player mills that many cards. Put that many $2 counters on ~.'],
  // What enters is not there yet: "already" says no more than that (CR 614.12).
  [/^([^.\n]+ enters? with an additional [^.\n]+ for each [^.\n]+ among [^.\n]+ you )already control\.$/gm, '$1control.'],
  // One target of either kind, spoken of again: the one permanent it is (CR 115.1, 608.2c).
  [/\bIf that creature or planeswalker would die this turn, exile it instead\b/g, 'If that permanent would die this turn, exile it instead'],
  [/\b([Tt]hat player or (?:by )?that )planeswalker's controller\b/g, "$1permanent's controller"],
  [/\b([Cc]reatures) controlled by that player or by that permanent's controller\b/g, "$1 that player or that permanent's controller controls"],
  [/^(Whenever [^.\n]+ deals (?:combat )?damage to a creature, )destroy the other creature\./gm, '$1destroy that creature.'],
  [/^(Whenever [^.\n]+ deals (?:combat )?damage to a planeswalker, )destroy that planeswalker\./gm, '$1destroy it.'],
  [/\b([Tt]arget opponent sacrifices (?:a|an) creature or planeswalker) they control with the greatest\b/g, '$1 with the greatest'],
  // The player an Aura is on (CR 303.4m).
  [/^(Whenever enchanted player [^.\n]+?, )they (lose|draw|discard|mill)\b/gm, '$1that player $2s'],
  [/^(Whenever enchanted player casts [^.\n]+ deals \d+ damage to )them\.$/gm, '$1that player.'],
  [/^(Whenever a player attacks enchanted player [^.\n]*?, )that attacking player may ([^.\n]+)\. If the player does, they /gm, '$1that player may $2. If they do, they '],
  [/^(Whenever a player attacks enchanted player [^.\n]*?, )that attacking player /gm, '$1that player '],
  // What an Aura is on, by another of its kinds (CR 303.4).
  // An Aura that can be on one kind of land only says that kind for what it is on (CR 303.4c).
  [/\b([Ee]nchanted )(?:Plains|Island|Swamp|Mountain|Forest)\b(?! has\b| is tapped)/g, '$1land'],
  [re("(?<=, )enchanted creature deals (\\d+) damage to its (owner|controller)\\."), "enchanted creature deals $1 damage to enchanted creature's $2."],
  [re("(^|: )[Ee]nchanted creature's owner shuffles it into their library\\."), "$1Shuffle enchanted creature into its owner's library."],
  [re('^You control enchanted artifact creature\\.'), 'You control enchanted creature.'],
  [re("^At the beginning of the (upkeep|end step) of enchanted HOST's controller, "), "At the beginning of enchanted $2's controller's $1, "],
  [re("^At the beginning of enchanted HOST's controller's (upkeep|end step), "), "At the beginning of enchanted permanent's controller's $2, "],
  [re("^(At the beginning of enchanted permanent's controller's (?:upkeep|end step), )that player sacrifices (?:that HOST|it) unless they pay (\\{\\w\\})(, where X is its mana value)?\\."),
    (_all: string, lead: string, _k: string, cost: string, x: string | undefined) => lead + 'sacrifice enchanted permanent by its controller unless that player pays ' + cost + (x ? ", where X is enchanted creature's mana value" : '') + '.'],
  [re("^(At the beginning of enchanted permanent's controller's (?:upkeep|end step), )that player sacrifices that HOST\\."), '$1sacrifice enchanted permanent by its controller.'],
  [re("^(At the beginning of enchanted permanent's controller's (?:upkeep|end step), )destroy that creature if it didn't attack this turn\\."), "$1if enchanted creature didn't attack this turn, destroy enchanted creature."],
  [re("^(At the beginning of enchanted permanent's controller's (?:upkeep|end step), )(SELF deals \\d+ damage to that player) unless that creature attacked this turn\\."), "$1if enchanted creature didn't attack this turn, $2."],
  [re("^(At the beginning of enchanted permanent's controller's (?:upkeep|end step), SELF deals \\d+ damage to that player unless they) sacrifice that HOST\\."), '$1 sacrifice enchanted permanent.'],
  [re("^(At the beginning of enchanted permanent's controller's upkeep, that player may pay (?:\\{\\w\\})+\\. If )the player does, untap the creature\\."), '$1they do, untap enchanted creature.'],
  [re("^When SELF leaves the battlefield, enchanted HOST's controller sacrifices it\\."), 'When ~ leaves the battlefield, sacrifice enchanted permanent by its controller.'],
  [re("^(At the beginning of your upkeep, )enchanted HOST's controller sacrifices it and you create "), '$1sacrifice enchanted $2 by its controller. Create '],
  [re("\\b([Rr]eturn enchanted HOST) and SELF to their owners' hands\\."), "$1 to its owner's hand. Return ~ to its owner's hand."],
  [re('^When(?:ever)? enchanted (artifact|permanent) is put into a graveyard, '), 'When enchanted $1 dies, '],
  [re('^When enchanted land is put into a graveyard, '), 'When enchanted land dies, '],
  [re("^(When enchanted land becomes tapped, destroy it) and (SELF deals \\d+ damage to) that land's controller\\."), '$1. $2 its controller.'],
  [re("^(Enchanted creature (?:has|gets) [^.\\n]+ as long as )its controller controls another creature\\."), "$1enchanted creature's controller controls two or more creatures."],
  [re("^(Enchanted creature (?:has|gets) [^.\\n]+ as long as )its controller controls no other creatures\\."), "$1enchanted creature's controller controls one or fewer creatures."],
  [re("^(Enchanted creature gets )-(\\d+)/-0\\. It gets -(\\d+)/-0 instead as long as its controller ([^.\\n]+)\\."), (_all: string, lead: string, a: string, b: string, cond: string) =>
    lead + '-' + a + '/-0.\n' + lead + '-' + (Number(b) - Number(a)) + "/-0 as long as enchanted creature's controller " + cond + '.'],
  [/\bif enchanted creature's (power|toughness|mana value) is (\d+ or (?:greater|more|less))\b/g, 'if enchanted creature has $1 $2'],
  // "Exiles" with what "sacrifices" says of what can be given up (CR 608.2d).
  [/^([Tt]arget opponent) exiles a (creature or planeswalker) they control with the greatest mana value among creatures and planeswalkers they control\./gm, '$1 chooses a $2 with the greatest mana value among creatures and planeswalkers they control. Exile it.'],
  // A spell with an amount said after it (CR 107.3i).
  [/^(~ deals X damage to target creature or planeswalker and you gain X life)\. X is /gm, '$1, where X is '],
  // A rule for a player's next turn: the player is chosen first, as the words after it speak of them (CR 508.1d, 601.2c).
  [/(^|: )During (target (?:player|opponent))'s next turn, (?:creatures|each creature) that player controls attacks?( you| ~|) if able\./gm, '$1Choose $2. Creatures that player controls attack$3 during their next turn if able.'],
  // A spell not cast yet is not among those cast: "another" says nothing of it (CR 601.3).
  [/^(Cast this spell only if you've cast )another (white|blue|black|red|green) spell this turn\.$/gm, '$1a $2 spell this turn.'],
  [/^As long as (you've discarded a card this turn), you may pay (\{[^.\n]+\}) to cast this spell\.$/gm, "If $1, you may pay $2 rather than pay this spell's mana cost."],
  [/^You can cast spells only during your turn and you can cast no more than (two) spells each turn\.$/gm, "You can cast spells only during your turn.\nYou can't cast more than $1 spells each turn."],
  [/^(Whenever an? (?:[a-z]+ )?(?:artifact|creature|enchantment|land|permanent)) enters under an opponent's control\b/gm, '$1 an opponent controls enters'],
  [/\bit's a (land|creature|artifact) or (double-faced) card\b/g, "it's a $1 card or a $2 card"],
  [/\b(all creatures) it blocked this (turn|combat)\b/g, '$1 that were blocked by it this $2'],
  [/\b(each creature) it blocked this (turn|combat)\b/g, '$1 that was blocked by it this $2'],
  // A number counted as it is done is the same said in the sentence after it (CR 608.2h).
  [/\bcount (the number of [^.\n]+)\. (Creatures your opponents control with power less than or equal to )that number (can't block this turn)/g, '$2$1 $3'],
  [/\bprevent all combat damage ~ would deal this turn\b/g, 'prevent all combat damage that would be dealt by ~ this turn'],
  [/\bhave it (deal damage equal to its power to you and any target)\b/g, 'have ~ $1'],
  [/\b(search that player's library for a card and exile it, then )the player shuffles\b/g, '$1that player shuffles'],
  [/\bthat player reveals their hand and you choose (a [^.\n]*card from it\. Exile that card)/gi, 'that player reveals their hand. You choose $1'],
  [/^(When ~ enters, if tribute wasn't paid, it gains [a-z ]+) and "/gm, '$1. It gains "'],
  [/\bif ~ has (\w+ or more) (\w+) counters on it, remove all of them from it and create\b/g, 'if ~ has $1 $2 counters on it, remove all $2 counters from it and create'],
  [/\b(reveal your hand and put all [a-z ]+ cards from )it( onto the battlefield)\b/g, '$1your hand$2'],
  [/^(Whenever you roll a )1 or 2,/gm, '$12 or less,'],
  [/\b(that player reveals the top card of their library\. If it's an? [^.\n]+ card, )the player (may put it onto the battlefield)\b/g, '$1that player $2'],
  [/\b([Ii]t|~) deals damage equal to its power divided as you choose among (any number of targets)\b/g, '$1 deals X damage divided as you choose among $2, where X is its power'],
  [/\bEach of them gets (\+X\/\+X) and gains (?=[a-z ]+ until end of turn, where X is)/g, 'Those creatures get $1 and gain '],
  [/^(Whenever an? [^,.\n]* an opponent controls (?:dies|is put into a graveyard), [^.\n]* unless )that (?:opponent|player) pays\b/gm, '$1its controller pays'],
  [/^(When ~ is put into your graveyard from the battlefield, (?:you may )?)shuffle (?:it|~) into your library\b/gm, "$1shuffle ~ into its owner's library"],
  [/^(When you cycle this card, )shuffle it into your library from your graveyard\b/gm, "$1shuffle ~ into its owner's library"],
  [/^(Whenever [^.\n]*, if this card is in your graveyard, you may put )this card (on top of your library\.)/gm, '$1~ from your graveyard $2'],
  [/\b(target player reveals their hand) and (discards all cards with )that spell's mana value\b/g, "$1, then $2mana value equal to that spell's mana value"],
  [/(\bchoose a player\. That player adds \w+ mana of any one color) they choose\b/g, '$1'],
  [/(\btarget (?:opponent|player) may [^.\n]*\. If (?:they don't|that player doesn't), )they (lose|discard|sacrifice) /g, '$1that player $2s '],
  [/(\bchoose target opponent\. )If they (lost life this turn), they reveal their hand, (you choose a nonland card from it, and )they discard that card\. Otherwise, they discard a card\./g, '$1If that player $2, that player reveals their hand, $3that player discards that card. Otherwise, that player discards a card.'],
  [/\bFor each ((?:\{[WUBRG]\})+ spent to cast (?:~|this spell)), put (an? \S+ counter on [^.\n]*)\./g, 'Put $2 for each $1.'],
  [/(\bsearch that player's library for a card and exile it), then (?:the|that) player shuffles\b/g, '$1. Then that player shuffles'],
  [/^(Whenever equipped creature attacks, draw a card and reveal it\. )The (creature gets )/gm, '$1Equipped $2'],
  [/\beach (blocking|blocked) creature is sacrificed by its controller\b/g, 'each player sacrifices all $1 creatures they control'],
  [/\b(tap all untapped creatures that player controls that didn't attack this turn\. ~ deals damage to )the player\b/g, '$1that player'],
  [/\bthen remove a (\S+) counter from ~ for each card in target opponent's hand\b/g, "then remove X $1 counters from ~, where X is the number of cards in target opponent's hand"],
  [/\b(you may )fateseal 1\./g, "choose an opponent. Look at the top card of that player's library. You may put that card on the bottom of that library."],
  [/^(Whenever you're dealt combat damage, )the attacking player gains control of ~ and untaps it\./gm, "$1that source's controller gains control of ~. Untap ~."],
  [/\bthe base power and toughness of each creature that dealt damage to it this turn become (\d+\/\d+)\./g, 'each creature that dealt damage to it this turn has base power and toughness $1.'],
  [/\b(that player discards )cards equal to the damage\b/g, '$1that many cards'],
  [/^(At the beginning of enchanted (?:land|permanent)'s controller's upkeep, )destroy that land unless\b/gm, '$1destroy enchanted land unless'],
  [/\bdeal damage to (any target) equal to the number of times that spell was kicked\b/g, 'deal damage equal to the number of times it was kicked to $1'],
  // One number worked out as the payment is offered (CR 107.3c).
  [/\bunless (they|you) pay \{1\} for each (\S+) counter on ~(?=[.,])/g, 'unless $1 pay {X}, where X is the number of $2 counters on ~'],
  [/\bYou may pay \{2\} for each (\S+) counter on (?:it|~)\./g, 'You may pay {X}, where X is twice the number of $1 counters on ~.'],
  [/^(.*\bunless you pay )\{(\d+)\}\. This cost is reduced by \{2\} for each basic land type among lands you control\./gm, '$1{X}, where X is $2 minus twice the number of basic land types among lands you control.'],
  [/\b(that player draws an additional card for each \S+ counter on ~, then ~ deals damage to )the player equal to the number of cards they drew this way\./g, '$1that player equal to the number of cards drawn this way.'],
  // A Role can only be attached to a creature (CR 303.7).
  [/\b([Ff]or each [A-Z]\S+) (you control, create a [^.]* Role token attached to )that [A-Z][a-z]+\./g, '$1 creature $2it.'],
  [/\bThen for each ([A-Z]\S+ creature you control, create a [^.]* Role token attached to it\.)/g, 'For each $1'],
  [/\b(You may pay \{X\}, where X is )(the number of \S+ counters on )it\. (If you don't, (?:tap|sacrifice) ~ and )it deals X damage to you\./g, '$1$2~. $3it deals damage to you equal to $2~.'],
  [/(~ deals \d+ damage to you) and attacks this turn if able\./g, '$1. ~ attacks this turn if able.'],
  [/\b(Its owner shuffles it into their library), then investigates\./g, '$1. Its owner investigates.'],
  [/\b(At the beginning of your upkeep, you may put )another( \+1\/\+1 counter on (?:~|this creature)\.)/g, '$1a$2'],
  [/\b(If they don't, )they( lose)( \d+ life and you draw a card\.)/g, '$1that player$2s$3'],
  [/("[^"\n]*\b[Ss]acrifice (?:~|this [a-z]+) unless you pay its )(mana cost\.")/g, '$1own $2'],
  // CR 702.24a, given to others.
  [/\bhave "[Cc]umulative upkeep (\{[^"]*\})\.?"/g, 'have "At the beginning of your upkeep, put an age counter on ~. Then sacrifice ~ unless you pay $1 for each age counter on ~."'],
  [/\bhas "[Cc]umulative upkeep (\{[^"]*\})\.?"/g, 'has "At the beginning of your upkeep, put an age counter on ~. Then sacrifice ~ unless you pay $1 for each age counter on ~."'],
  [/\b(each other player copies that spell)\. Each of those players may choose new targets for their copy\./g, '$1 and may choose new targets for the copy.'],
  [/^(Whenever you attack with one or more creatures, untap up to X lands, where X is the greatest power among )those creatures\./gm, '$1attacking creatures you control.'],
  // What is not done is said first, and then what comes of it (CR 118.12a).
  [/\bthat player may exile a card from their graveyard\. If that player doesn't, creatures that player controls can't attack you this turn(?=\.)/g, "creatures that player controls can't attack you this turn unless that player exiles a card from their graveyard"],
  [/\btarget opponent may exile a card from their graveyard\. If that player doesn't, (you may draw a card|draw a card)(?=\.)/g, '$1 unless target opponent exiles a card from their graveyard'],
  [/(~ and up to one other target [^.\n]*? )both gain your choice of\b/g, '$1each gain your choice of'],
  // Of the several things the event was about, one is chosen and then spoken of (CR 608.2c-d).
  [/^(Whenever one or more [^.\n]*?, )(you may )?(create a token that's a copy of|put an? \S+ counter on|return) one of (?:them|those (?:creatures|permanents))\b/gm, (_all, head, may, verb) => head + (may ?? '') + 'choose one of them' + (may ? '. If you do, ' : ', then ') + verb + ' it'],
  // (Each target gets at least 1, so there are never more than X: CR 601.2d.)
  [/(?<=\bdeals X damage divided as you choose among )up to X(?= target)/g, 'any number of'],
  // CR 702.54a.
  [/^(Whenever you cast an? [^,.\n]*creature spell), it gains bloodthirst (\d+)\.(?: \([^\n]*\))?$/gm, (_all: string, head: string, n: string) => head + ', if an opponent was dealt damage this turn, that creature enters with ' + (n === '1' ? 'an additional +1/+1 counter' : n + ' additional +1/+1 counters') + ' on it.'],
  [/\bbecomes an? ((?:[A-Z][a-z]+ )+creature) with power and toughness each equal to (that spell's mana value)\./g, 'becomes an X/X $1, where X is $2.'],
  [/(~ explores\. Then you may have) it (become a copy of another creature you control until end of turn)\./g, '$1 ~ $2.'],
  [/(~ deals \d+ damage to you) and (attacks this turn if able)\./g, '$1 and ~ $2.'],
  [/\b(If they do, spells) they cast (this turn cost)\b/g, '$1 that player casts $2'],
  [/\bIf cards with at least (\w+) different mana values are revealed this way, (that player loses the game)\./g, 'If a card is revealed this way and there are $1 or more mana values among cards in your hand, $2.'],
  [/\b(If you don't, sacrifice ~) and it deals damage equal to (the number of \+1\/\+1 counters on it) to (each creature without flying and each player)\./g, '$1, then it deals X damage to $3, where X is $2.'],
  [/\b(If you don't, tap ~) and it deals X damage to you\./g, '$1, then ~ deals X damage to you.'],
  // A sneak cost is paid as the creature is put onto the battlefield (CR 702.190a), so "this turn" says when it entered.
  [/\bIf (?:her|his|its|their) sneak cost was paid this turn, instead /g, 'If its sneak cost was paid and ~ entered this turn, instead '],
  [/^(When [^.\n]+ enters, you may reveal an? [^.\n]+ card from your hand\.) If you do or if (?=you control )/gm, '$1 If a card was revealed this way or '],
  [/\b(If it's a creature card, )(~ gets \+X\/)\+Y until end of turn, where X is the exiled creature card's power and Y is its toughness\./g, "$1$2+0 until end of turn, where X is the exiled card's power. $1~ gets +0/+X until end of turn, where X is the exiled card's toughness."],
  [/\b(you may sacrifice another creature\. If you do, reveal cards from the top of your library until you reveal a (?:nonlegendary )?creature card) with lesser mana value, put it onto the battlefield, then put the rest\b/g, "$1 with mana value less than the sacrificed creature's mana value. Put it onto the battlefield and the rest"],
  // Two coins, and what they show (CR 705.2).
  [/\b([Ff]lip two coins\. )If both coins come up heads, ([^.\n]+\.) If both coins come up tails, /g, '$1If two or more coins come up heads, $2 If no coins come up heads, '],
  [/\beach opponent and each (battle|planeswalker) they protect\b/g, 'each opponent and each $1 an opponent protects'],
  [/\b(Whenever players finish voting, )you and (each opponent who voted for a choice you voted for) may scry (\d+)\./g, '$1you may scry $3. Then $2 may scry $3.'],
  [/\b(Whenever players finish voting, [^\n]*?)You scry X, where/g, '$1Scry X, where'],
  // (The permanent is shared with the one that left, whoever picks it.)
  [/\b(each opponent sacrifices a permanent) of their choice (that shares a card type with)\b/g, '$1 $2'],
  [/\b(untap those creatures and )they get (?:an additional )?(?=\+)/g, '$1those creatures get '],
  [/\b(you may reveal the top that many cards of your library)\. Put (an? [^.\n]+ card revealed this way into your hand and the rest into your graveyard)\./g, '$1. If you do, put $2.'],
  [/\b(choose a color, then that player reveals their hand) and ~ deals damage to (?:the|that) player equal to the number of cards of that color revealed this way\./g, '$1, then ~ deals damage to that player equal to the number of cards of the chosen color revealed this way.'],
  [/\bIf the roll was (\d+) or higher\b/g, 'If the result is $1 or higher'],
  [/\binvestigate an additional time\b/g, 'investigate'],
  // (What is true when the one before it is not.)
  [/(?<=\bif you had no cards in hand at the beginning of this turn\. )If you had a card in hand, /g, 'Otherwise, '],
  // ~ is itself a creature with its name (CR 201.2).
  [/^Whenever ~ or another creature with the same name deals\b/gm, 'Whenever a creature named ~ deals'],
  // The power of the creature given up, as it was (CR 608.2h).
  [/\bIf the exploited creature had (power|toughness) (\d+) or greater\b/g, "If the exploited creature's $1 was $2 or greater"],
  [/\bif that player had another land enter (?:the battlefield )?under their control this turn\b/g, 'if that player had two or more lands enter under their control this turn'],
];
