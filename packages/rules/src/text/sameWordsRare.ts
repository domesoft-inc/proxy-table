// The same meaning in other words, for wordings one or two cards print; read after sameWordsTail.ts's. Each pair says what the card does, no more and no less.
type Pair = readonly [RegExp, string | ((...m: string[]) => string)];

export const SAME_RARE: readonly Pair[] = [
  [/\bowner shuffles (?:him|her|~) into their library\b/g, 'owner shuffles it into their library'],
  // What is attached and what it is (CR 301.5, 611.3a).
  [/^(Equipped creature) gets \+1\/\+1\. If it's (an? [A-Z][a-z]+), it gets \+2\/\+1 instead\.$/gm, '$1 gets +1/+1.\nAs long as equipped creature is $2, equipped creature gets +1/+0.'],
  [/^Each creature with the greatest mana value (has|gets|can't) /gm, 'Each creature with the greatest mana value among creatures on the battlefield $1 '],
  // "+X/+0, where X is the number of ..." after a condition: so much for each (CR 107.3i).
  [/^(As long as [^.\n]+, (?:~|this creature) gets )\+X\/\+0, where X is the number of Mountains you control\.$/gm, '$1+1/+0 for each Mountain you control.'],
  // Two things done by one player, and to one thing.
  [/(^|: )(?:~|[Tt]his (?:artifact|creature|permanent))'s owner shuffles it into their library and draws (\w+ cards?)\./gm, '$1Shuffle ~ into its owner\'s library, then its owner draws $2.'],
  [/(: )(White|Blue|Black|Red|Green) creatures you control and (white|blue|black|red|green) creatures you control gain /g, (_all: string, lead: string, a: string, b: string) => lead + a + ' or ' + b + ' creatures you control gain '],
  [/(?<=: )Until end of turn, (?:~|this creature) becomes (an? [^.\n]+? with base power and toughness \d+\/\d+), (\w+(?: strike)?), and (\w+(?: strike)?)\./g, '~ becomes $1 and gains $2 and $3 until end of turn.'],
  [/\b(Put \w+ \+1\/\+1 counters on (?:~|this creature)) and it becomes /g, '$1. It becomes '],
  [/^For every (\w+) ([^,.\n]+? you control), ([^.\n]+)\./gm, '$3 for every $1 $2.'],
  [/^Target player chooses three cards from their hand and puts them on top of their library in any order\./gm, 'Target player puts three cards from their hand on top of their library in any order.'],
  [/^(Target opponent reveals cards from the top of their library until )(\w+ [a-z]+ cards) are revealed\. That player puts all cards revealed this way into their graveyard\./gm, '$1they reveal $2, then puts all cards revealed this way into their graveyard.'],
  [/^(Reveal cards from the top of your library until you reveal (?:two|three|four) ([a-z]+ cards)\.) Put the \2 revealed this way into your hand, then put the rest of the revealed cards on/gm, '$1 Put all $2 revealed this way into your hand and the rest on'],
  // Two instructions said as one.
  [/^(~ deals \d+ damage to each (?:white|blue|black|red|green) creature) and (each player who controls an? (?:white|blue|black|red|green) creature)\./gm, '$1. It deals 2 damage to $2.'],
  [/^(~ deals \d+ damage to each attacking creature) or (~ deals \d+ damage to each blocking creature)\./gm, 'Choose one —\n• $1.\n• $2.'],
  [/^(Target creature) attacks or blocks this turn if able\./gm, '$1 attacks this turn if able. It blocks this turn if able.'],
  [/^Shuffle all cards from your graveyard into your library\. Target player mills that many cards\./gm, 'Shuffle your graveyard into your library. Target player mills a card for each card shuffled into your library this way.'],
  [/^(Put up to \w+ target cards from an opponent's graveyard on top of )their library( in any order\.)/gm, "$1their owner's library$2"],
  [/^Each noncreature artifact loses all abilities and becomes an artifact creature with/gm, 'Each noncreature artifact loses all abilities and is an artifact creature with'],
  [/^You can't sacrifice (\w+?)s?(?: tokens)?\./gm, "$1s you control can't be sacrificed."],
  [/^As long as ~ has an (\w+) counter on it, prevent all combat damage it would deal and it has defender\./gm, 'As long as ~ has an $1 counter on it, it has defender.\nAs long as ~ has an $1 counter on it, prevent all combat damage that would be dealt by ~.'],
  // A player who has to be a certain one, and what happens to them: one target, then the instruction (CR 115.1).
  [/(^|: )(Until your next turn, )?[Tt]arget (player|opponent) ((?:who (?:lost life|attacked|was dealt (?:combat )?damage by ~)|dealt damage by ~) this turn) (loses|can't|discards|mills|sacrifices) /gm,
    (_all: string, lead: string, until: string | undefined, who: string, fact: string, verb: string) => lead + 'Choose target ' + who + ' ' + fact + '. ' + (until ? until + 'that' : 'That') + ' player ' + verb + ' '],
  [/(: )?\b(White|Blue|Black|Red|Green) creatures and (white|blue|black|red|green) creatures (you control )?(gain|get|can't) /g, (_all: string, lead: string | undefined, a: string, b: string, yours: string | undefined, verb: string) =>
    (lead ?? '') + 'Each ' + a.toLowerCase() + ' or ' + b + ' creature ' + (yours ?? '') + (verb === 'gain' ? 'gains' : verb === 'get' ? 'gets' : verb) + ' '],
  [/\b(damage that would be dealt (?:this turn )?by )(white|blue|black|red|green) creatures and (white|blue|black|red|green) creatures\b/g, '$1$2 or $3 creatures'],
  [/\btarget creature that isn't attacking or blocking\b/gi, 'target nonattacking, nonblocking creature'],
  [/\b(each|another target|target) (black or red creature) that's attacking or blocking\b/g, '$1 attacking or blocking $2'],
  // Who else is hit by the same amount (CR 120.1).
  [/(~|This (?:artifact|creature|enchantment)|It) deals damage equal to ([^.\n]+?) to (each creature(?: (?:with|without) flying)?) and each player\./g, '$1 deals X damage to $3 and each player, where X is $2.'],
  [/^(~ deals \d+ damage to each opponent\.) Those players each (discard|lose|mill)/gm, (_all: string, hit: string, verb: string) => hit + ' Each opponent ' + verb + 's'],
  [/(^|: )~'s controller sacrifices it and draws a card\./gm, '$1Sacrifice ~. Draw a card.'],
  [/^Choose (target spell or permanent that's (?:[a-z]+ or )?[a-z]+)\. Its owner puts it on their choice of the top or bottom of their library\./gm, 'The owner of $1 puts it on their choice of the top or bottom of their library.'],
  [/^Choose (up to \w+ target cards) in graveyards\. The owners of those cards shuffle them into their libraries\./gm, "Shuffle $1 from graveyards into their owners' libraries."],
  [/\b(target creature) (?:~|this creature) is blocking\b/g, '$1 blocked by ~'],
  [/^For each ([a-z]+ card in your graveyard), put a \+1\/\+1 counter on each creature you control\./gm, 'Put X +1/+1 counters on each creature you control, where X is the number of $1s in your graveyard.'],
  [/\b([Cc]reate an? \d+\/\d+) ([A-Z][a-z]+ creature token) that's ((?:white|blue|black|red|green)[a-z, ]*?)\./g, '$1 $3 $2.'],
  [/(: )~ loses (\w+) and gains "([^"]+)"(?=\n|$)/g, '$1~ loses $2. ~ gains "$3"'],
  [/\b([Rr]eturn) (an? \w+ card) and (an? \w+ card) from your graveyard to your hand\./g, '$1 $2 from your graveyard to your hand. Return $3 from your graveyard to your hand.'],
  [/\bChoose a basic land type\. Each land you control becomes that type until end of turn\./g, 'Lands you control become the basic land type of your choice until end of turn.'],
  [/\b([Pp])revent the next (\d+) damage that would be dealt to (any target|you) this turn by a source of your choice\./g, '$1revent the next $2 damage that a source of your choice would deal to $3 this turn.'],
  [/\b(target creature an opponent controls deals damage equal to its power to another target creature) that player controls\b/gi, '$1 with the same controller'],
  [/(~ deals \d+ damage to any target) and doesn't untap during your next untap step\./g, "$1. ~ doesn't untap during your next untap step."],
  [/^Return an? (\w+) card from your graveyard to your hand, then do the same for (\w+), (\w+), and (\w+)\./gm, 'Return a $1 card from your graveyard to your hand. Return a $2 card from your graveyard to your hand. Return a $3 card from your graveyard to your hand. Return a $4 card from your graveyard to your hand.'],
  // One player, chosen as a target, whose cards are spoken of (CR 115.1).
  [/(^|: )[Ee]xile (the bottom card of|all but the bottom card of) (target (?:player|opponent))'s (library|graveyard)(?=[.,])/gm, "$1Choose $3. Exile $2 that player's $4"],
  [/(^|: )[Tt]arget player puts the bottom card of their library into their graveyard\./gm, "$1Choose target player. Put the bottom card of that player's library into their graveyard."],
  [/(^|: |, )([Tt])arget creature attacks target opponent this turn if able\./gm, (_all: string, lead: string, t: string) => lead + (t === 'T' ? 'C' : 'c') + 'hoose target opponent. Target creature attacks that player this turn if able.'],
  [/^(Ward—Sacrifice a legendary artifact or) legendary creature\./gm, '$1 creature.'],
  [/(^|: )This turn, creatures can't (attack|block) unless their controller pays \{X\} for each (?:attacking|blocking) creature they control\./gm, "$1Creatures can't $2 this turn unless their controller pays {X} for each of those creatures."],
  // Chroma counts what devotion counts: the symbols among the mana costs of your permanents (CR 700.5).
  [/\b([Cc]reate) an? (\d+\/\d+ [^.\n]*?) token for each (white|blue|black|red|green) mana symbol in the mana costs of permanents you control\./g, '$1 X $2 tokens, where X is your devotion to $3.'],
  [/^Each player other than target player (\w+s [^.\n]+)\./gm, 'Choose target player. Each player other than that player $1.'],
  [/^Draw cards equal to the number of cards target opponent discarded this turn\./gm, 'Choose target opponent. Draw cards equal to the number of cards that player discarded this turn.'],
  // Targets of one type that you name share it, and those that share one are of a type you can name (CR 205.3m).
  [/\b(up to (?:two|three|four) target creature cards) of the creature type of your choice\b/g, '$1 that share a creature type'],
  [/\binvestigate twice for each card discarded this way\b/g, 'investigate X times, where X is twice the number of cards discarded this way'],
  // What was given up for the spell, and how many (CR 601.2b, 608.2h).
  [/\bthe total power of the sacrificed creatures\b/g, 'the total power of creatures sacrificed this way'],
  [/^(Target player loses )2 life plus 2 life for each ([A-Z][a-z]+) sacrificed this way\./gm, '$1X life, where X is 2 plus twice the number of $2s sacrificed this way.'],
  [/^Target creature gets \+2\/\+2 until end of turn for each creature sacrificed this way\./gm, 'Target creature gets +X/+X until end of turn, where X is twice the number of creatures sacrificed this way.'],
  [/^Target creature gets \+3\/\+0 until end of turn\. For each ([A-Z][a-z]+) sacrificed this way, that creature gets (?:an additional )?\+3\/\+0 until end of turn\./gm, 'Target creature gets +X/+0 until end of turn, where X is 3 plus three times the number of $1s sacrificed this way.'],
  // What was spent on it, said after each half (CR 601.2h).
  [/^~ deals (\d+) damage to (each [^.\n]+?) if (\{[WUBRG]\}) was spent to cast (?:~|this spell) and (\d+) damage to (each [^.\n]+?) if (\{[WUBRG]\}) was spent to cast (?:~|this spell)\./gm,
    'If $3 was spent to cast this spell, it deals $1 damage to $2. If $6 was spent to cast this spell, it deals $4 damage to $5.'],
];
