// More of what spells and the effect part of abilities say in other words than the reader knows (sameWords.ts says when these are used), of wordings one to four cards print.
type Pair = readonly [RegExp, string | ((...found: string[]) => string)];

const big = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

export const SAME_EFFECTS: readonly Pair[] = [
  // --- who does it, and how often ---
  [/\b([Ss]acrifice [Tt]arget [a-z]+ by its controller), then that player ([^.\n]*)\./g, '$1. Its controller $2.'],
  [/\b[Tt]hat player investigates for (each nontoken creature exiled this way)\./g, 'For $1, its controller investigates.'],
  [/\bReveal the top card of target opponent's library\. If it's an? (\w+), /g, 'Target opponent reveals the top card of their library. If it\'s a $1 card, '],
  [/\b([Tt]arget (?:player|opponent) loses \d+ life), then reveals a card at random from their hand\./g, '$1. That player reveals a card at random from their hand.'],
  [/\b(Target opponent) may choose to put those cards into your hand\./g, '$1 may have you put those cards into your hand.'],
  [/\b(?:If any player pays ([^,.\n]+)|[Tt]hen if any player pays ([^,.\n]+)), ([^.\n]*)\./g, (_all: string, a: string | undefined, b: string | undefined, does: string) => 'Any player may pay ' + (a ?? b) + '. If anyone does, ' + does + '.'],
  [/(^|: )Unless an opponent pays ([^,.\n]+), ([^.\n]*)\./gm, (_all: string, at: string, cost: string, does: string) => at + 'Any opponent may pay ' + cost + '. If no one does, ' + does + '.'],
  // --- of hands, graveyards and libraries ---
  [/\bgreatest power among creature cards put into your graveyard this way\b/g, 'greatest power among creature cards milled this way'],
  [/, then fateseal (1|2)\./g, (_all: string, n: string) => '. Choose an opponent. Look at the top ' + (n === '1' ? 'card' : 'two cards') + " of that player's library, then put any number of them on the bottom of that player's library and the rest on top in any order."],
  [/\bPut all exiled cards you own with (\w+) counters on them into your hand\./g, 'Put each card you own in exile with a $1 counter on it into your hand.'],
  [/\b(Choose target permanent an opponent controls\. Search that player's library for a card with the same name) and put it\b/g, '$1 as that permanent and put it'],
  [/\b(Search target opponent's library for an? [^.\n]*? card)\. You may cast that card without paying its mana cost\. Then that player shuffles\./g, '$1 and exile it. Then that player shuffles. You may cast that card without paying its mana cost.'],
  // (So many targets are chosen as it is cast, and the number is that of then, CR 601.2c.)
  [/\b(Return up to X target cards from your graveyard to your hand, where X is the number of [^.\n]*?) as you cast (?:this spell|~)\./g, '$1.'],
  [/\b(Return (?:~|this card) from (?:your graveyard|exile) to the battlefield [^.\n]*?\bcounter on )(?:him|her|them)\b/g, '$1it'],
  [/\breturn (?:her|him) to the battlefield under (?:her|his) owner's control with (an? [^ ]+ counter) on (?:her|him)\. (?:She|He) loses\b/g, "return it to the battlefield under its owner's control with $1 on it. It loses"],
  [/(^|: )Exile (~|this artifact) and all cards from all graveyards\./gm, '$1Exile $2. Exile all graveyards.'],
  [/\b([Ee]xcept )(?:his|her) name is\b/g, '$1its name is'],
  [/\bChoose up to (two|three) creatures, then destroy the rest\./g, 'Choose up to $1 creatures. Destroy all other creatures.'],
  [/\bcounter target spell if it has the same mana value as the discarded card\./gi, "Counter target spell with mana value equal to the discarded card's mana value."],
  [/\bUntil end of turn, target creature can't be blocked by (creatures with power 2 or less) and\/or ([A-Z][a-z]+)s\./g, "Target creature can't be blocked this turn by $1. It can't be blocked by $2s this turn."],
  [/\bUntil end of turn, target creature has base power (\d+) or base toughness (\d+)\./g, 'Choose one —\n• Until end of turn, target creature has base power $1.\n• Until end of turn, target creature has base toughness $2.'],
  [/\b([Tt]arget player) sacrifices a permanent(?: of their choice)? for each (\w+ counter on (?:~|this Equipment|this artifact))\./g, (_all: string, who: string, per: string) => who + ' sacrifices X permanents, where X is the number of ' + per.replace(' counter ', ' counters ') + '.'],
  [/\b(Target (?:opponent|player)) sacrifices a creature(?: of their choice)?\. If they can't, they lose (\d+) life and you draw a card\. Then repeat this process for an (\w+) and a (\w+)\./g, (_all: string, who: string, n: string, a: string, b: string) => {
    const or = ". If they can't, that player loses " + n + ' life and you draw a card.';
    return who + ' sacrifices a creature' + or + ' That player sacrifices an ' + a + or + ' That player sacrifices a ' + b + or;
  }],
  [/\bFor each creature, its controller sacrifices it unless they pay X life\./g, "For each creature, its controller may pay X life. If they don't, sacrifice it by its controller."],
  [/\btarget permanent you neither own nor control\b/g, "target permanent you don't control but don't own"],
  [/\b([Ee]ach player chooses) ((?:an? [a-z]+, )+and an? [a-z]+) (from among the nonland permanents they control), then sacrifices the rest\./g, '$1 $3 $2, then sacrifices the rest.'],
  [/\b(may search their library for a basic land card) and put it (onto the battlefield(?: tapped)?)\. Then each player who searched their library this way shuffles\./g, '$1, put it $2, then shuffle.'],
  [/\bThe creature (gets -1\/-1 until end of turn for each \{E\} paid this way)\./g, 'That creature $1.'],
  // --- what something has or is ---
  [/~'s loyalty\b(?! (?:abilit|counter))/g, 'the number of loyalty counters on ~'],
  [/\bthat creature gets an additional (\+\d+\/\+\d+ and gains)\b/g, 'that creature gets $1'],
  [/\bIf it's an? (\w+) creature or (\w+) creature, instead ([^.\n]*)\./g, "If it's a $1 creature or a $2 creature, $3 instead."],
  [/\b(target [^.\n]*?creature) that's blocking it\b/g, '$1 blocking it'],
  [/\bwhenever target creature you control deals combat damage to a creature, destroy the damaged creature\./gi, 'target creature you control gains "Whenever this creature deals combat damage to a creature, destroy that creature."'],
  // --- a kicked spell's larger number ---
  [/\b(Prevent the next )(\w+)( damage that would be dealt to any target this turn)\. If this spell was kicked, prevent the next (\w+) damage that would be dealt to that permanent or player this turn instead\./g, 'If this spell was kicked, prevent the next $4$3. Otherwise, prevent the next $2$3.'],
  [/\b([Ww]henever that creature deals combat damage this turn), (if this spell was kicked), you gain life equal to that damage\./g, (_all: string, when: string, kicked: string) => big(kicked) + ', ' + when.charAt(0).toLowerCase() + when.slice(1) + ', you gain that much life.'],
  [/\b(You (?:may )?choose an? [^.\n]*? from it\. )You gain life equal to that (?:creature )?card's toughness, then that player discards that card\./g, "$1That player discards that card. You gain life equal to that card's toughness."],
  [/\bYou may choose (an? [^.\n]*? from it)\. If you do, that player exiles that card\./g, 'You may exile $1.'],
  [/\breveals their hand, then you choose a card other than a basic land card from it\. /g, 'reveals their hand. You choose a nonbasic card from it. '],
  [/\b(You choose an? [^.\n]*? from it\. Search that player's graveyard, hand, and library for [^.\n]*? with the same name as )the chosen card\b/g, '$1that card'],
  [/\bYou may choose (an? [^.\n]*? card) in your graveyard\. If you do, return it to the battlefield with an additional \+1\/\+1 counter on it\./g, 'You may return $1 from your graveyard to the battlefield with a +1/+1 counter on it.'],
  [/\b([Cc]hoose an? (?:card|creature|permanent)) at random that (attacked this turn|was exiled with ~)\./g, (_all: string, what: string, that: string) => what + (that.startsWith('was') ? ' exiled with ~' : ' that ' + that) + ' at random.'],
  [/\b[Pp]ut all cards exiled this way into their owners' hands\./g, "Return the exiled cards to their owners' hands."],
  [/\b((?:Put|put|Return|return) target [^.\n]*? card from an opponent's graveyard [^.\n]*?), then exile that player's graveyard\./g, "$1, then exile its owner's graveyard."],
  // --- instead, and if ---
  [/(^|: )If (an opponent has more cards in hand than you), ([^.\n]*)\. If (an opponent has at least \w+ more cards in hand than you), ([^.\n]*?) instead\./gm, '$1If $4, $5. Otherwise, if $2, $3.'],
  [/\b([A-Z][^.\n]*?) instead if you control artifacts named ([A-Z][^.,\n]*?) and ([A-Z][^.,\n]*?)\./g, (_all: string, does: string, a: string, b: string) => 'If you control an artifact named ' + a + ' and you control an artifact named ' + b + ', ' + does.charAt(0).toLowerCase() + does.slice(1) + ' instead.'],
  [/\b[Dd]estroy (it|that creature) at the beginning of the next end step if it didn't attack this turn\./g, "At the beginning of the next end step, if $1 didn't attack this turn, destroy it."],
  [/\bThat permanent's controller or that player (creates|draws|loses|gains)\b/g, "That player or that permanent's controller $1"],
  // --- as many as were ---
  [/\breturn an? (\w+ card|card) from your graveyard to your hand for each card (revealed|discarded) this way\./gi, (all: string, card: string, did: string) => all.charAt(0) + 'eturn a number of ' + card + 's from your graveyard to your hand equal to the number of cards ' + did + ' this way.'],
  [/\b[Ff]or each counter removed, ([^.\n]*? until end of turn)\./g, (_all: string, does: string) => big(does) + ' for each counter removed this way.'],
  [/\b[Ii]f (?:that player|they) discards? an? (\w+ card) this way, /g, 'If a $1 was discarded this way, '],
  [/\bReveal a number of cards from the top of your library equal to ([^.\n]*?)\. Put one into your hand and /g, 'Reveal the top X cards of your library, where X is $1. Put one of them into your hand and '],
  // --- which of them ---
  [/(~|This [a-z]+) deals (\d+|X) damage to each of those creatures with (flying|reach|trample)\./g, 'For each of those creatures, if it has $3, $1 deals $2 damage to it.'],
  [/\bDestroy any of them that are ([A-Z][a-z]+)s\./g, "For each of those creatures, if it's a $1, destroy it."],
  [/\bPut each (creature) card milled this way onto the battlefield\./g, 'Put all $1 cards milled this way onto the battlefield.'],
  [/\b([Tt]ap any number of untapped ([A-Z][a-z]+) creatures you control\. If you do, [^.\n]*? on each of those) \2s\./g, '$1 creatures.'],
  [/\bReveal the top three cards of your library and put one of them into your hand\. (You gain life equal to that card's mana value\.) Put all other cards revealed this way into your graveyard\./g, 'Reveal the top three cards of your library. Put one of them into your hand and the rest into your graveyard. $1'],
  [/\b(target basic land cards) from a player's graveyard on top of their library in any order\. That player draws /g, "$1 from a single graveyard on top of their owner's library in any order. Its owner draws "],
  [/\b([Ss]earch your library for) a land card of each basic land type\b/g, '$1 a Plains card, an Island card, a Swamp card, a Mountain card, and a Forest card'],
  [/\bseven or more lands and\/or ([A-Z][a-z]+)\b/g, 'seven or more permanents that are lands or $1'],
  [/\bThis creature and each other creature with the same name as it get /g, 'Creatures named ~ get '],
  [/~ and each other creature with the same name as it get /g, 'Creatures named ~ get '],
  // --- when, and if ---
  [/(^|: )Whenever (target creature) deals damage this turn, /gm, '$1Choose $2. Whenever that creature deals damage this turn, '],
  [/\bFlip a coin at the beginning of the next end step\. If you lose the flip, ([^.\n]*)\./g, 'At the beginning of the next end step, flip a coin. If you lose the flip, $1.'],
  [/\b([Ww]hen you next cast an instant or sorcery spell this turn, copy that spell) an additional time\./g, '$1.'],
  [/\bReturn ~ to the battlefield under its owner's control when that token dies\./g, "When that token dies, return ~ to the battlefield under its owner's control."],
  [/\b(instead destroy all creatures), (then create [^.\n]*)\. Creatures destroyed this way can't be regenerated\./g, (_all: string, all: string, then: string) => all + ". They can't be regenerated. " + big(then.slice(5)) + '.'],
  [/(\{[TQ]\}[^:\n]*: )(Destroy all \w+s) of the color of your choice\./g, '$1Choose a color. $2 of the chosen color.'],
  [/\bYou can't activate this ability during combat\./g, 'Activate only outside combat.'],
];
