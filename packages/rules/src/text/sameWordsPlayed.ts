// More ways well-played cards say a thing the reader knows in other words (sameWords.ts). Each pair means the same
// (CR 608.2c): a sentence in another order, one sentence for two, or what was just spoken of by another name.

/** "~" or "This creature", as a card names itself at the start of a sentence. */
const ME = '(?:~|[Tt]his [A-Za-z]+)';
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
/** Many of a card type: "sorceries". */
const kindsOf = (k: string): string => (k === 'sorcery' ? 'sorceries' : k === 'kindred' ? 'kindred' : k + 's');
const PERMANENT_TYPES = ['artifact', 'battle', 'creature', 'enchantment', 'land', 'planeswalker'];
/** The kinds "choose ..." names: "a card type", "land or nonland", "artifact, creature, or land"; null for anything else. */
function kindsNamed(said: string): readonly string[] | null {
  if (said === 'a card type') return CARD_TYPES;
  if (said === 'a permanent type') return PERMANENT_TYPES;
  const words = said.split(/, or |, | or /);
  return words.length > 1 && (words.every((w) => CARD_TYPES.includes(w) || w === 'nonland') || said === 'odd or even') ? words : null;
}

export const PLAYED_WORDS: readonly [RegExp, string | ((...found: string[]) => string)][] = [
  [/\b(the total mana value of) those exiled cards\b/g, '$1 those cards'],
  // A spell is there only this turn: what it gains it has until it is gone.
  [/(?<=^(?:[^"\n]* — )?Whenever you cast an instant or sorcery spell, [^"]*)\b([Tt])hat spell gains ((?:deathtouch|lifelink)(?: and (?:deathtouch|lifelink))?)\./gm, (_all: string, t: string, k: string) => (t === 'T' ? 'It' : 'it') + ' gains ' + k + ' until end of turn.'],
  [/\b([Ww]henever you cast an instant or sorcery spell), if it targets one or more other permanents you control, create a token that's a copy of one of those permanents\./g, '$1 that targets one or more other permanents you control, copy one of those permanents it targets with a token.'],
  // +1/+1 for each of a list of abilities a creature has: each of them said by itself.
  [/\buntil end of turn, each other creature you control gets \+1\/\+1 if it has ([a-z ]+), \+1\/\+1 if it has ([a-z ]+), and so on for ([a-z, ]+)\./g, (_all: string, a: string, b: string, more: string) =>
    [a, b, ...more.split(/, and |, /)].map((k) => 'each other creature you control with ' + k + ' gets +1/+1 until end of turn.').join(' ').replace(/(?<=\. )e/g, 'E')],
  [/\bIt's a (Treasure|Clue|Food) artifact with "([^"]*?),?" and it loses all other card types\./g, (_all: string, kind: string, text: string) => 'It becomes a ' + kind + ' artifact with "' + text.replace(/\.?$/, '.') + '" and loses all other card types.'],

  [/\b([Pp]ut a card you own) (with an? \S+ counter on it) from exile into your hand\./g, '$1 in exile $2 into your hand.'],
  [/\bYou lose life equal to that card's mana value if (this creature|~) isn't saddled\. Otherwise, each opponent loses that much life\./g, "If $1 isn't saddled, you lose life equal to that card's mana value. Otherwise, each opponent loses life equal to that card's mana value."],
  // What several dice show together is the result spoken of.
  [/\b([Rr]oll (?:X|two|three|four|five) (?:d\d+|[a-z]+-sided dice))(\. (?:It|~) enters with a number of \S+ counters on it equal to|\. Put a number of \S+ counters on ~ equal to) the total of those results\./g, '$1 and total the results$2 the result.'],
  // No target: chosen as this is carried out (CR 608.2d).
  [/\b([Pp])ut a creature card from any graveyard onto the battlefield under your control\./g, (_all: string, p: string) => (p === 'P' ? 'C' : 'c') + 'hoose a creature card in a graveyard. Put it onto the battlefield under your control.'],
  // What stops a creature's damage speaks of that creature's controller: whoever controls the ability.
  [/\b(would deal combat damage to a player, prevent that damage\. )(?:This creature|~)'s controller and that player each draw half that many cards, rounded down/g, '$1You and that player each draw half that many cards, rounded down'],
  [/\b([Cc]opy all spells you control, then copy all other activated and triggered abilities you control)\. You may choose new targets for the copies\./g, '$1 with new targets as you choose.'],
  [/\b(At the beginning of that player's next end step, )(you draw a card) (if they didn't attack you that turn)\. Otherwise,/g, '$1$3, $2. Otherwise,'],
  [/\b([Ww]hen you spend this mana to cast a spell or activate an ability, copy that spell or ability)\. You may choose new targets for the copy\./g, '$1 and you may choose new targets for the copy.'],
  [/\b(This ability can't be copied) and (X can't be 0\.)/g, '$1. $2'],

  [/\b([Ww]henever you cast an? [a-z ]*?spell) or activate an ability, if that spell's mana cost or that ability's activation cost contains \{X\}, copy that spell or ability\b/g, '$1 with {X} in its mana cost and whenever you activate an ability with {X} in its activation cost, copy it'],
  // Who sacrifices chooses anyway (CR 701.21a).
  [/\b(sacrifices an? [a-z]+) of their choice (that dealt (?:combat )?damage to you this turn)\b/g, '$1 $2'],
  // An amount said of what was spoken of.
  [/\b([Ff]or each [^,.\n]*) with power greater than that (creature)'s base power, (put a number of [^ ]+ counters on that \2) equal to the difference\b/g, '$1 with power greater than its base power, $3 equal to its power minus its base power'],
  [/\b(enchanted player mills X cards, where X is the number of cards put into) their (graveyard from anywhere this turn)\b/g, "$1 enchanted player's $2"],
  // The player an Aura enchants, an opponent or not (CR 303.4b).
  [/\b([Ee])nchanted opponent\b/g, '$1nchanted player'],
  [/\b(attack enchanted player or a planeswalker they control or when) they attack\b/g, '$1 enchanted player attacks'],
  // A word the card's own reminder text says the meaning of.
  [/^Equip (worthy) ((?:\{[^}\n]+\})+) \(A creature is \1 if it's a (legendary)( non-[A-Z][a-z]+)? that's ([a-z]+) and\/or ([a-z]+)\.\)/gm, 'Equip $3$4 $5 or $6 creature $2'],
  // So many times one symbol.
  [/\b([Pp]ay) (two|three|four|five|six|seven|eight|nine|ten) (\{[WUBRGC]\})(?!\{)/g, (_all: string, pay: string, n: string, one: string) => pay + ' ' + one.repeat(['two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'].indexOf(n) + 2)],
  [/^(Madness)—Pay ((?:\{[^}\n]+\})+)\.?(?= *(?:\(|$))/gm, '$1 $2'],
  // Asked of those that enter, and so of them only (CR 603.2c).
  [/\b(Whenever one or more [^,.\n]*?) enter, if they entered or were cast from a graveyard,/g, '$1 that entered or were cast from a graveyard enter,'],
  [/\bIf the token isn't a creature\b/g, "If that token isn't a creature"],
  // (Who draws is who puts.)
  [new RegExp('(' + ME + ")('s owner draws a card), then that player may put", 'g'), '$1$2. $1\'s owner may put'],
  // Two sentences of one Aura: what it makes of the creature, and what is left of its abilities (CR 613.1f).
  [/^(Enchanted creature) is an? ([A-Z][a-z]+) with base power and toughness (\d+\/\d+)\. It has ([a-z ]+) and loses all other abilities\.(?= *(?:\(|$))/gm, '$1 is a $2 and has base power and toughness $3.\n$1 loses all abilities and has $4.'],
  [/\bwith mana value less than or equal to the amount of (\{E\}|life) paid this way\b/g, 'with mana value X or less, where X is the amount of $1 paid this way'],
  [/\b(If it's (?:an enchanted creature|a creature that's enchanted) or) enchantment creature\b/g, '$1 an enchantment creature'],
  // The same for a while: until when, said first.
  [/\b(Until your next turn), (target player [^.\n]*?)can't cast ([a-z ]*spells)\./g, (_all: string, until: string, who: string, what: string) => who.charAt(0).toUpperCase() + who.slice(1) + "can't cast " + what + ' ' + until.charAt(0).toLowerCase() + until.slice(1) + '.'],
  // One chooses, and it is done by them: two sentences.
  [/\b([Tt]arget opponent chooses an? [a-z ]*permanent they control) and returns it to its owner's hand\./g, "$1. Return it to its owner's hand."],
  [/\bIf the token is an? (Aura|creature|artifact|land)\b/g, (_all: string, what: string) => "If it's " + (/^[Aa]/.test(what) ? 'an ' : 'a ') + what],
  [/\bSpells?,? or ability with one or more targets\b/g, 'spell or ability with one or more targets'],
  [/\b(Each (?:opponent|player)) with no cards in hand (?=loses|gains|draws)/g, '$1 who has no cards in hand '],
  [new RegExp('\\bPut (' + COUNTER + '(?: and ' + COUNTER + ')?) on (that creature|it) and (' + COUNTER + '(?: and ' + COUNTER + ')?) on (~|this [A-Za-z]+)\\.', 'g'), 'Put $1 on $2. Put $3 on $4.'],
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
  [new RegExp('\\bFor each counter removed this way, (' + ME + ') gets \\+1/\\+0 until end of turn\\.', 'g'), '$1 gets +1/+0 until end of turn for each counter removed this way.'],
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
  [/\bthe number of coins that came up heads\b/g, 'the number of flips you won'],
  // Targets that differ, with the limit on each said first (together.ts).
  [/\bReturn from your graveyard to the battlefield any number of target ([a-z ]+ cards) that each have a different mana value X or less\./g, 'Return any number of target $1 with mana value X or less with different mana values from your graveyard to the battlefield.'],
  // Chosen in secret and shown in the next breath.
  [/(\bsecretly chooses? [^.\n]*)\. Then those (choices|numbers) are revealed\./g, '$1, then those $2 are revealed.'],
  [/(\bsecretly votes? [^.\n]*)\. Then those votes are revealed\./g, '$1, then those votes are revealed.'],
  // The spell chosen before, and what one player takes and then does with it.
  [/(\bChoose target spell\. [^\n]*)\bcounter the chosen spell\b/g, '$1counter that spell'],
  [/\bthat player gains control of ~, untaps it, and puts (an? [a-z+\-/0-9]+ counter) on it\. It gains\b/g, 'that player gains control of ~. Untap ~. Put $1 on ~. ~ gains'],
  [/\b(attacks a player and isn't blocked, )that player's life total becomes\b/g, "$1defending player's life total becomes"],
  [/\bFor each ([a-z ]*card) revealed this way, add (\{[WUBRGC]\}) and you gain (\d+) life\./g, 'Add $2 for each $1 revealed this way. You gain $3 life for each $1 revealed this way.'],
  // A counter put on or taken off: one of the two, chosen as it is done.
  [/\bPut (an? [a-z+\-/0-9]+ counter) on (target [^.,\n]+) or remove one from it\./g, (_all: string, counter: string, what: string) => 'Choose ' + what + '. Choose put or remove: | 1 | Put ' + counter + ' on that permanent. | 2 | Remove ' + counter + ' from that permanent.'],
  // Whoever is dealt the damage also gets the thing that deals it.
  [/^((?:[^\n:"]*: )?)([^\n"]*\b)to target (opponent|player)\. They gain control of (~|this [A-Za-z]+)\./gm, (_all: string, cost: string, before: string, who: string, me: string) => cost + 'Choose target ' + who + '. ' + before.replace(/^[a-z]/, (c) => c.toUpperCase()) + 'to that player. That player gains control of ' + me + '.'],
  // "Create three tapped 2/2 ... tokens and you gain 3 life. If ..., instead create X of those tokens and you gain X life."
  [/\b(Create) (?:a|an|one|two|three|four|five) ((?:tapped )?[^.\n"]*? tokens?) and you gain (\d+) life\. (If [^.,\n]*), instead create (X|five|six|seven) of those tokens and you gain/g, (all: string, _create: string, what: string, _n: string, when: string, n: string) => all.slice(0, all.indexOf(' If ', 1) + 1) + when + ', instead create ' + n + ' ' + what + ' and you gain'],
  // Cards destroyed this way, said of the cards.
  [/\b(Destroy [^.\n]*planeswalkers?[^.\n]*\.) Return each card put into a graveyard this way to the battlefield under your control\./g, '$1 Put each card put into a graveyard this way onto the battlefield under your control.'],
  // Two things said of two in one go.
  [new RegExp('\\bReturn (' + ME + ') and the exiled card to their owner\'s hand\\.', 'g'), "Return the exiled card to its owner's hand. Return $1 to its owner's hand."],
  // The face of a die with its outcome on a line of its own.
  [/\b(Roll a (?:(?:six|four|eight|ten|twelve|twenty)-sided die|d\d+)\.)((?:\n\d+(?:[-\u2013\u2014]\d+)? \u2014 [^\n]+)+)/g, (_all: string, roll: string, rows: string) => roll.replace(/(six|four|eight|ten|twelve|twenty)-sided die|~/, (w: string) => 'd' + (({ four: 4, eight: 8, ten: 10, twelve: 12, twenty: 20 } as Record<string, number>)[w.split('-')[0] as string] ?? 6)) + rows.replace(/\n(\d+(?:[-\u2013\u2014]\d+)?) \u2014 /g, '\n$1 | ')],
  // What kind is chosen as the protection is given (CR 608.2d).
  [/\b((?:[Aa]nother )?[Tt]arget creature(?: you control)?) gains protection from the card type of your choice until end of turn\./g, (_all: string, who: string) => 'Choose ' + who.charAt(0).toLowerCase() + who.slice(1) + '. Choose ' + rowsFor('', CARD_TYPES, '').replace(/ \| (\d+) \| /g, (_r, n: string) => ' | ' + n + ' | That creature gains protection from ' + kindsOf(CARD_TYPES[Number(n) - 1] as string) + ' until end of turn.')],
  [/\b(Target creature) loses ([a-z ]+) or ([a-z ]+) until end of turn\./g, 'Choose target creature. Choose $2 or $3: | 1 | That creature loses $2 until end of turn. | 2 | That creature loses $3 until end of turn.'],
  // "An X creature or Y creature": either.
  [/\bIf it's an enchanted creature or enchantment creature, it also gains\b/g, "If it's enchanted or an enchantment, it gains"],
  [/\bcreature that's attacking you or a planeswalker you control\b/g, 'creature attacking you or a planeswalker you control'],
  // Who mills also loses the rest.
  [/\bTarget (player|opponent) mills ([a-z]+) cards?, then exiles their graveyard\./g, "Target $1 mills $2 cards. Exile that player's graveyard."],
  [/\bto target player and that much damage to up to one target creature\b/g, 'to target player and to up to one target creature'],
  [/\bIf ((?:one or more )?[a-z+0-9/]+ counters) are moved this way\b/g, 'If $1 were moved this way'],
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
  [/\bUntil end of turn, double (target [a-z ]*creature(?: you control)?)'s (power and toughness|power|toughness)( (?:X|two|three|four) times)?\./g, (_all: string, who: string, what: string, often: string | undefined) => 'Double the ' + what + ' of ' + who + (often ?? '') + ' until end of turn.'],
  [/^(~|[A-Z][^.\n]*?) has ([a-z ]+) unless it's ((?:un)?tapped|attacking|blocking|attacking or blocking)\.$/gm, "$1 has $2 as long as it isn't $3."],
  // Two things it is given, one of them quoted: as if it were said in one go.
  [/\b(becomes an? \d+\/\d+ [A-Z][A-Za-z ]* (?:artifact )?creature) and gains ([a-z ]+(?:, [a-z ]+)*),? and (?=")/g, '$1 with $2 and '],
  [/\b(spell, it enters with [^.\n]*counters? on it) and gains /g, '$1 and it gains '],
  [/\b([Ss])acrifice each other (creature|artifact|enchantment|land|permanent) you control\b/g, '$1acrifice all other $2s you control'],
  [/\b(Destroy target creature\b[^.\n]*\. If )another creature died this turn\b/g, '$1a creature besides it died this turn'],
  [/\b(under that player's control at the beginning of )their (next (?:upkeep|end step|turn))\b/g, "$1that player's $2"],
  [/\b(prevent that damage and )that creature's owner shuffles it\b/g, '$1its owner shuffles it'],
  [/\bReturn to your hand all cards in your graveyard that you (cycled or discarded|discarded) this turn\b/g, 'Return all cards in your graveyard that you $1 this turn to your hand'],
  // CR 702.135a.
  [/\b(has|have|gains?) afterlife 1\b/g, '$1 "When this creature dies, create a 1/1 white and black Spirit creature token with flying"'],
  // CR 702.186b: what the infinity sign stands for.
  [/^\u221e \u2014 ([^\n"]+)$/gm, 'As long as ~ is harnessed, it has "$1"'],
  [/\bExile all opponents' graveyards\./g, "Exile each opponent's graveyard."],
  [/\b([Tt]arget [^.\n]*\. Its controller reveals cards from the top of their library until they reveal a [a-z ]*card that shares a card type with) that permanent\./g, '$1 it.'],
  [/\bdeals X damage to any other target and X damage to itself, where X is its power\./g, 'deals damage equal to its power to any other target and as much to itself.'],
  [/\b([Ss]urveil 1\.) If you put an? ([a-z, ]*?)card into your graveyard this way, put (?:that card|it) into your hand\./g, '$1 Put all $2cards milled this way into your hand.'],
  // Surveilled into the graveyard: put there from the top of the library, as by milling.
  [/\b([Ss]urveil (?:\d+|X)\.) If you put (an? [a-z, ]*?card) into your graveyard this way, (?![^.\n]*\b(?:that card|it)\b)/g, '$1 If $2 was milled this way, '],
  [/\bLands you control gain all basic land types until end of turn\./g, 'Lands you control become every basic land type in addition to their other types until end of turn.'],
  [/\b([Dd]ouble|[Tt]riple) (target [a-z ]*creature(?: you control)?)'s (power and toughness|power|toughness) until end of turn\./g, '$1 the $3 of $2 until end of turn.'],
  // "Exile all artifacts and all enchantments": one instruction about either kind (CR 608.2e: they go together).
  [/\b([Ee]xile|[Dd]estroy) all ([a-z]+)((?:, all [a-z]+)*),? and all ([a-z]+)\./g, (all: string, verb: string, a: string, mid: string, z: string) => {
    const kinds = [a, ...[...mid.matchAll(/all ([a-z]+)/g)].map((m) => m[1] as string), z];
    if (!kinds.every((k) => /^(?:artifact|creature|enchantment|land|planeswalker|battle)s$/.test(k))) return all;
    return verb + ' all ' + (kinds.length === 2 ? kinds.join(' and ') : kinds.slice(0, -1).join(', ') + ', and ' + z) + '.';
  }],
  // X stands for the same power in the sentence after (CR 107.3m would have it once for the whole ability).
  [/\b(Sacrifice a creature\. When you do, [^.\n]+?) deals X damage to ([^.\n]*), where X is that creature's power\. If the sacrificed creature was (an? [A-Z][a-z]+), draw X cards\./g, "$1 deals damage equal to that creature's power to $2. If $3 was sacrificed this way, draw cards equal to the sacrificed creature's power."],
  // "Twice {X}" is {X}{X} (CR 107.3).
  [/\bpays twice \{X\}/g, 'pays {X}{X}'],
  [/\bExile up to twice X target\b/g, 'Exile up to X plus X target'],
  // The counter said after the move it comes with (CR 614.1a).
  [/\b(would die, )(?:exile it instead|instead exile it) (?:with|and put) (an? [a-z]+ counter) on it\./g, '$1instead exile it with $2 on it.'],
  // One thing chosen, and "each" of it: what an overloaded spell says of them all (CR 702.96).
  [/\bChoose ((?:target|each) [a-z ]+ you control)\. For each [a-z]+ chosen this way, create a token that's a copy of it\./g, "Create a token that's a copy of $1."],
  [/\b(sacrifices an? [a-z]+ or [a-z]+) they control (with the (?:greatest|least) (?:power|toughness|mana value) among )/g, '$1 $2'],
  [/\bAdd ((?:\{[WUBRGC]\})+), ((?:(?:\{[WUBRGC]\})+, )+)and ((?:\{[WUBRGC]\})+)\./g, (_all: string, a: string, mid: string, z: string) => 'Add ' + a + mid.replace(/, /g, '') + z + '.'],
  // How long said before the "may" and not after what is done.
  [/\b(Until (end of turn)|Until (your next turn)), you may have (~|this [a-z]+) become (an? [^.\n]*?), where X is the result\./g, (_all: string, _u: string, eot: string | undefined, next: string | undefined, me: string, what: string) => 'You may have ' + me + ' become ' + what + ' until ' + (eot ?? next ?? '') + ', where X is the result.'],
  [/\b(Exile target [^.\n]*\.) If it wasn't (an? [A-Z][a-z]+), (create a token that's a copy of it)\b/g, "$1 If it isn't $2, $3"],
  // Both cards to one end or both to the other: one of two instructions (CR 700.2 has no part in it, but the choice is the same).
  [/, then put (two|three) cards from your hand both on top of your library or both on the bottom of your library\./g, ', then choose one —\n• Put $1 cards from your hand on top of your library in any order.\n• Put $1 cards from your hand on the bottom of your library in any order.'],
  [/\bYou may choose a creature\. (~ deals \d+ damage to each) creature not chosen this way\./g, 'Choose up to one creature. $1 other creature.'],
  // For as long as it says: a planeswalker that is a creature as well (CR 205.1b).
  [/(~ is a \d+\/\d+ [A-Z][A-Za-z ]* creature) with ([a-z ]+) that's still a planeswalker\./g, '$1 in addition to its other types and has $2.'],
  // Each result on its own, or so many at once: the same.
  [/\bFor each (even|odd) result, put (an?|two|three) ([^ ]+) counters? on that creature\./g, 'Put $2 $3 counters on that creature for each $1 result.'],
  [/\bEach opponent sacrifices a ([a-z]+) of their choice for each ([a-z]+) vote and discards a card for each ([a-z]+) vote\./g, 'Each opponent sacrifices X $1s of their choice, where X is the number of $2 votes. Each opponent discards X cards, where X is the number of $3 votes.'],
  [/\b([Ee])nchanted (creature|permanent)'s owner shuffles it into their library\./g, (_all: string, e: string, what: string) => (e === 'E' ? 'S' : 's') + "huffle enchanted " + what + " into its owner's library."],
  [/\b(becomes an? [A-Z][A-Za-z ]+ with base power and toughness \d+\/\d+ and) (?=(?:flying|lifelink|trample|haste|menace|vigilance|deathtouch|reach)\.)/g, '$1 has '],
  // What a token just created has, said after it.
  [/\b(Create an? [^."\n]* token named [^."\n]+)\. It has ((?:[a-z ]+, )*"[^"\n]+"[^."\n]*)\./g, '$1 with $2.'],
  // The other side of a coin flip (CR 705.2).
  [/\b(If you win the flip, [^."]*\. )Otherwise, /g, '$1If you lose the flip, '],
  [/\b([Tt]arget creature) that's (blocking|attacking) /g, '$1 $2 '],
  // Said after "onto the battlefield under your control": what it is from then on.
  [/(onto the battlefield under your control\. )It's (an? [^."]* with base power and toughness )/g, '$1It becomes $2'],
  // Of the one target: what was chosen.
  [/\b(Choose target [^."]*\. )For each (?:creature|permanent|artifact) chosen this way, create a token that's a copy of it\b/g, "$1Create a token that's a copy of it"],
  // The cost taps it: it is untapped (CR 602.1b).
  [/\b(Activate only if enchanted creature is [a-z]+) and untapped and (only once each turn)\b/g, '$1 and $2'],
  [/\b([Tt]arget player|[Tt]hat player) adds (one mana of any (?:one )?color) they choose\b/g, '$1 adds $2'],
  // As it last was on the battlefield (CR 608.2h).
  [/(\bfor each (\S+) counter on (?:~|this \w+)\. )If it had (\w+ or more) \2 counters on it, /g, '$1If ~ has $3 $2 counters on it, '],
  [/\b(All damage that would be dealt) this turn (to you and permanents you control) (is dealt to )the chosen permanent instead\b/g, '$1 $2 this turn $3that permanent instead'],
  [/(\bSacrifice )one or more ((?:artifact|creature|land|permanent)s: [^"]*\.)(?= \(|$|\n)/gm, "$1X $2 X can't be 0."],
  // The same permission, given by the cards themselves (CR 611.2c).
  [/\beach (\w+) card in your graveyard gains "You may play (?:~|this card) from your graveyard\."/g, 'you may play $1 lands and cast $1 spells from your graveyard.'],
  [/(\. )Then (target opponent faces a villainous choice)\b/g, (_m: string, a: string, b: string) => a + b.charAt(0).toUpperCase() + b.slice(1)],
  // What an effect of an ability works out is worked out as it resolves (CR 608.2h).
  [/\b(costs \{X\} less to cast, where X is [^."]*?) as this ability resolves\b/g, '$1'],
  [/^(\w+(?: \w+)?), hexproof from activated and triggered abilities$/gm, "$1\n~ can't be the target of abilities your opponents control."],
  [/\bWhen you search your library this way, /g, 'When you do, '],
  [/\b(If you do, return it) from your graveyard (to the battlefield)\b/g, '$1 $2'],
  [/\b(target opponent exiles [^,."]* they control, then) they exile\b/g, '$1 exiles'],
  [/\b(return )(?:~|him|her|them)( to the battlefield transformed under )(?:~'s|~|his|her|their)( owner's control)/g, '$1it$2its$3'],
  [/\b(\d),(\d{3})\b/g, '$1$2'],
  [/\b(creature)(?: that's| that is)( attacking that player)\b/g, '$1$2'],
  [/\bchoose (up to one target [^.\n]+?)\. Its owner puts it on their choice\b/gi, 'the owner of $1 puts it on their choice'],
  [/('s equip) abilities cost( \{\d+\} less to activate)/g, '$1 ability costs$2'],
  [/\b(targets only a single artifact or creature [^.\n]*?\ba copy of that )artifact or creature\b/g, '$1permanent'],
  [/\bwhenever an opponent is dealt combat damage by one or more ([^.,\n]*?),/gi, 'whenever one or more $1 deal combat damage to an opponent,'],
  [/\beach opponent chooses (an? [^.,\n]*? they control) and exiles it\b/g, 'each opponent exiles $1'],
  [/\bthe other chosen player also loses\b/g, 'the other chosen player loses'],
  [/\b(At the beginning of )each of (enchanted player's postcombat main phase)s\b/g, '$1$2'],
  [/\b(you may cast )cards (exiled with (?:~|this \w+))(?=\.)/g, '$1spells from among cards $2'],
];
