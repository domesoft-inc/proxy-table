// "When that mana is spent to cast a creature spell that shares a creature type with your
// commander, scry 1" (CR 106.6a, 603.7), from invented card text: the trigger the mana carries,
// for which spells, once for each such mana, and the commander's types looked at as the spell is cast.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { isAutomatic } from './effects.js';
import { readManaAbility } from './mana.js';
import type { GameEvent } from './events.js';
import { playTable, written, type PlayTable } from './testing/play.js';
import { asCommander, basic, type CardSpec } from './testing/scenario.js';
import { explainAbility } from './text/explain.js';

const TEXT = "{T}: Add one mana of any color in your commander's color identity. When that mana is spent to cast a creature spell that shares a creature type with your commander, scry 1. (Look at the top card of your library. You may put that card on the bottom.)";
const path = (name = 'Old Road'): CardSpec => {
  const card = written(name, 'Land', '', TEXT);
  expect(card.extra.map((a) => [a.conf, isAutomatic(a)])).toStrictEqual([['understood', true]]);
  return card;
};
const colored = (card: CardSpec, ...identity: ('W' | 'U' | 'B' | 'R' | 'G')[]): CardSpec => ({ ...card, card: { ...card.card, colorIdentity: identity, colors: identity } });
const elder = asCommander(colored(written('Test Elder', 'Legendary Creature — Elder Dragon', '{R}', '', { pt: '4/4' }), 'R'));
const whelp = colored(written('Test Whelp', 'Creature — Dragon', '{R}', '', { pt: '1/1' }), 'R');
const ogre = colored(written('Test Ogre', 'Creature — Ogre', '{R}', '', { pt: '2/2' }), 'R');
const banner = colored(written('Test Banner', 'Kindred Enchantment — Dragon', '{R}', ''), 'R');
const deck = (): CardSpec[] => Array.from({ length: 6 }, (_x, i) => basic('Mountain', 'Spare Mountain ' + i));
const triggers = (events: readonly GameEvent[]): number => events.filter((ev) => ev.e.k === 'trigger').length;
const scries = (t: PlayTable): number => t.asked.filter((p) => p.body.k !== 'orderTriggers' && /scry/i.test(p.title + ' ' + JSON.stringify(p.body))).length;
const table = (hand: CardSpec[], lands: CardSpec[] = [path()], command: CardSpec[] = [elder]) =>
  playTable({ pools: ['', ''], hands: [hand, []], battlefield: [lands, []], command: [command, []], libraries: [deck(), deck()] });

describe('the reader', () => {
  it('is a mana ability that says all of it back', () => {
    const [a] = path().extra;
    expect(a).toMatchObject({ kind: 'activated', mana: true, effect: { steps: [{ op: 'addMana', choices: 'commanderIdentity', whenSpent: { on: { types: ['creature'] }, sharesCommanderType: true, effect: { steps: [{ op: 'scry', n: 1 }] } } }] } });
    expect(explainAbility(a!)).toBe("{T}: Add one mana of any color in your commander's color identity. When that mana is spent to cast a creature spell that shares a creature type with your commander, scry 1.");
  });
});

describe('when that mana is spent (CR 106.6a, 603.7)', () => {
  it('on a creature spell that shares a type with the commander: scry 1, on the stack above the spell', () => {
    const t = table([whelp]);
    t.d.act(0, { t: 'cast', obj: t.sc.id('Test Whelp'), face: 'front' });
    const events = t.settle();
    expect(triggers(events)).toBe(1);
    expect(scries(t)).toBe(1);
    expect(t.sc.find('Test Whelp').zone).toBe('battlefield');
  });

  it('not on a creature spell of another type, and not on a Dragon spell that is no creature', () => {
    for (const card of [ogre, banner]) {
      const t = table([card]);
      const events = t.cast(0, card.card.name);
      expect(t.sc.find(card.card.name).zone, card.card.name).toBe('battlefield');
      expect([triggers(events), scries(t)], card.card.name).toStrictEqual([0, 0]);
    }
  });

  it('on the commander itself, cast with it', () => {
    const t = table([]);
    const events = t.cast(0, 'Test Elder');
    expect(t.sc.find('Test Elder').zone).toBe('battlefield');
    expect([triggers(events), scries(t)]).toStrictEqual([1, 1]);
  });

  it('two such mana on one spell: two abilities, each a scry 1', () => {
    const big = colored(written('Test Wyrm', 'Creature — Dragon', '{R}{R}', '', { pt: '3/3' }), 'R');
    const t = table([big], [path(), path('Second Road')]);
    const events = t.cast(0, 'Test Wyrm');
    expect([triggers(events), scries(t)]).toStrictEqual([2, 2]);
  });

  it('mana from another land beside it does not trigger', () => {
    const t = table([whelp], [basic('Mountain')]);
    expect(triggers(t.cast(0, 'Test Whelp'))).toBe(0);
  });

  it('with no commander it makes no mana (CR 106.5)', () => {
    const t = table([whelp], [path()], []);
    t.d.act(0, { t: 'manaAbility', obj: t.sc.id('Old Road'), ability: 0, choice: null } as never);
    expect(t.sc.state.players[0]!.pool).toStrictEqual([]);
  });
});

