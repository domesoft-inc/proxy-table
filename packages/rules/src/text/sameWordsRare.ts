// The same meaning in other words, for wordings one or two cards print; read after sameWordsTail.ts's. Each pair says what the card does, no more and no less.
type Pair = readonly [RegExp, string | ((...m: string[]) => string)];

export const SAME_RARE: readonly Pair[] = [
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
  // What was given up for the spell, and how many (CR 601.2b, 608.2h).
  [/\bthe total power of the sacrificed creatures\b/g, 'the total power of creatures sacrificed this way'],
  [/^(Target player loses )2 life plus 2 life for each ([A-Z][a-z]+) sacrificed this way\./gm, '$1X life, where X is 2 plus twice the number of $2s sacrificed this way.'],
  [/^Target creature gets \+2\/\+2 until end of turn for each creature sacrificed this way\./gm, 'Target creature gets +X/+X until end of turn, where X is twice the number of creatures sacrificed this way.'],
  [/^Target creature gets \+3\/\+0 until end of turn\. For each ([A-Z][a-z]+) sacrificed this way, that creature gets (?:an additional )?\+3\/\+0 until end of turn\./gm, 'Target creature gets +X/+0 until end of turn, where X is 3 plus three times the number of $1s sacrificed this way.'],
  // What was spent on it, said after each half (CR 601.2h).
  [/^~ deals (\d+) damage to (each [^.\n]+?) if (\{[WUBRG]\}) was spent to cast (?:~|this spell) and (\d+) damage to (each [^.\n]+?) if (\{[WUBRG]\}) was spent to cast (?:~|this spell)\./gm,
    'If $3 was spent to cast this spell, it deals $1 damage to $2. If $6 was spent to cast this spell, it deals $4 damage to $5.'],
];
