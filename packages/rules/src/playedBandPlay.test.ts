// Wordings of cards played now and then, each read from invented text and played once.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import type { Seat } from './state.js';
import { compileText } from './text/compile.js';
import { explainAbility } from './text/explain.js';
import { aimAt, blockChoices, both, countersOf, fight, playedWhole, read, readCard, say, written, type PlayTable } from './testing/play.js';
import { placed } from './testing/scenario.js';

const of = (t: PlayTable, name: string) => chars(t.sc.state, t.sc.lib, t.sc.id(name));
const size = (t: PlayTable, name: string) => { const d = of(t, name); return [d.power, d.toughness]; };
const being = (name: string, pt = '2/2', text = '', type = 'Creature — Bear', cost = '{1}{G}') => readCard(name, type, cost, text, pt);
const spell = (text: string, cost = '{1}{G}', name = 'Test Spell', type = 'Sorcery') => readCard(name, type, cost, text);
const thing = (name: string, text: string, type = 'Artifact', cost = '{2}') => readCard(name, type, cost, text);
const land = (name: string, sub = 'Forest') => readCard(name, 'Basic Land — ' + sub, '', '');
const sage = (text: string) => placed(read(written('Sage', 'Legendary Planeswalker — Sage', '{2}{U}', text, { loyalty: '3' })), { counters: { loyalty: 3 } });
const zone = (t: PlayTable, z: 'graveyard' | 'hand' | 'library' | 'exile', seat = 0) => t.names((z === 'exile' ? t.sc.state.zones.exile : t.sc.state.zones[z][seat]) ?? []);
const deck = (n = 9, name = 'Card ') => Array.from({ length: n }, (_x, i) => being(name + i));
const understood = (text: string, isSpell = true) => compileText(text, { isSpell }).every((a) => a.conf === 'understood');
const explained = (text: string, isSpell = true) => compileText(text, { isSpell }).map((a) => explainAbility(a)).join(' ');
const energy = (t: PlayTable, seat = 0) => t.sc.state.players[seat]!.counters.energy ?? 0;

describe('energy, mana and owners', () => {
  it('more energy is got, and what was paid this turn is counted (CR 107.14, 614.1a)', () => {
    const t = playedWhole({ battlefield: [[thing('Mill', 'If you would get one or more {E}, you get that many plus one {E} instead.\n{T}: Draw a card. Activate only if you\'ve paid or lost four or more {E} this turn.'),
      thing('Cell', '{0}: You get {E}{E}.'), thing('Spark', 'Pay {E}{E}: You gain 1 life.'), thing('Hulk', 'This spell costs {1} less to cast for each {E} you\'ve paid or lost this turn.\n{0}: You gain X life, where X is the amount of {E} you have.')], []], libraries: [deck(), deck()] });
    t.activate(0, 'Cell', 0); t.activate(0, 'Cell', 0);
    expect(energy(t)).toBe(6);
    t.activate(0, 'Spark', 0);
    expect(t.d.refuse(0, { t: 'activate', obj: t.sc.id('Mill'), ability: 1 })).not.toBe('');
    t.activate(0, 'Spark', 0);
    t.activate(0, 'Mill', 1);
    expect([energy(t), zone(t, 'hand').length]).toEqual([2, 1]);
  });
  it("the card's owner draws and puts a land, whoever has it (CR 108.3)", () => {
    const text = "{2}, {T}: Draw a card, then you may put a land card from your hand onto the battlefield. This artifact's owner draws a card, then that player may put a land card from their hand onto the battlefield.";
    const t = playedWhole({ hands: [[land('Wood A')], [land('Wood B')]], libraries: [deck(3), deck(3, 'Foe ')], battlefield: [[thing('Charm', text)], [thing('Lure', '{0}: Gain control of target artifact.')]] });
    t.d.act(0, { t: 'pass' });
    t.activate(1, 'Lure', 0, aimAt(['Charm']));
    t.d.act(0, { t: 'pass' });
    t.activate(1, 'Charm', 0, both(say(true), (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.slice(0, 1) } : undefined)));
    expect([t.sc.find('Wood A').controller, t.sc.find('Wood B').controller, zone(t, 'hand', 0).length, zone(t, 'hand', 1).length]).toEqual([0, 1, 1, 1]);
  });
  it('mana that would be lost turns black (CR 106.4, 614.1a)', () => {
    expect(explained('If you would lose unspent mana, that mana becomes black instead.', false)).toBe('If you would lose unspent mana, that mana becomes black instead.');
    expect(understood('If you would lose unspent mana, that mana becomes colorless instead.', false)).toBe(true);
    const t = playedWhole({ pools: ['GG', ''], battlefield: [[thing('Root', 'If you would lose unspent mana, that mana becomes black instead.')], []] });
    fight(t, []);
    expect(t.sc.state.players[0]!.pool.map((u) => u.type)).toEqual(['B', 'B']);
  });
});

