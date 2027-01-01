// What the ability IR (ir.ts) cannot yet express, or the text reader cannot yet reach. Each entry:
// what is missing, an invented example of the wording, how many of the group's abilities that are
// not yet automatic use it (measured after Stage 6 on 1,587 abilities of 665 homemade cards, by a
// pattern over the unread text, so a count is a close estimate and one ability can be in two
// families), and what the compiler does with it today. Until a gap is closed the ability compiles
// as partial (the unread clause becomes a step the players carry out) or as unread, never as a
// guess. About 35 more unread lines are flavour text typed into the rules box or lines that speak
// of the card by a nickname: those are for the override file.
//
// Also closed, with the second deck batch: sizes and counts worked out from the game, devotion, regeneration,
// removal by name, "X target" and X from a cost that is not mana, mentor, evolve, fabricate, landwalk, support,
// a token attacking each opponent, one target of each player's, other tokens instead of the ones that
// would be created, and token copies with another size. A size defined by the card itself (CR 604.3) is
// still applied on the battlefield only.
// Also closed, with the third deck batch: cards put onto the battlefield or into a hand from among those
// just milled, a search for one card of each of two land types, a sacrifice of any number, "put there
// from the battlefield this turn", "When you cycle ~", counters a card escapes with, a choice of two
// tokens, amass, "base power or toughness", "it was attacking" and attacking with your commander; a
// copy of each of several tokens, halved copies, a death replaced by exile and a token, tokens doubled
// for a turn; casting from your graveyard and a cheaper spell while a condition holds. Still by hand in
// these families: cost changes on a condition about another player, costs of abilities that fall by a
// count, casting another card from a graveyard by permission for a turn and a sacrifice of any number as a cost to cast.
// Also closed, with the fourth deck batch: phasing, multikicker, "can't be blocked except by N or more creatures",
// a win or loss by a state trigger; amounts by what is attached, by all counters, by the colours, power or cost of
// the spell just cast, halves of X; proliferate and support X times; "It has ..." and "They gain ..." after a token or
// counters; "if it was an artifact" after a return or an exile, "when you discard ... this way", "when you next cast ...
// this turn"; costs by what a spell targets and by the zone it is cast from; "when the tenth counter is put on ~"; cards
// put onto the battlefield from among those looked at. 
// Also closed, with the sixth deck batch: choosing again what a creature attacks (CR 508.7), the Ring (CR 701.54), a
// villainous choice (CR 701.55), incubate and its double-faced token (CR 701.53); casting once each turn from a
// graveyard at an added cost; "while ..." in a trigger's event, a spell "with one or more targets", a creature type
// shared with "it", what enters "this way" with more counters, one of the top cards to each of three places, two
// different sacrifices in one cost, an offer to a targeted opponent; counters as it enters by a total of the battlefield,
// a token that says its own size, "attacking one of your opponents", "can block only creatures with flying", a discard
// unless another card is discarded, equip abilities given to Equipment; cards exiled or revealed until one of a kind and
// what is done with it and with the rest over several sentences (grammar/aside.ts), cards and targets under a limit on
// their total (grammar/together.ts), split second, tiered, "X can't be greater than"; exert as a creature attacks and as a cost (not "if you
// do"), counters removed from among your permanents as a cost, life totals exchanged with each other or a toughness, what
// was sacrificed told to a "When you do", land cards put into your graveyard for the first time each turn, any amount
// of mana paid inside an effect, mana not lost as steps end, excess damage dealt to the controller instead, behold as an
// instruction (not as a cost), "put those counters on", any number of counters moved, a creature watched for the combat;
// "attacks and isn't blocked", exile until an opponent becomes the monarch, goaded while ~ is controlled, a duration or a
// count said before the instructions, counters of any kind removed (not a number spread over several permanents), a
// creature's first time tapped in a turn, "enter untapped", mana for costs with {X} or for spells from your graveyard.
// Closed in Stage 4: payments inside an effect, enters tapped unless a condition, activation
// conditions and limits, trigger limits, looking at the top cards, playing exiled cards, one-shot
// rule changes on objects, the attached creature as a trigger's subject, two types at once in a
// filter, token copies, transform, sacrifices chosen by a player, "can't be countered", fixed
// additional costs, and several trigger events. Closed in Stage 6: "where X is" and counted
// amounts, conditions inside effects, what happened this turn, modes with costs, invented keyword
// actions, Sagas, mana kept for a turn, proliferate, coin flips, prevention for a turn, and the
// Nth spell of a turn. Closed with the text-shape and condition work: modes without bullets on
// instants and sorceries, numbered and dashless labels, continuation lines, two abilities in one
// sentence, "you may choose both" on a condition (modal.maxIf), conditions about other players
// (forPlayer), about what the source is attached to, and about the instruction before ("If you
// can't", "If they don't", "If that target is ...").
// Also closed, with the coverage roadmap's trigger wordings (the counts below were
// not measured again): "a spell or ability an opponent controls targets a permanent you control",
// "becomes the target of a spell or ability an opponent controls", "blocks a creature" and "becomes
// blocked by a creature" with "that creature" the other one, "attacks or blocks alone", "untaps",
// "you mill a creature card ...", "a creature dealt combat damage by ~ this turn dies", and another
// card of the same pool by its name ("a creature named X", "When X enters", "if you control both X
// and Y").
// Also closed, with the effect wordings: a card put onto the battlefield "under
// its owner's control", "under your control" or "tapped and attacking", a card of a kind put there
// from your own hand, counters with a name of two words, an amount "for each <kind> counter on" a
// permanent (also the mana of a mana ability), "tap or untap", "any number of target", a discard of
// a card of a kind or of a whole hand, a sacrifice of "all" of a kind or of two things, a search or
// shuffle by another player, cards exiled to play "until the end of your next turn", and tokens
// that are no creature or have their name after their abilities.
// Also closed, with the combat rules: "blocks each combat if able" is enforced, and so are "blocks
// (it) this turn if able", "all creatures able to block it do so", "can't be blocked except by A or
// B" and by creatures with greater power, a cost to attack or block ("unless their controller pays
// {1} for each of those creatures"), "can't attack unless a ... is also attacking", combat damage
// by toughness, "can block an additional creature", "target unblocked creature becomes blocked"
// and "this damage can't be prevented".
// Also closed, with the new trigger events: "whenever you sacrifice", "discards", counters put
// on or removed, cards exiled or moving to and from graveyards, life lost, abilities activated
// (mana abilities too), lands played, where a spell or a permanent came from ("from exile"), attacks
// counted ("with three or more") or told from the defending side, noncombat damage, lists of events
// ("dies or is exiled"), and a delayed "When ... this turn" inside an effect.
// Also closed, with the results of an effect: "this way" after an instruction that destroys,
// exiles, sacrifices, discards, mills, returns to hand, counters, taps, untaps, changes life, deals
// damage or removes counters ("for each creature sacrificed this way", "if an artifact was
// destroyed this way", "life equal to the life gained this way", "return up to two creatures
// sacrificed this way to the battlefield", "if excess damage was dealt this way, create that many
// ..."), also of a discard or sacrifice paid as the ability's cost; "dies this way", "is destroyed
// this way" and "dies this turn" after damage to one permanent; "If ..., Y instead" where it is
// plain what Y replaces, with the short forms "it deals 4 damage instead", "create two instead"
// and "it gains double strike instead"; "any number of other target players each gain 4 life";
// a token spoken of by the name the same effect gave it. Still by hand: "this way" after two
// instructions that could both be meant or after damage to several creatures, cards "revealed
// this way" or "exiled this way" that are then played or cast, and "instead" after a sentence of
// several instructions that Y does not say again.
// Also closed, with filters and amounts (settleMore.ts says where each may stand): "that are
// equipped", "with a bounty counter on it", "damaged", "multicolored", "blocking or blocked by ~",
// "with power greater than ~'s power", "other than target creature", "N damage to target creature
// and M damage to each other creature", "each other opponent", "for each player being attacked",
// "the difference", "plus N" and "minus N", "the sacrificed creature's power", "one of them" of
// the cards milled together, and a static "+X/+X" by an amount read from copiable values.
// Also closed, with turns and phases (grammar/turns.ts): extra turns "after this one", also with
// one instruction "at the beginning of that turn's end step"; additional combat and main phases
// "after this phase"; "end the turn" and "end the combat phase"; a player's next turn, draw, untap
// or upkeep step or combat phase skipped, and the same every turn by a static ability; "remove
// ... from combat"; "untap all creatures that attacked this turn". Still by hand: an extra turn
// or phase in a sentence of its own after "If you do, ..." (settleTurns.ts: the card does not say
// whether it was paid for).
// Also closed, with later times and restrictions: "until the end of your next turn", "until the
// beginning of your next end step" and "until your next upkeep" on control, pumps and grants; a
// permanent just exiled that returns "under their control at the beginning of their next end
// step" (also "its controller may return it"); "at the beginning of that player's next upkeep";
// "until end of turn, whenever ..."; a card that returns itself "from your graveyard", activated
// or triggered from there; "Activate only during combat", "only during the declare blockers step",
// "only twice each turn" and several restrictions joined by "and only"; "any player may activate
// this ability"; "Cast this spell only if ..." and "only during combat"; "you have more life than
// each opponent".
// Also closed, with looks, searches and choices without targets (grammar/library.ts): a look at
// or reveal of the top cards of a library or of a hand, yours or another player's, with "put them
// back in any order"; "reveal cards from the top of your library until you reveal a ... card";
// "If it's a land card, put it onto the battlefield, otherwise put it into your hand" in one
// sentence; a delayed draw inside "If you don't"; a search of "your hand, graveyard, and/or
// library", for "any number of cards named ~", with "reveal and put it", with the two cards found
// put in two places, and with the card put on top after the shuffle; "tap up to two creatures",
// "untap up to X lands", "exile up to two cards from a graveyard", "return a creature card from
// your graveyard to your hand" and "choose a creature an opponent controls. Destroy it."
// Also closed, with votes and assimilate: "choose target ..." and "the chosen cards", one permanent of
// each kind kept by every player, coven, "attacks for the first time each turn, if ...", attack costs
// for planeswalkers and by counters, mana that does something for the spell it is spent on, counters
// players have, and flashback for a card's own mana cost.
//
// Also closed, with payments, each-player actions, mana spent, shields and named tokens: a
// payment each of several players decides on ("For each opponent who doesn't"), a choice with
// nothing to pay ("each opponent may have you draw a card"), one cost shared between all players,
// "pay {X}, where X is ...", a trigger written with its moment last ("Create a token at the
// beginning of your upkeep unless ..."), each player choosing among their own permanents in turn
// order, "the amount of mana spent to cast it", "for each {B} spent to cast it", "if you spent mana
// from a Treasure to activate this ability", mana "only to activate abilities of artifacts" and
// "only to cast artifact spells or activate abilities (of artifacts)", shields that are used up
// with "When damage is prevented this way", "one or more creatures an opponent controls attack
// you", a pool's token card made by its name alone, a token "attached to target creature", "tapped
// and attacking defending player", a token of no colour ("a 5/5 Dragon token"), "If you do" after
// an exile, "the mana value of the exiled creature", "~ also gains" and "They gain".
// Also closed, with control (control.ts, grammar/control.ts): "gain control of ... until ~ leaves
// the battlefield", "for as long as you control ~" ending when the source changes hands too,
// "exchange control of A and B" and "of two target creatures" (all or nothing, CR 701.12),
// "target opponent gains control of ...", the Aura's "You control enchanted creature", "return it
// to the battlefield under their control" after "choose an opponent", and "As ~ enters, choose an
// opponent, ~ enters under their control".
// Also closed, with layers 4 to 7 (grammar/become.ts): "becomes a 2/2 red and white Clown creature
// until end of turn. It's still a land.", "loses all abilities and becomes a green Elk creature
// with base power and toughness 3/3", "becomes a black Zombie in addition to its other colors and
// types", "loses indestructible until end of turn", "has base power 0", "switch that creature's
// power and toughness", and as static abilities "creatures with haste lose haste", "other
// creatures have base power and toughness 1/1", "enchanted land is a 4/4 Giant creature. It's
// still a land." and "equipped creature gets +10/+0 and loses all abilities".

