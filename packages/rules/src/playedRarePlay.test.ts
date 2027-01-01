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

const KEY = (t: PlayTable, name: string) => chars(t.sc.state, t.sc.lib, t.sc.id(name)).keywords;
const warrior = (n: string) => being(n, '2/2');

describe('sizes and kinds', () => {
  it('tripled, and doubled again and again (CR 701.10b)', () => {
    expect(explained("Triple target creature's power and toughness until end of turn.")).toBe('Triple the power and toughness of target creature until end of turn.');
    expect(understood("Halve target creature's power until end of turn.")).toBe(false);
    const t = playedWhole({ hands: [[spell("Triple target creature's power and toughness until end of turn."), spell("Until end of turn, double target creature's power X times.", '{X}{G}', 'Grow')], []], battlefield: [[being('Bear A', '2/3'), being('Bear B', '3/1')], []] });
    t.cast(0, 'Test Spell', aimAt(['Bear A']));
    t.cast(0, 'Grow', both(chosenX(3), aimAt(['Bear B'])));
    expect([size(t, 'Bear A'), size(t, 'Bear B')]).toEqual([[6, 9], [24, 1]]);
  });
  it('for each counter on it, of whatever kind (CR 122.1)', () => {
    const t = playedWhole({ battlefield: [[being('Bear A'), thing('Blade', 'Equipped creature gets +1/+1 for each counter on it.\nEquip {1}', 'Artifact — Equipment')], []] });
    t.sc.find('Blade').attachedTo = { obj: t.sc.id('Bear A') };
    t.sc.find('Bear A').counters = { charge: 2, shield: 1 };
    expect(size(t, 'Bear A')).toEqual([5, 5]);
  });
  it('what is attached to permanents of yours (CR 109.5)', () => {
    const aura = (n: string) => thing(n, 'Enchant creature', 'Enchantment — Aura');
    const t = playedWhole({ battlefield: [[being('Seer', '2/2', 'Auras attached to permanents you control have umbra armor.'), warrior('Bear A'), aura('Veil A'), aura('Veil B')], [warrior('Ox')]] });
    t.sc.find('Veil A').attachedTo = { obj: t.sc.id('Bear A') };
    t.sc.find('Veil B').attachedTo = { obj: t.sc.id('Ox') };
    expect([KEY(t, 'Veil A').includes('umbraArmor'), KEY(t, 'Veil B').includes('umbraArmor')]).toEqual([true, false]);
  });
  it('creatures that make mana, said of their sizes only', () => {
    expect(understood('Each creature you control with a mana ability has vigilance.', false)).toBe(false);
    const t = playedWhole({ battlefield: [[thing('Den', 'Each creature you control with a mana ability gets +2/+2.'), being('Elf', '1/1', '{T}: Add {G}.'), being('Bear A')], []] });
    expect([size(t, 'Elf'), size(t, 'Bear A')]).toEqual([[3, 3], [2, 2]]);
  });
  it('an artifact is given keywords and a quoted ability in one go', () => {
    const t = playedWhole({ hands: [[spell('Target artifact you control becomes a 9/9 Construct artifact creature and gains vigilance, indestructible, and "This creature can\'t be blocked."')], []], battlefield: [[thing('Orb', '')], []] });
    t.cast(0, 'Test Spell', aimAt(['Orb']));
    expect([size(t, 'Orb'), KEY(t, 'Orb').includes('indestructible'), chars(t.sc.state, t.sc.lib, t.sc.id('Orb')).abilities.some((a) => JSON.stringify(a.ir).includes('cantBeBlocked'))]).toEqual([[9, 9], true, true]);
  });
  it('all basic land types for a turn, and every land type (CR 305.7)', () => {
    expect(understood('Each land with a test counter on it is every land type in addition to its other types.', false)).toBe(true);
    const t = playedWhole({ hands: [[spell('Lands you control gain all basic land types until end of turn.')], []], battlefield: [[readCard('Hut', 'Land', '', '')], []] });
    t.cast(0, 'Test Spell');
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Hut')).subtypes).toEqual(['Plains', 'Island', 'Swamp', 'Mountain', 'Forest']);
  });
});

