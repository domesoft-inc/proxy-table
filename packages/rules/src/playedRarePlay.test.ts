// The last wordings of much-played cards, each read from invented text and played once.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import type { Seat } from './state.js';
import { compileText } from './text/compile.js';
import { explainAbility } from './text/explain.js';
import { aimAt, both, countersOf, countNamed, fight, pick, playedWhole, readCard, say, type Chooser, type PlayTable } from './testing/play.js';

const size = (t: PlayTable, name: string) => { const d = chars(t.sc.state, t.sc.lib, t.sc.id(name)); return [d.power, d.toughness]; };
const being = (name: string, pt = '2/2', text = '', type = 'Creature — Bear', cost = '{1}{G}') => readCard(name, type, cost, text, pt);
const spell = (text: string, cost = '{1}{G}', name = 'Test Spell', type = 'Sorcery') => readCard(name, type, cost, text);
const thing = (name: string, text: string, type = 'Artifact') => readCard(name, type, '{2}', text);
const zone = (t: PlayTable, z: 'graveyard' | 'hand' | 'library' | 'exile', seat: number) => t.names((z === 'exile' ? t.sc.state.zones.exile : t.sc.state.zones[z][seat]) ?? []);
const deck = (n = 9, of = 'Card ') => Array.from({ length: n }, (_x, i) => being(of + i));
const understood = (text: string, isSpell = true) => compileText(text, { isSpell }).every((a) => a.conf === 'understood');
const explained = (text: string, isSpell = true) => compileText(text, { isSpell }).map((a) => explainAbility(a)).join(' ');
const chosenX = (x: number): Chooser => (p) => (p.body.k === 'x' ? { k: 'x', x } : undefined);
const inTurn = (...names: string[][]): Chooser => { let k = 0; return (p, t) => (p.body.k === 'chooseObjects' ? pick(...(names[k++] ?? []))(p, t) : undefined); };

describe('libraries', () => {
  it('each owner says which of theirs go on top, and which below (CR 401.4)', () => {
    expect(explained('For each attacking creature, its owner puts it on their choice of the top or bottom of their library.')).toBe('For each attacking creature, its owner puts it on their choice of the top or bottom of their library.');
    expect(understood('For each attacking creature, its owner puts it on the top or bottom of their library.')).toBe(false);
    const t = playedWhole({ hands: [[spell('For each green creature, its owner puts it on their choice of the top or bottom of their library.')], []], libraries: [deck(2), deck(2, 'Foe ')], battlefield: [[being('Bear A'), being('Bear B'), being('Bear C')], [being('Ox')]] });
    t.cast(0, 'Test Spell', inTurn(['Bear B'], ['Bear A', 'Bear C'], ['Ox']));
    expect([zone(t, 'library', 0), zone(t, 'library', 1)]).toEqual([['Bear C', 'Bear A', 'Card 1', 'Card 0', 'Bear B'], ['Foe 1', 'Foe 0', 'Ox']]);
  });
  it('a card goes seventh from the top, and wins when it is cast again (CR 401.7)', () => {
    const text = "If this spell was cast from your hand and you've cast another spell named Sunrise this game, you win the game. Otherwise, put Sunrise into its owner's library seventh from the top and you gain 7 life.";
    const t = playedWhole({ hands: [[spell(text, '{W}', 'Sunrise')], []], libraries: [deck(8), deck()], battlefield: [[thing('Map', '{T}: Draw seven cards.')], []] });
    t.cast(0, 'Sunrise');
    expect([t.life(0), zone(t, 'library', 0).reverse().indexOf('Sunrise')]).toEqual([47, 6]);
    t.activate(0, 'Map', 0);
    t.cast(0, 'Sunrise', say(true));
    expect([t.life(0), t.sc.state.verdict?.applied]).toEqual([47, true]);
  });
  it('each player takes one of each kind out of their top cards', () => {
    const wood = (n: string) => readCard(n, 'Basic Land — Forest', '', '');
    const t = playedWhole({ hands: [[spell('Each player looks at the top five cards of their library and may reveal a land card and/or an instant or sorcery card from among them. Each player puts the cards they revealed this way into their hand and the rest on the bottom of their library in a random order.')], []],
      libraries: [[...deck(3), wood('Wood A'), spell('Draw a card.', '{U}', 'Ponder')], [...deck(4, 'Foe '), wood('Wood B')]] });
    t.cast(0, 'Test Spell', (p, x) => (p.body.k === 'chooseObjects' ? pick(...(p.seat === 0 ? ['Wood A', 'Ponder'] : ['Wood B']))(p, x) : undefined));
    expect([zone(t, 'hand', 0), zone(t, 'hand', 1)]).toEqual([['Wood A', 'Ponder'], ['Wood B']]);
  });
  it('cards of the hand change places with those on top', () => {
    const t = playedWhole({ hands: [[being('Ace'), being('Two'), being('Six')], []], libraries: [deck(4), deck()], battlefield: [[thing('Rack', '{1}, {T}: Exile any number of cards from your hand face down. Put that many cards from the top of your library into your hand. Then look at the exiled cards and put them on top of your library in any order.')], []] });
    t.activate(0, 'Rack', 0, inTurn(['Ace', 'Two'], ['Two', 'Ace']));
    expect([zone(t, 'hand', 0).sort(), zone(t, 'library', 0)]).toEqual([['Card 0', 'Card 1', 'Six'], ['Card 3', 'Card 2', 'Ace', 'Two']]);
  });
  it('a card at random in a hand is looked at, and shown to nobody else', () => {
    const t = playedWhole({ hands: [[], [being('Ace'), being('Two')]], libraries: [deck(), deck()], battlefield: [[thing('Orb', '{T}: Look at a card at random in target player\'s hand.')], []] });
    t.activate(0, 'Orb', 0, aimAt([1 as Seat]));
    const q = t.asked.find((p) => p.body.k === 'chooseObjects');
    expect([q?.seat, q?.private]).toEqual([0, true]);
    expect(explained("{T}: Look at a card at random in target player's hand.", false)).toBe("{T}: Look at a card at random in target player's hand.");
  });
});

