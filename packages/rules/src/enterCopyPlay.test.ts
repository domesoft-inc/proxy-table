// "You may have ~ enter as a copy of ..." (CR 614.1c, 614.12, 707.5, 707.9) read and played: the copy is
// settled before anything about how the permanent enters is applied, so the copied card's own
// "enters tapped", counters, loyalty and choices are done, and its enters trigger triggers.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import type { Derived } from './state.js';
import type { CardSpec } from './testing/scenario.js';
import { basic, placed } from './testing/scenario.js';
import { aimAt, both, countNamed, pick, playTable, readCard, readings, written, type Chooser } from './testing/play.js';

const COPY = 'You may have Test Mirror enter as a copy of any creature on the battlefield';
const mirror = (text = COPY + '.', cost = '{3}{U}'): ReturnType<typeof readCard> => written('Test Mirror', 'Creature — Shapeshifter', cost, text, { pt: '0/0' });
const elf = readCard('Test Elf', 'Creature — Elf', '{1}{G}', '', '2/2');
const late = readCard('Test Sloth', 'Creature — Bear', '{4}{G}', 'Test Sloth enters tapped with two +1/+1 counters on it.', '3/3');
const herald = readCard('Test Herald', 'Creature — Human', '{2}{W}', 'When Test Herald enters, you gain 3 life.', '1/4');
const legend = readCard('Test Captain', 'Legendary Creature — Human Soldier', '{2}{W}', '', '3/3');
const walker = readCard('Test Wanderer', 'Planeswalker — Test', '{3}', '+1: You gain 1 life.', '4');

type T = ReturnType<typeof playTable>;
/** Casts the copier and answers what it copies (null for nothing); the permanent it became. */
const enters = (t: T, name: string | null, more: Chooser = () => undefined): Derived => {
  t.cast(0, 'Test Mirror', both(more, name === null ? (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: [] } : undefined) : pick(name)));
  return last(t);
};
const last = (t: T): Derived => chars(t.sc.state, t.sc.lib, t.sc.state.zones.battlefield[t.sc.state.zones.battlefield.length - 1] as string);
const table = (text: string | undefined, theirs: readonly CardSpec[], mine: readonly CardSpec[] = []): T =>
  playTable({ battlefield: [[...mine.map((c) => placed(c, c.card.loyalty ? { counters: { loyalty: 4 } } : {}))], theirs.map((c) => placed(c, {}))], hands: [[mirror(text)], []] });

