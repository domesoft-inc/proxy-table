// Mana "that a land an opponent controls could produce" and "that a land you control could
// produce" (CR 106.7), from invented card text to the pool: colours only or every type, what the
// lands' abilities would add whatever they cost and whether they are tapped, nothing when there
// is no such land, and lands that look at each other.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { isAutomatic } from './effects.js';
import { readManaAbility } from './mana.js';
import { legalActions } from './engine.js';
import type { Seat } from './state.js';
import { playTable, written, type PlayTable } from './testing/play.js';
import { basic, placed, type CardSpec } from './testing/scenario.js';
import { explainAbility } from './text/explain.js';

const read = (name: string, type: string, text: string): CardSpec => {
  const card = written(name, type, '', text);
  expect(card.extra.map((a) => [a.conf, isAutomatic(a)]), name + ': ' + text).toStrictEqual(card.extra.map(() => ['understood', true]));
  return card;
};
const orchard = (name = 'Borrowed Grove') => read(name, 'Land', '{T}: Add one mana of any color that a land an opponent controls could produce.');
const stone = read('Borrowed Stone', 'Artifact', '{T}: Add one mana of any color that a land an opponent controls could produce.');
const pool = (name = 'Mirror Pond') => read(name, 'Land', '{T}: Add one mana of any type that a land you control could produce.');
const waste = (name = 'Grey Flat') => read(name, 'Land', '{T}: Add {C}.');
const vivid = read('Bright Crag', 'Land', '{T}, Pay 1 life: Add one mana of any color.');
const narrow = read('Narrow Hall', 'Land', '{T}: Add one mana of any color. Spend this mana only to cast creature spells.');

/** What one activation of the first ability of a permanent could add (one entry for each choice; '' is no mana). */
const offers = (t: PlayTable, _seat: Seat, name: string): string[] =>
  (readManaAbility(t.sc.state, t.sc.lib, chars(t.sc.state, t.sc.lib, t.sc.id(name)), 0)?.options ?? []).map((o) => o.join('')).sort();
/** The choices the engine offers the seat for it now. */
const offered = (t: PlayTable, seat: Seat, name: string): number =>
  legalActions(t.sc.state, t.sc.lib, seat).filter((h) => h.action.t === 'manaAbility' && h.action.obj === t.sc.id(name)).length;
const noPool = { pools: ['', ''] };

describe('the reader', () => {
  it('reads both wordings as mana abilities and says them back', () => {
    for (const card of [orchard(), pool()]) {
      const [a] = card.extra;
      expect(a).toMatchObject({ kind: 'activated', mana: true });
      expect(explainAbility(a!)).toBe(card.card.text);
    }
    expect(orchard().extra[0]).toMatchObject({ effect: { steps: [{ op: 'addMana', choices: { lands: 'opponent', of: 'color' }, n: 1 }] } });
    expect(pool().extra[0]).toMatchObject({ effect: { steps: [{ op: 'addMana', choices: { lands: 'you', of: 'type' }, n: 1 }] } });
  });
});

