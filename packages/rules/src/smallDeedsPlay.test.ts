// Small instructions of spells and abilities, played through the engine: the next spell of the turn (CR 611.2), life for what a
// shield prevents (CR 615.5), life totals set or doubled (CR 119.5, 701.10d), a color chosen first (CR 608.2d), X for a
// power or toughness (CR 107.3a), emblems for others (CR 114.2), the top or bottom of a library, and more.
import { describe, expect, it } from 'vitest';
import { isAutomatic } from './effects/automatic.js';
import { readManaAbility } from './mana.js';
import { playTable, readCard, written, aimAt, type PlayTable } from './testing/play.js';
import { chars } from './characteristics.js';
import { basic, placed } from './testing/scenario.js';

type Read = { extra: Parameters<typeof isAutomatic>[0][] };
const reads = (type: string, text: string): boolean => (written('Test Words', type, '{1}', text) as Read).extra.every(isAutomatic);
const deck = (n = 6) => Array.from({ length: n }, () => basic('Forest'));
const creature = (name: string, pt: string, cost = '{1}{G}') => readCard(name, 'Creature \u{2014} Bear', cost, '', pt);
const spell = (text: string, name = 'Test Spell', type = 'Sorcery', cost = '{0}') => readCard(name, type, cost, text);
const altar = (text: string, over = {}) => placed(readCard('Test Altar', 'Artifact', '{2}', text), over);
const zone = (t: PlayTable, name: string) => t.sc.find(name).zone;
const hand = (t: PlayTable, seat = 0): number => t.sc.state.zones.hand[seat]!.length;

describe('the next spell you cast this turn', () => {
  const counter = (name: string) => spell('Counter target spell.', name, 'Instant');
  it("can't be countered, and the one after can", () => {
    const t = playTable({ hands: [[spell('You gain 1 life.', 'Test One', 'Instant'), spell('You gain 10 life.', 'Test Two', 'Instant')], [counter('Test No'), counter('Test Nay')]],
      battlefield: [[altar("{0}: The next spell you cast this turn can't be countered.")], []], libraries: [deck(), deck()] });
    t.activate(0, 'Test Altar', 0);
    for (const [mine, no] of [['Test One', 'Test No'], ['Test Two', 'Test Nay']] as const) {
      t.d.act(0, { t: 'cast', obj: t.sc.id(mine), face: 'front' });
      t.d.act(0, { t: 'pass' });
      t.cast(1, no, aimAt([mine]));
    }
    expect(t.life(0)).toBe(41);
  });
  it('has convoke or improvise, may be cast at another time, or costs less; only a spell of the kind said', () => {
    const big = () => creature('Test Ox', '4/4', '{2}');
    const t = playTable({ pools: [''], hands: [[big()], []], battlefield: [[altar('{0}: The next spell you cast this turn has improvise.'), placed(readCard('Test Gear', 'Artifact', '{1}', ''), {}), placed(readCard('Test Cog', 'Artifact', '{1}', ''), {})], []], libraries: [deck(), deck()] });
    t.activate(0, 'Test Altar', 0);
    t.cast(0, 'Test Ox');
    expect(zone(t, 'Test Ox')).toBe('battlefield');
    const less = playTable({ pools: ['G'], hands: [[big()], []], battlefield: [[altar('{0}: The next spell you cast this turn has affinity for artifacts.'), placed(readCard('Test Gear', 'Artifact', '{1}', ''), {})], []], libraries: [deck(), deck()] });
    less.activate(0, 'Test Altar', 0);
    less.cast(0, 'Test Ox');
    expect(zone(less, 'Test Ox')).toBe('battlefield');
    expect(reads('Sorcery', 'The next sorcery spell you cast this turn can be cast as though it had flash.')).toBe(true);
    expect(reads('Sorcery', 'The next spells you cast this turn have convoke.')).toBe(false);
    expect(reads('Sorcery', 'The next spell you cast this turn has cycling {2}.')).toBe(false);
  });
});

