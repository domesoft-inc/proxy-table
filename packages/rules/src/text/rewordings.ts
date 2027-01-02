// Words of a line that no grammar takes as they stand, written the way one does, before the line is read.
// Most entries are for the wording of one or two cards. Unlike sameWords.ts, which is asked only about a card
// that did not read, these are applied to every line, so each says what it is for and why the grammar needs it:
// without it the line stays unread, or "it" and "that card" are taken for something else.
// A wording that a grammar rule comes to read by itself leaves this list.
type Rewording = readonly [RegExp, string | ((...found: string[]) => string)];

/** The text with each of these said the other way, in the order of the list. */
export const reworded = (text: string, list: readonly Rewording[]): string => list.reduce((t, [from, to]) => (typeof to === 'string' ? t.replace(from, to) : t.replace(from, to)), text);

/** What mobilize stands for (CR 702.181a), for an X that is worked out as the trigger resolves. The grammar reads the keyword with an X too by now, but as another ability than this one. */
export const mobilizeX = (who: string, x: string): string => 'Whenever ' + who + ' attacks, create X 1/1 red Warrior creature tokens that are tapped and attacking, where X is ' + x + '. Sacrifice them at the beginning of the next end step.';

/** Of a whole line, before anything of it is read (compile.ts compilePiece). */
export const LINE_WORDS: readonly Rewording[] = [
  // "... where X is Y. It's still a land.": no rule takes that sentence after the one that says what X is; "in addition to its other types" says the same where the X can reach it (CR 205.1b).
  [/(becomes an? X\/X [^.]*?) until end of turn(, where X is [^.]+)\. It's still a land\./i, '$1 in addition to its other card types until end of turn$2.'],
  [/until end of turn, (~ becomes an? X\/X [^.]*?)(, where X is [^.]+)\. It's still a land\./i, '$1 in addition to its other card types until end of turn$2.'],
  // "A card from it with mana value 3 or less": a description ends before "from it", so what follows has no place.
  [/\b((?:non[a-z]+,? )*card) from it (with mana value \d+ or (?:less|greater))/gi, '$1 $2 from it'],
  // "Choose up to one target creature, then airbend all other creatures.": a target chosen only to be left out is no instruction the grammar has.
  [/\bchoose up to one target creature, then airbend all other creatures\./i, 'Airbend all creatures other than up to one target creature.'],
  // "If that spell is a Lesson, put an additional counter on that land": the land is known only inside the earthbend, so it is the same earthbend with one more counter.
  [/\bearthbend (\d+)\. If that spell is (an? \w+), put an additional \+1\/\+1 counter on that land\./i, (_all, n = '', kind = '') => 'if that spell is ' + kind + ', earthbend ' + (Number(n) + 1) + '. Otherwise, earthbend ' + n + '.'],
  // "Your opponents are dealt combat damage, if any of it was dealt by a Warrior": an event told from the damaged side has no dealers to ask about; it is once, when Warriors deal it.
  [/^Whenever your opponents are dealt combat damage, if any of that damage was dealt by an? ([A-Z][a-z]+),/, 'Whenever one or more $1s deal combat damage to one or more of your opponents,'],
  // "..., if this card is in your graveyard, you may return it to ...": a bare "return it" is read as a move from wherever it is; here it is only from there, which is also where the ability works (CR 113.6b, 603.4).
  [/^((?:When|Whenever|At) [^."]+), if (?:~|this card) is in your graveyard, (you may )?return it to (?=the battlefield|your hand)/, (_all, when = '', may?: string) => when + ', ' + (may ?? '') + 'return ~ from your graveyard to '],
  // "Exile a card from your graveyard. You may play the exiled card this turn.": "the exiled card" is read as one linked to ~; here it is the card the sentence before exiled (CR 608.2c).
  [/\b(exile (?:a|target|the top) [^."]*\. you may (?:play|cast) )the exiled card\b/i, '$1that card'],
  // The same with the rest put away between the two sentences.
  [/\b(you may exile an? [^."]* from among them\. put the rest [^."]*\. (?:until end of turn, )?you may (?:play|cast) )the exiled card\b/i, '$1that card'],
  // "Draw cards equal to the sacrificed creature's toughness, then discard cards equal to its power": "its" would be what the event or the target is, not what was sacrificed.
  [/(\bthe sacrificed creature's (?:power|toughness|mana value), then [a-z ]+ equal to )its (?=power|toughness|mana value)/i, "$1the sacrificed creature's "],
  // "Return target nonland permanent card .... If ..., you may return that nonland permanent card ...": "that" is read with one noun, never with the target's whole description again.
  [/(\btarget ([a-z -]+ card) from your graveyard[^.]*\. If [^.]*\breturn that )\2\b/, '$1card'],
  // "Has menace and mobilize X, where X is its power": written out like "Mobilize X" on a line of its own (mobilizeX).
  [/\b(Equipped creature has menace) and mobilize X, where X is its power\./i, '$1 and "' + mobilizeX('this creature', "this creature's power") + '"'],
  // "For each opponent, choose up to one target creature that player controls. ~ deals X damage to each of those creatures.": read as they stand the creatures are aimed at first and "it" is dealt the damage, not each opponent's target.
  [/\bFor each opponent, choose up to one target creature that player controls\. (.+?) deals X damage to each of those creatures\. You create\b/i, 'For each opponent, $1 deals X damage to up to one target creature that player controls. Create'],
  // "Where X is that Saga's mana value": "that Saga" is the one the event is about, which an amount knows only as "its".
  [/^(?=[^]*final chapter ability of a Saga)([^]*?)\bthat Saga's mana value\b/i, '$1its mana value'],
  // "Sacrifice this artifact: It deals 20 damage": "it" right after a cost is nobody the grammar knows; with nothing else spoken of it is what was sacrificed.
  [/(\bsacrifice ~[^:"]*: )it deals\b/i, '$1~ deals'],
  // "Its controller may pay 1 life. If they do, they draw a card": "they" is no player the grammar can name after an offer to that controller.
  [/(its controller may pay [^.]*\. If they do, )they draw\b/i, '$1its controller draws'],
];

/** Of one ability, each time one is read (compile.ts readAbility). Here the line keeps its printed words for what is said of it. */
export const ABILITY_WORDS: readonly Rewording[] = [
  // Two copy wordings whose second sentence changes what the first does: each is written as one sentence, which grammar/copies.ts reads.
  [/(^|[.:] )Destroy (target [^.]+)\. If that creature dies this way, its controller creates two tokens that are copies of that creature, except their power is half that creature's power and their toughness is half that creature's toughness\. Round up each time\./, '$1Destroy $2, then its controller creates two half-sized copies of it.'],
  [/(a token that's a copy of target [^.]+)\. If that token is an? (\w+), instead create two tokens that are copies of it\./, '$1, or two such tokens if it is a $2.'],
  // "..., choose an artifact or land that player controls. Destroy the chosen permanents.": in a sentence of its own the second would not hang on the "if" before the choice.
  [/(\bfor each (?:opponent|player), (?:you )?choose an? [^.]+)\. (Destroy|Exile|Tap) the chosen (?:permanents|creatures)\./, (_all, picks = '', verb = '') => picks + ', then ' + verb.toLowerCase() + ' them.'],
  // "Choose up to four target cards .... Return them to the battlefield": the same targets, returned in one sentence and not only aimed at first.
  [/^Choose ((?:up to \w+ )?target [^.]+)\. Return them (to [^.]+)\.$/, 'Return $1 $2.'],
  // "If there are three or more bore counters on it, remove those counters and ...": a removal has to say its kind of counter (CR 608.2c).
  [/\bif (?:there are|(?:it|~) has) (\w+) or more (\S+) counters on (it|~), (you may )?remove (?:those counters|them all|all of them|them|all those counters)(?: from (?:it|~))?(?= and |, |\.)/i,
    (_all, n = '', kind = '', on = '', may?: string) => 'if ' + on + ' has ' + n + ' or more ' + kind + ' counters on it, ' + (may ?? '') + 'remove all ' + kind + ' counters from ' + on],
  // "Each opponent may have you draw a card' For each opponent who doesn't, ...": a slip of the key beside the full stop.
  [/(\bmay (?:have|pay) [^.'"]*?)' (?=For each (?:opponent|player) who)/, '$1. '],
  // Two people on one card, "Whenever ~ enters or attack": normalize.ts mends only the verb right after the name.
  [/^(when(?:ever)? ~ (?:enters|attacks|blocks|dies) or) (attack|block|die)(?=,)/i, '$1 $2s'],
  // "Whenever a creature you control attacks, ... the creature that attacked ...": "that creature" is how the grammar calls it.
  [/(?<=^whenever an? [^,]*\battacks,.*)\bthe creature that attacked\b/gi, 'that creature'],
];