describe('when and how often', () => {
  it('an even number of counters, and so many cards in exile', () => {
    const lines = "can't attack or block unless it has an even number of counters on it.";
    expect(understood("Test Probe can't attack or block unless it has a prime number of counters on it.", false)).toBe(false);
    const t = playedWhole({ battlefield: [[being('Idol', '4/4', 'Idol ' + lines), being('Totem', '4/4', 'Totem ' + lines), being('Ghost', '1/1', "Ghost can't attack or block unless there are seven or more cards in exile.")], []] });
    t.sc.find('Totem').counters = { charge: 1 };
    expect(() => fight(t, [['Totem', 1 as Seat]])).toThrow();
    expect(() => fight(t, [['Ghost', 1 as Seat]])).toThrow();
    fight(t, [['Idol', 1 as Seat]]);
    expect(t.life(1)).toBe(36);
  });
  it('hexproof unless it is attacking or blocking', () => {
    const t = playedWhole({ battlefield: [[being('Whale', '8/8', "Whale has hexproof unless it's attacking or blocking.")], []] });
    expect(KEY(t, 'Whale').includes('hexproof')).toBe(true);
    t.sc.find('Whale').status.tapped = true;
    expect(KEY(t, 'Whale').includes('hexproof')).toBe(true);
  });
  it('only one more spell this turn, counted from now (CR 101.2)', () => {
    const t = playedWhole({ hands: [[spell('You can cast only one more spell this turn.'), being('Bear A'), being('Bear B')], []] });
    t.cast(0, 'Test Spell');
    t.cast(0, 'Bear A');
    expect(() => t.cast(0, 'Bear B')).toThrow();
  });
  it('a spell costs three mana at the least (CR 601.2f)', () => {
    const cub = (n: string) => being(n, '1/1', '', 'Creature — Bear', '{G}');
    const t = playedWhole({ hands: [[cub('Cub A'), cub('Cub B')], []], battlefield: [[thing('Sphere', 'As long as Sphere is untapped, each spell that would cost less than three mana to cast costs three mana to cast.')], []] });
    const paid = (name: string): number => { const had = t.sc.state.players[0]!.pool.length; t.cast(0, name); return had - t.sc.state.players[0]!.pool.length; };
    const first = paid('Cub A');
    t.sc.find('Sphere').status.tapped = true;
    expect([first, paid('Cub B')]).toEqual([3, 1]);
  });
  it('an X that can\'t be 0 (CR 107.3a)', () => {
    expect(explained('Mill X cards.')).not.toContain("can't be 0");
    const t = playedWhole({ hands: [[spell("Target player mills X cards. X can't be 0.", '{X}{U}')], []], libraries: [deck(), deck()] });
    let least: number | undefined;
    t.cast(0, 'Test Spell', both((p) => { if (p.body.k === 'x') { least = p.body.min; return { k: 'x', x: 2 }; } return undefined; }, aimAt([1 as Seat])));
    expect([least, zone(t, 'graveyard', 1).length]).toEqual([1, 2]);
  });
});

describe('cards on their way', () => {
  it('a countered spell waits in exile with time counters (CR 614.1a, 702.62)', () => {
    const t = playedWhole({ hands: [[spell("Counter target spell. If that spell is countered this way, exile it with three time counters on it instead of putting it into its owner's graveyard. If it doesn't have suspend, it gains suspend.", '{U}', 'Later', 'Instant'), being('Bear A')], []] });
    t.put(0, 'Bear A');
    t.cast(0, 'Later', aimAt(['Bear A' as never]));
    expect([t.sc.find('Bear A').zone, countersOf(t, 'Bear A', 'time'), KEY(t, 'Bear A').includes('suspend')]).toEqual(['exile', 3, true]);
  });
  it('that player, as a card is put into their graveyard', () => {
    const t = playedWhole({ hands: [[spell('Target player mills three cards.')], []], libraries: [deck(), deck()], battlefield: [[thing('Urn', "Whenever a card is put into an opponent's graveyard from anywhere, that player loses 1 life.")], []] });
    t.cast(0, 'Test Spell', aimAt([1 as Seat]));
    expect([t.life(0), t.life(1)]).toEqual([40, 37]);
  });
  it('what is surveilled away comes to the hand', () => {
    const t = playedWhole({ hands: [[spell('Surveil 1. If you put a noncreature, nonland card into your graveyard this way, put that card into your hand.')], []], libraries: [[spell('Draw a card.', '{U}', 'Ponder'), ...deck()], deck()] });
    t.cast(0, 'Test Spell', pick('Ponder'));
    expect(zone(t, 'hand', 0)).toEqual(['Ponder']);
  });
  it('one of them is chosen, and any color of mana pays for it', () => {
    const t = playedWhole({ hands: [[spell("Exile the top two cards of target opponent's library. Choose one of them. Until the end of your next turn, you may play that card, and you may spend mana as though it were mana of any color to cast it.")], []], libraries: [deck(), deck(4, 'Foe ')] });
    t.cast(0, 'Test Spell', both(aimAt([1 as Seat]), pick('Foe 1')));
    expect(zone(t, 'exile', 0).sort()).toEqual(['Foe 0', 'Foe 1']);
    t.cast(0, 'Foe 1');
    expect(t.sc.find('Foe 1').zone).toBe('battlefield');
    expect(() => t.cast(0, 'Foe 0')).toThrow();
  });
  it('a warp cost that is more than mana (CR 702.185a)', () => {
    expect(understood('Warp—{B}, Pay 2 life.', false)).toBe(true);
  });
});