describe('protection that leaves some things on (CR 702.16c)', () => {
  const on = (tail: string) => {
    const t = playedWhole({ hands: [[thing('Veil', 'Enchant creature\nEnchanted creature gets +2/+2 and has protection from white. ' + tail, 'Enchantment — Aura', '{W}')], []],
      battlefield: [[being('Ox'), readCard('Blade', 'Artifact — Equipment', '{W}', 'Equipped creature gets +1/+0.\nEquip {0}')], []] });
    t.activate(0, 'Blade', of(t, 'Blade').abilities.findIndex((a) => a.ir.kind === 'activated'), aimAt(['Ox']));
    t.cast(0, 'Veil', aimAt(['Ox']));
    return t;
  };
  it('Auras stay, or those and Equipment of yours', () => {
    expect(on("This effect doesn't remove Auras.").sc.find('Veil').zone).toBe('battlefield');
    const t = on("This effect doesn't remove Auras and Equipment you control that are already attached to it.");
    expect([t.sc.find('Veil').zone, size(t, 'Ox')]).toEqual(['battlefield', [5, 4]]);
    expect(understood("Enchant creature\nEnchanted creature has protection from white. This effect doesn't remove Equipment.", false)).toBe(false);
  });
});

it('turned face down as something, until it is turned up (CR 708.2a)', () => {
  const t = playedWhole({ hands: [[spell("Turn target creature face down. It's a 2/2 Cyberman artifact creature."), spell('Turn target face-down creature face up.', '{G}', 'Test Up')], []], battlefield: [[], [being('Foe', '5/5', 'Flying')]] });
  const id = t.sc.id('Foe');
  t.cast(0, 'Test Spell', aimAt(['Foe']));
  const d = chars(t.sc.state, t.sc.lib, id);
  expect([d.types, d.subtypes, d.power, d.keywords]).toEqual([['artifact', 'creature'], ['Cyberman'], 2, []]);
  t.cast(0, 'Test Up', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: id }]] } : undefined));
  const up = chars(t.sc.state, t.sc.lib, id);
  expect([up.types, up.power]).toEqual([['creature'], 5]);
});

it('an emblem with an activated ability (CR 114.4, 602.2)', () => {
  const t = playedWhole({ hands: [[spell('You get an emblem with "{1}{B}, Sacrifice a creature: You gain X life and draw X cards, where X is the sacrificed creature\'s power."'), spell('You get an emblem with "Tap an untapped artifact you control: This emblem deals 1 damage to any target."', '{R}', 'Test Two')], []], libraries: [deck(), deck()], battlefield: [[being('Ox', '3/3'), thing('Rock', '')], []] });
  t.cast(0, 'Test Spell');
  t.cast(0, 'Test Two');
  const [a, b] = t.sc.state.zones.command.filter((id) => t.sc.state.objects[id]?.kind === 'emblem');
  t.d.act(0, { t: 'activate', obj: a!, ability: 0 });
  t.settle();
  expect([t.life(0), zone(t, 'hand').length, t.sc.find('Ox').zone]).toEqual([43, 3, 'graveyard']);
  t.d.act(0, { t: 'activate', obj: b!, ability: 0 });
  t.settle(aimAt([1 as Seat]));
  expect([t.life(1), t.sc.find('Rock').status.tapped]).toEqual([39, true]);
  expect(understood('You get an emblem with "{T}: Draw a card."')).toBe(false);
});