describe('life', () => {
  it('for the damage a shield prevents: all of it, or as much as it was made for', () => {
    const bolt = readCard('Test Bolt', 'Instant', '{0}', '~ deals 3 damage to each player.');
    for (const [text, life] of [['Prevent all damage that would be dealt to you this turn. You gain life equal to the damage prevented this way.', 43], ['Prevent the next 2 damage that would be dealt to you this turn. You gain life equal to the damage prevented this way.', 41],
      ['The next time a source of your choice would deal damage to you this turn, prevent that damage. You gain life equal to the damage prevented this way.', 43], ['Prevent all damage that would be dealt to you this turn.', 40]] as const) {
      const t = playTable({ hands: [[spell(text, 'Test Spell', 'Instant'), bolt], []], libraries: [deck(), deck()] });
      t.d.act(0, { t: 'cast', obj: t.sc.id('Test Bolt'), face: 'front' });
      t.cast(0, 'Test Spell', (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: [p.body.from.find((id) => t.names([id])[0] === 'Test Bolt')!] } : undefined));
      expect([text, t.life(0), t.life(1)]).toStrictEqual([text, life, 37]);
    }
  });
  it('set to a number, doubled, or half of it lost', () => {
    const go = (text: string, who: number) => {
      const t = playTable({ hands: [[spell(text)], []], libraries: [deck(), deck()] });
      t.cast(0, 'Test Spell', aimAt([1]));
      return t.life(who);
    };
    expect(go("Target player's life total becomes 10.", 1)).toBe(10);
    expect(go('Your life total becomes 50.', 0)).toBe(50);
    expect([go("Each player's life total becomes 7.", 0), go("Each player's life total becomes 7.", 1)]).toStrictEqual([7, 7]);
    expect(go("Double target player's life total.", 1)).toBe(80);
    expect(go('Double your life total.', 0)).toBe(80);
    expect(go('Target opponent loses half their life, rounded up.', 1)).toBe(20);
  });
});

describe('a color chosen first', () => {
  const goblin = (name: string, cost: string) => placed(readCard(name, 'Creature \u{2014} Bear', cost, '', '2/2'), {});
  const red = (p: { body: { k: string } }) => (p.body.k === 'chooseColor' ? { k: 'chooseColor' as const, color: 'R' as const } : undefined);
  it('is the color of what is destroyed, and of what is protected from', () => {
    const t = playTable({ hands: [[spell('Choose a color. Destroy all creatures of that color.')], []], battlefield: [[goblin('Red Bear', '{R}')], [goblin('Green Bear', '{G}')]], libraries: [deck(), deck()] });
    t.cast(0, 'Test Spell', red);
    expect([zone(t, 'Red Bear'), zone(t, 'Green Bear')]).toStrictEqual(['graveyard', 'battlefield']);
    const p = playTable({ hands: [[spell('Choose a color. Creatures you control gain protection from the chosen color until end of turn.'), spell('~ deals 5 damage to each creature.', 'Test Fire', 'Sorcery', '{R}')], []], pools: ['R'],
      battlefield: [[goblin('Green Bear', '{G}')], [goblin('Red Bear', '{R}')]], libraries: [deck(), deck()] });
    p.cast(0, 'Test Spell', red);
    p.cast(0, 'Test Fire');
    expect([zone(p, 'Green Bear'), zone(p, 'Red Bear')]).toStrictEqual(['battlefield', 'graveyard']);
  });
  it('is not known yet as targets are chosen; an ability of a permanent writes it into what it says next', () => {
    expect(reads('Sorcery', 'Choose a color. Destroy target creature of the chosen color.')).toBe(false);
    expect(reads('Artifact', '{T}: Choose a color. Destroy all creatures of the chosen color.')).toBe(true);
    expect(reads('Artifact', '{T}: Choose a color. Destroy target creature of the chosen color.')).toBe(false);
    expect(reads('Artifact', '{T}: Choose a color. Add one mana of that color.')).toBe(true);
  });
});

describe('power or toughness X or less', () => {
  it('of what may be a target, and of what is destroyed', () => {
    const board = () => [[altar('{X}, {T}: Destroy target creature with power X or less.')], [placed(creature('Test Cub', '1/3'), {}), placed(creature('Test Ox', '4/1'), {})]] as never;
    const t = playTable({ pools: ['GG'], battlefield: board(), libraries: [deck(), deck()] });
    t.activate(0, 'Test Altar', 0, (p, x) => (p.body.k === 'x' ? { k: 'x', x: 1 } : aimAt(['Test Cub'])(p, x)));
    expect([zone(t, 'Test Cub'), zone(t, 'Test Ox')]).toStrictEqual(['graveyard', 'battlefield']);
    const all = playTable({ pools: ['G'], hands: [[spell('Destroy all creatures with toughness X or less.', 'Test Spell', 'Sorcery', '{X}')], []], battlefield: board(), libraries: [deck(), deck()] });
    all.cast(0, 'Test Spell', (p) => (p.body.k === 'x' ? { k: 'x', x: 1 } : undefined));
    expect([zone(all, 'Test Cub'), zone(all, 'Test Ox')]).toStrictEqual(['battlefield', 'graveyard']);
  });
  it('needs an X', () => {
    expect(reads('Artifact', '{T}: Destroy target creature with power X or less.')).toBe(false);
    expect(reads('Creature', 'At the beginning of your upkeep, destroy target creature with toughness X or less.')).toBe(false);
  });
});

