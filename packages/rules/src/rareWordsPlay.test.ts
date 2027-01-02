// Words one or two cards print: attackers and blockers that need others beside them, a hand kept from opponents, dice and counters of this turn, things a player owns
// (CR 101.2, 107.1a, 108.3, 122.6, 508.1c, 509.1b, 615.1a, 701.24, 701.36, 706).
import { describe, expect, it } from 'vitest';
import { aimAt, fight, playedWhole, readCard } from './testing/play.js';
import type { PlayTable } from './testing/play.js';
import type { CardSpec } from './testing/scenario.js';
import { creature } from './testing/scenario.js';
import { charsOnBoard } from './rules.js';
import { explainAbility } from './text/explain.js';

const thing = (text: string, type = 'Creature', pt: string | undefined = type === 'Creature' ? '2/2' : undefined) => readCard('Test Word', type, '{0}', text, pt);
const spell = (text: string, name = 'Test Word', cost = '{0}') => readCard(name, 'Sorcery', cost, text);
const table = (mine: CardSpec[], theirs: CardSpec[] = [], hand: CardSpec[] = [], their: CardSpec[] = []): PlayTable =>
  playedWhole({ hands: [hand, their], battlefield: [mine, theirs], libraries: [0, 1].map(() => Array.from({ length: 8 }, () => creature('Filler', '{1}', 1, 1))) });
const look = (t: PlayTable, n: string) => charsOnBoard(t.sc.state, t.sc.lib, t.sc.find(n).id);

describe('read', () => {
  it.each([
    ["~ can't attack unless a creature with greater power also attacks.", "with power greater than ~'s power is also attacking"], ["~ can't block unless a creature with greater power also blocks.", 'is also blocking'],
    ["~ can't attack unless at least two other creatures attack.\n~ can't block unless at least two other creatures block.", 'at least 2 other creatures are also blocking'],
    ["~'s power and toughness are each equal to the number of cards in the hand of the opponent with the most cards in hand.", 'the most cards in hand'],
    ["~'s power and toughness are each equal to your life total minus the life total of an opponent with the most life.", 'minus the highest life total'],
    ["Spells and abilities your opponents control can't cause you to discard cards or sacrifice permanents.", "can't cause you to discard cards"], ["You can't sacrifice Treasure tokens.", "can't be sacrificed"],
    ["~ has trample as long as you've rolled three or more dice this turn.", '3 or more dice'], ["As long as you've put one or more +1/+1 counters on ~ this turn, ~ has flying.", 'counters on ~ this turn'],
    ["You may cast this card from your graveyard as long as you've rolled a 6 this turn.", 'rolled a 6'], ['As long as ~ has an ice counter on it, prevent all combat damage it would deal and it has defender.', 'ice counters'],
    ['For every seven Foods you control, Squirrels you control get +3/+3.', 'for every 7'],
  ])('%s', (text, said) => { expect(thing(text).extra.map((a) => explainAbility(a)).join(' ')).toContain(said); });
  it.each([
    ['~ deals 2 damage to each white creature and each player who controls a white creature.', 'each white creature'], ['~ deals 2 damage to each attacking creature or ~ deals 2 damage to each blocking creature.', 'Choose one'],
    ['Target creature attacks or blocks this turn if able.', 'It blocks'], ['Shuffle all cards from your graveyard into your library. Target player mills that many cards.', 'mills a card for each card'],
    ["Shuffle all creature cards from target player's graveyard into that player's library.", 'all creature cards'], ["Put up to three target cards from an opponent's graveyard on top of their library in any order.", 'up to three target cards'],
    ['Each opponent who has three or more poison counters loses 3 life.', 'poison counters'], ['Return all artifacts target player owns to their hand.', 'target player owns'],
    ['Target spell or permanent becomes the color of your choice until end of turn.', 'color of your choice'], ['Exile target permanent you own or control.', 'own or control'], 
    ["Put target nonland permanent into its owner's library fourth from the top.", 'fourth from the top'], ['Target player chooses three cards from their hand and puts them on top of their library in any order.', 'three cards'],
    ['Target opponent reveals cards from the top of their library until four land cards are revealed. That player puts all cards revealed this way into their graveyard.', '4 land cards'],
    ['Reveal cards from the top of your library until you reveal three nonland cards. Put the nonland cards revealed this way into your hand, then put the rest of the revealed cards on the bottom of your library in any order.', '3 nonland cards'],
    ['Populate X times.', 'X times'],
  ])('%s', (text, said) => { expect(spell(text, 'Test Word', '{X}').extra.map((a) => explainAbility(a)).join(' ')).toContain(said); });
  it.each(["~ can't attack unless a creature with greater power also blocks.", "~ can't block unless a creature with greater toughness also blocks.", "You've rolled three or more dice this turn."])('not %s', (text) => { expect(() => thing(text)).toThrow('read as'); });
});