// Also closed, with a batch of wordings from the decks (none were in the survey above): a whole
// graveyard ("exile target player's graveyard", "shuffle your graveyard into your library"),
// "return a land you control to its owner's hand", "sacrifices ... of their choice" and "each other
// player sacrifices", "the number of opponents you have" and "for each opponent you have", tokens
// created this turn, "a number of ... tokens equal to", "a color other than green" and "{G} or one
// mana of the chosen color", typecycling and "discard this card" costs from hand, "Partner" followed
// by a word, the search of "Partner with", "your second main phase" (read as the first postcombat
// one) and "Do this only once each turn". Also fixed: "Add {B} or {G} for each ..." chooses a colour
// for each mana; a card named for a creature type still speaks of that type; a Saga stays until its
// last chapter has resolved (CR 704.5s).

// Also closed, with the preconstructed deck batches: mobilize and myriad, gift, fuse, read ahead,
// replicate, squad and tempting offer; Class levels; convoke and regeneration; damage doubled or
// turned into counters; modes chosen more than once; counting and copying tokens by different names;
// exile until another permanent leaves; playing exiled cards only on turns a commander attacked;
// revealing for a land or nonland card instead of drawing; counters for mana from artifacts; a copy
// that keeps its ability; the activated abilities of exiled cards; a Saga's final chapter as a trigger.
// Known limits of those: "tap X untapped tokens: add X mana" is activated with priority only, not in
// the middle of a payment (CR 605.3a); cards a draw replacement reveals go to the bottom in
// the order revealed; Class levels are read up to level 3.
// Closed after those: morph, megamorph and disguise; a card type chosen as a permanent enters and protection from the
// chosen color; a creature or a card of your graveyard chosen at random; "with the greatest mana value among"; a copy of
// each chosen creature, tokens that fight one creature each; a phase after the second main phase; what each player puts
// from their own hand, asked of all before anything moves (CR 101.4a); modes that must target different players; chapters
// with modes; "you may choose two —"; bestow; enlist, offered once for each attacker. 
// Also closed: "until your next turn, whenever any of those creatures", a draw another player makes instead, with a
// record of the replacement effects it has had (CR 614.5); what a permanent exiled, counted, targeted, paid with and
// cast; compleated, damage as though with wither and damage that can't be prevented; a library each player searches,
// all at once; bestow on a card an effect lets be cast for its mana cost; "can't have hexproof"; a modified creature as a
// cost; "shares a card type with" the sacrificed permanent; who may activate an ability together with when. Still by
// hand: mana that can't pay generic costs, companion.
// Also closed: clash and "repeat this process", odd or even, several dice at once, damage dealt to one creature instead, the
// next spell of a kind at a lower cost, an owner who chooses the top or bottom of their library, cards exiled face down that one
// player may look at and play, a copy of an exiled card that is cast, a target chosen at random, and what was attached to
// a creature that died.
// Also closed: "instead" said first and with its condition last; what the thing given up as a cost was; more that a cost may
// ask for (evidence, forage, the top of a library or a graveyard, all or one or more counters, half a life total, one of
// two costs in front of one ability), and forecast. Still by hand: "you may forage" inside an effect, "unattach ~" as a cost.
// Also closed: "the next spell you cast this turn can't be countered / has convoke / as though it had flash", life for the
// damage a shield prevents, life totals set, doubled or halved, "choose a color" as the first thing a spell does, power or
// toughness X or less, emblems for other players and ones that deal damage, one player's card exiled from their own
// graveyard or hand, a card at random from your graveyard, mana of two different colors, and no maximum hand size for good.
// Still by hand: "choose a color" of an activated ability, "if damage is prevented this way, ~ deals that much damage".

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
    what: 'Additional and alternative costs with a choice in them that is not between two or three costs ("pay {1}{R} and/or {1}{G} any number of times"), or given up all at once ("sacrifice all creatures you control", CR 601.2b). A fixed cost, one of two or three, half the lands, one revealed or beheld, and what is given up one by one to pay less are read.',
    example: 'As an additional cost to cast ~, sacrifice all creatures you control.',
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
