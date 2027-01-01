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
  // What was given up for the spell, and how many (CR 601.2b, 608.2h).
  [/\bthe total power of the sacrificed creatures\b/g, 'the total power of creatures sacrificed this way'],
  [/^(Target player loses )2 life plus 2 life for each ([A-Z][a-z]+) sacrificed this way\./gm, '$1X life, where X is 2 plus twice the number of $2s sacrificed this way.'],
  [/^Target creature gets \+2\/\+2 until end of turn for each creature sacrificed this way\./gm, 'Target creature gets +X/+X until end of turn, where X is twice the number of creatures sacrificed this way.'],
  [/^Target creature gets \+3\/\+0 until end of turn\. For each ([A-Z][a-z]+) sacrificed this way, that creature gets (?:an additional )?\+3\/\+0 until end of turn\./gm, 'Target creature gets +X/+0 until end of turn, where X is 3 plus three times the number of $1s sacrificed this way.'],
  // What was spent on it, said after each half (CR 601.2h).
  [/^~ deals (\d+) damage to (each [^.\n]+?) if (\{[WUBRG]\}) was spent to cast (?:~|this spell) and (\d+) damage to (each [^.\n]+?) if (\{[WUBRG]\}) was spent to cast (?:~|this spell)\./gm,
    'If $3 was spent to cast this spell, it deals $1 damage to $2. If $6 was spent to cast this spell, it deals $4 damage to $5.'],
];
