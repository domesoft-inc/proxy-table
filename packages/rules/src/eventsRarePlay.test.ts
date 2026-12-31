// The rarest trigger events played out (text/grammar/eventsRare.ts): searches and shuffles (CR 701.23f,
// 701.24), a dilemma (CR 700.17), fights (CR 701.14), evolve and renown, attacks alone at one player, life
// paid, several players at once, and one event said of two descriptions.
import { describe, expect, it } from 'vitest';
import { aimAt, both, countersOf, fight, pick, playTable, readCard, readings, say, written } from './testing/play.js';
import { basic, placed } from './testing/scenario.js';
import { explainAbility } from './text/explain.js';

const witness = (text: string): ReturnType<typeof readCard> => readCard('Test Witness', 'Enchantment', '{1}', text);
const sorcery = (name: string, text: string): ReturnType<typeof readCard> => readCard(name, 'Sorcery', '{B}', text);
const bear = (name: string, pt = '2/2', text = ''): ReturnType<typeof readCard> => readCard(name, 'Creature — Bear', '{G}', text, pt);
const words = (text: string): string[] => {
  const s = written('Test Card', 'Creature — Bear', '{1}', text, { pt: '2/2' });
  return s.extra.map((a, i) => (readings(s)[i] === 'understood' ? explainAbility(a) : 'by hand'));
};

describe('read, and near misses left by hand', () => {
  it.each([
    ['Whenever an opponent searches their library, draw a card.', 'Whenever an opponent searches their library, draw a card.'],
    ['Whenever a spell or ability causes a player to shuffle their library, draw a card.', 'Whenever a player shuffles their library, draw a card.'],
    ['Whenever you face a dilemma, draw a card.', 'Whenever you face a dilemma, draw a card.'],
    ['Whenever another nontoken artifact creature or Vehicle you control enters, draw a card.', 'Whenever another nontoken artifact creature you control or another nontoken Vehicle you control enters, draw a card.'],
    ['Whenever Test Card or a legendary creature you control enters, draw a card.', 'Whenever ~ or a legendary creature you control enters, draw a card.'],
    ['Whenever Test Card and/or one or more other Vampires you control enter, draw a card.', 'Whenever ~ and/or one or more other Vampires you control enter, draw a card.'],
    ['Whenever Test Card and/or one or more other Vampires you control enter, put a +1/+1 counter on it.', 'by hand'],
    ['Whenever Test Card and/or one or more other Vampires you control enter, exile them.', 'by hand'],
    ['Whenever Test Card becomes blocked by one or more black creatures, destroy those creatures.', 'by hand'],
  ])('%s', (text, said) => { expect(words(text)).toStrictEqual([said]); });
});

describe('searches and shuffles', () => {
  const tutor = sorcery('Test Tutor', 'Search your library for a basic land card, reveal it, put it into your hand, then shuffle.');
  it('an opponent who searches is seen once, you are not', () => {
    const t = playTable({ hands: [[tutor], []], libraries: [[basic('Forest'), basic('Swamp')], []], battlefield: [[], [witness('Whenever an opponent searches their library, you gain 1 life.\nWhenever an opponent shuffles their library, you gain 10 life.')]] });
    t.cast(0, 'Test Tutor', pick('Forest'));
    expect([t.life(0), t.life(1)]).toStrictEqual([40, 51]);
  });
  it('your own search is none of an opponent', () => {
    const t = playTable({ hands: [[tutor], []], libraries: [[basic('Forest')], []], battlefield: [[witness('Whenever an opponent searches their library, you gain 1 life.\nWhenever a player shuffles their library, you gain 10 life.')], []] });
    t.cast(0, 'Test Tutor', pick('Forest'));
    expect(t.life(0)).toBe(50);
  });
  it('a player who may not search does not, and still shuffles', () => {
    const t = playTable({ hands: [[tutor], []], libraries: [[basic('Forest')], []], battlefield: [[], [witness("Whenever an opponent searches their library, you gain 1 life.\nWhenever an opponent shuffles their library, you gain 10 life.\nPlayers can't search libraries.")]] });
    t.cast(0, 'Test Tutor');
    expect(t.life(1)).toBe(50);
  });
});

describe('a dilemma', () => {
  const text = 'Choose one —\n• You gain 2 life.\n• You lose 2 life.';
  const first = (p: { body: { k: string } }): { k: 'modes'; modes: number[] } | undefined => (p.body.k === 'modes' ? { k: 'modes', modes: [0] } : undefined);
  it('a modal spell and a modal trigger are one each, a spell without modes none', () => {
    const t = playTable({ hands: [[sorcery('Test Choice', text), sorcery('Test Plain', 'You gain 5 life.'), readCard('Test Gate', 'Artifact', '{1}', 'When Test Gate enters, choose one —\n• You gain 3 life.\n• You lose 3 life.')], []], battlefield: [[witness('Whenever you face a dilemma, put a charge counter on Test Witness.')], []] });
    t.cast(0, 'Test Choice', first);
    expect(countersOf(t, 'Test Witness', 'charge')).toBe(1);
    t.cast(0, 'Test Plain');
    expect(countersOf(t, 'Test Witness', 'charge')).toBe(1);
    t.cast(0, 'Test Gate', first);
    expect(countersOf(t, 'Test Witness', 'charge')).toBe(2);
  });
});