describe('spells and abilities on the stack', () => {
  it('several spells copied, each with targets of its own (CR 707.10c)', () => {
    const t = playedWhole({ hands: [[spell('Copy any number of target instant and/or sorcery spells. You may choose new targets for the copies.', '{U}', 'Echo', 'Instant'), spell('You gain 3 life.', '{W}', 'Balm', 'Instant'), spell('Target player draws a card.', '{U}', 'Look', 'Instant')], []], libraries: [deck(), deck()] });
    const a = t.put(0, 'Balm'); const b = t.put(0, 'Look', aimAt([0 as Seat]));
    t.cast(0, 'Echo', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [t.sc.state.casting ? [{ obj: a }, { obj: b }] : [{ player: 1 }]] } : undefined));
    expect([t.life(0), zone(t, 'hand', 0).length, zone(t, 'hand', 1).length]).toEqual([46, 1, 1]);
  });
  it('a loyalty ability countered, and no other ability; twice {X} to pay (CR 606.1, 107.3)', () => {
    expect(explained('Counter target spell unless its controller pays twice {X}.')).toBe('Counter target spell unless its controller pays {X}{X}.');
    const t = playedWhole({ hands: [[], [spell('Counter target loyalty ability of a planeswalker.', '{U}', 'Hush', 'Instant')]], libraries: [deck(), deck()], battlefield: [[sage('[+1]: Draw a card.'), thing('Rod', '{0}: You gain 1 life.')], []] });
    t.d.act(0, { t: 'activate', obj: t.sc.id('Rod'), ability: 0 });
    t.d.act(0, { t: 'pass' });
    expect(t.d.refuse(1, { t: 'cast', obj: t.sc.id('Hush'), face: 'front' })).not.toBe('');
    t.settle();
    t.d.act(0, { t: 'activate', obj: t.sc.id('Sage'), ability: 0 });
    t.d.act(0, { t: 'pass' });
    t.cast(1, 'Hush', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: t.sc.state.zones.stack.find((x) => t.names([x])[0] === '(ability)')! }]] } : undefined));
    expect(zone(t, 'hand')).toEqual([]);
  });
});

describe('who may attack and block', () => {
  it('a player who cast a spell cannot attack, and one who attacked cannot cast (CR 101.2)', () => {
    const arbiter = being('Arbiter', '5/6', "Each opponent who cast a spell this turn can't attack with creatures.\nEach opponent who attacked with a creature this turn can't cast spells.");
    const table = () => playedWhole({ hands: [[spell('You gain 1 life.', '{W}', 'Balm', 'Instant')], []], battlefield: [[being('Ox')], [arbiter]] });
    const t = table();
    fight(t, [['Ox', 1]]);
    expect([t.life(1), t.d.refuse(0, { t: 'cast', obj: t.sc.id('Balm'), face: 'front' })]).toEqual([38, "Arbiter says you can't cast that now."]);
    const other = table();
    other.cast(0, 'Balm');
    fight(other, []);
    const couldAttack = (x: PlayTable) => x.asked.some((p) => p.body.k === 'attackers' && p.body.options.length > 0);
    expect([couldAttack(t), couldAttack(other), other.sc.state.turn.step]).toEqual([true, false, 'main2']);
  });
  it('blocked by all of them or none (CR 509.1b)', () => {
    const table = () => playedWhole({ battlefield: [[being('Whale', '8/8', "Hexproof\nThis creature can't be blocked unless all creatures defending player controls block it.")], [being('A'), being('B')]] });
    const t = table();
    fight(t, [['Whale', 1]], [['A', 'Whale'], ['B', 'Whale']]);
    expect([t.life(1), zone(t, 'graveyard', 1).length]).toEqual([40, 2]);
    expect(() => fight(table(), [['Whale', 1]], [['A', 'Whale']])).toThrow();
  });
  it('a cost to attack planeswalkers alone (CR 508.1g)', () => {
    const moat = thing('Moat', "Creatures can't attack planeswalkers you control unless their controller pays {1} for each creature they control that's attacking a planeswalker you control.", 'Enchantment');
    const t = playedWhole({ battlefield: [[being('Ox')], [moat, sage('[+1]: Draw a card.')]] });
    t.d.run((s) => s.pending?.prompts[0]?.body.k === 'attackers');
    const b = t.sc.state.pending?.prompts[0]?.body;
    expect(b?.k === 'attackers' && b.options[0]?.targets.map((to, i) => ['player' in to, (b.options[0]?.costs?.[i] ?? null) !== null])).toEqual([[true, false], [false, true]]);
  });
});

