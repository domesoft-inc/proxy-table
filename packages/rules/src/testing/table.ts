// Whole games for tests: a table made by engine.newGame from decks of invented cards, and the
// stock decks the end-to-end, replay and property tests share.
import type { GameSetup } from '../contracts.js';
import { newGame } from '../engine.js';
import type { AbilityIR } from '../ir.js';
import { dataSpan, tapForMana } from '../ir.js';
import { defKey } from '../library.js';
import type { RulesSettings, Seat } from '../state.js';
import { seedFrom } from '../rng.js';
import type { Table } from './harness.js';
import type { BasicLandType, CardSpec } from './scenario.js';
import { written } from './play.js';
import { artifact, basic, commander, creature, instant, libraryOf, sorcery } from './scenario.js';

/** The library and the newGame setup for one list of cards per seat (commanders marked with commander()). */
export function setupOf(bySeat: readonly (readonly CardSpec[])[], over: Partial<Omit<GameSetup, 'decks'>> = {}): { lib: Table['lib']; setup: GameSetup } {
  // One definition per seat and name, however many copies the deck holds.
  const unique = bySeat.map((cards) => cards.filter((c, i) => cards.findIndex((o) => o.card.name === c.card.name) === i));
  return {
    lib: libraryOf(unique),
    setup: {
      decks: bySeat.map((cards, seat) => ({
        commanders: cards.filter((c) => c.commander).map((c) => defKey(seat, c.card.name)),
        cards: cards.filter((c) => !c.commander).map((c) => defKey(seat, c.card.name)),
      })),
      settings: {},
      startingPlayer: null,
      ...over,
    },
  };
}

/** A new game of these decks, waiting for the first mulligan decision. */
export function newTable(bySeat: readonly (readonly CardSpec[])[], seed: number, over: { startingPlayer?: Seat | null; settings?: Partial<RulesSettings> } = {}): Table {
  const { lib, setup } = setupOf(bySeat, over);
  return { state: newGame(lib, setup, seedFrom([seed])), lib };
}

/** A triggered ability given as data, whose effect the players carry out by hand. */
export function triggerByHand(text: string, when: Extract<AbilityIR, { kind: 'triggered' }>['when']): AbilityIR {
  return { kind: 'triggered', conf: 'understood', span: dataSpan(text), when, optional: false, effect: { steps: [{ op: 'manual', text }] } };
}

const COLORS: { land: BasicLandType; pip: string; word: string }[] = [
  { land: 'Forest', pip: 'G', word: 'Moss' },
  { land: 'Mountain', pip: 'R', word: 'Slag' },
  { land: 'Swamp', pip: 'B', word: 'Murk' },
  { land: 'Plains', pip: 'W', word: 'Chalk' },
];

/**
 * A stock deck for a seat: one colour, a commander, 15 basic lands and 24 spells that between
 * them use every Stage 1 combat keyword, a triggered ability given as data, a mana rock, a
 * legendary permanent (two copies, for the legend rule) and spells that resolve by hand.
 * Names carry the seat number, so no two seats share a card name.
 */
