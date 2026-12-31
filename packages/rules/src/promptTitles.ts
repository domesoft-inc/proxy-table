// What the computer player knows a question by (bot/mind.ts): the titles and notes it looks for. They
// stand by themselves, so that he can be loaded without the modules that ask.

/** The title of the question itself: the text says who the choice comes from. */
export const VILLAINOUS_TITLE = 'facing a villainous choice';
/** What the text of a mode ends with that has nothing to target. */
export const NO_TARGET_NOTE = ' (nothing to target)';
export const ENLIST_TITLE = 'choosing a creature to tap for enlist';
export const SEPARATE_TITLE = 'separating cards into two piles';
export const PILE_TITLE = 'choosing one of two piles';
export const RESELECT_TITLE = 'choosing what a creature attacks';
/** Which source of damage a shield is against (effects/damage.ts, CR 609.7a). */
export const SOURCE_TITLE = 'choosing a source of damage';
/** Named like the question which way to cast, so that nobody hears of a card that was not shown (the question itself is its caster's alone). */
export const SPLICE_TITLE = 'choosing how to cast a spell';
/** "You may choose not to untap ~ during your untap step" (untapStep.ts); the computer player takes the answer the engine proposes. */
export const STAY_TAPPED_TITLE = 'choosing what stays tapped';
/** "Players can't untap more than one land during their untap steps" (untapStep.ts); the computer player takes the answer the engine proposes. */
export const UNTAP_FEW_TITLE = 'choosing what untaps';
