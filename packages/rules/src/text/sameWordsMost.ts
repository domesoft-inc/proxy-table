// The same meaning in other words, for what sameWordsFew.ts leaves: Auras and their hosts, the three Defeats, and instructions said in one breath that are two.
// Each pair says what the card does, no more and no less.
type Pair = readonly [RegExp, string | ((...m: string[]) => string)];

const HOST = '(creature|permanent|land|artifact|enchantment)';
const re = (s: string, flags = 'gm'): RegExp => new RegExp(s.replace(/HOST/g, HOST).replace(/SELF/g, '(?:~|[Tt]his (?:Aura|creature|artifact|enchantment|card))'), flags);

export const SAME_MOST: readonly Pair[] = [
  // What an Aura does to its host and itself at once: first the one, then the other, where nothing comes between (CR 608.2c).
  [/^All creatures able to block (~|this creature) or enchanted creature do so\./gm, 'All creatures able to block ~ do so.\nAll creatures able to block enchanted creature do so.'],
  [re('^When enchanted creature attacks, return it and SELF to their owners\' hands at end of combat\\.'), "When enchanted creature attacks, return enchanted creature to its owner's hand at end of combat. Return ~ to its owner's hand at end of combat."],
  [/^When enchanted creature becomes tapped or is dealt damage, destroy it\./gm, 'When enchanted creature becomes tapped, destroy it.\nWhen enchanted creature is dealt damage, destroy it.'],
  [re("^At the beginning of your upkeep, enchanted creature's controller sacrifices it and (?:you )?create "), 'At the beginning of your upkeep, sacrifice enchanted creature by its controller. Create '],
  [re("^(At the beginning of your upkeep, enchanted )HOST's (controller sacrifices a nonland permanent of their choice), then that player loses (\\d+) life\\."), "$1permanent's $3. Enchanted permanent's controller loses $4 life."],
  [/^(When enchanted creature dies, mill cards equal to its power)\. Return (?:~|this card) to its owner's hand and up to one creature card milled this way to the battlefield under your control\./gm, "$1. Return ~ to its owner's hand. Put up to one creature card milled this way onto the battlefield under your control."],
  [/^(Enchanted creature gets [^\n"]*? and has [^\n"]*"[^\n"]*")\.? It's an? ([A-Z][a-z]+) in addition to its other types\./gm, '$1\nEnchanted creature is a $2 in addition to its other types.'],
  [/^(Enchanted creature has double strike as long as it's an enchantment\.) Otherwise, (prevent all damage that would be dealt by enchanted creature)\./gm, "$1\nAs long as enchanted creature isn't an enchantment, $2."],
  [/^(Enchanted creature has [^\n"]*?), and it (gets \+X\/\+X, where X is [^\n.]*)\./gm, '$1.\nEnchanted creature $2.'],
  [/^Enchanted creature gets \+X\/\+Y, where X is ([^\n]+?), and Y is ([^\n.]+)\./gm, 'Enchanted creature gets +X/+0, where X is $1.\nEnchanted creature gets +0/+X, where X is $2.'],
  [/^(Nonlegendary creatures enchanted player controls) (have base power and toughness \d+\/\d+) and lose all creature types\./gm, '$1 $2.\n$1 lose all creature types.'],
  [/^As long as another player controls enchanted creature, it can't attack or block\. Otherwise, (?:~|this Aura) has umbra armor\.(?: \([^)\n]*\))?/gm, "As long as enchanted creature isn't a creature you control, enchanted creature can't attack or block.\nAs long as enchanted creature is a creature you control, ~ has umbra armor."],
  [/^(Enchanted creature gets \+\d+\/\+\d+ as long as it's (an? [A-Z][a-z]+ you control))\. Otherwise, it (has base power and toughness \d+\/\d+) and (can't block [A-Z][a-z]+)\./gm, "$1.\nAs long as enchanted creature isn't $2, enchanted creature $3.\nAs long as enchanted creature isn't $2, enchanted creature $4."],
  [/^(As long as enchanted creature isn't [^,\n.]*, enchanted creature )(has base power and toughness \d+\/\d+) and (can't block [A-Z][a-z]+)\./gm, '$1$2.\n$1$3.'],
  [/^As long as (~|this creature) is enchanted by (exactly one Aura|exactly (?:two|three) Auras|(?:two|three|four) or more Auras), it (has base power and toughness \d+\/\d+)(?: and ([a-z ]+)|, ([a-z ]+), and ([a-z ]+))?\./gm, (_all: string, self: string, n: string, base: string, one?: string, a?: string, b?: string) => {
    const held = ' as long as ' + n + (n.endsWith('one Aura') ? ' is' : ' are') + ' attached to it.';
    return [base, ...[one, a, b].filter((k) => k !== undefined).map((k) => 'has ' + k)].map((does) => self + ' ' + does + held).join('\n');
  }],
  [/\b(target (?:player|opponent) sacrifices an? [a-z]+) of their choice (other than enchanted creature)\./g, '$1 $2.'],
  // What a permanent gives to what it is on, naming itself (settleGiver.ts tells the two apart).
  [/(\{[^}\n]+\}: Remove an? ([a-z]+) counter from ([^"\n.]+)\. Then if )it (has no \2 counters on it, destroy \3)/g, '$1$3 $4'],
  [/^(Enchanted creature )(can't attack or block)\. It loses all abilities and (has ")/gm, '$1$2.\n$1loses all abilities and $3'],
  [/\bPut that card onto the battlefield and attach ([^"\n,.]+) to it, then put all other cards revealed this way on the bottom of your library in a random order\./g, 'Put that card onto the battlefield and the rest on the bottom of your library in a random order. Attach $1 to that creature.'],
  // "Enchant Forest": what it is on is called by the same word, a land.
  [/\b([Ee])nchanted (?:Plains|Island|Swamp|Mountain|Forest) (?=has|is|gets|becomes)/g, '$1nchanted land '],
  [/(It's an Aura enchantment with enchant [^"\n]*"[^"\n]*?)\.(['’]?)" (?:~|[A-Z][^.\n"]*) loses all other abilities\./g, '$1$2," and it loses all other abilities.'],
  // The first card drawn is shown, and each ability that looks at it is one of its own.
  [/^((?:You may reveal|Reveal) the first card you draw (?:each turn|on each of your turns)(?: as you draw it)?\.) (Whenever you reveal [^\n]*? this way, [^\n]*?)(?: (Whenever you reveal [^\n]* this way, [^\n]*))?$/gm, (_all: string, a: string, b: string, c?: string) => [a, b, ...(c ? [c] : [])].join('\n')],
  [/\b([A-Z][a-z]+) card or card with ([a-z]+)(?= from your graveyard)/g, (_all: string, kind: string, kw: string) => "card that's a" + (/^[AEIOU]/.test(kind) ? 'n ' : ' ') + kind + ' or has ' + kw],
  // The card this permanent has exiled (CR 607.2a), in an ability that is always on: with none it is nothing.
  [/^((?:[A-Z][A-Za-z' ]* — )?(?:~|This creature|Equipped creature|Enchanted creature)(?: has [a-z ,]+ and)? gets \+X\/\+[X0], where X is )(?:the )?(?:exiled (?:creature )?card's (power|toughness|mana value)|(power|toughness|mana value) of the exiled (?:creature )?card)\./gm, (_all: string, lead: string, a?: string, b?: string) => lead + 'the total ' + (a ?? b) + ' of cards exiled with ~.'],
  [/^(~|This creature) gets \+X\/\+Y, where X is the exiled creature card's power and Y is its toughness\./gm, '$1 gets +X/+0, where X is the total power of cards exiled with ~.\n$1 gets +0/+X, where X is the total toughness of cards exiled with ~.'],
  [/^(~)'s power is equal to the total power of the exiled cards and its toughness is equal to their total toughness\./gm, "$1's power is equal to the total power of cards exiled with ~.\n$1's toughness is equal to the total toughness of cards exiled with ~."],
  [/^(~)'s power and toughness are each equal to the exiled card's mana value\./gm, "$1's power and toughness are each equal to the total mana value of cards exiled with ~."],
  [/^~ must be blocked if able, and ~ must be blocked by two or more creatures if able\./gm, '~ must be blocked by two or more creatures if able.\n~ must be blocked if able.'],
  [/^When ~ enters attached to a creature, each other nontoken creature you control becomes a copy of that creature\./gm, 'When ~ enters, each other nontoken creature you control becomes a copy of enchanted creature.'],
  [/^(Destroy) (target nonland permanent) if (it's a creature or if (?:\{[WUBRG]\})+ was spent to cast this spell)\./gm, 'Choose $2. If $3, destroy it.'],
  [/^((?:[A-Z][a-z]+ — )?)As long as (there are [a-z]+ or more card types among cards exiled with (?:~|this creature)), it ([^.\n]+)\./gm, '$1~ $3 as long as $2.'],
  [/^((?:[A-Z][a-z]+ — )?As long as [^.\n]+, you may) play the top card of your library\./gm, '$1 play lands and cast spells from the top of your library.'],
  [/\bUntil end of turn, target creature becomes a (\w+ and \w+ Fractal) with (base power and toughness each equal to X plus 1)\./g, 'Target creature becomes a $1 and has $2 until end of turn.'],
  [/(reveal the top card of your library and put that card into your hand\. You lose life equal to) the card's mana value\./gi, '$1 its mana value.'],
  [/\btap it (and up to one target creature an opponent controls\.)/g, 'tap ~ $1'],
  [/\bWhenever target creature deals combat damage to a non-Wall creature this turn, destroy that non-Wall creature\. When the targeted creature/g, 'Choose target creature. Whenever that creature deals combat damage to a non-Wall creature this turn, destroy that creature. When that creature'],
  [/(\. When )the creature (leaves the battlefield this turn, sacrifice)/g, '$1that creature $2'],
  [/^Recover—Pay half your life, rounded up\. \((When [^)\n]*)\)/gm, '$1'],
  [/^If damage would be dealt to ~ while you're the monarch, /gm, "As long as you're the monarch, if damage would be dealt to ~, "],
  [/^Target opponent puts a creature card of their choice from their graveyard onto the battlefield under your control\./gm, 'Target opponent chooses a creature card in their graveyard. Put that card onto the battlefield under your control.'],
  [/\bas long as (you control a land creature) or (a land entered the battlefield under your control this turn)\./g, 'as long as $2 or $1.'],
  [/^Counter target spell if it was kicked\./gm, 'Choose target spell. If that spell was kicked, counter it.'],
  [/\b(Cleric, Rogue, Warrior,) and\/or (Wizard has unearth)/g, '$1 or $2'],
  [/^Target creature or Spacecraft's owner puts it/gm, 'The owner of target creature or Spacecraft puts it'],
  [/^Return all creatures on the battlefield and all creature cards in graveyards to their owners' hands\./gm, "Return all creatures to their owners' hands. Return all creature cards from all graveyards to their owners' hands."],
  [/^Each player returns each creature card from their graveyard to the battlefield with an additional -1\/-1 counter on it\./gm, "Put all creature cards from all graveyards onto the battlefield under their owners' control with a -1/-1 counter on them."],
  [/^(Permanent spells) you cast (that have an Adventure) cost/gm, '$1 $2 you cast cost'],
  [/\bIf they control fewer lands than you, create a number of (\d+\/\d+ [^.\n]*?) equal to the difference\./g, 'If you control more lands than that player, create a number of $1 equal to the difference.'],
  [/\bprevent that damage\. Exile a card from your graveyard for each 1 damage prevented this way\./g, 'prevent that damage. Exile that many cards from your graveyard.'],
  [/^If a (red instant or sorcery spell you control) or a (red planeswalker you control) (would deal damage to a permanent or player, it deals that much damage plus \d+ to that permanent or player instead\.)/gm, 'If a $1 $3\nIf a $2 $3'],
  [/\bput a \+1\/\+1 counter on it and a \+1\/\+1 counter on (up to one other target attacking creature)\./g, 'put a +1/+1 counter on ~. Put a +1/+1 counter on $1.'],
  [/\bFor each (nonland card revealed this way), you investigate\./g, 'Investigate for each $1.'],
  // What is done as it enters, with what it enters with (enterDeed.ts).
  [/^You may have (~|this land) enter tapped\. If you do, (you get [a-z]+ [a-z]+ counters\.)/gm, 'As $1 enters, you may tap $1. If you do, $2'],
  [/^As (~|this creature) enters, (you may reveal an? ([A-Z][a-z]+) card from your hand\. If you do) or if (you control an? \3), (\1 enters with [^.\n]*\.)/gm, "As $1 enters, if you don't control a $3, $2, $5\n$1 enters with a +1/+1 counter on it if $4."],
  // An Aura token described in two sentences.
  [/\b((?:a|an) [^.\n]*?Aura (?:Curse )?enchantment token named [^.\n"]*?) attached to ((?:up to one )?(?:another )?target [^.\n"]*?)\. (?:It|The token|That token) has (enchant [a-z ]+ and "[^"\n]*(?:"|$))/g, (_all: string, token: string, to: string, has: string) => token + ' with ' + has.replace(/\.(['’]?")$/, '$1') + ' attached to ' + to + '.'],
  // The player an Aura is on, and the one who controls its host (CR 303.4).
  [/^(At the beginning of enchanted (?:player|opponent)'s (?:upkeep|end step), )they (lose) (\d+ life and you gain \d+ life)\./gm, '$1that player $2s $3.'],
  [/^(At the beginning of enchanted player's upkeep, that player [^.\n]*\. If )the player can't, they lose (\d+ life)\./gm, "$1that player can't, that player loses $2."],
  [/^At the beginning of enchanted opponent's /gm, "At the beginning of enchanted player's "],
  [/^(Whenever enchanted )opponent /gm, '$1player '],
  [/^At the beginning of the draw step of enchanted creature's controller, /gm, "At the beginning of enchanted creature's controller's draw step, "],
  [/^(Whenever enchanted player is attacked, )(you gain \d+ life)\. Each opponent attacking that player does the same\./gm, (_all: string, lead: string, gain: string) => lead + gain + '. Each opponent attacking that player' + gain.replace('you gain', ' gains') + '.'],
  [re("^(Whenever enchanted creature becomes tapped, )(SELF deals \\d+ damage to) that creature's controller unless that player pays (\\{[^.\\n]+\\})\\."), "$1its controller may pay $3. If they don't, $2 that player."],
  [/^(Whenever enchanted creature deals combat damage to )defending player\b/gm, '$1a player'],
  [re('^(Whenever enchanted creature deals damage to a creature, gain control of )the other creature( for as long as )SELF( remains on the battlefield)'), '$1that creature$2~$3'],
  [/^(Whenever enchanted creature blocks or becomes blocked by [^.\n]*?, )the other creature gains /gm, '$1that creature gains '],
  [/^(Whenever enchanted creature blocks or becomes blocked by [^.\n]*?, destroy )the other creature( at end of combat\.)/gm, '$1that creature$2'],
  [/^(Whenever enchanted creature becomes blocked, [^.\n]*\. If you do, )the first creature assigns no combat damage this turn\./gm, '$1it assigns no combat damage this turn.'],
  // The three that ask what it was they got rid of.
  [/^(Counter target [a-z]+ spell)\. If it was an? ([A-Z][a-z]+) planeswalker spell, /gm, '$1. If that spell was a $2 planeswalker, '],
  [/^(Destroy target [^.\n]*\. If that permanent was an? [A-Z][a-z]+ planeswalker, )(?:her|his) controller /gm, '$1its controller '],
  [/^Exile target (white|blue|black|red|green) creature that's attacking or blocking\. If it was (an? [A-Z][a-z]+ planeswalker), /gm, 'Exile target attacking or blocking $1 creature. If that creature was $2, '],
  [/^(~ deals \d+ damage to target [^.\n]*\.) It deals (\d+) damage instead if that target is (white|blue|black|red|green) and\/or (white|blue|black|red|green)\./gm, '$1 If that permanent is $3 or $4, ~ deals $2 damage to it instead.'],
  // One sentence with a list in it, said of each (CR 608.2c).
  [/^Each player sacrifices (an? [a-z]+(?:, an? [a-z]+)*), and (an? [a-z]+) of their choice\./gm, (_all: string, some: string, last: string) => [...some.split(', '), last].map((x) => 'Each player sacrifices ' + x + ' of their choice.').join(' ')],
  [/^Exile all ([a-z ]+ with mana value \d+ or less) from the battlefield and (all [a-z ]+ cards with mana value \d+ or less from all graveyards)\./gm, 'Exile all $1. Exile $2.'],
  [/: Put ((?:one|two|three|four|five|six) \+1\/\+1 counters) on (each creature you control) and ((?:one|two|three|four|five|six) loyalty counters on each other planeswalker you control)\./g, ': Put $1 on $2. Put $3.'],
  [re('^(Whenever SELF attacks, )it deals (\\d+) damage to each of up to one target creature, up to one target player, and/or up to one target planeswalker\\.'), '$1it deals $2 damage to up to one target creature, $2 damage to up to one target player, and $2 damage to up to one target planeswalker.'],
  [/^Search your library for (up to [a-z]+ [^.\n]*? cards)\. (If [^.\n]*?), instead search your library for (up to [a-z]+ [^.\n]*? cards)\. Reveal those cards, put them into your hand, then shuffle\./gm, '$2, search your library for $3, reveal them, put them into your hand, then shuffle. Otherwise, search your library for $1, reveal them, put them into your hand, then shuffle.'],
  [/\b([Ww]hen )the permanent you don't control dies this turn, /g, '$1that permanent dies this turn, '],
  [/^Whenever an opponent is dealt damage by (an? [^.\n]*? you control) or by (an? [^.\n]*? you control), (.*)$/gm, 'Whenever $1 deals damage to an opponent, $3\nWhenever $2 deals damage to an opponent, $3'],
  [/^As (~|this creature) enters, you may sacrifice (any number of [^.\n]*)\. If you do, it enters /gm, 'As $1 enters, you may sacrifice $2. It enters '],
  [/^(When (?:~|this creature) enters, )choose up to one target creature spell or planeswalker spell\. Its owner puts it on their choice of the top or bottom of their library\./gm, '$1the owner of up to one target creature or planeswalker spell puts it on their choice of the top or bottom of their library.'],
  [/^(Whenever this token deals damage to a planeswalker, destroy )that planeswalker\b/gm, '$1it'],
  [/("Whenever this token deals damage to a planeswalker, destroy )that planeswalker\./g, '$1it.'],
  [/^During your turn, ~ is a (\d+\/\d+ [^.\n]*? creature with [a-z ]+) that's still a planeswalker\./gm, 'During your turn, ~ is a $1 in addition to its other types.'],
];
