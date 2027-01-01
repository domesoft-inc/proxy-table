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
];