describe('damage and what was given up', () => {
  it('a creature deals as much to itself', () => {
    const t = playedWhole({ hands: [[spell('Target creature you control deals X damage to any other target and X damage to itself, where X is its power.')], []], battlefield: [[being('Bear A', '3/5')], []] });
    t.cast(0, 'Test Spell', aimAt(['Bear A'], [1 as Seat]));
    expect([t.life(1), t.sc.find('Bear A').damage]).toEqual([37, 3]);
  });
  it('the creature sacrificed gives its power twice, if it was of a kind', () => {
    const t = playedWhole({ libraries: [deck(), deck()], battlefield: [[thing('Pit', "{1}: Sacrifice a creature. When you do, Pit deals X damage to any target, where X is that creature's power. If the sacrificed creature was a Hamster, draw X cards."), being('Boo', '4/1', '', 'Creature — Hamster'), being('Bear A')], []] });
    t.activate(0, 'Pit', 0, both(pick('Boo'), aimAt([1 as Seat])));
    expect([t.life(1), zone(t, 'hand', 0).length]).toEqual([36, 4]);
    t.activate(0, 'Pit', 0, both(pick('Bear A'), aimAt([1 as Seat])));
    expect([t.life(1), zone(t, 'hand', 0).length]).toEqual([34, 4]);
  });
  it('all of one kind and all of another are one group', () => {
    expect(explained('Exile all creatures, all artifacts, and all enchantments.')).toBe('Exile each creature, artifact, or enchantment.');
    expect(understood('Exile all creatures and all but one land.')).toBe(false);
  });
});

