// What an opponent picks or separates, cards kept or lost for a price, and cards with the name of something: read, and one game for each construct.
import { describe, expect, it } from 'vitest';
import type { Chooser, PlayTable } from './testing/play.js';
import { aimAt, both, playedWhole, readCard, readings, say, written } from './testing/play.js';
import { basic, creature } from './testing/scenario.js';

const deck = Array.from({ length: 12 }, () => basic('Forest'));
const ant = creature('Test Ant', '{G}', 1, 1);
const bee = creature('Test Bee', '{G}', 1, 1);
const cow = creature('Test Cow', '{2}{G}', 3, 3);
const elk = creature('Test Elk', '{G}', 2, 2);
const spark = readCard('Test Spark', 'Instant', '{R}', 'You gain 5 life.');
const spell = (text: string) => readCard('Test Spell', 'Sorcery', '{B}', text);
const where = (t: PlayTable, ...names: string[]): string[] => names.map((name) => t.sc.find(name).zone);
/** Those of these that are offered, as many as may be chosen. */
const want = (...names: string[]): Chooser => (p, t) => {
  if (p.body.k !== 'chooseObjects' || p.body.max === 0) return undefined;
  const left = [...names];
  const objs = p.body.from.filter((id) => { const i = left.indexOf(t.names([id])[0] as string); if (i >= 0) left.splice(i, 1); return i >= 0; }).slice(0, p.body.max);
  return objs.length < p.body.min ? undefined : { k: 'chooseObjects', objs };
};
/** The first pile holds these. */
const pile = (...names: string[]): Chooser => (p, t) => (p.body.k === 'chooseObjects' && p.title.includes('pile') ? want(...names)(p, t) : undefined);
const mode = (i: number): Chooser => (p) => (p.body.k === 'modes' ? { k: 'modes', modes: [i] } : undefined);

describe('read', () => {
  it.each([
    'Search your library for up to three monocolored cards with different names and exile them. An opponent chooses one of those cards. Shuffle that card into your library. You may cast the other cards without paying their mana costs. Exile Test Spell.',
    'Reveal the cards in your library. An opponent chooses from among them a creature card, a land card, and a noncreature, nonland card. You put the chosen cards into your hand. Then shuffle.',
    'Look at the top ten cards of your library, exile up to two creature cards from among them, then shuffle. Target opponent may choose one of the exiled cards and put it onto the battlefield under their control. Put the rest onto the battlefield under your control.',
    'Target opponent reveals their hand. You choose a nonland card from it. Exile that card. If an instant card or a card with flash is exiled this way, they lose 1 life. Otherwise, you lose 1 life.',
    'Target opponent reveals their hand. You choose an artifact or creature card from it, then choose an artifact or creature card from their graveyard. Exile the chosen cards.',
    "Target opponent reveals their hand. You choose a nonland card from it. That player discards that card. You may put a card that has an Adventure that player owns from exile into that player's graveyard.",
    'Look at the top seven cards of your library. You may put one of those cards onto the battlefield if it has the same name as a permanent. Put the rest on the bottom of your library in any order.',
  ])('%s', (text) => expect(readings(written('Test Spell', 'Sorcery', '{B}', text)).every((x) => x === 'understood')).toBe(true));
});