describe('emblems', () => {
  it('for each opponent, whose words then speak of them', () => {
    const t = playTable({ hands: [[spell('Each opponent gets an emblem with "At the beginning of your upkeep, this emblem deals 3 damage to you."')], []], libraries: [deck(), deck()] });
    t.cast(0, 'Test Spell');
    t.d.passAll((state) => state.turn.active === 1 && state.zones.stack.length > 0);
    t.settle();
    expect([t.life(0), t.life(1)]).toStrictEqual([40, 37]);
  });
  it('that speaks of the player its event is about', () => {
    expect(reads('Planeswalker', '[\u{2212}7]: You get an emblem with "Whenever a creature you control deals combat damage to a player, that player loses the game."')).toBe(true);
    expect(reads('Planeswalker', '[\u{2212}7]: Creatures you control get an emblem with "You have no maximum hand size."')).toBe(false);
  });
});

describe('cards', () => {
  const inYard = () => playTable({ hands: [[spell('Target player exiles a card from their graveyard.'), spell('Target player shuffles their graveyard into their library.', 'Test Tide'), spell('Any number of target players each draw two cards.', 'Test Rain')], []], graveyards: [[], [creature('A Bear', '2/2'), creature('B Bear', '2/2')]], libraries: [deck(), deck()] });
  it('exiled from, and shuffled out of, the graveyard of the player who is the target', () => {
    const t = inYard();
    t.cast(0, 'Test Spell', (p, x) => aimAt([1])(p, x) ?? (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: [t.sc.id('A Bear')] } : undefined));
    expect([zone(t, 'A Bear'), zone(t, 'B Bear')]).toStrictEqual(['exile', 'graveyard']);
    t.cast(0, 'Test Tide', aimAt([1]));
    expect(t.sc.state.zones.library[1]).toHaveLength(7);
    t.cast(0, 'Test Rain', aimAt([0, 1]));
    expect([hand(t), hand(t, 1)]).toStrictEqual([2, 2]);
  });
  it('on the top or bottom: its owner chooses, or you do', () => {
    for (const [text, seat] of [["Target creature's owner puts it on their choice of the top or bottom of their library.", 1], ["Put target creature on your choice of the top or bottom of its owner's library.", 0]] as const) {
      const t = playTable({ hands: [[spell(text)], []], battlefield: [[], [placed(creature('Test Ox', '4/4'), {})]], libraries: [deck(), deck()] });
      let asked = -1;
      t.cast(0, 'Test Spell', (p, x) => { if (p.body.k !== 'modes') return aimAt(['Test Ox'])(p, x); asked = p.seat; return { k: 'modes', modes: [1] }; });
      expect(asked).toBe(seat);
      // The second of the two is the bottom, which a library lists first.
      expect([t.sc.state.zones.library[1]!.length, t.sc.state.zones.library[1]![0]]).toEqual([7, t.sc.id('Test Ox')]);
    }
  });
  it('at random from your graveyard; the rest stays', () => {
    const t = playTable({ hands: [[spell('Return a creature card at random from your graveyard to your hand.')], []], graveyards: [[creature('A Bear', '2/2'), creature('B Bear', '2/2')], []], libraries: [deck(), deck()] });
    t.cast(0, 'Test Spell');
    expect([hand(t), t.sc.state.zones.graveyard[0]!.length]).toStrictEqual([1, 2]);
  });
  it('and what was the mana value of the one just destroyed or countered', () => {
    for (const [cost, life] of [['{G}', 45], ['{4}{G}', 40]] as const) {
      const t = playTable({ hands: [[spell('Destroy target creature. If its mana value was 3 or less, you gain 5 life.')], []], battlefield: [[], [placed(creature('Test Ox', '4/4', cost), {})]], libraries: [deck(), deck()] });
      t.cast(0, 'Test Spell', aimAt(['Test Ox']));
      expect(t.life(0)).toBe(life);
    }
  });
});

describe('a player chosen at random', () => {
  it('is any of them, also one that was attacked; only the longer words leave those out', () => {
    const step = (type: string, text: string) => JSON.stringify((written('Test Words', type, '{1}', text) as { extra: unknown[] }).extra);
    expect(step('Sorcery', 'Choose a player at random. That player discards a card.')).not.toContain('notAttacked');
    expect(step('Creature', "At the beginning of combat on your turn, choose an opponent at random that ~ didn't attack during your last combat. That player discards a card.")).toContain('"notAttacked":true');
  });
});

