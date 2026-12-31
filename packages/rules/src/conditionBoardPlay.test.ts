// More conditions, played (grammar/conditionBoard.ts): what is on the battlefield and in your
// graveyard, what did not happen this turn, how a permanent came, the mana a spell was cast with, and
// abilities that work from a graveyard or while the card is suspended (CR 603.4, 113.6b).
import { describe, expect, it } from 'vitest';
import { advance } from './testing/advance.js';
import { aimAt, fight, playTable, read, readCard, readings, say, written, type PlayTable } from './testing/play.js';
import { basic } from './testing/scenario.js';

const lib = Array.from({ length: 12 }, () => basic('Forest'));
const bear = readCard('Test Bear', 'Creature — Bear', '{1}{G}', '', '2/2');
const human = readCard('Test Guard', 'Creature — Human', '{W}', '', '1/1');
const seat = (text: string, name = 'Test Seat'): ReturnType<typeof readCard> => readCard(name, 'Enchantment', '{1}', text);
const kill = readCard('Test Kill', 'Instant', '{B}', 'Destroy target creature.');
const bounce = readCard('Test Bounce', 'Instant', '{U}', "Return target creature to its owner's hand.");
const raise = readCard('Test Raise', 'Sorcery', '{B}', 'Return target creature card from your graveyard to the battlefield.');
const endStep = (t: PlayTable): void => { const n = t.sc.state.turn.number; advance(t, (s) => s.turn.number > n || (s.turn.step === 'cleanup')); };
const atEnd = (cond: string): string => 'At the beginning of your end step, if ' + cond + ', you gain 10 life.';

describe('near misses stay by hand', () => {
  it.each([
    'At the beginning of your end step, if four or more creatures are on the stack, draw a card.',
    'At the beginning of your end step, if there are no creatures, draw a card.',
    'Whenever ~ attacks, if its additional cost was paid, draw a card.',
    'Whenever ~ attacks, if four or more mana was spent to cast it, draw a card.',
    'Whenever ~ attacks, if it entered from your graveyard or you cast it from a graveyard, draw a card.',
    'When ~ dies, if this card is in your graveyard, draw a card.',
    'Whenever one or more creatures die, if it was a Human, draw a card.',
    'At the beginning of your end step, if no opponent has more life than that player, draw a card.',
  ])('%s', (text) => {
    expect(readings(written('Test Card', 'Creature — Elf', '{1}', text, { pt: '1/1' }))).not.toContain('understood');
  });
});

describe('what is there at the end of the turn', () => {
  it.each([
    ['there are two or more creatures on the battlefield', true], ['three or more creatures are on the battlefield', false],
    ['no Elves are on the battlefield', true], ['there are no creatures on the battlefield', false],
    ["there's a Human card in your graveyard", true], ["there's an Elf card in your graveyard", false],
    ['you control a Desert or there is a Human card in your graveyard', true], ['you control a Desert or there is a Desert card in your graveyard', false],
    ['you control exactly one creature', true], ['you control exactly two creatures', false],
    ['you have exactly 40 life', true], ['you have exactly 39 life', false],
    ['you have more cards in hand than each opponent', true],
    ["you didn't cast a spell this turn", true], ["you didn't play a land this turn", true], ['no creatures died this turn', true],
    ['you descended this turn', false], ['a permanent you controlled left the battlefield this turn', false], ['you gained or lost life this turn', false],
  ])('%s: %s', (cond, holds) => {
    const t = playTable({ libraries: [lib, lib], hands: [[kill], []], graveyards: [[human], []], battlefield: [[seat(atEnd(cond)), bear], [bear]] });
    endStep(t);
    expect(t.life(0)).toBe(holds ? 50 : 40);
  });
});

describe('what happened this turn', () => {
  const watch = [seat(atEnd('you descended this turn')), readCard('Test Revolt', 'Enchantment', '{1}', 'At the beginning of your end step, if a permanent you controlled left the battlefield this turn, you gain 100 life.')];
  it('a creature of yours that dies: descended (CR 700.11) and left the battlefield', () => {
    const t = playTable({ libraries: [lib, lib], hands: [[kill], []], battlefield: [[...watch, bear], []] });
    t.cast(0, 'Test Kill', aimAt(['Test Bear']));
    endStep(t);
    expect(t.life(0)).toBe(150);
  });
  it('one returned to hand only left; an instant in the graveyard is no permanent card; theirs is not yours', () => {
    const t = playTable({ libraries: [lib, lib], hands: [[bounce, kill], []], battlefield: [[...watch, bear], [human]] });
    t.cast(0, 'Test Kill', aimAt(['Test Guard']));
    expect(t.life(0)).toBe(40);
    t.cast(0, 'Test Bounce', aimAt(['Test Bear']));
    endStep(t);
    expect(t.life(0)).toBe(140);
  });
});

