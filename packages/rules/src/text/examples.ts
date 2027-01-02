// Invented card lines and how the compiler must read them: the shared table behind compile.test.ts
// and the explain round trip. Every line is invented: none is a real card's or the group's text.
import type { AbilityIR, Confidence } from '../ir.js';

export interface Example {
  text: string;
  /** Read as an instant's or sorcery's text. */
  spell?: boolean;
  /** One entry per ability: kind and confidence. */
  read: [AbilityIR['kind'], Confidence][];
}

const U = 'understood' as const;
const one = (kind: AbilityIR['kind'], conf: Confidence = U): [AbilityIR['kind'], Confidence][] => [[kind, conf]];

export const EXAMPLES: readonly Example[] = [
  // Keywords and keyword lists (CR 702)
  { text: 'Flying', read: one('keyword') },
  { text: 'Flying, haste', read: [['keyword', U], ['keyword', U]] },
  { text: 'First strike, vigilance, and lifelink', read: [['keyword', U], ['keyword', U], ['keyword', U]] },
  { text: 'Hexproof, indestructible', read: [['keyword', U], ['keyword', U]] },
  { text: 'Menace', read: one('keyword') },
  { text: 'Ward {2}', read: one('keyword') },
  { text: 'Ward—Pay 2 life.', read: one('keyword') },
  { text: 'Protection from black', read: one('keyword') },
  { text: 'Equip {3}', read: one('keyword') },
  { text: 'Equip—{1}{R}', read: one('keyword') },
  { text: 'Enchant creature', read: one('keyword') },
  { text: 'Crew 2', read: one('keyword') },
  { text: 'Partner', read: one('keyword') },
  { text: 'Partner with Lady Quill', read: one('keyword') },
  // Mana abilities (CR 605)
  { text: '{T}: Add {G}.', read: one('activated') },
  { text: '{T}: Add {R} or {W}.', read: one('activated') },
  { text: '{T}: Add one mana of any color.', read: one('activated') },
  { text: "{T}: Add one mana of any color in your commander's color identity.", read: one('activated') },
  { text: '{T}: Add {C}{C}.', read: one('activated') },
  { text: '{T}, Sacrifice ~: Add one mana of any color.', read: one('activated') },
  { text: '{1}, {T}: Add {B}{B}.', read: one('activated') },
  { text: '{T}: Add {G} for each Elf you control.', read: one('activated') },
  { text: '{T}: Add {C}. Spend this mana only to cast artifact spells.', read: one('activated') },
  // Enters replacements, evasion and statics
  { text: '~ enters tapped.', read: one('replacement') },
  { text: '~ enters with two +1/+1 counters on it.', read: one('replacement') },
  { text: "~ can't block.", read: one('static') },
  { text: "~ can't be blocked.", read: one('static') },
  { text: 'Other Soldiers you control get +1/+1.', read: one('static') },
  { text: 'Equipped creature gets +2/+0 and has flying.', read: one('static') },
  { text: 'Enchanted creature gets +1/+1 and has vigilance.', read: one('static') },
  { text: 'Creatures you control have haste.', read: one('static') },
  { text: 'Other Elves you control get +1/+1 and have trample.', read: one('static') },
  { text: '~ gets +1/+1 for each artifact you control.', read: one('static') },
  // Triggers (CR 603)
  { text: 'When ~ enters, draw a card.', read: one('triggered') },
  { text: 'When ~ enters, create two 1/1 white Soldier creature tokens.', read: one('triggered') },
  { text: 'Whenever you cast an instant or sorcery spell, create a Treasure token.', read: one('triggered') },
  { text: 'Whenever ~ attacks, put a +1/+1 counter on it.', read: one('triggered') },
  { text: 'Whenever another creature you control dies, you gain 1 life.', read: one('triggered') },
  { text: 'Whenever ~ deals combat damage to a player, draw a card.', read: one('triggered') },
  { text: 'At the beginning of your end step, create a Food token.', read: one('triggered') },
  { text: 'At the beginning of your upkeep, each opponent loses 1 life.', read: one('triggered') },
  { text: 'Whenever another creature enters under your control, scry 1.', read: one('triggered') },
  { text: 'When ~ dies, create a Clue token.', read: one('triggered') },
  { text: 'When ~ enters, ~ deals 3 damage to any target.', read: one('triggered') },
  { text: 'When ~ enters, destroy target artifact an opponent controls.', read: one('triggered') },
  { text: "When ~ enters, return target creature to its owner's hand.", read: one('triggered') },
  { text: 'When ~ enters, target creature gets +2/+2 until end of turn.', read: one('triggered') },
  { text: 'When ~ enters, target creature you control gains flying until end of turn.', read: one('triggered') },
  { text: 'When ~ enters, tap target creature an opponent controls.', read: one('triggered') },
  { text: 'When ~ enters, untap target land.', read: one('triggered') },
  { text: 'When ~ enters, each player discards a card.', read: one('triggered') },
  { text: 'When ~ enters, mill three cards.', read: one('triggered') },
  { text: 'When ~ enters, you may draw a card. If you do, discard a card.', read: one('triggered') },
  { text: 'When ~ enters, return target creature card from your graveyard to your hand.', read: one('triggered') },
  { text: 'Whenever ~ attacks, it gets +1/+0 and gains first strike until end of turn.', read: one('triggered') },
  { text: 'When ~ enters, create a 2/2 green Wolf creature token with "When this creature dies, you gain 2 life."', read: one('triggered') },
  // Activated abilities (CR 602, 606)
  { text: '{1}, {T}: Draw a card.', read: one('activated') },
  { text: '{2}, Sacrifice ~: Destroy target enchantment.', read: one('activated') },
  { text: '{T}: Target creature gets +1/+1 until end of turn.', read: one('activated') },
  { text: '{R}: ~ gets +1/+0 until end of turn.', read: one('activated') },
  { text: '{T}, Sacrifice a creature: Each opponent loses 2 life.', read: one('activated') },
  { text: '{3}{G}: Put a +1/+1 counter on target creature. Activate only as a sorcery.', read: one('activated') },
  { text: '{T}: Scry 1.', read: one('activated') },
  { text: 'Sacrifice another creature: Untap ~.', read: one('activated') },
  { text: '+1: Draw a card.', read: one('activated') },
  { text: '-3: Destroy target creature.', read: one('activated') },
  // Spells
  { text: 'Choose one —\n• Draw two cards.\n• Create a Treasure token.', spell: true, read: one('spell') },
  { text: 'Draw two cards, then discard a card.', spell: true, read: one('spell') },
  { text: 'Destroy target creature. Its controller gains 3 life.', spell: true, read: one('spell') },
  { text: '~ deals 4 damage to target creature or planeswalker.', spell: true, read: one('spell') },
  { text: 'Target player mills four cards.', spell: true, read: one('spell') },
  { text: 'Exile target nonland permanent.', spell: true, read: one('spell') },
  { text: 'Counter target spell.', spell: true, read: one('spell') },
  // Degrading cleanly: unread words are kept, targets are never guessed
  { text: 'Whenever ~ attacks, draw a card and wibble a widget.', read: one('triggered', 'none') },
  { text: 'When ~ enters, each opponent sacrifices a creature.', read: one('triggered') },
  { text: 'When ~ enters, glorp target creature.', read: one('triggered', 'none') },
  // CR 610.3: an exile with a duration tied to its source (linked.ts)
  { text: 'When ~ enters, exile target creature an opponent controls until ~ leaves the battlefield.', read: one('triggered') },
  { text: 'When ~ enters, exile all creatures until ~ leaves the battlefield.', read: one('triggered', 'none') },
  { text: 'The lanterns hum softly.', read: one('unread', 'none') },
  // One permanent for each opponent, and "that many" in one of several modes (handOutPlay, modesThatManyPlay)
  { text: "When ~ enters, create two 1/1 green Saproling creature tokens. They're goaded for the rest of the game. For each of those permanents, choose a different opponent. Each opponent gains control of the permanent for which they were chosen.", read: one('triggered') },
  { text: 'Choose one —\n• Draw a card.\n• Remove all -1/-1 counters from target creature. Put that many +1/+1 counters on that creature.', spell: true, read: one('spell') },
  // What is done to other players, their turns and their cards (opponentsCombatPlay, untilTheirTurnPlay, othersExiledPlay)
  { text: "At the beginning of combat on each player's turn, that player draws a card.", read: one('triggered') },
  { text: 'Target opponent gains protection from everything until their next turn.', spell: true, read: one('spell') },
  { text: "Exile the top two cards of each player's library. For each player, you may cast a spell that player exiled this way without paying its mana cost.", spell: true, read: one('spell') },
];
