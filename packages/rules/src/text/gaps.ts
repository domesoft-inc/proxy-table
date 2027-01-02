// What the ability IR (ir.ts) cannot yet express, or the text reader cannot yet reach. Each entry:
// what is missing, an invented example of the wording, how many of the group's abilities that are
// not yet automatic use it (measured after Stage 6 on 1,587 abilities of 665 homemade cards, by a
// pattern over the unread text, so a count is a close estimate and one ability can be in two
// families), and what the compiler does with it today. Until a gap is closed the ability compiles
// as partial (the unread clause becomes a step the players carry out) or as unread, never as a
// guess. About 35 more unread lines are flavour text typed into the rules box or lines that speak
// of the card by a nickname: those are for the override file.
//
// Read only as far as this:
// - "Tap X untapped tokens: Add X mana" is activated with priority only, not in the middle of a payment
//   (CR 605.3a, mana.ts).
// - Class levels up to level 3.
// Still by hand beside the entries below: a color chosen by an activated ability that then gives
// something of that color, exert with "If you do", a number of counters an effect removes from among
// several permanents, casting a card "revealed this way", and "destroyed this way" after damage to
// several creatures.

export interface IrGap {
  id: string;
  what: string;
  /** Invented wording that shows the gap. */
  example: string;
  /** Abilities in the survey that use it (approximate). */
  survey: number;
  /** What the compiler produces meanwhile. */
  compiledAs: string;
  /** The example is an instant's or sorcery's text. */
  spell?: true;
}

