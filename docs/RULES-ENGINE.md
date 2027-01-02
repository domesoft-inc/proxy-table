# The rules engine (Commander only)

How `packages/rules` works and how the server and client use it. It was built in stages, and section 6
still goes by them: each part says what was built, and what was simplified on purpose. What card text
cannot be read yet is listed in `packages/rules/src/text/gaps.ts`, not here.

Comments in the code cite the section numbers of this file, so keep the numbering. Rule numbers are
cited as **CR x.y** (the Comprehensive Rules of 6 Nov 2026), a local, git-ignored reference that is
never copied into the repo. File paths are relative to the repo root.

---

## 0. The decisions it rests on

The app is for one friend group of about ten people: prefer simple and correctable over hardened.

1. **Card text reaches the server.** In rules mode each player's client sends the rules data of the cards it
   owns: name, text, type line, cost, P/T, loyalty, layout, related links, and no art. It is held in server
   memory for the room's lifetime and never written to disk or logged. Other seats only get the
   characteristics of objects they can already see.
2. **The engine may refuse; the table never does.** A refusal comes with a **"Do it anyway"** button that
   turns the refused action into a logged `fix` with the same effect. The free table refuses nothing.
3. **Tests never name the group's cards.** Real cards are read only by opt-in tests under
   `COCKATRICE_DIR`, which assert about whole sets of cards. Wordings are tested with invented cards.
4. **A message is at most 64 KiB** (`maxMessageBytes` in `server.ts`), so card data goes in chunks (§5.2). `rulesOutside`, one
   answer to one question, may be larger (`maxOutsideBytes`).
5. **A free table is untouched by rules mode.** `GameSettings.mode` is left out there, so the free table's
   golden snapshot does not depend on the engine.

---

## 1. Package `packages/rules` (`@proxytable/rules`)

**Ground rules for the package:**
- Pure TypeScript. Its only dependency is `@proxytable/shared` (for `manaCost`, `colorIdentity` and the `Card` type).
- No `crypto`, `structuredClone`, `Map`/`Set` in state, timers, or DOM. All state is plain JSON.
- It is deterministic: the PRNG state lives inside `GameState`, and the server seeds it once from its injected `rng`.
- It is set up like `packages/shared`: an `exports` entry pointing at `./src/index.ts`, and a tsconfig extending `tsconfig.base.json`. `scripts/typecheck.mjs` and the root vitest run include it.
- Unlike `packages/shared`, its tsconfig gives the sources **no host types** (`"lib": ["ES2022"]`, `"types": []`), so using `console`, `process`, `structuredClone` or the DOM is a compile error. `src/host.d.ts` declares the one host function (`atob`) that the imported `@proxytable/shared` sources need. A test that needs Node is named `*.node.test.ts` and is checked by `tsconfig.test.json`; `purity.node.test.ts` scans the sources for forbidden imports and APIs.
- Every engine function takes `(state, lib, ...)` and mutates the draft state it is given; `apply` clones once. "No value" in state is `null`, never a missing key, so equal states always hash the same.

### 1.1 Module list

