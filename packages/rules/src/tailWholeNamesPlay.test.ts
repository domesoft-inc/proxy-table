// Cards with the same name as another, cards of a library put onto the battlefield face down, and what somebody else does with the
// cards they reveal: read, and one game for each construct.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import type { Chooser, PlayTable } from './testing/play.js';
import { aimAt, both, countNamed, playedWhole, readCard, readings, say, written } from './testing/play.js';
import { basic, creature } from './testing/scenario.js';

const ant = creature('Test Ant', '{G}', 1, 1);
const bee = creature('Test Bee', '{G}', 1, 1);
const cow = creature('Test Cow', '{2}{G}', 3, 3);
const elk = creature('Test Elk', '{1}{G}', 2, 2);
const gain = readCard('Test Gain', 'Instant', '{1}', 'You gain 5 life.');
const mana = Array.from({ length: 10 }, () => basic('Swamp'));
const deck = Array.from({ length: 12 }, () => basic('Forest'));
const spell = (text: string, cost = '{B}') => readCard('Test Spell', 'Sorcery', cost, text);
const where = (t: PlayTable, ...names: string[]): string[] => names.map((name) => t.sc.find(name).zone);
const inZone = (t: PlayTable, seat: 0 | 1, zone: 'hand' | 'graveyard' | 'library'): string[] => t.names(t.sc.state.zones[zone][seat] as string[]).sort();
const exiled = (t: PlayTable): string[] => t.names(t.sc.state.zones.exile).sort();
/** Those of these that are offered, as many as may be chosen. */
const want = (...names: string[]): Chooser => (p, t) => {
  if (p.body.k !== 'chooseObjects' || p.body.max === 0) return undefined;
  const left = [...names];
  const objs = p.body.from.filter((id) => { const i = left.indexOf(t.names([id])[0] as string); if (i >= 0) left.splice(i, 1); return i >= 0; }).slice(0, p.body.max);
  return objs.length < p.body.min ? undefined : { k: 'chooseObjects', objs };
};
const x = (n: number): Chooser => (p) => (p.body.k === 'x' ? { k: 'x', x: n } : undefined);

describe('read', () => {
  it.each([
    'Target opponent reveals their hand. You choose a nonland card from it and exile that card.\nDelirium — If there are four or more card types among cards in your graveyard, search that player\'s graveyard, hand, and library for any number of cards with the same name as the exiled card, exile those cards, then that player shuffles.',
    'Look at the top three cards of your library. Manifest one of them and put the rest into your graveyard.',
    "Target permanent's controller sacrifices it. If the player does, they reveal cards from the top of their library until they reveal a permanent card that shares a card type with the sacrificed permanent, put that card onto the battlefield, then shuffle.",
    'Create an X/X green Phyrexian Wurm creature token with trample, where X is the amount of mana spent to cast this spell. Then for each opponent with three or more poison counters, you create another one of those tokens.',
    'Target planeswalker you control deals damage equal to its loyalty to target creature or planeswalker an opponent controls.',
    "Target creature you control deals damage equal to its power to target creature or planeswalker you don't control. When the permanent you don't control dies this turn, you gain 2 life.",
    "Exile the top three cards of your library face down. You may look at those cards for as long as they remain exiled. Until your next turn, you may play those cards. At the beginning of your next upkeep, put any of those cards you didn't play into your graveyard.",
    'Test Spell deals X damage to target creature. When that creature dies this turn, exile a number of cards from the top of your library equal to its power, then choose a card exiled this way. Until the end of your next turn, you may play that card.',
    'Sacrifice a creature. Return up to X cards from your graveyard to your hand, where X is the number of colors that creature was.',
    'Look at the top five cards of your library. You may exile a creature card from among them. Put the rest on the bottom of your library in a random order. You may cast the exiled card this turn. At the beginning of the next combat phase this turn, target creature you control deals damage equal to its power to up to one target creature you don\'t control.',
  ])('%s', (text) => expect(readings(written('Test Spell', 'Sorcery', '{X}{B}', text)).every((c) => c === 'understood')).toBe(true));
  it('the text of a card with an additional cost', () => {
    readCard('Test Spell', 'Sorcery', '{X}{B}', "As an additional cost to cast this spell, exile a creature card from your graveyard.\nTest Spell deals damage equal to the exiled card's power to each creature and each planeswalker.");
  });
});

