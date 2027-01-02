// Public entry point of @proxytable/rules: a pure Commander rules engine (docs/RULES-ENGINE.md).
//
// The server (and the browser demo) uses only what this file exports:
//
//   const lib = makeLibrary(defs);                       // card data, immutable, outside the state
//   let state = newGame(lib, setup, seedFrom(numbers));  // plain JSON from here on
//   const r = apply(state, lib, seat, action, state.v);  // never changes the state passed in
//   if (r.ok) state = r.state; else show(r.reason, r.fix);
//   send(seat, viewFor(state, lib, seat));               // the only way information leaves
//
// Stages 1, 2, 4 and 5 (docs/RULES-ENGINE.md section 6) are built: whole games run through these
// functions, card text is compiled by compileCard, and an understood effect is carried out by the
// engine itself (effects.ts); what it cannot do is asked by hand, never a stall or a throw.

// Types, state helpers and data builders (item 1a, the contract).
export * from './state.js';
export * from './ir.js';
export * from './library.js';
export * from './events.js';
export * from './prompts.js';
export * from './actions.js';
export * from './clone.js';
export * from './rng.js';
export * from './typeLine.js';
export type * from './contracts.js';
/** What was chosen for a permanent as it entered ("As ~ enters, choose a color", CR 614.12): the stored choice read safely, and in words. chosen.ts. */
export { chosenWords, readChosen } from './chosen.js';
export type { Chosen } from './chosen.js';

/**
 * newGame(lib, setup, seed): a new game ready for its first decision (CR 103).
 * apply(state, lib, seat, action, v): one action applied to a copy; a Refusal says why not.
 * legalActions(state, lib, seat): what a seat can do now.
 * defaultAnswer(state, lib, seat): the action that moves the game on for a seat it waits for.
 * waitingOn(state): who the game is waiting for.
 * takesLate(state, seat, action, from): whether apply takes it from an older table, given what was seen there (glimpse).
 * All are implemented in engine.ts.
 */
export { apply, defaultAnswer, goOn, legalActions, newGame, setupEvents, takesLate, waitingOn } from './engine.js';

/** glimpse(state): what a "pass until" pressed on this version needs to know of it, should it arrive late. passing.ts. */
export { glimpse } from './passing.js';
export type { Glimpse } from './passing.js';

/** viewFor(state, lib, seat): everything a seat may see. Implemented in view.ts by Stage 1 item A. */
export { canSee, knownSource, viewFor } from './view.js';

/**
 * eventsFor(state, lib, seat, events): the events a seat may be sent, with the ids of objects
 * hidden from that seat blanked. Send these, never the raw events of apply. view.ts.
 */
export { eventsFor } from './view.js';

/**
 * withOneBoard(state, lib, answer): runs answer, in which every viewFor and eventsFor of this state shares
 * one working-out of the board. answer must not change the state. rules.ts.
 */
export { withOneBoard } from './rules.js';
/** isAutomatic(ability): whether the engine carries out the whole ability with nothing left to resolve by hand. cardIsAutomatic(def): the same of the whole card, which must be one that can be played. effects.ts. */
export { cardIsAutomatic, isAutomatic } from './effects.js';

/**
 * castDuringResolution(state, lib, seat, card, { free, via }, resume, declined): casts a card while a
 * spell or ability resolves (CR 608.2g), with or without paying its mana cost; castNowProblem says
 * why it cannot be. castWays lists the ways a card may be cast now (CR 601.2b, 118.9). casting.ts, castWays.ts.
 */
export { castDuringResolution, castNowProblem } from './casting.js';
export { castWays, grantCast, seenTopCards } from './castWays.js';
export type { WayOption } from './castWays.js';

/**
 * copySpellOnStack(state, lib, spell, controller): puts a copy of a spell on the stack (CR 707.10), not
 * cast; copyProblem says why a spell cannot be copied by the game. copies.ts.
 */
export { copyProblem, copySpellOnStack } from './copies.js';

/**
 * Designations of players and emblems, all public: monarchOf(state) is the monarch's seat or null (CR 726),
 * hasBlessing(state, seat) the city's blessing (CR 702.131c), emblemsOf(state, seat) a player's emblems
 * (CR 114). monarch.ts, blessing.ts, emblems.ts.
 */
export { monarchOf } from './monarch.js';
export type { DungeonName } from './dungeons.js';
export { hasBlessing } from './blessing.js';
export { emblemsOf, emblemText } from './emblems.js';

/** checkDeck(lib, deck): the deck-building warnings of a Commander deck (CR 903.5, 702.124). commander.ts. */
export { checkDeck } from './commander.js';

/** outsideFits(filter, def): whether a card from outside the game is what the 'outside' question asks for; a client looks through its card files with it. outside.ts. */
export { outsideFits } from './outside.js';

/** describeEvent(state, lib, event, names): a public log line. Implemented in log.ts by Stage 1 item A. */
export { describe as describeEvent } from './log.js';

/** The keyword table (CR 702). keywords.ts, Stage 1 item D. */
export { KEYWORDS, keywordByName } from './keywords.js';

/** The card-text compiler (docs section 3): printed text to ability IR, with a confidence per ability. */
export { COMPILER_VERSION, compileCard, compileCards, compileText, learnKeywords, learnNames, learnSubtypes } from './text/compile.js';
export type { CompileOptions, KeywordBook } from './text/compile.js';
export { explainAbilities, explainAbility } from './text/explain.js';
export * from './overrides.js';
/**
 * The loop shortcut (CR 733.2): SeatView.loop is the offer, the 'loop' action takes it. An agreed loop is
 * played in parts: after every accepted action call goOn(state, lib) until it says null. loops.ts.
 */
export { loopUnderWay, MAX_LOOP_TIMES } from './loops.js';
export type { LoopOffer } from './loops.js';
export { whyNot } from './casting.js';