describe('how a permanent came (CR 601.2, 400.7)', () => {
  const both = (): ReturnType<typeof readCard>[] => [seat('Whenever a creature enters, if it was cast, you gain 1 life.', 'Test Cast'), seat("Whenever a creature enters, if it wasn't cast, you gain 10 life.", 'Test Uncast'), seat('Whenever a creature enters, if it entered from your graveyard or you cast it from your graveyard, you gain 100 life.', 'Test Grave')];
  it('cast from hand, then put back from the graveyard', () => {
    const t = playTable({ hands: [[bear, kill, raise], []], battlefield: [both(), []] });
    t.cast(0, 'Test Bear');
    expect(t.life(0)).toBe(41);
    t.cast(0, 'Test Kill', aimAt(['Test Bear']));
    t.cast(0, 'Test Raise', aimAt(['Test Bear']));
    expect(t.life(0)).toBe(151);
  });
  it('a creature that was cast from the graveyard itself', () => {
    const ghoul = readCard('Test Ghoul', 'Creature — Zombie', '{B}', 'You may cast Test Ghoul from your graveyard.', '2/1');
    const t = playTable({ graveyards: [[ghoul], []], battlefield: [both(), []] });
    t.cast(0, 'Test Ghoul');
    expect(t.life(0)).toBe(141);
  });
});

describe('mana spent (CR 601.2h)', () => {
  it('to cast the source, as it enters', () => {
    const gain = (cost: string): number => {
      const t = playTable({ hands: [[readCard('Test Golem', 'Creature — Golem', cost, 'When Test Golem enters, if at least two mana was spent to cast it, you gain 10 life.', '1/1')], []] });
      t.cast(0, 'Test Golem');
      return t.life(0);
    };
    expect([gain('{1}'), gain('{2}')]).toStrictEqual([40, 50]);
  });
  it('to cast the spell of the event: more than its power or toughness, and none at all', () => {
    const grower = readCard('Test Grower', 'Creature — Elf', '{G}', "Whenever you cast a spell, if the amount of mana you spent is greater than this creature's power or toughness, put a +1/+1 counter on this creature.\nWhenever you cast a spell, if no mana was spent to cast it, you gain 10 life.", '1/3');
    const spell = (name: string, cost: string): ReturnType<typeof readCard> => readCard(name, 'Sorcery', cost, 'You gain 1 life.');
    const t = playTable({ hands: [[spell('Test One', '{G}'), spell('Test Two', '{1}{G}'), spell('Test Free', '{0}')], []], battlefield: [[grower], []] });
    t.cast(0, 'Test One');
    expect([t.sc.find('Test Grower').counters['+1/+1'] ?? 0, t.life(0)]).toStrictEqual([0, 41]);
    t.cast(0, 'Test Two');
    expect([t.sc.find('Test Grower').counters['+1/+1'], t.life(0)]).toStrictEqual([1, 42]);
    t.cast(0, 'Test Free');
    expect([t.sc.find('Test Grower').counters['+1/+1'], t.life(0)]).toStrictEqual([1, 53]);
  });
});

describe('what it was, whose turn it is not, and the richest player attacked', () => {
  it('"if it was a Human" is asked of the creature as it was (CR 603.10a)', () => {
    const t = playTable({ hands: [[kill, { ...kill, card: { ...kill.card, name: 'Test End' } }], []], battlefield: [[seat('Whenever a creature dies, if it was a Human, you gain 10 life.'), bear, human], []] });
    t.cast(0, 'Test Kill', aimAt(['Test Bear']));
    expect(t.life(0)).toBe(40);
    t.cast(0, 'Test End', aimAt(['Test Guard']));
    expect(t.life(0)).toBe(50);
  });
  it("\"if it's not their turn\"", () => {
    const quick = (name: string): ReturnType<typeof readCard> => readCard(name, 'Instant', '{0}', 'You gain 1 life.');
    const t = playTable({ hands: [[quick('Test Q')], [quick('Test R')]], battlefield: [[seat("Whenever a player casts a spell, if it's not their turn, you gain 10 life.")], []] });
    t.cast(0, 'Test Q');
    expect(t.life(0)).toBe(41);
    t.d.pass(0);
    t.cast(1, 'Test R');
    expect(t.life(0)).toBe(51);
  });
});

