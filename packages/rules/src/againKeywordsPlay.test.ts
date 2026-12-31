// Rebound (CR 702.88), retrace (702.81), mayhem (702.187), unearth (702.84), living weapon
// (702.92), sunburst (702.44) and the colors of mana spent (601.2h), played with invented cards.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { legalActions } from './engine.js';
import type { GameState, Seat } from './state.js';
import { advance, mainOf } from './testing/advance.js';
import { aimAt, countersOf, fight, playTable, readCard, type Chooser, type PlayTable } from './testing/play.js';
import { basic, type CardSpec } from './testing/scenario.js';

const deck = (n = 12): CardSpec[] => Array.from({ length: n }, (_x, i) => basic('Forest', 'Spare Forest ' + i));
const yes: Chooser = (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined);
const offered = (t: PlayTable, seat: Seat, name: string): boolean => legalActions(t.sc.state, t.sc.lib, seat).some((h) => h.action.t === 'cast' && h.action.obj === t.sc.id(name));
const zone = (t: PlayTable, name: string): string => t.sc.find(name).zone;
const upkeepOf = (seat: Seat, after: number) => (s: GameState): boolean => s.turn.active === seat && s.turn.number > after && s.turn.step === 'draw';

describe('rebound', () => {
  const tonic = readCard('Test Tonic', 'Sorcery', '{G}', 'You gain 4 life.\nRebound');
  it('cast from the hand it is exiled, and may be cast again for nothing at the next upkeep, once', () => {
    const t = playTable({ hands: [[tonic], []], libraries: [deck(), deck()] });
    const start = t.life(0);
    t.cast(0, 'Test Tonic');
    expect([t.life(0) - start, zone(t, 'Test Tonic')]).toStrictEqual([4, 'exile']);
    advance(t, upkeepOf(0, t.sc.state.turn.number), yes);
    expect([t.life(0) - start, zone(t, 'Test Tonic')]).toStrictEqual([8, 'graveyard']);
    advance(t, upkeepOf(0, t.sc.state.turn.number), yes);
    expect(t.life(0) - start).toBe(8);
  });
  it('declined it stays in exile', () => {
    const t = playTable({ hands: [[tonic], []], libraries: [deck(), deck()] });
    t.cast(0, 'Test Tonic');
    advance(t, upkeepOf(0, t.sc.state.turn.number), (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: false } : undefined));
    expect(zone(t, 'Test Tonic')).toBe('exile');
  });
  it('a spell without it goes to the graveyard', () => {
    const t = playTable({ hands: [[readCard('Test Broth', 'Sorcery', '{G}', 'You gain 4 life.')], []] });
    t.cast(0, 'Test Broth');
    expect(zone(t, 'Test Broth')).toBe('graveyard');
  });
});

describe('retrace', () => {
  const song = readCard('Test Song', 'Sorcery', '{G}', 'You gain 1 life.\nRetrace');
  it('is cast from the graveyard for its mana cost and a land card, and goes back there', () => {
    const t = playTable({ graveyards: [[song], []], hands: [[basic('Forest', 'Held Forest')], []] });
    const start = t.life(0);
    t.cast(0, 'Test Song');
    expect([t.life(0) - start, zone(t, 'Held Forest'), zone(t, 'Test Song')]).toStrictEqual([1, 'graveyard', 'graveyard']);
    expect(offered(t, 0, 'Test Song')).toBe(false);
  });
  it('is not offered without a land card in hand', () => {
    const t = playTable({ graveyards: [[song], []], hands: [[readCard('Test Ogre', 'Creature — Ogre', '{2}{R}', '', '3/3')], []] });
    expect(offered(t, 0, 'Test Song')).toBe(false);
  });
});

describe('mayhem', () => {
  const imp = readCard('Test Imp', 'Creature — Imp', '{4}{R}', 'Mayhem {R}', '3/3');
  it('only on the turn it was discarded', () => {
    const t = playTable({ hands: [[imp, readCard('Test Purge', 'Sorcery', '{B}', 'Discard a card.')], []], graveyards: [[readCard('Old Imp', 'Creature — Imp', '{4}{R}', 'Mayhem {R}', '3/3')], []], libraries: [deck(), deck()] });
    t.cast(0, 'Test Purge');
    expect([zone(t, 'Test Imp'), offered(t, 0, 'Test Imp'), offered(t, 0, 'Old Imp')]).toStrictEqual(['graveyard', true, false]);
    const red = (): number => t.sc.state.players[0]!.pool.length;
    const before = red();
    t.cast(0, 'Test Imp');
    expect([zone(t, 'Test Imp'), before - red()]).toStrictEqual(['battlefield', 1]);
  });
  it('not on a later turn', () => {
    const t = playTable({ hands: [[imp, readCard('Test Purge', 'Sorcery', '{B}', 'Discard a card.')], []], libraries: [deck(), deck()] });
    t.cast(0, 'Test Purge');
    advance(t, mainOf(0, t.sc.state.turn.number));
    t.sc.state.players[0]!.pool.push({ type: 'R', snow: false, source: null, restriction: null });
    expect(offered(t, 0, 'Test Imp')).toBe(false);
  });
});

