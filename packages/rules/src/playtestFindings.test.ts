// Four things a browser playtest with real decks showed, here with invented cards:
//  - "you may discard a card. If you do, it deals 1 damage": "it" is the creature whose ability
//    this is, never the card just discarded (CR 608.2c, 608.2h);
//  - a sentence that begins with a condition the compiler cannot read stays whole for the players:
//    what follows its comma is not done on its own (CR 608.2c);
//  - "Flying, <a keyword nobody explained>": the keyword the engine knows still counts (CR 702.1);
//  - a note in the log names the player, not the seat number.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { describe as logLine } from './log.js';
import { aimAt, both, fight, pick, playTable, readings, say, written } from './testing/play.js';

const cutthroat = () => written('Test Cutthroat', 'Creature — Human', '{1}{B}', 'Deathtouch\nWhenever this creature deals combat damage to a player, you may discard a black card. If you do, it deals 1 damage to target creature.', { pt: '1/3' });
const leech = () => ({ ...written('Test Leech', 'Creature — Leech', '{B}', 'Lifelink', { pt: '1/1' }) });
const ox = () => written('Test Ox', 'Creature — Ox', '{2}', '', { pt: '4/4' });
const elder = () => written('Test Elder', 'Creature — Human', '{1}{W}', 'Whenever another creature you control enters, put a +1/+1 counter on target creature you control. If this is the second time this ability resolves, put a +1/+1 counter on each creature you control and draw a card instead.', { pt: '2/2' });
const cub = () => written('Test Cub', 'Creature — Bear', '{1}', '', { pt: '1/1' });
const drake = () => written('Test Drake', 'Creature — Drake', '{3}{U}', 'Flying, Siphon', { pt: '5/7' });
const counters = (t: ReturnType<typeof playTable>, name: string): number => chars(t.sc.state, t.sc.lib, t.sc.id(name)).counters['+1/+1'] ?? 0;

describe('"you may discard a card. If you do, it deals damage" (CR 608.2c)', () => {
  it('the damage comes from the creature, with its deathtouch, and not from the discarded card with its lifelink', () => {
    const black = leech();
    black.card = { ...black.card, colors: ['B'] };
    const t = playTable({ players: 2, hands: [[black], []], battlefield: [[cutthroat()], [ox()]] });
    expect(readings(cutthroat())).toStrictEqual(['understood', 'understood']);
    fight(t, [['Test Cutthroat', 1]], [], both(say(true), pick('Test Leech'), aimAt(['Test Ox'])));
    expect(t.sc.find('Test Leech').zone).toBe('graveyard');
    // Deathtouch from the Cutthroat destroys the 4/4; no lifelink from the discarded card.
    expect(t.sc.find('Test Ox').zone).toBe('graveyard');
    expect(t.life(0)).toBe(40);
    expect(t.life(1)).toBe(39);
  });
});

describe('a sentence with a condition the compiler cannot read (CR 608.2c)', () => {
  it('is left whole for the players: nothing after its comma is done by itself', () => {
    const card = elder();
    expect(readings(card)).toStrictEqual(['none']);
    const ability = card.extra[0];
    const steps = ability?.kind === 'triggered' ? ability.effect.steps : [];
    expect(steps.map((s) => s.op)).toStrictEqual(['manual']);
    expect(steps[0]).toMatchObject({ text: card.card.text });
  });

  it('played: no counter is put by the engine, and the players are shown the line', () => {
    const t = playTable({ players: 2, hands: [[cub()], []], battlefield: [[elder(), ox()], []] });
    t.cast(0, 'Test Cub', aimAt(['Test Ox']));
    expect(counters(t, 'Test Ox')).toBe(0);
    expect(counters(t, 'Test Elder')).toBe(0);
    expect(counters(t, 'Test Cub')).toBe(0);
    expect(t.asked.some((p) => p.body.k === 'resolveByHand')).toBe(true);
  });
});

describe('a keyword list with one keyword nobody explained (CR 702.1)', () => {
  it('keeps the keywords the engine knows and leaves the other unread', () => {
    const card = drake();
    expect(card.extra.map((a) => (a.kind === 'keyword' ? a.kw : a.kind === 'unread' ? 'unread: ' + a.text : a.kind))).toStrictEqual(['flying', 'unread: Siphon']);
    const t = playTable({ players: 2, battlefield: [[card], []] });
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Test Drake')).keywords).toContain('flying');
  });

  it('a line of ordinary words is not taken for a keyword list', () => {
    const odd = written('Test Oddity', 'Creature — Bear', '{1}', 'Flying, draw a card', { pt: '1/1' });
    expect(odd.extra.some((a) => a.kind === 'keyword')).toBe(false);
  });
});

describe('notes in the log', () => {
  it('name the player, not the seat', () => {
    const t = playTable({ players: 2 });
    const note = (text: string) => ({ seq: 0, vis: 'public' as const, e: { k: 'note' as const, text } });
    const line = logLine(t.sc.state, t.sc.lib, note("Seat 2 can't draw cards: a rule in force stops it."), ['Ann', 'Bob']);
    expect(line).toBe("Bob can't draw cards: a rule in force stops it.");
    expect(logLine(t.sc.state, t.sc.lib, note('Seat 3 has no name here.'), ['Ann', 'Bob'])).toBe('Seat 3 has no name here.');
  });
});
