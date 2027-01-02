// What is done instead where a condition holds, "that player or that planeswalker's controller", a counter on either of two: read, and one game for each construct.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import type { Chooser, PlayTable } from './testing/play.js';
import { aimAt, both, countersOf, fight, playedWhole, readCard, readings, say, written } from './testing/play.js';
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
const on = (t: PlayTable, name: string): boolean => t.sc.find(name).status.tapped;
const lib = [deck, deck];

describe('read', () => {
  it.each([
    "Gain control of target creature if its toughness is 2 or less. If you control a Goblin, instead gain control of that creature if its toughness is X or less.",
    "Look at the top four cards of your library. If you control a Goblin, look at the top eight cards of your library instead. Put two of them into your hand and the rest on the bottom of your library in a random order.",
    "Look at the top four cards of your library. You may reveal a creature or land card from among them and put it into your hand. If you gained life this turn, you may instead reveal two creature and/or land cards from among them and put them into your hand. Put the rest on the bottom of your library in a random order.",
    "Reveal the top eight cards of your library. You may put a creature card from among them onto the battlefield. Put the rest into your graveyard.\nFerocious — If you control a creature with power 4 or greater, you may put two creature cards onto the battlefield instead of one.",
    "Return target card from your graveyard to your hand. Put up to one other target card from your graveyard on top of your library. Exile Test Spell.\nAdamant — If at least three green mana was spent to cast this spell, instead return those cards to your hand and exile Test Spell.",
    "Search your library for up to two basic Forest cards. If you control a Nissa planeswalker, instead search your library for up to three land cards. Reveal those cards, put them into your hand, then shuffle.",
    "Test Spell deals 1 damage to target creature or planeswalker. It deals 5 damage instead if that target is white and/or blue.",
    "Counter up to four target spells and/or abilities.",
    "Choose target creature. When that creature dies this turn, return a creature card from its owner's graveyard to the battlefield under the control of that creature's owner.",
    "Destroy target black creature or black planeswalker. If that permanent was a Liliana planeswalker, her controller loses 3 life.",
    "Return target creature to its owner's hand. You may have Shapeshifters you control become copies of that creature until end of turn.",
  ])('%s', (text) => expect(readings(written('Test Spell', 'Sorcery', '{X}{B}', text)).every((x) => x === 'understood')).toBe(true));
});