export function stockDeck(seat: Seat): CardSpec[] {
  const c = COLORS[seat % COLORS.length] as (typeof COLORS)[number];
  const p = '{' + c.pip + '}';
  const n = (name: string): string => c.word + ' ' + name + ' ' + seat;
  const relic = artifact(n('Relic'), '{1}', { supertypes: ['legendary'] });
  return [
    commander(n('Chief'), '{2}' + p, 4, 4, { keywords: ['trample'] }),
    ...Array.from({ length: 15 }, () => basic(c.land)),
    creature(n('Scout'), p, 1, 1, { keywords: ['flying'] }),
    creature(n('Scout'), p, 1, 1, { keywords: ['flying'] }),
    creature(n('Lancer'), '{1}' + p, 2, 1, { keywords: ['firstStrike'] }),
    creature(n('Lancer'), '{1}' + p, 2, 1, { keywords: ['firstStrike'] }),
    creature(n('Asp'), p, 1, 1, { keywords: ['deathtouch'] }),
    creature(n('Medic'), '{1}' + p, 2, 2, { keywords: ['lifelink'] }),
    creature(n('Brute'), '{2}' + p, 3, 3, { keywords: ['menace'] }),
    creature(n('Tusker'), '{3}' + p, 5, 4, { keywords: ['trample'] }),
    creature(n('Sentry'), '{1}' + p, 1, 3, { keywords: ['vigilance', 'reach'] }),
    creature(n('Runner'), '{1}' + p, 2, 1, { keywords: ['haste'] }),
    creature(n('Duelist'), '{2}' + p, 2, 2, { keywords: ['doubleStrike'] }),
    creature(n('Wall'), '{1}' + p, 0, 4, { keywords: ['defender'] }),
    creature(n('Mourner'), '{1}' + p, 1, 2, { abilities: [triggerByHand('Whenever another creature dies, you gain 1 life.', { ev: 'dies', filter: { types: ['creature'], other: true } })] }),
    creature(n('Herald'), '{1}' + p, 1, 1, { abilities: [triggerByHand('When this enters, each opponent loses 1 life.', { ev: 'enters', filter: { nameIsSelf: true } })] }),
    creature(n('Bear'), '{1}' + p, 2, 2),
    creature(n('Bear'), '{1}' + p, 2, 2),
    creature(n('Giant'), '{4}' + p, 6, 6),
    relic,
    relic,
    artifact(n('Stone'), '{2}', { abilities: [tapForMana('C')] }),
    instant(n('Trick'), p, { text: 'Target creature gets +2/+2 until end of turn.' }),
    instant(n('Trick'), p, { text: 'Target creature gets +2/+2 until end of turn.' }),
    sorcery(n('Rite'), '{1}' + p, { text: 'Draw two cards.' }),
    sorcery(n('Rite'), '{1}' + p, { text: 'Draw two cards.' }),
  ];
}

/**
 * Invented cards WRITTEN AS RULES TEXT, one line each: type line, cost, power/toughness, text
 * ("~" is the card's own name, "{P}" its colour's mana symbol). The text compiler reads them as
 * it reads a player's deck, so the random games of the property tests carry out real effects:
 * searching and looking at libraries, revealing, discarding, paying, targets, statics, Auras,
 * Equipment, keywords, replacement effects and delayed triggers.
 */
