// More trigger events, played (grammar/eventsMore.ts): cycling, scrying and surveilling told apart,
// damage dealt to a player and by any source, mana spent on spells, abilities that are no mana
// abilities, leaving without dying, draws past the first of a draw step (CR 603.2).
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { advance, mainOf } from './testing/advance.js';
import { aimAt, fight, playTable, readCard, readings, written, type Chooser, type PlayTable } from './testing/play.js';
import { basic } from './testing/scenario.js';

const enchantment = (text: string, name = 'Test Witness'): ReturnType<typeof readCard> => readCard(name, 'Enchantment', '{1}', text);
const bear = readCard('Test Bear', 'Creature — Bear', '{1}{G}', '', '2/2');
const cub = readCard('Test Cub', 'Creature — Bear', '{G}', '', '1/1');
const slug = readCard('Test Slug', 'Creature — Slug', '{3}', 'Cycling {1}', '1/1');
const mire = readCard('Test Mire', 'Creature — Slug', '{3}', 'Cycling {1}', '1/1');
const shock = readCard('Test Shock', 'Instant', '{R}', 'Test Shock deals 2 damage to any target.');
const power = (t: PlayTable, name: string): number | null => chars(t.sc.state, t.sc.lib, t.sc.id(name)).power;
const at = (seat: number): Chooser => aimAt([seat]);
const activated = (t: PlayTable, name: string, choose?: Chooser): unknown => t.activate(t.sc.find(name).owner, name, chars(t.sc.state, t.sc.lib, t.sc.id(name)).abilities.findIndex((a) => a.ir.kind === 'activated'), choose);

describe('near misses that must not be read', () => {
  it.each([
    'Whenever you cycle cards, draw a card.',
    "Whenever you're dealt damage, that player loses 1 life.",
    'Whenever an artifact source you control deals damage to you, draw a card.',
    'Whenever ~ transforms into an Elemental, draw a card.',
    'Whenever you activate a mana ability, draw a card.',
  ])('%s', (text) => {
    expect(readings(written('Test Card', 'Enchantment', '{1}', text))).not.toContain('understood');
  });
});

describe('cycling (CR 702.29)', () => {
  it('"cycle or discard a card" triggers once for a card cycled, "a player cycles" for the other player too', () => {
    const t = playTable({
      hands: [[slug], [mire]], libraries: [[cub, cub], [cub, cub]],
      battlefield: [[enchantment('Whenever you cycle or discard a card, you gain 1 life.'), enchantment('Whenever a player cycles a card, you gain 10 life.', 'Test Watcher')], []],
    });
    activated(t, 'Test Slug');
    expect(t.life(0)).toBe(51);
    t.d.pass(0);
    activated(t, 'Test Mire');
    expect(t.life(0)).toBe(61);
  });

  it('a plain discard is no cycling', () => {
    const toss = readCard('Test Toss', 'Sorcery', '{B}', 'Discard a card.');
    const t = playTable({ hands: [[toss, cub], []], battlefield: [[enchantment('Whenever you cycle a card, you gain 10 life.'), enchantment('Whenever you cycle or discard a card, you gain 1 life.', 'Test Watcher')], []] });
    t.cast(0, 'Test Toss');
    expect(t.life(0)).toBe(41);
  });
});

describe('scry and surveil are two things (CR 701.22, 701.25)', () => {
  it.each([['Scry 1.', 41], ['Surveil 1.', 50]])('%s', (text, life) => {
    const look = readCard('Test Look', 'Sorcery', '{U}', text);
    const t = playTable({ hands: [[look], []], libraries: [[cub, cub], []], battlefield: [[enchantment('Whenever you scry, you gain 1 life.'), enchantment('Whenever you surveil, you gain 10 life.', 'Test Watcher')], []] });
    t.cast(0, 'Test Look');
    expect(t.life(0)).toBe(life);
  });
});