it('single wordings: no loyalty, an exile counter, two piles, size of a spell, what was damaged, counters on players', () => {
  const t = playedWhole({ players: 2, libraries: [deck(), deck()], hands: [[spell('Reveal the top three cards of your library. An opponent separates those cards into two piles. Put one pile into your hand and the other on the bottom of your library in any order.', '{U}', 'Sort'), spell('Destroy target creature.', '{B}', 'Doom'),
    spell('Test Jab deals 1 damage to any target that was dealt damage this turn.', '{R}', 'Test Jab'), being('Wall', '0/4', '', 'Creature — Wall', '{1}{G}')], []],
    battlefield: [[thing('Keep', 'Planeswalkers you control aren\'t put into their owners\' graveyards for having 0 loyalty.\nIf a creature an opponent controls would die, exile it instead and put a hit counter on it.\nEach creature spell you cast with toughness greater than its power costs {1} less to cast.', 'Enchantment'),
      sage('[−3]: Draw a card.'), thing('Spark', '{0}: This artifact deals 1 damage to target player.')], [being('Foe')]] });
  t.activate(0, 'Sage', 0);
  expect(t.sc.find('Sage').zone).toBe('battlefield');
  t.cast(0, 'Doom', aimAt(['Foe']));
  expect([t.sc.find('Foe').zone, countersOf(t, 'Foe', 'hit')]).toEqual(['exile', 1]);
  const before = zone(t, 'library').length + zone(t, 'hand').length;
  t.cast(0, 'Sort');
  expect(zone(t, 'library').length + zone(t, 'hand').length).toBe(before - 1);
  expect(t.d.refuse(0, { t: 'cast', obj: t.sc.id('Test Jab'), face: 'front' })).not.toBe('');
  t.activate(0, 'Spark', 0, aimAt([1 as Seat]));
  t.cast(0, 'Test Jab', aimAt([1 as Seat]));
  expect(t.life(1)).toBe(38);
  const mana = t.sc.state.players[0]!.pool.length;
  t.cast(0, 'Wall');
  expect(mana - t.sc.state.players[0]!.pool.length).toBe(1);
  for (const text of ['Create X 2/2 black Zombie creature tokens, where X is the total number of rad counters among players.', 'Choose target artifact creature you control. For each creature chosen this way, create a token that\'s a copy of it.',
    'Target opponent sacrifices a creature or planeswalker they control with the greatest mana value among creatures and planeswalkers they control.', 'Add {W}{W}, {U}{U}, and {G}{G}.', 'Destroy target creature. You gain 1 life.']) expect([text, understood(text)]).toEqual([text, true]);
});

describe('said of what happened this turn', () => {
  it('creatures you put counters on, a copy that was not cast, those who attacked you', () => {
    const t = playedWhole({ players: 2, hands: [[spell('You gain 3 life.', '{W}', 'Balm', 'Instant'), spell('Copy target instant spell.', '{U}', 'Echo', 'Instant')], []], battlefield: [[being('Kid', '1/1', "Each creature you control that you've put one or more +1/+1 counters on this turn has hexproof."), being('Ox'), being('Elk'), thing('Rod', '{0}: Put a +1/+1 counter on target creature.'),
      being('Twin', '1/1', "{0}: Copy target spell you control that wasn't cast. You may choose new targets for the copy.")], []] });
    t.activate(0, 'Rod', 0, aimAt(['Ox']));
    expect([of(t, 'Ox').keywords, of(t, 'Elk').keywords]).toEqual([['hexproof'], []]);
    const first = t.put(0, 'Balm');
    expect(t.d.refuse(0, { t: 'activate', obj: t.sc.id('Twin'), ability: 0 })).not.toBe('');
    t.put(0, 'Echo', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: first }]] } : undefined));
    t.d.act(0, { t: 'pass' }); t.d.act(1, { t: 'pass' });
    const copy = t.sc.state.zones.stack.find((id) => id !== first)!;
    t.activate(0, 'Twin', 0, (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: copy }]] } : undefined));
    expect(t.life(0)).toBe(49);
  });
  it('an attack on you or a planeswalker of yours stops the casting, one on another player does not', () => {
    const glyph = being('Glyph', '5/3', "Each opponent who attacked you or a planeswalker you control this turn can't cast spells.");
    const after = (at: Seat | 'Sage') => {
      const t = playedWhole({ players: 3, hands: [[spell('You gain 1 life.', '{W}', 'Balm', 'Instant')], [], []], battlefield: [[being('Ox')], [glyph, sage('[+1]: Draw a card.')], []] });
      t.d.run((s) => s.pending?.prompts[0]?.body.k === 'attackers');
      const p = t.sc.state.pending!.prompts[0]!;
      t.d.act(0, { t: 'answer', prompt: p.id, answer: { k: 'attackers', attacks: [{ id: t.sc.id('Ox'), target: at === 'Sage' ? { obj: t.sc.id('Sage') } : { player: at } }] } });
      t.sc.state.players[0]!.pool = playedWhole().sc.state.players[0]!.pool;
      try { t.put(0, 'Balm'); return true; } catch { return false; }
    };
    expect([after(1), after('Sage'), after(2)]).toEqual([false, false, true]);
  });
  it('creatures attacking the enchanted player (CR 303.4m)', () => {
    const t = playedWhole({ players: 3, hands: [[thing('Curse', 'Enchant player\nCreatures attacking enchanted player have trample.', 'Enchantment — Aura Curse', '{R}')], [], []], battlefield: [[being('Ox', '4/4'), being('Elk', '4/4')], [being('A', '1/1')], [being('B', '1/1')]] });
    t.cast(0, 'Curse', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ player: 1 }]] } : undefined));
    fight(t, [['Ox', 1], ['Elk', 2]], [['A', 'Ox'], ['B', 'Elk']]);
    expect([t.life(1), t.life(2)]).toEqual([37, 40]);
  });
});