export const TEXT_CARDS: readonly (readonly [name: string, type: string, cost: string, pt: string, text: string])[] = [
  ['Tutor', 'Sorcery', '{1}{P}', '', 'Search your library for a creature card, reveal it, put it into your hand, then shuffle.'],
  ['Ramp', 'Sorcery', '{1}{P}', '', 'Search your library for a basic land card, put it onto the battlefield tapped, then shuffle.'],
  ['Sift', 'Sorcery', '{P}', '', 'Look at the top three cards of your library. Put one of them into your hand and the rest on the bottom of your library in any order.'],
  ['Dowse', 'Sorcery', '{1}{P}', '', 'Look at the top four cards of your library. You may reveal a creature card from among them and put it into your hand. Put the rest on the bottom of your library in a random order.'],
  ['Rush', 'Sorcery', '{P}', '', 'Exile the top card of your library. You may play it this turn.'],
  ['Omen', 'Instant', '{P}', '', 'Scry 2, then draw a card.'],
  ['Loot', 'Instant', '{P}', '', 'Draw two cards, then discard a card.'],
  ['Mindrot', 'Sorcery', '{1}{P}', '', 'Target opponent discards a card unless that player pays {2}.'],
  ['Crumble', 'Sorcery', '{1}{P}', '', 'Each player mills two cards.'],
  ['Bolt', 'Instant', '{P}', '', '~ deals 3 damage to any target.'],
  ['Flashfire', 'Sorcery', '{P}', '', '~ deals 2 damage to any target.\nFlashback {2}{P}'],
  ['Doom', 'Instant', '{1}{P}', '', 'Destroy target creature.'],
  ['Gust', 'Instant', '{P}', '', "Return target creature to its owner's hand."],
  ['Denial', 'Instant', '{1}{P}', '', 'Counter target spell unless its controller pays {2}.'],
  ['Frost', 'Instant', '{P}', '', "Tap target creature. It doesn't untap during its controller's next untap step."],
  ['Kindle', 'Sorcery', '{P}', '', 'Create a 1/1 red Elemental creature token with haste. Sacrifice it at the beginning of the next end step.'],
  ['Brawl', 'Sorcery', '{1}{P}', '', 'Target creature you control fights target creature you don\'t control.'],
  ['Choice', 'Instant', '{1}{P}', '', 'Choose one —\n• Draw a card.\n• Target creature gets +2/+2 until end of turn.\n• Create a Treasure token.'],
  ['Reaper', 'Creature — Horror', '{2}{P}', '2/2', 'When ~ enters, each opponent sacrifices a creature.'],
  ['Forager', 'Creature — Elf', '{1}{P}', '1/1', 'When ~ enters, you may pay {1}. If you do, create a Treasure token.'],
  ['Warden', 'Creature — Soldier', '{1}{P}', '2/2', 'Ward {1}'],
  ['Ghost', 'Creature — Spirit', '{1}{P}', '1/1', 'Hexproof\nIf ~ would die, exile it instead.'],
  ['Revenant', 'Creature — Zombie', '{2}{P}', '2/2', 'Undying'],
  ['Monk', 'Creature — Monk', '{1}{P}', '1/2', 'Prowess'],
  ['Blight', 'Creature — Rat', '{1}{P}', '1/1', 'Infect'],
  ['Drifter', 'Creature — Bird', '{3}{P}', '3/3', 'Flying\nCycling {1}'],
  ['Captain', 'Creature — Soldier', '{2}{P}', '2/2', 'Other Soldiers you control get +1/+1 and have vigilance.'],
  ['Martyr', 'Creature — Soldier', '{P}', '1/1', 'When ~ dies, you gain life equal to its power.'],
  ['Mugger', 'Creature — Rogue', '{1}{P}', '2/1', 'Whenever ~ deals combat damage to a player, that player discards a card.'],
  ['Pyro', 'Creature — Shaman', '{2}{P}', '2/2', 'When ~ enters, you may discard a card. When you do, ~ deals 2 damage to any target.'],
  ['Blade', 'Artifact — Equipment', '{1}', '', 'Equipped creature gets +2/+1 and has trample.\nWhenever equipped creature deals combat damage to a player, draw a card.\nEquip {1}'],
  ['Weight', 'Enchantment — Aura', '{P}', '', 'Enchant creature\nEnchanted creature gets -2/-1.'],
  ['Banner', 'Enchantment', '{1}{P}', '', 'Creatures you control have haste.\nWhenever you attack, you gain 1 life.'],
  ['Glade', 'Land', '', '', '~ enters tapped unless you control two or more other lands.\n{T}: Add {P}.'],
  // Stage 6: counted amounts, conditions inside effects, whose things, modes with costs.
  ['Bloom', 'Sorcery', '{2}{P}', '', 'Create X 1/1 green Saproling creature tokens, where X is the number of lands you control.'],
  ['Wither', 'Instant', '{1}{P}', '', 'Target creature gets -X/-X until end of turn, where X is the number of creatures you control.'],
  ['Rally', 'Sorcery', '{1}{P}', '', 'Put a +1/+1 counter on each creature you control. Then, if you control three or more creatures, draw a card.'],
  ['Arrow', 'Instant', '{P}', '', '~ deals 1 damage to target creature. If that creature has flying, destroy it.'],
  ['Swap', 'Instant', '{P}', '', 'Exile target artifact. Its controller creates a 1/1 white Citizen creature token.'],
  ['Shout', 'Sorcery', '{P}', '', 'Choose one and pay the additional cost. If you control a Bird, cast it without paying the additional cost.\n• {1} — Draw a card.\n• {2} — ~ deals 2 damage to any target.'],
  ['Lasher', 'Creature — Snake', '{1}{P}', '2/2', 'Whenever ~ attacks, tap target creature defending player controls.'],
  ['Biter', 'Creature — Wolf', '{1}{P}', '2/3', 'Whenever ~ attacks or blocks, it gets +1/+0 until end of turn.\nWhenever ~ deals combat damage to a creature, put a +1/+1 counter on ~.'],
  ['Marsh', 'Land', '', '', '~ enters tapped unless you control a Forest or an Island.\n{T}: Add {P}.'],
  ['Fiend', 'Creature — Vampire', '{2}{P}', '3/3', 'Whenever a creature dealt damage by ~ this turn dies, put a +1/+1 counter on ~.'],
  ['Scribe', 'Creature — Human', '{1}{P}', '1/3', 'Whenever you cast your second spell each turn, draw a card.\nWhenever an opponent casts their first spell each turn, you gain 1 life.'],
  ['Altar', 'Artifact', '{2}', '', '{1}: Draw a card. Activate only once each turn and only if a creature you control died this turn.'],
  ['Stalker', 'Creature — Rogue', '{1}{P}', '1/1', 'When ~ enters, put two +1/+1 counters on it if an opponent lost life this turn.\nAt the beginning of your end step, if ~ attacked this turn, you gain 1 life.'],
  ['Mauler', 'Creature — Ogre', '{2}{P}', '2/2', 'Whenever ~ deals combat damage to a player, that player discards that many cards.'],
  ['Ferryman', 'Creature — Spirit', '{2}{P}', '2/2', "Whenever ~ attacks, you may draw a card. If you don't, you gain 1 life."],
  ['Shove', 'Instant', '{1}{P}', '', "Return target creature to its owner's hand. You may have that player discard a card."],
  ['Wheel', 'Sorcery', '{2}{P}', '', 'Discard your hand, then draw three cards.'],
  ['Net', 'Instant', '{P}', '', 'Tap target creature and put a stun counter on it.'],
  ['Scout', 'Creature — Human', '{1}{P}', '1/1', 'When ~ enters, muster. (Draw a card, then discard a card. If you discard a nonland card this way, create a 1/1 white Soldier creature token.)'],
  ['Veil', 'Instant', '{P}', '', "Target creature can't be blocked this turn and gains lifelink until end of turn."],
  ['Tale', 'Enchantment — Saga', '{1}{P}', '', 'I — Create a 1/1 green Saproling creature token.\nII, III — You gain 2 life.'],
  ['Balm', 'Instant', '{P}', '', 'Remove all -1/-1 counters from target creature.'],
  ['Glider', 'Creature — Bird', '{1}{P}', '1/1', "~ can't be blocked except by creatures with flying."],
  ['Quake', 'Sorcery', '{2}{P}', '', '~ deals 1 damage to each creature without flying.'],
  ['Hat', 'Enchantment — Aura', '{P}', '', 'Enchant creature\nEnchanted creature gets +1/+1 and is a Wizard in addition to its other types.'],
  ['Gift', 'Sorcery', '{P}', '', 'Target opponent creates a Treasure token.'],
  ['Tide', 'Sorcery', '{P}', '', 'Proliferate.'],
  ['Fog', 'Instant', '{P}', '', 'Prevent all combat damage that would be dealt this turn.'],
  ['Hold', 'Instant', '{P}', '', 'Prevent all combat damage that would be dealt to and dealt by target creature this turn.'],
  ['Gambler', 'Creature — Human', '{1}{P}', '1/1', '{1}: Flip a coin. If you win the flip, you gain 3 life. If you lose the flip, you lose 1 life.'],
  ['Digger', 'Creature — Dwarf', '{1}{P}', '1/1', 'Whenever you mill one or more land cards, you gain 2 life.\n{1}: Mill three cards.'],
  ['Battery', 'Artifact', '{1}', '', "{T}: Add {P}. You don't lose this mana until end of turn."],
  // Choices made as an effect resolves, and quoted abilities, which choose their own targets when they are used.
  ['Jab', 'Sorcery', '{P}', '', 'Choose an opponent. That player discards a card.'],
  ['Verdict', 'Sorcery', '{1}{P}', '', 'Target opponent chooses a creature they control. Destroy it.'],
  ['Drill', 'Sorcery', '{1}{P}', '', 'Create a 1/4 white Wall creature token with "Whenever this creature attacks, tap target creature."'],
  ['Lesson', 'Instant', '{P}', '', 'Target creature gains "{T}: This creature deals 1 damage to any target." until end of turn.'],
  ['Leash', 'Enchantment — Aura', '{P}', '', 'Enchant creature\nEnchanted creature has "{1}: Tap target creature."'],
  // Turns and phases. The random games cannot become endless through them: every game is a fixed
  // number of actions (properties.node.test.ts ACTIONS), not of turns, each extra turn or phase
  // costs a card and its mana, and a skipped turn uses up the effect that skipped it (CR 614.10a).
  ['Encore', 'Sorcery', '{2}{P}', '', 'Take an extra turn after this one.'],
  ['Spur', 'Sorcery', '{1}{P}', '', 'Untap all creatures that attacked this turn. After this main phase, there is an additional combat phase followed by an additional main phase.'],
  ['Lull', 'Sorcery', '{1}{P}', '', 'Target player skips their next turn.'],
  ['Hush', 'Instant', '{1}{P}', '', 'Target player skips their next combat phase this turn.'],
  ['Dusk', 'Instant', '{2}{P}', '', 'End the turn.'],
  ['Recall', 'Instant', '{1}{P}', '', 'End the combat phase.'],
  // Crew and suspend (CR 702.122, 702.62): a cost paid with creatures' power, a card that waits in exile and is cast from there.
  ['Cart', 'Artifact — Vehicle', '{2}', '3/2', 'Crew 1'],
  ['Sleeper', 'Creature — Beast', '{3}{P}', '3/3', 'Suspend 2—{P}'],
];

