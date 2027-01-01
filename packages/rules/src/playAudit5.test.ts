// Readings that played as if right and were not, found by playing the cards of the precons one by one,
// each with an invented card of the same wording: "twice X" counters, an instruction about "it" that also
// struck whoever controls it, a number asked of a card that was never found, permanents that leave together
// under "exile it instead", and questions that nobody could answer or that had one answer.
import { describe, expect, it } from 'vitest';
import { aimAt, both, countersOf, fight, pick, playTable, readCard, say, type Chooser, type PlayTable } from './testing/play.js';
import { basic, creature, placed, type CardSpec } from './testing/scenario.js';

const being = (name: string, type: string, pt: string, text = '', cost = '{1}'): CardSpec => readCard(name, 'Creature — ' + type, cost, text, pt);
const ox = (name = 'Test Ox', p = 2, t = 2): CardSpec => creature(name, '{1}', p, t);
const spell = (name: string, text: string, cost = '{1}'): CardSpec => readCard(name, 'Instant', cost, text);
const lands = (n: number): CardSpec[][] => Array.from({ length: n }, () => Array.from({ length: 8 }, () => basic('Plains')));
const board = (t: PlayTable): string[] => t.names(t.sc.state.zones.battlefield);
const yard = (t: PlayTable, seat: number): string[] => t.names(t.sc.state.zones.graveyard[seat] ?? []);
const exiled = (t: PlayTable): string[] => t.names(t.sc.state.zones.exile);
const lives = (t: PlayTable): number[] => t.sc.state.players.map((p) => p.life);
const byHand = (t: PlayTable): boolean => t.asked.some((p) => p.body.k === 'resolveByHand');
const texts = (t: PlayTable): string[] => t.asked.flatMap((p) => (p.body.k === 'chooseObjects' || p.body.k === 'yesNo' ? [p.body.text] : []));
const xIs = (x: number): Chooser => (p) => (p.body.k === 'x' ? { k: 'x', x } : undefined);

describe('"enters with twice X +1/+1 counters on it" (CR 107.3m, 614.1c)', () => {
  const enters = (words: string, x: number): number | null => {
    const t = playTable({ libraries: lands(2), hands: [[being('Test Fractal', 'Fractal', '0/0', 'Test Fractal enters with ' + words + ' +1/+1 counters on it.', '{X}{G}')], []] });
    t.cast(0, 'Test Fractal', xIs(x));
    return board(t).length === 0 ? null : countersOf(t, 'Test Fractal');
  };
  it('has twice the X the spell was cast with, and none for X = 0', () => {
    expect([enters('twice X', 2), enters('twice X', 3), enters('twice X', 0)]).toStrictEqual([4, 6, null]);
  });
  it('X alone is as it was', () => {
    expect([enters('X', 2), enters('X', 0)]).toStrictEqual([2, null]);
  });
  it('a copy of the spell has the same X (CR 707.10)', () => {
    const t = playTable({ libraries: lands(2), hands: [[being('Test Fractal', 'Fractal', '0/0', 'Test Fractal enters with twice X +1/+1 counters on it.', '{X}{G}'), spell('Test Twin', 'Copy target permanent spell you control.')], []] });
    t.put(0, 'Test Fractal', xIs(2));
    t.cast(0, 'Test Twin');
    expect(t.sc.state.zones.battlefield.map((id) => t.sc.state.objects[id]?.counters)).toStrictEqual([{ '+1/+1': 4 }, { '+1/+1': 4 }]);
  });
});

describe('what an instruction does to "it" it does to the object, and not to the player who controls it', () => {
  const table = (text: string): PlayTable => {
    const t = playTable({ libraries: lands(2), battlefield: [[], [ox('Test Yak', 5, 5)]], hands: [[spell('Test Act', text)], []] });
    t.cast(0, 'Test Act');
    return t;
  };
  const kept = (t: PlayTable): Record<string, number>[] => t.sc.state.players.map((p) => p.counters);
  it('damage (CR 120.3)', () => {
    const t = table('Tap target creature. Test Act deals 3 damage to it.');
    expect([t.sc.find('Test Yak').damage, lives(t)]).toStrictEqual([3, [40, 40]]);
    const u = playTable({ libraries: lands(2), battlefield: [[being('Test Pit', 'Horror', '2/2', 'Whenever a creature enters, this creature deals 1 damage to it.')], []], hands: [[ox()], []] });
    u.cast(0, 'Test Ox');
    expect([u.sc.find('Test Ox').damage, lives(u)]).toStrictEqual([1, [40, 40]]);
  });
  it('damage to a player who is named is dealt to them', () => {
    expect(lives(table('Tap target creature. Test Act deals 3 damage to its controller.'))).toStrictEqual([40, 37]);
  });
  it('counters (CR 122.1): none are left on a player', () => {
    const t = table('Create a 0/0 green Fractal creature token. Put two +1/+1 counters on it.');
    expect([countersOf(t, 'Fractal'), kept(t)]).toStrictEqual([2, [{}, {}]]);
  });
  it('damage prevented (CR 615.7): the player is not shielded', () => {
    const t = playTable({ libraries: lands(2), battlefield: [[], [ox('Test Yak', 5, 5)]], hands: [[spell('Test Act', 'Untap target creature. Prevent the next 2 damage that would be dealt to it this turn.'), spell('Test Bolt', 'Test Bolt deals 3 damage to any target.'), spell('Test Jolt', 'Test Jolt deals 3 damage to any target.')], []] });
    t.cast(0, 'Test Act');
    t.cast(0, 'Test Bolt', aimAt([1]));
    t.cast(0, 'Test Jolt', aimAt(['Test Yak']));
    expect([lives(t), t.sc.find('Test Yak').damage]).toStrictEqual([[40, 37], 1]);
  });
  it('a token that is made for combat damage dealt has the counters alone', () => {
    const wolf = being('Test Wolf', 'Wolf', '0/0', 'Trample\nWhenever one or more creatures you control with base power 0 deal combat damage to a player, create a 0/0 green and blue Fractal creature token. Put a number of +1/+1 counters on it equal to the damage dealt.');
    const t = playTable({ libraries: lands(2), battlefield: [[placed(wolf, { counters: { '+1/+1': 4 } }), ox()], []] });
    fight(t, [['Test Wolf', 1], ['Test Ox', 1]]);
    expect([countersOf(t, 'Fractal'), kept(t), lives(t)]).toStrictEqual([4, [{}, {}], [40, 34]]);
  });
});

