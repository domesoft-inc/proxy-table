// What a permanent has exiled over time (CR 607.2a): all of it put away at once, one of it picked or
// taken at random, how many there are, also once the permanent has left (CR 113.7a).
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import type { CardSpec } from './testing/scenario.js';
import { pick, playTable, read, readings, written } from './testing/play.js';

type Table = ReturnType<typeof playTable>;

const EXILES = 'Whenever you cast an artifact spell, exile all creature cards from all graveyards.\n';
const vault = (text: string, artifact = false): CardSpec => read(written('Test Vault', artifact ? 'Artifact Creature — Golem' : 'Creature — Golem', '{3}', EXILES + text, { pt: '2/2' }));
const beast = (name: string, pt = '1/1', type = 'Creature — Bear'): CardSpec => written(name, type, '{1}', '', { pt });
const coin = written('Test Coin', 'Artifact', '{0}', '');
const boon = written('Test Boon', 'Instant', '{0}', 'You gain 1 life.');
const doom = written('Test Doom', 'Instant', '{0}', 'Destroy target Golem.');

/** The vault with these two cards exiled: one of each player's. */
function filled(text: string, mine = beast('Mine', '4/5'), theirs = beast('Theirs', '3/3')): Table {
  const t = playTable({ battlefield: [[vault(text)], []], hands: [[coin, boon, doom], []], graveyards: [[mine], [theirs]], libraries: [[beast('A'), beast('B'), beast('C')], [beast('D')]] });
  t.cast(0, 'Test Coin');
  expect(t.names(t.sc.state.zones.exile).sort()).toStrictEqual(['Mine', 'Theirs']);
  return t;
}
const names = (t: Table, seat: number): string[] => t.names(t.sc.state.zones.battlefield.filter((id) => t.sc.state.objects[id]?.controller === seat)).sort();
const yard = (t: Table, seat: number): string[] => t.names(t.sc.state.zones.graveyard[seat] ?? []).sort();

describe('when it leaves, all it exiled goes back', () => {
  it.each([
    ['each player returns to the battlefield all cards they own exiled with it'],
    ["put each permanent card exiled with it onto the battlefield under the control of that card's owner"],
  ])('%s', (does) => {
    const t = filled('When this creature leaves the battlefield, ' + does + '.');
    t.cast(0, 'Test Doom');
    expect(names(t, 0)).toContain('Mine');
    expect(names(t, 1)).toStrictEqual(['Theirs']);
  });
  it.each([['each player returns to their hand all cards they own exiled with it'], ["put each card exiled with it into its owner's hand"], ["put the cards exiled with it into their owner's hand"]])('%s', (does) => {
    const t = filled('When this creature leaves the battlefield, ' + does + '.');
    t.cast(0, 'Test Doom');
    expect(t.names(t.hand(0))).toContain('Mine');
    expect(t.names(t.hand(1))).toStrictEqual(['Theirs']);
  });
  it('into the graveyards', () => {
    const t = filled("When this creature leaves the battlefield, put all cards exiled with it into their owners' graveyards.");
    t.cast(0, 'Test Doom');
    expect(yard(t, 0)).toContain('Mine');
    expect(yard(t, 1)).toStrictEqual(['Theirs']);
  });
});

