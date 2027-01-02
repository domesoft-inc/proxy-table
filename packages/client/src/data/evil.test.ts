// The evil score on invented cards: what counts, what only reads alike, and how a deck adds up.
import { describe, expect, it } from 'vitest';
import { cardEvil, deckEvil, evilLabel, evilText, titleOf, titleOfCard, withVotes } from './evil.js';
import { evilOf, learnEvil, parseEvilList } from './evilList.js';

const card = (text: string, typeLine = 'Enchantment', name = 'Grim Tidings') => ({ name, typeLine, text });
const why = (text: string, typeLine?: string, name?: string): string[] => cardEvil(card(text, typeLine, name)).reasons.map((r) => r.why);

describe('a card', () => {
  it.each([
    ['Take an extra turn after this one.', 'Sorcery', 'Takes extra turns'],
    ['Destroy all lands.', 'Sorcery', 'Destroys all lands'],
    ['Destroy all Islands.', 'Sorcery', 'Destroys every land of a type'],
    ['Players skip their untap steps.', 'Enchantment', 'Nobody untaps'],
    ["Nonland permanents don't untap during their controllers' untap steps.", 'Enchantment', 'Keeps everything tapped'],
    ['Whenever an opponent casts a spell, you may draw a card unless that player pays {1}.', 'Enchantment', 'Taxes what others do'],
    ['Whenever an opponent draws a card, that player may pay {2}.', 'Enchantment', 'Taxes what others do'],
    ["Your opponents can't cast spells from anywhere other than their hands.", 'Creature — Human', 'Stops others casting'],
    ['Each opponent discards their hand.', 'Sorcery', 'Empties hands'],
    ['Each opponent sacrifices a creature of their choice.', 'Sorcery', 'Makes everyone sacrifice'],
    ['Gain control of target creature.', 'Sorcery', 'Steals what others have'],
    ['Return target nonland permanent you don’t control to its owner’s hand.\nOverload {6}{U}', 'Instant', 'Hits everyone else at once'],
    ['Destroy all creatures.', 'Sorcery', 'Destroys everything'],
    ["Creatures can't attack you unless their controller pays {2} for each.", 'Enchantment', "Others can't attack you"],
    ["Enchanted creature can't attack or block.", 'Enchantment — Aura', 'Locks a creature down'],
    ['Enchanted creature loses all abilities and has base power and toughness 0/1.', 'Enchantment — Aura', 'Locks a creature down'],
    ["Enchanted creature gets +2/+2 and can't attack you or planeswalkers you control.", 'Enchantment — Aura', 'Keeps a creature off its player'],
    ['Enchanted creature gets +1/+1 and is goaded.', 'Enchantment — Aura', 'Forces creatures to attack'],
    ['Whenever you gain life, target opponent loses that much life.', 'Enchantment', 'Drains a player again and again'],
    ['Whenever you cast an enchantment spell, you may draw a card.', 'Creature — Druid', 'Draws card after card'],
    ['{T}: Untap target attacking creature. Prevent all combat damage that would be dealt to and dealt by that creature this turn.', 'Land', 'Turns attackers aside, again and again'],
    ['All damage that would be dealt to you is dealt to enchanted creature instead.', 'Enchantment — Aura', "Can't be hurt"],
  ])('%s', (text, typeLine, reason) => {
    expect(why(text, typeLine)[0]).toBe(reason);
  });

  it.each([
    ['its own drawback', 'You skip your draw step.'],
    ['its own drawback, by name', "Grim Tidings can't attack unless you control another creature.", 'Creature — Wall'],
    ['paying with its own lands', 'When this creature enters, sacrifice it unless you sacrifice five lands.', 'Creature — Beast'],
    ['its own lands coming back', 'Return all lands you control to your hand.', 'Sorcery'],
    ['a turn of its own to untap', "This artifact doesn't untap during your untap step.", 'Artifact'],
    ['poison it only looks for', 'If an opponent has three or more poison counters, draw a card.'],
    ['what a reminder says', 'Flying (Players skip their untap steps.)', 'Creature — Bird'],
    ['nothing at all', '', 'Creature — Bear'],
    ['mana', '{T}: Add {G}.', 'Creature — Elf Druid'],
  ])('is not evil for %s', (...[, text, typeLine]) => {
    expect(why(text!, typeLine)).toEqual([]);
  });

  // Wordings that were once misread: what is wanted is the whole-number score.
  it.each([
    [10, 'Destroy all artifacts, creatures, and lands.', 'Sorcery'],
    [10, "Return all permanents to their owners' hands.", 'Sorcery'],
    [4, 'Destroy all artifacts, creatures, and enchantments.', 'Sorcery'],
    [4, 'Destroy all permanents except for artifacts and lands.', 'Sorcery'],
    [3, 'Creatures and nonbasic lands your opponents control enter tapped.', 'Enchantment'],
    [3, 'Permanents your opponents control enter tapped.', 'Enchantment'],
    [6, "Nonbasic lands don't untap during their controllers' untap steps.", 'Enchantment'],
    [7, 'At the beginning of your upkeep, if you have 5 or less life, sacrifice this enchantment and take an extra turn after this one.', 'Enchantment'],
    [0, 'Target creature you control gains hexproof until end of turn.\nOverload {1}{U}', 'Instant'],
    [0, 'Your maximum hand size is reduced by two.', 'Enchantment'],
    [5, "Each opponent's maximum hand size is reduced by seven.", 'Enchantment'],
    [2, 'Target player discards all cards of that color.', 'Sorcery'],
    [0, 'Destroy all Swamps you control.', 'Sorcery'],
    [0, 'Destroy all permanents named Tin Fly.', 'Sorcery'],
    [0, 'At the beginning of your upkeep, any opponent may pay {2}. If they do, that player gains control of this creature.', 'Creature — Djinn'],
    [8, 'Whenever an opponent casts a creature spell, you gain control of it.', 'Enchantment'],
    [0, 'Search your library for up to three cards with the same name as target creature, exile them, then shuffle.', 'Sorcery'],
    [6, "Your opponents cannot cast spells.", 'Enchantment'],
    [6, "Noncreature spells with mana value 4 or greater can't be cast.", 'Enchantment'],
    [6, 'Each opponent can cast spells only any time they could cast a sorcery.', 'Enchantment'],
    [6, 'Each player can only cast one spell each turn.', 'Enchantment'],
    [4, 'Spells your opponents cast cost an additional {2}.', 'Enchantment'],
    [4, 'Your opponents discard a card.', 'Sorcery'],
    [4, 'All opponents sacrifice a creature.', 'Sorcery'],
    [6, 'Target player discards his or her hand.', 'Sorcery'],
    [6, 'Non-basic lands are Mountains.', 'Enchantment'],
    [3, 'Destroy two target lands.', 'Sorcery'],
    [9, "Destroy all of target opponent's lands.", 'Sorcery'],
    [4, 'Destroy all nonblack creatures.', 'Sorcery'],
    [4, 'Bury all creatures.', 'Sorcery'],
    [4, 'Destroy all Humans.', 'Sorcery'],
    [7, 'Take another turn after this one.', 'Sorcery'],
    [6, 'Annihilator X', 'Creature — Eldrazi'],
    [4, 'Flying, storm', 'Creature — Bird'],
    [0, '({T}: Add {U}.)', 'Basic Land — Island'],
  ])('is %d for: %s', (wanted, text, typeLine) => {
    expect(cardEvil(card(text, typeLine), typeLine.startsWith('Basic') ? 0.9 : 0).shown).toBe(wanted);
  });

  it('is a little evil for what every deck does, and worse for doing it again and again', () => {
    expect(cardEvil(card('Destroy target creature.', 'Instant')).shown).toBe(1);
    expect(cardEvil(card('Counter target spell.', 'Instant')).shown).toBe(2);
    const once = cardEvil(card('Each opponent discards a card.', 'Sorcery'));
    const often = cardEvil(card('At the beginning of your upkeep, each opponent discards a card.'));
    expect(often.value).toBeGreaterThan(once.value);
    expect(often.reasons[0]!.why).toBe('Makes everyone discard, again and again');
  });

  it('counts each kind of thing once, is never above 10, and is not evil for its length', () => {
    const line = 'Each opponent discards a card.';
    expect(cardEvil(card(Array(5).fill(line).join('\n'), 'Sorcery')).value).toBe(cardEvil(card(line, 'Sorcery')).value);
    expect(cardEvil(card('Destroy all lands.\nTake an extra turn after this one.\nEach opponent discards their hand.', 'Sorcery')).value).toBe(10);
  });

  it('takes a score known beforehand over its text when that is higher, and says so', () => {
    const quiet = card('{T}: Add {G} for each creature you control.', 'Land');
    expect(cardEvil(quiet, 2.2)).toMatchObject({ value: 2.2, shown: 2, reasons: [{ kind: 'Reputation' }] });
    const loud = card('Destroy all lands.', 'Sorcery');
    expect(cardEvil(loud, 3)).toEqual(cardEvil(loud));
  });

  it('of the group\'s own goes by its text, also when it has the name of a real one', () => {
    learnEvil('975 Grim Tidings');
    expect([evilOf(card('')).value, evilOf({ ...card(''), isCustom: true }).value]).toEqual([9.75, 0]);
    learnEvil('');
  });

  it('with an endless text is read no further than any card goes', () => {
    const long = (n: number): string => 'players '.repeat(n);
    const took = (n: number): number => { const at = performance.now(); cardEvil(card(long(n))); return performance.now() - at; };
    took(1000);
    // (It took sixteen times as long for four times the text.)
    expect(took(64_000)).toBeLessThan(500);
  });

  it('is only ever made worse by votes, and less by them than by its text', () => {
    expect(withVotes(6, 0.5)).toBe(6);
    expect(withVotes(0, 3)).toBeCloseTo(3);
    expect(withVotes(9, 3)).toBeCloseTo(9.3);
    expect(withVotes(10, 4)).toBe(10);
  });
});

