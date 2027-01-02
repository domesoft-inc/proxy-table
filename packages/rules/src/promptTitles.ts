// What the computer player knows a question by (bot/mind.ts): the titles and notes it looks for. They
// stand by themselves, so that he can be loaded without the modules that ask.

/** The title of the question itself: the text says who the choice comes from. */
export const VILLAINOUS_TITLE = 'facing a villainous choice';
/** What the text of a mode ends with that has nothing to target. */
export const NO_TARGET_NOTE = ' (nothing to target)';
export const ENLIST_TITLE = 'choosing a creature to tap for enlist';
export const SEPARATE_TITLE = 'separating cards into two piles';
export const PILE_TITLE = 'choosing one of two piles';
export const PICK_TITLE = 'choosing among the cards of another player';
export const FRIEND_TITLE = 'choosing friend or foe';
export const RESELECT_TITLE = 'choosing what a creature attacks';
/** Which source of damage a shield is against (effects/damage.ts, CR 609.7a). */
export const SOURCE_TITLE = 'choosing a source of damage';
/** Named like the question which way to cast, so that nobody hears of a card that was not shown (the question itself is its caster's alone). */
export const SPLICE_TITLE = 'choosing how to cast a spell';
/** Time travel (effects/suspend.ts, CR 701.56): what gets one more time counter, then what loses one. */
export const TIME_MORE_TITLE = 'time traveling: adding counters';
export const TIME_LESS_TITLE = 'time traveling: removing counters';
/** Whether a mutating creature goes on top of the one it merges with (mutate.ts, CR 702.140c). */
export const MUTATE_TITLE = 'putting a mutating creature on top or underneath';
/** Whether an opponent pays tribute (tribute.ts, CR 702.104). */
export const TRIBUTE_TITLE = 'deciding about tribute';
/** "You may choose not to untap ~ during your untap step" (untapStep.ts); the computer player takes the answer the engine proposes. */
export const STAY_TAPPED_TITLE = 'choosing what stays tapped';
/** Cipher (effects/cipher.ts): on which creature the card is encoded (CR 702.99a). */
export const CIPHER_TITLE = 'encoding the card on a creature';
/** "Players can't untap more than one land during their untap steps" (untapStep.ts); the computer player takes the answer the engine proposes. */
export const UNTAP_FEW_TITLE = 'choosing what untaps';
/** Of two kinds of counters that would come off a permanent instead of its untapping, which does (untapStep.ts, CR 616.1); the computer player takes the answer the engine proposes. */
export const COUNTERS_OFF_TITLE = 'choosing which counters to remove';
/** In which order the cards of a merged permanent lie in a graveyard or library (pileOrder.ts, CR 731.3a); the computer player leaves them as they lie. */
export const PILE_ORDER_TITLE = 'arranging the cards of one permanent';

/** Which cards to reveal for counters as a permanent enters (amplify, CR 702.38a; enterReveal.ts): the more the better. */
export const SHOW_FOR_COUNTERS_TITLE = 'revealing cards as it enters';
/** Assist (assist.ts, CR 702.132a): whom to ask for help with a cost, and how much that player pays. */
export const ASSIST_TITLE = 'choosing a player to help pay';
/** Of two coins that came up differently one is ignored; and whether another coin is flipped (effects/flow.ts). */
export const COIN_TITLE = 'choosing which coin to ignore';
/** The same for several things at once, a coin for each (effects/laterPlayed.ts). */
export const COINS_TITLE = 'choosing which coins to ignore';
export const FLIP_ON_TITLE = 'deciding whether to flip again';
export const ASSIST_AMOUNT_TITLE = 'deciding how much to help pay';