describe('a number asked of a card that was not found is 0 (CR 107.2)', () => {
  const pirate = being('Test Corsair', 'Pirate', '4/5', "When Test Corsair enters, target opponent reveals cards from the top of their library until they reveal a historic permanent card. You put that card onto the battlefield under your control and lose life equal to that permanent's mana value. That player puts the rest of the revealed cards on the bottom of their library in a random order.");
  const enter = (library: CardSpec[]): PlayTable => {
    const t = playTable({ libraries: [[], library], hands: [[pirate], []] });
    t.cast(0, 'Test Corsair', aimAt([1]));
    return t;
  };
  it('no historic card in the whole library: no life is lost, and nothing is left to the players', () => {
    const t = enter([ox(), ox('Test Yak')]);
    expect([board(t), lives(t), byHand(t), t.sc.state.zones.library[1]?.length]).toStrictEqual([['Test Corsair'], [40, 40], false, 2]);
  });
  it('one that is found is put onto the battlefield, and costs its mana value', () => {
    const t = enter([ox(), readCard('Test Rock', 'Artifact', '{3}', ''), ox('Test Yak')]);
    expect([board(t), lives(t), byHand(t)]).toStrictEqual([['Test Corsair', 'Test Rock'], [37, 40], false]);
  });
  it.each(['Exile the top card of your library. You gain life equal to its mana value.', 'Sacrifice an artifact. You gain life equal to its mana value.', 'Mill a card. You gain life equal to its mana value.',
    'Return an artifact card from your graveyard to your hand. You gain life equal to its mana value.'])('with nothing there: %s', (text) => {
    const t = playTable({ hands: [[spell('Test Act', text)], []] });
    t.cast(0, 'Test Act');
    expect([lives(t), byHand(t)]).toStrictEqual([[40, 40], false]);
  });
});

describe('"exile it instead" of a permanent that leaves in the same event (CR 614.4)', () => {
  const shade = being('Test Shade', 'Rogue', '3/2', "If a card would be put into an opponent's graveyard from anywhere, instead exile it with a void counter on it.");
  const wipe = spell('Test Wipe', 'Destroy all creatures.');
  const marked = (t: PlayTable): (number | undefined)[] => t.sc.state.zones.exile.map((id) => t.sc.state.objects[id]?.counters.void);
  it('applies to what is destroyed together with it, whichever is moved first', () => {
    const t = playTable({ libraries: lands(2), battlefield: [[shade, ox()], [ox('Test Yak')]], hands: [[wipe], []] });
    t.cast(0, 'Test Wipe');
    expect([exiled(t), marked(t), yard(t, 0), yard(t, 1)]).toStrictEqual([['Test Yak'], [1], ['Test Shade', 'Test Ox', 'Test Wipe'], []]);
  });
  it('also when both are dealt lethal damage in combat (CR 704.3)', () => {
    const t = playTable({ libraries: lands(2), battlefield: [[shade], [ox('Test Yak', 3, 3)]] });
    fight(t, [['Test Shade', 1]], [['Test Yak', 'Test Shade']]);
    expect([board(t), exiled(t), yard(t, 0), yard(t, 1)]).toStrictEqual([[], ['Test Yak'], ['Test Shade'], []]);
  });
  it('but not to what dies after it has left', () => {
    const t = playTable({ libraries: lands(2), battlefield: [[shade], [ox('Test Yak')]], hands: [[spell('Test Kill', 'Destroy target creature.'), wipe], []] });
    t.cast(0, 'Test Kill', aimAt(['Test Shade']));
    t.cast(0, 'Test Wipe');
    expect([exiled(t), yard(t, 1)]).toStrictEqual([[], ['Test Yak']]);
  });
  it('two of them say the same: no order is asked for, and there is one counter', () => {
    const t = playTable({ libraries: lands(2), battlefield: [[shade, shade], [ox('Test Yak')]], hands: [[spell('Test Kill', 'Destroy target creature.')], []] });
    t.cast(0, 'Test Kill', aimAt(['Test Yak']));
    expect([exiled(t), marked(t), t.asked.filter((p) => p.body.k === 'replacement').length]).toStrictEqual([['Test Yak'], [1], 0]);
  });
  it('two that say different things are still asked about (CR 616.1)', () => {
    const grave = readCard('Test Grave', 'Enchantment', '{1}', "If a creature an opponent controls would die, exile it instead.");
    const t = playTable({ libraries: lands(2), battlefield: [[shade, grave], [ox('Test Yak')]], hands: [[spell('Test Kill', 'Destroy target creature.')], []] });
    t.cast(0, 'Test Kill', aimAt(['Test Yak']));
    expect([exiled(t), t.asked.filter((p) => p.body.k === 'replacement').length]).toStrictEqual([['Test Yak'], 1]);
  });
});