describe('a commander that is no creature', () => {
  it('a planeswalker commander has no creature type to share, not even with a spell that is every creature type (CR 205.3m)', () => {
    const walker = asCommander(colored(written('Test Tinker', 'Legendary Planeswalker — Tinker', '{R}', '[+1]: Draw a card.', { loyalty: '3' }), 'R'));
    const shifter = colored(written('Test Shifter', 'Creature — Shapeshifter', '{R}', 'Changeling', { pt: '1/1' }), 'R');
    const t = table([shifter], [path()], [walker]);
    const events = t.cast(0, 'Test Shifter');
    expect(t.sc.find('Test Shifter').zone).toBe('battlefield');
    expect([triggers(events), scries(t)]).toStrictEqual([0, 0]);
  });

  it('a creature commander still shares with that spell', () => {
    const shifter = colored(written('Test Shifter', 'Creature — Shapeshifter', '{R}', 'Changeling', { pt: '1/1' }), 'R');
    const t = table([shifter]);
    const events = t.cast(0, 'Test Shifter');
    expect([triggers(events), scries(t)]).toStrictEqual([1, 1]);
  });
});

describe('an ability of which only part of the mana carries it', () => {
  it('is never tapped by a payment; activated on its own, only the mana it is said of carries it', () => {
    const twin = written('Twin Road', 'Land', '', '{T}: Add {R}. Add {G}. When that mana is spent to cast a creature spell, scry 1.');
    const t = table([ogre], [twin]);
    const info = readManaAbility(t.sc.state, t.sc.lib, chars(t.sc.state, t.sc.lib, t.sc.id('Twin Road')), 0);
    expect(info?.unsupported).toMatch(/only part of its mana/);
    expect(t.d.refuse(0, { t: 'manaAbility', obj: t.sc.id('Twin Road'), ability: 0, choice: null } as never)).toMatch(/before you pay/);
    t.d.act(0, { t: 'activate', obj: t.sc.id('Twin Road'), ability: 0 });
    t.settle();
    expect(t.sc.state.players[0]!.pool.map((u) => [u.type, u.whenSpent !== undefined])).toStrictEqual([['R', false], ['G', true]]);
  });
});

describe('what the mana\'s ability does must stand on its own', () => {
  it('"draw that many cards" has no number there, so the line is left by hand; "scry 1" and "draw a card" are read', () => {
    const rock = (then: string) => written('Test Rock', 'Artifact', '{2}', '{T}: Add {G}. When that mana is spent to cast a creature spell, ' + then + '.').extra.map((a) => isAutomatic(a));
    expect(rock('draw that many cards')).toStrictEqual([false]);
    expect(rock('scry 1')).toStrictEqual([true]);
    expect(rock('draw a card')).toStrictEqual([true]);
  });

  it('"that many" in an ability of a token it makes is that ability\'s own, with its own event (CR 113.3): the line is read and the token has it', () => {
    const rock = (quoted: string) => written('Test Rock', 'Artifact', '{2}', '{T}: Add {G}. When that mana is spent to cast a creature spell, create a 1/1 red Goblin creature token with "' + quoted + '"');
    const own = 'Whenever this creature deals damage to a player, draw that many cards.';
    expect(rock(own).extra.map((a) => [a.conf, isAutomatic(a)])).toStrictEqual([['understood', true]]);
    // A quoted trigger whose event has no number still leaves the line by hand.
    expect(rock('Whenever this creature attacks, draw that many cards.').extra.map((a) => isAutomatic(a))).toStrictEqual([false]);
    const sprout = written('Test Sprout', 'Creature — Plant', '{G}', '', { pt: '1/1' });
    const t = table([sprout], [rock(own)]);
    t.cast(0, 'Test Sprout');
    const goblins = Object.values(t.sc.state.objects).filter((o) => o.kind === 'token' && o.zone === 'battlefield');
    expect(goblins).toHaveLength(1);
    const has = chars(t.sc.state, t.sc.lib, goblins[0]!.id).abilities.map((a) => a.ir);
    expect(has).toMatchObject([{ kind: 'triggered', when: { ev: 'dealsDamage' }, effect: { steps: [{ op: 'draw', n: { bound: 'amount' } }] } }]);
    expect(has.map((a) => isAutomatic(a))).toStrictEqual([true]);
  });
});

describe('what the spell must be is read only when the spell alone tells it', () => {
  const idol = (what: string): CardSpec => written('Test Idol', 'Artifact', '{2}', 'As Test Idol enters, choose a creature type.\n{T}: Add {G}. When that mana is spent to cast ' + what + ', scry 1.');
  it('"a creature spell of the chosen type" is left by hand; "a Dragon creature spell" is read', () => {
    expect(idol('a creature spell of the chosen type').extra.map((a) => [a.conf, isAutomatic(a)])).toStrictEqual([['understood', true], ['none', false]]);
    const read = idol('a Dragon creature spell').extra[1];
    expect([read?.conf, isAutomatic(read!)]).toStrictEqual(['understood', true]);
    expect(read).toMatchObject({ effect: { steps: [{ op: 'addMana', whenSpent: { on: { types: ['creature'], subtypes: ['Dragon'] } } }] } });
  });
});