describe('what creatures do', () => {
  it('both creatures of a fight fight, and only yours is seen', () => {
    const t = playTable({ hands: [[sorcery('Test Brawl', 'Target creature you control fights target creature you don\'t control.')], []], battlefield: [[bear('Test Bear', '2/6'), witness('Whenever a creature you control fights, put a +1/+1 counter on it.')], [bear('Test Ox', '1/6')]] });
    t.cast(0, 'Test Brawl', aimAt(['Test Bear'], ['Test Ox']));
    expect([countersOf(t, 'Test Bear'), countersOf(t, 'Test Ox')]).toStrictEqual([1, 0]);
  });
  it('evolves when the counter is put on it', () => {
    const t = playTable({ hands: [[bear('Test Ox', '4/4'), bear('Test Mouse', '1/1')], []], battlefield: [[bear('Test Bear', '2/2', 'Evolve\nWhenever Test Bear evolves, you gain 1 life.')], []] });
    t.cast(0, 'Test Mouse');
    expect(t.life(0)).toBe(40);
    t.cast(0, 'Test Ox');
    expect([countersOf(t, 'Test Bear'), t.life(0)]).toStrictEqual([1, 41]);
  });
  it('becomes renowned once', () => {
    const t = playTable({ battlefield: [[bear('Test Bear', '2/2', 'Renown 1\nWhen Test Bear becomes renowned, you gain 1 life.')], []] });
    fight(t, [['Test Bear', 1]]);
    expect([countersOf(t, 'Test Bear'), t.life(0)]).toStrictEqual([1, 41]);
  });
  it('attacks a player alone: only when nothing else attacks that player', () => {
    const text = 'Whenever a creature you control attacks a player alone, you gain 1 life.';
    const make = (): ReturnType<typeof playTable> => playTable({ players: 3, battlefield: [[bear('Test Bear'), bear('Test Ox'), bear('Test Cub'), witness(text)], [], []] });
    const t = make();
    fight(t, [['Test Bear', 1], ['Test Ox', 2], ['Test Cub', 2]]);
    expect(t.life(0)).toBe(41);
    const u = make();
    fight(u, [['Test Bear', 1], ['Test Ox', 2]]);
    expect(u.life(0)).toBe(42);
  });
  it('attack a player with one or more such creatures: once for each player attacked', () => {
    const t = playTable({ players: 3, battlefield: [[bear('Test Bear', '4/4'), bear('Test Ox', '5/5'), bear('Test Cub', '4/1'), bear('Test Mouse', '1/1'), witness('Whenever you attack a player with one or more creatures with power 4 or greater, you gain 1 life.')], [], []] });
    fight(t, [['Test Bear', 1], ['Test Ox', 1], ['Test Cub', 2], ['Test Mouse', 2]]);
    expect(t.life(0)).toBe(42);
  });
});

describe('of players', () => {
  it('their second spell during their own turn, not during another', () => {
    const t = playTable({ hands: [[sorcery('Test One', 'You gain 5 life.'), sorcery('Test Two', 'You gain 5 life.'), sorcery('Test Three', 'You gain 5 life.')], []], battlefield: [[], [witness('Whenever a player casts their second spell during their turn, you gain 1 life.')]] });
    t.cast(0, 'Test One');
    expect(t.life(1)).toBe(40);
    t.cast(0, 'Test Two');
    t.cast(0, 'Test Three');
    expect(t.life(1)).toBe(41);
  });
  it('your first or second card each turn: each of the two, not the third', () => {
    const t = playTable({ hands: [[sorcery('Test Read', 'Draw a card.'), sorcery('Test Study', 'Draw two cards.')], []], libraries: [[basic('Forest'), basic('Forest'), basic('Forest')], []], battlefield: [[witness('Whenever you draw your first or second card each turn, you gain 1 life.')], []] });
    t.cast(0, 'Test Read');
    expect(t.life(0)).toBe(41);
    t.cast(0, 'Test Study');
    expect(t.life(0)).toBe(42);
  });
  it('life paid, not life lost', () => {
    const t = playTable({ hands: [[sorcery('Test Loss', 'You lose 3 life.'), sorcery('Test Price', 'As an additional cost to cast this spell, pay 2 life.\nYou gain 1 life.')], []], battlefield: [[witness('Whenever you pay life, put that many charge counters on Test Witness.')], []] });
    t.cast(0, 'Test Loss');
    expect(countersOf(t, 'Test Witness', 'charge')).toBe(0);
    t.cast(0, 'Test Price');
    expect(countersOf(t, 'Test Witness', 'charge')).toBe(2);
  });
  it('one or more players who sacrifice or discard at one time are one event', () => {
    const t = playTable({ hands: [[sorcery('Test Toll', 'Each player sacrifices a creature.'), sorcery('Test Purge', 'Each player discards a card.'), basic('Forest')], [basic('Swamp')]], battlefield: [[bear('Test Bear'), witness('Whenever one or more players sacrifice one or more creatures, you gain 1 life.\nWhenever one or more players discard one or more cards, you gain 10 life.')], [bear('Test Ox')]] });
    t.cast(0, 'Test Toll');
    expect(t.life(0)).toBe(41);
    t.cast(0, 'Test Purge');
    expect(t.life(0)).toBe(51);
  });
});