describe('an opponent', () => {
  it('chooses a pile, and a card of it is yours', () => {
    const t = playedWhole({ hands: [[spell('Reveal the top three cards of your library and separate them into two piles. An opponent chooses one of those piles. Put a card from the chosen pile into your hand, then put all other cards revealed this way on the bottom of your library in any order.')], []], libraries: [[ant, bee, cow, ...deck], deck] });
    t.cast(0, 'Test Spell', both(pile('Test Ant', 'Test Bee'), mode(0), want('Test Bee')));
    expect(where(t, 'Test Ant', 'Test Bee', 'Test Cow')).toStrictEqual(['library', 'hand', 'library']);
  });
  it('makes piles of cards you then play for nothing', () => {
    const t = playedWhole({ hands: [[spell('Exile the top three cards of your library. An opponent separates those cards into two piles. You may play lands and cast spells from one of those piles. If you cast a spell this way, you cast it without paying its mana cost.')], []], libraries: [[ant, bee, cow, ...deck], deck] });
    t.cast(0, 'Test Spell', both(pile('Test Ant', 'Test Bee'), mode(0), want('Test Ant', 'Test Bee'), say(true)));
    expect(where(t, 'Test Cow')).toStrictEqual(['exile']);
    expect(where(t, 'Test Ant', 'Test Bee')).toContain('battlefield');
  });
  it('makes piles of creature cards out of graveyards', () => {
    const t = playedWhole({ graveyards: [[ant], [cow]], hands: [[spell("Exile up to five target creature cards from graveyards. An opponent separates those cards into two piles. Put all cards from the pile of your choice onto the battlefield under your control and the rest into their owners' graveyards.")], []], libraries: [deck, deck] });
    t.cast(0, 'Test Spell', both(pile('Test Ant'), mode(1), aimAt(['Test Ant', 'Test Cow'])));
    expect(where(t, 'Test Ant', 'Test Cow')).toStrictEqual(['graveyard', 'battlefield']);
  });
  it('chooses two that stay in the graveyard', () => {
    const t = playedWhole({ graveyards: [[ant, bee, cow], []], hands: [[spell('Choose up to four target cards in your graveyard. If you control a Bolas planeswalker, return those cards to your hand. Otherwise, an opponent chooses two of them. Leave the chosen cards in your graveyard and put the rest into your hand.')], []], libraries: [deck, deck] });
    t.cast(0, 'Test Spell', both(aimAt(['Test Ant', 'Test Bee', 'Test Cow']), want('Test Ant', 'Test Cow')));
    expect(where(t, 'Test Ant', 'Test Bee', 'Test Cow')).toStrictEqual(['graveyard', 'hand', 'graveyard']);
  });
  it('chooses what comes back to the hand; the other lives until the end step', () => {
    const t = playedWhole({ graveyards: [[ant, cow], []], hands: [[spell('Choose up to two target creature cards in your graveyard. An opponent chooses one of them. Return that card to your hand. Return the other to the battlefield under your control. It gains haste. Exile it at the beginning of the next end step.')], []], libraries: [deck, deck] });
    t.cast(0, 'Test Spell', both(aimAt(['Test Ant', 'Test Cow']), want('Test Ant')));
    expect(where(t, 'Test Ant', 'Test Cow')).toStrictEqual(['hand', 'battlefield']);
  });
  it('chooses which of two creatures is dealt the damage', () => {
    const t = playedWhole({ battlefield: [[], [ant, cow]], hands: [[spell("Choose two target creatures controlled by the same opponent. That player chooses one of those creatures. Test Spell deals 5 damage to that creature, and the other can't block this turn.")], []], libraries: [deck, deck] });
    t.cast(0, 'Test Spell', both(aimAt(['Test Ant', 'Test Cow']), (p, x) => (p.seat === 1 ? want('Test Ant')(p, x) : undefined)));
    expect(where(t, 'Test Ant', 'Test Cow')).toStrictEqual(['graveyard', 'battlefield']);
  });
  it('exiles one of the cards, casts it, and the rest are yours', () => {
    const t = playedWhole({ hands: [[spell('Reveal the top two cards of your library. An opponent exiles a nonland card from among them, then you put the rest into your hand. That opponent may cast the exiled card without paying its mana cost.')], []], libraries: [[spark, ant, ...deck], deck] });
    t.cast(0, 'Test Spell', both(want('Test Spark'), say(true)));
    expect(where(t, 'Test Ant')).toStrictEqual(['hand']);
    expect(t.life(1)).toBe(45);
  });
  it('chooses a card for you, and the rest go to the bottom', () => {
    const t = playedWhole({ hands: [[spell('Reveal the top three cards of your library. Starting with the next opponent in turn order, each opponent chooses a different nonland card from among them. Put the chosen cards into your hand and the rest on the bottom of your library in a random order.')], []], libraries: [[ant, bee, cow, ...deck], deck] });
    t.cast(0, 'Test Spell', want('Test Bee'));
    expect(where(t, 'Test Ant', 'Test Bee', 'Test Cow')).toStrictEqual(['library', 'hand', 'library']);
  });
  it.each([[true, 1], [false, 3]])('lets you have the card, or you draw three (%s)', (yes, cards) => {
    const t = playedWhole({ hands: [[spell('Search your library for a card, exile it, then shuffle. Any opponent may have you put that card into your hand. If no player does, you draw three cards.')], []], libraries: [[ant, ...deck], deck] });
    t.cast(0, 'Test Spell', both(say(yes), want('Test Ant')));
    expect([t.hand(0).length, ...where(t, 'Test Ant')]).toStrictEqual([cards, yes ? 'hand' : 'exile']);
  });
});

describe('for a price', () => {
  it('each card is yours unless an opponent pays life', () => {
    const t = playedWhole({ hands: [[spell('Reveal the top three cards of your library. For each of those cards, put that card into your hand unless any opponent pays 3 life. Then exile the rest.')], []], libraries: [[ant, bee, cow, ...deck], deck] });
    let asked = 0;
    t.cast(0, 'Test Spell', (p) => (p.seat === 1 && p.body.k === 'yesNo' ? { k: 'yesNo', yes: ++asked === 2 } : undefined));
    expect([asked, t.life(1)]).toStrictEqual([3, 37]);
    expect(where(t, 'Test Ant', 'Test Bee', 'Test Cow')).toStrictEqual(['hand', 'exile', 'hand']);
  });
  it('each card of a kind is discarded unless they pay', () => {
    const t = playedWhole({ hands: [[spell('Target player reveals their hand. For each green creature card revealed this way, that player discards that card unless they pay 4 life.')], [ant, cow, spark]], libraries: [deck, deck] });
    let asked = 0;
    t.cast(0, 'Test Spell', both(aimAt([1]), (p) => (p.seat === 1 && p.body.k === 'yesNo' ? { k: 'yesNo', yes: ++asked === 1 } : undefined)));
    expect([asked, t.life(1)]).toStrictEqual([2, 36]);
    expect(where(t, 'Test Ant', 'Test Cow', 'Test Spark').filter((z) => z === 'graveyard')).toHaveLength(1);
  });
  it('a discard for each card drawn unless a permanent is sacrificed', () => {
    const t = playedWhole({ battlefield: [[ant], []], hands: [[spell('Draw two cards. For each card drawn this way, discard a card unless you sacrifice a permanent.')], []], libraries: [deck, deck] });
    t.cast(0, 'Test Spell', both(say(true), want('Test Ant')));
    expect([t.hand(0).length, ...where(t, 'Test Ant')]).toStrictEqual([1, 'graveyard']);
  });
});

