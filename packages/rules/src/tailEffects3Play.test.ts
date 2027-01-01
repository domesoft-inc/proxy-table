// Wordings one to four cards print: read, and one game with an invented card for each construct.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import type { PlayTable } from './testing/play.js';
import { aimAt, blockChoices, countersOf, fight, pick, playedWhole, readCard, readings, say, written } from './testing/play.js';
import { advance } from './testing/advance.js';
import { basic, creature } from './testing/scenario.js';

const deck = Array.from({ length: 12 }, () => basic('Forest'));
const ant = creature('Test Ant', '{G}', 1, 1);
const cow = creature('Test Cow', '{G}', 3, 3);
const spell = (text: string, cost = '{B}') => readCard('Test Spell', 'Sorcery', cost, text);
const host = (text: string) => readCard('Test Host', 'Artifact', '{1}', text);
const body = (text: string, pt = '2/2') => readCard('Test Host', 'Creature — Bear', '{1}', text, pt);
const where = (t: PlayTable, name: string): string => t.sc.find(name).zone;
const size = (t: PlayTable, name: string): (number | null)[] => { const c = chars(t.sc.state, t.sc.lib, t.sc.id(name)); return [c.power, c.toughness]; };

describe('read', () => {
  it.each([
    'Look at the top four cards of your library. Put one of them into your hand and the rest into your graveyard. You gain life equal to the greatest power among creature cards put into your graveyard this way.',
    "Search target opponent's library for an instant or sorcery card. You may cast that card without paying its mana cost. Then that player shuffles.",
    "Choose target permanent an opponent controls. Search that player's library for a card with the same name and put it onto the battlefield under your control. Then that player shuffles.",
    "Target creature gets +2/+2 until end of turn. If it's an enchantment creature or legendary creature, instead put a +1/+1 counter on it and it gets +1/+1 until end of turn.",
    'Target creature gets +2/+2 until end of turn. Clash with an opponent. If you win, that creature gets an additional +2/+2 and gains trample until end of turn.',
    "Return target creature card from your graveyard to the battlefield. Then if it isn't your main phase, draw a card.",
    'Put target creature on top of its owner\'s library, then fateseal 2.',
  ])('%s', (text) => expect(readings(written('Test Spell', 'Sorcery', '{B}', text))).toEqual(['understood']));
  it.each([
    "Kicker {R}\n~ deals 2 damage to any target. If this spell was kicked, that creature can't be regenerated this turn and if it would die this turn, exile it instead.",
    'Kicker {1}\nPrevent the next 2 damage that would be dealt to any target this turn. If this spell was kicked, prevent the next 4 damage that would be dealt to that permanent or player this turn instead.',
    'Kicker {1}{G}\nTarget creature gains trample until end of turn. Whenever that creature deals combat damage this turn, if this spell was kicked, you gain life equal to that damage.',
  ])('%s', (text) => expect(readings(written('Test Spell', 'Instant', '{B}', text))).toEqual(['understood', 'understood']));
  it('not how many targets there are by what another target controls: X was always 0 (CR 601.2c)', () => {
    expect(readings(written('Test Spell', 'Sorcery', '{B}', 'Return up to X target cards from your graveyard to your hand, where X is the number of black permanents target opponent controls as you cast this spell.'))).toEqual(['none']);
  });
  it('of permanents', () => {
    expect(readings(written('Test Host', 'Creature — Bear', '{B}', 'Pay 1 life: Until end of turn, whenever target creature you control deals combat damage to a creature, destroy the damaged creature.', { pt: '1/1' }))).toEqual(['understood']);
    expect(readings(written('Test Host', 'Creature — Bear', '{B}', "{1}: ~ deals 1 damage to target creature that's blocking it.", { pt: '1/1' }))).toEqual(['understood']);
    expect(readings(written('Test Host', 'Legendary Planeswalker — Test', '{B}', "[+1]: Create an X/X green Horror creature token, where X is ~'s loyalty.", { loyalty: '3' }))).toEqual(['understood']);
  });
});