describe('how many there are', () => {
  it('"where X is the number of creature cards exiled with this creature"', () => {
    const t = filled('Whenever you gain life, each opponent loses X life, where X is the number of creature cards exiled with this creature.');
    t.cast(0, 'Test Boon');
    expect(t.life(1)).toBe(38);
  });
  it('also once it has left the battlefield (CR 113.7a)', () => {
    const t = filled('When this creature dies, draw a card for each card exiled with it.');
    const before = t.hand(0).length;
    t.cast(0, 'Test Doom');
    expect(t.hand(0)).toHaveLength(before - 1 + 2);
  });
  it('"if there are cards exiled with it, put them into ...": "them" is those cards, not the creature', () => {
    const t = filled("Whenever you gain life, if there are cards exiled with this creature, put them into their owner's graveyard.");
    expect(t.sc.state.zones.exile.length).toBeGreaterThan(0);
    t.cast(0, 'Test Boon');
    expect([t.sc.state.zones.exile.length, t.sc.find('Test Vault').zone]).toStrictEqual([0, 'battlefield']);
  });
  it('"each other card exiled with it", right after several were exiled: none of those (CR 608.2c)', () => {
    const t = playTable({ battlefield: [[vault("Whenever you gain life, exile all creatures you don't control. Return each other card exiled with this creature to its owner's hand.")], [beast('Late A'), beast('Late B')]],
      hands: [[coin, boon], []], graveyards: [[beast('Early')], []] });
    t.cast(0, 'Test Coin');
    t.cast(0, 'Test Boon');
    expect(t.names(t.hand(0))).toStrictEqual(['Early']);
    expect(t.names(t.sc.state.zones.exile).sort()).toStrictEqual(['Late A', 'Late B']);
  });
  it('is not read where a permanent might be asked "other than which"', () => {
    expect(readings(written('Test Vault', 'Creature — Golem', '{3}', EXILES + "Whenever you gain life, return each other card exiled with this creature to the battlefield under its owner's control.", { pt: '2/2' }))).not.toStrictEqual(['understood', 'understood']);
  });
});

describe('one of them (CR 608.2d)', () => {
  it('to become a copy of', () => {
    const t = filled('Whenever you gain life, this creature becomes a copy of a creature card exiled with it until end of turn.');
    const id = t.sc.id('Test Vault');
    t.cast(0, 'Test Boon', pick('Mine'));
    expect(chars(t.sc.state, t.sc.lib, id)).toMatchObject({ name: 'Mine', power: 4, toughness: 5 });
  });
  it('with nothing exiled it stays what it is', () => {
    const t = playTable({ battlefield: [[vault('Whenever you gain life, this creature becomes a copy of a creature card exiled with it until end of turn.')], []], hands: [[boon], []] });
    t.cast(0, 'Test Boon');
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Test Vault')).name).toBe('Test Vault');
  });
  it('to play this turn: only the one picked', () => {
    const free = (name: string): CardSpec => written(name, 'Creature — Bear', '{0}', '', { pt: '1/1' });
    const t = filled('Whenever you gain life, until end of turn, you may play a card exiled with this creature.', free('Mine'), free('Theirs'));
    t.cast(0, 'Test Boon', pick('Theirs'));
    t.d.act(0, { t: 'cast', obj: t.sc.id('Theirs'), face: 'front' });
    t.settle();
    expect(names(t, 0)).toContain('Theirs');
    expect(() => t.d.act(0, { t: 'cast', obj: t.sc.id('Mine'), face: 'front' })).toThrow();
  });
  it('one to the battlefield, each other to its owner\'s hand', () => {
    const t = filled("Whenever you gain life, return a creature card exiled with this creature to the battlefield under your control. Return each other card exiled with this creature to its owner's hand.");
    t.cast(0, 'Test Boon', pick('Mine'));
    expect(names(t, 0)).toContain('Mine');
    expect(t.names(t.hand(1))).toStrictEqual(['Theirs']);
  });
  it('at random onto the battlefield tapped', () => {
    const t = filled('Whenever you gain life, choose a card at random exiled with this creature and put it onto the battlefield tapped.');
    t.cast(0, 'Test Boon');
    expect(t.sc.state.zones.exile).toHaveLength(1);
    const came = t.sc.state.zones.battlefield.at(-1)!;
    expect(t.sc.state.objects[came]?.status.tapped).toBe(true);
  });
  it('"from among cards you own exiled with it": not another player\'s', () => {
    const free = (name: string): CardSpec => written(name, 'Creature — Ally', '{0}', '', { pt: '1/1' });
    const t = filled('Whenever you gain life, you may cast an Ally spell from among cards you own exiled with this creature.', free('Mine'), free('Theirs'));
    const offered: string[] = [];
    t.cast(0, 'Test Boon', (p, u) => { if (p.body.k === 'chooseObjects') offered.push(...u.names(p.body.from)); return undefined; });
    expect(offered).not.toContain('Theirs');
  });
});