describe('with the same name (CR 201.2)', () => {
  it('all the cards chosen from a hand, and the others like them', () => {
    const t = playedWhole({ battlefield: [[...mana], []], hands: [[spell("Target opponent reveals their hand. You choose up to X nonland cards from it and exile them. For each card exiled this way, search that player's graveyard, hand, and library for any number of cards with the same name as that card and exile them. Then that player shuffles.", '{X}{B}')], [ant, cow, bee]], graveyards: [[], [ant]], libraries: [deck, [...deck, cow, bee]] });
    t.cast(0, 'Test Spell', both(x(2), want('Test Ant', 'Test Ant', 'Test Cow', 'Test Cow', 'Test Bee')));
    expect(exiled(t)).toStrictEqual(['Test Ant', 'Test Ant', 'Test Cow', 'Test Cow']);
  });
  it('a graveyard, and the same out of the library', () => {
    const t = playedWhole({ hands: [[spell("Exile all cards from target player's graveyard other than basic land cards. For each card exiled this way, search that player's library for all cards with the same name as that card and exile them. Then that player shuffles.")], [ant]], graveyards: [[], [ant, basic('Forest'), cow]], libraries: [deck, [...deck, ant, ant, bee]] });
    t.cast(0, 'Test Spell', both(aimAt([1]), want('Test Ant', 'Test Ant')));
    expect([exiled(t), inZone(t, 1, 'graveyard'), inZone(t, 1, 'hand')]).toStrictEqual([['Test Ant', 'Test Ant', 'Test Ant', 'Test Cow'], ['Forest'], ['Test Ant']]);
  });
  it('a Zombie for each card out of the hand', () => {
    const t = playedWhole({ hands: [[spell('Choose a card name other than a basic land card name. Search target opponent\'s graveyard, hand, and library for any number of cards with that name and exile them. That player shuffles, then creates a 2/2 black Zombie creature token for each card exiled from their hand this way.')], [ant, ant]], libraries: [deck, [...deck, ant]] });
    t.cast(0, 'Test Spell', both((p) => (p.body.k === 'chooseType' ? { k: 'chooseType', type: 'Test Ant' } : undefined), want('Test Ant', 'Test Ant', 'Test Ant')));
    expect(exiled(t)).toHaveLength(3);
    expect(t.sc.state.zones.battlefield.filter((id) => t.sc.state.objects[id]?.controller === 1)).toHaveLength(2);
  });
  it('one for each creature with that name, and no more', () => {
    const t = playedWhole({ battlefield: [[ant, ant, cow], [bee]], hands: [[spell('For each creature you control, you may search your library for a creature card with the same name as that creature. Put those cards onto the battlefield, then shuffle.')], []], libraries: [[...deck, ant, ant, ant, cow, bee], deck] });
    let offered: string[] = [];
    t.cast(0, 'Test Spell', both(say(true), (p, at) => { if (p.body.k === 'chooseObjects') { offered = at.names(p.body.from).sort(); expect([p.body.max, p.body.perName]).toStrictEqual([3, { 'test ant': 2, 'test cow': 1 }]); } return undefined; }, want('Test Ant', 'Test Ant', 'Test Cow')));
    expect(offered).toStrictEqual(['Test Ant', 'Test Ant', 'Test Ant', 'Test Cow']);
    expect([countNamed(t, 'Test Ant'), countNamed(t, 'Test Cow')]).toStrictEqual([4, 2]);
  });
  it('three cards of a name where two things have it is no answer', () => {
    const t = playedWhole({ battlefield: [[ant, ant, cow], []], hands: [[spell('For each creature you control, you may search your library for a creature card with the same name as that creature. Put those cards onto the battlefield, then shuffle.')], []], libraries: [[...deck, ant, ant, ant, cow], deck] });
    expect(() => t.cast(0, 'Test Spell', both(say(true), want('Test Ant', 'Test Ant', 'Test Ant')))).toThrow(/one name/);
  });
  it('for each of the permanents chosen', () => {
    const t = playedWhole({ battlefield: [[ant, cow, basic('Swamp')], []], hands: [[spell('Choose two permanents you control. For each of those permanents, you may search your library for a card with the same name as that permanent. Put those cards onto the battlefield tapped, then shuffle.')], []], libraries: [[...deck, ant, ant, cow], deck] });
    t.cast(0, 'Test Spell', both(say(true), want('Test Ant', 'Test Cow')));
    expect([countNamed(t, 'Test Ant'), countNamed(t, 'Test Cow')]).toStrictEqual([2, 2]);
  });
  it('the cards of another player', () => {
    const t = playedWhole({ battlefield: [[bee], [{ ...ant, tapped: true } as never, cow]], hands: [[spell("For each creature target opponent controls, search that player's library for a card with the same name as that permanent. Put those cards onto the battlefield under your control, then that player shuffles.")], []], libraries: [deck, [...deck, ant, ant, cow, bee]] });
    t.cast(0, 'Test Spell', want('Test Ant', 'Test Cow'));
    expect(t.sc.state.zones.battlefield.filter((id) => t.sc.state.objects[id]?.controller === 0 && ['Test Ant', 'Test Cow'].includes(t.names([id])[0] as string))).toHaveLength(2);
  });
  it('one of each out of two zones', () => {
    const t = playedWhole({ hands: [[spell('Search your library and graveyard for a basic land card and a creature card, reveal them, put them into your hand, then shuffle.')], []], graveyards: [[ant], []], libraries: [deck, deck] });
    t.cast(0, 'Test Spell', both(say(true), want('Test Ant', 'Forest')));
    expect(inZone(t, 0, 'hand')).toStrictEqual(['Forest', 'Test Ant']);
  });
});