describe('damage', () => {
  const smash = 'Test Spell deals X damage divided as you choose among up to two target creatures and/or planeswalkers. If X is 6 or more, Test Spell deals twice X damage divided as you choose among them instead.';
  it('twice as much to divide from some X on (CR 601.2d)', () => {
    const run = (x: number) => {
      const t = playedWhole({ hands: [[spell(smash, '{X}{R}')], []], battlefield: [[], [being('Ox', '9/9'), being('Elk', '9/9')]] });
      t.cast(0, 'Test Spell', both(chosenX(x), aimAt(['Ox', 'Elk']), (p) => (p.body.k === 'divide' ? { k: 'divide', amounts: [p.body.total - 4, 4] } : undefined)));
      return [t.sc.find('Ox').damage, t.sc.find('Elk').damage];
    };
    expect([run(5), run(6)]).toEqual([[1, 4], [8, 4]]);
  });
  it('evenly, rounded down, among the targets still there (CR 107.1a, 608.2b)', () => {
    const t = playedWhole({ players: 3, hands: [[spell('Test Spell deals X damage divided evenly, rounded down, among any number of targets.', '{X}{R}')], []], battlefield: [[], [being('Ox', '9/9')]] });
    t.cast(0, 'Test Spell', both(chosenX(8), aimAt(['Ox', 1 as Seat, 2 as Seat])));
    expect([t.sc.find('Ox').damage, t.life(1), t.life(2)]).toEqual([2, 38, 38]);
  });
  it('as many targets as it was kicked, and one (CR 702.33c)', () => {
    const t = playedWhole({ players: 3, hands: [[spell('Multikicker {1}\nChoose any target, then choose another target for each time this spell was kicked. Test Spell deals X damage to each of them.', '{X}{R}')], []], battlefield: [[], [being('Ox', '9/9')]] });
    t.cast(0, 'Test Spell', both(chosenX(3), (p) => (p.body.k === 'chooseNumber' ? { k: 'chooseNumber', n: 1 } : undefined), aimAt(['Ox', 2 as Seat])));
    expect([t.sc.find('Ox').damage, t.life(1), t.life(2)]).toEqual([3, 40, 37]);
  });
});

describe('what others choose', () => {
  it('aloud, one after the other, and what it decides (CR 101.4)', () => {
    const t = playedWhole({ players: 3, hands: [[spell('Each opponent chooses fame or fortune. For each player who chose fame, gain control of a creature that player controls until end of turn. Untap those creatures and they gain haste until end of turn. For each player who chose fortune, you draw a card and create a Treasure token.')], []], libraries: [deck(), deck(), deck()], battlefield: [[], [being('Ox'), being('Elk')], [being('Yak')]] });
    t.cast(0, 'Test Spell', both((p) => (p.body.k === 'chooseType' ? { k: 'chooseType', type: p.seat === 1 ? 'fame' : 'fortune' } : undefined), pick('Elk')));
    const whose = (n: string) => chars(t.sc.state, t.sc.lib, t.sc.id(n)).controller;
    expect([whose('Ox'), whose('Elk'), whose('Yak'), countNamed(t, 'Treasure'), t.hand(0).length]).toEqual([1, 0, 2, 1, 1]);
  });
  it('a card of the hand or something on the battlefield is exiled', () => {
    const t = playedWhole({ players: 3, hands: [[spell('Each opponent exiles a card from their hand or a permanent they control.')], [being('Ace')], [being('Two')]], battlefield: [[being('Mine')], [being('Ox')], [being('Yak')]] });
    t.cast(0, 'Test Spell', (p, x) => (p.body.k === 'chooseObjects' ? pick(p.seat === 1 ? 'Ox' : 'Two')(p, x) : undefined));
    expect(zone(t, 'exile', 0).sort()).toEqual(['Ox', 'Two']);
  });
  it('one permanent goes back to the hand and the rest into the library', () => {
    const t = playedWhole({ hands: [[spell("Target opponent chooses a permanent they control and returns it to its owner's hand. Then they shuffle each nonland permanent they control into its owner's library.")], []], battlefield: [[being('Mine')], [being('Ox'), being('Yak'), readCard('Wood', 'Basic Land — Forest', '', '')]] });
    t.cast(0, 'Test Spell', both(aimAt([1 as Seat]), pick('Ox')));
    expect([zone(t, 'hand', 1), zone(t, 'library', 1), t.sc.find('Wood').zone, t.sc.find('Mine').zone]).toEqual([['Ox'], ['Yak'], 'battlefield', 'battlefield']);
  });
});