describe('libraries and hands', () => {
  it('all cards with the chosen name, and the rest exiled', () => {
    const t = playedWhole({ battlefield: [[], []], hands: [[spell('Choose a card name other than a basic land card name. Reveal the top four cards of your library and put all of them with that name into your hand. Exile the rest.')], []], libraries: [[cow, ant, ant, basic('Swamp'), ...deck], deck] });
    t.cast(0, 'Test Spell', (p) => (p.body.k === 'chooseType' ? { k: 'chooseType', type: 'Test Ant' } : undefined));
    expect([t.names(t.hand(0)), where(t, 'Test Cow'), where(t, 'Swamp')]).toStrictEqual([['Test Ant', 'Test Ant'], 'exile', 'exile']);
  });
  it('each player who starts over draws, the other does not', () => {
    const t = playedWhole({ battlefield: [[], []], hands: [[spell('Each player may shuffle their hand and graveyard into their library, then each player who does draws seven cards.'), ant], [cow]], graveyards: [[], [basic('Swamp')]], libraries: [deck, deck] });
    t.cast(0, 'Test Spell', (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: p.seat === 0 } : undefined));
    expect([t.hand(0).length, t.names(t.hand(1)), where(t, 'Swamp')]).toStrictEqual([7, ['Test Cow'], 'graveyard']);
  });
  it('chosen cards stay in the graveyard, the rest is exiled', () => {
    const t = playedWhole({ battlefield: [[host('Sacrifice ~: Each opponent chooses two cards in their graveyard and exiles the rest.')], []], graveyards: [[basic('Plains')], [ant, cow, basic('Swamp'), basic('Island')]], libraries: [deck, deck] });
    t.activate(0, 'Test Host', 0, (p, x) => (p.seat === 1 ? pick('Test Ant', 'Swamp')(p, x) : undefined));
    expect(['Test Ant', 'Swamp', 'Test Cow', 'Island', 'Plains'].map((n) => where(t, n))).toStrictEqual(['graveyard', 'graveyard', 'exile', 'exile', 'graveyard']);
  });
  it('up to two cards kept in hand, the rest shuffled away', () => {
    const t = playedWhole({ battlefield: [[], []], hands: [[spell('Each player chooses up to two cards in their hand, then shuffles the rest into their library.'), ant], [cow, basic('Swamp'), basic('Island')]], libraries: [deck, deck] });
    t.cast(0, 'Test Spell', (p, x) => (p.seat === 1 ? pick('Test Cow', 'Island')(p, x) : pick('Test Ant')(p, x)));
    expect([t.names(t.hand(0)), t.names(t.hand(1)).sort(), where(t, 'Swamp')]).toStrictEqual([['Test Ant'], ['Island', 'Test Cow'], 'library']);
  });
});

describe('each player', () => {
  it('sacrifices as many as they control of something else', () => {
    const white = readCard('Test Lamb', 'Creature — Sheep', '{W}', 'Vigilance', '1/1');
    const t = playedWhole({ battlefield: [[basic('Plains'), ant], [white, basic('Plains'), basic('Plains'), cow]], hands: [[spell('Each player sacrifices a Plains or a white permanent of their choice for each white permanent they control.')], []], libraries: [deck, deck] });
    t.cast(0, 'Test Spell', (p, x) => (p.seat === 1 ? pick('Plains')(p, x) : undefined));
    const left = (seat: number): number => t.sc.state.zones.battlefield.filter((id) => chars(t.sc.state, t.sc.lib, id).controller === seat).length;
    expect([left(0), left(1)]).toStrictEqual([2, 3]);
  });
  it('may activate it on their own turn only (CR 602.2)', () => {
    const t = playedWhole({ battlefield: [[host('Pay 5 life: Destroy ~. Any player may activate this ability but only during their turn.')], []], libraries: [deck, deck] });
    expect(() => t.activate(1, 'Test Host', 0)).toThrow();
    advance(t, (s) => s.turn.active === 1 && s.turn.step === 'main1');
    expect(() => t.activate(0, 'Test Host', 0)).toThrow();
    t.activate(1, 'Test Host', 0);
    expect([where(t, 'Test Host'), t.life(1)]).toStrictEqual(['graveyard', 35]);
  });
});