describe('out of a library', () => {
  it('two of five cloaked (CR 701.58)', () => {
    const t = playedWhole({ hands: [[spell('Look at the top five cards of your library, cloak two of them, and put the rest on the bottom of your library in a random order.')], []], libraries: [[ant, bee, cow, elk, gain, ...deck], deck] });
    t.cast(0, 'Test Spell', want('Test Cow', 'Test Elk'));
    expect(where(t, 'Test Cow', 'Test Elk', 'Test Ant')).toStrictEqual(['battlefield', 'battlefield', 'library']);
    expect(t.sc.find('Test Cow').status.faceDown).toBe(true);
    expect(t.sc.state.zones.library[0]?.slice(0, 3).map((id) => t.names([id])[0]).sort()).toStrictEqual(['Test Ant', 'Test Bee', 'Test Gain']);
  });
  it.each([[true, 1], [false, 0]] as const)('one manifested, the other on the bottom: %s (CR 701.40)', (down, at) => {
    const t = playedWhole({ hands: [[spell('Look at the top two cards of your library. Manifest one of those cards, then put the other on the top or bottom of your library.')], []], libraries: [[ant, cow, ...deck], deck] });
    t.cast(0, 'Test Spell', both(say(down), want('Test Cow')));
    const library = t.names(t.sc.state.zones.library[0] as string[]);
    expect([t.sc.find('Test Cow').status.faceDown, library.indexOf('Test Ant')]).toStrictEqual([true, at === 1 ? 0 : library.length - 1]);
  });
  it('the instants kept that were not cast', () => {
    const t = playedWhole({ battlefield: [[...mana], []], hands: [[spell("Exile the top X cards of your library. You may cast an instant or sorcery spell with mana value X or less from among them without paying its mana cost. Then put the exiled instant and sorcery cards that weren't cast this way into your hand and the rest on the bottom of your library in a random order.", '{X}{B}')], []], libraries: [[gain, readCard('Test Draw', 'Instant', '{5}', 'Draw a card.'), cow, ...deck], deck] });
    t.cast(0, 'Test Spell', both(x(3), want('Test Gain')));
    expect([t.life(0), ...where(t, 'Test Gain', 'Test Draw', 'Test Cow')]).toStrictEqual([45, 'graveyard', 'hand', 'library']);
  });
  it('damage for the card revealed, wherever it went (CR 603.12)', () => {
    const t = playedWhole({ hands: [[spell("Reveal cards from the top of your library until you reveal a nonland card. Put the revealed cards on the bottom of your library in a random order. When you reveal a nonland card this way, Test Spell deals damage equal to that card's mana value to any target.")], []], libraries: [[basic('Forest'), basic('Forest'), cow, ...deck], deck] });
    t.cast(0, 'Test Spell', aimAt([1]));
    expect(t.life(1)).toBe(37);
    expect(t.names((t.sc.state.zones.library[0] as string[]).slice(0, 3))).toContain('Test Cow');
  });
  it('as many as the damage that was too much (CR 120.10)', () => {
    const t = playedWhole({ battlefield: [[...mana], [cow]], hands: [[spell('Test Spell deals 5 damage to target creature, planeswalker, or battle. Look at the top X cards of your library, where X is the excess damage dealt this way. You may exile one of those cards. Put the rest on the bottom of your library in a random order. You may play the exiled card this turn.')], []], libraries: [[ant, elk, bee, ...deck], deck] });
    t.cast(0, 'Test Spell', both(aimAt(['Test Cow']), want('Test Elk')));
    expect([...where(t, 'Test Elk', 'Test Ant'), t.names(t.sc.state.zones.library[0] as string[]).at(-1)]).toStrictEqual(['exile', 'library', 'Test Bee']);
  });
});