describe('the question says what becomes of what is chosen, and how many (CR 608.2d)', () => {
  const rock = (name: string): CardSpec => readCard(name, 'Artifact', '{1}', '');
  it('destroyed: "for each opponent, choose an artifact or land that player controls"', () => {
    const t = playTable({ libraries: lands(2), battlefield: [[], [rock('Rock A'), rock('Rock B')]], hands: [[spell('Test Fall', 'For each opponent, choose an artifact or land that player controls. Destroy the chosen permanents.')], []] });
    t.cast(0, 'Test Fall', pick('Rock B'));
    expect([texts(t), board(t)]).toStrictEqual([['Choose one of these to destroy.'], ['Rock A']]);
    // With one that fits there is nothing to choose, and no question.
    const u = playTable({ libraries: lands(2), battlefield: [[], [rock('Rock A')]], hands: [[spell('Test Fall', 'For each opponent, choose an artifact or land that player controls. Destroy the chosen permanents.')], []] });
    u.cast(0, 'Test Fall');
    expect([texts(u), board(u)]).toStrictEqual([[], []]);
  });
  it('returned to a hand: "a nonland card of an opponent\'s choice"; the opponent is asked', () => {
    const t = playTable({ libraries: lands(2), graveyards: [[ox(), ox('Test Yak')], []], battlefield: [[being('Test Fang', 'Shaman', '4/5', "{2}: Mill two cards, then return a nonland card of an opponent's choice from your graveyard to your hand.")], []] });
    t.activate(0, 'Test Fang', 0, pick('Test Yak'));
    expect([texts(t), t.asked.find((p) => p.body.k === 'chooseObjects')?.seat, t.names(t.hand(0))]).toStrictEqual([["Choose one of these to return to its owner's hand."], 1, ['Test Yak']]);
  });
  it('exiled: "a card from each graveyard"; and one that may be played', () => {
    const t = playTable({ libraries: lands(2), graveyards: [[], [spell('Test Aye', 'Draw a card.'), spell('Test Bee', 'Draw a card.')]], hands: [[spell('Test Clear', 'Exile an instant or sorcery card from each graveyard.')], []] });
    t.cast(0, 'Test Clear', pick('Test Bee'));
    expect([texts(t), exiled(t)]).toStrictEqual([['Choose one of these to exile.'], ['Test Bee']]);
    const shade = being('Test Shade', 'Rogue', '3/2', "If a card would be put into an opponent's graveyard from anywhere, instead exile it with a void counter on it.\n{T}, Sacrifice this creature: Choose an exiled card an opponent owns with a void counter on it. You may play it this turn without paying its mana cost.");
    const u = playTable({ libraries: lands(2), battlefield: [[shade, shade], [ox(), ox('Test Yak')]], hands: [[spell('Test Kill', 'Destroy target creature.'), spell('Test Kill B', 'Destroy target creature.')], []] });
    u.cast(0, 'Test Kill', aimAt(['Test Ox']));
    u.cast(0, 'Test Kill B', aimAt(['Test Yak']));
    u.d.act(0, { t: 'activate', obj: u.sc.state.zones.battlefield[0]!, ability: 1 });
    u.settle(pick('Test Yak'));
    expect(texts(u)).toStrictEqual(['Choose one of these to play.']);
  });
  it('another player who "may draw a card" is told how many', () => {
    const t = playTable({ libraries: lands(2), hands: [[being('Test Clerk', 'Advisor', '0/3', 'When Test Clerk enters, you draw a card and target opponent may draw a card.')], []] });
    t.cast(0, 'Test Clerk', both(aimAt([1]), say(true)));
    expect([texts(t), t.hand(1).length]).toStrictEqual([['You may: draw a card'], 1]);
  });
});