describe('what may be chosen', () => {
  it('an enchantment whose name no other permanent of yours has', () => {
    const t = playedWhole({ libraries: [deck(), deck()], battlefield: [[being('Queen', '4/4', "{2}, {T}: Choose target enchantment you control that doesn't have the same name as another permanent you control. Create a token that's a copy of it, except it isn't legendary. If the token is an Aura, untap Queen, then scry 2.", 'Creature — Elf'), thing('Aura A', '', 'Legendary Enchantment'), thing('Glade', '', 'Enchantment'), thing('Glade', '', 'Enchantment')], []] });
    t.activate(0, 'Queen', 0, aimAt(['Aura A']));
    expect([countNamed(t, 'Aura A'), t.sc.find('Queen').status.tapped]).toEqual([2, true]);
    t.sc.find('Queen').status.tapped = false;
    expect(() => t.activate(0, 'Queen', 0, aimAt(['Glade']))).toThrow();
  });
  it('an Equipment is taken off, and the creature it was on is what follows speaks of (CR 701.3d)', () => {
    const t = playedWhole({ battlefield: [[being('Scout', '3/3', '{W}: You may unattach an Equipment from a creature you control. If you do, tap that creature and it gains indestructible until end of turn.'), being('Bear A'), thing('Blade', 'Equipped creature gets +2/+0.\nEquip {1}', 'Artifact — Equipment')], []] });
    t.sc.find('Blade').attachedTo = { obj: t.sc.id('Bear A') };
    expect(size(t, 'Bear A')).toEqual([4, 2]);
    t.activate(0, 'Scout', 0, both(say(true), pick('Blade')));
    expect([size(t, 'Bear A'), t.sc.find('Bear A').status.tapped, t.sc.find('Scout').status.tapped, chars(t.sc.state, t.sc.lib, t.sc.id('Bear A')).keywords.includes('indestructible')]).toEqual([[2, 2], true, false, true]);
  });
  it('a player this creature has hurt can\'t cast some spells (CR 510.2)', () => {
    const t = playedWhole({ players: 3, libraries: [deck(), deck(), deck()], battlefield: [[being('Wisp', '1/1', "Sacrifice Wisp: Until your next turn, target player who was dealt combat damage by Wisp this turn can't cast noncreature spells.")], []], hands: [[], [spell('Draw a card.', '{U}', 'Ponder', 'Instant')], []] });
    fight(t, [['Wisp', 1 as Seat]]);
    expect(() => t.activate(0, 'Wisp', 0, aimAt([2 as Seat]))).toThrow();
  });
});

describe('spells on the stack', () => {
  it('unless its controller pays an amount of mana', () => {
    const t = playedWhole({ hands: [[spell('Put X +1/+1 counters on target creature you control. Then counter up to one target spell unless its controller pays mana equal to the greatest power among creatures you control.', '{X}{U}', 'Gene', 'Instant')], [being('Ace')]], battlefield: [[being('Bear A')], []] });
    t.cast(0, 'Gene', both(chosenX(3), aimAt(['Bear A'], [])));
    expect([countersOf(t, 'Bear A'), size(t, 'Bear A')]).toEqual([3, [5, 5]]);
    expect(explained('Counter target spell unless its controller pays mana equal to the greatest power among creatures you control.')).toBe('Counter target spell unless its controller pays {X}, where X is the greatest power among creatures you control.');
  });
  it('a spell with targets is chosen, and the die says what is done with it', () => {
    const t = playedWhole({ hands: [[spell('Test Bolt deals 3 damage to target player.', '{R}', 'Test Bolt', 'Instant'), spell('Choose target spell or ability with one or more targets. Roll a d20 and add the greatest power among creatures you control.\n1—14 | You may choose new targets for that spell or ability.\n15+ | You may choose new targets for that spell or ability. Then copy it. You may choose new targets for the copy.', '{R}', 'Turn', 'Instant')], []], battlefield: [[being('Ox', '20/20')], []] });
    t.put(0, 'Test Bolt', aimAt([0 as Seat]));
    t.cast(0, 'Turn', (p, x) => aimAt([p.body.k === 'targets' && p.body.now ? (1 as Seat) : ('Test Bolt' as never)])(p, x));
    expect([t.life(0), t.life(1)]).toEqual([40, 34]);
  });
});