const compiled = new Map<Seat, readonly CardSpec[]>();
/**
 * The text cards of a seat, compiled; names carry the colour word and the seat as the stock deck's do.
 * Reading them takes a good part of a second and every random game needs them, so each seat's are read once and
 * frozen: all games share them.
 */
export function textCards(seat: Seat): CardSpec[] {
  let cards = compiled.get(seat);
  if (!cards) compiled.set(seat, cards = deepFreeze(readTextCards(seat)));
  return [...cards];
}
function readTextCards(seat: Seat): CardSpec[] {
  const c = COLORS[seat % COLORS.length] as (typeof COLORS)[number];
  return TEXT_CARDS.map(([name, type, cost, pt, text]) => {
    const full = c.word + ' ' + name + ' ' + seat;
    const fill = (s: string): string => s.replaceAll('{P}', '{' + c.pip + '}');
    return written(full, type, fill(cost), fill(text).replaceAll('~', full), pt === '' ? {} : { pt });
  });
}

/**
 * The deck the random games play: the stock deck and the cards written as text, with one more land
 * for every three of those and a plain creature for every two, so that games with many spells still have
 * attackers and blockers in their few turns.
 */
export function playDeck(seat: Seat): CardSpec[] {
  const c = COLORS[seat % COLORS.length] as (typeof COLORS)[number];
  const guard = (): CardSpec => creature(c.word + ' Guard ' + seat, '{' + c.pip + '}', 1, 3);
  return [
    ...stockDeck(seat),
    ...Array.from({ length: Math.round(TEXT_CARDS.length * 0.3) }, () => basic(c.land)),
    ...Array.from({ length: Math.round(TEXT_CARDS.length / 2) }, guard),
    ...textCards(seat),
  ];
}