describe('unearth and "if it would leave the battlefield, exile it instead"', () => {
  const hound = readCard('Test Hound', 'Creature — Dog', '{4}{B}', 'Unearth {B}', '4/4');
  it('comes back with haste and is exiled at the end step', () => {
    const t = playTable({ graveyards: [[hound], []], libraries: [deck(), deck()] });
    const start = t.life(1);
    const act = legalActions(t.sc.state, t.sc.lib, 0).find((h) => h.action.t === 'activate' && h.action.obj === t.sc.id('Test Hound'));
    expect(act).toBeDefined();
    t.d.act(0, act!.action);
    t.settle();
    expect([zone(t, 'Test Hound'), chars(t.sc.state, t.sc.lib, t.sc.id('Test Hound')).keywords.includes('haste')]).toStrictEqual(['battlefield', true]);
    fight(t, [['Test Hound', 1]]);
    expect(start - t.life(1)).toBe(4);
    advance(t, (s) => s.turn.active === 1);
    expect(zone(t, 'Test Hound')).toBe('exile');
  });
  it('returned to hand or destroyed it is exiled; the neighbour that was not returned this way is not', () => {
    const rise = readCard('Test Rise', 'Sorcery', '{B}', 'Return target creature card from your graveyard to the battlefield. It gains haste. If it would leave the battlefield, exile it instead of putting it anywhere else.');
    const doom = (n: string): CardSpec => readCard(n, 'Instant', '{B}', 'Destroy target creature.');
    const plain = (n: string): CardSpec => readCard(n, 'Creature — Dog', '{B}', '', '2/2');
    const t = playTable({ graveyards: [[plain('Risen Dog')], []], battlefield: [[plain('Living Dog')], []], hands: [[rise, doom('Doom One'), doom('Doom Two')], []] });
    t.cast(0, 'Test Rise', aimAt(['Risen Dog']));
    t.cast(0, 'Doom One', aimAt(['Risen Dog']));
    t.cast(0, 'Doom Two', aimAt(['Living Dog']));
    expect([zone(t, 'Risen Dog'), zone(t, 'Living Dog')]).toStrictEqual(['exile', 'graveyard']);
  });
});

describe('living weapon', () => {
  it('makes the Germ and attaches the Equipment to it', () => {
    const t = playTable({ hands: [[readCard('Test Harness', 'Artifact — Equipment', '{3}', 'Living weapon\nEquipped creature gets +2/+2.\nEquip {2}')], []] });
    t.cast(0, 'Test Harness');
    const germ = Object.values(t.sc.state.objects).find((o) => o.kind === 'token' && o.zone === 'battlefield');
    expect(t.sc.find('Test Harness').attachedTo).toStrictEqual({ obj: germ!.id });
    const d = chars(t.sc.state, t.sc.lib, germ!.id);
    expect([d.power, d.toughness, d.colors, d.subtypes]).toStrictEqual([2, 2, ['B'], ['Phyrexian', 'Germ']]);
  });
});

describe('sunburst and the colors of mana spent', () => {
  it('+1/+1 counters on a creature, charge counters on anything else', () => {
    const t = playTable({ hands: [[readCard('Test Golem', 'Artifact Creature — Golem', '{W}{U}{B}', 'Sunburst', '0/0'), readCard('Test Lamp', 'Artifact', '{R}{R}', 'Sunburst')], []] });
    t.cast(0, 'Test Golem');
    t.cast(0, 'Test Lamp');
    expect([countersOf(t, 'Test Golem'), countersOf(t, 'Test Lamp', 'charge')]).toStrictEqual([3, 1]);
  });
  it('"for each color of mana spent to cast it", entering and as it entered', () => {
    const t = playTable({ hands: [[readCard('Test Prism', 'Creature — Golem', '{W}{U}{U}', 'This creature enters with a +1/+1 counter on it for each color of mana spent to cast it.\nWhen this creature enters, you gain 1 life for each color of mana spent to cast it.', '1/1')], []] });
    const start = t.life(0);
    t.cast(0, 'Test Prism');
    expect([countersOf(t, 'Test Prism'), t.life(0) - start]).toStrictEqual([2, 2]);
  });
  it('a creature put onto the battlefield without being cast has none', () => {
    const t = playTable({ graveyards: [[readCard('Test Golem', 'Artifact Creature — Golem', '{W}{U}{B}', 'Sunburst', '1/1')], []], hands: [[readCard('Test Raise', 'Sorcery', '{B}', 'Return target creature card from your graveyard to the battlefield.')], []] });
    t.cast(0, 'Test Raise', aimAt(['Test Golem']));
    expect([zone(t, 'Test Golem'), countersOf(t, 'Test Golem')]).toStrictEqual(['battlefield', 0]);
  });
});

describe('squad with a cost that is not only mana', () => {
  it('one token for a card discarded', () => {
    const t = playTable({ hands: [[readCard('Test Recruit', 'Creature — Human Soldier', '{W}', 'Squad—{1}, Discard a card.', '1/1'), basic('Forest', 'Held Forest')], []] });
    t.cast(0, 'Test Recruit', (p) => (p.body.k === 'chooseNumber' ? { k: 'chooseNumber', n: 1 } : undefined));
    expect([Object.values(t.sc.state.objects).filter((o) => o.kind === 'token').length, zone(t, 'Held Forest')]).toStrictEqual([1, 'graveyard']);
  });
});
