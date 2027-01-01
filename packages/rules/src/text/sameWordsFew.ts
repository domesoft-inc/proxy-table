// The same meaning in other words, mostly of what an Aura is attached to and of "creature or planeswalker"; read after sameWordsRare.ts's.
// Each pair says what the card does, no more and no less.
type Pair = readonly [RegExp, string | ((...m: string[]) => string)];

const HOST = '(creature|permanent|land|artifact|enchantment)';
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
];