describe("a colour a land an opponent controls could produce (CR 106.7)", () => {
  it('only the colours of their lands, never colourless, and never from your own lands', () => {
    const t = playTable({ ...noPool, battlefield: [[orchard(), stone, basic('Mountain')], [basic('Forest'), basic('Island'), waste()]] });
    expect(offers(t, 0, 'Borrowed Grove')).toStrictEqual(['G', 'U']);
    expect(offers(t, 0, 'Borrowed Stone')).toStrictEqual(['G', 'U']);
    expect(offered(t, 0, 'Borrowed Grove')).toBe(2);
  });

  it('a tapped land and a land whose ability has a cost still count: the effect is looked at, not the cost', () => {
    const t = playTable({ ...noPool, battlefield: [[orchard()], [placed(vivid, { tapped: true })]] });
    expect(offers(t, 0, 'Borrowed Grove')).toStrictEqual(['B', 'G', 'R', 'U', 'W']);
  });

  it('the mana carries no restriction of the land it looked at', () => {
    const t = playTable({ ...noPool, battlefield: [[orchard()], [narrow]] });
    t.d.act(0, { t: 'manaAbility', obj: t.sc.id('Borrowed Grove'), ability: 0, choice: 0 } as never);
    expect(t.sc.state.players[0]!.pool).toMatchObject([{ type: 'W', restriction: null }]);
  });

  it('with no such land it can still be tapped, and makes nothing', () => {
    for (const theirs of [[], [waste()]]) {
      const t = playTable({ ...noPool, battlefield: [[orchard(), basic('Forest')], theirs] });
      t.d.act(0, { t: 'manaAbility', obj: t.sc.id('Borrowed Grove'), ability: 0, choice: null } as never);
      expect(t.sc.find('Borrowed Grove').status.tapped).toBe(true);
      expect(t.sc.state.players[0]!.pool).toStrictEqual([]);
    }
  });

  it('a land that adds mana for each creature its controller has makes none with no creature (CR 106.7)', () => {
    const herd = () => written('Herd Field', 'Land', '', '{T}: Add {G} for each creature you control.');
    expect(herd().extra[0]).toMatchObject({ kind: 'activated', mana: true, conf: 'understood' });
    const none = playTable({ ...noPool, battlefield: [[orchard(), written('Own Beast', 'Creature — Beast', '{2}', '', { pt: '2/2' })], [herd()]] });
    expect(offers(none, 0, 'Borrowed Grove')).toStrictEqual(['']);
    const some = playTable({ ...noPool, battlefield: [[orchard()], [herd(), written('Their Beast', 'Creature — Beast', '{2}', '', { pt: '2/2' })]] });
    expect(offers(some, 0, 'Borrowed Grove')).toStrictEqual(['G']);
  });

  it('a count that compares with the land itself is made with the land in view (CR 106.7)', () => {
    const TEXT = "{T}: Add {G} for each creature you control with power less than ~'s power.";
    const walker = () => written('Herd Walker', 'Land Creature — Beast', '', TEXT, { pt: '3/3' });
    expect(walker().extra[0]).toMatchObject({ kind: 'activated', mana: true, conf: 'understood' });
    const cub = () => written('Their Cub', 'Creature — Beast', '{1}', '', { pt: '1/1' });
    const some = playTable({ ...noPool, battlefield: [[orchard()], [walker(), cub()]] });
    expect(offers(some, 0, 'Borrowed Grove')).toStrictEqual(['G']);
    // Nothing smaller than it: it would add nothing now.
    const none = playTable({ ...noPool, battlefield: [[orchard()], [walker()]] });
    expect(offers(none, 0, 'Borrowed Grove')).toStrictEqual(['']);
  });

  it('in a game of three, any opponent will do', () => {
    const t = playTable({ players: 3, pools: ['', '', ''], battlefield: [[orchard()], [basic('Swamp')], [basic('Plains')]] });
    expect(offers(t, 0, 'Borrowed Grove')).toStrictEqual(['B', 'W']);
  });
});

describe('a type a land you control could produce (CR 106.7)', () => {
  it('colourless is a type: your own lands, colours and colourless alike', () => {
    const t = playTable({ ...noPool, battlefield: [[pool(), basic('Forest'), waste()], [basic('Island')]] });
    expect(offers(t, 0, 'Mirror Pond')).toStrictEqual(['C', 'G']);
  });

  it('two of them alone make nothing', () => {
    const t = playTable({ ...noPool, battlefield: [[pool(), pool('Second Pond')], []] });
    expect(offers(t, 0, 'Mirror Pond')).toStrictEqual(['']);
  });
});

describe('a land whose mana is counted (CR 106.7)', () => {
  const vault = () => read('Counted Vault', 'Land', '{T}: Add {G} for each charge counter on Counted Vault.');

  it('with no counter it would add nothing, so it lends no colour; with one it lends green', () => {
    const t = playTable({ ...noPool, battlefield: [[pool(), vault()], []] });
    expect(offers(t, 0, 'Mirror Pond')).toStrictEqual(['']);
    t.sc.find('Counted Vault').counters.charge = 1;
    expect(offers(t, 0, 'Mirror Pond')).toStrictEqual(['G']);
  });
});

describe('lands that look at each other', () => {
  it('make nothing between themselves, and everything a real land lets one of them make', () => {
    const lone = playTable({ ...noPool, battlefield: [[orchard()], [orchard('Their Grove'), pool()]] });
    expect(offers(lone, 0, 'Borrowed Grove')).toStrictEqual(['']);
    expect(offers(lone, 1, 'Their Grove')).toStrictEqual(['']);
    expect(offers(lone, 1, 'Mirror Pond')).toStrictEqual(['']);
    const t = playTable({ ...noPool, battlefield: [[orchard(), basic('Forest')], [orchard('Their Grove'), pool()]] });
    expect(offers(t, 1, 'Their Grove')).toStrictEqual(['G']);
    expect(offers(t, 0, 'Borrowed Grove')).toStrictEqual(['G']);
    expect(offers(t, 1, 'Mirror Pond')).toStrictEqual(['G']);
  });

  it('a colours-only land does not hand colourless on', () => {
    // Their pond sees their grove; their grove sees my grey flat, which makes only colourless.
    const t = playTable({ ...noPool, battlefield: [[waste()], [orchard('Their Grove'), pool()]] });
    expect(offers(t, 1, 'Mirror Pond')).toStrictEqual(['']);
  });
});