describe('what somebody else does', () => {
  it('a card of the hand, or the top one, put on the bottom', () => {
    const t = playedWhole({ hands: [[spell('Target player reveals their hand and the top card of their library. You choose a card revealed this way. That player puts the chosen card on the bottom of their library.')], [ant]], libraries: [deck, [cow, ...deck]] });
    let seen: string[] = [];
    t.cast(0, 'Test Spell', both(aimAt([1]), (p, at) => { if (p.seat === 0 && p.body.k === 'chooseObjects' && p.body.max === 1) seen = at.names(p.body.from).sort(); return undefined; }, want('Test Cow')));
    expect(seen).toStrictEqual(['Test Ant', 'Test Cow']);
    expect(t.names(t.sc.state.zones.library[1] as string[]).indexOf('Test Cow')).toBe(0);
  });
  it('each puts the other\'s cards in an order', () => {
    const t = playedWhole({ hands: [[spell("Look at the top two cards of target opponent's library, then put them back in any order. That player looks at the top two cards of your library, then puts them back in any order.")], []], libraries: [[ant, bee, ...deck], [cow, elk, ...deck]] });
    const askedOf: number[] = [];
    t.cast(0, 'Test Spell', (p) => { if (p.body.k === 'chooseObjects' && p.body.min === 2) { askedOf.push(p.seat); return { k: 'chooseObjects', objs: [...p.body.from].reverse() }; } return undefined; });
    expect(askedOf).toStrictEqual([0, 1]);
    expect([0, 1].map((s) => t.names((t.sc.state.zones.library[s as 0] as string[]).slice(-2)))).toStrictEqual([['Test Ant', 'Test Bee'], ['Test Cow', 'Test Elk']]);
  });
  it('half of them, rounded up', () => {
    const t = playedWhole({ battlefield: [[], [ant, bee, cow]], hands: [[spell("Choose target player. Return half the creatures they control to their owner's hand, rounded up.")], []] });
    t.cast(0, 'Test Spell', both(aimAt([1]), want('Test Ant', 'Test Cow')));
    expect(where(t, 'Test Ant', 'Test Bee', 'Test Cow')).toStrictEqual(['hand', 'battlefield', 'hand']);
  });
  it('the next spell of their library, for free (CR 608.2g)', () => {
    const t = playedWhole({ hands: [[gain], [readCard('Test No', 'Instant', '{U}', 'Counter target instant or sorcery spell. Its controller reveals cards from the top of their library until they reveal an instant or sorcery card. That player may cast that card without paying its mana cost. Then the player shuffles.')]], libraries: [[cow, readCard('Test Big', 'Sorcery', '{9}', 'You gain 9 life.'), ...deck], deck] });
    t.put(0, 'Test Gain');
    t.d.pass(0);
    t.cast(1, 'Test No', both(aimAt(['Test Gain']), say(true), want('Test Big')));
    expect([t.life(0), ...where(t, 'Test Gain', 'Test Big', 'Test Cow')]).toStrictEqual([49, 'graveyard', 'graveyard', 'library']);
  });
  it('one back for them, and a smaller one for you (CR 603.12)', () => {
    const t = playedWhole({ hands: [[spell("Return target permanent card in an opponent's graveyard to the battlefield under their control. When that permanent enters, return up to one target permanent card with equal or lesser mana value from your graveyard to the battlefield.")], []], graveyards: [[cow, ant], [elk]] });
    t.cast(0, 'Test Spell', (p, at) => (p.body.k !== 'targets' ? undefined : aimAt([at.sc.find('Test Elk').zone === 'graveyard' ? 'Test Elk' : 'Test Ant'])(p, at)));
    expect([t.sc.find('Test Elk').controller, ...where(t, 'Test Elk', 'Test Ant', 'Test Cow')]).toStrictEqual([1, 'battlefield', 'battlefield', 'graveyard']);
  });
  it.each([[ant, 1], [creature('Test Ox', '{4}{G}', 5, 5), 0]] as const)('held for longer with something greater', (mine, after) => {
    const t = playedWhole({ battlefield: [[mine], [cow]], hands: [[spell('Gain control of target creature until end of turn. If you control a creature with greater mana value than that creature, gain control of that creature until the end of your next turn instead. Untap that creature. It gains haste until end of turn.')], []], libraries: [deck, deck] });
    t.cast(0, 'Test Spell', aimAt(['Test Cow']));
    t.d.run(() => t.sc.state.turn.active === 1);
    expect(chars(t.sc.state, t.sc.lib, t.sc.find('Test Cow').id).controller).toBe(after);
  });
});