describe('instead', () => {
  const full = Array.from({ length: 7 }, () => basic('Swamp'));
  it.each([[[], 40], [full, 36]] as const)('its controller is dealt damage too', (yard, life) => {
    const t = playedWhole({ battlefield: [[], [cow]], graveyards: [[...yard], []], hands: [[spell("Test Spell deals 4 damage to target creature.\nThreshold — If there are seven or more cards in your graveyard, instead Test Spell deals 4 damage to that creature and 4 damage to that creature's controller.")], []], libraries: lib });
    t.cast(0, 'Test Spell', aimAt(['Test Cow']));
    expect([t.life(1), ...where(t, 'Test Cow')]).toStrictEqual([life, 'graveyard']);
  });
  it.each([[[], 'graveyard'], [full, 'battlefield']] as const)('what was destroyed of yours comes back', (yard, zone) => {
    const [mine, theirs] = ['Test Rune', 'Test Charm'].map((n) => readCard(n, 'Enchantment', '{1}', ''));
    const t = playedWhole({ battlefield: [[mine as never], [theirs as never]], graveyards: [[...yard], []], hands: [[spell('Destroy all enchantments.\nThreshold — If there are seven or more cards in your graveyard, instead destroy all enchantments, then return all cards in your graveyard destroyed this way to the battlefield.')], []], libraries: lib });
    t.cast(0, 'Test Spell');
    expect(where(t, 'Test Rune', 'Test Charm')).toStrictEqual([zone, 'graveyard']);
  });
  it.each([[0, 'battlefield'], [3, 'exile']] as const)('a big creature of a player with %i poison counters', (poison, zone) => {
    const t = playedWhole({ battlefield: [[], [creature('Test Ox', '{4}{G}', 5, 5)]], hands: [[spell('Exile target creature if it has mana value 3 or less.\nCorrupted — Exile that creature instead if its controller has three or more poison counters.')], []], libraries: lib });
    (t.sc.state.players[1] as { poison: number }).poison = poison;
    t.cast(0, 'Test Spell', aimAt(['Test Ox']));
    expect(where(t, 'Test Ox')).toStrictEqual([zone]);
  });
  it.each([[ant, 1], [creature('Test Ox', '{4}{G}', 5, 5), 2]] as const)('one creature card, or two', (mine, n) => {
    const t = playedWhole({ battlefield: [[mine], []], hands: [[spell('Reveal the top four cards of your library. You may put a creature card from among them into your hand. Put the rest into your graveyard.\nFerocious — If you control a creature with power 4 or greater, put up to two creature cards from among the revealed cards into your hand instead of one.')], []], libraries: [[bee, cow, ...deck], deck] });
    t.cast(0, 'Test Spell', want('Test Bee', 'Test Cow'));
    expect(t.hand(0)).toHaveLength(n);
  });
  it.each([[ant, 1], [creature('Test Goat', '{G}', 1, 1, { subtypes: ['Goat'] } as never), 2]] as const)('one of the creatures that fought given up, or two', (mine, n) => {
    const t = playedWhole({ battlefield: [[elk, creature('Test Yak', '{G}', 2, 2), mine, basic('Swamp')], [cow, creature('Test Ox', '{4}{G}', 5, 5), bee]], hands: [[spell('Target opponent sacrifices a creature of their choice that attacked or blocked this turn. If you control a Goat, that player sacrifices two of those creatures of their choice instead.')], []], libraries: lib });
    fight(t, [['Test Elk', 1], ['Test Yak', 1]], [['Test Cow', 'Test Elk'], ['Test Ox', 'Test Yak']]);
    while (t.sc.state.turn.step !== 'main2') t.d.pass(t.sc.state.turn.priority as 0);
    t.cast(0, 'Test Spell');
    expect(where(t, 'Test Cow', 'Test Ox').filter((z) => z === 'graveyard')).toHaveLength(n);
    expect(where(t, 'Test Bee')).toStrictEqual(['battlefield']);
  });
  it('a spell paid for with less than its mana value (CR 601.2h)', () => {
    const t = playedWhole({ hands: [[readCard('Test Free', 'Instant', '{3}{G}', 'If you control a creature, you may cast this spell without paying its mana cost.\nDraw a card.')], [readCard('Test No', 'Instant', '{U}', 'Counter target spell. If the amount of mana spent to cast that spell was less than its mana value, you draw a card.')]], battlefield: [[ant], []], libraries: lib });
    t.put(0, 'Test Free', (p) => (p.body.k === 'modes' ? { k: 'modes', modes: [p.body.texts.length - 1] } : undefined));
    const paid = t.sc.state.objects[t.sc.state.zones.stack[0] as string]?.stack?.paid.mana?.length ?? 0;
    t.d.pass(0);
    t.cast(1, 'Test No');
    expect(t.hand(1)).toHaveLength(paid < 4 ? 1 : 0);
  });
  it('the Equipment of what is destroyed is yours', () => {
    const t = playedWhole({ battlefield: [[], [cow, readCard('Test Sword', 'Artifact — Equipment', '{1}', 'Equipped creature gets +1/+1.\nEquip {0}')]], hands: [[spell("Destroy target nonblack creature. It can't be regenerated. You gain control of all Equipment that were attached to it.")], []], libraries: lib });
    t.sc.find('Test Sword').attachedTo = { obj: t.sc.id('Test Cow') };
    t.cast(0, 'Test Spell', aimAt(['Test Cow']));
    expect([chars(t.sc.state, t.sc.lib, t.sc.id('Test Sword')).controller, ...where(t, 'Test Cow', 'Test Sword')]).toStrictEqual([0, 'graveyard', 'battlefield']);
  });
});

describe('that player', () => {
  it.each([3, 0])('who has more life sends it back to the hand (CR 608.2c)', (lead) => {
    const t = playedWhole({ hands: [[spell("Test Spell deals 4 damage to target player or planeswalker. Then if that player or that planeswalker's controller has more life than you, return Test Spell to its owner's hand.")], []], libraries: lib });
    (t.sc.state.players[1] as { life: number }).life = 42 + lead;
    t.cast(0, 'Test Spell', aimAt([1]));
    expect(where(t, 'Test Spell')).toStrictEqual([lead === 3 ? 'hand' : 'graveyard']);
  });
  it('gains no life this turn', () => {
    const t = playedWhole({ hands: [[spell("Test Spell deals 4 damage to target player or planeswalker. The damage can't be prevented. If that player or that planeswalker's controller would gain life this turn, that player gains no life instead.")], [spark]], libraries: lib });
    t.cast(0, 'Test Spell', aimAt([1]));
    t.d.pass(0);
    t.cast(1, 'Test Spark');
    expect(t.life(1)).toBe(36);
  });
});