describe('two descriptions', () => {
  it('another nontoken artifact creature or Vehicle', () => {
    const t = playTable({ hands: [[readCard('Test Golem', 'Artifact Creature — Golem', '{1}', '', '1/1'), bear('Test Bear'), readCard('Test Cart', 'Artifact — Vehicle', '{1}', 'Crew 1', '3/3'), sorcery('Test Forge', 'Create a 1/1 colorless Thopter artifact creature token.')], []],
      battlefield: [[witness('Whenever another nontoken artifact creature or Vehicle you control enters, you gain 1 life.')], []] });
    t.cast(0, 'Test Bear');
    t.cast(0, 'Test Forge');
    expect(t.life(0)).toBe(40);
    t.cast(0, 'Test Golem');
    t.cast(0, 'Test Cart');
    expect(t.life(0)).toBe(42);
  });
  it('~ and/or others entering together are one event', () => {
    const vampire = readCard('Test Vampire', 'Creature — Vampire', '{B}', '', '1/1');
    const lord = readCard('Test Count', 'Creature — Vampire', '{B}', 'Whenever Test Count and/or one or more other Vampires you control enter, you gain 1 life.', '1/1');
    const t = playTable({ hands: [[sorcery('Test Rising', 'Return all creature cards from your graveyard to the battlefield.'), readCard('Test Bat', 'Creature — Vampire', '{B}', '', '1/1')], []], graveyards: [[lord, vampire], []] });
    t.cast(0, 'Test Rising');
    expect(t.life(0)).toBe(41);
    t.cast(0, 'Test Bat');
    expect(t.life(0)).toBe(42);
  });
  it('a creature or a creature spell', () => {
    const t = playTable({ hands: [[], [readCard('Test Ray', 'Instant', '{R}', 'Test Ray deals 1 damage to target creature.')]], battlefield: [[bear('Test Bear'), witness('Whenever a creature you control or a creature spell you control becomes the target of a spell or ability an opponent controls, you gain 1 life.')], []] });
    t.d.act(0, { t: 'pass' });
    t.cast(1, 'Test Ray', aimAt(['Test Bear']));
    expect(t.life(0)).toBe(41);
  });
});

describe('the source itself', () => {
  it('put into your graveyard from your library, not from your hand', () => {
    const phoenix = readCard('Test Phoenix', 'Creature — Phoenix', '{R}', 'When Test Phoenix is put into your graveyard from your library, you may put it onto the battlefield.', '2/2');
    const t = playTable({ hands: [[sorcery('Test Grind', 'Mill a card.')], []], libraries: [[phoenix], []] });
    t.cast(0, 'Test Grind', say(true));
    expect(t.sc.find('Test Phoenix').zone).toBe('battlefield');
    const u = playTable({ hands: [[sorcery('Test Toss', 'Discard a card.'), phoenix], []] });
    u.cast(0, 'Test Toss', both(pick('Test Phoenix'), say(true)));
    expect(u.sc.find('Test Phoenix').zone).toBe('graveyard');
  });
  it('put into a graveyard from anywhere: from the hand, the library and the battlefield, once each', () => {
    const titan = bear('Test Titan', '2/2', 'When Test Titan is put into a graveyard from anywhere, you gain 1 life.');
    const t = playTable({ hands: [[sorcery('Test Toss', 'Discard a card.'), titan], []] });
    t.cast(0, 'Test Toss');
    expect(t.life(0)).toBe(41);
    const u = playTable({ hands: [[sorcery('Test Grind', 'Mill two cards.')], []], libraries: [[titan, basic('Forest')], []], graveyards: [[bear('Test Elder', '2/2', 'When Test Elder is put into a graveyard from anywhere, you gain 1 life.')], []] });
    u.cast(0, 'Test Grind');
    expect(u.life(0)).toBe(41);
    const v = playTable({ hands: [[sorcery('Test Doom', 'Destroy target creature.')], []], battlefield: [[titan], []] });
    v.cast(0, 'Test Doom', aimAt(['Test Titan']));
    expect(v.life(0)).toBe(41);
  });
  it('blocked by one or more black creatures: once however many', () => {
    const imp = (n: string): ReturnType<typeof readCard> => readCard(n, 'Creature — Imp', '{B}', '', '0/1');
    const t = playTable({ battlefield: [[bear('Test Bear', '2/9', 'Whenever Test Bear blocks or becomes blocked by one or more black creatures, you gain 1 life.')], [imp('Test Imp'), imp('Test Fiend'), placed(bear('Test Ox'), {})]] });
    fight(t, [['Test Bear', 1]], [['Test Imp', 'Test Bear'], ['Test Fiend', 'Test Bear'], ['Test Ox', 'Test Bear']]);
    expect(t.life(0)).toBe(41);
  });
});