export const IR_GAPS: readonly IrGap[] = [
  {
    id: 'conditions-not-read',
    what: 'Conditions the grammar has no words for: about what was just made ("if you don\'t already control one"), about owners ("you own more creatures than ..."), about a phase ("during your main phase") and "If you can\'t" / "If they don\'t" after anything but a plain instruction or a counter-unless-pays (CR 608.2c).',
    example: "When ~ enters, create a Treasure token if you don't already control one.",
    survey: 4,
    compiledAs: 'partial: the clause, or the condition alone, is a manual step',
  },
  {
    id: 'text-shape',
    what: 'Shapes of text that are not split: a mode list under a header the reader does not know ("Choose one that hasn\'t been chosen —"), a line on a permanent that goes on from an ability that is itself unread, and three or more abilities in one sentence.',
    example: "Choose one that hasn't been chosen —\nDraw a card.\nYou gain 2 life.",
    survey: 3,
    compiledAs: 'unread: the header and each line stay as they are written',
    spell: true,
  },
  {
    id: 'group-payments',
    what: 'A choice each of several players makes that is no payment of mana and no plain yes or no: "each opponent may pay any amount of life", and "If no one does" after a choice that is no payment (CR 118.12, 101.4). Read: "each player may discard a card" with "each player who discarded a card this way" or "each opponent who doesn\'t" (StepIR eachDoes), "each opponent may pay {2}" with "If no one does" / "If a player does" (one payment decides) or "For each opponent who doesn\'t" (each decides, StepIR pay each), "each opponent may have you draw a card", "unless all players pay a combined cost of {5}" (pay together) and "pay {X}, where X is ..." (pay x).',
    example: 'When ~ enters, each opponent may discard a card. If no one does, draw a card.',
    survey: 6,
    compiledAs: 'partial: the payment is a manual step',
  },
  {
    id: 'conditional-replacement',
    what: 'A replacement whose "unless" is an action or a choice, not a state of the game: "~ enters tapped unless you pay 2 life", "unless you reveal a card" (CR 614.1c). ReplacementIR.unless is a condition.',
    example: '~ enters tapped unless you reveal a Forest card from your hand.',
    survey: 15,
    compiledAs: 'partial: entersTapped is kept out and the whole line is a manual replacement',
  },
  {
    id: 'trigger-limit',
    what: 'A trigger on the Nth event of a turn other than a spell cast, a card drawn or a loss of life ("becomes the target of a spell for the second time each turn", CR 603.2h), and "the second time this ability resolves" without "this turn". The nth spell, card and loss of life, "triggers only twice each turn" and "for each opponent ... only once each turn" are read.',
    example: 'Whenever ~ becomes the target of a spell for the second time each turn, draw a card.',
    survey: 4,
    compiledAs: 'unread',
  },
  {
    id: 'library-look',
    spell: true,
    what: 'A look that is one side of an "or" written without "choose one" (neither half is read: nothing asks which), cards of two kinds or a number of the player\'s choosing taken from among cards looked at and then divided again, a look at the cards of each of several players, and a kind of card compared with an exiled one ("shares a card type with the exiled card"). Read: dig and impulse (a fixed number from the top of your own library), a look at or reveal of the top cards of a library or of a hand, yours or another player\'s, with "put them back in any order" (StepIR look), and revealing cards until one of a kind turns up (revealUntil).',
    example: "Look at the top five cards of your library and put them back in any order; or look at the top five cards of target opponent's library and put them back in any order.",
    survey: 2,
    compiledAs: 'unread, or partial when other clauses are read',
  },
  {
    id: 'one-shot-rules',
    spell: true,
    what: 'Rule changes about players made by a resolving effect, beyond the ones StepIR playerRule reads ("players can\'t gain life this turn", "you may play an additional land this turn", "spells you cast this turn cost {1} less", a "can\'t cast" for a while): rules about untapping, about steps, about what a player may do with a kind of permanent. StepIR rule covers objects (can\'t block, can\'t be blocked, doesn\'t untap).',
    example: "Players can't untap more than one land during their next untap step.",
    survey: 12,
    compiledAs: 'unread or partial: manual step',
  },
  {
    id: 'copy',
    spell: true,
    what: 'Copies still without a reading: several permanents that become copies at once, a copy with a stated new target ("the copy targets that opponent", CR 707.10e), and exceptions that are not plain ("except it\'s a Food artifact and loses all creature types"). (Read and carried out: copying a spell, or a target activated or triggered ability, with or without new targets, storm, cascade, a copy another player may make, token copies with the exceptions "isn\'t legendary", "is a 1/1", "is a Spirit in addition to its other types", "is an artifact" (that card type alone), "has haste": grammar/copies.ts, copies.ts, effects/copies.ts; one permanent that "becomes a copy of" one object, until end of turn or for good, with those exceptions and "its name is ~": grammar/becomeCopy.ts, effects/becomeCopy.ts.)',
    example: 'Copy target instant or sorcery spell. The copy targets that opponent.',
    survey: 14,
    compiledAs: 'unread or partial',
  },
  {
    id: 'keyword-actions',
    what: 'Keyword actions with no step: explore, connive, populate, adapt and similar (CR 701). Transform has a step.',
    example: 'Whenever ~ attacks, explore.',
    survey: 7,
    compiledAs: 'partial: manual step',
  },
  {
    id: 'other-cr-keywords',
    what: 'CR keyword abilities not in KeywordId: absorb, poisonous and others (CR 702). (Carried out: ascend (blessing.ts), cipher (effects/cipher.ts), ripple (copyKeywords.ts), storm, cascade, gravestorm and demonstrate (copyKeywords.ts), encore (effects/encore.ts), evoke, embalm, eternalize, job select and echo (keywordAbilities.ts), crew and suspend (keywordCrewSuspend.ts), station and what stands beside a station symbol (keywordAbilities.ts, compile.ts), escape, spectacle and overload (castWays.ts; only a text that also reads with "each" for "target"), convoke, improvise and delve (convoke.ts), squad and replicate (kicker.ts), escalate (casting.ts), devour (keywordEnters.ts), dredge (replaceTasks.ts), harmonize (castWays.ts), foretell (foretell.ts), plot (plot.ts), madness (zones.ts, keywordAbilities.ts), entwine (compile.ts, casting.ts), disturb, prowl, surge, freerunning and emerge (castWays.ts), level up with its level symbols (keywordAbilities.ts, compile.ts), umbra armor (destruction.ts), prototype (prototype.ts), mutate (mutate.ts, merged.ts), saddle (keywordCrewSuspend.ts), miracle (miracle.ts; not one that another card gives), forecast (sameWords.ts), haunt (effects/haunt.ts), tribute (tribute.ts), suspend with X, outlast, scavenge, boast, champion and craft (sameWords.ts; not materials that share something), jump-start (castWays.ts), splice (splice.ts), casualty and conspire (kicker.ts, copyKeywords.ts), bolster (grammar/keywordsMore.ts), suspect (suspect.ts), day and night (dayNight.ts), speed (speed.ts), For Mirrodin!, blitz (dash.ts), impending, flanking, dethrone, annihilator, afflict, bushido, battle cry, training, decayed, ingest, provoke and backup (keywordAbilities.ts), myriad (effects/myriad.ts), mobilize, hideaway (effects/hideaway.ts), riot, melee, rampage, renown, vanishing and kicker with one or several costs, and the keyword actions connive, detain, monstrosity, adapt, populate and discover: keywordAbilities.ts, keywordEnters.ts, kicker.ts, grammar/keywordsMore.ts. Not read: "target creature connives" for a creature that may be another player\'s, "it was kicked".)',
    example: 'Poisonous 1',
    survey: 27,
    compiledAs: 'unread, with why naming the keyword',
  },
  {
    id: 'other-trigger-events',
    what: 'Trigger events still without a reading: an event on its first, second or Nth time in a turn ("loses life for the first time each turn"; read of cards of a kind put into your graveyard), a creature "activating" an ability, "enters from your hand" (a creature that is cast enters from the stack: the author says which is meant), and a list of events whose effect speaks of "it", "that creature" or "they", or that ends in "during your turn". (Read: sacrifices, discards, counters put on and removed, cards exiled, leaving a graveyard or put into one from a library, life lost, abilities activated, lands played, spells and lands played from exile, "enters from exile", attacks counted or told from the defending side, noncombat damage, "X or Y" lists of events, an activation of no mana ability, and "When ... this turn" inside an effect: grammar/triggerEvents.ts.)',
    example: 'Whenever a creature you control activates an ability, put a +1/+1 counter on ~.',
    survey: 4,
    compiledAs: 'partial: the first event is the trigger and the words after it are a manual step; unread when no event reads',
  },
  {
    id: 'named-cards',
    what: 'Another card spoken of by name where the reader will not say which objects are meant: a name that is no card of the same pool (the pool is the cards one player sent), a name of one word standing alone, and a bare name as what a static ability changes ("..., and Brass Warden gets +1/+1": every permanent of that name, or only yours, is a question for the group). A pool card after "named", as the subject of a trigger and in "if you control (both) X (and Y)" is read (grammar/named.ts, CompileOptions.names), and so is "create Brass Lantern", a token card of the pool made by its name alone (grammar/token.ts).',
    example: 'As long as you control a creature named Brass Warden, ~ gets +1/+1 and Brass Warden gets +1/+1.',
    survey: 5,
    compiledAs: 'unread',
  },
  {
    id: 'chosen-object-ref',
    what: 'An object chosen without targeting that a later ability speaks of ("when the chosen creature dies"): a choice an ability ends on is read only when another ability of the same card speaks of "the chosen creature" or "the chosen permanent" (it is then kept on the permanent, linked.ts, CR 607.2d); otherwise nothing would use it. Read: sacrifices chosen by a player (playerSacrifices), a player choosing among their own permanents, "choose an opponent" / "choose a player" (choosePlayer), a card of a kind you put from your own hand onto the battlefield, and an object of any player chosen as the effect resolves and used at once ("choose a creature an opponent controls. Destroy it.", "tap up to two creatures", "exile up to two cards from a graveyard": chooses with any / upTo).',
    example: 'When ~ enters, choose a creature an opponent controls.',
    survey: 6,
    compiledAs: 'partial: manual step',
  },
  {
    id: 'additional-cost-choices',
    spell: true,
    what: 'Additional and alternative costs with a choice in them that is not between two or three costs ("pay {1}{R} and/or {1}{G} any number of times", CR 601.2b). A fixed cost, one of two or three, half the lands, one revealed or beheld, and what is given up one by one to pay less are read.',
    example: 'As an additional cost to cast ~, you may pay {1}{R} and/or {1}{G} any number of times.',
    survey: 14,
    compiledAs: 'unread: none of it is read, so a cost is never mistaken for an effect',
  },
  {
    id: 'prevent-damage',
    spell: true,
    what: 'Prevention of a part of the damage or with damage dealt back for what it prevented: "prevent half that damage", "if damage is prevented this way, ~ deals that much damage to ..." (CR 615.5, 615.7). Read: the next time, or all turn, for "a red source of your choice" (CR 609.7a, 615.8), "prevent all (combat) damage that would be dealt this turn" (to or by something), a static "prevent all damage that would be dealt to ~" and the ones that take a counter off or give life for it (grammar/damageInstead.ts), and shields that are used up, "prevent the next N damage that would be dealt to you / to any target / to you and/or permanents you control this turn" with "When damage is prevented this way, ..." or "You gain life equal to the damage prevented this way" (shields.ts).',
    example: 'The next time a source of your choice would deal damage to you this turn, prevent half that damage, rounded down.',
    survey: 8,
    compiledAs: 'partial or unread',
  },
  {
    id: 'mana-that-lasts',
    what: 'Mana that stays for good as steps and turns end (CR 106.4). Mana kept until end of turn is read (AddMana keep).',
    example: "{T}: Add {R}. You don't lose this mana as steps and phases end.",
    survey: 1,
    compiledAs: 'partial (the addMana step is read, the rest manual)',
  },
  {
    id: 'enchant-player',
    what: '"Hexproof from"/"protection from everything": the keyword filter is an ObjectFilter and cannot name all things. ("Enchant player" and "enchant opponent" are read: grammar/designations.ts. "Enchanted player" in a static ability is read where a rule says what that player cannot do, settleDesignations.ts, and in "creatures enchanted player controls", grammar/filterMore.ts.)',
    example: "Enchant player\nEnchanted player has protection from everything.",
    survey: 7,
    compiledAs: 'unread',
  },
  {
    id: 'random-and-choice',
    spell: true,
    what: 'Random results the reader has no words for: a roll with something added or subtracted, several dice at once, rerolls, a permanent other than a creature, or a card outside a hand and your graveyard, picked at random, a target "chosen at random". One die (also with a results table), coins flipped several times, "discard a card at random", "choose one at random —", a number or a listed token chosen on resolution and "your choice of" keywords or keyword counters are read (grammar/chance.ts).',
    example: 'Target opponent chosen at random loses 2 life.',
    survey: 11,
    compiledAs: 'partial or unread',
  },
  {
    id: 'becomes-and-loses',
    what: 'A "becomes" the reader will not decide: a new card type with the old ones lost and no creature type said ("becomes an artifact and loses all other card types"), a colour said with "in addition to its other types" (as well as its colours, or instead of them?), quoted abilities it has while it is something else, "becomes a copy", a type of the player\'s choice (CR 205.1a-b, 105.3, 707). Read (grammar/become.ts, StepIR become): "becomes a 3/3 Golem artifact creature until end of turn", "becomes a 2/2 red Clown creature. It\'s still a land", "loses all abilities and becomes a green Elk creature with base power and toughness 3/3", "loses indestructible", base power and toughness set, power and toughness switched, and the same as static abilities ("Other creatures have base power and toughness 1/1").',
    example: '{2}: ~ becomes an artifact and loses all other card types until end of turn.',
    survey: 3,
    compiledAs: 'partial or unread',
  },
  {
    id: 'durations-to-a-later-step',
    what: 'Effects that last until, or happen at, a moment the reader has no words for: an untap step ("until its controller\'s next untap step", "at the beginning of your next untap step": nobody has priority then, CR 502.4), "until the end of the next turn" whoever takes it, and "their next end step" where it is not plain who is meant. (Read: until the end of your next turn, until your next end step or upkeep, and a step of the turn of the controller of a permanent just exiled, or of "that player": later.ts, grammar/laterTimes.ts.)',
    example: "Target creature gets +2/+2 until its controller's next untap step.",
    survey: 5,
    compiledAs: 'partial or unread',
    spell: true,
  },
  {
    id: 'cost-changes',
    what: 'Cost changes that make mana abilities cost more too ("activated abilities of white enchantments cost {3} more to activate", CR 601.2f, 602.2b; those that are not mana abilities, and less, are RuleModIR abilitiesLess), with a condition about another player written after them, or that count what the engine does not count as a cost is worked out. A change for a kind of spell, for the spell itself (also "if you control a ..." and "if it targets a ..."), for spells that target something or come from the graveyard, for the first spell each turn and one that counts permanents, counters, targets or spells cast is read (RuleModIR costChange per, nth, self).',
    example: 'Activated abilities of white enchantments cost {3} more to activate.',
    survey: 14,
    compiledAs: 'unread',
  },
  {
    id: 'extra-turns-and-phases',
    what: 'What is said about one extra turn beyond a single instruction for its end step ("during that turn, you can\'t cast spells"), extra steps other than upkeep and end steps (CR 500.9), an extra phase "after your next combat phase", a turn skipped by a static ability, and controlling another player\'s turn. Read: "take an extra turn after this one" (also with "at the beginning of that turn\'s end step, ..."), "after this phase, there is an additional combat phase [followed by an additional main phase]", "end the turn", "end the combat phase", "skips their next turn / draw step / untap step / upkeep / combat phase", static "skip your draw step", and "remove ... from combat" (CR 500.7, 500.8, 500.11, 614.10, 725).',
    example: "Take an extra turn after this one. During that turn, you can't cast spells.",
    survey: 4,
    compiledAs: 'unread',
    spell: true,
  },
  {
    id: 'designations',
    what: 'Designations a player has other than the monarch, the city\'s blessing, the initiative and a completed dungeon, which are read (grammar/designations.ts; CR 726, 702.131, 727, 309). Of day and night (CR 732, read): "it can\'t become night", "it stops being day or night".',
    example: 'It can\'t become night.',
    survey: 11,
    compiledAs: 'partial: manual step',
  },
  {
    id: 'exile-until-leaves',
    what: 'What is left of exile "until ~ leaves the battlefield" and of what is "exiled with" a permanent (CR 610.3, 607.2a). Read (linked.ts): the exile with that duration, "the exiled card" and "cards exiled with ~" in another ability of the same permanent, a count of them in a static ability, a card put back from among them. Not read: a mass exile that would take the source itself, the duration on an instant or sorcery, and "exiled with" on a card none of whose read abilities exiles.',
    example: 'When ~ enters, exile all creatures until ~ leaves the battlefield.',
    survey: 9,
    compiledAs: 'partial: manual step',
  },
  {
    id: 'as-enters-choices',
    what: 'Choices made as a permanent enters other than those text/enterChoice.ts reads (a colour, one or more creature types, a card name, a player, an opponent, anchor words whose every word labels a line): a number, two land types, a word, a choice that also says how it enters ("choose an opponent; it enters under their control"), and a mention of the choice in a condition, a cost or a replacement effect (CR 614.12, 607.2d).',
    example: 'As ~ enters, choose two basic land types.',
    survey: 7,
    compiledAs: 'unread',
  },
  {
    id: 'activation-timing',
    what: 'Activation and cast limits about a moment inside a step, or with a condition that has no words here: "only after attackers are declared" (CR 602.5b, 601.3). (Read: sorcery speed, once or N times a turn, your turn, combat, named steps, a read condition, also one about what happened this turn, several joined by "and only", and who may activate: grammar/activateOnly.ts.)',
    example: '{1}: ~ gains flying until end of turn. Activate only after attackers are declared.',
    survey: 2,
    compiledAs: 'partial: the limit is a manual step',
  },
  {
    id: 'cast-permissions',
    what: 'Permissions to cast that castWays.ts does not keep (CR 601.3): cards exiled with a permanent when nothing read on the card exiles them, and a card another player owns outside the wordings of linked.ts. "You may play cards exiled with ~" is read when another ability of the card exiles them. "For as long as it remains exiled" and mana of any type for the cards the same effect exiled, flash for others, the top of the library, a graveyard and effects that name their cards are read and enforced.',
    example: 'You may play cards exiled with ~.',
    survey: 5,
    compiledAs: 'unread',
  },
];