describe('a deck', () => {
  const nasty = card('Destroy all lands.', 'Sorcery', 'Bare Earth');
  const mild = card('Destroy target creature.', 'Instant', 'Small Mercy');
  const bear = card('', 'Creature — Bear', 'Bear');
  const score = (...rows: Parameters<typeof deckEvil>[0]): number => deckEvil(rows).score;

  it('is 0 without a single evil card, or with cards nobody knows', () => {
    expect(score()).toBe(0);
    expect(score({ card: bear, count: 99 }, { card: undefined, count: 1 })).toBe(0);
    expect(titleOf(0)).toBe('Pure of Heart');
  });

  it('is told apart by single cards, and rises ever slower without reaching 100', () => {
    const five = score({ card: nasty, count: 5 }, { card: bear, count: 95 });
    const ten = score({ card: nasty, count: 10 });
    const twenty = score({ card: nasty, count: 20 });
    expect(five).toBeGreaterThan(30);
    expect(ten - five).toBeGreaterThan(twenty - ten);
    expect(twenty).toBeLessThan(100);
    expect(evilText(score({ card: mild, count: 1 }))).not.toBe('0.00');
  });

  it('minds one nasty card more than many mild ones, and a commander more than another card', () => {
    expect(score({ card: nasty, count: 1 })).toBeGreaterThan(score({ card: mild, count: 9 }));
    expect(score({ card: nasty, count: 1, commander: true })).toBeGreaterThan(score({ card: nasty, count: 1 }));
  });

  it('is worse with cards that find the nasty ones', () => {
    const tutor = card('Search your library for a card, put that card into your hand, then shuffle.', 'Sorcery', 'Ask Around');
    const alone = deckEvil([{ card: nasty, count: 5 }]);
    const both = deckEvil([{ card: nasty, count: 5 }, { card: tutor, count: 5 }]);
    // By more than the weight of the searches themselves (a score is 1 - e^-weight).
    const weight = (d: typeof both): number => d.worst.reduce((n, w) => n + w.weight, 0);
    const grown = Math.log(1 - both.score / 100) / Math.log(1 - alone.score / 100);
    expect(grown).toBeGreaterThan((weight(both) / weight(alone)) * 1.01);
  });

  it('minds a pile of locks more than its cards one by one', () => {
    const lock = card("Enchanted creature can't attack or block.", 'Enchantment — Aura', 'Quiet Chains');
    // The score turned back into the weight it came from, which adds up card by card but for the pile.
    const weight = (count: number): number => -Math.log(1 - score({ card: lock, count }) / 100);
    expect(weight(12)).toBeGreaterThan(weight(4) * 3);
  });

  it('lists its worst cards first', () => {
    expect(deckEvil([{ card: mild, count: 1 }, { card: bear, count: 1 }, { card: nasty, count: 1 }]).worst.map((w) => w.name)).toEqual(['Bare Earth', 'Small Mercy']);
  });

  it('has a name for every score', () => {
    for (let s = 0; s <= 100; s++) expect(titleOf(s)).toBeTruthy();
    for (let s = 0; s <= 10; s++) expect(titleOfCard(s)).toBeTruthy();
    expect(evilLabel(titleOfCard(7), 7.25)).toBe('Vile · 7.25 Evil Score');
  });
});

it('reads the shipped list by its lines', () => {
  expect([...parseEvilList('975 Some Card\r\n5 7 Wonders\n\nbroken\n')]).toEqual([['Some Card', 9.75], ['7 Wonders', 0.05]]);
});