it('a convoked creature enters with counters for those that helped (CR 702.51c)', () => {
  const t = playedWhole({ pools: ['G', ''], hands: [[being('Elder', '6/6', 'Convoke\nThis creature enters with two +1/+1 counters on it for each creature that convoked it.', 'Creature — Dinosaur', '{2}{G}')], []], battlefield: [[being('A'), being('B')], []] });
  t.cast(0, 'Elder');
  expect(countersOf(t, 'Elder')).toBe(4);
});

it('a token with a list of abilities, its name and more said after it (CR 111.4)', () => {
  const t = playedWhole({ hands: [[spell('Create a colorless Equipment artifact token named Star Blade. It has indestructible, "Equipped creature gets +5/+5 and has double strike," and equip {0}.')], []], battlefield: [[being('Ox')], []] });
  t.cast(0, 'Test Spell');
  t.activate(0, 'Star Blade', of(t, 'Star Blade').abilities.findIndex((a) => a.ir.kind === 'activated'), aimAt(['Ox']));
  expect([size(t, 'Ox'), of(t, 'Ox').keywords, of(t, 'Star Blade').keywords]).toEqual([[7, 7], ['doubleStrike'], ['indestructible', 'equip']]);
});

it('votes for each of which something is given up, and single wordings of the band', () => {
  const t = playedWhole({ hands: [[spell("Council's dilemma — Starting with you, each player votes for death or taxes. Each opponent sacrifices a creature of their choice for each death vote and discards a card for each taxes vote.")], [being('P'), being('Q')]], battlefield: [[], [being('A'), being('B'), being('C')]] });
  t.cast(0, 'Test Spell', (p, x) => (p.body.k === 'modes' ? { k: 'modes', modes: [0] } : p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.slice(0, p.body.min) } : x ? undefined : undefined));
  expect([zone(t, 'graveyard', 1).length]).toEqual([2]);
  for (const text of ['Draw X cards, then you get half X rad counters, rounded up.', "Exile target creature or enchantment. If it wasn't an Aura, create a token that's a copy of it.", 'Draw three cards, then put two cards from your hand both on top of your library or both on the bottom of your library.',
    'You may choose a creature. Test Spell deals 3 damage to each creature not chosen this way.', 'Choose target creature. Roll two six-sided dice. For each even result, put two -1/-1 counters on that creature. For each odd result, draw a card.',
    "Test Spell deals X damage to each opponent, where X is 1 plus the number of spells you've cast from anywhere other than your hand this turn."]) expect([text, compileText(text.replaceAll('Test Spell', '~'), { isSpell: true, hasX: true } as never).every((a) => a.conf === 'understood')]).toEqual([text, true]);
});
