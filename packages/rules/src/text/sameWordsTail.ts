// More texts that say what the reader knows in other words (sameWords.ts says when they are used), of wordings one to five cards print.
type Pair = readonly [RegExp, string | ((...found: string[]) => string)];

/** Lists of a gift and its own condition: "has A as long as ..., B as long as ..., and C as long as ...", each on a line of its own (CR 611.3a). */
function eachOfList(line: string, who: string, list: string): string {
  const parts = list.split(/,? and (?=(?:has |gets |"|[a-z ]+ (?:as long as|if) you control))|, (?=(?:has |gets |"|[a-z ]+ (?:as long as|if) you control))/);
  if (parts.length < 3 || !parts.every((p) => /^(?:(?:has|gets) )?[^,]+ (?:as long as|if) you control an? [A-Z][a-z]+$/.test(p))) return line;
  return parts.map((p) => who + ' ' + (/^(?:has|gets) /.test(p) ? '' : 'has ') + p.replace(/ if (?=you control)/, ' as long as ') + '.').join('\n');
}

export const SAME_TAIL: readonly Pair[] = [
  // Nothing but creatures deals combat damage (CR 510.1), and it is all dealt at once (CR 510.2).
  [/\b([Ww]hen)(?:ever)? one or more (?:of your )?opponents are dealt combat damage\b/g, '$1ever one or more creatures deal combat damage to one or more of your opponents'],
  [/^(~|This creature|Equipped creature|[A-Z][a-z]+) ((?:has|gets) [^\n.]* (?:as long as|if) you control [^\n.]*, [^\n.]* (?:as long as|if) you control [^\n.]*)\.$/gm, eachOfList],
  // "Creatures you control gain protection from white if you control a Plains, from blue if you control an Island, ..." (CR 702.16g).
  [/\b(?:Until end of turn, )creatures you control gain (protection from [a-z]+ if you control an? [A-Z][a-z]+(?:,(?: and)? from [a-z]+ if you control an? [A-Z][a-z]+)+)\./g, (_all: string, list: string) =>
    list.split(/,(?: and)? /).map((p) => { const m = /from ([a-z]+) if (you control an? [A-Z][a-z]+)$/.exec(p) as RegExpExecArray; return 'If ' + m[2] + ', creatures you control gain protection from ' + m[1] + ' until end of turn.'; }).join(' ')],
  // What lands become, its color said by itself (CR 205.1b, 105.3).
  [/^(All [A-Z][a-z]+|[A-Z][a-z]+ you control) are (\d+\/\d+) (white|blue|black|red|green) ((?:[A-Z][a-z]+ )?)creatures that are still lands\./gm, '$1 are $2 $4creatures that are still lands.\n$1 are $3.'],
  [/^Each creature you control is the chosen type in addition to its other types\./gm, 'Creatures you control are the chosen type in addition to their other types.'],
  [/\b([Ss]acrifice all ([a-z]+)s you control), then create that many ([^.\n"]*? tokens?)\./g, (_all: string, sac: string, kind: string, token: string) => sac + '. Create a ' + token.replace(/ tokens$/, ' token') + ' for each ' + kind + ' sacrificed this way.'],
  // One player's two creatures, one of which that player gives up (grammar/tailSpells.ts).
  [/\b(two target creatures) controlled by the same opponent\./g, '$1 an opponent controls with the same controller.'],
  // In a game without teams your team is you (CR 102.4).
  [/\b(target creatures) your team controls\b/g, '$1 you control'],
  // What the target has, asked of it once it is chosen (CR 608.2h).
  [/^You gain life equal to (target creature)'s power\./gm, 'You gain life equal to the power of $1.'],
  [/^(~|This spell) deals damage to target spell's controller equal to that spell's mana value\./gm, "Choose target spell. ~ deals damage to that spell's controller equal to that spell's mana value."],
  // Conditions said after what hangs on them, and the card told by its name again.
  [/^(?:Hellbent — )?Skip your (\w+) step if ([^.\n]+)\./gm, 'As long as $2, skip your $1 step.'],
  [/^(As long as [^.\n]+, you may) play the top card of your library\./gm, '$1 play lands and cast spells from the top of your library.'],
  [/^You may have (~|this creature) assign (?:~|this creature)'s combat damage as though (?:~|this creature) weren't blocked\./gim, "You may have $1 assign its combat damage as though it weren't blocked."],
  [/^(As long as [^.\n]+), prevent all combat damage it would deal and it has (\w+)\./gm, '$1, prevent all combat damage that would be dealt by ~.\n$1, ~ has $2.'],
  [/\b(equal to) the total number of ([a-z ]+ cards) you own in exile and in your graveyard\./g, '$1 the number of $2 in your graveyard plus the number of $2 you own in exile.'],
  [/\b([Tt])he next creature card you play this turn can be played as though it had flash\./g, '$1he next creature spell you cast this turn can be cast as though it had flash.'],
  [/^(If [^.\n]+?), rather than pay (?:~|this spell)'s mana cost, (you may [^.\n]+)\./gm, "$1, $2 rather than pay ~'s mana cost."],
  [/\bIf a (permanent|creature) dealt damage by (?:~|this spell) would die this turn, exile it instead\./g, 'If a $1 dealt damage this way would die this turn, exile it instead.'],
  [/^Attacking creatures become blocked\./gm, 'Each attacking creature becomes blocked.'],
  [/\b(, then discard a card\. )If you discarded a (nonland|land|creature) card, /g, '$1If a $2 card was discarded this way, '],
  [/^Until end of turn, whenever (target creature) deals damage, ([^.\n]+)\./gm, 'Choose $1. Whenever that creature deals damage this turn, $2.'],
  // What returns with a counter if something is so: the condition first, and the card returned one way or the other (CR 614.12).
  [/^Return (target creature card) from your graveyard to the battlefield\. If ([^.\n]+), that creature enters with (an|two|three) additional (\S+) (counters?) on it\./gm, 'Choose $1 in your graveyard. If $2, return that card to the battlefield with $3 $4 $5 on it. Otherwise, return that card to the battlefield.'],
  [/^Put (target creature card) from (a graveyard) onto the battlefield under your control\.(\s+)Spell mastery — If ([^.\n]+), that creature enters with (an|two|three) additional (\S+) (counters?) on it\./gm, 'Choose $1 in $2. If $4, put that card onto the battlefield under your control with $5 $6 $7 on it. Otherwise, put that card onto the battlefield under your control.'],
  [/ with an (?=\+1\/\+1 counter on it\. Otherwise,)/g, ' with a '],
  // Each basic land type by itself (CR 702.14).
  [/^(?:Domain — )?For each basic land type among lands you control, (~|this creature) has landwalk of that type\./gim, (_all: string, who: string) => ['Plains', 'Island', 'Swamp', 'Mountain', 'Forest'].map((x) => who + ' has ' + x.toLowerCase() + 'walk as long as you control ' + (x === 'Island' ? 'an ' : 'a ') + x + '.').join('\n')],
  [/^(~|This creature) is all colors\. This ability doesn't affect its color identity\./gm, '$1 is all colors.'],
  [/^(Soulshift \d+), s(oulshift \d+)(?= \(|$)/gm, '$1\nS$2'],
  [/^(~|This creature) has (power and toughness) each equal to /gm, "$1's $2 are each equal to "],
  [/^Spells you control that target /gm, 'Spells you cast that target '],
  [/^(As long as your life total is greater than your starting life total, [^.\n]+\.) (~|[A-Z][a-z]+) gets an additional /gm, '$1\n~ gets '],
  // A card named as it entered (CR 201.4).
  [/^Spells with the chosen name can't be cast\./gm, "Players can't cast spells with the chosen name."],
  [/^Spells your opponents cast with the chosen name cost /gm, 'Spells with the chosen name your opponents cast cost '],
  [/^Spells with the chosen name enchanted player casts cost /gm, 'Spells enchanted player casts with the chosen name cost '],
  // What an Aura does, one thing after the other: each line stands by itself (CR 604.1, 611.3a).
  [/^(Enchanted (creature|permanent)) can't attack, block, or crew Vehicles\. Its activated /gm, "$1 can't attack, block, or crew Vehicles.\n$1's activated "],
  [/^Enchanted (?:Wall|Mountain|Equipment|enchantment) (?=is |can |gets |has )/gm, 'Enchanted permanent '],
  [/^You control enchanted (?:Equipment|enchantment)\./gm, 'You control enchanted permanent.'],
  [/^(Enchanted (?:creature|permanent)) can't attack, block, or (crew Vehicles|transform)\./gm, "$1 can't attack or block.\n$1 can't $2."],
  [/^(Enchanted (?:creature|permanent)) can't attack, block, or (crew Vehicles|transform), and its /gm, "$1 can't $2.\n$1 can't attack or block, and its "],
  [/^E(nchanted (?:creature|permanent)) can't block if it's ([^.\n]+)\./gm, "As long as e$1 is $2, e$1 can't block."],
  [/^E(nchanted (?:creature|permanent|land|artifact)) (doesn't untap during its controller's untap step) if it has ([^.\n]+)\./gm, 'As long as e$1 has $3, e$1 $2.'],
  [/^(As long as (enchanted (?:creature|permanent|land|artifact)) [^.,\n]+), it's /gm, '$1, $2 is '],
  [/^(As long as (enchanted (?:creature|permanent|land|artifact)) [^.,\n]+), it ([^.\n]+?) and all creatures able to block it do so\.$/gm, '$1, $2 $3.\n$1, all creatures able to block $2 do so.'],
  [/^(As long as (enchanted (?:creature|permanent|land|artifact)) [^.,\n]+), it /gm, '$1, $2 '],
  [/^(Enchanted creature) ([^.\n]+?), and all creatures able to block it do so\.$/gm, '$1 $2.\nAll creatures able to block enchanted creature do so.'],
  [/^(Enchanted creature) has (base power and toughness \d+\/\d+), has defender, and loses all other abilities\.$/gm, '$1 loses all abilities and has $2 and has defender.'],
  [/^(Enchanted creature) has (base power and toughness \d+\/\d+), has defender, loses all other abilities, and is (an? [^.\n]+)\.$/gm, '$1 loses all abilities and has $2 and has defender.\n$1 is $3.'],
  [/^(Enchanted creature) is (an? \w+) with (base power and toughness \d+\/\d+)\. It has defender and loses all other abilities\.$/gm, '$1 loses all abilities and has $3 and has defender.\n$1 is $2.'],
  [/^(Enchanted (?:creature|permanent)) is legendary, (gets [^.,\n]+), and (has [^.\n]+)\.$/gm, '$1 is legendary.\n$1 $2 and $3.'],
  [/^(Enchanted (?:creature|permanent|land)) ((?:(?! as long as | if | unless | where | until )[^."\n])+?),? and (can't (?:be enchanted by other Auras|become untapped|have counters put on it|block [a-z ]+))\.$/gm, '$1 $2.\n$1 $3.'],
  [/^(Enchanted (?:land|permanent) is an? [^.\n]+ creature) that's still a land\./gm, "$1. It's still a land."],
  [/^Enchanted creature (gets [^ .\n]+|has [a-z ]+?) as long as it's ((?:blocking|attacking)[^.\n]* and [^.\n]+)\.$/gm, 'As long as enchanted creature is $2, enchanted creature $1.'],
  [/^Enchanted creature (gets [^ .\n]+) as long as it's (an? [^.\n]+)\. Otherwise, it (?!gets)([^.\n]+)\.$/gm, "As long as enchanted creature is $2, enchanted creature $1.\nAs long as enchanted creature isn't $2, enchanted creature $3."],
  // Players kept from casting, and sentences that say two things (CR 601.3, 604.1).
  [/^([A-Z][a-z]* spells with (?:mana value \d+ or (?:greater|less)|\{X\} in their mana costs)) can't be cast\./gm, (_all: string, what: string) => "Players can't cast " + what.charAt(0).toLowerCase() + what.slice(1) + '.'],
  [/^Instant, sorcery, and (\w+) spells you control can't be countered\./gm, "Instant and sorcery spells you control can't be countered.\n$1 spells you control can't be countered."],
  [/^((?:[A-Z][\w' ]+ — )?)All lands have ("[^"\n]+") and lose all other abilities\./gm, '$1All lands lose all abilities and have $2.'],
  [/^([A-Z][a-z]+ your opponents control) can't block, and they can't attack you or planeswalkers you control\./gm, "$1 can't block.\n$1 can't attack you or planeswalkers you control."],
  [/^As long as you control enchanted creature, it ([^.\n]+)\. Otherwise, it ([^.\n]+)\./gm, "As long as enchanted creature is a creature you control, enchanted creature $1.\nAs long as enchanted creature isn't a creature you control, enchanted creature $2."],
  [/^(Creatures you control) also get ([^.\n]+)\.$/gm, '$1 get $2.'],
  // Whose cards they are, said of the cards.
  [/\b([Tt]arget (?:player|opponent)) exiles all ((?:[a-z]+ )?cards(?: with flashback)?) from their graveyard\./g, (_all: string, who: string, what: string) => 'Exile all ' + what + ' from ' + who.toLowerCase() + "'s graveyard."],
  [/\b([Tt]arget player) untaps all ((?:basic )?[a-z]+) they control\./g, (_all: string, who: string, what: string) => 'Untap all ' + what + ' ' + who.toLowerCase() + ' controls.'],
  // What is chosen, with its quality last ("a creature of their choice with flying", CR 701.21a).
  [/\b(sacrifices a creature) of their choice (with (?:flying|mana value \d+ or less|power \d+ or less))(?=\.)/g, '$1 $2'],
  [/\b(sacrifice)(s?) a land of their choice for each (card in your hand)\./g, '$1$2 X lands, where X is the number of cards in your hand.'],
  [/^(This spell|~) costs (\{\d+\}) less to cast during your end step\./gm, "$1 costs $2 less to cast if it's your end step."],
  // The number said first, and the sum of several numbers (CR 107.1b).
  [/\bSacrifice any number of lands, then add that much \{C\}\./g, 'Sacrifice any number of lands. Add {C} for each land sacrificed this way.'],
  [/^(~|This spell) deals damage to target creature equal to the number of (.+?) that creature's controller controls\./gm, '$1 deals damage to target creature equal to the number of $2 its controller controls.'],
  // An escape "instead" (CR 702.138c).
  [/^(~|This creature|[A-Z][a-z]+) enters with (\w+) \+1\/\+1 counters on it\. It escapes with (\w+) \+1\/\+1 counters on it instead\./gm, '$1 enters with $2 +1/+1 counters on it unless it escaped.\n~ escapes with $3 +1/+1 counters on it.'],
  [/\bReturn target exiled card with flashback you own to your hand\./g, 'Return target card with flashback you own from exile to your hand.'],
  [/\bTarget creature (gets [+-]\d+\/[+-]\d+) and gains your choice of ([a-z ]+ or [a-z ]+) until end of turn\./g, 'Target creature $1 until end of turn. It gains your choice of $2 until end of turn.'],
  [/\bAttacking creatures you control get (\+\d\/\+\d) until end of turn for each other attacking creature\./g, 'Attacking creatures you control get +X/+0 until end of turn, where X is the number of attacking creatures minus 1.'],
  [/\bReturn a creature card from your graveyard to the battlefield, then return another creature card from your graveyard to your hand\./g, 'Return a creature card from your graveyard to the battlefield. Return a creature card from your graveyard to your hand.'],
  [/\bCount the number of cards in your library\. Your life total becomes that number\./g, 'Your life total becomes equal to the number of cards in your library.'],
  [/\bReturn all artifacts target player owns to their hand\./g, "Return all artifacts target player owns to their owner's hand."],
  [/\bEach opponent who has (three) or more poison counters loses (\d+) life\./g, 'Each opponent with $1 or more poison counters loses $2 life.'],
  [/\bReturn (one or two|up to \w+) target creature cards each with (mana value \d+ or less) from\b/g, 'Return $1 target creature cards with $2 from'],
  [/^Creature spells can't be cast\./gm, "Players can't cast creature spells."],
  [/^Equipment named (Sword of ~), and (Helm of ~) have /gm, 'Equipment named $1 and Equipment named $2 have '],
  [/^If (target (?:player|opponent)) has ((?:exactly )?\d+ life|more cards in hand than you), /gm, 'Choose $1. If that player has $2, '],
];