describe('playing', () => {
  it('is the copy, and is not put into a graveyard as a 0/0', () => {
    const t = table(undefined, [elf]);
    expect(enters(t, 'Test Elf')).toMatchObject({ name: 'Test Elf', power: 2, toughness: 2, controller: 0, tapped: false });
  });
  it('entering together with others, those others cannot be copied: they are not there yet (CR 614.12a)', () => {
    const all = readCard('Test Rising', 'Sorcery', '{4}', 'Return all creature cards from your graveyard to the battlefield.');
    const make = (theirs: readonly CardSpec[]): T => playTable({ battlefield: [[], [...theirs]], hands: [[all], []], graveyards: [[mirror(), elf, legend], []] });
    // Only what was on the battlefield before is offered.
    const t = make([herald]);
    t.cast(0, 'Test Rising', pick('Test Herald'));
    const ask = t.asked.find((p) => p.body.k === 'chooseObjects');
    expect(ask?.body.k === 'chooseObjects' && t.names(ask.body.from)).toStrictEqual(['Test Herald']);
    expect(['Test Herald', 'Test Elf', 'Test Captain'].map((n) => t.sc.state.zones.battlefield.filter((id) => chars(t.sc.state, t.sc.lib, id).name === n).length)).toStrictEqual([2, 1, 1]);
    // With nothing there before, there is nothing to choose, and it goes to the graveyard as a 0/0.
    const alone = make([]);
    alone.cast(0, 'Test Rising');
    expect(alone.asked.filter((p) => p.body.k === 'chooseObjects')).toHaveLength(0);
    expect(alone.sc.find('Test Mirror').zone).toBe('graveyard');
    expect(alone.sc.find('Test Elf').zone).toBe('battlefield');
  });
  it('enters as itself when nothing is chosen, and is not asked with nothing to copy', () => {
    const t = table(undefined, [elf]);
    enters(t, null);
    expect(t.sc.state.zones.graveyard[0]).toHaveLength(1);
    const alone = table(undefined, []);
    alone.cast(0, 'Test Mirror');
    expect(alone.asked.filter((p) => p.body.k === 'chooseObjects')).toHaveLength(0);
    expect(alone.sc.state.zones.graveyard[0]).toHaveLength(1);
  });
  it("does what the copied card says of its own entering: tapped, with counters (CR 614.12)", () => {
    const t = table(undefined, [late]);
    expect(enters(t, 'Test Sloth')).toMatchObject({ name: 'Test Sloth', tapped: true, power: 5, toughness: 5, counters: { '+1/+1': 2 } });
  });
  it('triggers what the copied card has on entering, and what others have on such a permanent', () => {
    const watcher = readCard('Test Watcher', 'Creature — Human', '{W}', 'Whenever another Human you control enters, you gain 1 life.', '1/1');
    const t = table(undefined, [herald], [watcher]);
    enters(t, 'Test Herald');
    expect(t.life(0)).toBe(44);
  });
  it('meets what others say of permanents entering as what it became (CR 616.1)', () => {
    const sorry = readCard('Test Toll', 'Enchantment', '{W}', 'Elves your opponents control enter tapped.');
    const t = table(undefined, [elf, sorry]);
    expect(enters(t, 'Test Elf').tapped).toBe(true);
  });
  it('makes the choice the copied card asks for as it enters', () => {
    const painter = readCard('Test Painter', 'Creature — Human', '{2}', 'As Test Painter enters, choose a color.', '1/3');
    const t = table(undefined, [painter]);
    enters(t, 'Test Painter');
    expect(t.asked.some((p) => p.body.k === 'chooseColor')).toBe(true);
  });
  it('enters with the loyalty of a copied planeswalker, and the counter of its kind only', () => {
    const text = "You may have Test Mirror enter as a copy of a creature or planeswalker you control, except it enters with an additional +1/+1 counter on it if it's a creature, it enters with an additional loyalty counter on it if it's a planeswalker, and it isn't legendary.";
    const own = { ...walker, card: { ...walker.card, loyalty: '4' } };
    const t = table(text, [], [own, legend]);
    expect(enters(t, 'Test Wanderer').counters).toEqual({ loyalty: 5 });
    const u = table(text, [], [own, legend]);
    expect(enters(u, 'Test Captain')).toMatchObject({ counters: { '+1/+1': 1 }, supertypes: [] });
    expect(countNamed(u, 'Test Captain')).toBe(2);   // not legendary, so both stay (CR 704.5j)
  });
  it('keeps its name and takes types and abilities besides (CR 707.9b)', () => {
    const t = table(COPY + ", except his name is Test Mirror, he's a legendary Rogue in addition to his other types and he has menace.", [elf]);
    const d = enters(t, 'Test Elf');
    expect(d).toMatchObject({ name: 'Test Mirror', supertypes: ['legendary'], subtypes: ['Elf', 'Rogue'], power: 2 });
    expect(d.keywords).toContain('menace');
  });
  it('has the size an added ability defines, not the copied one (CR 707.9d)', () => {
    const t = playTable({
      battlefield: [[placed(basic('Forest'), {}), placed(basic('Forest'), {}), placed(basic('Island'), {}), placed(basic('Swamp'), {})], [placed(elf, {})]],
      hands: [[mirror(COPY + ', except it isn\'t legendary and it has "This creature\'s power and toughness are each equal to the number of differently named lands you control."')], []],
    });
    expect(enters(t, 'Test Elf')).toMatchObject({ name: 'Test Elf', power: 3, toughness: 3 });
  });
  it('enters with X more counters, X being that of its spell (CR 107.3m)', () => {
    const t = playTable({ battlefield: [[], [placed(elf, {})]], hands: [[mirror(COPY + ', except it enters with X additional +1/+1 counters on it.', '{X}{G}{U}')], []] });
    expect(enters(t, 'Test Elf', (p) => (p.body.k === 'x' ? { k: 'x', x: 3 } : undefined))).toMatchObject({ power: 5, counters: { '+1/+1': 3 } });
  });
  it('copies a card from a graveyard, only one that died this turn when it says so', () => {
    const kill = readCard('Test Bolt', 'Instant', '{R}', 'Destroy target creature.');
    const t = playTable({ battlefield: [[placed(elf, {})], []], graveyards: [[herald], []], hands: [[kill, mirror('You may have Test Mirror enter as a copy of any creature card in your graveyard that was put there from the battlefield this turn.')], []] });
    t.cast(0, 'Test Bolt', aimAt(['Test Elf']));
    expect(enters(t, 'Test Elf').name).toBe('Test Elf');
    const asked = t.asked.filter((p) => p.body.k === 'chooseObjects').pop();
    expect(asked?.body.k === 'chooseObjects' && asked.body.from).toHaveLength(1);
  });
  it('is itself again at end of turn when it became the copy only until then', () => {
    const orb = readCard('Test Mirror', 'Artifact', '{3}', 'As Test Mirror enters, you may have it become a copy of any creature on the battlefield until end of turn, except it has haste.');
    const t = playTable({ battlefield: [[], [placed(elf, {})]], hands: [[orb], []], libraries: [[basic('Forest'), basic('Forest')], [basic('Forest'), basic('Forest')]] });
    const d = enters(t, 'Test Elf');
    expect(d.name).toBe('Test Elf');
    expect(d.keywords).toContain('haste');
    t.d.run((s) => s.turn.active === 1);
    expect(chars(t.sc.state, t.sc.lib, d.id)).toMatchObject({ name: 'Test Mirror', types: ['artifact'] });
  });
  it('is a card again once it has left, and a token copy of it chooses for itself', () => {
    const t = table(undefined, [elf]);
    const clone2 = readCard('Test Echo', 'Sorcery', '{U}', "Create a token that's a copy of target creature you control.");
    const u = playTable({ battlefield: [[placed(readCard('Test Mirror', 'Creature — Shapeshifter', '{3}{U}', COPY + '.', '1/1'), {})], [placed(late, {})]], hands: [[clone2], []] });
    u.cast(0, 'Test Echo', both(aimAt(['Test Mirror']), pick('Test Sloth')));
    expect(last(u)).toMatchObject({ name: 'Test Sloth', kind: 'token', tapped: true, counters: { '+1/+1': 2 } });
    const id = enters(t, 'Test Elf').id;
    t.d.act(0, { t: 'fix', op: { op: 'move', obj: id, to: 'hand', pos: 'top', controller: null, tapped: false } });
    expect(t.names(t.hand(0))).toEqual(['Test Mirror']);
  });
});