describe('and more', () => {
  it('a counted X of what may be a target, and the mana value of a countered spell', () => {
    const shrine = playTable({ battlefield: [[altar('{0}: Destroy target creature with toughness X or less, where X is the number of artifacts you control.')], [placed(creature('Test Cub', '3/1'), {}), placed(creature('Test Ox', '1/4'), {})]], libraries: [deck(), deck()] });
    // The bigger one is no legal target.
    expect(() => shrine.activate(0, 'Test Altar', 0, aimAt(['Test Ox']))).toThrow();
    shrine.d.act(0, { t: 'cancel' } as never);
    shrine.activate(0, 'Test Altar', 0, aimAt(['Test Cub']));
    expect([zone(shrine, 'Test Cub'), zone(shrine, 'Test Ox')]).toStrictEqual(['graveyard', 'battlefield']);
    const c = playTable({ hands: [[spell('You gain 1 life.', 'Test One', 'Sorcery', '{2}'), spell('You gain 1 life.', 'Test Big', 'Sorcery', '{5}')], [spell('Counter target spell. If its mana value was 3 or less, you gain 5 life.', 'Test No', 'Instant'), spell("Counter target spell. If that spell's mana value was 3 or less, you gain 5 life.", 'Test Nay', 'Instant')]], pools: ['GGGGGGG'], libraries: [deck(), deck()] });
    for (const [mine, no] of [['Test One', 'Test No'], ['Test Big', 'Test Nay']] as const) {
      c.d.act(0, { t: 'cast', obj: c.sc.id(mine), face: 'front' });
      while (c.sc.state.pending) { const p = c.sc.state.pending.prompts[0]!; c.d.act(p.seat, { t: 'answer', prompt: p.id, answer: p.default }); }
      c.d.act(0, { t: 'pass' });
      c.cast(1, no, aimAt([mine]));
    }
    expect([c.life(0), c.life(1)]).toStrictEqual([40, 45]);
  });
  it('as many counters as the target has power', () => {
    const t = playTable({ hands: [[spell("Put X +1/+1 counters on target creature, where X is that creature's power.")], []], battlefield: [[placed(creature('Test Ox', '4/4'), {})], []], libraries: [deck(), deck()] });
    t.cast(0, 'Test Spell', aimAt(['Test Ox']));
    expect(t.sc.find('Test Ox').counters['+1/+1']).toBe(4);
    // Of an event about a creature, "that creature" is the event's.
    const [a] = (written('Test Words', 'Enchantment', '{1}', "Whenever a creature you control attacks, put X +1/+1 counters on target creature, where X is that creature's power.") as { extra: unknown[] }).extra;
    expect(JSON.stringify(a)).toContain('"n":{"stat":"power","of":{"t":"it"');
  });
  it('an opponent of your choice gains control', () => {
    const t = playTable({ battlefield: [[altar('{0}: Draw a card. An opponent gains control of ~.')], []], libraries: [deck(), deck()] });
    t.activate(0, 'Test Altar', 0);
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Test Altar')).controller).toBe(1);
  });
  it('a land that goes when its last counter does', () => {
    const land = placed(readCard('Test Needle', 'Land', '', '{T}, Remove a depletion counter from ~: Add {R}{R}. If there are no depletion counters on ~, sacrifice it.'), { counters: { depletion: 1 } });
    const t = playTable({ pools: [''], battlefield: [[land], []], libraries: [deck(), deck()] });
    t.d.act(0, { t: 'manaAbility', obj: t.sc.id('Test Needle'), ability: 0, choice: null });
    t.settle();
    expect(t.sc.state.players[0]!.pool).toHaveLength(2);
    expect(zone(t, 'Test Needle')).toBe('graveyard');
  });
  it('mana of two different colors; blocked only by one creature type; no maximum hand size for good', () => {
    const t = playTable({ pools: [''], battlefield: [[altar('{T}: Add two mana of different colors.')], []], libraries: [deck(), deck()] });
    expect(readManaAbility(t.sc.state, t.sc.lib, chars(t.sc.state, t.sc.lib, t.sc.id('Test Altar')), 0)?.options.map((o) => o.join('')).sort().join()).toBe('BG,BR,RG,UB,UG,UR,WB,WG,WR,WU');
    expect(reads('Artifact', "{1}: Target creature can't be blocked this turn except by Walls.")).toBe(true);
    expect(reads('Sorcery', 'You have no maximum hand size for the rest of the game.')).toBe(true);
    expect(reads('Sorcery', 'Your maximum hand size is reduced by three for the rest of the game.')).toBe(true);
    expect(reads('Sorcery', 'Create a tapped Planet land token named New Rock with "{T}: Add one mana of any color."')).toBe(true);
  });
});
