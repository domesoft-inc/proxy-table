// More ways well-played cards say a thing the reader knows in other words (sameWords.ts). Each pair means the same
// (CR 608.2c): a sentence in another order, one sentence for two, or what was just spoken of by another name.

/** "~" or "This creature", as a card names itself at the start of a sentence. */
const ME = '(?:~|This [a-z]+)';
/** "a +1/+1 counter", "a lifelink counter and a flying counter". */
const COUNTER = 'an? [a-z+/0-9]+(?: [a-z]+)? counter';

export const PLAYED_WORDS: readonly [RegExp, string | ((...found: string[]) => string)][] = [
  [/\b(Each (?:opponent|player)) with no cards in hand (?=loses|gains|draws)/g, '$1 who has no cards in hand '],
  [new RegExp('\\bPut (' + COUNTER + '(?: and ' + COUNTER + ')?) on (that creature|it) and (' + COUNTER + '(?: and ' + COUNTER + ')?) on (~|this [a-z]+)\\.', 'g'), 'Put $1 on $2. Put $3 on $4.'],
  [/^As long as enchanted creature is attacking alone, it can't be blocked\./gm, "Enchanted creature can't be blocked as long as it's attacking alone."],
  [/\bChoose (target creature(?: you control)?)\. Until end of turn, double its power and toughness and it gains ([a-z ]+)\./g, (_all: string, who: string, kw: string) => who.charAt(0).toUpperCase() + who.slice(1) + ' gains ' + kw + ' until end of turn. Double the power and toughness of it until end of turn.'],
  [/\b(If a source you control would deal damage) this turn (to an opponent or a permanent an opponent controls), /g, '$1 $2 this turn, '],
  [new RegExp('\\bDuring your turn, as long as ' + ME + ' is equipped, (?=it has)', 'g'), "As long as it's your turn and ~ is equipped, "],
  // Who "he" is where a card speaks of itself.
  [/\bon him\. If he's attacking, untap him and there is\b/g, 'on ~. If ~ is attacking, untap ~ and there is'],
  // Three things said of one spell to come (CR 611.2c).
  [/\b(The next creature spell you cast this turn) can be cast as though it had flash\. That spell can't be countered\. That creature (enters with [^\n.]*)\./g, "$1 can be cast as though it had flash. $1 can't be countered. When you next cast a creature spell this turn, that creature $2."],
  [/\bcontrol of up to (two|three) target nonattacking creatures until end of turn\. Untap those creatures\. They block this turn if able\./g, 'control of up to $1 target creatures that aren\'t attacking until end of turn. Untap those creatures. Those creatures block this turn if able.'],
  [/\bcard that's an instant or sorcery from your graveyard\b/g, 'instant or sorcery card from your graveyard'],
  [/\bFor each card exiled this way, copy it, and you may cast the copy without paying its mana cost\b/g, 'Copy it. You may cast the copy without paying its mana cost'],
];