/**
 * A deck for the one check that needs combat for certain (properties.node.test.ts): a commander,
 * 16 basic lands and 24 creatures with no abilities that cost one or two mana. Nothing in it can
 * stop an attack or a block, and it does not grow with TEXT_CARDS: keep it that plain.
 */
export function combatDeck(seat: Seat): CardSpec[] {
  const c = COLORS[seat % COLORS.length] as (typeof COLORS)[number];
  const p = '{' + c.pip + '}';
  const n = (name: string): string => c.word + ' ' + name + ' ' + seat;
  return [
    commander(n('Chief'), '{2}' + p, 3, 3),
    ...Array.from({ length: 16 }, () => basic(c.land)),
    ...Array.from({ length: 12 }, () => creature(n('Pup'), p, 1, 1)),
    ...Array.from({ length: 12 }, () => creature(n('Bear'), '{1}' + p, 2, 2)),
  ];
}

export function combatDecks(players: number): CardSpec[][] {
  return Array.from({ length: players }, (_, seat) => combatDeck(seat));
}

export function playDecks(players: number): CardSpec[][] {
  return Array.from({ length: players }, (_, seat) => playDeck(seat));
}

/**
 * Decks for the hidden-information property: the play deck's shapes (the cards written as text too), but every card has a
 * name of its own, 'S<seat>-C<nnn>', so that a name seen anywhere identifies one physical card.
 * No name is a prefix of another, and the hyphen keeps a random id from ever looking like one;
 * SECRET_NAME finds them in any text, whatever its case.
 */
export function secretDeck(seat: Seat): CardSpec[] {
  const c = COLORS[seat % COLORS.length] as (typeof COLORS)[number];
  return playDeck(seat).map((spec, i) => {
    const name = 'S' + seat + '-C' + String(i).padStart(3, '0');
    if (spec.card.typeLine.startsWith('Basic Land')) return basic(c.land, name);
    return { ...spec, card: { ...spec.card, name } };
  });
}
export const SECRET_NAME = /S\d-C\d\d\d/gi;

export function secretDecks(players: number): CardSpec[][] {
  return Array.from({ length: players }, (_, seat) => secretDeck(seat));
}

/** Stock decks for a table of this many players. */
export function stockDecks(players: number): CardSpec[][] {
  return Array.from({ length: players }, (_, seat) => stockDeck(seat));
}

/** Freezes a value all the way down, to prove a function does not mutate it. */
export function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const v of Object.values(value)) deepFreeze(v);
  }
  return value;
}