| File (under `packages/rules/src/`) | Responsibility | CR |
|---|---|---|
| `index.ts` | Public API, re-exported from the modules that implement it: `newGame`, `apply`, `legalActions`, `defaultAnswer`, `waitingOn` (`engine.ts`), `viewFor` (`view.ts`), `describeEvent` (`log.ts`), `compileCard` (`text/compile.ts`), plus every type and data builder | — |
| `engine.ts` | `newGame`, `apply` (clone, validate, dispatch, advance), `legalActions`, `defaultAnswer`, `waitingOn` | 117.1 |
| `contracts.ts` | The functions each Stage 1 module exports, as interfaces with their guarantees; the numbered list of decisions made at integration; which module runs each task kind (`TASK_OWNER`) and checks each prompt kind (`PROMPT_OWNER`); `SeatView` | — |
| `agenda.ts` | The task and prompt protocol every module uses: `pushTask`, `makePrompt`, `ask`, `openPrompts`, `recordAnswer`, `takeAnswers`. Holds the stage rule: a task that asks comes back at `stage + 1`, and run one stage back it asks again | 101.4 |
| `answers.ts` | `validateAnswer`: the checks a prompt body allows by itself, then the asking module's `checkAnswer` | 101.4, 601.2 |
| `state.ts` | All state types (§1.2), `invariants()` checker | 109, 110, 400 |
| `clone.ts` | Deep clone and stable hash for plain data; both throw on anything that is not JSON | — |
| `rng.ts` | xoshiro128** held in state (`{s0..s3}`), `seedFrom`, `nextInt(state, n)`, Fisher-Yates `shuffle`; random ids `newObjId`, `newCardKey`, `newId` (carries over the `nextIid` rationale from `game/cards.ts`) | 701.24, 103.3 |
| `library.ts` | Immutable (frozen) per-game `CardLibrary` of `CardDef`s and compiled abilities, kept **outside** `GameState` so it is never cloned. `DefKey` is `<owner seat>/<lower-case name>`: each player brings their own definitions. `makeDef` parses a `WireCard`; `printedValues` gives an object's copiable values before layers | 108, 200-209, 707.2 |
| `typeLine.ts` | Parses `typeLine`/`mainType`/`pt`/`loyalty` into supertypes, types and subtypes ("Legendary Creature — Bird Witch", "Basic Land — Mountain") | 205, 208, 209 |
| `zones.ts` | `moveObject()`: new object on every zone change, LKI capture, hidden-zone id refresh, library top/bottom, tokens ceasing to exist | 400-408, 400.7, 111.8 |
| `characteristics.ts` | `chars(state, lib, id)`: copiable values, intrinsic basic-land mana abilities, then layers. `controllerOf` and `controlledBy` are how every module asks who controls a permanent now (`GameObject.controller` is only the base, before layer 2). Any cache must be unobservable: the draft changes many times within one action while `state.v` stays the same, so `v` alone is not a cache key | 109.3, 613, 305.6 |
| `layers.ts` | Layers 1-7d pipeline, timestamps, CDAs first in each layer (`ContinuousEffect.cda`), dependency (613.8: within a layer an effect waits for the effects that change whether it exists or what it applies to; a loop is applied in timestamp order and flagged `partial`). Effects come from `state.effects` and, each time, from the static abilities of permanents (`statics.ts`); a static ability a permanent was given is applied after layer 6 when it only changes power and toughness, and flagged otherwise. When effects can depend on each other, `applyLayersAmong` works out the whole battlefield together | 613.1-613.8 |
| `statics.ts` | The continuous effects of static abilities, derived from the permanents on the battlefield every time characteristics are asked for (nothing is stored): anthems, keyword grants, "equipped/enchanted creature", control, colour; conditions and counts are read from copiable values. Durations of one-shot effects end in `turn.ts` `expire` | 604, 611.3, 613 |
| `control.ts` | What follows from a change of controller, whatever made it (a resolved effect, an exchange, an Aura's "you control enchanted creature", an effect ending, a player leaving): `settleControl`, run in every round of `priority.advance`, removes the permanent from combat, makes it summoning sick for its new controller and emits the `control` event; it compares with `GameObject.heldBy`, the controller last seen when that is not the base controller. Ends "for as long as you control ~" effects (`ContinuousEffect.youControl`). `giveControl` makes the layer 2 effects of an executor (`effects/control.ts`); `entersUnderAfterEntering` asks which opponent a permanent enters under ("As ~ enters, choose an opponent"), from `zones.ts` like riot | 108.4, 110.2, 302.6, 506.4, 611.2b, 613.1b, 701.12 |
| `rules.ts` | What rule-changing effects allow (613.11): can't attack/block/be blocked, must attack, doesn't untap, extra land drops, hand size, "may play it this turn", hexproof/shroud/protection (`untargetable`, `protectedFrom`), who may block whom (`mayBlock`), and the combat rules `combat.ts` asks about: must block, must be blocked, lure, how many it may block, costs to attack and block (mana, life, or permanents sacrificed, returned or tapped), combat damage by toughness | 613.11, 702.11, 702.16, 702.18, 508.1c-g, 509.1a-d, 510.1a |
| `playerRules.ts` | Rules about players and the "can't" rules about objects that go with them, from static abilities (also a spell's "as long as ~ is on the stack") and from resolved effects (`GameState.playerRules`): can't gain life, draw, search, get counters, cast, activate, play lands, lose or win; can't be sacrificed, countered or targeted; life totals that can't change; what the next spell of the turn gets (`nextSpell`: not countered, flash, convoke, improvise); cost changes that count (`spellCostChanges`). Each action asks here where it happens (`casting.ts`, `mana.ts`, `costs.ts`, `damage.ts`, `sba.ts`, the executors); a fix asks nothing, so no rule stops a correction | 101.2, 104.3, 119.7, 119.8, 121.3, 601.2f, 601.3, 602.5, 614.17 |
| `linked.ts` | Linked abilities: what a permanent exiled or chose is kept on that object (`GameObject.linked`), so a new object has none; `zones.ts` calls `afterMove`, which returns the cards held "until ~ leaves the battlefield" at once and keeps the links of a permanent that left for its leaves and sacrifice abilities (`GameState.leftLinks`). `text/links.ts` joins the abilities of one card after reading; `ObjectView.exiledWith` tells clients which exiled card lies with which permanent | 607, 610.3, 400.7, 406.3 |
| `auraYard.ts` | Which card an Aura became in the graveyard, for its own ability that triggered as the enchanted permanent left: kept on the ability on the stack (`StackData.auraCard`), so a later card is not taken for it | 400.7f, 704.5m |
| `later.ts` | Durations that end in a later turn of one player (`EffectDuration.untilTurnOf`): until the end of your next turn, until your next end step or upkeep. Asked by `layers.ts` and ended in `turn.ts` | 500.5, 611.2 |
| `turnOrder.ts` | What waits in the turn structure, as plain lists on `TurnState`: extra turns (`extraTurns`, the most recent first, each with what it carries for its end step in `extraTurnRiders`), extra phases of this turn (`extraPhases`), and skips used up when they apply (`skips`). `turn.ts` takes from them (`leavePhase`, `goTo`, `beginNextTurn`) and also ends the turn or the combat phase (`endTheTurn`, `endTheCombat`); `fix.ts` and `multiplayer.ts` drop what can no longer be played and say so | 500.7, 500.8, 500.11, 614.10, 725, 800.4 |
| `phasing.ts` | Phasing (CR 702.26): a phased-out permanent keeps its id and all it remembers, but is taken out of the battlefield's list (its zone reads `phased`, `GameState.phased` says who controlled it and what it went out with), so nothing that looks at the battlefield finds it; it comes back as that player's untap step begins (502.1). The view lists such permanents apart (`SeatView.phased`); moving one with a fix brings it back |
| `untapStep.ts` | The untap step's action (CR 502.3): what stays tapped, asked only where a permanent says "you may choose not to untap ~", then everything else untaps at once |
| `restrictions.ts` | When and by whom an ability may be activated or a spell cast, from the card's own words: steps, a number of times a turn, "any player may activate", "cast only if / only during". Asked by `casting.ts` and `mana.ts` for the legal actions and again when the action is taken; the refusal says why and carries the usual "do it anyway" | 601.3, 602.2, 602.5 |
| `replace.ts` | Replacement effects (pure planners that replay the affected player's picks): enters tapped / with counters (also "unless ..." and other permanents' "enter tapped"), "would die, exile it instead" and "return it to the battlefield instead" (also once each turn), "if you would lose the game, instead exile ~ and your life total becomes N" (not a concession, 104.3a), token and counter doubling and "plus an additional token", damage "plus N", doubled, tripled or halved, damage dealt to another permanent instead (614.9), any of them only while a condition holds (`ReplacementIR.unless`), life gained, cards drawn, scry replaced, "triggers an additional time" (also only for what an entering, attacking or dying permanent caused: `EventFilter.cause`, 603.2d). Two or more on one event: the affected player is asked which applies first, a self-replacement effect first, each once per event. The commander's 903.9b choice is in `zones.ts` | 614, 614.5, 614.15, 616.1 |
| `plainlyBetter.ts` | The short list of cases in which nobody is asked for the order of two or more replacement effects, one order being plainly better for the affected player (a ruling of the owners): untapped over tapped for a permanent that enters, and effects that only raise the same amount of beneficial counters, tokens, cards drawn or life gained. Where a triggered ability in play would make something of the difference against that player, they are asked | 616.1 |
| `replaceTasks.ts` | The same for places that cannot stop to ask (counters put by proliferate, riot, a loyalty cost or as a permanent enters, poison from damage, cards milled for a cost, lifelink's gain, a draw inside another action): the question goes on the agenda as a `zones` task and the event is finished when it is answered | 616.1, 122.6 |
| `events.ts` | `GameEvent` union, a ring of the last 512 with per-event visibility. `seq` only ever goes up, also through a cancel. Events are never changed once emitted, so a draft shares them with the state it came from | 603.2, 603.10 |
| `turn.ts` | Steps, turn-based actions, land drop count, skipping the first draw, cleanup discard, extra cleanup | 500-514, 703, 103.8 |
| `priority.ts` | `advance`, the only driver: agenda, turn-based actions, the SBA/trigger loop, auto-pass by stops (silent), the loop guard. `moveOn` is the one place a round of passes becomes "resolve the top" or "end the step" | 117, 733 |
| `asking.ts` | What is worked out once while a question that changes nothing is answered: the characteristics, the rules in force and the mana sources behind one view or one list of legal actions | |
| `swarm.ts` | One token that stands for many alike (section 2.7): taking one out, dividing | 111 |
| `piles.ts` | One triggered ability on the stack that stands for many (section 2.7): resolving, counting and dividing it |
| `loops.ts` | The loop shortcut (section 2.7): notices a loop played three times, asks the others, repeats it as often as its player said. |
| `passing.ts` | "Pass until" (`StopPrefs.passUntil`): what each of the three means, what interrupts it (an opponent's object on the stack or an attack the player has not passed yet, a question), what the player has passed already (`PlayerState.passing`), and why it stopped (`PlayerState.passStop`, sent to that player only). A player passing their own turn declares no attack unless a creature must (`combat.ts`) | 117, 508.1a, 733 |
| `stack.ts` | Stack objects, resolve top, target recheck on resolution (fizzle, 608.2b), intervening "if" recheck, countering, Auras entering attached, flashback exile, manual items; effects are carried out by `effects.ts` | 405, 608, 701.6 |
| `casting.ts` | 601.2a-i as a resumable sequence; 602 activation; play land (116.2a); cancel (734) | 601, 602, 116, 305, 734 |
| `costs.ts` | Cost model and payment: mana, {T}/{Q}, sacrifice, discard, life, counters, exile, cards revealed or beheld; what makes abilities, special actions and the costs of keywords less or more (`abilitiesLess`, `keywordLess`, 601.2f), or {0} in their place (`payNothing`, 118.9) | 118, 107.3 (X) |
| `mana.ts` | Mana pool with restrictions, mana abilities outside the stack, emptying between steps | 106, 605 |
| `manaRider.ts` | What a mana ability does besides adding mana, carried out at once (through `effectsRunner.ts`, the door to `effects.ts`) | 605.1a, 605.3b |
| `atOnce.ts` | What happens in the place of damage or of a draw, or besides damage that is prevented, carried out at once without the stack (`ReplacementIR` `then`, `instead`) | 614.6, 614.11, 615.5 |
| `payment.ts` | Concrete auto-pay planner (which sources to tap for what) plus manual pay from pool | 601.2g-h, 118.3 |
| `leastMana.ts` | "Each spell that would cost less than three mana costs three" of a cost with Phyrexian symbols or symbols like `{2/W}`: the cost carries the least mana it takes (`least` of its generic symbol), convoke and the like take theirs off it, and `payment.ts` adds what a way of paying lacks | 601.2b, 601.2f, 107.4e-f |
| `combat.ts` | Declare attackers (multiple players), blockers APNAP, requirements and restrictions, damage assignment (also "as though it weren't blocked", asked of its controller, 510.1c), first-strike step, commander damage. Blocking requirements (509.1c) are obeyed as far as a search of the possible blocks can tell; past `MAX_BLOCK_SEARCH` any legal declaration stands and a `requirement` event names who was left out. A cost to attack or block (508.1g-j, 509.1d-g) is asked through the pay prompt (`declaring`) after the declaration is chosen and before it is made; "back" takes the declaration back | 506-511, 802 |
| `keywords.ts` | Data table of keyword abilities: evasion, combat damage, static rule hooks | 702 |
| `sba.ts` | 704.5a-z (the supported subset) and 704.6c/d; loop until stable | 704, 104.3 |
| `triggers.ts` | Matches events to triggers, intervening "if", APNAP ordering prompt, delayed triggers | 603 |
| `modes.ts` | Which modes were chosen for which list, for an effect with two or more ("Choose one or both —", then "Choose one —"): the first list is `StackData.modes`, the later ones `StackData.moreModes`. Each list is asked about in turn as the spell or ability is announced; one inside another instruction is asked about as that is carried out | 700.2 |
| `turnFacts.ts` | What the turn's log keeps beyond the counts of `state.ts` (cards drawn, permanents sacrificed, damage to players and what dealt it, what entered, who blocked whom) and the counts of a turn about one permanent's ability (a triggered ability's limit, how often an ability resolved, modes chosen). `triggers.collect` notes each event here; a resolving effect that asks about the turn brings the log up to date first (`triggers.syncTurnLog`) | 603.2h, 608.2h, 700.2 |
| `effects.ts`, `effects/` | The executor: one function per IR op (in `effects/`, see below), run from `stack.ts` as a resumable task that may ask mid-resolution; a `manual` step is asked by hand in its place (the reader only makes one that holds the whole printed line); counterspells and payments inside effects; `isAutomatic(ability)` | 608.2, 610, 701, 118.12 |
| `damage.ts` | Dealing damage, shared by combat and effects: redirects and changes of the amount in the order the affected player chose, protection and static prevention, infect, wither, toxic, deathtouch, lifelink, commander damage, planeswalkers. `shieldQuestion` is the decision an affected player owes before the damage is dealt | 120, 702.2, 702.15, 702.90 |
| `shields.ts` | Prevention shields that are used up (`PreventionShield.left`): a plan that replays the affected players' picks, which of several simultaneous hits a shield is used on and which of two prevention effects on one hit applies first; unpreventable damage leaves a shield alone; a `prevented` event for "when damage is prevented this way"; what follows at once (`after`: counters, tokens, life) | 615.7, 615.12, 615.13, 616.1 |
| `spent.ts` | The mana spent on a spell or ability (`StackData.paid`), kept on the permanent a spell becomes only when one of its abilities asks (`GameObject.castMana`), and what produced it | 106.3, 601.2h |
| `keywordAbilities.ts` | The abilities melee, myriad, rampage, renown, vanishing, evoke, echo, encore, embalm, eternalize, job select, dethrone, annihilator, afflict, bushido, battle cry, training, decayed and backup (its abilities put with it by `text/settleBackup.ts`) stand for, built as IR when the keyword is on an object (hooked into `builtin.ts`); evoke's cost is one of the ways of `castWays.ts`; `effects/encore.ts` makes encore's tokens; `effects/designations.ts` carries out the `designate` step (renowned); `effects/myriad.ts` makes myriad's tokens and their exile at end of combat; `effects/attackWhat.ts` asks what a creature put onto the battlefield attacking attacks, when there is more than one thing (508.4) | 702.121, 702.116, 702.23, 702.112, 702.63, 702.74, 702.30, 702.141, 702.128, 702.129, 702.182, 702.105, 702.165 |
| `copyValues.ts`, `effects/becomeCopy.ts` | The copiable values of an object with the copy effects on it, and a permanent that "becomes a copy of" an object: a layer 1 effect with its exceptions. The view says so on the battlefield (`ObjectRulesView.copy`, beside the copied `name`; `ObjectView.def` still names the card it is by itself), and the table draws the copied card with a "copy" mark (`client/src/ui/rules/adapter.ts`) | 707.2, 707.3, 707.9, 613.1a |
| `keywordCrewSuspend.ts`, `crew.ts`, `suspend.ts`, `effects/suspend.ts` | Saddle, like crew: the cost taps other creatures, and `designations` holds 'saddled' until cleanup (`turn.ts`). Crew: an activated ability whose cost is tapping untapped creatures with total power N or more (`CostPart.totalPower`; the question and its check in `costs.ts` and `crew.ts`), making the Vehicle an artifact creature until end of turn; a seat that could crew is given priority at its own beginning of combat and, when attacked, at declare attackers whatever its stops say (`priority.ts`, `crewMatters`). Suspend: an ability of the card in hand marked `special`, paid like a cost and carried out without the stack (`suspend.finishSpecial`, called from `casting.ts`); two triggered abilities that work in exile (the upkeep counter, the cast when the last one comes off, which its owner may refuse: `castSuspended`, through `castDuringResolution`); haste for a creature cast that way (`stack.ts`); "exile ... with N time counters on it. If it doesn't have suspend, it gains suspend" (`StepIR` `suspend`, the designation `suspend` on the exiled card; reader in `text/grammar/suspend.ts`) | 702.122, 702.171, 301.7, 702.62 |
| `keywordEnters.ts` | What a keyword does as its permanent enters: riot's choice of a +1/+1 counter or haste (asked from `zones.ts`), what devour, or "you may sacrifice any number of lands", eats, vanishing's time counters (`replace.ts`) | 702.136, 702.63 |
| `chosen.ts`, `enterChoice.ts` | A choice made as a permanent enters ("As ~ enters, choose a color": a colour, creature types, a card name, a player, an opponent, an anchor word; card types that each have a line of their own are anchor words). `enterChoice.ts` asks its controller once it has entered, before state-based actions and triggers (asked from `zones.ts`, as riot is); `chosen.ts` keeps the answer on the object (`GameObject.chosen`, lost with the object, never copied, shown in the view) and is what filters ("of the chosen type"), "the chosen player", "mana of the chosen color" and an anchor word's abilities (`AbilityIR.onlyIfWord`) read. The fix `choice` sets or clears it. The reader is `text/enterChoice.ts` | 614.12, 607.2d, 400.7 |
| `kicker.ts` | Kicker: the question while casting, the cost added to the total and named in the pay prompt, things given up one by one for a cheaper spell, life paid for colored mana (`lifeForLess.ts`, 118.8), "if it was kicked" for the spell and the permanent it becomes; `text/grammar/keywordsMore.ts` reads these keywords and the keyword actions connive and detain | 702.33, 601.2b, 701.50, 701.35 |
| `castWays.ts` | Ways to cast a card: permissions to cast or play from a graveyard, exile or the top of a library (statics `castFrom`, effects `RuleEffect` 'mayPlay', flashback, escape), what is paid (mana cost, an alternative cost, nothing: `StackData.way`), the question which way and the one about optional additional costs while casting, flash by a static ability, "look at the top card of your library any time" (`seenTopCards`, used by `view.ts`). `casting.castDuringResolution` casts a card while an effect resolves (the function for "cast it without paying its mana cost"); `effects/casts.ts` carries out `mayCast` and `castNow`; `text/grammar/casts.ts` and `text/grammar/castFromMore.ts` (costs on top, one a turn, lands and spells together, what becomes of the spell) read the wordings. A permanent may offer another cost for spells of a kind (`altCostOf`), wherever they are cast from | 601.2a-b, 601.3, 118.8, 118.9, 305.1, 401.5, 608.2g, 702.34, 702.137, 702.138 |
| `hidden.ts` | Whether a hand holds a card the others do not know (`holdsSecret`): who may then be the only one to know that nothing in it fits is asked, or told so in private, all the same (see "Questions about hidden cards") | 400.2 |
| `couldProduce.ts` | "One mana of any color that a land an opponent controls could produce", "any type that a land you control could produce": the colours or types the mana abilities of those lands could make, whatever their costs and whether the lands are tapped; lands that only look at each other make nothing (`ir.ts` `LandsMana`) | 106.7 |
| `tapMade.ts` | "If you tap a permanent for mana, it produces twice as much of that mana instead", "If a land is tapped for mana, it produces {B} instead of any other type", and the mana rules a spell makes for one turn | 106.7, 106.12b |
| `spentRiders.ts` | "When that mana is spent to cast a creature spell that shares a creature type with your commander, scry 1": the mana carries the rider (`ManaUnit.whenSpent`), and each unit spent on a spell that fits triggers once as the spell is cast | 106.6, 603.7 |
| `bends.ts` | The four bendings (earth, water, fire, air) as events that abilities look for, and which of them each player has done this turn. Waterbend's payment, tapping artifacts and creatures for {1} each, is in `convoke.ts`; firebending's mana that lasts until the end of combat is kept by `mana.ts` | 701.65-701.67, 702.189 |
| `creatureTypes.ts` | Which subtypes are creature types, sharing one, and changeling: every creature type in every zone (`state.hasSubtype` and the other matchers ask here) | 205.3m, 702.73 |
| `enterReveal.ts` | "As ~ enters, you may reveal a Dragon card from your hand. ~ enters tapped unless you revealed a Dragon card this way or ...": asked in private as it enters (`ReplacementIR.unlessReveal`, `replace.ts`, `zones.ts`); also "you may have ~ enter with a +1/+1 counter on it" (unleash) | 614.1c, 614.12, 702.98a |
| `kinds.ts` | How many different kinds there are among some objects: mana values, basic land types ("domain"), and the creatures in a party | 202.3, 305.6, 700.8 |
| `outside.ts`, `effects/outside.ts` | Cards from outside the game ("wishes", and the Lesson half of learn): the question, what may be brought in, and the card becoming one of the game (Stage 6, "Cards from outside the game") | 400.11, 701.48, 903.11 |
| `effects/suspend.ts` (`timeTravel`, `gainSuspend`) | Time travel asks its player twice, what gets one more time counter and what of the rest loses one, and does both at once. "It gains suspend" is read only right after a card is exiled with its counters (`text/settleCounterMoves.ts`). "Suspended card" is a description: in exile, with suspend and a time counter | 701.56, 702.62 |
| `tribute.ts` | Tribute, asked as the creature has entered and before anything triggers on it: its controller chooses the opponent, who may pay; `'tributePaid'` among its designations answers "if tribute wasn't paid" | 702.104 |
| `effects/haunt.ts` | Haunt: the card in exile keeps the creature it haunts (`GameObject.haunting`, seen as a mark on both), and its other ability listens from exile (`TriggerIR.subject` 'haunted'). An instant or sorcery is told by the event `spellBuried` (`stack.ts`). The fix `haunt` sets or ends it | 702.55 |
| `foretell.ts` | Foretell: a special action from the hand (finished in `suspend.ts`) that exiles the card face down, known to its owner only; a foretell cost another card gave it is kept with it (`foretoldFor`); the cast from exile on a later turn is one of the ways of `castWays.ts`. Also what a spell remembers of how it was cast (from exile, foretold, an amount worked out as it was cast) | 702.143, 116.2h |
| `plot.ts` | Plot: a special action from the hand like suspend's (finished in `suspend.ts`), or an effect on a card in exile, makes a card plotted; the permission to cast it for nothing on a later turn, as a sorcery, is a `mayPlay` effect of `castWays.ts` | 702.170, 116.2k |
| `opening.ts` | The color of a commander whose text has it chosen before the game, asked before the first hands and kept with the card (`PhysicalCard.color`; the deck check knows nothing of it, CR 903.4b). Actions from the opening hand, asked of every player in private between the mulligans and the first turn when any deck has such a card (not when a hand holds one, which would tell of that hand): begin the game on the battlefield, or be revealed for a delayed trigger | 103.6, 607.2p, 903.4b |
| `dayNight.ts` | Day and night: `GameState.dayNight` (absent: neither), public, shown beside the turn number and corrected with the `dayNight` fix. The untap step checks it against the spells of the turn before (`turn.castBefore`); daybound and nightbound permanents turn over by `settleDayNight` (called where state-based actions are checked) and by nothing else, and a daybound card enters at night with its back face up (`zones.ts`) | 732, 502.2, 702.145 |
| `speed.ts` | Speed: `PlayerState.speed` (absent: none), public, shown beside the player's name and corrected with the `speed` fix; set to 1 by `checkEngines`, raised by the active player's own trigger (`speedTriggers`). "Max speed — ..." holds its ability back with a condition (`stationed` in `text/compile.ts`) | 702.178, 702.179 |
| `rads.ts` | Rad counters: the trigger of each player's precombat main phase that mills, costs life and takes counters off (CR 729.1). |
| `dungeons.ts`, `effects/dungeons.ts` | Dungeons and the initiative. A dungeon is no object, for nothing in the game can touch it: `PlayerState.dungeon` says which one a player is in and the room of their marker, `PlayerState.dungeons` which they have completed, and the rooms with their arrows are the table `DUNGEONS`. A room ability is triggered by the `venture` event (`dungeonTriggers`), and the dungeon is completed once the ability of its last room has left the stack (`checkDungeons`). The initiative is `GameState.initiative`. All public, beside the player's name, and corrected with the fixes `dungeon`, `dungeonDone` and `initiative`, which trigger nothing | 309, 701.49, 727 |
| Cases (`text/compile.ts`: `TO_SOLVE`, `SOLVED_LINE`) | "To solve — ..." is written out as its trigger at the end step, "Solved — ..." is held back with a condition like "Max speed" and what stands beside a station symbol. `'solved'` is a designation of the permanent; those the players see are `SEEN_MARKS` (`ObjectRulesView.marks`), and the fix `mark` gives or takes one | 720, 702.169 |
| Forecast (`text/sameWords.ts`, `casting.ts`) | Written out as an activated ability of the hand that shows its card; the card then lies open until a step that is no upkeep begins (`GameObject.shownFor`, `hidden.hideShown`, which also ends the showing of a miracle) | 702.57 |
| `prototype.ts`, `castPrototyped.ts` | Prototype: one more way to cast the card; the spell and the permanent it becomes have the mana cost, colors and size of the inset frame, given by `library.printedValues`, so a copy has them too. Also offered with any other cost or none: by a free cast, from suspend, for madness, for a copy of the card (`CastWay.prototyped`) | 702.160, 719 |
| `mutate.ts`, `merged.ts`, `pileOrder.ts` | Mutate: a way to cast the card (`castWays.ts`), offered only with a non-Human creature of its owner to target; as it resolves its controller says whether it goes on top, and it merges (`stack.ts`). A merged permanent keeps its object: `GameObject`'s own card, token and face are the top part, `GameObject.pile` holds the others, and `PhysicalCard.obj` of each is that one permanent. `library.printedValues` adds the abilities of all parts, in the order they came, so copies have them. When it leaves, `zones.ts` moves each card after the top one (`MoveRequest.part`: it did not leave the battlefield a second time), and what finds one finds all (`GameObject.together`). The view lists the parts (`ObjectView.under`); the fixes `merge` and `split` put it right by hand. Their owner is asked in which order they lie in a graveyard or library (`pileOrder.ts`, CR 731.3a). A copy effect that was on it before a card merged with it goes on being what the cards that were there are (`GameObject.copiedAt`, `library.copiedValues`) | 702.140, 731 |
| `splice.ts` | Splice: cards of the caster's hand whose text (and cost) is added to a spell of the named quality; asked last before modes and targets, of the caster alone and whatever the hand holds, for every spell that some card of their deck could be spliced onto; what is spliced is shown to everyone | 702.47 |
| `miracle.ts` | Miracle: the first card a player draws in a turn, when it has miracle, is shown to everyone if its owner says so at that very draw (the rest of the draw waits beneath the question, `zones.drawCards`); then its triggered ability offers the cast, and once that has left the stack the card is hidden again. The others are told only that a card is being drawn. Nobody is stopped at any other draw, so the pause itself may give the card away | 702.94 |
| `destruction.ts` | What stands in for a destruction: a regeneration shield, "if ~ would be destroyed, regenerate it", a shield counter (not against damage) and Auras with umbra armor (totem armor), each destroyed instead of what it enchants. Where two or more could, the permanent's controller says which before anything is destroyed (an effect asks in its step, the state-based actions by an `sbaChoice` task whose answer waits in `GameState.saves`) | 616.1, 701.19, 122.1c, 702.89 |
| `cloak.ts` | Face-down permanents: cloak, manifest and manifest dread, turning a permanent up or down (`turnFace`), a look at one (`peek`). "You may look at face-down creatures you don't control any time" is the rule `lookAtFaceDown`: `castWays.ts` `seenFaceDown` says which cards, `view.ts` shows them to that seat alone |
| `effects/cipher.ts` | A card exiled encoded on a creature (`GameObject.encoded`), and the copy cast from it; the players correct it with the fix `encode` |
| `effects/vote.ts` | Votes in turn order, and the further votes a rule gives a player (`extraVote`) |
| `spellKeywords.ts`, `text/grammar/givenKeywords.ts` | Keywords that a rule gives to spells (`spellsHave`: every such spell, the first of each turn, the next one this turn, those cast from a zone) and to cards in a hand or graveyard (`cardsHave`), also for the object's own mana cost, less or more; and those an effect gives one card in a graveyard. `characteristics.ts` adds them to the object; the ways to cast from a graveyard are asked for by `castWays.ts` | 611.2c, 611.3a |
| `dash.ts`, `spellEffects.ts` | Dash and blitz: the alternative cost (`castWays.ts`), haste and the return, or the sacrifice, at the next end step. What an effect gives a permanent spell on the stack, the permanent it becomes keeps | 702.109, 702.152, 400.7a |
| `copies.ts` | Copies of spells: the copy is made on the stack with the modes, X and targets of the spell, is not cast, and may get new targets where the text says so (`copySpellOnStack`, `newTargetsOffer`); as it resolves a copy of a permanent spell becomes a token (`copyBecomesToken`, called by `stack.ts`); `withExceptions` (`exceptions.ts`) applies "except it isn't legendary" and the like to the copiable values of a token copy, and again to a copied Room as its doors open. `copyKeywords.ts` holds what storm, gravestorm, demonstrate and cascade stand for (the storm count is the binding `castBefore`, set by `triggers.ts` as the spell is cast); `effects/copies.ts` carries out `copySpell` and `cascade`; `text/grammar/copies.ts` reads the wordings. `triggers.ts` lets a spell on the stack see its own casting ("when you cast this spell") | 707.2, 707.9, 707.10, 702.40, 702.85, 111.12 |
| `monarch.ts`, `blessing.ts`, `emblems.ts`, `enchantPlayer.ts`, `stateTriggers.ts` | Designations of players and what goes with them. The monarch is `GameState.monarch` (one seat or absent): `becomeMonarch` asks `playerRules.cantBecomeMonarch`, `monarchTriggers` (called by `triggers.collect` for each event) makes the two rule triggers (a card at the monarch's end step; a creature's combat damage to the monarch makes its controller the monarch), `monarchLeft` (called by `multiplayer.ts`) hands it on when the monarch leaves. The city's blessing is `'cityBlessing'` in `PlayerState.designations`, given by `checkAscend` (called with the state-based actions, for a permanent with ascend) and `ascendAsResolving` (`stack.ts`, for a spell), never taken; an enduring story is `'enduringStory'` there, given by `checkStoried` for a permanent with storied. An emblem is a `GameObject` of kind `emblem` in the command zone whose abilities are its copiable values (`copyOf`): `statics.ts` and `rules.ts` count it among the sources of static abilities, `triggers.ts` among those that see events. An Aura with "enchant player" is attached to a player (`attachedTo: { player }`; `casting.ts`, `stack.ts` and `sba.ts` already knew how), and `enchantedPlayer` says who that is. `collectStateTriggers` (called by `priority.advance` after `triggers.collect`) puts a state trigger among the pending ones when its state is true and that trigger is neither pending nor on the stack. `effects/designations.ts` carries out `becomeMonarch` and `emblem`; `text/grammar/designations.ts` reads the wordings and `text/settleDesignations.ts` keeps them to where the engine knows whom the words mean. All of it is public and in the view (`PlayerView.monarch`, `blessing`, `story`, `emblems`); the fixes `monarch`, `blessing`, `story`, `emblem` and `removeEmblem` give and take each | 726, 702.131, 702.195, 114, 303.4, 702.5d, 704.5m, 603.8 |
| `builtin.ts` | The predefined tokens (Treasure, Food, Clue, Blood, Gold, Map) and the abilities keywords stand for (prowess, exalted, undying, persist, ward, equip, cycling) | 111.10, 702 |
| `prompts.ts` | `Prompt`, `PromptBody`, `PromptGroup`, `Answer` types (one answer shape per prompt kind) and `isAnswerShape`, the structural check. Legality is `answers.ts` | 101.4, 601.2 |
| `actions.ts` | `Action` and `FixOp` unions, types only (the version check and dispatch are in `engine.ts`) | 117.1 |
| `commander.ts` | Setup, tax, 903.9b replacement, 704.6d SBA, commander damage, legality warnings, partner | 903, 702.124 |
| `multiplayer.ts` | Conceding, losing, leaving (800.4a-k), game end and draw; which of several effects takes the place of losing the game is asked of that player | 104, 616.1, 800, 806 |
| `mulligan.ts` | Declarations in turn order, simultaneous mulligans, free first mulligan in multiplayer, London bottom | 103.5, 103.5c |
| `fix.ts` | Manual corrections, applied through `zones.ts` so triggers still see them | 734 spirit |
| `view.ts` | Per-seat projection: the engine's only exit for information | — |
| `learned.ts` | Whether an action let somebody know a hidden card, which makes it final | 401.5, 402.3, 708.5 |
| `log.ts` | Events to public log lines, using the same naming rules as `game/cards.ts` `label()`. A permanent, spell or ability is said with whose it is ("Ann's X", "an ability of Ann's X") when another seat has something of that name where everyone can see it and the sentence does not already name who acts; cards in hands and libraries never change the wording | — |
| `ir.ts` | Ability IR types (§3.1) | 113 |
| `text/`: `normalize.ts`, `split.ts`, `lexer.ts`, `grammar/*.ts`, `templates/*.ts`, `compile.ts`, `explain.ts`, `coverage.ts`, `gaps.ts` | The text compiler (§3) | 113, 207.2, 702 |
| `overrides.ts` | Card override file format (versioned JSON), merging, validation | — |
| `testing/` | `scenario.ts` (invented cards, a state built from lists), `harness.ts` (a driver and small builders), `table.ts` (whole games from `newGame`, stock decks), `player.ts` (the random table, with fixes), `games.ts` (a random game with every per-action property checked) | — |

**Where an executor goes.** `effects.ts` holds only the driver (`runEffects`, `fingerprint`) and
`EXECUTORS`, the table that names one function per IR op; its type makes every op in `ir.ts` need
an entry. The executors live in `effects/`, one file per group of ops:

| File (under `src/effects/`) | Ops |
|---|---|
| `cards.ts` | draw, discard, mill, scry, surveil, search (also by several players at once), shuffle, dig, impulse |
| `zones.ts` | destroy, exile, sacrifice, playerSacrifices, returnToHand, move |
| `permanents.ts` | tap, untap, pump, grant, shareKeywords, goad, rule, transform, attach |
| `control.ts` | control, exchangeControl |
| `become.ts` | become: "becomes a 3/3 Elk creature", "loses all abilities", base power and toughness, switching them: one continuous effect per layer it changes (CR 613.1d-f, 613.4b, 613.4d) |
| `counters.ts` | counters, proliferate |
| `behold.ts` | behold (CR 701.4) |
| `takeCounters.ts` | takeCounters: counters of any kind taken off (CR 122.1) |
| `exchangeLife.ts` | life totals exchanged (CR 701.12) |
| `tokens.ts` | token |
| `mana.ts` | addMana |
| `damage.ts` | gainLife, loseLife, damage, fight, prevent (all damage for the turn, or a shield that is used up) |
| `choices.ts` | modal, may, choosePlayer, chooses (one player among their own, or with `any` among the objects of every player the filter allows; `upTo`: fewer or none; told of a group: each player in turn order, in the open, CR 101.4) |
| `inTurn.ts` | eachDoes: the same instructions for each of several players in turn order, a "may" at their start decided by all first (CR 101.4); eachOne: the same for each of several objects |
| `loop.ts` | Acts of those two are done to all at the same time (CR 608.2e-f): the questions first, one after the other, then each instruction of the card for all of them as one event. What looks back at its own result inside the loop ("this way"), and explore, connive and casting, stay one after the other |
| `looks.ts` | look (the top cards of a library or a hand, looked at or revealed, with "put them back in any order"), revealUntil (a card meant for the battlefield that can't enter, such as an Aura with nothing to enchant, goes where the rest go, CR 303.4g); and `showForNow` / `endLooks`, which end a private look at somebody else's cards when the resolution ends |
| `aside.ts` | putRest ("the rest on the bottom in a random order"), aim ("choose target ..." and nothing more; what follows speaks of it), and what an Aura put onto the battlefield by an effect, or a token that is a copy of one, enchants (CR 303.4f) |
| `raceExile.ts` | revealSwap (each of two players reveals a card and loses life by the other's), exileEach and keepOut (each player exiles until a card of a kind; one of the cards is taken out of what may be cast) |
| `keepOnly.ts` | keepOnly: each player keeps one permanent of each kind and the rest is sacrificed (CR 701.21) |
| `oneOffs.ts` | Instructions that one sentence of one card says and that ask several players in turn or bring several parts together (tempting offers for lands, one card of each color kept, a vault of five cards, pairing for soulbond, the exile of warp), each a step of its own |
| `piles.ts` | piles (one player separates cards into two piles, another chooses one of them, CR 701.33) |
| `chance.ts` | roll, chooseValue (a die from the seeded generator; a number or a word chosen as the effect resolves) |
| `flow.ts` | if, flip, delayed, `_reflexive` (the trigger a "when you do" leaves) |
| `pick.ts` | `_pick` (the choice a "one of them" leaves, `Ref` `oneOf`); `_whichToken` (which one is "that token" where an effect that doubles tokens made several: asked by an instruction only one can carry out, such as attaching something to it, fighting or dealing damage; what can be done to all is done to all, unasked) |
| `reselect.ts` | reselect (what an attacking creature attacks is chosen again, CR 508.7) |
| `ring.ts` | ringTempts (the Ring's level and its bearer; the emblem's abilities are in `src/ring.ts`, CR 701.54) |
| `dealOut.ts` | dealOut (one of the top cards to each place named: hand, bottom, graveyard, exile; only who looks sees them) |
| `counterspells.ts` | counter, pay (one payer decides it; `each`: every player decides in turn order, then pays, then each answer's outcome; `together`: one cost shared out, paid in full or not at all; `x`: the value of {X}), `_player` (who "that player" is for one player's outcome) |
| `gameEnd.ts` | loseGame, winGame (always one yes/no question to the controller first, default no; a yes can be taken back with the `undoVerdict` fix; after a no a state trigger waits until its state has ended, `GameState.refusedStates`), playerRule (a rule about players for a while, kept in `GameState.playerRules`) |
| `byHand.ts` | manual |
| `combat.ts` | combatRule (a combat rule for the turn: who can't block it, must block, "all creatures able to block it do so", a cost to attack or block; kept in `state.combatRules`), becomeBlocked |
| `turns.ts` | extraTurn (with what happens at that turn's end step), extraPhase (in the ending phase: by hand), endTurn and endCombat (the rest of the instructions first, then the stack is exiled and the game moves on in the middle of the resolution), skip, removeFromCombat |
| `context.ts` | no op: what every executor shares (`Run`, `askFor`, `objectsOf`, `players`, `quantity`, `moveAll`, ...) |
| `automatic.ts` | no op: `fullyAutomatic` and `isAutomatic` |
| `linked.ts` | exile with `until`, `linked` or `faceDown` (handed over by `zones.ts`), link ("choose a creature" that another ability of the card calls "the chosen creature"); `linkedObjects` for `Ref` `linked` |
| `copies.ts` | copySpell (one or several copies, and the one more a rule of whoever copies adds (`extraSpellCopy`), by the controller or by another player who may decline; new targets asked one copy at a time; a spell that has left the stack is copied from `GameState.leftSpells`, where `zones.ts` keeps it while something is still to copy it, CR 608.2h), cascade (exile from the top one card at a time until a nonland card of lesser mana value, the free cast through `casting.castDuringResolution`, the rest to the bottom in a random order) |
| `designations.ts` | designate (renowned), becomeMonarch (one player, or left to the table when the words name several), emblem (the controller, or the players named, get an emblem with the abilities read from the quoted words) |
| `results.ts` | no op: what the instructions of the resolving effect really did (`Memo.res`), for "this way": `moveNoted`, `noteHere`, `began`, `resultItems`, `resultAmount` |

To add an op: its member in `StepIR` (`ir.ts`); a function
`export function myOp(run: Run, step: StepOf<'myOp'>, answers: Answer[] | null): Out` in the file of
its group, or in a new file for a new group; and one line `myOp,` in `EXECUTORS`. If the op holds
nested effects, `fullyAutomatic` and `isAutomatic` need to look into them; `describe` in
`context.ts` gives its words in prompts (the op name otherwise). A group file imports from
`context.ts` and the modules above `effects/`, never from `effects.ts`.

### 1.2 Core data model (sketches)

The real types are in `packages/rules/src/state.ts`, `events.ts`, `prompts.ts` and `actions.ts`, and they win where they differ from the sketches below. What changed when the sketches became code:
- **No optional fields in state.** Every `x?: T` below is `x: T | null` (or an empty list or record), so a state never has the "missing or undefined?" trap and equal states hash the same.
- **Top is last.** The top of a library, a graveyard and the stack is the last array element.
- **`GameObject.zone`** names the object's zone (checked against `zones` by `invariants()`), so `zoneOf` is a lookup. Hand, library and graveyard are always the owner's (CR 400.3). `usedAbilities` records once-per-turn activations.
- **`StackData`** has no `controller` (it is `GameObject.controller`), and carries a copy of the ability's IR (`ability`, with `abilityIndex` and `text`) instead of `abilityRef`: granted, intrinsic and token abilities have no def index, and CR 113.7a wants the ability independent of its source. `complete` is false until 601.2i.
- **`Target`** (`{ obj } | { player }`) replaces the mixed `Seat | ObjId` and `TargetChoice`/`Candidate` spellings everywhere.
- **`GameState`** adds `settings` (`RulesSettings`), `stage` (`'mulligan' | 'playing' | 'over'`) and `casting` (the cancel checkpoint of CR 734.1, a whole earlier state, never nested).
- **`PlayerState`** adds `maxHandSize`, `lastTurn` (for summoning sickness, CR 302.6), `prevTurn`, `turnsTaken` and what it attacked with and whom (`attackedPower`, `attackedPlayers`, and by creature `lastCombat`; asked by `Quantity` `yours`); `StopPrefs` holds the per-step stops, "pass until" and the commander auto-answer.
- **`TurnState`** adds `tbaDone`, `extraTurns` and `startingPlayer` (and, all optional, `extraTurnRiders`, `extra`, `extraPhases`, `extraPhase` and `skips`: `turnOrder.ts`); `CombatState` adds `attackersDeclared` and `blockersDeclared`.
- **Designations** (all optional, absent until used): `GameState.monarch` is the seat of the monarch (CR 726); `PlayerState.designations` holds `'cityBlessing'` (CR 702.131c) and `'enduringStory'` (CR 702.195b). An emblem (CR 114) is an object of kind `emblem` in `zones.command` with its abilities in `copyOf`.
- **`ReplacementEffect`** is `event`, `match` (`EventFilter`) and `apply` (`ReplacementOutcome`); `ReplacementIR` in `ir.ts` has the same three. Effects, replacements and delayed triggers carry a duration and the turn they began.
- **`Task`** (the agenda) is a tagged union: `mulligan`, `beginGame`, `turnBasedAction`, `declareAttackers`, `declareBlockers`, `combatDamage`, `cleanup`, `endStep`, `cast` (one per 601.2 sub-step), `pay`, `resolveTop`, `putTriggers`, `sbaChoice`, `move`, `loopStopped`, and `custom` for later stages. Every task has a `stage` counter and a JSON `memo` private to its module.
- **`PromptGroup`** has no `task` index: while prompts are waiting, the task on top of the agenda is the one that takes the answers (`agenda.ts`).
- **Prompt bodies:** `choosePlayer`, `chooseColor`, `chooseNumber` and `chooseType` are four typed bodies; `orderTriggers` lists pending-trigger ids with their text; `assignDamage` lists recipients with the lethal amount of each; `mulligan` and `bottom` carry the hand size and the cards.
- **Events** add `created`, `fizzled`, `mana`, `attach`, `control`, `priority`, `pass`, `landPlayed`, `mulligan`, `gameOver`, `loop` and `cancelled`; a `zone` event also carries the owner's seat, the cause of the move and a `batch` number shared by objects that moved at the same time.
- **Settled at integration:** `CombatAttacker.target` is `Target | null` (null: its planeswalker left, CR 506.4c) beside a kept `defender` seat; `GameObject.commanderStays` is the owner's "no" to CR 704.6d (per-object rule markers are typed fields, `chosen` is card data only); `ContinuousEffect.cda`; `DelayedTrigger.created` (the event seq it was made at); `StackAbilityInit.sourceLki`. There is no setting that switches a state-based action off: CR 704.5i applies as written.

```ts
type Seat = number;            // 0..3
type ObjId = string;           // random, from state RNG; new on every zone change (400.7)
type CardKey = string;         // a physical card, stable for the whole game (commander, tax, damage)

interface GameState {
  v: number;                   // bumps on every applied action; clients send it back (stale-click guard)
  rng: RngState;
  seats: number;               // 2..4, seating order = turn order (806.3: random seating optional)
  players: PlayerState[];
  cards: Record<CardKey, PhysicalCard>;
  objects: Record<ObjId, GameObject>;          // everything in every zone, incl. stack abilities, emblems
  zones: {
    library: ObjId[][]; hand: ObjId[][]; graveyard: ObjId[][];   // per player (400.2)
    battlefield: ObjId[]; stack: ObjId[]; exile: ObjId[]; command: ObjId[];  // shared (stack top = last)
  };
  turn: TurnState;
  effects: ContinuousEffect[];                 // from resolved spells/abilities and fixes; statics are derived
  replacements: ReplacementEffect[];           // non-static ones (e.g. "if it would die this turn, exile it")
  delayed: DelayedTrigger[];
  pendingTriggers: PendingTrigger[];           // triggered, not yet on the stack (603.3)
  agenda: Task[];                              // the resumable work queue (see 2.1)
  pending: PromptGroup | null;                 // what the game waits for, besides priority
  events: GameEvent[]; eventSeq: number; triggerCursor: number;
  nextTimestamp: number;                       // 613.7
  result: null | { winners: Seat[]; draw: boolean };
}

interface PhysicalCard {
  key: CardKey; owner: Seat; def: DefKey;
  commander: boolean;                          // 903.3: an attribute of the card, survives zone changes
  castsFromCommand: number;                    // 903.8 tax = 2 * this, per commander (702.124d)
  obj: ObjId | null;                           // the object currently representing it
}

interface GameObject {
  id: ObjId;
  kind: 'card' | 'token' | 'spellCopy' | 'ability' | 'emblem';
  card?: CardKey; tokenDef?: TokenDef;         // tokens: defined by the creating effect (111.4, 111.10)
  owner: Seat; controller: Seat;
  face: 'front' | 'back';                      // 712
  copyOf?: CopiableValues;                     // layer 1 (707.2); otherwise from def or token
  status: { tapped: boolean; faceDown: boolean; phasedOut: boolean };   // 110.5 status
  counters: Record<string, number>;            // 122
  damage: number; deathtouched: boolean;       // 120.3, 704.5g/h
  timestamp: number;
  controlSinceTurn: number;                    // 302.6 summoning sickness
  attachedTo?: ObjId | { player: Seat };
  revealedTo: Seat[] | 'all';                  // explicit reveals / looks (701.20)
  // stack-only:
  stack?: StackData;
  chosen?: { asEnters?: Record<string, unknown> };   // "as ~ enters, choose a color" (614.12)
}

interface StackData {
  source: ObjId | null; sourceLki?: Derived;   // 113.7a: independent of source
  abilityRef?: { def: DefKey; face: number; index: number } | { manualText: string };
  controller: Seat;
  modes?: number[]; x?: number; targets: TargetChoice[][]; paid: PaidRecord;
  castFrom?: ZoneName;
  confidence: Confidence;                      // decides auto vs confirm vs by hand at resolution
  bindings: Record<string, ObjId | Seat | number>;    // "that creature", "the sacrificed creature's power"
}

interface PlayerState {
  seat: Seat; life: number; poison: number; counters: Record<string, number>;
  pool: ManaUnit[];                            // 106.4
  landsPlayed: number; landDrops: number;      // 305.2 (rule mods can raise)
  drewFromEmpty: boolean;                      // 704.5b
  commanderDamage: Record<CardKey, number>;    // combat only (903.10a)
  mulligans: number; kept: boolean;
  status: 'playing' | 'lost' | 'left'; lossReason?: string;
  stops: StopPrefs;                            // part of state: auto-pass must be deterministic for replay
  yields: string[];                            // "always yield to this ability" keys
}

interface ManaUnit { type: 'W'|'U'|'B'|'R'|'G'|'C'; snow: boolean; source: ObjId | null; artifact?, treasure?, creature?, basicLand?: true; restriction: SpendRestrictionIR | null }

type Step = 'untap'|'upkeep'|'draw'|'main1'|'beginCombat'|'declareAttackers'|'declareBlockers'
          |'firstStrikeDamage'|'combatDamage'|'endCombat'|'main2'|'end'|'cleanup';
interface TurnState {
  number: number; active: Seat; step: Step;
  priority: Seat | null;                       // null: no one (untap, most cleanup, mid-resolution)
  passes: Seat[];                              // passed in succession since the last action (117.4)
  combat: CombatState | null;
  extraCleanup: boolean;                       // 514.3a
}
interface CombatState {
  attackers: { id: ObjId; target: Target | null; defender: Seat; blockedBy: ObjId[]; blocked: boolean }[];   // target null: 506.4c
  blockers: { id: ObjId; blocking: ObjId[] }[];
  firstStrikeStep: boolean;                    // 510.4
  dealtFirstStrike: ObjId[];
}

type Layer = '1'|'2'|'3'|'4'|'5'|'6'|'7a'|'7b'|'7c'|'7d';
interface ContinuousEffect {
  id: string; layer: Layer; timestamp: number;
  source: ObjId | null; controller: Seat;
  affected: { locked: ObjId[] } | { filter: ObjectFilter };   // 611.2c locks the set for resolved effects
  modify: Modification;                        // setPT, addPT, addTypes, setColors, addAbilities, removeAbilities, control…
  duration: 'untilEOT' | 'untilYourNextTurn' | 'whileSource' | 'whileAttached' | 'permanent' | { untilStep: Step };
  origin: 'resolved' | 'fix';
}
interface ReplacementEffect {
  id: string; source: ObjId | null; controller: Seat;
  event: 'zoneChange' | 'damage' | 'enter' | 'draw' | 'counters' | 'token' | 'life' | 'skip';
  match: EventFilter; apply: ReplacementIR; optional: boolean;
  self?: true;                                 // self-replacement (614.15, 616.1a)
  repeatable?: true;                           // 903.9b exception to 614.5
}
interface DelayedTrigger { id: string; controller: Seat; source: ObjId | null; when: TriggerIR;
  effect: EffectIR; bindings: StackData['bindings']; once: boolean; confidence: Confidence }

interface GameEvent { seq: number; vis: 'public' | Seat[]; e: EventBody }   // vis gates log/cues
type EventBody =
  | { k: 'zone'; from: ZoneName; to: ZoneName; old: ObjId; new: ObjId | null; card?: CardKey; lki: Derived }
  | { k: 'cast' | 'activate' | 'trigger'; obj: ObjId } | { k: 'resolve' | 'countered'; obj: ObjId }
  | { k: 'damage'; src: ObjId; to: ObjId | Seat; n: number; combat: boolean; commander?: CardKey }
  | { k: 'life'; seat: Seat; delta: number } | { k: 'draw'; seat: Seat; n: number }
  | { k: 'tap' | 'untap'; obj: ObjId } | { k: 'counters'; obj: ObjId | Seat; kind: string; delta: number }
  | { k: 'attack'; obj: ObjId; target: Seat | ObjId } | { k: 'block'; obj: ObjId; attacker: ObjId }
  | { k: 'step'; step: Step; turn: number } | { k: 'lost' | 'left'; seat: Seat; why: string }
  | { k: 'shuffle'; seat: Seat } | { k: 'reveal'; to: Seat[] | 'all'; objs: ObjId[] } | { k: 'fix'; seat: Seat; op: FixOp };
```

**Prompts.** Every prompt is serialisable. Every prompt has a `default` that is always legal, so a deadlock is impossible.

```ts
interface PromptGroup { order: 'sequential' | 'parallel'; prompts: Prompt[]; answers: (Answer | null)[]; task: number }
interface Prompt {
  id: string; seat: Seat; for?: ObjId; title: string;   // title is public-safe text
  body: PromptBody; default: Answer; private: boolean;  // private: options shown to seat only
}
type PromptBody =
  | { k: 'mulligan' } | { k: 'bottom'; n: number }                            // 103.5
  | { k: 'targets'; reqs: TargetReq[]; legal: Candidate[][] }                 // 601.2c
  | { k: 'modes'; min: number; max: number; texts: string[] }                 // 601.2b, 700.2
  | { k: 'x'; max: number | null }                                            // 107.3a
  | { k: 'divide'; total: number; among: Candidate[] }                        // 601.2d
  | { k: 'pay'; cost: CostIR; plan: PaymentPlan | null }                      // 601.2g-h
  | { k: 'orderTriggers'; items: ObjId[] }                                    // 603.3b
  | { k: 'attackers'; options: { id: ObjId; targets: (Seat | ObjId)[] }[]; must: ObjId[] }   // 508.1
  | { k: 'blockers'; options: { id: ObjId; canBlock: ObjId[]; maxBlocks: number }[] }       // 509.1, 802.4
  | { k: 'assignDamage'; attacker: ObjId; order: ObjId[]; lethal: Record<ObjId, number>; total: number; trample: boolean }   // 510.1c
  | { k: 'replacement'; options: string[] }                                   // 616.1
  | { k: 'commanderToCommand'; obj: ObjId; from: ZoneName }                   // 903.9b, 704.6d
  | { k: 'yesNo'; text: string }                                              // "you may"
  | { k: 'chooseObjects'; from: ObjId[]; min: number; max: number; text: string }   // discard, sacrifice, search
  | { k: 'choosePlayer' | 'chooseColor' | 'chooseNumber' | 'chooseType'; options: unknown[] }
  | { k: 'outside'; filter: ObjectFilter; max: number; text: string; identity: Color[]; exile?: ObjId[] }   // 400.11b
  | { k: 'legend'; objs: ObjId[] }                                            // 704.5j
  | { k: 'confirmReading'; obj: ObjId; explained: string }                    // partly understood: apply or by hand
  | { k: 'resolveByHand'; obj: ObjId; text: string };                         // the manual fallback (§2.6)
```

**The CR sections each layer implements:**
- 100-122: `state`, `zones`, `rng`, `costs`, `mana`, `targets`, `priority`, `effects/*`.
- 400-408: `zones`, `stack`, `commander`.
- 500-514: `turn`, `combat`.
- 601-616: `casting`, `stack`, `triggers`, `continuous`, `layers`, `replacement`.
- 700-704: `keywords`, `effects`, `sba`.
- 712: the face handling in `zones`/`characteristics`, plus a manual transform fix.
- 710: a flip card is a card with a lower half (`CopiableValues.lower`, from the linked entry of a card whose layout is `flip`).
  Flipping sets `status.flipped`, once and for all; colors and mana cost stay the card's, and a copy is not flipped (707.2).
  The manual transform fix flips it, or puts it right again.
- 800-806: `multiplayer`, `combat`.
- 903: `commander`, `mulligan`.

---

## 2. The engine loop

### 2.1 Apply and advance

```ts
apply(state: GameState, lib: CardLibrary, seat: Seat, a: Action, v: number):
  | { ok: true; state: GameState; events: GameEvent[]; final: boolean }
  | { ok: false; reason: string; fix: FixOp | null }   // fix = the "Do it anyway" equivalent
```

1. If `v !== state.v`, refuse ("the table changed").
2. `draft` is a deep copy of `state` (its events are shared, not copied: they never change). Validate the action for `seat` against `draft`. The actor must be one of these:
   - the priority holder, for cast/activate/pass/playLand;
   - the seat of the head prompt (or of any parallel prompt), for `answer`;
   - the player whose loop was noticed, for `loop` (section 2.7);
   - anyone, for `fix`, `concede` and `setStops` (one that only starts or stops a "pass until" is also taken with an older `v`: `takesLate`);
   - mana abilities follow 605.3a.
3. Mutate `draft`, then call `advance(draft)`, refresh a waiting `pay` prompt's proposal (`costs.refreshPayPrompt`: the payer may have made mana), and return. Any exception throws `draft` away and comes back as a refusal; this is the same pattern as `Game.applyMessage`.
4. `final` is true when the action drew, shuffled, revealed, looked, mulliganed or showed a hidden card, or when chance decided something (a coin, a die, a choice at random). It plays the role of `showedHidden` and `FINAL` in `game/undo.ts`. It is decided from the events, not from the generator's state: new object ids and prompt ids use the generator on almost every action. What no event tells, a card somebody may look at from now on (a face-down permanent under a new controller, a top card, revealed hands), is found by comparing what each seat knew before and after (`learned.ts`); this alone does not keep a fix from being made during a cast.

`advance` is the only driver. Continuations are **data** (`agenda: Task[]`), never closures, so state stays JSON. Undo, golden replays and the "JSON round trip" property all depend on this.

A task that needs a decision calls `ask(state, prompts, continuation)` (`agenda.ts`): the continuation task goes on the agenda and `state.pending` is set. When every answer is in, `advance` pops the continuation, which calls `takeAnswers(state)`. `contracts.ts` `TASK_OWNER` says which module's `runTask` handles each task kind. One consequence: `zones.moveObject` can return `deferred` when a commander's owner must first choose (903.9b); the move then completes from a `move` task.

```
advance(s):
  loop
    if s.result: return
    if s.pending has unanswered prompts: return                  // wait for answers
    if s.agenda not empty: runTask(s, s.agenda.pop()); continue  // a task may set s.pending
    if s.turn.priority === null: stepTurnBasedActions(s); continue   // untap etc. (703)
    // 117.5: before anyone gets priority
    repeat { performSBAs(s) } until none                         // 704.3, single event each pass
    if putPendingTriggers(s) pushed prompts or tasks: continue   // 603.3b, APNAP order prompt
    if anything changed in this loop: continue
    if autoPass(s, s.turn.priority): passQuietly(s); continue    // stops/yields (733); no event
    emit 'priority' if the holder changed or anything happened
    return                                                       // a human has priority
```

`recordPass` does the 117.4 step. If everyone still in the game has passed in succession, it either pushes `resolveTop` or pushes `endStep`. Ending a step empties pools (500.5), expires effects (500.4) and moves to the next step.

A seat is never passed for while its own spell or ability is on top of the stack, unless it set "pass until" or yields to that ability (CR 117.3c). Automatic passes emit nothing; a player's own `pass` emits `pass`.

**"Pass until"** (`StopPrefs.passUntil`, `passing.ts`): `myTurn` lasts until the player's own next turn begins, `endOfTurn` until that turn ends. Both wait at an opponent's spell or ability (if `onOpponentStack` is on), at an attack on the player and at every question, and go on once that is passed or answered. `change` ends at the first such thing, or at a trigger of the player's own. What was on the stack when the button was pressed is passed by. A loop that never ends still asks whoever could stop it (`loops.mustBeAsked`).

**A guard on every loop.** At most 500 rounds run within one step (a new step starts the count again, so a table that passes for many turns never trips it). If the cap is hit, or the same state hash repeats in rounds 25 to 56 (a do-nothing mandatory loop, 104.4b), automation stops. The active player then gets a `resolveByHand` prompt: "The engine stopped a loop. Fix the board or declare the game a draw."

### 2.2 Validating player actions

- **`cast {card, face?}`** checks that the card is in a zone the caster may cast from: hand, the command zone if it is their commander (903.8), or a zone allowed by a rule mod. It also checks timing: sorcery speed (stack empty, own main phase, 307.1) unless the card is an instant or has flash.
  - The card then moves to the stack (601.2a), and the agenda gets the 601.2b-i sub-tasks. Each sub-task may raise a prompt: modes, X, targets, divide, pay.
  - `cancel` at any point before 601.2i rolls back to the snapshot taken when casting started (734.1). Mana abilities activated in between are reversed too. The event history is not rolled back: the undone events stay, a public `cancelled` event follows them, and triggers skip them. A client drops what it showed for the cancelled object.
- **`activate`** runs the same sequence through 602.2. Loyalty abilities follow 606 (sorcery speed, once per turn).
- **`playLand`** is a special action (116.2a, 305.2) and requires `landsPlayed < landDrops`.
- **Mana abilities** (605) resolve at once, also inside a `pay` prompt (605.3a). They are refused if a {T} creature is summoning-sick (302.6).
- **`answer {promptId, answer}`** is checked by `prompts.validate()`. An illegal answer is refused with its reason; nothing deadlocks, because the default is always legal and the fix tool always exists.
- **`fix`** is never refused for being "illegal". It is only refused for hidden-information reasons: you cannot name a card id you cannot see, the same rule as `ownCard()` in `game/cards.ts`.

### 2.3 State-based actions and triggers

**SBAs** (`sba.ts`) are pure "find all", then "apply all at once" as one event (704.3). The core set, to which section 6 adds battles, Sagas and Roles:
- 704.5a, b, c (players losing at 0 life, after drawing from an empty library, at ten poison);
- 704.5d (tokens), f, g, h (toughness and lethal or deathtouch damage), i (planeswalker loyalty);
- 704.5j (legend rule, as a prompt), m and n (attachments), q (+1/+1 and -1/-1 counters cancel);
- 704.6c (21 commander damage) and 704.6d (a commander in graveyard or exile, as an owner prompt).

Indestructible (702.12) stops "destroy" but not 704.5f.

**Triggers** (`triggers.ts`) scan `events[triggerCursor..]` against:
- triggered abilities of objects: for leaves-the-battlefield triggers, the objects as they existed just before (the LKI held in `zone` events, 603.10);
- delayed triggers (603.7);
- built-in rule triggers.

The intervening "if" is checked when the ability triggers and again on resolution (603.4). Each trigger becomes a `PendingTrigger`. At the next priority check, `putPendingTriggers` groups them by controller in APNAP order. A controller with two or more gets an `orderTriggers` prompt; the default is the order the triggers happened. There is no prompt when all of them are one ability of one permanent that says nothing of what triggered it, or the same ability of several objects that says nothing of its source either: any order is the same. Triggers of different objects that still read alike are named by their object. Then the two-part 603.3b ordering applies.

### 2.4 Prompts and simultaneous decisions (101.4)

A `PromptGroup` is either sequential or parallel:
- **Sequential** prompts are asked in APNAP order, active player first. Later seats see earlier public answers (101.4b). If a later answer creates a choice for an earlier player, the agenda pushes a fresh group (101.4d).
- **Parallel** is allowed only when the choices are hidden from each other (101.4a: "each player discards a card", each player choosing a card from hand), so the order cannot matter. All seats answer at once, and the group completes when every answer is in. This roughly quarters the waiting in 4-player games.

Specific procedures:
- **Mulligans** (103.5): declarations go in turn order from the starting player, then all mulligans happen at once, then the cycle repeats. Bottoming cards is a parallel `bottom` prompt.
- **Blockers** in multiplayer (802.4): each defending player declares in APNAP order.
- **Replacement choice** (616.1): the affected player chooses (or the owner, if there is no controller), except where one order is plainly better for them (`plainlyBetter.ts`); several players choose in APNAP order.
- **Damage assignment** (510.1c-d): one prompt per attacker with two or more blockers or with trample. The default is lethal damage to each blocker in listed order, then the rest to the last blocker or, with trample, to the player.

### 2.5 Mana and payment

**Real pool.** `PlayerState.pool` holds `ManaUnit`s that record their source, what it was as it made the mana (an artifact, a Treasure, a creature, a basic land; `mana.ts` `madeBy`) and any spending restriction. The pool empties at the end of every step (500.5).

**Mana abilities as data.** Basic land types give intrinsic abilities (305.6), with no text reading needed. Other mana abilities come from the IR, read from card text or given as data in tests.

**A mana ability with X in its cost** ("{T}, Remove X storage counters from ~: Add X mana in any combination of colors", 107.3, 605.3): the `manaAbility` action queues the `xMana` task of `mana.ts`, which asks for X (0 to the counters there are) and then for the mana, pays and adds it at once. It is offered with priority only, never tapped by a payment plan, and refused while a payment is open (cancel, activate it, pay from the pool).

**A mana ability that does more** ("{T}: Add {B} or {G}. ~ deals 1 damage to you", 605.1a: no target, it could add mana, no loyalty ability, and neither its cost nor its effect moves a card to or from a library) carries out everything it says at once, without the stack, also while a cost is being paid (605.3a-b; `manaRider.ts`). A payment plan uses such a source only after the free ones, takes as little life as it can, never deals the player their last damage, and leaves a rider that draws, looks or rolls to the player. One that would ask a question is refused while a payment is open. What the quick path cannot do (a creature to sacrifice, X tokens to tap, mana in the cost together with a rider) is activated step by step like any ability (`slowMana`, the `activate` action, with priority only) and still resolves at once.

**`payment.ts`: a concrete planner.**
- It is a small backtracking search over the pool plus the untapped, legally activatable mana abilities, and it returns `PaymentPlan { taps: {source, ability, choice}[]; fromPool: number[]; life: number; x?: number }`.
- Preference order: pool mana first; sources with a single colour before flexible ones; lands before creatures; avoid sacrifice sources (Treasure) and Phyrexian life unless they are the only way.
- It makes no more mana than is needed where it can: a source of two for one leftover symbol gives way to a source of one that costs no more to use (106.4).
- A mana ability that takes nothing but counters, or nothing but life, is planned as often as there are counters or life for it, never the last life (118.3); every other source is used once.
- Nothing pays twice (118.3): the mana is made first (601.2g), and what that leaves has to pay the rest of the cost (601.2h). `payTogether` in `costs.ts` looks for a plan that does, for what is offered, the proposal and payments inside effects; `payCost` makes the mana on a copy first and refuses a plan that uses up what another part needs. A creature tapped for mana can still be sacrificed. After 60 plans without an answer the payment is offered but not proposed, and the payer makes the mana by hand.
- For a spell that counts the colors of mana spent on it (sunburst 702.44a, converge), the plan with the most colors is proposed among those that tap no more and cost no more.
- It handles hybrid, two-generic hybrid, Phyrexian (keeping the bare `{P}` meaning from `manaCost.ts`), snow, X and commander tax (903.8), and the cost changes coming from rule mods (601.2f). Those are counted, not written out (`change` in `costs.ts`); a spell or an attack that then still costs more than 1000 symbols besides generic mana is never made cheaper: it is not paid automatically, and the refusal offers to do it by hand. (Reductions of colored mana only, where they would have to take hybrid or Phyrexian symbols, are not counted in first.)
- **Reuse:** `packages/shared/src/affordability.ts` `evaluateCast()` stays the quick feasibility check behind legal-action highlights. The engine builds `SourceProfile`s from its own mana abilities, so highlights and payment use one model. Its `Requirement` expansion (`resolveCost`) can be exported and reused by the planner.
- **Override:** the `pay` prompt shows the proposed plan. The player can accept it, or tap sources by hand (each tap is a `manaAbility` action that fills the pool) and then "pay from pool". Partial payment is not allowed (601.2h), so the prompt stays open until the cost is covered or the cast is cancelled. A cost that cannot be paid as things stand is asked with `plan: null`, and `defaultAnswer` for it is `cancel`. A cost with no mana in it (`{T}`, life, a sacrifice already chosen) is paid without a question.

**`manaSources.ts` is an oracle:** `text/fixtures.node.test.ts` checks the compiler's mana abilities against it.


### 2.6 "Resolve by hand"

When a stack object resolves and its confidence is:
- **understood:** it resolves automatically (`effects.ts`). Every automatic outcome is logged and can be corrected with fix. A step whose amount or object the engine cannot work out at that moment falls back to a by-hand prompt for that step alone. That holds for the lookups too: a step that speaks of "defending player", "that player" or a named thing the engine cannot place (as opposed to: placed, and nobody is there) sets `Run.blind`, and the driver asks for that step by hand instead of skipping it.
- **Nothing is skipped in silence.** When the instructions of a spell or ability (automatic or by hand) leave the game exactly as it was, the public event `noEffect` says so in the log ("X changes nothing as it resolves. If it should have, use a fix."). Often that is right (nothing to destroy, X is 0); when it is not, the table sees it at once. `textCardsEffect.test.ts` plays every spell and enters ability of the random games' text cards on a board where it has something to do and fails on that event; `properties.node.test.ts` checks the same on whatever the random games play.
- **partly understood:** a reading whose instructions were all read but whose doubt lies elsewhere (a choice the card makes as it enters that the engine does not follow, a rule flagged by the layers). The controller gets `confirmReading` first, with **Apply** and **Resolve by hand**; the engine setting `trustPartial` skips that confirmation (off, and no room turns it on). The reader never produces a reading that mixes read steps with unread words (see "The whole-line rule" in 3.1); an ability given as data may still hold a `manual` step, which is then asked by hand in its place with that step's words.
- **not understood:** the controller gets `resolveByHand`, which shows the whole printed line (for a spell, the card's whole text). While it is pending:
  - the controller may use the manual verbs on any **public** object, logged as "resolving X by hand: …";
  - then they press **Done**.

  The manual moves go through `zones.ts`, so dies and enters triggers, commander replacement and SBAs all still happen. After Done, an instant or sorcery card goes to the graveyard and a permanent spell enters the battlefield (608.3).

Things the engine never sees:
- **A triggered ability whose trigger it cannot read** never goes on the stack automatically. The players carry it out with fixes; the fix `addStackItem` puts an item with its words on the stack.
- **A static ability it cannot read** is ignored by the engine. Its effect is applied with fix (for example "add +1/+1 to these until end of turn").

---

### 2.7 The loop shortcut (`loops.ts`, CR 733.2)

- **Noticing.** Each accepted action of a step is remembered in `GameState.loops`, by what its objects are rather than their ids, with the table after it as counts. When the last actions are three equal rounds (at most 40 actions each) and every count moved by the same amount each round, it is a loop. The rounds are equal when the same things were done in them, in any order (`alikeRounds`): passes, payments and orders of triggers are not compared, since what they change shows in the counts. The last round is the one repeated. Only a loop that never ends by itself has to be the same action for action (`sameRounds`). Where the rounds do not compare (a different number of triggers left waiting each time, too many passes, rounds that grow), it is enough that the same things were done in the same proportion three times (`triedRound`; nothing but triggers on the stack, at most 60): on a copy the stack resolves, then one round is played, each thing resolving before the next. If that uses nothing up, it is the round offered (`found.round`), and when it is agreed to, the stack resolves first (`settle`). A pass changes nothing about it, so it is tried once for each thing done. Life may move either way; anything a round uses up (untapped permanents, counters, mana, cards in hand) means it is not one. A fix that changes only numbers of things (life, counters, a permanent more or less) is taken as made before all that is remembered (`corrected`): the next whole round played after it, or one tried out on a copy, can be offered, and a draw is asked about only after three rounds without a fix. Any other fix, a concession, a new step, and chance or hidden choices (shuffle, scry, coin, die) start the memory again; a cancelled cast leaves it as it was before. It is not offered when it makes another player draw. Loops that span steps (extra combats, extra turns) are not noticed.
- **Offering.** `SeatView.loop` goes to the player whose loop it is only, while they have priority. The `loop {id, times}` action proposes 1 to `max` repeats: 2^53 - 1 (the last whole number that is exact in JavaScript and JSON) when a round only moves numbers, up to as many tokens on the table (life and counts of permanents stop there too) or 1,000 mana in a pool when it makes those, as often as the library has the cards when it moves cards (of several that are only milled, the biggest), and only until 500 effects are on the table when each round leaves one that counts by itself (those two are played one by one, in parts, until done or until a fix, an undo or somebody leaving ends it). The number is that player's alone.
- **Agreeing.** Every other living player gets a parallel `yesNo` prompt with `body.loop`. Yes lets it run (the default, which computer players and the timers give). A no is a wish to respond, at once or, with `after`, once the loop has run that often (CR 733.2b). The fewest anyone said are repeated (none for a plain no, which ends the asking), and the next round is played only as far as that player's next priority, where no setting of theirs passes for them; everyone who said that number gets theirs.
- **Carrying out.** The recorded actions are played through the ordinary path. An object that is gone is replaced by one of the same look (size, counters, attachments), else by one the loop made since, never by another that only shares its name. A library that is milled empty is left out from then on, and the others go on (`ranOut`). It stops, with a log line, when the game ends, a player goes out, an action is refused (back to the start of that round), a new question comes up, chance comes in, or a round comes out differently. It is played in parts: `apply` plays the first, the caller asks `goOn(state, lib)` for the rest (`rooms.ts` does, on a timer). Meanwhile nobody may act; a fix, a concession or an undo ends it.
- **Counting rounds.** When more than 500 repeats are asked for, or a round makes tokens or mana, most are counted instead of played (`leap`): two rounds are played to see which numbers move (life, poison, counters, damage and the turn's own counts), the rest is added up, and two more rounds are played to see that they still come out the same. If not, fewer are counted, so a condition that starts to hold on the way ends the loop where it does. The remembered tables are moved along by what was counted (`catchUp`), so that the next offer is one round again. A life total is never counted past zero, so the round that ends a player is played. Tokens are told apart by what they were made as, not by name alone, so a loop whose tokens grow is played and not counted. Where counting is not possible the rounds are played one by one, 10,000 at most, in parts that get shorter as the table fills up (`weight`). The lists of what happened this turn (which creatures died, say) get no entries for counted rounds; the totals are right.
- **Folding (`folding.ts`).** What resolved effects leave behind is made one while rounds are counted, or each round would be slower than the last: amounts (+1/+1 until end of turn, "prevent the next 1 damage", regeneration shields, additional land plays) are added up, and of what says no more the second time (a keyword, a color, a type, a fixed size, "can't be blocked") the newest is kept. Delayed triggers, granted abilities that trigger, and switches of power and toughness each count by themselves and stay apart. A new kind of effect stays apart until it is named there.
- **Events.** Only the lines that matter are told (the proposal, answers, result, players going out), not every round, so match statistics do not count the repeated rounds.
- **A loop that never ends (104.4b).** Triggers that go round by themselves and bring nobody closer to losing make a draw unless somebody stops them, so everyone is asked (`askDraw`), also where all settings pass (`quietlyEndless`). Who can stop it says so, at once or `after` so many more rounds; the fewest anyone said are repeated, with `hold` keeping every setting from passing meanwhile. That player acts first; `LoopTrack.stops` then gives everyone who can stop it each chance to act. When three more rounds go by and it still goes on, everyone is asked again (`offerDraw`), as often as it takes: who only thought they could stop it does not keep the game from its draw. Their word is never judged, since that would tell the others what is in their hand.
- **Undo.** The proposer's undo goes back to before the proposal, unless hidden cards were shown.
- **Making tokens.** The counted rounds make their tokens at once (`makeMore`), each with what speaks of it ("exile it at the next end step") and each like the newest one made the same way. Up to 100 are made one by one; past that 20 are, and one token stands for the rest.
- **Crowds (`gather` in `swarm.ts`).** More than 100 tokens on their own that are alike become a swarm and 20 others after an action that leaves the table at rest: no question, stack or combat. One that anything on the table speaks of stays apart. So do tokens whose static ability sets something of other permanents (a color, a base size): against another such effect the newest counts, and a swarm has one time stamp. `topUp` then keeps as many beside each swarm once those were used up (100 of tokens that make mana), for targets, convoke, crew and payments, which take tokens on their own: a payment of more mana than that needs some made by hand first.
- **Swarms (`swarm.ts`).** `GameObject.many` says how many tokens one object stands for (absent: one). An instruction that makes more than 100 tokens leaves one too. What counts permanents uses `tally`, never `length`. Things done to all (a sweeper, an anthem, attacking) happen to the whole; whatever names one permanent (a target, a cost, a block, a choice) first takes one out (`single`): it keeps the id, and the others get a new one. A player who must choose several is given that many to choose (`readyToChoose`; past 100 the rest comes off the biggest swarms), and so are targets, as they are chosen (`loosenTargets`), and blockers, one for each creature on the other side; of a swarm that has to block 100 do, and the rest may. Only a proliferate takes a chosen swarm whole (`whole` in the prompt). `swarmEqual.test.ts` plays each kind of effect on a swarm and on single tokens: add new wordings there. `swarmBig.test.ts` does it with a hundred thousand, a million and a billion, where the result is worked out from a few. `testing/swarmCheck.ts` does the same by itself with any card text: next to the tokens, printed on them, given to them, or cast. An ability triggers for each, as often as single tokens would up to 1000 of them (for damage, those that dealt some, each with what it dealt itself: `shares` of the event), each of the tokens it reads or does something to is taken out and has its own trigger (`apart` in `triggers.ts`). For more than that it is one pile, which says how many it is (below). A replacement effect, a prevention, a cost change or a land drop that each of a swarm was given counts once for each (`byAll` in `replace.ts`), a limit like "once each turn" too: as many as may still be saved from dying leave the swarm one by one, 100 at most (the log says so), and the rest is not saved. Where such an effect of a swarm meets another that it does not commute with ("plus 1" and "double"), the affected player puts all of the swarm's before the other or after it (CR 616.1), never some of them: the least and the most are always among the two. The uses of "do this only once each turn" are kept together for a swarm, divided when it is divided, and added up when tokens become one. What an ability says of "another" creature is counted for each of the swarm about all the others. Damage from a swarm makes a player lose life once for each token that dealt some (`shares` of the `life` event), so "whenever an opponent loses life" triggers for each, unless it says "one or more" or has a limit. No official ruling was found for life loss; it follows the one for lifelink (CR 702.15e). A trigger that does something to a whole swarm goes on speaking of every part when the swarm is divided before it resolves (`also1`, `self1`, ... in its bindings: `speakAlso`). The `separate` fix divides a swarm by hand; an attack or block being asked for is asked again with both parts.
- **Piles (`piles.ts`).** More than 1000 triggers of one ability at once are one object on the stack with `many`. Once everyone passes, one of them is peeled off and resolves with all that it sets off, so a chained trigger sees each event by itself. When the table then rests on the pile again and nobody did anything but pass and answer, the others follow (CR 733.2): counted with `leap`, like the rounds of a loop, where each changes the same numbers, up to where something on the table would make one different; played where not. What was answered for the first is answered for the others. A pile with one target may be given several, and is divided evenly among them. To counter, copy or target one of them takes one off, as with a swarm; who wants to act on the way divides the pile with the `separate` fix. Never counted are triggers that chance or hidden cards decide, those that each come out differently, and those that leave an effect of their own each: up to 10,000 are played (500 of the last kind), then the log says why the rest waits on the stack, and passing goes on with it. The same when one of them sets off something without an end. An ability done by hand is done once for the whole pile. A mana pool holds 1000. The work is done in parts, as that of a loop (`goOn`, `GameState.pileRun`). Tokens made meanwhile are gathered between two triggers (`since` of `gather`).
- **Draws.** A round of nothing but passes and forced choices that brings nobody closer to losing never ends (CR 104.4b). Everyone is asked: if all agree the game is a draw; one who can stop it gets priority instead. Rounds played by automatic passes are watched too (`quietlyEndless`).
- The guard of section 2.1 catches what these do not.

## 3. The card-behaviour layer

### 3.1 Ability IR (`ir.ts`)

```ts
type Confidence = 'understood' | 'partial' | 'none';
interface CompiledCard { def: DefKey; compilerVersion: number; faces: CompiledFace[]; notes: string[] }
interface CompiledFace { abilities: AbilityIR[]; summary: Confidence }
interface Span { line: number; from: number; to: number; text: string }
type AbilityIR = { conf: Confidence; span: Span; why?: string } & (
  | { kind: 'keyword'; kw: KeywordId; n?: number; cost?: CostIR; filter?: ObjectFilter }   // "Ward {2}", "Equip {3}", "Protection from red"
  | { kind: 'spell'; effect: EffectIR }                                    // instant/sorcery body
  | { kind: 'activated'; cost: CostIR; effect: EffectIR; mana: boolean; loyalty?: number;
      timing: 'instant' | 'sorcery'; limit?: 'oncePerTurn'; zone?: ZoneName }
  | { kind: 'triggered'; when: TriggerIR; ifCond?: ConditionIR; optional: boolean; effect: EffectIR }
  | { kind: 'static'; mods: StaticIR[]; cond?: ConditionIR; zone?: ZoneName }
  | { kind: 'replacement'; rep: ReplacementIR }                            // enters tapped / with counters / "instead"
  | { kind: 'deckRule'; rule: 'partner' | 'partnerWith' | 'anyNumber' | 'canBeCommander'; arg?: string }
  | { kind: 'unread'; text: string });                                     // conf 'none'

type CostIR = { mana?: CostSymbol[]; tap?: true; untap?: true; parts: CostPart[] };   // CostSymbol from shared/manaCost
type CostPart = { k: 'sacrifice' | 'discard' | 'exile' | 'returnToHand'; what: Selection; n: Quantity }
              | { k: 'life'; n: Quantity } | { k: 'removeCounters'; kind: string; n: Quantity } | { k: 'unread'; text: string };
interface EffectIR { steps: StepIR[] }
type StepIR =
  | { op: 'damage'; n: Quantity; to: Ref; from?: Ref } | { op: 'destroy' | 'exile' | 'tap' | 'untap' | 'sacrifice' | 'returnToHand' | 'counter'; what: Ref }
  | { op: 'draw' | 'discard' | 'mill' | 'scry' | 'surveil'; who: PlayerRef; n: Quantity }
  | { op: 'gainLife' | 'loseLife'; who: PlayerRef; n: Quantity } | { op: 'counters'; kind: string; n: Quantity; on: Ref; remove?: true }
  | { op: 'token'; spec: TokenSpec; n: Quantity; under?: PlayerRef; tapped?: true; attacking?: true }
  | { op: 'pump'; what: Ref; p: Quantity; t: Quantity; dur: Duration } | { op: 'grant'; what: Ref; abilities: AbilityIR[]; dur: Duration }
  | { op: 'control'; what: Ref; dur: Duration; who?: PlayerRef } | { op: 'exchangeControl'; a: Ref; b?: Ref } | { op: 'fight'; a: Ref; b: Ref } | { op: 'goad'; what: Ref }
  | { op: 'search'; who: PlayerRef; filter: ObjectFilter; to: ZoneName; n: Quantity; reveal?: true; tapped?: true }
  | { op: 'addMana'; choices: ManaChoice[] | 'anyColor' | 'commanderIdentity'; n: Quantity; restriction?: SpendRestrictionIR }
  | { op: 'modal'; min: number; max: number; modes: EffectIR[] } | { op: 'may'; who: PlayerRef; body: EffectIR; ifYouDo?: EffectIR }
  | { op: 'delayed'; when: TriggerIR; body: EffectIR } | { op: 'attach'; what: Ref; to: Ref }
  | { op: 'manual'; text: string };                                // the printed line, left to the players whole (the whole-line rule)
type Ref = { t: 'self' } | { t: 'target'; i: number; req: TargetReq } | { t: 'it' } | { t: 'bound'; name: string }
         | { t: 'each'; filter: ObjectFilter } | { t: 'enchanted' | 'equipped' } | { t: 'player'; p: PlayerRef };
type PlayerRef = 'you' | 'eachOpponent' | 'eachPlayer' | 'targetPlayer' | 'defendingPlayer' | 'controllerOfIt' | 'ownerOfIt';
interface ObjectFilter { types?: string[]; subtypes?: string[]; supertypes?: string[]; not?: ObjectFilter; colors?: Color[];
  controller?: 'you' | 'opponent' | 'any'; tapped?: boolean; other?: true; token?: boolean; power?: [cmp, number]; zone?: ZoneName; nameIsSelf?: true }
type Quantity = number | { x: true } | { count: ObjectFilter } | { stat: 'power' | 'toughness' | 'manaValue'; of: Ref } | { lifeOf: PlayerRef };
type TriggerIR = { ev: 'enters' | 'dies' | 'leaves' | 'attacks' | 'blocks' | 'dealsDamage' | 'dealtDamage' | 'cast' | 'step'
  | 'becomesTarget' | 'draws' | 'gainsLife' | 'mills' | 'tapped'; filter?: ObjectFilter; step?: Step; whose?: 'your' | 'each' | 'opponent'; combat?: true };
type StaticIR = { layer: Layer; affected: { filter: ObjectFilter } | Ref; modify: Modification } | { rule: RuleModIR };   // 613 vs 613.11
type Duration = 'untilEOT' | 'untilYourNextTurn' | 'whileSource' | 'permanent';
```

**Confidence:**
- An ability's confidence is the lowest of its nodes. A fully unmatched line is `unread`/`none`.
- **The whole-line rule.** Nothing of a printed line runs by itself unless every word of that line (reminder text aside) was read. A line with any unread word, a `manual` step, an unread cost part, an unread condition, a quoted ability that was not read inside an effect, or a reference nobody can place ("that creature" with two creatures it could be, `settleThat.ts`), becomes ONE by-hand step whose text is the printed line, with confidence `none` (`compile.ts finish` and `byHand`). What still happens for such a line:
  - *Costs are paid.* An activated ability keeps its cost, timing and restrictions; the engine takes the payment and then asks. It is never a mana ability (it uses the stack), so mana it should make is added by the player while it resolves.
  - *A trigger still triggers only when its event and its intervening condition were read whole.* Then the engine puts it on the stack at the right moment and asks. When the event was cut short (words between the event and its comma were not read, a missing comma with unread words after it) or the condition was not read, the ability is `unread` and never fires by itself: the players do it with the manual verbs. "For the first time each turn" is read only where it can mean nothing else (an event about the card itself, what it is attached to, a group, or what you do; and no condition).
  - *No target is chosen by the engine.* The players point at things as they carry the line out.
  - *A spell* with such a line resolves by hand as a whole (the lowest confidence of its lines), showing the card's text.
  - *Sentences of one printed line.* A sentence that starts its own trigger is an ability of its own only when it and its neighbours each read whole. A sentence that speaks of the one before it ("When you do", "this way", "that mana", "it", "that creature") is never split off; an unread sentence takes the whole printed line with it.
  - *Statics.* A static ability is judged by its own words; a quoted ability it hands out ("creatures you control have \"...\"") is a line of its own and may be by hand while the static still applies. Keyword lists are one ability for each keyword.
  - The guard `readWholeOrByHand` in `compile.ts` checks every ability that leaves the compiler, and `text/wholeLine.test.ts` runs it over invented wordings: an ability with unread words and an automatic step cannot be produced.
- **References.** "It" is what the instruction before acted on, or before any instruction the object of the trigger event. "That creature", "that land", "that spell" carry their noun while the text is read: when the noun fits what "it" would be, it stays "it"; when it does not, the one earlier target or event object the noun fits is named instead; with none or several the line is not understood (`text/settleThat.ts`, CR 608.2c). "Permanent card" is a card that is no instant and no sorcery (CR 110.4a). A word of the card's name becomes "~" only where it stands bare, never where it names a kind of thing ("for each Whelp you control").
- **Who is attacked, who is damaged.** "Attacks you", "attacks you or a planeswalker you control", "attacks a player", "attacks one of your opponents", "deals combat damage to you / an opponent / a player", "is put into your graveyard from the battlefield" are read (`TriggerIR.defender`, `whose`, `from`). "Enters tapped", "attacks enchanted player" and other events the IR cannot say stay unread.
- **The explanation says everything the reading does** (`explain.ts`): a payment that stops a counter, what X is, counters on a returned card, whose untap step, what an Aura is on. Where it cannot, that is a bug.
- A filler word the grammar skips (from a whitelist such as "then", "also", "just") costs nothing. An unknown word makes the line by hand (the whole-line rule).
- Target requirements are **never guessed**. If the target phrase is not understood, the whole ability is `none`, so automation never picks wrong targets.

### 3.2 Text-to-IR compiler (`text/`)

The pipeline, applied to every face of every card (custom sets, `cards.xml` and `tokens.xml` alike):

1. **`normalize.ts`**
   - Set reminder text aside (the same nested-parentheses rule as `manaSources.ts` `cleanLine`, and 903.4c / 207.2). For a keyword the engine knows, the reminder text is dropped. For a keyword it does **not** know (the group invents keywords and explains them on the card), the reminder text is the definition: compile it as the ability, and remember it as that keyword's meaning for cards that use the word without the explanation.
   - Turn curly quotes and dashes into plain ones, and "enters the battlefield" into "enters".
   - Replace the self-name with `~`: the full name, a name cut at a title break (reuse `isNameCutAtTitleBreak` from `manaSources.ts`), "this creature/artifact/…", and in a self-reference position "him/her/it".
   - Apply the **typo dictionary**, which is data. The sampled text has misspelled keywords and nouns.
   - The original span is kept for display.
2. **`split.ts`**
   - Split on lines first. Then split keyword lists ("Flying, haste", "Menace, Haste"), modal bullets under "Choose one —", and ability-word prefixes ("Name — When…": the label is dropped, 207.2c). Quoted granted abilities become nested parses.
   - On an instant or sorcery (`splitAbilities(lines, { spell: true })`) the lines under a "Choose one —" header are its modes with or without bullets, and a line that begins "Then" or speaks of "that creature" without saying which goes on from the line above. On a permanent every line stays an ability of its own, except that `compile.ts` joins such a line to the triggered or activated ability above it when the line reads as nothing alone.
3. **`lexer.ts`**: tokens for mana symbols (reusing `parseManaCost`), numbers and number words, `~`, words and punctuation.
4. **`grammar/*.ts`**: small typed parser combinators (`seq`, `alt`, `opt`, `many`, `word`, `slot`), with sub-grammars split by topic. A choice calls only the alternatives that can start with the next word, and a phrase wrapped in `remembered` is read once at each place, so make a grammar once at the top of its file and not inside a parser (`readerWork.test.ts` counts the work):
   - `cost.ts`: "{2}{R}, {T}, Sacrifice a creature:";
   - `filter.ts`: "nontoken creature an opponent controls", "another target Athlete you control";
   - `target.ts`, `quantity.ts`, `player.ts`, `duration.ts`, `condition.ts` ("as long as you control…", "if you control…");
   - `trigger.ts`: "When ~ enters", "Whenever a creature you control dies", "At the beginning of your upkeep";
   - `triggerEvents.ts`: more events ("you sacrifice a Treasure", "a card is exiled from a graveyard", "attack with three or more creatures") and "X or Y" lists of events; it is what `compile.ts` calls, and it falls back to `trigger.ts`;
   - `effect.ts`: a sentence is a sequence of effect clauses joined by ", then", "and", ".".
5. **`templates/*.ts`**: the **data-driven template table**. Each entry looks like:

   ```ts
   { id: 'etb-damage-target', pattern: 'when ~ enters, ~ deals {n:quantity} damage to {t:target}',
     build: ({ n, t }) => ({ kind: 'triggered', when: { ev: 'enters', filter: { nameIsSelf: true } }, optional: false,
       effect: { steps: [{ op: 'damage', n, to: t }] } }),
     examples: [['When ~ enters, it deals 2 damage to target tapped creature.', /* expected IR */]] }
   ```

   The pattern DSL has literal words, `(a|an|one)` choices, `[optional words]` and typed `{slot:grammar}` captures. `templates.test.ts` runs every entry's `examples` automatically, which gives one test per template for free. Templates are sorted by specificity (longest literal coverage wins).
6. **`compile.ts`**: `compileCard(card, overrides, options)`. It is pure and versioned (`COMPILER_VERSION`).
7. **`explain.ts`**: IR back to canonical English. It is used for confirm prompts, what the client shows of a reading, and round-trip tests: `compile(explain(ir))` must equal `ir`.
8. **`coverage.ts`**: compiles a list of cards and reports per-ability confidence, the top unread line shapes (with numbers replaced by a placeholder) and template hit counts.

**How to teach it more.**
1. Run the opt-in `text/realData.node.test.ts` with `COCKATRICE_DIR` set (`--silent=false` shows the
   coverage report). It fails only on compiler exceptions, never on percentages.
2. Take a frequent unread shape from the report, or an entry of `text/gaps.ts`.
3. Add the grammar or template with an invented example, the executor if the IR lacks one, and a test
   from text to game state.
4. Run it again and bring `text/gaps.ts` up to date.

### 3.3 Per-card overrides (export/import)

The "card-reading file" the host may load in the waiting room (`rulesOverrides`, `ui/rules/lobbyPanel.ts`). It holds for the whole room. The format is in `packages/rules/src/overrides.ts`, and the server validates it (mana overrides of the free table, `ui/overrides.ts`, are a different file):

```json
{ "version": 1,
  "cards":    { "<exact card name>": { "lines": { "2": { "as": "When ~ enters, draw a card." }, "3": { "manual": true } },
                                       "chars": { "pt": "3/3" }, "ignore": [4] } },
  "keywords": { "<group keyword>": "When ~ dies, create a Treasure token." },
  "typos":    { "permanant": "permanent" } }
```

- **Rewrite in engine English** (`as`) is the main path for non-programmers: the compiler rereads the rewritten line. `ir` (raw IR JSON) is allowed for advanced use.
- `manual: true` forces "by hand"; `ignore` drops flavour lines.
- `keywords` defines the group's invented keywords once, for every card that uses them.

### 3.4 Keywords (701/702)

The keywords the engine knows are the table in `keywords.ts`; what it carries out for each is in the
module list (1.1). Keyword abilities it does not have yet are in `text/gaps.ts`. A keyword the group
invents and explains in reminder text is read from the explanation (3.2).

**Alternative costs with a condition or a sacrifice** (`castWays.ts`): disturb (the back face, from the graveyard), sneak (only in the declare blockers step of your turn, whatever the spell; `casting.ts` `sneakWays`), prowl, surge, freerunning (what dealt combat damage this turn is in the turn's log) and emerge (one way for each creature that could be sacrificed). Madness is a move changed in `zones.ts` and a trigger from exile; entwine is a cost kept with the modes; level symbols are read by `text/compile.ts` like station symbols. Entwine where all the modes are two or more above the number said, and madness on a land, stay by hand.

**Left to the players for good:** banding, companion, attractions, stickers, subgames.

### 3.5 Tokens

- **Predefined tokens** (111.10: Treasure, Food, Clue, Gold, Blood, Powerstone, Map, Junk, …) are built-in `TokenDef`s compiled from their rules text.
- **Text-defined tokens** ("create two 1/1 white Soldier creature tokens with flying") get a `TokenSpec` from `grammar/token.ts`: P/T, colours, subtypes, types, keywords, a name defaulting to the subtypes (111.4).
- **Related links**: `Card.related` entries that are not transform links name tokens in the owner's database. The owner's client sends those defs with the deck (§5.2).
  - When a `token` step's spec matches a related token by name or subtype, that def (and its image) is used.
  - A token made from text is also named after the token entry in the room's library that is the very same token (`tokenDefs.ts`: name without "Token", types, colours, power and toughness, abilities compared as IR; the creating card's linked entries first, then its owner's, then anybody's). The token keeps the values the text gave it; the entry only tells clients whose picture it is: `ObjectView.def.entry`, with `def.made` (what it was made as) so that a client whose own database has the entry, when the room does not, finds it itself (`ui/rules/adapter.ts tokenEntries`). The stock tokens file links tokens to cards from the token's side (`<reverse-related>`), which the shared reader does not read, so for stock cards it is the client's own match that finds the picture.
  - A token entry sent by the fix window or the token menu carries its abilities, compiled from the entry's text by the sender (`ui/rules/translate.ts tokenAbilities`); a token typed by hand with a predefined name (Treasure, Food, Clue, ...) gets that token's abilities (`completeTokenDef`).
  - A related token with no matching text stays available in the fix and manual "Create token" menu.
- **Copies** ("create a token that's a copy of ~") use layer 1 copiable values (707.2; `copies.ts`, `copyValues.ts`).

---

## 4. Commander specifics (903)

| What | Rule | Behaviour |
|---|---|---|
| Setup | 103.2c, 903.6, 903.7 | Commanders go face up to the command zone; library shuffled; life 40 (103.4c, already `DEFAULT_SETTINGS.startingLife`); 7 cards drawn |
| Turn order | 103.1, 806.3 | Keep seat (join) order with a random starting player, as `lobby.ts start()` does; optional room setting "random seating" (806.3) |
| First draw | 103.8a / 103.8c | The starting player skips the first draw at any number of players, unless the room turns that off (`settingsFor` in the server's `settings.ts`). The rules say so for two players only |
| Mulligan | 103.5, 103.5c | London mulligan. **The first mulligan is free in multiplayer games (3-4 players)** but not in 2-player Commander (103.5c says "multiplayer"; the Brawl exception does not apply). `freeFirstMulligan` defaults by player count; the room setting `freeMulligans` overrides it |
| Commander tax | 903.8, 702.124d | `PhysicalCard.castsFromCommand`, per commander; added in 601.2f as generic mana |
| Zone-change replacement | 903.9b | Built-in `ReplacementEffect { repeatable: true }` (exception to 614.5) on hand/library moves; `commanderToCommand` prompt, default **yes** |
| Graveyard/exile return | 903.9a, 704.6d | SBA prompt to the owner, default yes. Seat preference "always move my commander" answers it automatically |
| Commander damage | 903.10a, 704.6c | Combat damage only, tracked per commander card (partners separately) in `commanderDamage[CardKey]`; SBA loss at 21 |
| Colour identity | 903.4, 903.4c-d | `colorIdentityOf()` from `shared/colorIdentity.ts`, plus back faces (903.4d); combined for partners (702.124c); established at game start (903.4a) |
| Deck legality | 903.5a-e | `commander.ts checkDeck()` returns **warnings only**, shown in the lobby: 100 cards; singleton except basics and "any number of cards named ~"; identity subset; basic land types (903.5d); commander is a legendary creature/Vehicle/Spacecraft or says "can be your commander"; partner pairing |
| Abilities from the command zone | 113.6, 903 | A static or triggered ability with `zone: 'command'` works while its card is in the command zone, and only there unless `alsoIn: ['battlefield']` says both (`ir.worksIn`): cost changes and the other rules about players and objects (`rules.ruleBoard`), changes to characteristics (`statics.ts`), triggers (`triggers.ts`). The text reader does not set these yet |
| Elimination | 800.4a-k, 104.3a | Concede at any time. Objects the player owns leave the game; their non-card stack objects cease to exist; objects they still control are exiled; control effects end; priority passes on (800.4a). Their turn continues without an active player (800.4j); their future turns are skipped (800.4k); "until your next turn" durations end when that turn would have begun (800.4m) |
| Game end | 104.2a, 104.4a | Last player standing wins; a draw if all lose at once |
| Players | 903.2, 806.2b | 2-4, `LIMITS.maxPlayers`; attack-multiple-players option (802) |

---

## 5. Integration

### 5.1 Server (`packages/server/src/game/`)

- `game/rulesApi.ts` is what `game.ts` asks of a rules host. The server injects the host, so `game.ts`
  never imports the engine.
- `game/rules/host.ts` is the host: each seat's card data, the library, the game, undo, leaving, and what
  each seat is sent (only `viewFor` and the events it may see). `game/rules/cards.ts` checks and reads
  the card data. `rulesClock.ts` answers for away players.
- The free table's messages (`move`, `tap`, `life`, ...) are refused in a running rules game. The client
  turns each into the engine action or `fix` that does the same (`ui/rules/translate.ts`), so the
  table's menus and drag and drop work in both kinds of room.

### 5.2 Protocol (`packages/shared/src/rulesProtocol.ts`)

The engine's `SeatView` is sent as it is in a `rulesView` message. A client sends its own cards' rules
data (`RulesCard`) in `rulesCards` chunks before its `deck`. Section 6, Stage 3, has every message and
the limits.

### 5.3 Undo with an engine

- **Snapshot undo is kept** (the state is JSON, so `clone` is cheap): one slot, for the seat that acted last, cleared as soon as another seat acts. **Passing priority counts as acting**, and `final` actions (draws, shuffles, reveals, RNG) clear the slot, as `FINAL` and `showedHidden` do today.
- **Cancel mid-cast** (734) is separate and always available until the spell becomes cast: back to the snapshot taken when casting started.
- **Fixes** are ordinary actions and can be undone the same way.
- **There is no multi-step rewind.** Players cannot unsee hidden cards; the fix tool is the escape hatch.

### 5.4 Client (`packages/client/src/ui/`)

The rules layer is in `ui/rules/` and does nothing at a free table.

- `feature.ts` hooks it onto the table; `controller.ts` holds the state and sends actions; `adapter.ts`
  turns engine objects into the table's cards.
- `rulesBar.ts` is the dock (steps, status, the big button, the pass buttons); `promptPanel.ts` and
  `draft.ts` the questions and the answer being built; `pay.ts` the payment; `stackPanel.ts` the stack;
  `arrows.ts` attacks, blocks and targets; `keys.ts` the keyboard; `cardRules.ts` clicks on cards.
- `lobbyPanel.ts` is the waiting room's part: the deck check, how the game reads each deck, the
  card-reading file.
- `stops.ts` sets where the game stops for a player. The defaults (`defaultStops` in the engine's
  `state.ts`): your main phases and declare attackers, the end step of other turns, whenever an opponent
  puts something on the stack, and when you are attacked.
- `fixPanel.ts` and `fixOps.ts` are the fix window, with every `FixOp` of `actions.ts`. **Go to a step**
  reaches any step of the turn, back as well as forward.
- `report.ts` and `reportDialog.ts` save a report about a card for whoever fixes cards.

---

## 6. What was built, stage by stage

### Stage 1: the engine core

**The public API** (`packages/rules/src/index.ts`), all pure functions over plain JSON:

| Function | What it does |
|---|---|
| `newGame(lib, setup, seed)` | A new game: commanders in the command zone, libraries shuffled, hands drawn, the first mulligan question waiting. `setup` is `{ decks: { commanders, cards }[] (def keys), settings, startingPlayer }`; `lib` is a `CardLibrary` from `makeLibrary(makeDef(...))`. |
| `apply(state, lib, seat, action, v)` | The only way a game changes. Returns `{ ok: true, state, events, final }` or `{ ok: false, reason, fix }`. Never mutates `state`; never throws for anything a player sent. `final` means the action cannot be undone (it showed hidden cards, or chance decided something). |
| `viewFor(state, lib, seat \| null)` | Everything one seat (or a spectator) may see: `SeatView`, with `myPrompt`, `myActions`, `waiting`. |
| `legalActions(state, lib, seat)` | What the seat can do now, as hints with labels. Everything offered is accepted. A cast or activation with a cost other than mana that cannot be paid (a sacrifice, a discard, life) is not offered, and `apply` refuses it with the reason; one that only lacks mana may be begun, as mana can be made while paying (601.2g). |
| `defaultAnswer(state, lib, seat)` | The action that moves the game on for that seat: its prompt's default, `cancel` for a cost it cannot pay, `pass` with priority; null when the game is not waiting for it. |
| `waitingOn(state)` | Who the game waits for, with text safe for everyone. Empty only when the game is over. |
| `describeEvent(state, lib, event, names)` | The public log line of an event, or null. |

Actions are `pass`, `playLand`, `cast`, `activate`, `manaAbility`, `cancel`, `answer`, `fix`, `concede`, `setStops` (`actions.ts`). Every event has a `seq` and a visibility (`'public'` or a list of seats); a server sends a seat the events it may see.

**What runs:** mulligans (free first one in multiplayer, London bottom); the turn structure with stops and silent auto-pass; land drops; casting from hand and the command zone with commander tax, X, modes and targets; a real mana pool, mana abilities and a payment planner whose proposal is the pay prompt's default; cancel; the stack; permanents entering; instants and sorceries resolved by hand; triggered abilities given as data (matched, ordered in APNAP order, put on the stack, resolved by hand); combat against several players and planeswalkers with flying, reach, haste, vigilance, first strike, double strike, deathtouch, lifelink, trample, menace, defender and indestructible; state-based actions (704.5a-d, f-j, m, n, q; 704.6c, d); the legend rule; commander damage, tax and the command-zone choice; losing, conceding and leaving in multiplayer; the layer system for effects in `state.effects`; the fix tool; per-seat views and log lines.

**Decisions made when the modules first ran together** are numbered in the header of `contracts.ts`; the ones a caller meets:
- A seat is not passed for while its own object is on top of the stack (it holds priority until it passes, or sets "pass until").
- Automatic passes emit no event. `priority` is emitted once, when the game comes to rest on a holder.
- Cancel keeps the event history and emits `cancelled`; event seqs are never reused.
- A pay prompt's proposal is refreshed after every action; `plan: null` means "cannot be paid now" and its way on is `cancel`.
- A question for a player who is out of the game is answered at once with its default.
- Who controls a permanent is always read after layer 2 (`controllerOf`).
- A planeswalker with no loyalty dies (CR 704.5i); there is no switch.
- A fix cannot move or name a card its player cannot see (look at the library first).

**Tests** (all in `packages/rules/src`, against the real modules; there are no fakes):
- Units per module, table-driven, with CR examples where the rules give one. `integration.test.ts` covers the points settled at integration.
- `e2e.game.test.ts`: one scripted four-player game from the mulligans to a winner.
- `golden.replay.test.ts`: a seeded 300-action game recorded in `__snapshots__/golden.txt` (log, events per seat, view hashes, the whole table every 50 actions). Update it on purpose with `-u` after reading the diff.
- `properties.node.test.ts`, `hiddenGames.node.test.ts`, `hiddenInfo.node.test.ts`, `allPass.test.ts`: random tables with fixes mixed in. Invariants after every action; every default validates; everything offered is accepted; control always comes back; seqs only go up; same seed and actions, same hashes; a JSON round trip mid-game changes nothing; defaults always reach a later turn and turn 20; no view, event or log line shows a seat a card hidden from it (an oracle on the internal state; it was checked to fail when `view.ts` shows every hand).
- `priority.loop.test.ts`: the loop guard, with loops made by wrapping two real functions (no Stage 1 card can loop).
- `swarmWordings.node.test.ts`: the card texts these tests use, a few each time, played with a swarm and with single tokens (`testing/swarmCheck.ts`): both have to come to the same.
- `perf.node.test.ts`: four players with 60 permanents each, 1,000 actions.
- The default run is small. `RULES_PROPERTY_RUNS=300 npm test` plays 300 games per property (several minutes).

**Costs measured** (this machine): about 0.7 ms per action early in a game, 2.7 ms on 240 permanents; a view about 0.25 ms early, 1.3 ms on 240 permanents. Nothing is cached from one state to the next.

### Stage 2: the text compiler

`compileCard` turns a card's text into the ability IR (section 3). A card reaches the engine as
`makeDef({ owner, card, extra })` in `library.ts`: `card` is the wire data, `extra` the abilities as IR.
Tests may fill `extra` by hand (`testing/scenario.ts`).

### Stage 3: server, protocol and client

#### The rules-room protocol

Types: `packages/shared/src/rulesProtocol.ts` (`RulesClientMsg`, `RulesServerMsg`, `RulesCard`, `RULES_LIMITS`, `RULES_PROTOCOL_VERSION` = 1). It is additive: `ClientMsg` and `ServerMsg` in `protocol.ts` are unchanged except for optional fields, a manual room never sends or receives a rules message, and the manual golden and hidden-information tests pass unchanged. The engine's types are opaque to `shared` (it cannot import `@proxytable/rules`), so the message types take them as parameters: a client writes `RulesServerMsg<SeatView, GameEvent, Action>` and `RulesClientMsg<Action, OverrideFile>` with the types from `@proxytable/rules`.

**Rooms and the room list (added after Stage 3; both kinds of room).** Players no longer type room codes. Types are in `protocol.ts`:

| Message | From | Meaning |
|---|---|---|
| `{ t: 'rooms' }` | a socket that is in no room | Asks for the room list. The server answers `roomList` at once and pushes it again after every change, until the socket joins a room or closes. Such a socket is exempt from the 10-second join timeout. In a room it is refused: "Leave this room first." |
| `{ t: 'create', name, mode?, roomName? }` | a socket that is in no room | Makes a room with an id the server draws (four letters, as before) and seats the sender as its host. `mode: 'rules'` makes a rules room. `roomName` (up to `LIMITS.maxRoomName` = 40 characters, trimmed; longer or not a string is ignored) names it; without one the room is called "<host>'s room" and follows the host. The room-count and creation-rate limits apply as for a creating `join`. Answer: `seat` (with `room`), `room`, `state`. |
| `{ t: 'join', room, name, create: false, seatKey?, spectate? }` | a socket that is in no room | `create: false` (new, optional) enters a room that exists and never makes one: a room that is gone gets `error` `ROOM_GONE` ("That room is no longer open.") and the socket is closed. The client always sends it. A `join` without it still makes the room it names when there is none (the old behaviour, kept because it costs nothing; only tests use it). |
| `{ t: 'roomList', rooms: RoomSummary[], now }` | server, to listening sockets | Every room, oldest first: `{ id, name, mode, host, seats: { name, connected }[], spectators, started, turn?, createdAt }`. `now` is the server's clock, so a client shows ages without trusting its own. `turn` is there once a started game has a turn number. A room that has not started and has no seat is left out. It carries nothing else: no deck, commander, card, hand size, life total, seat key or address. Not sent again when nothing in it changed. |
| `{ t: 'room', id, name, mode, spectators, bots? }` | server, to every seat and spectator of a room | The room's name and how many are watching; in a rules room also its computer players (`docs/COMPUTER-PLAYER.md`). Sent before the first `state` and again whenever it changes. |
| `seat` gains `room?: string`; `spectator` gains `room?: string` | server | The id of the room the socket is now in: how the creator learns the id. |

A room leaves the list exactly when the registry drops it (everyone left, or its connections stayed gone too long). **Watching a manual room** is now allowed, on the same `join … spectate: true` and the same limit of 8: the watcher gets `spectator`, `room`, then `state` with `viewFor(g, -1)` (`view.seat` is -1; no hand, no library order, no face-down identity, no look or reveal panel of anyone's) and afterwards the public `log` and `cue` messages; never `seat`, a seat key, a playmat or a private message. It may send only `leave`.

**Choosing the mode.** The `create` (or the `join` that creates a room) may carry `mode: 'rules'` (anything else, or nothing, is a manual room). The mode never changes; a later join's `mode` is ignored. A rules room's `state.view.settings` has `mode: 'rules'` and two more fields, which a manual room's settings do not have at all:

| Setting | Default | Meaning |
|---|---|---|
| `absentSeconds` | 60 | Once a disconnected player has been away this long, the game gives their default answer whenever it waits on them. 0: never. |
| `turnTimerSeconds` | 0 (off) | A connected player who takes longer than this over one decision gets its default answer. |

Both are changed with the ordinary `{ t: 'settings', absentSeconds?, turnTimerSeconds? }` before the start (whole seconds, 0 to 3600); a manual room refuses them.

**The `state` message in a rules room** still comes, with the same fields, and carries the room: seats, names, `connected`, `hasDeck`, `commanders`, `settings`, `started` and the `log` (the engine's public log lines are in it too). Its game fields are empty: `turn` is `null`, zones and `hand` are empty, and `life`, counters and counts are not the game's. Everything about the game is in `rulesView`.

**Client to server** (each also a 64 KiB message at most, but for `rulesOutside`):

| Message | When | What the server does |
|---|---|---|
| `{ t: 'rulesCards', cards: RulesCard[], reset?: boolean }` | lobby | Stores card data for the sender's own deck, by name (case and spacing aside; a later entry with the same name replaces the earlier). `reset: true` forgets the sender's earlier data **and their deck** first. Send in chunks that fit a message. Refused (`error`) when an entry is malformed ("Card data entry N is malformed."), past the limits, or after the start. Nothing else is sent back; the report comes with the deck. |
| `{ t: 'deck', cards, commanders }` | lobby | The manual table's message, same limits (400 cards with commanders, 4 commanders, so partner pairs too). Refused unless every card it names has card data from the sender ("No card data for N cards of this deck (A, B, C, ...). Send its cards first."). Accepted: the usual log line, the sender's `rulesReport` and a new `rulesSummary` for everyone. |
| `{ t: 'rulesOverrides', file: OverrideFile \| null }` | lobby, seat 0 (the host) only | The room's override file (the JSON of `packages/rules` `overrides.ts`), checked with `validateOverrides`, at most 60,000 bytes; `null` drops it. Always answered with `rulesOverridesResult` to the sender. Accepted: a public log line ("Ann set the card-reading file (N cards, K keywords, T typos)"), every deck read again, new reports and summary. The file applies to every seat's cards, by exact card name. |
| `{ t: 'start' }` | lobby | 2 to 4 seats, each with a deck. Builds the library and the engine's game (seeded from the server's randomness), logs "The game starts with the rules engine. Ann goes first." |
| `{ t: 'rules', action: Action, v: number }` | game | One engine `Action`. `v` is the `v` of the last `rulesView` the client got. |
| `{ t: 'rulesOutside', prompt, picks: CardRef[], cards: RulesCard[], v }` | game | The answer to an `outside` question that picks cards (none, or a card in exile, is answered with `rules`). Taken only from the seat asked, while it is asked. `cards` is the data of the cards picked, their other faces, their tokens, and a card that is no token where their text creates a token by that name alone (CR 111.11), at most `maxOutsideCards` entries and `maxOutsideBytes` bytes, and is checked and read as a deck's is, within the same limits for the seat; any other entry is refused. The engine judges the cards with a library that has them, and only an accepted answer keeps them. Refusals are `rulesRefused`. |
| `{ t: 'undo' }` | game | The manual table's message: undoes the sender's own last action (below). Refused with `error`. |
| `{ t: 'rulesActFor', seat: number }` | game | Gives the default answer now for a **disconnected** seat the game waits on (the rules room's "pass for a disconnected player"). Refused with `error` for a connected seat, your own, or one the game is not waiting on. |
| `{ t: 'leave' }` | game | Leaving for good: the player concedes (CR 104.3a), the server closes the socket (1000); the seat stays theirs and can rejoin to watch. In the lobby it frees the seat as before. |
| `{ t: 'join', room, name: '', spectate: true }` | any time | Watch a room without a seat (8 at most; manual rooms too, see above). A spectator may only send `leave`; anything else but `playmat` (ignored) gets `error` "Spectators can only watch." |

The manual table's game messages (`draw`, `move`, `tap`, `passTurn`, ...) are refused in a started rules room: "This room is played with the rules engine: change the table by hand with a fix." `chat` and `die` work as always.

**Server to client:**

| Message | To | Meaning |
|---|---|---|
| `{ t: 'rulesSummary', protocol: 1, seats: { seat, name, hasDeck, cards, full, partly, none, warnings? }[], overrides: { cards, keywords, typos } \| null }` | everyone in the room, spectators too | Every deck in numbers (`warnings`: how many deck-building warnings the seat's deck has; distinct cards, commanders included, tokens not) and the override file. Resent whenever it changes. The first rules message any connection to a rules room gets, so a client can tell from it that the server speaks this protocol. |
| `{ t: 'rulesReport', cards: RulesCardReport[], full, partly, none, warnings?: string[] }` | the deck's owner only | How the engine reads each distinct card of the deck (commanders first, then the deck order, then the tokens they name): `reading` `'full'` (every ability understood; a card without text too), `'partly'`, `'none'` (no ability read); per ability `{ text, conf, reads }` (`conf` is the compiler's `'understood' \| 'partial' \| 'none'`, `reads` the engine's reading in English, null when unread); `automatic?` (true when the game carries out every ability of the card itself, `isAutomatic`; `reading: 'full'` with `automatic: false` means understood, but part is resolved by hand, e.g. cascade); `notes` from the compiler; `warnings` about the data (an unreadable mana cost). `warnings` (on the message, not the card): the engine's `checkDeck` for the deck, in English (not 100 cards, no commander, not a legal commander, partners that do not match, duplicates); empty when none. They are advice only: the game starts anyway. Resent when it changes (new data, new override file). |
| `{ t: 'rulesView', view: SeatView, v, undo? }` | each seat its own; spectators `viewFor(state, lib, null)` | The table as that seat may see it. `v === view.v`. Resent after every change and to every new connection. `undo` (seats only): `true` when this seat may undo its last action now, so the client shows Undo only then. `prints` gives the set and number of each card the view names, by object or stack item id, from its owner's deck; never of a card the view hides. |
| `{ t: 'rulesEvents', events: GameEvent[], lines: string[] }` | each seat, spectators | What one accepted action did: the events the engine's `eventsFor` gives the seat (visible to it by `vis`; spectators: public only), oldest first, and the action's public log lines (`describeEvent`), the same for everyone. The lines are also appended to the room log (`state.view.log`); do not add them to a log panel twice. Any id of an object the seat may not see (hand, library, face-down) is blanked by `eventsFor` (`''`, `null` where the field allows it, dropped from a list of ids) in its events (a public fix event can name one). Not sent when there is neither an event nor a line. |
| `{ t: 'rulesRefused', reason, v, fix?, stale?, view? }` | the sender only | The action was not applied; nobody else hears of it. `fix` is a whole `Action` (`{ t: 'fix', op }`): the "Do it anyway" button sends `{ t: 'rules', action: fix, v }`. `stale: true`: the `v` sent was not the current one; `view` is the sender's view as it is now (also the latest `rulesView`). |
| `{ t: 'rulesUndone', seat, v }` | everyone | A seat undid its last action; the `rulesView` that follows replaces everything. |
| `{ t: 'rulesOverridesResult', ok, messages }` | the sender of `rulesOverrides` | Accepted with warnings, or rejected with the errors (at most 20). |
| `{ t: 'spectator', room }` | a spectator | Answer to a spectating join, in place of `seat` (no seat key). `room` is the room's id. |

**Order of messages.** Every message a room sends goes through the same fan-out as the manual table: for each connection, first what was queued for it (`log`, `error`, `rulesEvents`, `rulesRefused`, `rulesUndone`, `rulesOverridesResult`), then each standing message that changed since that connection last got it, in this order: `state`, `rulesSummary`, `rulesReport`, `rulesView`.
- *Join or reconnect* (by seat key, or by name to a disconnected seat): `seat`, `state`, `rulesSummary`, then `rulesReport` if the seat has a deck, then `rulesView` if the game started. A reconnect gets the current view however long it was away; events it missed are not replayed.
- *Spectating join:* `spectator`, `room`, `state`, `rulesSummary`, then `rulesView` if started. (Seats get `room` between `seat` and `state` too.)
- *Start:* each seat gets `log` ("The game starts ..."), then one `rulesEvents` with the setup's events (`setupEvents`: shuffles, opening draws; through `eventsFor`, with their log lines), then `state` (`started: true`), `rulesView` (the mulligan question is in `myPrompt` for the seat asked first). A reconnect never gets the setup events again.
- *Accepted action:* each seat: `rulesEvents` (when it has any), `state` (when the log changed), `rulesView`. A line the server writes itself (an away answer, a concession by leaving, an undo) comes as a `log` before them.
- *Refusal:* only the sender: `rulesRefused`. A stale `v` is a refusal too, with `stale` and `view`.
- *Undo:* everyone: `log` ("Ann undoes their last action"), `rulesUndone`, `state`, `rulesView`. A refused undo is an `error` to the sender: "Nothing to undo: ...".

**Versions.** `v` goes up by one with every accepted action, and also with an undo: the restored table gets a new, higher `v`, so a click made on the undone table is refused as stale instead of landing on the table that replaced it. The one action taken with an older `v` is a `setStops` that only starts or stops a "pass until" (`takesLate`), from one of the last versions (the room keeps a `glimpse` of each: the turn, the stack, the attackers): what the player saw there is passed, and what came since still stops for them. Event `seq`s come from the engine and do go back with an undo: after `rulesUndone` a client that keeps "the last seq seen" must reset it.

**What the client does with a view.**
- `view.myPrompt` is the question the seat must answer now (it is `null` for everyone else; other seats see its public `title` in `waiting`). Answer with `{ t: 'rules', v, action: { t: 'answer', prompt: myPrompt.id, answer } }`, where `answer.k === myPrompt.body.k` and its shape is the `Answer` for that kind (`prompts.ts`). `myPrompt.default` is always a legal answer: offer it as the obvious button. A `pay` prompt with `body.plan === null` cannot be paid as things stand: its way on is `{ t: 'cancel' }` (or making mana first: while a `pay` prompt is up, `manaAbility` actions and `cancel` are allowed).
- `view.myActions` lists what the seat can do with priority (`{ action, obj, label }`: pass, play a land, cast, activate, a mana ability, cancel). Send the hint's `action` unchanged: `{ t: 'rules', v, action: hint.action }`. Everything listed is accepted. `obj` is the object to put the button on.
- `fix`, `concede` and `setStops` are always available and never listed: `{ t: 'rules', v, action: { t: 'fix', op } }` (the `FixOp`s in `actions.ts`), `{ t: 'concede' }`, `{ t: 'setStops', stops }`.
- `view.waiting` is the "waiting for Bob: choosing blockers" line; `view.readings` how the engine reads each card the seat can see.
- **On a `cancelled` event** (`{ k: 'cancelled', seat, obj }`): a spell or ability being cast was taken back (CR 734.1). Drop everything shown for `obj` (its stack entry, target arrows, a payment in progress) and anything derived from the events emitted since it began; the next `rulesView` is already the table as it was before the cast. The earlier events keep their seqs.
- Treat every `rulesView` as the whole truth; events are for animation, sounds and the log.

**Undo, as chosen.** The manual table's rule, unchanged: one step, for the seat whose own action was the last one; any other seat's action (passing priority included), an answer given by the away timer or `rulesActFor`, or a `final` action (a draw, shuffle, reveal, look, mulligan, coin, die or choice at random, anything leaving a library, a hidden card somebody may look at from now on) ends it, and so does conceding. A fix is undone like any other action. Cancel mid-cast is separate (`{ t: 'cancel' }`).

**Away players.** The server gives `defaultAnswer(state, lib, seat)` for a seat in `waitingOn(state)`:
- when the seat is disconnected and has been for `absentSeconds` (counted from the disconnection, so a player long gone is answered for at once each time; a decision asked later is answered when it is asked);
- when `turnTimerSeconds` is on, for any seat that has had the decision that long (the clock restarts with every accepted action);
- never while no seat is connected, never for a present player without the turn timer, and at most 200 times in a row without a player's own action.

Each answer is logged: "Bob is away: the game gave their default answer (choosing blockers)." or "... ran out of time: ...". Timers use the server's injected clock (`ManualClock` in tests).

**Limits** (`RULES_LIMITS`): 600 card entries and 512 KiB of card data (as JSON) per seat, 4,000 characters of text per face, 200 per name or type line, 30 related names per card; the override file 60,000 bytes; 8 spectators per room; timers up to 3,600 s. A card entry is copied field by field, so nothing else (a picture) can ride along.

**Card text on the server.** Each seat's card data, the library and the game are held in memory by the room (`game/rules/host.ts`) and dropped when the room closes. Nothing writes them to disk, and no log line or console output carries card text (a test checks the console and the log). Other seats get only what `viewFor` gives them (`readings` of cards they can see).

**Server files:** `game/rulesApi.ts` (what `Game` asks of a rules host, so that `game.ts`, which the browser demo runs, never imports the engine), `game/rules/host.ts` (the host), `game/rules/cards.ts` (card data checks, reading with `learnKeywords` + `compileCard` + `makeDef` keyed by owner, the report), `rulesClock.ts` (the away and turn timers), with routing in `game.ts`, the spectators and standing messages in `rooms.ts`, and `mode`, `spectate` and leaving in `server.ts`.

**Tests:** `server.rules.test.ts` (real sockets: 2 and 4 seats from create to several turns, refusal and its fix, stale `v`, undo and the `final` boundary, reconnect, leave, spectators, the report, the override file, limits, the away and turn timers on a `ManualClock`, `rulesActFor`); `game/rules/host.test.ts` (settings, card data, lobby seats leaving, the timers, closing, nothing logged); `game/rulesGolden.test.ts` with `__snapshots__/rulesGolden.txt` (a scripted three-seat game; it will change when the engine plays differently, so update it on purpose after reading the diff); `game/rulesHiddenInfo.test.ts` (seeded random sessions through the room's fan-out, scanning every message to every seat and a spectator for hidden card names and hidden object ids, with an oracle on the engine's state; `RULES_PROPERTY_RUNS=100` for a long run). The manual `game/golden.test.ts` and `game/hiddenInfo.test.ts` are unchanged and pass.

### Stage 4 and Stage 5: the engine carries out effects itself (done)

Built together: an understood spell or ability now resolves without anybody touching the table, and
a partly understood one asks only for the part that was not read.

**What runs automatically**

- **Every IR op has an executor** (`effects.ts`, one table-driven test per op in `effects.test.ts`):
  draw, discard, mill, scry, surveil, look at the top N and take some (`dig`), exile the top N and
  play them for a while (`impulse`), gain and lose life, damage (any target, each opponent, each
  creature; shared with combat in `damage.ts`), tokens (described in text, the predefined Treasure,
  Food, Clue, Blood, Gold and Map, a copy of an object), counters, destroy, exile, sacrifice
  (also "each opponent sacrifices", chosen by that player), return to hand, battlefield or
  library, tap, untap, pump and grant until end of turn (layer effects with timestamps), gain
  control, fight, goad, add mana, search a library (only the searcher is shown it; then shuffle),
  shuffle, attach, transform, counter (also "unless its controller pays"), pay inside an effect,
  one-shot rule changes ("can't block this turn", "doesn't untap during its controller's next
  untap step"), "may", "if you do", "when you do" (reflexive, 603.12), "if ..., otherwise ...",
  modal, delayed triggers, and `manual` (asked by hand; from the reader it is always the whole printed line).
- **Resolution** follows 608.2: an illegal target is skipped, a spell or ability whose targets are
  all illegal does nothing (608.2b), an intervening "if" is checked again (603.4). A resolution
  can ask in the middle and is resumed from the agenda; a fix while it waits asks again.
- **Targets** for spells, activated abilities and triggered abilities (chosen as the trigger is put
  on the stack; with no legal target it is removed, 603.3d): "up to N", "another", players,
  "any target". Hexproof, shroud and protection decide legality; ward is a triggered
  counter-unless-pay. A cast or an activation is offered only when its targets are there.
- **Static abilities** are read from the permanents on the battlefield each time (`statics.ts`):
  anthems and keyword grants with filters, "equipped creature" and "enchanted creature", control,
  colour, cost changes, can't attack / block / be blocked, attacks each combat, doesn't untap,
  extra land drops, hand size, "can't be countered", additional costs to cast.
- **Replacement effects** (`replace.ts`, `replaceTasks.ts`, `damage.ts`): enters tapped (also
  "unless" a condition), enters with counters, other permanents' "enter tapped", "would die,
  exile it instead", "instead return it to the battlefield" (tapped, with a counter, once each
  turn), token and counter doubling, "plus an additional token", damage "plus N" and doubled,
  "if you would gain life / draw a card / scry", "triggers an additional time", the same made
  by a spell for a while (`StepIR replace`), static damage prevention. With two or more on one
  event the affected player is asked which applies first (616.1).
- **Attachments:** equip at sorcery speed, moving Equipment, Aura spells that target and enter
  attached (303.4), falling off (704.5m, 704.5n, and by protection 702.16c-d).
- **Keywords:** the list in §3.4. Two commanders with partner are accepted at setup.
- **Triggers:** leaves-the-battlefield and dies triggers look back with last known information
  (603.10), "one or more" fires once per batch, "~ deals damage" with nothing said of what is damaged
  once for all that one source deals at the same time ("that much" is the total, "it" the source; 603.2c,
  the 'damage' event's `with`; the forms that name what is damaged once for each that fits), "attacks alone", "becomes blocked", "whenever you
  attack", the attached creature as subject, "triggers only once each turn", reflexive triggers.
  "Blocks" and "becomes blocked" trigger once for a creature (509.3a, 509.3c); "blocks a creature"
  and "becomes blocked by a creature" once for each creature on the other side, which is then
  "that creature" (509.3b, 509.3d; `TriggerIR.opposing`). "Blocks alone" (506.5), "a spell or
  ability an opponent controls targets a permanent you control" (once for each spell or ability),
  "untaps", "you mill a creature card", and "a creature dealt combat damage by ~ this turn dies"
  (the turn's log keeps combat damage apart) are read too.
- **More trigger events** (`text/grammar/triggerEvents.ts`, matched in `triggers.ts`): a sacrifice
  (701.21; it looks back, 603.10a), a discard (701.9), counters put on or removed from a permanent
  (122.1; a permanent that enters with counters had them put on it by its controller, 122.6a; the
  'counters' event says who did it when a player did), a card exiled, leaving a graveyard or put
  into one ("from a library"), life lost (119.3), an ability activated (602.2; mana abilities
  too, 605.1a: the 'mana' event says when it came from one), a land played (305.1), and where a
  spell, a land or a permanent came from ("cast from exile", "enters from exile";
  `TriggerIR.from`). "Play a card from exile" is a cast or a land (701.18b). Attacks are counted
  ("attack with three or more Athletes", "~ and at least two other creatures attack") or told
  from the defending side ("an opponent attacks you", "attacks a player other than you": once
  for each such player), and damage may be noncombat only (120.2).
- **Several events in one ability** (`TriggerIR.or`): "dies or is exiled", "you cast a spell or a
  creature you control attacks". One event triggers the ability once, whichever of them it fits
  (603.2c), and "triggers only once each turn" counts them together. A list is read only when
  every event reads whole and the effect does not speak of "it", "that creature" or "they", which
  could mean different things for different events; otherwise the first event is the trigger and
  the rest stays in the text for the players. "Enters or attacks" and the other pairs of verbs
  of one subject are still two abilities, as before.
- **The turn's log and limits of a turn** (`turnFacts.ts`, `text/grammar/turnFacts.ts`,
  `text/grammar/triggerLimits.ts`). Conditions: "you've drawn three or more cards this turn",
  "you sacrificed two or more artifacts this turn" (one card type, or permanents), "you dealt 5
  or more damage to opponents this turn", "an opponent was dealt 3 or more damage this turn",
  several of them joined by "or", "~ / equipped creature / an Athlete you control dealt (combat)
  damage (to a player) this turn", "~ was blocking or blocked this turn", "it entered the
  battlefield this turn" (`ObjectFilter.enteredThisTurn`), "this is the second time this ability
  has resolved this turn", and "its mana value is less than the toughness of the equipped
  creature" as an intervening "if" about what the event was about. A source that dealt damage
  and has left the battlefield cannot be asked a filter: the condition is then asked. When
  "... dealt combat damage to a player this turn" is followed by "that player", that player is
  bound when it was one player; with several the whole ability is resolved by hand. Limits: a
  triggered ability may trigger a number of times each turn, or a number for each opponent
  (603.2h; `TriggerLimitIR`); a trigger may be the nth card drawn or loss of life of a turn
  (`TriggerIR.nth`), "during each of their turns" (`turn: 'theirs'`); "Choose one that hasn't
  been chosen this turn" on an activated ability shuts the modes chosen earlier (700.2), and the
  ability when none is left; without "this turn" the modes stay shut for as long as the permanent stays
  (`GameObject.modesChosen`). What died or entered this turn is counted by a description too
  (`Quantity` turned, `text/grammar/turnObjects.ts`): "for each nontoken creature that died this turn",
  "if another Human died under your control this turn"; the log keeps the objects as they were, and a
  static ability cannot ask it. All of the rest lives in `TurnLog`, which is replaced each turn, so
  nothing needs resetting. "If <condition>, A. Otherwise, B." after a trigger is one effect with
  two branches chosen on resolution (608.2c), not an intervening "if". Not read: "the second
  time this ability resolves" without "this turn", a number of targets that is worked out ("up to X target creatures, where X is ...").
  A resolving effect sees what it has itself done this turn ("draw a card, then ... if you've
  drawn three or more cards this turn", 608.2h).
- **"When ... this turn" inside an effect** is a delayed trigger that triggers every time until
  the turn ends (603.7b; `StepIR` delayed `dur`), not a second ability of the card.
- **Other cards by name:** text may speak of another card of the same pool (the cards one player
  sent; `learnNames`, `CompileOptions.names`, `text/grammar/named.ts`): "a creature named X",
  "When X enters", "if you control both X and Y". A name the pool does not have is never guessed:
  the line stays by hand.
- **Filters that look past the object** (`filterMore.ts`, `text/grammar/filterMore.ts`): what is
  attached ("that are equipped", 301.5, 303.4), counters ("with a bounty counter on it", 122.1),
  "damaged" (120.3), how many colours (105.2), "blocking or blocked by ~" (509.1g), a comparison
  with another object ("with power greater than ~'s power"), and "other than target creature".
  The engine has four matchers (`layers.ts`, `triggers.ts`, `casting.ts`, `statics.ts`); each
  hands these fields to `matchesMore` with what it knows (`FilterEnv`), and a field that cannot be
  judged with that never matches. `text/settleMore.ts` therefore keeps such a filter out of the
  places that could not judge it (static abilities that compare, keywords, replacements): those
  stay unread. Amounts: "the difference", "plus N" and "minus N" (`Quantity` `minus`), "for each
  player being attacked" (506.2), every kind of counter together (`countersOn` kind `'*'`), "the
  sacrificed creature's power" (as it last was, 608.2h, from the event of its leaving; so too "its
  controller" after an instruction about the enchanted or equipped permanent that has gone: who last
  controlled it), and
  "each other opponent" after an event that names a player.
- **Power in an earlier layer:** a filter of a layer before 7a that reads power or toughness
  ("creatures with power 3 or greater have trample") is matched against the power and toughness
  the layers end with (one extra run of the layers, only when such a filter exists). A static
  ability that changes characteristics and is *given* to a permanent ("creatures you control
  have \"Other creatures get +1/+1\"") is still not applied: the permanent says "check this"
  (`Derived.partial`) and `isAutomatic` is false for the ability that gives it.
- **The text reader** reaches all of the above; `text/pipeline.test.ts` plays each addition from an
  invented card's text to the game state, and the random games of the property tests play 34
  invented cards written as text (`testing/table.ts` `TEXT_CARDS`). `text/gaps.ts` lists what the
  IR or the reader still lacks. The coverage report (`text/coverage.ts`) also counts the abilities
  the engine carries out entirely by itself (`isAutomatic`).

**What still resolves by hand:** anything read as `none`, which includes every line with a word nobody read (the whole-line rule, 3.1);
a step whose amount cannot be worked out; and what is listed in
`text/gaps.ts`. A static or replacement ability the reader did not understand is ignored by the
engine and applied with fix, as before.

**Simplified on purpose** (correct the table with fix when it matters):

- 613.8 dependency is worked out for two things only: whether an effect still exists (its source
  lost the ability in layer 6) and which objects it applies to (another effect of the layer
  changes what its filter reads). What an effect does to the objects it applies to (613.8a's
  third case) is not compared, and a loop is applied in timestamp order with the "check this"
  mark. A static ability's condition and "for each" count are read from copiable values and
  counters, not from other continuous effects. A static ability granted by another effect is
  applied only when all it changes is power and toughness (layer 7) or keywords of the permanent
  that has it ("During your turn, this creature has first strike"); one that would change types,
  colours or the abilities of others is not applied, and the permanents it would touch say "check this".
  A keyword counter on a permanent that loses all abilities is taken with them and flagged: the
  engine does not keep when a counter was put on (613.7).
- 616.1: the affected player is asked the order of replacement effects on a zone change, tokens,
  counters, damage, life gained, cards drawn; not when all of them would send the object to the
  same place in the same way, nor when all of them only add to an amount or all only multiply it,
  nor where one order is plainly better for that player (`plainlyBetter.ts`). Simplifications: "enters tapped" and "enters
  with counters" are applied together without a question (they do not change one another); a
  permanent entering under two or more counter-changing effects is put onto the battlefield with
  its own counters and the question follows at once, before state-based actions; damage is asked
  hit by hit; a replacement someone "may" apply, one that targets, and one under an anchor
  word ("Dawn — ..." after "choose Dawn or Dusk", `text/anchors.ts`) stay by hand.
  615: prevention is all-or-N per hit from static
  abilities. Shields that are used up are in `shields.ts`: there the affected player is asked
  (615.7, 616.1), with two simplifications: a pick uses a shield on as much of one hit as it can
  stop, and everything else that prevents a hit (static abilities, protection, "prevent all")
  is one choice together.
- 118.12: a payment inside an effect is yes or no; the engine pays with its own mana plan, and the
  payer picks what is sacrificed, discarded or returned. A "counter ... unless" and a payment
  several players make take the first candidates for anything to be chosen.
- 701.15: goad forces the attack and, while there is another player to attack for nothing, keeps the
  creature off those who goaded it (`combat.ts openTargets`).
- 701.20e, 701.22: after scry, surveil and `dig` the cards not moved keep their order.
- 113.7, 115.2: "target spell" is never an ability; "target activated or triggered ability" (`ObjectFilter.onStack`) can be countered or copied (`copies.ts`), and an item put on the stack by hand counts as either. "Target spell or creature" is one target with two filters (`TargetReq.or`). "Destroy target artifact and target enchantment" is one instruction on several targets (`Ref` several), all destroyed at once.
- 601.2c, 115.3: "another target" is checked across requirements where the requirement is marked
  `apart` (`TargetReq.apart`, `targetChoice.ts`): its targets are none of those chosen for the
  requirements before it, the default answer respects that, and a spell or ability with no such
  set of targets cannot be cast (a trigger is removed, 603.3d). Without the mark the same object
  may be chosen for two different "target"s, as the rules allow. The text reader does not set the
  mark yet. 603.12 after a payment ("when you do" following "you may pay") is carried out as
  "if you do": its targets are chosen with the ability's.
- 707.2: a token copy takes the printed values of the object (not other copy effects on it).
- 701.20a: a card of a hand that is revealed (by a search, by an effect, to pay a cost) is open to everyone until the resolution is over or what it paid for has left the stack; then it is hidden again (`hidden.ts`, `GameObject.shownFor`), and the log keeps its name (`EventDetail.shown`). What players show each other with a fix stays shown.
- 603.8 state triggers: read and carried out only when the effect first takes the source off the battlefield (`stateTriggers.ts`; any other could trigger for ever and is left to the players). 603.3d: a triggered ability's single legal target is
  chosen without asking.

### Stage 6: breadth

**First breadth batch, as built.** Driven by measuring the group's cards (the opt-in
`text/realData.node.test.ts`): each round took the most frequent family of unread wording, gave it
IR, an executor, grammar and a test from text to game state (`text/stage6.test.ts`), and measured
again. What is left, with counts, is in `text/gaps.ts`.

- Playtest fixes of December 2026: planeswalkers (loyalty on entering CR 306.5b, loyalty costs
  CR 606 with "+X"/"-X" and the bracketed and long-dash spellings, `planeswalkers.test.ts`);
  "that's a Fungus or Saproling" and its family (`tribes.test.ts`); "add X mana in any
  combination of colors" (`addMana.combination`: asked colour by colour as it resolves, every
  combination listed for a mana ability of up to three mana), "the total power of ..." and "the
  greatest power among ..." (`Quantity.total`), and mana kept until end of turn by a mana ability
  (`manaCombination.test.ts`).
- Battles (CR 310; `battles.ts`, `battlesPlay.test.ts`). A battle enters with defense counters from
  the number the card file gives as loyalty (its controller is asked when there is none), and with a
  protector (`GameObject.protector`, absent on everything else): an opponent for a Siege, its
  controller otherwise. Anyone whose defending player the protector is may attack it, and the
  protector blocks. Damage removes counters; with none left it goes to the graveyard (310.7) unless
  a triggered ability of it is waiting. Every Siege has the defeat ability (310.12b, added in
  `builtin.ts`): exile it, then cast the back face for free (`castNow` with `transformed`). Not
  done: a battle that is also an Aura or Equipment is not specially unattached (310.10), and when
  the Siege's controller does not own the card, the cast is left to the players.
- Auras on other players' creatures (`auraPlay.test.ts`). "Can't attack you" (and "or planeswalkers
  you control") is a `cantAttack` rule with `defender: 'you'`: it takes targets away, not the attack
  (508.1c; battles are never taken away). "Is goaded" is a `mustAttack` rule with `goad` (701.15b).
  "Enchanted by an Aura you control" is `attached` with `attachedBy`; rule changes about attacking,
  blocking and untapping may now ask what is attached. Role tokens are predefined (111.10,
  `builtin.ts`), are not created without a creature to enchant (303.4), and only the newest Role of
  one player stays on a permanent (704.5y). Not done: "goaded" as a description ("goaded creatures"),
  and a goad Aura does not say "goaded" anywhere in the view.
- The fix "go to a step" (`fix.ts setStep`) really leaves the step it was in: the unfinished work
  of that step and its question are dropped, the stack and every effect stay, creatures are removed
  from combat when the game leaves it (untapped when going back), and going back does not repeat the
  untap, the draw or a Saga's counter. What it did is said in the log (event `note`).
- Turns and phases (`turnOrder.ts`, `effects/turns.ts`, `text/grammar/turns.ts`,
  `turnsPlay.test.ts`): "take an extra turn after this one" (also a target player, several, and
  "at the beginning of that turn's end step, ..."), "after this phase, there is an additional
  combat phase" (also "followed by an additional main phase" and "untap it after this phase"),
  "skip your next turn / draw step / untap step / upkeep / combat phase" and the static "skip your
  draw step", "end the turn", "end the combat phase", "remove it from combat". After an extra turn
  the order goes on from the player whose turn came before it (`TurnState.extra.after`), also when
  that player has left. An extra turn or phase in a sentence of its own after "If you do" is left
  by hand: the words do not say whether it was paid for. The view says when the turn or the phase
  is an extra one (`SeatView.turn.extra`). The fix "go to a step" drops the extra phases that had
  not begun, and, when it changes whose turn it is, the extra turns still waiting; the log names
  what was dropped.
- Amounts: "where X is ...", "for each ..." as a product (`Quantity.times`), cards in a hand or
  graveyard, and what happened this turn (`Quantity.happened`, `ConditionIR.happened`): spells
  cast, life gained or lost, creatures that died, attackers. The turn's log is `TurnState.log`.
- Conditions inside effects ("If it's a land card, ...", "Then, if ...", a trailing "if ..."),
  "If you don't" after "you may", "that many", conditions about the source or the object just
  spoken of (`ConditionIR.is`, `attacked`).
- Modes with costs (`modal.costs`, `freeIf`): a chosen mode's cost is added to the spell's
  (CR 601.2b, 601.2f) unless the card waives it.
- Triggers: the Nth spell of a turn, damage dealt to a kind of object (`victim`), a creature
  dealt damage by the source this turn dying (`damagedBy`), milling one or more cards, Saga
  chapters (`ev: 'chapter'`).
- Steps: `proliferate`, `flip` (coin), `prevent` (all damage or combat damage this turn, to or
  by something: `GameState.shields`), counters removed wholesale (`counters.all`), a token for
  a targeted player (`token.underRef`), mana kept until end of turn (`addMana.keep`).
- Statics: "is a Wizard in addition to its other types", "can't be blocked except by N or more
  creatures" (any N; menace is two: `rules.ts fewestBlockers`, the prompt's `needs`), "is green in addition to its other
  colors", "can't be blocked except by creatures with flying", "without flying" in a filter.
- Invented keyword actions: a word explained in reminder text where it is used ("..., muster.
  (Draw a card, then discard a card. ...)") is learned with the card pool and means its
  explanation on every card that says it; "twice" repeats it.
- The per-seat view carries each commander's tax (`PlayerView.commanderTax`, CR 903.8).

Rules knowingly simplified in this batch:

- CR 704.5s: a Saga is sacrificed once its last chapter ability has left the stack; chapter
  abilities trigger when lore counters are put on (715.2b), and removing counters does not
  retrigger. "Read ahead" is not supported.
- CR 705: a coin flip is the seeded generator; "flip N coins", heads or tails called by a player
  and effects that change flips are by hand.
- CR 615: "prevent all" for a turn and shields that are used up ("the next 3 damage that would
  be dealt to ... this turn") are steps. A shield with no "this turn", one that looks at the
  source, and "gain that much life" are by hand.
- CR 701.34: proliferate asks about each player with counters with a yes or no.
- CR 122.1d: a stun counter is removed instead of untapping in the untap step and by "untap"
  effects; an untap *cost* ({Q}) ignores stun counters.
- CR 603.4: a condition written after the instruction ("..., draw a card if you control ...") is
  checked on resolution only; one written before it ("When ..., if ..., ...") is checked at both
  times.
- CR 601.2f: the costs of chosen modes are added to the total as mana; a non-mana mode cost is
  not read.
- "An opponent" in "if an opponent lost life this turn" and similar counts each opponent on their
  own; an amount "an opponent lost" is the largest of them.
- "That player" in a spell is the targeted player, the owner after "return ... to its owner's
  hand", or the controller for "a creature an opponent controls" triggers; any other use is left
  to the players.

**The shape of a card's text and more condition wordings, as built.**

- Modes without bullets (CR 700.2): on an instant or sorcery the lines under "Choose one —" are
  one `modal` step. Before, each line was a spell ability of its own and all of them were
  carried out. An override cannot leave the header line out.
- "If <condition>, you may choose both" under the modes is `modal.maxIf`, looked at when the
  modes are chosen (`casting.modalMax`, CR 601.2b).
- How many modes the header asks for ("choose two", "one or both", "up to two") is read the same way
  on a spell and on a triggered or activated ability (CR 700.2). An answer of none is kept
  (`StackData.noModes`), so the question is not put again on resolution; a second list of the same spell still asks.
- Labels (CR 207.2c): numbered ("3. NAME — ..."), with quotation marks or abbreviations, and
  with no dash in front of a cost or of the card's own name. A label is only dropped when what
  follows starts as an ability does.
- One sentence, two abilities (CR 113.3): "enters tapped and doesn't untap ...", two statics
  joined by "and", and "<static>, and whenever ..." are split; each half must read whole.
- Conditions about other players (`ConditionIR.forPlayer`): "an opponent has 10 or less life",
  "you control more lands than each opponent", "defending player controls more creatures than
  you" (the player the source attacks, CR 506.2, from the trigger's binding), "a graveyard has
  seven or more cards". Read from copiable values in `statics.ts`, from the board in
  `triggers.ts`.
- Conditions about what the source is attached to (CR 301.5, 303.4): "enchanted creature is a
  Warrior", "equipped creature attacked this turn", "~ is equipped to a creature"; "If enchanted
  creature is a Warrior, it has ..." as a static ability; "can't attack unless ..." as a
  restriction with the condition turned round.
- Conditions about the instruction before (CR 608.2c), settled by `compile.ts settleResults`
  and left to the players wherever the instruction before is not one the engine can judge:
  "If you can't" (`couldNot`: the instruction left the game as it was, `Memo.did`), "If they
  don't" after "counter ... unless its controller pays" (`unpaid`, `Memo.paid`), "If that
  target is a creature" (the one target of the instruction before), "If it's the third spell
  you've cast this turn" in a "whenever you cast" ability (binding `castNth`, counted when the
  spell is cast).
- "This way" (CR 608.2c, `effects/results.ts`, `text/grammar/thisWay.ts`): the executors of
  destroy, exile, sacrifice, discard, mill, return to hand, counter, tap, untap, life, damage and
  counter removal write into `Memo.res` what they really did, with each object as it was. An
  indestructible permanent was not destroyed, a spell that can't be countered was not countered,
  a commander put into the command zone was not returned to a hand, damage that was prevented
  was not dealt, an untapped permanent was not untapped; a token that was sacrificed counts,
  and is no card to return afterwards (CR 111.8). The IR reads it as a condition (`result`,
  `dealtThisWay`), an amount (`{ result }`: "for each creature sacrificed this way", "the life
  gained this way", "the excess damage dealt this way") and an object reference (`{ t: 'result' }`:
  "return up to two creatures sacrificed this way to the battlefield", chosen with `move.pick`; with `card`,
  "a creature card put into a graveyard this way", judged by what the card is there).
  `settleThisWay` keeps a phrase only where one earlier instruction of the effect can be meant;
  with none, a discard or sacrifice in the ability's own cost is meant (`paid`); anything else
  stays by hand.
- "Dies this way" and "is destroyed this way" after damage: damage destroys nothing while the
  effect resolves (CR 704.5g), so these become a delayed trigger (`delayed.watch: 'damaged'`) on
  the permanents the damage was really dealt to (`TriggerIR.objs`). It lasts until state-based
  actions have next been checked (`DelayedTrigger.untilChecked`, dropped in `priority.ts`), or
  until end of turn for "dies this turn". Only after damage to one object; "each creature" is
  left by hand.
- "X. If C, Y instead." (`text/grammar/instead.ts`): folded into "if C, Y, otherwise X" where
  it is plain what Y replaces: X is one instruction; or Y says all of X's instructions again; or
  Y is one instruction of the same kind as X's last and no other. "It" in C and Y is the target
  of X (not yet acted on when C is looked at). Short forms take the rest from X: "it deals 4
  damage instead", "create two instead", "it gains double strike instead". Anywhere else the
  sentence is one by-hand step inside the "if", so Y is never done on top of X.
- Payments, counters and damage told apart by what was done: "you may pay {X}" and "you may pay any
  amount of {R}" ask yes or no and then for the number (`effects/counterspells.ts` payChosen; `xIn`
  is the only colour that counts), which the rest of the effect has as X. "When you do" after a
  payment is a reflexive ability whose targets are chosen once it is paid (CR 603.12a); "If you do"
  has its targets from the start. "Excess damage is dealt to that creature's controller instead"
  (`damage.spill`, CR 120.4a) splits the hit before anything is prevented. "Put its counters on"
  (`counters.like`) copies what a permanent had as it left (CR 122.8), "choose any number of ...
  that had a counter put on them this way" (`chooses.among` with `controller: 'you'`) is read only
  right after the counters were put.
- "Attacks and isn't blocked" is the event `unblocked`, told once blockers are declared (CR 509.3g).
  "For as long as ~ remains on the battlefield, A, B, and C" gives every part the duration
  (`text/grammar/durationFirst.ts`), "For each X this way, ..." is a count said first
  (`text/grammar/forEachFirst.ts`). What is exiled "until an opponent becomes the monarch" waits in
  `GameState.untilMonarch`, whatever becomes of the source (CR 610.3; `monarch.ts`). "Goaded for as
  long as you control ~" is a goad with a source that ends as control of it does (`control.ts`). A
  spell "countered this way" may be exiled (`counter.exiles`) and is then "it", to be cast.
- `takeCounters` (`effects/takeCounters.ts`) asks how many counters of each kind come off: one kind after
  the other where the text gives a number to keep to, all at once for "any number". "Lands you control
  enter untapped" beside an effect that says tapped has it untapped; it is a question only while something waits for a permanent to enter tapped (CR 616.1, `plainlyBetter.ts`, `enterReveal.ts`). What an attack was is kept as
  it was declared (`attackedPower`, CR 608.2i).
- Exert (`exert.ts`, CR 701.43) is a question asked as attackers are declared, which says what exerting
  gives each attacker (`combat.ts`, exertGains); the permanent then stays tapped through its controller's
  next untap step. "Exert ~" before a colon is a part of the cost instead (`costs.ts`, `mana.ts`). Enlist (`enlist.ts`, CR 702.154) is asked right after it, one attacker at a time, and
  before a cost of attacking is paid. An exchange of life totals, or of one with a toughness (`effects/exchangeLife.ts`, CR 701.12), happens whole or not at all.
- Later times, graveyard abilities and restrictions (`later.ts`, `restrictions.ts`,
  `text/grammar/laterTimes.ts`, `text/grammar/activateOnly.ts`): a delayed trigger may name whose
  step it waits for (`TriggerIR.of`, settled to a seat when it is made: the controller of the
  permanent just exiled, "that player"); "return it ... under their control" is read only right
  after the exile of one target. A card that returns itself "from your graveyard" has that
  ability in the graveyard (`zone: 'graveyard'`, CR 113.6), activated or triggered; a trigger
  about the card itself (dies, enters) is not moved there. Activation limits beyond sorcery speed
  are `during` (steps), `perTurn` and `who`; a spell's own "cast only" is the rule `castOnlyIf`.
  A restriction sentence is read whole or stays by hand, and a condition the engine cannot judge
  stops nothing.

Rules knowingly simplified in this batch:

- "If you can't" compares the game before and after the instruction: an instruction that was
  carried out and left the game exactly as it was counts as "couldn't". After "you may", a
  payment, or anything the players did by hand it is asked.
- "A, then B if C" puts the condition on B alone; "A if C" on all of A.
- "An opponent" and "each opponent" in a condition count players still in the game.

**Fixes from the first real-deck browser games, as built.**

- Which face is cast (CR 712.8, 712.8b, 712.9): only a modal double-faced card (the card
  database's layout `modal_dfc`, `library.isModalDfc`) offers its back face, to cast or to play
  as a land. A `transform` or `meld` card, and any layout the engine does not know, is front
  face up only; `apply` refuses the back face and the refusal carries the usual "do it anyway"
  fix. A permanent spell enters with the face that was up on the stack (CR 712.10).
- No mana cost is not a cost of nothing (CR 118.6, 202.1b): `FaceDef.noManaCost` is set when
  the cost field is empty or unreadable, and such a face is neither offered nor cast ({0} or a
  bare `0` is a real, free cost, CR 118.5). Lands are played without a cost; a card cast with
  flashback pays that cost instead.
- Sloppy data is not offered: a card with no card type on its type line, or a token listed as a
  card, is neither cast nor played. The fix that puts it on the stack or the battlefield is
  offered with the refusal.
- The modes prompt carries each mode in words (`modal.texts`, the bullet lines as written;
  modes given as data are explained from their instructions): at casting, for a modal trigger as
  it is put on the stack, and for a modal instruction met while resolving. A mode whose targets are
  not there ends in "(nothing to target)", as long as enough others are left, and is refused (CR 700.2a, 700.2b).
  A triggered ability with fewer such modes left than it needs is removed and nobody is asked (CR 603.3c).
- A quoted ability belongs to what gets it (CR 113.3): `casting.targetReqs` no longer walks
  the abilities of a token or of "gains ...", nor a reflexive or delayed trigger an effect sets
  up (CR 603.12, 603.7), whose targets are numbered from 0 on their own and chosen when that
  ability is put on the stack (CR 603.3d). Words inside the quotation ("that player", X) no
  longer change how the outer effect is read, and a sentence may end with the quotation.
- Choices made on resolution (CR 608.2d): `choosePlayer` ("choose an opponent", "choose another
  player", "choose a player") asks the controller with the `choosePlayer` prompt, emits a
  `chosen` event and binds "that player" for the rest of the effect; `chooses` ("target
  opponent chooses a creature they control") asks that player and makes the pick "it". With one
  possible choice nothing is asked.
- Targets of a modal effect belong to the chosen modes (CR 700.2, 601.2c): the chosen targets
  are listed for the chosen modes only, and a target reference finds its own by its number
  (`casting.targetSlots`), so a mode that is not the first acts on its target. The suggested
  modes are the first ones whose targets are there (`casting.suggestedModes`), and a modal spell
  is offered when those can be carried through.
- A fix under an open question: when a fix leaves a question with a default that would be
  refused (the spell being paid for was moved away, the only target is gone), the question is
  asked again for the board as it now is, as the `reaskPrompt` fix does; a task whose subject
  is gone (combat ended while damage was being assigned, the object being paid for left the
  stack) takes its answer and stops, and answers nobody is left to take are dropped, so the
  game never waits on a seat that has nothing to answer.
- The random-game property test plays one game with fixed combat decks and players that attack
  and block with everything (`testing/table.combatDecks`, `testing/player.BRAWLER`): its combat
  checks no longer depend on what the shared text cards happen to do in a few short games.

Simplified on purpose: "choose another player" is "choose an opponent" (no teams, CR 102.2-3).

- What each of several players does by themselves (CR 101.4, 608.2c; StepIR `eachDoes`,
  `effects/inTurn.ts`, `text/grammar/inTurn.ts`, `text/settleInTurn.ts`): "each player may discard their
  hand and draw five cards", "each opponent who controls ... loses 2 life", "each player searches their
  library for ...", and afterwards "each player who discarded a card this way", "each opponent who
  doesn't". The whole body is done for one player after another in turn order, each being "that player";
  who they are is settled before the first. "Who does" is read only after such an instruction. When the
  body begins with "may", all of them decide first, in turn order, before anybody does anything (CR
  101.4), and who could only do nothing is not asked (a whole hand can be discarded also when it is empty,
  CR 118.5: `wholeHand` in `ir.ts`). A search of the library, a discard and a sacrifice
  are chosen by all who do it before any of it happens, the hidden ones at the same time and in private,
  and then done together (`_searchTogether`, `_discardTogether`, `_sacrificeTogether`, CR 101.4a); what
  follows ("discard a card, then draw a card") is done one player after the other. A search that divides
  what it finds, and a discard at random, are still done in each one's own turn.
- "Choose target ..." as a sentence of its own (StepIR `aim`, CR 115.1): "that creature", "it" and "the
  chosen creature" after it are that target, not a new one. Only one such sentence in a text.
- Votes (CR 701.38, `effects/vote.ts`; the question says what comes of the vote) are taken in turn order from the player named; assimilate (CR
  701.72), costs to attack "you or planeswalkers you control" and by counters (CR 508.1g-h), and one
  permanent of each kind kept by every player (StepIR `chooses` with `kinds`).
- "That many" right after an instruction on a whole group ("exile all creatures you control, then draw
  that many cards") is how many it really acted on (`text/settleThatMany.ts`).
- Cards taken off a library and what several sentences say about them (`text/grammar/aside.ts`,
  `effects/aside.ts`): the look, the reveal or the exile keeps them in the resolution's memo (`Ref`
  `aside`), and each sentence after it takes from what is still there: "you may cast it without paying its
  mana cost", "if you don't, put that card into your hand", "you may cast any number of spells from among
  them", "put a land card from among them onto the battlefield", "put the rest on the bottom". A list whose
  rest is not said is read only when the cards were exiled (they stay there) or it is one card on top.
- Which X a triggered ability means (CR 107.3; `text/linkedX.ts`): an X no sentence of it defines is that of the
  spell the event is about, or the one paid for the card's own cycling cost, morph or disguise cost or
  monstrosity (CR 701.37c, 702.37f, 702.168e). Any other X nobody chooses, so the ability stays by hand.
- "The same is true for ..." (`text/grammar/sharedKeywords.ts`): each keyword one of the described creatures
  has is handed on, landwalk and protection each with its own quality (CR 702.14a, 702.16a).
- What follows "when you do" and speaks of its target as "it" is part of that ability (CR 603.12a). "That many"
  in it is how many cards were discarded only when their number was open; after "discard a card" it stays the
  amount of the event before.
- A limit on a total (`text/grammar/together.ts`, CR 601.2c, 608.2d): "any number of ... with total power
  N or less", "with equal toughness", "controlled by different players". The prompt or the requirement
  carries the limit and each object's value (`atMost`, `equal`); the engine refuses an answer above it,
  the client shows the total, and the computer player stays under it.
- Split second (CR 702.61) is kept in `playerRules.ts`: only mana abilities while the spell is on the stack.
- Looks, reveals, wider searches and choices without targets (CR 701.20, 701.23, 401.4, 402.3,
  608.2d; `effects/looks.ts`, `text/grammar/library.ts`, `text/explainLibrary.ts`): "look at the
  top N cards of your / target opponent's / that player's library" with "put them back in any
  order", "reveal the top card of your library" followed by "If it's a ..., put it ..., otherwise
  ...", "target opponent reveals their hand", "look at target opponent's hand", "reveal cards from
  the top of your library until you reveal a ... card" (`revealUntil`; also until several of them, "that
  many" or X, into exile, for another player, and behind an "if ..."), a search of "your hand,
  graveyard, and/or library" (the player says whether the library is searched; it is shuffled only
  then), "any number of cards named ~", "reveal and put it", two cards found put in two places,
  and a card put on top after the shuffle; "tap up to two creatures", "exile up to two cards from a
  graveyard", "choose a creature an opponent controls. Destroy it." (`chooses` with `any` and
  `upTo`). **Who sees what:** a card of a hand is
  shown until the resolution is over (`hidden.ts`); a card of a library revealed to everyone, or of your own library that you
  looked at, stays known while the card stays where it is (as with scry); when more of the effect
  follows a reveal, the game waits for the player who revealed (a prompt with nothing to choose),
  so every view and the log name the cards before anything moves them; somebody else's cards you
  looked at in private are shown to you until the resolution ends, and the game waits for you to
  have seen them. Cards put back in an order, or on the bottom in a random order, are new objects
  nobody has seen, and no event says which went where. `hiddenLooks.test.ts` states for each
  wording who may ever know each card and scans every view, event and log line of every action
  against that statement, not against `revealedTo`; it was checked to fail with the look shown
  to the owner as well, an own look shown to all, a look that never ends, a search that shows the
  library to all, and a card put on top shown to all. Still by hand: one of two looks joined by
  "; or" (neither half runs), a choice an ability ends on that a later ability speaks of ("when
  the chosen creature dies") and "When you do" after an instruction that is not optional. The rest
  of a dig goes on the bottom in an order nobody knows ("in a random order", `dig.random`) or in
  one the player is asked for ("in any order", `dig.order`).

Chance, chosen values and divided amounts (`effects/chance.ts`, `division.ts`, `random.ts`,
`keywordCounters.ts`; reader in `text/grammar/chance.ts`, `chanceWords.ts`, `text/settleChance.ts`):

- Every random number is `rng.nextInt` on the state, and every roll, flip and random pick is a
  public event with a log line (`roll`, `coin`, `random`), so the same seed plays the same game.
- `roll` (CR 706) rolls one die, or `n` of them, and binds `rolled` (of several also how many were even
  or odd and how many showed each number); what the card does with the result is the
  instructions after it. A results table (CR 706.3) has no op of its own: `split.ts` joins the
  rows to the line that rolls and each row becomes an `if` that compares `rolled`; rows that
  leave the die, meet another row, or are not read leave the whole table unread or by hand.
- `flip.n` flips several times (CR 705) and binds `flipsWon` ("for each flip you won").
- `chooseValue` (CR 608.2d) asks for a number in a range or one of a list (the `chooseNumber`
  and `chooseType` prompts), emits `choice` and binds `chosenValue` (the number, or the place
  of the word); "create a token of the chosen type" is one `if` per word. `grant.oneOf` ("gains
  your choice of flying, vigilance, or lifelink") and `counters.kinds` ("your choice of a
  flying, lifelink, or indestructible counter") ask the same way.
- `discard.random` (CR 701.9b) lets the generator pick; the cards are seen only as they reach
  the graveyard. `modal.random` ("choose one at random —") draws among the modes that could be
  chosen (CR 700.2a) as the spell is cast or the ability put on the stack, with nothing asked.
- A divided amount (`damage.divide`, `counters.divide`, CR 601.2d) is announced right after the
  targets, each target at least 1, for spells, activated and triggered abilities alike
  (`division.ts`; `StackData.division`, event `divided`). The number of targets is capped by the
  amount. On resolution an illegal target gets nothing and its share goes to nobody (CR 608.2b).
  The amount must be known then (a number or X); any other divided amount stays unread.
- Keyword counters (CR 122.1b): a flying, first strike, double strike, deathtouch, exalted, haste,
  hexproof, indestructible, lifelink, menace, reach, shadow, trample or vigilance counter gives
  its keyword in layer 6 (CR 613.1f), with origin rule `counter:<kind>`.

Simplified on purpose: a keyword counter's ability is added as layer 6 begins, so an effect
that removes all abilities always removes it, also when the counter came later (by timestamp it
would stay). A roll with a modifier ("roll a d20 and add ..."), rerolls,
and "a card at random" from a zone other than a hand or your own graveyard are by hand.

**Wordings of preconstructed decks.**

- Clash (CR 701.30) and "repeat this process" (CR 608.2c, bounded so that it ends) are in `effects/clash.ts`, read by
  `text/grammar/clash.ts`; leave to play cards from a graveyard by permanent type, or by a card that gains an ability,
  is read by `text/grammar/yardPlay.ts`.
- A card exiled face down (CR 406.3) is known only to the seats in `GameObject.onlyFor`: those that could see it as it was
  exiled, when the cards are not all the controller's own. Its owner is told nothing. "Until end of turn, you may play cards
  exiled with ~" is one permission (`cast.linked`) that also covers what is exiled later (CR 611.2c).
- "Copy it. You may cast the copy" (CR 707.12) is `castNow` with `copy`: `castDuringResolution` makes the copy only as it
  is cast, so one that is not cast never exists. It is an ordinary spell its controller cast (`StackData.castCopy`).
- `redirect` (CR 614.9) moves damage to another permanent, `ownerTucks` (CR 401.4) lets an owner choose the top or bottom of
  their library, and `prevent.after` (CR 615.5) does something with the amount prevented.
- `Derived.wore`, on last known information only, is what was attached to a permanent as it left (CR 603.10a), also what
  left with it: "whenever an enchanted creature dies", "a modified creature died this turn".
- `TargetReq.byChance`: the generator chooses the target as a triggered ability is put on the stack (CR 603.3d).
- `convoke.ts` asks for what helps to pay a spell: creatures for convoke (CR 702.51), artifacts for
  improvise (CR 702.126), cards in the graveyard for delve (CR 702.66). The answer proposed is the
  fewest that make the cost payable; taking the cast back undoes it.
- `discover` (CR 701.57) shares cascade's executor; a card not cast goes to the hand. `monstrosity`,
  `adapt` and `populate` (CR 701.37, 701.46, 701.36) are read in `grammar/keywordsMore.ts`.
- "Collect evidence N" (`CostPart.totalMana`, CR 701.59a) asks for any number of cards that add up
  (`chooseObjects.atLeast`); forage and "{3}, {T} or {U}, {T}:" are read as two abilities, one for
  each cost, never where a limit on activations would have to count both together.
- A cost may exile the card itself from a graveyard or hand (`CostPart.from`), which also says where
  the ability works (CR 113.6m).
- Facts of the turn: `cardLeftGraveyard` and `counterOnCreature` (CR 603.4). `altCost` may have a
  condition and any cost, or none ("without paying its mana cost", CR 118.9).
- A card written in two parts (split cards, Adventures, Omens, prepare spells) is taken apart in
  `halves.ts`, and `castWays.ts` offers which part to cast among the ways to cast it.
- Rooms (CR 709.5) are two halves of one Enchantment (`halves.ts`, TwoPart `room`): the permanent keeps which doors are unlocked
  and has the name, mana cost and text of those only; the unlock cost is offered as an activated ability
  that uses no stack (CR 709.5e). A Room copied or put onto the battlefield uncast has no door unlocked.
- `text/sameWords.ts`: the same thing said in words the grammar knows. A card is read as printed first; only when an ability
  of it is not understood is it read again with these words, and that reading is taken only when it leaves fewer unread.
  Keywords that stand for whole abilities are written out there: modular, outlast, scavenge, boast, champion, craft
  (CR 702.43, 702.107, 702.97, 702.142, 702.72, 702.167).
- Casualty and conspire (CR 702.153, 702.78): the cost is asked for in `kicker.ts`, the copy is a trigger of `copyKeywords.ts`. Of casualty X the caster chooses X first (`StackData.casualtyX`), then sacrifices a creature with that much power or more; the copy enters with X loyalty.
  Jump-start (CR 702.133) is a way to cast from the graveyard (`castWays.ts`). Suspected (CR 701.60) is in `suspect.ts`;
  bolster (CR 701.39) picks in `effects/choices.ts`.
- What a cost did to the ability's own source (`PaidRecord.source`): the ability finds the card where the cost put it, now or
  in what it sets up for later (CR 400.7j).
- Beam me up (CR 702.196) is a way to cast from the graveyard whose cost includes a creature returned to hand (`castWays.ts`).
- Escalate, devour, dredge, impending, harmonize and flanking (CR 702.120, 702.82, 702.52, 702.176,
  702.180, 702.25): `casting.ts`, `keywordEnters.ts`, `replaceTasks.ts`, `keywordAbilities.ts`.
- Costs may discard a whole hand (`all`), mill (`mill`) or put counters on the source
  (`putCounters`). The rule `ignoresDefender` lets a creature attack despite defender (CR 702.3b).
- `playersWho` counts the players a condition about "that player" holds for; `forPlayer` with
  `thatPlayer` asks it of the player the event was about. Where nobody is named it is by hand.
- `chooseValue` of a color, a creature type or a card name is remembered by the spell that asks
  (`chosen.ts`); an ability writes it into the instructions still to come (`pinChosen`). A mana
  ability that asks stays partial.
- A static ability with zone `graveyard` makes its effects from there (CR 113.6b; `statics.ts`),
  effects of the layers only, no rule changes.
- Morph, megamorph and disguise (CR 702.37, 702.168; `faceDown.ts`): casting the card face down for {3}
  is one of its ways to cast it, judged as the 2/2 it would be; it lies face down on the stack until
  its caster has said which way, so the question tells nobody the card. `cloak.ts` turns it up. What
  was face down is revealed as it leaves the battlefield or the stack and as the game ends (CR 708.9).
- Bestow (CR 702.103; `bestow.ts`): one more way to cast the card, judged as the Aura it would be and
  offered only with something to enchant. `characteristics.ts` makes it an Aura while the spell has that
  way or the permanent has the mark `bestowed` and is attached; `unattach` takes the mark away, so it is
  a creature again and not put into the graveyard (`sba.ts`). A card an effect lets a player cast is
  offered it too when its mana cost is to be paid; not when it is cast without paying (one alternative
  cost only, CR 118.9a), nor when the effect asks for a creature spell, which the Aura is not (CR 702.103d).
- "You may choose two —" (`modal.orNone`): the prompt for the modes accepts none as well (CR 603.3c).
- Something from each player's own hand (`chooses` with a filter in the zone `hand`; `chooseFromHands` in
  `effects/choices.ts`): every player is asked in private and at the same time, also one who holds
  nothing that fits, and only then is anything moved (CR 101.4a).
- Questions about hidden cards. A question that comes only when a card fits, or only when several do, tells the
  others what a hand, a library or a card face down holds (CR 400.2). So where the answer hangs on cards that only
  the player asked knows, they are asked whatever fits: with nothing to choose, by a private `chooseObjects` prompt
  with an empty choice and the same `title`, whose text says why. This holds for discarding and choosing cards of a
  kind (`effects/cards.ts`, `effects/choices.ts`), for costs paid with them (`costs.secretlyShort`, used by
  `effects/counterspells.ts`, `castWays.ts`, `kicker.ts` and `casting.ts`), for "if it's a land card, you may"
  (`effects/flow.ts`), for casting a card face down (`effects/casts.ts`, `casting.ts`), for splicing (`splice.ts`)
  and for beholding. A new
  question of this kind must do the same; `hiddenPass.test.ts` compares what the other seats are sent byte for byte.
- A move sent to a seat does not carry the key of the physical card, except for a commander leaving the command zone
  (`view.eventsFor`): the key is the same in every zone, and would let a card be followed through a hand.
- Cards from outside the game (CR 400.11, 903.11; `outside.ts`, `effects/outside.ts`, `text/grammar/outside.ts`).
  The group's house rule (issue #213) is wider than CR 903.11a on purpose: any card of the player's own card files
  may be chosen, also one outside the colors of their commander and one with the name of a card in their deck or
  already brought in. What stays is CR 400.11b: it is a new card of the game, never an object that is in it. The
  engine cannot know those files: it asks an `outside` question with the filter and the colors of the commander; the
  client searches the files on the player's computer, and the host adds the definition of the card picked to the
  library before it applies the answer (a name the library has already is read as it was). The engine then refuses a
  token, another player's card, and one that does not fit the filter (`outsideFits`, by what is printed: a filter that
  asks anything else is not read). The client leaves out the cards outside the commander's colors until asked, and the
  deck editor tells of the house rule for a deck that has such an effect, found by its step. Only the player asked
  sees the question; the others are told that a card came, and which one only if it is revealed. None may always be
  chosen, also where the text does not say "may", as nobody else can check what a player owns; that is the default.
  The computer player brings none in; it does take a card of its own from exile.
- An extra phase may come after a main phase counted from here (`ExtraPhase.mains`) and untap a group
  as it begins (`untapEach`), worked out then (CR 500.8).
- "Target player" said in two modes is two targets; "each mode must target a different player" marks
  them `apart` (CR 601.2c, 700.2). `counters.byThem`: the player the group belongs to puts them.
- A creature or a card in your graveyard "at random" (`chooses.random`) is drawn from the state's
  generator without a prompt; `greatest` limits a choice or a sacrifice to the greatest power or mana value.

---

## 7. Risks and how the design contains them

**Layer complexity (613).**
- Effects are data in one pipeline ordered by layer and timestamp, and statics are recomputed rather than stored.
- Dependency (613.8) starts as "timestamp order, plus a `partial` flag" when two effects in one layer both change what the other covers. The flag shows a "check this" badge rather than a silent wrong answer.
- Each supported `Modification` has CR-example tests. Nothing outside the supported set becomes an effect: it is `partial`, and the player applies it with fix.

**Parser accuracy on sloppy wording.**
- Confidence is computed, never assumed, and targets are never guessed.
- Partly read abilities ask the controller to confirm, showing `explain` text, before they apply.
- The typo and keyword dictionaries are data, and overrides are written in plain English.
- Coverage reports guide template work.
- Every automatic outcome is logged and can be corrected.

**Infinite loops.**
- A round cap and a repeated-state-hash check in `advance`, a token cap (`LIMITS.maxBattlefield`), and a per-action event cap.
- When a guard trips, automation stops and the active player gets a prompt; the game is never frozen.

**Cost of cloning state.**
- One clone per action at entry (copy-on-apply). Card defs and compiled abilities stay in the immutable `CardLibrary`, outside state.
- Characteristics are not cached from one state to the next (`characteristics.ts` says why). A question that only looks at a state works the board out once: `rules.withOneBoard`, around each view and around the host's sending of one action's result to every seat.
- Views are built once per seat per change.
- The perf test keeps it honest.

**Stalls on a disconnected player.**
- Every prompt has a legal `default`.
- `rulesClock.ts` applies the default after a grace period (the room setting `absentSeconds`, 60 s) while the owing seat is disconnected, using the injectable `clock.ts`.
- Any seated player can trigger it at once with `rulesActFor`.
- AFK but connected players: an optional room turn timer, off by default.
- Leaving permanently is concede (800.4).

**Hidden-information regressions.**
- Only `rules/view.ts` builds what a seat receives, and prompts carry `private` options.
- The log is public only, using the same naming rules as `label()`.
- Auto-pass never depends on hand contents by default, because instant auto-passes would tell opponents something. A seat may opt into "skip when I have nothing castable", with a warning.
- The property tests play seeded random games and scan what every seat is sent.

**Client-supplied card text.**
- Friendly-group trust: the server is authoritative on readings.
- Size caps are enforced; the text lives in memory only (§0).

**Scope creep.**
- "Resolve by hand" is a permanent, first-class answer rather than a stopgap.
- The excluded list below is part of the design; a new mechanic needs a template, an executor and a test, or it stays manual.

### Deliberately left out

- Other formats, sideboards (see "Cards from outside the game" in Stage 6), companion, limited range of influence (801), teams and shared team turns (805, 808-811), Brawl, Commander draft.
- Planechase, Archenemy, Vanguard, Conspiracy (901-905 except 903), and the ante zone.
- Banding.
- Subgames (730), restarting (728), controlling another player (724), attractions, stickers.
- The full dependency system (613.8) beyond what section 6 describes.
- Shortcut negotiation and optional loop handling (733) beyond auto-pass, stops and the loop guard.
- Rewinding more than one undo step, and per-card hand-written scripts. Real cards from `cards.xml` use the same compiler, with no Oracle-specific code.