describe('damage told from the player it is dealt to (CR 120.3)', () => {
  it('"you\'re dealt combat damage" triggers once for all of a combat damage step, with all of it', () => {
    const t = playTable({ battlefield: [[bear, cub], [enchantment("Whenever you're dealt combat damage, you gain that much life."), enchantment("Whenever you're dealt combat damage, you gain 10 life.", 'Test Watcher')]] });
    fight(t, [['Test Bear', 1], ['Test Cub', 1]]);
    expect(t.life(1)).toBe(40 - 3 + 3 + 10);
  });

  it('"an opponent is dealt noncombat damage" hears a spell and no combat, and never damage to a creature', () => {
    const t = playTable({ hands: [[shock, { ...shock, card: { ...shock.card, name: 'Test Jolt' } }], []], battlefield: [[bear, enchantment('Whenever an opponent is dealt noncombat damage, you gain 10 life.')], [cub]] });
    t.cast(0, 'Test Shock', at(1));
    expect([t.life(0), t.life(1)]).toStrictEqual([50, 38]);
    t.cast(0, 'Test Jolt', aimAt(['Test Cub']));
    expect(t.life(0)).toBe(50);
    fight(t, [['Test Bear', 1]]);
    expect([t.life(0), t.life(1)]).toStrictEqual([50, 36]);
  });

  it('"a source an opponent controls deals damage to you, that player": who controlled the source, a spell too', () => {
    const t = playTable({ hands: [[shock], []], battlefield: [[], [enchantment('Whenever a source an opponent controls deals damage to you, that player loses 5 life.')]] });
    t.cast(0, 'Test Shock', at(1));
    expect([t.life(0), t.life(1)]).toStrictEqual([35, 38]);
  });

  it('"a red source you control" is no black one', () => {
    const drain = readCard('Test Drain', 'Instant', '{B}', 'Test Drain deals 2 damage to any target.');
    const t = playTable({ hands: [[shock, drain], []], battlefield: [[enchantment('Whenever a red source you control deals damage to an opponent, you gain 10 life.')], []] });
    t.cast(0, 'Test Drain', at(1));
    expect(t.life(0)).toBe(40);
    t.cast(0, 'Test Shock', at(1));
    expect(t.life(0)).toBe(50);
  });
});

describe('expend (CR 700.14)', () => {
  it('triggers on the spell that brings the mana spent on spells to the number or past it, once', () => {
    const big = (name: string): ReturnType<typeof readCard> => readCard(name, 'Sorcery', '{3}', 'You lose 1 life.');
    const t = playTable({ hands: [[big('Test One'), big('Test Two'), big('Test Three')], []], battlefield: [[enchantment('Whenever you expend 4, you gain 10 life.'), enchantment('Whenever you expend 8, you gain 100 life.', 'Test Watcher')], []] });
    t.cast(0, 'Test One');
    expect(t.life(0)).toBe(39);
    t.cast(0, 'Test Two');
    expect(t.life(0)).toBe(48);
    t.cast(0, 'Test Three');
    expect(t.life(0)).toBe(147);
  });
});

describe('abilities that are no mana abilities (CR 605.1a)', () => {
  it('the draw is heard, the mana is not', () => {
    const rock = readCard('Test Rock', 'Artifact', '{1}', '{T}: Add {C}.\n{0}: You gain 1 life.');
    const t = playTable({ battlefield: [[rock, enchantment("Whenever you activate an ability that isn't a mana ability, you gain 10 life.")], []] });
    t.d.act(0, { t: 'manaAbility', obj: t.sc.id('Test Rock'), ability: 0, choice: null });
    t.settle();
    expect(t.life(0)).toBe(40);
    t.activate(0, 'Test Rock', 1);
    expect(t.life(0)).toBe(51);
  });
});

describe('leaving without dying (CR 700.4)', () => {
  it('a creature returned to hand is heard, one destroyed is not', () => {
    const bounce = readCard('Test Bounce', 'Instant', '{U}', "Return target creature to its owner's hand.");
    const kill = readCard('Test Kill', 'Instant', '{B}', 'Destroy target creature.');
    const t = playTable({ hands: [[bounce, kill], []], battlefield: [[bear, cub, enchantment('Whenever a creature you control leaves the battlefield without dying, you gain 10 life.')], []] });
    t.cast(0, 'Test Kill', aimAt(['Test Bear']));
    expect(t.life(0)).toBe(40);
    t.cast(0, 'Test Bounce', aimAt(['Test Cub']));
    expect(t.life(0)).toBe(50);
  });
});