describe('from graveyards and out of fights', () => {
  it('spells are cast from any graveyard, and are exiled after that (CR 601.2a, 614.1a)', () => {
    expect(understood('You may play lands from any graveyard.')).toBe(false);
    const t = playedWhole({ hands: [[spell('Until end of turn, you may cast instant and sorcery spells from any graveyard. If a spell cast this way would be put into a graveyard, exile it instead.')], []], libraries: [deck(), deck()], graveyards: [[], [spell('Draw a card.', '{U}', 'Ponder'), being('Foe')]] });
    expect(() => t.cast(0, 'Ponder')).toThrow();
    t.cast(0, 'Test Spell');
    expect(() => t.cast(0, 'Foe')).toThrow();
    t.cast(0, 'Ponder');
    expect([zone(t, 'hand', 0).length, t.sc.find('Ponder').zone]).toEqual([1, 'exile']);
  });
  it('whole graveyards are lent for a turn, and what is left goes back (CR 400.7)', () => {
    const t = playedWhole({ hands: [[spell("Exile all opponents' graveyards. You may cast spells from among those cards this turn, and mana of any type can be spent to cast them. At the beginning of the next end step, if any of those cards remain exiled, return them to their owners' graveyards.")], []], libraries: [deck(), deck()], graveyards: [[being('Mine')], [being('Foe A'), being('Foe B')]] });
    t.cast(0, 'Test Spell');
    t.cast(0, 'Foe A');
    expect([t.sc.find('Foe A').zone, t.sc.find('Foe B').zone, t.sc.find('Mine').zone]).toEqual(['battlefield', 'exile', 'graveyard']);
    t.d.run((s) => s.turn.step === 'cleanup' || s.turn.active === 1);
    expect([t.sc.find('Foe A').zone, t.sc.find('Foe B').zone]).toEqual(['battlefield', 'graveyard']);
  });
  it('the excess damage of a fight becomes mana, which stays for the turn (CR 120.10, 500.5)', () => {
    const t = playedWhole({ hands: [[spell("Target creature you control fights target creature an opponent controls. If the creature the opponent controls is dealt excess damage this way, add that much {R}.\nUntil end of turn, you don't lose unspent red mana as steps and phases end.")], []], libraries: [deck(), deck()], battlefield: [[being('Bear A', '5/1')], [being('Foe', '4/2')]] });
    t.cast(0, 'Test Spell', aimAt(['Bear A'], ['Foe']));
    const red = () => t.sc.state.players[0]?.pool.filter((u) => u.type === 'R').length;
    expect(red()).toBe(6);
    t.d.run((s) => s.turn.step === 'end');
    expect([red(), t.sc.state.players[0]?.pool.length]).toEqual([6, 6]);
  });
  it('an infinity ability waits until its permanent is harnessed (CR 701.64a, 702.186b)', () => {
    const t = playedWhole({ libraries: [deck(), deck()], battlefield: [[thing('Gem', '{1}: Harness Gem. (Once harnessed, its \u221e ability is active.)\n\u221e \u2014 Whenever you gain life, draw a card.'), thing('Well', '{1}: You gain 1 life.')], []] });
    t.activate(0, 'Well', 0);
    expect(zone(t, 'hand', 0)).toEqual([]);
    t.activate(0, 'Gem', 0);
    t.activate(0, 'Well', 0);
    expect(zone(t, 'hand', 0).length).toBe(1);
  });
  it('mana gives the Dragon it is spent on a counter and hexproof (CR 106.6a)', () => {
    const t = playedWhole({ pools: ['', ''], hands: [[being('Wyrm', '2/2', '', 'Creature — Dragon', '{G}')], []], battlefield: [[thing('Orb', '{T}: Add {G}. When you spend this mana to cast a Dragon creature spell, it enters with an additional +1/+1 counter on it and gains hexproof until your next turn.')], []] });
    t.d.act(0, { t: 'manaAbility', obj: t.sc.id('Orb'), ability: 0, choice: null });
    t.cast(0, 'Wyrm');
    expect([size(t, 'Wyrm'), chars(t.sc.state, t.sc.lib, t.sc.id('Wyrm')).keywords.includes('hexproof')]).toEqual([[3, 3], true]);
  });
});

