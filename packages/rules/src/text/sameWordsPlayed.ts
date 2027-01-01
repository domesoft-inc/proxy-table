// More ways well-played cards say a thing the reader knows in other words (sameWords.ts). Each pair means the same
// (CR 608.2c): a sentence in another order, one sentence for two, or what was just spoken of by another name.

/** "~" or "This creature", as a card names itself at the start of a sentence. */
const ME = '(?:~|This [a-z]+)';
/** "a +1/+1 counter", "a lifelink counter and a flying counter". */
const COUNTER = 'an? [a-z+/0-9]+(?: [a-z]+)? counter';

/** "An artifact card" for "a card of the chosen type" and the like, when this is the kind chosen. */
function ofKind(text: string, kind: string): string {
  const an = /^[aeiou]/.test(kind) ? 'an' : 'a';
  return text
    .replace(/\b([Aa]) (card|permanent) of (?:the chosen|that) (?:type|kind)\b/g, (_all, a: string, what: string) => (a === 'A' ? an.charAt(0).toUpperCase() + an.slice(1) : an) + ' ' + kind + (what === 'card' ? ' card' : ''))
    .replace(/\b(each|all) cards? of (?:the chosen|that) (?:type|kind)\b/g, (_all, each: string) => each + ' ' + kind + (each === 'all' ? ' cards' : ' card'))
    .replace(/\bpermanents of (?:the chosen|that) (?:type|kind)\b/g, kind + 's')
    .replace(/\bwith mana value of that quality\b/g, 'with an ' + kind + ' mana value');
}
/** One row for each word a player may choose, with what is done written out for it (CR 608.2d; grammar/chance.ts wordsHead). */
const rowsFor = (head: string, options: readonly string[], rest: string): string =>
  head + options.slice(0, -1).join(', ') + ' or ' + (options[options.length - 1] as string) + ':' + options.map((o, k) => ' | ' + (k + 1) + ' | ' + ofKind(rest, o)).join('');
const CARD_TYPES = ['artifact', 'battle', 'creature', 'enchantment', 'instant', 'kindred', 'land', 'planeswalker', 'sorcery'];
const PERMANENT_TYPES = ['artifact', 'battle', 'creature', 'enchantment', 'land', 'planeswalker'];
/** The kinds "choose ..." names: "a card type", "land or nonland", "artifact, creature, or land"; null for anything else. */
function kindsNamed(said: string): readonly string[] | null {
  if (said === 'a card type') return CARD_TYPES;
  if (said === 'a permanent type') return PERMANENT_TYPES;
  const words = said.split(/, or |, | or /);
  return words.length > 1 && (words.every((w) => CARD_TYPES.includes(w) || w === 'nonland') || said === 'odd or even') ? words : null;
}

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
  // "For each counter removed this way", "for each permanent ..." said before or after what it is counted for.
  [new RegExp('\\bFor each counter removed this way, (' + ME + '|this [a-z]+) gets \\+1/\\+0 until end of turn\\.', 'g'), '$1 gets +1/+0 until end of turn for each counter removed this way.'],
  // Seen as it is put away, which is no more than having looked at it before (CR 406.3).
  [/\bExile the top card of your library face down and look at it\./g, 'Look at the top card of your library. Exile it face down.'],
  // A line of its own about the turn the spell before it is part of.
  [/(additional combat phases?\.)\n(?=At the beginning of each combat this turn, )/g, '$1 '],
  [/\bfor each spell and ability countered this way\b/g, 'for each spell countered this way'],
  // What the players picked, by another name.
  [/\b(Destroy|Exile) (?:each (?:creature|permanent)) chosen this way\./g, '$1 those permanents.'],
  // Two targets one of which the spell is "the creature of".
  [/\bcreatures and\/or other planeswalkers\b/g, 'creatures and/or planeswalkers other than ~'],
  // ("Return ... and untap that creature": one and the same.)
  [/\bcard that's an instant or sorcery from your graveyard\b/g, 'instant or sorcery card from your graveyard'],
  [/\bFor each card exiled this way, copy it, and you may cast the copy without paying its mana cost\b/g, 'Copy it. You may cast the copy without paying its mana cost'],
  // "Tap all ... of the chosen type, or untap all ...": two choices, made as it is carried out.
  [/\b([Cc]hoose )([a-z]+(?:, [a-z]+)*,? or [a-z]+)\. Tap all untapped permanents of the chosen type target player controls, or untap all tapped permanents of that type that player controls\./g, (all: string, _head: string, said: string) => {
    const kinds = kindsNamed(said);
    if (!kinds) return all;
    const both = ['tap', 'untap'].flatMap((how) => kinds.map((k) => ({ how, k })));
    return 'Choose target player. Choose ' + both.map((b) => b.how + ' ' + b.k + 's').join(', ').replace(/, (?=[^,]*$)/, ', or ') + ':'
      + both.map((b, n) => ' | ' + (n + 1) + ' | ' + (b.how === 'tap' ? 'Tap all untapped ' : 'Untap all tapped ') + b.k + 's that player controls.').join('');
  }],
  // A kind chosen as the effect is carried out, and what is done with it: to the end of the line.
  [/\b([Cc]hoose )(a card type|a permanent type|[a-z]+(?:, [a-z]+)*,? or [a-z]+)(?:\. |, then )([A-Za-z][^\n]*\b(?:(?:the chosen|that) (?:type|kind)|mana value of that quality)\b[^\n]*)/g, (all: string, head: string, said: string, rest: string) => {
    const kinds = kindsNamed(said);
    if (!kinds) return all;
    // The opponent is the target before anything is chosen; the hand is shown after (CR 601.2c, 608.2c).
    // One target only, however many kinds there are; a target of any other sort is not read.
    const shown = [...rest.matchAll(/\b[Tt]arget (opponent|player)\b/g)];
    if (shown.length > 1 || /\btarget\b/i.test(rest.replace(/\b[Tt]arget (?:opponent|player)\b/, ''))) return all;
    const then = rest.replace(/\btarget (?:opponent|player)\b/, 'that player').replace(/\bTarget (?:opponent|player)\b/, 'That player');
    return (shown[0] ? 'Choose target ' + (shown[0][1] as string) + '. C' + head.slice(1) : head) + rowsFor('', kinds, then.charAt(0).toUpperCase() + then.slice(1));
  }],
];