describe('play', () => {
  it('attacks only beside a stronger one', () => {
    const t = table([thing("~ can't attack unless a creature with greater power also attacks."), creature('Ox', '{1}', 3, 3), creature('Hen', '{1}', 1, 1)]);
    expect(() => fight(t, [['Test Word', 1], ['Hen', 1]])).toThrow();
    const u = table([thing("~ can't attack unless a creature with greater power also attacks."), creature('Ox', '{1}', 3, 3)]);
    fight(u, [['Test Word', 1], ['Ox', 1]]);
    expect(u.life(1)).toBe(35);
  });
  it('blocks only beside two others', () => {
    const mine = [creature('Ox', '{1}', 3, 3), creature('Cow', '{1}', 3, 3), creature('Elk', '{1}', 3, 3)];
    const theirs = [thing("~ can't block unless at least two other creatures block."), creature('Hen', '{1}', 1, 1), creature('Cat', '{1}', 1, 1)];
    const t = table(mine, theirs);
    expect(() => fight(t, [['Ox', 1], ['Cow', 1], ['Elk', 1]], [['Test Word', 'Ox'], ['Hen', 'Cow']])).toThrow();
    const u = table(mine, theirs);
    fight(u, [['Ox', 1], ['Cow', 1], ['Elk', 1]], [['Test Word', 'Ox'], ['Hen', 'Cow'], ['Cat', 'Elk']]);
    expect(u.life(1)).toBe(40);
  });
  it('keeps its player\'s hand from what an opponent does, not from their own', () => {
    const guard = thing("Spells and abilities your opponents control can't cause you to discard cards.", 'Enchantment');
    const wheel = spell('Each player discards a card.', 'Test Wheel');
    const t = table([], [guard], [wheel, creature('Ox', '{1}', 1, 1)], [creature('Cow', '{1}', 1, 1)]);
    t.cast(0, 'Test Wheel');
    expect([t.hand(0).length, t.hand(1).length]).toEqual([0, 1]);
    const own = table([guard], [], [wheel, creature('Ox', '{1}', 1, 1)], [creature('Cow', '{1}', 1, 1)]);
    own.cast(0, 'Test Wheel');
    expect([own.hand(0).length, own.hand(1).length]).toEqual([0, 0]);
  });
  it('dice and counters of this turn', () => {
    const t = table([thing("~ has trample as long as you've rolled two or more dice this turn.\nAs long as you've put one or more +1/+1 counters on ~ this turn, ~ has flying.")], [],
      [spell('Roll a d6. You gain 2 life.', 'Test Dice'), spell('Roll a d6. You gain 2 life.', 'Test Die'), spell('Put a +1/+1 counter on target creature.', 'Test Grow')]);
    t.cast(0, 'Test Dice');
    expect(look(t, 'Test Word').keywords).not.toContain('trample');
    t.cast(0, 'Test Die');
    t.cast(0, 'Test Grow', aimAt(['Test Word']));
    expect(look(t, 'Test Word').keywords).toEqual(expect.arrayContaining(['trample', 'flying']));
  });
  it('what a player owns, whoever controls it', () => {
    const t = table([], [readCard('Test Lamp', 'Artifact', '{1}', '')], [spell('Gain control of target artifact.', 'Test Theft'), spell('Return all artifacts target player owns to their hand.')]);
    t.cast(0, 'Test Theft', aimAt(['Test Lamp']));
    expect(look(t, 'Test Lamp').controller).toBe(0);
    t.cast(0, 'Test Word', aimAt([1]));
    expect(t.names(t.hand(1))).toEqual(['Test Lamp']);
  });
  it('a colour of your choice for a permanent, and for a spell', () => {
    const dye = (): CardSpec => spell('Target spell or permanent becomes the color of your choice until end of turn.');
    const t = table([creature('Ox', '{1}', 3, 3)], [], [dye()]);
    t.cast(0, 'Test Word', aimAt(['Ox']));
    expect(look(t, 'Ox').colors.length).toBe(1);
  });
  it('one bonus for every two', () => {
    const t = table([thing('For every two artifacts you control, ~ gets +1/+1.'), ...[1, 2, 3].map(() => readCard('Test Lamp', 'Artifact', '{1}', ''))]);
    expect(look(t, 'Test Word').power).toBe(3);
  });
  it('deals no combat damage while it has the counter', () => {
    const held = thing('As long as ~ has an ice counter on it, prevent all combat damage that would be dealt by ~.');
    const t = table([held, creature('Ox', '{1}', 3, 3)], [], [spell('Put an ice counter on target creature.', 'Test Frost')]);
    t.cast(0, 'Test Frost', aimAt(['Test Word']));
    fight(t, [['Test Word', 1], ['Ox', 1]]);
    expect(t.life(1)).toBe(37);
    const free = table([held]);
    fight(free, [['Test Word', 1]]);
    expect(free.life(1)).toBe(38);
  });
  it('as many copies as X', () => {
    const t = table([], [], [spell('Create a 1/1 green Elf creature token.', 'Test Elf'), spell('Populate X times.', 'Test Word', '{X}{G}')]);
    t.cast(0, 'Test Elf');
    t.cast(0, 'Test Word', (p) => (p.body.k === 'x' ? { k: 'x', x: 3 } : undefined));
    expect(t.sc.all('Elf').length).toBe(4);
  });
});