describe('the name of something (CR 201.2a)', () => {
  it.each([[[ant], 'battlefield'], [[bee], 'hand']] as const)('a card that has the name of a permanent enters', (there, zone) => {
    const t = playedWhole({ battlefield: [[], [...there]], hands: [[spell('Reveal a card in your hand, then put that card onto the battlefield if it has the same name as a permanent.'), ant], []], libraries: [deck, deck] });
    t.cast(0, 'Test Spell', want('Test Ant'));
    expect(t.hand(0).length).toBe(zone === 'hand' ? 1 : 0);
  });
  it('doubles in a hand are discarded, lands are not', () => {
    const t = playedWhole({ hands: [[spell('Target player reveals their hand. That player discards all nonland cards with the same name as another card in their hand.'), elk], [ant, ant, elk, basic('Swamp'), basic('Swamp')]], libraries: [deck, deck] });
    t.cast(0, 'Test Spell', aimAt([1]));
    expect(t.names(t.hand(1)).sort()).toStrictEqual(['Swamp', 'Swamp', 'Test Elk']);
  });
  it('all of that name, wherever they are of that player', () => {
    const t = playedWhole({ battlefield: [[ant], [ant, ant, { ...cow }]], graveyards: [[ant], [ant]], hands: [[spell('Exile target creature an opponent controls with mana value 2 or less and all other creatures that player controls with the same name as that creature. Then that player reveals their hand and exiles all cards with that name from their hand and graveyard.')], [ant, bee]], libraries: [deck, deck] });
    t.cast(0, 'Test Spell');
    expect([t.sc.state.zones.exile.length, t.names(t.hand(1))]).toStrictEqual([4, ['Test Bee']]);
  });
  it.each([['God', 3], ['Ape', 1]])('only if it was a God (%s)', (type, gone) => {
    const god = creature('Test God', '{G}', 4, 4, { subtypes: [type] } as never);
    const t = playedWhole({ battlefield: [[], [god]], hands: [[spell('Exile target creature. If that creature was a God, its controller reveals their hand and exiles all cards from it with the same name as that creature.')], [god, god, ant]], libraries: [deck, deck] });
    t.cast(0, 'Test Spell');
    expect(t.sc.state.zones.exile.length).toBe(gone);
  });
});

describe('hands shown', () => {
  it('two cards at random: those that are no lands are discarded', () => {
    const t = playedWhole({ hands: [[spell('Target player reveals two cards at random from their hand, then discards each nonland card revealed this way.')], [ant, basic('Swamp')]], libraries: [deck, deck] });
    t.cast(0, 'Test Spell', aimAt([1]));
    expect(t.names(t.hand(1))).toStrictEqual(['Swamp']);
  });
  it('as many of theirs as you discarded', () => {
    const t = playedWhole({ hands: [[spell('Discard any number of cards. Target player reveals their hand, then you choose a nonland card from it for each card discarded this way. That player discards those cards.'), basic('Swamp'), basic('Swamp'), elk], [ant, bee, cow]], libraries: [deck, deck] });
    let first = true;
    t.cast(0, 'Test Spell', both(aimAt([1]), (p, x) => { if (p.body.k !== 'chooseObjects') return undefined; if (first) { first = false; return { k: 'chooseObjects', objs: p.body.from.slice(0, 2) }; } return want('Test Ant', 'Test Cow')(p, x); }));
    expect([t.hand(0).length, t.names(t.hand(1))]).toStrictEqual([1, ['Test Bee']]);
  });
  it('a copy of their card is cast for nothing (CR 707.12)', () => {
    const t = playedWhole({ hands: [[spell('Target opponent reveals their hand. You may copy an instant or sorcery card in it. If you do, you may cast the copy without paying its mana cost.')], [spark, ant]], libraries: [deck, deck] });
    t.cast(0, 'Test Spell', both(aimAt([1]), want('Test Spark'), say(true)));
    expect([t.life(0), t.hand(1).length]).toStrictEqual([45, 2]);
  });
});