describe('what that player did not do', () => {
  it("is asked of the player whose end step it is", () => {
    const goad = seat("At the beginning of each player's end step, if that player didn't cast a spell this turn, this enchantment deals 2 damage to that player.");
    const quick = readCard('Test Q', 'Instant', '{0}', 'You gain 1 life.');
    const t = playTable({ libraries: [lib, lib], hands: [[quick], []], battlefield: [[goad], []] });
    t.cast(0, 'Test Q');
    const n = t.sc.state.turn.number;
    advance(t, (s) => s.turn.number === n + 2);
    expect([t.life(0), t.life(1)]).toStrictEqual([41, 38]);
  });
});

describe('the richest of your opponents (CR 508.5)', () => {
  it.each([[1, 40], [2, 50]])('attacking seat %i', (to, life) => {
    const raider = readCard('Test Raider', 'Creature — Pirate', '{R}', 'Whenever this creature attacks a player, if no opponent has more life than that player, you gain 10 life.', '1/1');
    const t = playTable({ players: 3, battlefield: [[raider], [], []] });
    t.sc.state.players[1]!.life = 30;
    fight(t, [['Test Raider', to]]);
    expect(t.life(0)).toBe(life);
  });
});

describe('an additional cost that was paid (CR 601.2b)', () => {
  it.each([[true, 50], [false, 40]])('paid: %s', (yes, life) => {
    const imp = readCard('Test Imp', 'Creature — Imp', '{B}', 'As an additional cost to cast this spell, you may sacrifice a creature.\nWhen this creature enters, if its additional cost was paid, you gain 10 life.', '1/1');
    const t = playTable({ hands: [[imp], []], battlefield: [[bear], []] });
    t.cast(0, 'Test Imp', say(yes));
    expect(t.life(0)).toBe(life);
  });
});

describe('from where the card is (CR 113.6b, 702.62b)', () => {
  const text = 'At the beginning of your upkeep, if this card is in your graveyard, you may pay 1 life. If you do, return it to your hand.';
  const ghost = read(written('Test Ghost', 'Creature — Spirit', '{B}', text, { pt: '1/1' }));
  const upkeep = (t: PlayTable): void => { const n = t.sc.state.turn.number; advance(t, (s) => s.turn.active === 0 && s.turn.number > n && s.turn.step === 'main1', say(true)); };
  it('in the graveyard it asks, on the battlefield it does nothing', () => {
    const there = playTable({ libraries: [lib, lib], graveyards: [[ghost], []] });
    upkeep(there);
    expect([there.sc.find('Test Ghost').zone, there.life(0)]).toStrictEqual(['hand', 39]);
    const here = playTable({ libraries: [lib, lib], battlefield: [[ghost], []] });
    upkeep(here);
    expect([here.sc.find('Test Ghost').zone, here.life(0)]).toStrictEqual(['battlefield', 40]);
  });
  it('suspended: only in exile with a time counter on it', () => {
    const pest = readCard('Test Pest', 'Creature — Insect', '{5}', 'Suspend 5—{1}\nWhenever an opponent casts a spell, if this card is suspended, remove a time counter from it.', '1/1');
    const quick = readCard('Test Q', 'Instant', '{0}', 'You gain 1 life.');
    const t = playTable({ exile: [[pest], []], hands: [[], [quick, { ...quick, card: { ...quick.card, name: 'Test R' } }]] } as never);
    t.d.pass(0);
    t.cast(1, 'Test Q');
    expect(t.sc.find('Test Pest').counters.time ?? 0).toBe(0);
    t.sc.find('Test Pest').counters.time = 3;
    t.d.pass(0);
    t.cast(1, 'Test R');
    expect(t.sc.find('Test Pest').counters.time).toBe(2);
  });
});