describe('single rules of well-played cards', () => {
  const aura = (text: string, type = 'Enchantment — Aura') => readCard('Hex', type, '{B}', text);
  it('damage to the enchanted player is doubled, to nobody else (CR 614.1a)', () => {
    const t = playedWhole({ hands: [[aura('Enchant player\nIf a source would deal damage to enchanted player, it deals double that damage to that player instead.', 'Enchantment — Aura Curse')], []], battlefield: [[thing('Rod', '{1}: Rod deals 2 damage to any target.')], []] });
    t.cast(0, 'Hex', aimAt([1 as Seat]));
    t.activate(0, 'Rod', 0, aimAt([1 as Seat]));
    t.activate(0, 'Rod', 0, aimAt([0 as Seat]));
    expect([t.life(0), t.life(1)]).toEqual([38, 36]);
  });
  it('crewing that is done once a turn (CR 602.5b, 702.122a)', () => {
    const t = playedWhole({ battlefield: [[readCard('Cart', 'Artifact — Vehicle', '{2}', 'Crew 1. Activate only once each turn.', '3/3'), being('Bear A'), being('Bear B')], []] });
    const crew = { t: 'activate' as const, obj: t.sc.id('Cart'), ability: 1 };
    t.activate(0, 'Cart', 1, pick('Bear A'));
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Cart')).types).toContain('creature');
    expect(t.d.refuse(0, crew)).toMatch(/once/i);
  });
  it('one creature besides the destroyed one', () => {
    const t = playedWhole({ hands: [[spell('Destroy target creature. If another creature died this turn, draw a card.'), spell('Destroy target creature. If another creature died this turn, draw a card.', '{1}{G}', 'Second')], []], libraries: [deck(), deck()], battlefield: [[], [being('Foe A'), being('Foe B')]] });
    t.cast(0, 'Test Spell', aimAt(['Foe A']));
    expect(t.hand(0).length).toBe(1);
    t.cast(0, 'Second', aimAt(['Foe B']));
    expect(t.hand(0).length).toBe(1);
    expect(zone(t, 'hand', 0)).toEqual(['Card 0']);
  });
  it('cheaper once a creature left the battlefield under your control (CR 601.2f)', () => {
    const table = () => playedWhole({ pools: ['G', ''], hands: [[spell('This spell costs {2} less to cast if a creature left the battlefield under your control this turn.\nDraw a card.', '{2}{G}')], []], libraries: [deck(), deck()], battlefield: [[being('Bear A'), thing('Door', '{0}: Exile target creature.')], []], });
    expect(() => table().cast(0, 'Test Spell')).toThrow();
    const t = table();
    t.activate(0, 'Door', 0, aimAt(['Bear A']));
    t.cast(0, 'Test Spell');
    expect(zone(t, 'hand', 0)).toEqual(['Card 0']);
  });
  it('no creature for the turn, and what it hits goes away (CR 205.1b, 615.5)', () => {
    const t = playedWhole({ libraries: [deck(), deck()], battlefield: [[being('Angel A', '2/2', '{0}: Angel A isn\'t a creature until end of turn.\nIf Angel A would deal combat damage to a creature, prevent that damage and that creature\'s owner shuffles it into their library.')], [being('Foe', '1/3')]] });
    fight(t, [['Angel A', 1 as Seat]], [['Foe', 'Angel A']]);
    expect(zone(t, 'library', 1)).toContain('Foe');
    expect(t.sc.find('Angel A').damage).toBe(1);
    t.activate(0, 'Angel A', 0);
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Angel A')).types).toEqual([]);
  });
  it('a watch over the turn: half the life of each player dealt damage, a card for a planeswalker too (CR 603.7b)', () => {
    const t = playedWhole({ libraries: [deck(), deck()], battlefield: [[being('Bear A'), thing('Fang', '{1}: Until end of turn, whenever one or more Bears you control deal combat damage to a player, that player loses half their life, rounded up.\n{1}: Whenever a creature you control deals combat damage to a player or planeswalker this turn, draw a card.')], []] });
    t.activate(0, 'Fang', 0);
    t.activate(0, 'Fang', 1);
    fight(t, [['Bear A', 1 as Seat]]);
    expect([t.life(0), t.life(1), zone(t, 'hand', 0).length]).toEqual([40, 19, 1]);
  });
  it('the life everybody lost (CR 119.3)', () => {
    const t = playedWhole({ battlefield: [[thing('Pain', '{1}: Each player loses 3 life.'), thing('Seal', '{1}: You gain life equal to the total life lost by all players this turn.')], []] });
    t.activate(0, 'Pain', 0);
    t.activate(0, 'Seal', 0);
    expect([t.life(0), t.life(1)]).toEqual([43, 37]);
  });
  it('flash in the end step of an opponent alone', () => {
    const t = playedWhole({ hands: [[being('Bear A', '2/2', '', 'Creature — Bear', '{0}')], []], libraries: [deck(), deck()], battlefield: [[thing('Ghost', "During each opponent's end step, you may cast spells as though they had flash.")], []] });
    const may = () => t.d.refuse(0, { t: 'cast', obj: t.sc.id('Bear A'), face: 'front' });
    t.d.run((s) => s.turn.active === 1 && s.turn.step === 'main1' && s.turn.priority === 0);
    expect(may()).not.toBe('');
    t.d.run((s) => s.turn.active === 1 && s.turn.step === 'end' && s.turn.priority === 0);
    t.cast(0, 'Bear A');
    expect(t.sc.find('Bear A').zone).toBe('battlefield');
  });
  it('the top creature card of the graveyard (CR 404.3)', () => {
    const t = playedWhole({ hands: [[spell('Return the top creature card of your graveyard to the battlefield. That creature gains haste until end of turn. Exile it at the beginning of the next end step.')], []], libraries: [deck(), deck()], graveyards: [[being('Low'), being('High'), thing('Urn', '{1}: Draw a card.')], []] });
    const pile = zone(t, 'graveyard', 0).filter((n) => n !== 'Urn');
    t.cast(0, 'Test Spell');
    expect([t.sc.find(pile[1] as string).zone, t.sc.find(pile[0] as string).zone]).toEqual(['battlefield', 'graveyard']);
    t.d.run((s) => s.turn.active === 1);
    expect(t.sc.find(pile[1] as string).zone).toBe('exile');
  });
  it('what was discarded this turn comes back; an exiled card is buried; commanders go home', () => {
    const t = playedWhole({ hands: [[being('Junk'), spell('Return to your hand all cards in your graveyard that you cycled or discarded this turn.')], []], libraries: [deck(), deck()], graveyards: [[being('Old')], []], exile: [[being('Far')], []],
      battlefield: [[thing('Bin', 'Discard a card: You gain 1 life.'), thing('Spade', "{1}: Put target face-up exiled card into its owner's graveyard.")], []] });
    t.activate(0, 'Bin', 0, pick('Junk'));
    t.cast(0, 'Test Spell');
    expect(zone(t, 'hand', 0)).toEqual(['Junk']);
    t.activate(0, 'Spade', 0, aimAt(['Far']));
    expect(t.sc.find('Far').zone).toBe('graveyard');
    expect(understood('Target player returns each commander they control from the battlefield to the command zone.')).toBe(true);
  });
  it('left behind for another player, until their upkeep comes (CR 603.7c)', () => {
    const t = playedWhole({ libraries: [deck(), deck()], battlefield: [[being('Reaver', '6/5', "At the beginning of your end step, sacrifice each other creature you control.\nSacrifice Reaver: Choose target opponent. Return Reaver to the battlefield under that player's control at the beginning of their next upkeep."), being('Bear A')], []] });
    t.activate(0, 'Reaver', 1, aimAt([1 as Seat]));
    expect(t.sc.find('Reaver').zone).toBe('graveyard');
    t.d.run((s) => s.turn.active === 1 && s.turn.step === 'main1');
    expect([t.sc.find('Reaver').zone, t.sc.find('Reaver').controller, t.sc.find('Bear A').zone]).toEqual(['battlefield', 1, 'battlefield']);
  });
});

