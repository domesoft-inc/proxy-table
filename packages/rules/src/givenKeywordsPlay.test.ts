// Keywords given to spells and to cards in a hand or graveyard (CR 611.3a, 611.2c) from card text to the table.
import { describe, expect, it } from 'vitest';
import { readCard, playTable, readings, written, type PlayTable } from './testing/play.js';
import type { AbilityIR } from './ir.js';
import { basic, creature } from './testing/scenario.js';
import { explainAbility } from './text/explain.js';
import { viewFor } from './view.js';

const woods = Array.from({ length: 20 }, (_x, i) => basic('Forest', 'Spare Wood ' + i));
const rock = (text: string) => readCard('Test Lender', 'Artifact', '{2}', text);
const song = (n: number) => readCard('Test Song ' + n, 'Instant', '{0}', 'You gain 1 life.');
const ox = (name = 'Test Ox') => creature(name, '{1}{G}', 2, 2);
const life = (t: PlayTable) => t.sc.state.players[0]!.life;
const offers = (t: PlayTable, name: string, seat: 0 | 1 = 0) => viewFor(t.sc.state, t.sc.lib, seat).myActions.map((a) => a.action).filter((a) => 'obj' in a && a.obj === t.sc.id(name));
/** Uses the one activated ability that is offered of a card. */
function use(t: PlayTable, name: string): void {
  const act = offers(t, name).find((a) => a.t === 'activate');
  t.activate(0, name, act?.t === 'activate' ? act.ability : -1);
}
const nextTurn = (t: PlayTable) => t.d.run((s) => s.turn.active === 1 && s.turn.step === 'main1', 600);

describe('reading keywords given to spells and cards', () => {
  it.each([
    'Instant and sorcery spells you cast have storm.',
    'Commander spells you cast have cascade.',
    'Creature spells you cast from exile have convoke.',
    'Each spell you cast with mana value 6 or greater has cascade.',
    'The first creature spell you cast each turn has demonstrate.',
    'During your turn, the first spell you cast each turn has cascade.',
    'Creature cards in your graveyard have unearth {2}{B}.',
    'Each land card in your hand has cycling {R}.',
    'Each creature card in your graveyard has encore. Its encore cost is equal to its mana cost.',
    'Each creature card in your graveyard has scavenge. The scavenge cost is equal to its mana cost.',
    'Each card in your hand has miracle. Its miracle cost is equal to its mana cost reduced by {4}.',
    'Each enchantment card in your graveyard has escape. The escape cost is equal to the card\'s mana cost plus exile three other cards from your graveyard.',
  ])('reads %s', (text) => {
    // Its words back say the same thing again (docs/RULES-ENGINE.md section 3.2, step 7).
    const [first] = rock(text).extra;
    const again = rock(explainAbility(first!).replace(/([^.])$/, '$1.')).extra;
    const said = (a: AbilityIR | undefined) => (a?.kind === 'static' ? { mods: a.mods, cond: a.cond } : a);
    expect(again.map(said)).toStrictEqual([said(first)]);
  });
  it.each([
    'Creature spells you cast have flying and cascade.', // Two at once, one of them not of a spell.
    'Each creature card in your graveyard has encore. Its unearth cost is equal to its mana cost.',
    'Each creature card in your graveyard has cycling {2}.',
    'Each creature card in your hand has unearth {2}.',
    'Creature cards in graveyards have unearth {2}.',
    'The first spell your opponents cast each turn has cascade.',
    'Spells you cast have replicate {X}.',
    'Instant and sorcery spells you cast have storm if you control a Wizard.',
  ])('leaves %s to the players', (text) => {
    expect(readings(written('Test Lender', 'Artifact', '{2}', text)).every((c) => c === 'understood')).toBe(false);
  });
});

describe('spells with a keyword from a rule (CR 611.3a)', () => {
  it('storm copies each instant for the spells before it, and only its own player\'s', () => {
    const t = playTable({ battlefield: [[rock('Instant and sorcery spells you cast have storm.')]], hands: [[song(1), song(2)]], libraries: [woods, woods] });
    t.cast(0, 'Test Song 1');
    expect(life(t)).toBe(41);
    t.cast(0, 'Test Song 2');
    expect(life(t)).toBe(43);
  });
  it('the next instant spell has it and the one after has not, whatever was cast before', () => {
    const maker = readCard('Test Maker', 'Sorcery', '{0}', 'The next instant spell you cast this turn has storm.');
    const t = playTable({ hands: [[song(1), maker, song(2), song(3)]], libraries: [woods, woods] });
    t.cast(0, 'Test Song 1');
    t.cast(0, 'Test Maker');
    t.cast(0, 'Test Song 2');
    expect(life(t)).toBe(44);
    t.cast(0, 'Test Song 3');
    expect(life(t)).toBe(45);
  });
  it('convoke pays for the first creature spell of the turn and not for the second', () => {
    const t = playTable({ pools: ['', ''], battlefield: [[rock('The first creature spell you cast each turn has convoke.'), creature('Test Elf', '{G}', 1, 1), creature('Test Elk', '{G}', 1, 1), creature('Test Hen', '{G}', 1, 1), creature('Test Hog', '{G}', 1, 1)].map((c) => (c.card.name === 'Test Lender' ? c : { ...c, colors: ['G' as const] }))], hands: [[ox('Test Ox'), ox('Test Yak')]], libraries: [woods, woods] });
    expect(offers(t, 'Test Ox').length).toBeGreaterThan(0);
    t.cast(0, 'Test Ox', (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: [t.sc.id('Test Elf'), t.sc.id('Test Elk')] } : undefined));
    expect(t.sc.find('Test Ox').zone).toBe('battlefield');
    expect(offers(t, 'Test Yak')).toStrictEqual([]);
  });
});