describe('a land whose mana line is paid by hand (issue 64)', () => {
  // Lines the reader leaves to the players: the engine does not carry them out, and still has to say what they could make.
  const rainy = () => written('Rain Field', 'Land', '', '{T}: Add {R} or {G}. Activate only if it is raining.');
  const hat = () => written('Hat Field', 'Land', '', '{T}: Add one mana of the color of your favourite hat.');
  const twice = () => written('Dance Hall', 'Land', '', '{1}, {T}: Add {B}{B}, then do a little dance.');
  const idle = () => written('Idle Field', 'Land', '', '{T}: Do a little dance.');
  const maker = () => written('Seed Field', 'Land', '', '{G}, {T}: Create a token with "{T}: Add {W}." and do a little dance.');
  const payer = () => written('Dance Flat', 'Land', '', '{T}: Add {C}, then you may pay {G} to do a little dance.');
  const gainer = () => written('Dance Moor', 'Land', '', '{T}: Add {B} or {R} and you may pay {G} to do a little dance.');
  const giver = () => written('Rain Hall', 'Land', '', 'Creatures you control have "{T}: Add {W}." as long as it is raining.');

  it('the lines are by hand', () => {
    for (const card of [rainy(), hat(), twice(), idle(), maker(), giver(), payer(), gainer()]) expect(card.extra.map((a) => a.conf), card.card.name).toStrictEqual(['none']);
  });

  it('the mana its line names counts, whatever else the line says: not none', () => {
    const t = playTable({ ...noPool, battlefield: [[orchard()], [rainy()]] });
    expect(offers(t, 0, 'Borrowed Grove')).toStrictEqual(['G', 'R']);
    const b = playTable({ ...noPool, battlefield: [[orchard()], [twice()]] });
    expect(offers(b, 0, 'Borrowed Grove')).toStrictEqual(['B']);
  });

  it('a line that does not name its mana: the player picks among every colour, or every type', () => {
    const t = playTable({ ...noPool, battlefield: [[orchard(), pool(), hat()], [hat()]] });
    expect(offers(t, 0, 'Borrowed Grove')).toStrictEqual(['B', 'G', 'R', 'U', 'W']);
    expect(offers(t, 0, 'Mirror Pond')).toStrictEqual(['B', 'C', 'G', 'R', 'U', 'W']);
  });

  it('a by-hand line that adds no mana lends nothing, and neither does mana inside a quoted ability', () => {
    const t = playTable({ ...noPool, battlefield: [[orchard()], [idle(), maker()]] });
    expect(offers(t, 0, 'Borrowed Grove')).toStrictEqual(['']);
  });

  it('mana the line asks for after it has added its own is a payment, not what the land makes', () => {
    const t = playTable({ ...noPool, battlefield: [[pool(), payer()], []] });
    expect(offers(t, 0, 'Mirror Pond')).toStrictEqual(['C']);
    const s = playTable({ ...noPool, battlefield: [[orchard()], [gainer()]] });
    expect(offers(s, 0, 'Borrowed Grove')).toStrictEqual(['B', 'R']);
  });

  it('a line with no cost of its own that gives a mana ability to other things is no mana line of the land (CR 602.1a)', () => {
    const t = playTable({ ...noPool, battlefield: [[orchard()], [giver()]] });
    expect(offers(t, 0, 'Borrowed Grove')).toStrictEqual(['']);
  });
});

describe('paying with it', () => {
  it('the payment taps it for the colour a spell needs', () => {
    const elf = written('Test Elf', 'Creature — Elf', '{G}', '', { pt: '1/1' });
    const t = playTable({ ...noPool, hands: [[elf], []], battlefield: [[orchard()], [basic('Forest')]] });
    t.cast(0, 'Test Elf');
    expect(t.sc.find('Test Elf').zone).toBe('battlefield');
    expect(t.sc.find('Borrowed Grove').status.tapped).toBe(true);
  });
});