describe('what was done this way, and the next of a kind', () => {
  it('everything destroyed comes back, under one control (CR 608.2c, 700.4)', () => {
    const t = playedWhole({ hands: [[spell('Destroy up to three target creatures. Return each card put into a graveyard this way to the battlefield under your control.')], []], battlefield: [[], [being('Foe A'), being('Foe B'), being('Rock', '1/1', 'Indestructible')]] });
    t.cast(0, 'Test Spell', aimAt(['Foe A', 'Foe B', 'Rock']));
    expect(['Foe A', 'Foe B', 'Rock'].map((n) => t.sc.find(n).controller)).toEqual([0, 0, 1]);
  });
  it('the next spell of a kind costs nothing, the one after it does (CR 118.9)', () => {
    const t = playedWhole({ pools: ['GG', ''], hands: [[spell('The next red or green creature spell you cast this turn can be cast without paying its mana cost.'), being('Big A', '5/5', '', 'Creature — Bear', '{6}{G}'), being('Big B', '5/5', '', 'Creature — Bear', '{6}{G}')], []] });
    t.cast(0, 'Test Spell');
    t.cast(0, 'Big A');
    expect(t.sc.find('Big A').zone).toBe('battlefield');
    expect(() => t.cast(0, 'Big B')).toThrow();
  });
  it('flash for what comes from the top of the library alone', () => {
    const t = playedWhole({ hands: [[being('In Hand', '2/2', '', 'Creature — Bear', '{0}')], []], libraries: [[being('On Top', '2/2', '', 'Creature — Bear', '{0}'), ...deck()], deck()],
      battlefield: [[thing('Lens', 'You may look at the top card of your library any time.\nYou may cast Bear spells from the top of your library. If you cast a spell this way, you may cast it as though it had flash.'), thing('Bell', '{0}: You gain 1 life.')], []] });
    t.d.act(0, { t: 'activate', obj: t.sc.id('Bell'), ability: 0 });
    expect(t.d.refuse(0, { t: 'cast', obj: t.sc.id('In Hand'), face: 'front' })).not.toBe('');
    t.cast(0, 'On Top');
    expect(t.sc.find('On Top').zone).toBe('battlefield');
  });
  it('a card looked for goes onto the battlefield if it is of a kind, or else into the hand (CR 701.23)', () => {
    const text = "Search your library for a card. If it's an artifact card, you may put it onto the battlefield. Otherwise, put that card into your hand. Then shuffle.";
    const look = (name: string) => { const t = playedWhole({ hands: [[spell(text)], []], libraries: [[thing('Cog', ''), ...deck()], deck(9, 'Foe ')] }); t.cast(0, 'Test Spell', both(pick(name), say(true))); return t.sc.find(name).zone; };
    expect([look('Cog'), look('Card 3')]).toEqual(['battlefield', 'hand']);
  });
  it('a row of a results table has a name of its own (CR 706.3a)', () => {
    expect(understood('{T}: Roll a d20.\n1 | Trapped! \u2014 You lose 3 life.\n2\u201420 | Draw two cards.', false)).toBe(true);
  });
  it('the creature type of two words (CR 205.3m)', () => {
    const t = playedWhole({ battlefield: [[being('Old One', '1/1', '', 'Legendary Creature — Time Lord Doctor'), thing('Banner', 'Time Lords you control get +1/+1.')], []] });
    expect(size(t, 'Old One')).toEqual([2, 2]);
    expect(understood('Put all commanders you own from the command zone and from your graveyard into your hand.')).toBe(true);
  });
  it('attacks as though it had haste, which it does not have (CR 302.6, 609.4)', () => {
    const t = playedWhole({ hands: [[being('New', '2/2', '', 'Creature — Bear', '{0}')], []], battlefield: [[thing('Horn', 'All creatures can attack your opponents and planeswalkers your opponents control as though those creatures had haste.')], []] });
    t.cast(0, 'New');
    fight(t, [['New', 1 as Seat]]);
    expect(t.sc.state.players[1]!.life).toBe(38);
    const other = playedWhole({ hands: [[being('New', '2/2', '', 'Creature — Bear', '{0}')], []], battlefield: [[], [thing('Horn', 'All creatures can attack your opponents and planeswalkers your opponents control as though those creatures had haste.')]] });
    other.cast(0, 'New');
    try { fight(other, [['New', 1 as Seat]]); } catch { /* It may not be declared, or is not asked about. */ }
    expect(other.sc.state.players[1]!.life).toBe(40);
  });
  it('abilities that are neither mana nor loyalty abilities cannot be activated (CR 605.1, 606.1)', () => {
    const t = playedWhole({ hands: [[], []], battlefield: [[thing('Gag', "Your opponents can't activate abilities that aren't mana abilities or loyalty abilities.")], [thing('Bell', '{0}: You gain 1 life.')]] });
    t.d.act(0, { t: 'pass' });
    expect(t.d.refuse(1, { t: 'activate', obj: t.sc.id('Bell'), ability: 0 })).toContain("can't activate");
  });
  it('one Aura sentence makes the creature something else, the next leaves it one ability (CR 613.1f)', () => {
    const t = playedWhole({ hands: [[thing('Desk', 'Enchant creature\nEnchanted creature is a Citizen with base power and toughness 1/1. It has defender and loses all other abilities.', 'Enchantment — Aura')], []], battlefield: [[], [being('Foe', '4/4', 'Flying')]] });
    t.cast(0, 'Desk', pick('Foe'));
    expect(size(t, 'Foe')).toEqual([1, 1]);
    const d = chars(t.sc.state, t.sc.lib, t.sc.id('Foe'));
    expect([d.subtypes, d.keywords.length]).toEqual([['Citizen'], 1]);
  });
  it('destroys by the energy paid; asks for either kind of creature', () => {
    const t = playedWhole({ hands: [[spell('You get {E}{E}{E}, then you may pay any amount of {E}. Destroy each creature with mana value less than or equal to the amount of {E} paid this way.')], []], battlefield: [[], [being('Foe A', '1/1', '', 'Creature — Bear', '{1}{G}'), being('Foe B', '1/1', '', 'Creature — Bear', '{4}{G}')]] });
    t.cast(0, 'Test Spell', (p) => (p.body.k === 'chooseNumber' ? { k: 'chooseNumber', n: 2 } : p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined));
    expect([t.sc.find('Foe A').zone, t.sc.find('Foe B').zone]).toEqual(['graveyard', 'battlefield']);
    expect(understood("Target creature gets +2/+2 until end of turn. If it's an enchanted creature or enchantment creature, it also gains hexproof and indestructible until end of turn.")).toBe(true);
  });
});