describe('creatures', () => {
  it('hexproof from the color chosen, and that color (CR 702.11d)', () => {
    const t = playedWhole({ battlefield: [[body('{0}: Until end of turn, ~ becomes the color of your choice and gains hexproof from that color.')], []], hands: [[], [readCard('Red Word', 'Instant', '{R}', 'Destroy target creature.'), readCard('Black Word', 'Instant', '{B}', 'Destroy target creature.')]], libraries: [deck, deck] });
    t.activate(0, 'Test Host', 0, (p) => (p.body.k === 'chooseColor' ? { k: 'chooseColor', color: 'R' } : undefined));
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Test Host')).colors).toStrictEqual(['R']);
    t.d.pass(0);
    expect(() => t.cast(1, 'Red Word', aimAt(['Test Host']))).toThrow();
    t.cast(1, 'Black Word', aimAt(['Test Host']));
    expect(where(t, 'Test Host')).toBe('graveyard');
  });
  it("can't be blocked by that color", () => {
    const green = creature('Test Elk', '{G}', 1, 1);
    const t = playedWhole({ battlefield: [[body("{0}: Choose a color. ~ gains hexproof from that color until end of turn and can't be blocked by creatures of that color this turn.")], [green]], libraries: [deck, deck] });
    t.activate(0, 'Test Host', 0, (p) => (p.body.k === 'chooseColor' ? { k: 'chooseColor', color: 'G' } : undefined));
    expect(Object.values(blockChoices(t, [['Test Host', 1]])).flat()).toStrictEqual([]);
  });
  it.each([[true, 2], [false, 0]])('dies under your control: %s', (mine, n) => {
    const t = playedWhole({ battlefield: [mine ? [ant] : [], mine ? [] : [ant]], hands: [[spell('Target creature gets +1/-1 until end of turn. When it dies under your control this turn, draw two cards.')], []], libraries: [deck, deck] });
    t.cast(0, 'Test Spell', aimAt(['Test Ant']));
    expect([where(t, 'Test Ant'), t.hand(0).length]).toStrictEqual(['graveyard', n]);
  });
  it.each([[7, 'graveyard'], [6, 'battlefield']] as const)('destroyed instead with %s cards, and not regenerated', (cards, goes) => {
    const shielded = readCard('Test Troll', 'Creature — Troll', '{G}', '{0}: Regenerate ~.', '2/2');
    const t = playedWhole({ battlefield: [[shielded], []], graveyards: [deck.slice(0, cards), []], hands: [[spell("Target nonblack creature gets -1/-1 until end of turn.\nThreshold — If there are seven or more cards in your graveyard, instead destroy that creature. It can't be regenerated.")], []], libraries: [deck, deck] });
    t.activate(0, 'Test Troll', 0);
    t.cast(0, 'Test Spell', aimAt(['Test Troll']));
    expect(where(t, 'Test Troll')).toBe(goes);
    if (goes === 'battlefield') expect(size(t, 'Test Troll')).toStrictEqual([1, 1]);
  });
  it.each([[true, 43], [false, 40]])('kicked %s: life for its combat damage', (kicked, life) => {
    const t = playedWhole({ battlefield: [[cow], []], hands: [[spell('Kicker {G}\nTarget creature gains trample until end of turn. Whenever that creature deals combat damage this turn, if this spell was kicked, you gain life equal to that damage.')], []], libraries: [deck, deck] });
    t.cast(0, 'Test Spell', say(kicked));
    fight(t, [['Test Cow', 1]]);
    expect(t.life(0)).toBe(life);
  });
  it('a card of yours in exile with such a counter', () => {
    const t = playedWhole({ battlefield: [[host('{0}: Put all exiled cards you own with intel counters on them into your hand.')], []], hands: [[spell('Exile the top two cards of your library. Put an intel counter on each of them.')], []], libraries: [[ant, cow, ...deck], deck] });
    t.cast(0, 'Test Spell');
    expect(countersOf(t, 'Test Ant', 'intel')).toBe(1);
    t.activate(0, 'Test Host', 0);
    expect(t.names(t.hand(0)).sort()).toStrictEqual(['Test Ant', 'Test Cow']);
  });
});