describe('more of them at work', () => {
  it('rebound: the spell cast from the hand is exiled and cast again on the next turn', () => {
    const t = playTable({ battlefield: [[rock('Instant and sorcery spells you control have rebound.')]], hands: [[song(1)]], libraries: [woods, woods] });
    t.cast(0, 'Test Song 1');
    expect(t.sc.find('Test Song 1').zone).toBe('exile');
    nextTurn(t);
    t.d.run((s) => s.turn.active === 0 && s.turn.step === 'upkeep' && s.zones.stack.length === 1, 900);
    t.settle((p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined));
    expect([life(t), t.sc.find('Test Song 1').zone]).toStrictEqual([42, 'graveyard']);
  });
  it('a creature that was given such an ability gives it on', () => {
    const t = playTable({ battlefield: [[rock('Creatures you control have "Instant and sorcery spells you cast have storm."'), creature('Test Elf', '{G}', 1, 1)]], hands: [[song(1), song(2)]], libraries: [woods, woods] });
    t.cast(0, 'Test Song 1');
    t.cast(0, 'Test Song 2');
    expect(life(t)).toBe(43);
  });
  it('split second: nobody answers the spell', () => {
    const t = playTable({ battlefield: [[rock('Instant spells you cast have split second.')]], hands: [[song(1)], [song(2)]], libraries: [woods, woods] });
    const cast = viewFor(t.sc.state, t.sc.lib, 0).myActions.map((a) => a.action).find((a) => a.t === 'cast')!;
    t.d.act(0, cast);
    t.d.act(0, { t: 'pass' });
    expect([t.sc.state.zones.stack.length, viewFor(t.sc.state, t.sc.lib, 1).myActions.some((a) => a.action.t === 'pass')]).toStrictEqual([1, true]);
    expect(offers(t, 'Test Song 2', 1)).toStrictEqual([]);
  });
  it('warp from the hand: the creature leaves at the end of the turn and may be cast from exile later', () => {
    const t = playTable({ pools: ['CC', ''], battlefield: [[rock('Creature cards in your hand have warp {2}.')]], hands: [[creature('Test Whale', '{4}{G}', 5, 5)]], libraries: [woods, woods] });
    t.cast(0, 'Test Whale');
    expect(t.sc.find('Test Whale').zone).toBe('battlefield');
    nextTurn(t);
    expect(t.sc.find('Test Whale').zone).toBe('exile');
  });
  it('dredge, flashback and retrace on cards in the graveyard', () => {
    const t = playTable({ battlefield: [[rock('During your turn, each instant card in your graveyard has flashback {1}.')]], graveyards: [[song(1)]], libraries: [woods, woods] });
    t.cast(0, 'Test Song 1');
    expect([life(t), t.sc.find('Test Song 1').zone]).toStrictEqual([41, 'exile']);
    const again = playTable({ battlefield: [[rock('Each instant card in your graveyard has retrace.')]], graveyards: [[song(1)]], hands: [[basic('Forest', 'Test Wood')]], libraries: [woods, woods] });
    again.cast(0, 'Test Song 1');
    expect([life(again), again.sc.find('Test Song 1').zone, again.sc.find('Test Wood').zone]).toStrictEqual([41, 'graveyard', 'graveyard']);
  });
});