describe('the rest', () => {
  it('a counter on either of them, and another', () => {
    const t = playedWhole({ graveyards: [[ant, bee], []], hands: [[spell('Return up to two target creature cards with total mana value 3 or less from your graveyard to the battlefield. Put a deathtouch counter on either of them. Then put a menace counter on either of them.')], []], libraries: lib });
    let n = 0;
    t.cast(0, 'Test Spell', both(aimAt(['Test Ant', 'Test Bee']), (p, x) => (p.body.k === 'chooseObjects' ? want(n++ === 0 ? 'Test Ant' : 'Test Bee')(p, x) : undefined)));
    expect([countersOf(t, 'Test Ant', 'deathtouch'), countersOf(t, 'Test Bee', 'menace'), countersOf(t, 'Test Ant', 'menace')]).toStrictEqual([1, 1, 0]);
  });
  it('tapped and untapped change places', () => {
    const t = playedWhole({ battlefield: [[ant], [cow]], hands: [[spell('Simultaneously untap all tapped creatures and tap all untapped creatures.')], []], libraries: lib });
    t.sc.find('Test Ant').status.tapped = true;
    t.cast(0, 'Test Spell');
    expect([on(t, 'Test Ant'), on(t, 'Test Cow')]).toStrictEqual([false, true]);
  });
  it('damage for the lands they have more, and as many Treasures', () => {
    const t = playedWhole({ battlefield: [[basic('Swamp')], [basic('Forest'), basic('Forest'), basic('Forest')]], hands: [[spell('Test Spell deals damage to each opponent who controls more lands than you equal to the difference. Then create a number of Treasure tokens equal to the damage dealt this way.')], []], libraries: lib });
    t.cast(0, 'Test Spell');
    expect([t.life(1), t.names(t.sc.state.zones.battlefield).filter((x) => x === 'Treasure').length]).toStrictEqual([38, 2]);
  });
  it('cards exiled down to four', () => {
    const t = playedWhole({ battlefield: [[], [cow]], hands: [[spell('Destroy target creature. If its controller has more than four cards in hand, they exile cards from their hand equal to the difference.')], [...deck.slice(0, 6)]], libraries: lib });
    t.cast(0, 'Test Spell', aimAt(['Test Cow']));
    expect([t.hand(1).length, t.sc.state.zones.exile.length]).toStrictEqual([4, 2]);
  });
  it('both players destroy lands', () => {
    const t = playedWhole({ battlefield: [[basic('Swamp'), basic('Swamp'), ant], [basic('Forest'), basic('Forest'), basic('Forest')]], hands: [[spell('You destroy two lands you control, then target opponent destroys two lands they control. Then Test Spell deals 4 damage to each creature.')], []], libraries: lib });
    t.cast(0, 'Test Spell');
    expect(t.names(t.sc.state.zones.battlefield)).toStrictEqual(['Forest']);
  });
  it('the creatures of one player and of another (CR 115.3)', () => {
    const t = playedWhole({ battlefield: [[ant], [cow, bee]], hands: [[spell('Draw a card for each creature target player controls, then draw a card for each creature another target player controls.')], []], libraries: lib });
    t.cast(0, 'Test Spell', aimAt([1], [0]));
    expect(t.hand(0)).toHaveLength(3);
  });
  it('a land and an Elf from among them', () => {
    const t = playedWhole({ hands: [[spell('Reveal the top three cards of your library. You may put up to one land card from among them onto the battlefield tapped and up to one Elf card from among them into your hand. Put the rest on the bottom of your library in a random order.')], []], libraries: [[creature('Test Elf', '{G}', 1, 1, { subtypes: ['Elf'] } as never), basic('Swamp'), ant, ...deck], deck] });
    t.cast(0, 'Test Spell', want('Test Elf', 'Swamp'));
    expect([on(t, 'Swamp'), ...where(t, 'Swamp', 'Test Elf', 'Test Ant')]).toStrictEqual([true, 'battlefield', 'hand', 'library']);
  });
  it('each target becomes a copy of the creature chosen', () => {
    const t = playedWhole({ battlefield: [[ant, bee], [cow]], hands: [[spell('Choose a creature on the battlefield. Any number of target creatures you control each become a copy of that creature until end of turn.')], []], libraries: lib });
    t.cast(0, 'Test Spell', both(aimAt(['Test Ant', 'Test Bee']), want('Test Cow')));
    expect(t.sc.state.zones.battlefield.map((id) => chars(t.sc.state, t.sc.lib, id).name)).toStrictEqual(['Test Cow', 'Test Cow', 'Test Cow']);
  });
});