describe('"except the first one they draw in each of their draw steps" (CR 504.1)', () => {
  it('the draw of the turn is not heard, any other is', () => {
    const more = readCard('Test More', 'Instant', '{U}', 'Target player draws two cards.');
    const lib = Array.from({ length: 12 }, () => basic('Forest'));
    const t = playTable({ hands: [[more], []], libraries: [lib, lib], battlefield: [[enchantment('Whenever an opponent draws a card except the first one they draw in each of their draw steps, you gain 1 life.')], []] });
    t.cast(0, 'Test More', at(1));
    expect(t.life(0)).toBe(42);
    advance(t, mainOf(1, t.sc.state.turn.number));
    expect(t.life(0)).toBe(42);
  });
});

describe('the first spell in an opponent\'s turn, and what turns into something', () => {
  it("counts over the opponent's turn, and not in your own", () => {
    const quick = (name: string): ReturnType<typeof readCard> => readCard(name, 'Instant', '{0}', 'You lose 1 life.');
    const lib = Array.from({ length: 12 }, () => basic('Forest'));
    const t = playTable({ hands: [[quick('Test Q1'), quick('Test Q2'), quick('Test Q3')], []], libraries: [lib, lib], battlefield: [[enchantment("Whenever you cast your first spell during each opponent's turn, you gain 10 life."), enchantment("Whenever you cast your first spell during each opponent's turn, that player loses 5 life.", 'Test Watcher')], []] });
    t.cast(0, 'Test Q1');
    expect(t.life(0)).toBe(39);
    advance(t, mainOf(1, t.sc.state.turn.number));
    t.d.pass(1);
    t.cast(0, 'Test Q2');
    expect([t.life(0), t.life(1)]).toStrictEqual([48, 35]);
  });

  it('a Class hears the level it becomes and no other (CR 717.2a, 717.2b)', () => {
    const school = readCard('Test School', 'Enchantment — Class', '{1}', '(Gain the next level as a sorcery to add its ability.)\nWhenever you scry, draw a card.\n{1}: Level 2\nWhen this Class becomes level 2, you gain 10 life.\n{1}: Level 3\nWhen this Class becomes level 3, you gain 100 life.');
    const t = playTable({ battlefield: [[school], []] });
    const next = (): void => { const i = chars(t.sc.state, t.sc.lib, t.sc.id('Test School')).abilities.flatMap((a, k) => (a.ir.kind === 'activated' ? [k] : [])); t.activate(0, 'Test School', i[t.life(0) === 40 ? 0 : 1] as number); };
    next();
    expect(t.life(0)).toBe(50);
    next();
    expect(t.life(0)).toBe(150);
  });

  it('"transforms into" its own name is said of the face it turns to (CR 712.15)', () => {
    const back = written('Test Moth', 'Creature — Insect', '', 'When this creature transforms into Test Moth, you gain 10 life.', { pt: '3/3' });
    const front = written('Test Grub', 'Creature — Insect', '{G}', '{0}: Transform this creature.', { pt: '1/1', back });
    const t = playTable({ battlefield: [[front], []] });
    activated(t, 'Test Grub');
    expect(t.life(0)).toBe(50);
  });

  it('~ or equipped creature: either of them, and "it" is the one', () => {
    const blade = readCard('Test Blade', 'Artifact Creature — Equipment Golem', '{1}', 'Whenever ~ or equipped creature attacks, it gets +5/+0 until end of turn.', '1/1');
    const t = playTable({ battlefield: [[blade, bear], []] });
    fight(t, [['Test Blade', 1], ['Test Bear', 1]]);
    expect([power(t, 'Test Blade'), power(t, 'Test Bear')]).toStrictEqual([6, 2]);
    expect(t.life(1)).toBe(32);
  });
});