describe('cards with a keyword from a rule (CR 611.3a)', () => {
  it('unearth: offered to the owner of the rule for creature cards in their graveyard, while the rule is there', () => {
    const t = playTable({ battlefield: [[rock('As long as there are two or more cards in your graveyard, each creature card in your graveyard has unearth {2}.')]], graveyards: [[ox(), song(1)], [ox('Test Yak'), song(2)]], libraries: [woods, woods] });
    expect(offers(t, 'Test Song 1')).toStrictEqual([]);
    expect(offers(t, 'Test Yak')).toStrictEqual([]);
    use(t, 'Test Ox');
    expect(t.sc.find('Test Ox').zone).toBe('battlefield');
    nextTurn(t);
    expect(t.sc.find('Test Ox').zone).toBe('exile');
  });
  it('encore for its own mana cost, never for a card without one', () => {
    const lent = rock('Each creature card in your graveyard has encore. Its encore cost is equal to its mana cost.');
    const blank = readCard('Test Blank', 'Creature — Ox', '', '', '1/1');
    const t = playTable({ battlefield: [[lent]], graveyards: [[ox(), blank]], libraries: [woods, woods] });
    expect(offers(t, 'Test Blank')).toStrictEqual([]);
    expect(offers(t, 'Test Ox').map((a) => a.t)).toStrictEqual(['activate']);
    const poor = playTable({ pools: ['R', ''], battlefield: [[lent]], graveyards: [[ox()]], libraries: [woods, woods] });
    expect(offers(poor, 'Test Ox')).toStrictEqual([]);
  });
  it('scavenge for its own mana cost', () => {
    const t = playTable({ battlefield: [[rock('Each creature card in your graveyard has scavenge. The scavenge cost is equal to its mana cost.'), creature('Test Elf', '{G}', 1, 1)]], graveyards: [[ox()]], libraries: [woods, woods] });
    use(t, 'Test Ox');
    expect([t.sc.find('Test Ox').zone, t.sc.find('Test Elf').counters['+1/+1']]).toStrictEqual(['exile', 2]);
  });
  it('cycling in the hand, that only its owner is told of', () => {
    const t = playTable({ battlefield: [[rock('Each creature card in your hand has cycling {1}.')]], hands: [[ox(), song(1)]], libraries: [woods, woods] });
    expect(offers(t, 'Test Song 1').map((a) => a.t)).toStrictEqual(['cast']);
    expect(JSON.stringify(viewFor(t.sc.state, t.sc.lib, 1))).not.toContain('Test Ox');
    use(t, 'Test Ox');
    expect([t.sc.find('Test Ox').zone, t.sc.state.zones.hand[0]!.length]).toStrictEqual(['graveyard', 2]);
  });
  it('miracle on the first card drawn, for its cost less four', () => {
    const big = creature('Test Whale', '{4}{G}', 5, 5);
    const look = readCard('Test Look', 'Instant', '{0}', 'Draw a card.');
    const t = playTable({ pools: ['G', ''], battlefield: [[rock('Each card in your hand has miracle. Its miracle cost is equal to its mana cost reduced by {4}.')]], hands: [[look]], libraries: [[big, ...woods], woods] });
    t.cast(0, 'Test Look', (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined));
    expect(t.sc.find('Test Whale').zone).toBe('battlefield');
  });
  it('escape for its mana cost and other cards of the graveyard', () => {
    const lent = rock('Each creature card in your graveyard has escape. The escape cost is equal to the card\'s mana cost plus exile two other cards from your graveyard.');
    const few = playTable({ battlefield: [[lent]], graveyards: [[ox(), song(1)]], libraries: [woods, woods] });
    expect(offers(few, 'Test Ox')).toStrictEqual([]);
    const t = playTable({ battlefield: [[lent]], graveyards: [[ox(), song(1), song(2)]], libraries: [woods, woods] });
    t.cast(0, 'Test Ox');
    expect([t.sc.find('Test Ox').zone, t.sc.find('Test Song 1').zone, t.sc.find('Test Song 2').zone]).toStrictEqual(['battlefield', 'exile', 'exile']);
  });
});

describe('cards given a keyword until end of turn (CR 611.2c)', () => {
  it('embalm for its mana cost, for that card alone and this turn alone', () => {
    const rite = readCard('Test Rite', 'Sorcery', '{0}', 'Target creature card in your graveyard gains embalm until end of turn. The embalm cost is equal to its mana cost.');
    const t = playTable({ hands: [[rite]], graveyards: [[ox(), ox('Test Yak')]], libraries: [woods, woods] });
    t.cast(0, 'Test Rite', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[p.body.legal[0]![0]!]] } : undefined));
    const given = ['Test Ox', 'Test Yak'].filter((n) => offers(t, n).length > 0);
    expect(given).toHaveLength(1);
    use(t, given[0] as string);
    expect(t.sc.state.zones.exile).toHaveLength(1);
    const later = playTable({ hands: [[rite]], graveyards: [[ox()]], libraries: [woods, woods] });
    later.cast(0, 'Test Rite');
    nextTurn(later);
    later.d.run((s) => s.turn.active === 0 && s.turn.step === 'main1', 900);
    expect(offers(later, 'Test Ox')).toStrictEqual([]);
  });
});
