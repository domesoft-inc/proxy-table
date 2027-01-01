// Which face of a card may be cast or played, and cards that cannot be cast at all: transforming
// and modal double-faced cards (CR 712.8, 712.8a-b, 712.9), cards with no mana cost (CR 118.6,
// 202.1b), and card data too sloppy to be offered (no card type, a token listed as a card).
// Every refusal still carries the fix that does it anyway (docs/RULES-ENGINE.md section 0.2).
import { describe, expect, it } from 'vitest';
import type { Action } from './actions.js';
import { apply, legalActions } from './engine.js';
import { cardIsAutomatic } from './effects.js';
import { makeLibrary, type CardDef } from './library.js';
import { playTable, readCard, written, type PlayTable } from './testing/play.js';
import { asCommander, basic, creature, type CardSpec } from './testing/scenario.js';

/** The same two-faced card as a modal double-faced card (the layout word of the Cockatrice card database). */
const modal = (c: CardSpec): CardSpec => {
  const out: CardSpec = { ...c, card: { ...c.card, layout: 'modal_dfc' } };
  if (c.back) out.back = { ...c.back, card: { ...c.back.card, layout: 'modal_dfc' } };
  return out;
};

/** What the seat is offered for a card: 'cast front', 'playLand back', ... */
const offered = (t: PlayTable, name: string, seat = 0): string[] => {
  const id = t.sc.id(name);
  return legalActions(t.sc.state, t.sc.lib, seat)
    .filter((h) => h.obj === id && (h.action.t === 'cast' || h.action.t === 'playLand'))
    .map((h) => h.action.t + ' ' + (h.action as Extract<Action, { t: 'cast' }>).face);
};

/** Refused, with nothing changed; returns the reason and the fix offered with it. */
const refused = (t: PlayTable, action: Action, seat = 0): { reason: string; fix: unknown } => {
  const before = JSON.stringify(t.sc.state);
  const r = apply(t.sc.state, t.sc.lib, seat, action, t.sc.state.v);
  if (r.ok) throw new Error(action.t + ' was accepted');
  expect(JSON.stringify(t.sc.state)).toBe(before);
  return { reason: r.reason, fix: r.fix };
};

const howler = written('Night Howler', 'Creature — Wolf', '', 'Trample', { pt: '4/4' });
const cub = written('Dusk Cub', 'Creature — Wolf', '{1}{G}', '', { pt: '2/2', back: howler });
const grotto = written('Sunken Grotto', 'Land', '', '{T}: Add {U}.');
const diver = written('Reef Diver', 'Creature — Merfolk', '{1}{U}', '', { pt: '1/3', back: grotto });

describe('the back face of a double-faced card', () => {
  it('a transforming card is offered front face up only, and its back face is refused (CR 712.8, 712.8a)', () => {
    const t = playTable({ hands: [[cub], []] });
    expect(offered(t, 'Dusk Cub')).toStrictEqual(['cast front']);
    const id = t.sc.id('Dusk Cub');
    const no = refused(t, { t: 'cast', obj: id, face: 'back' });
    expect(no.reason).toMatch(/front face up/);
    // "Do it anyway" stays: the card goes on the stack by a fix.
    expect(no.fix).toMatchObject({ op: 'move', obj: id, to: 'stack' });
    // The front face is cast as ever, for its own cost.
    t.cast(0, 'Dusk Cub');
    expect(t.sc.find('Dusk Cub')).toMatchObject({ zone: 'battlefield', face: 'front' });
    expect(t.sc.state.players[0]?.pool).toHaveLength(13);
  });

  it('a land on the back of a transforming card is not played from the hand (CR 712.8, 712.9)', () => {
    const t = playTable({ hands: [[diver], []] });
    expect(offered(t, 'Reef Diver')).toStrictEqual(['cast front']);
    const id = t.sc.id('Reef Diver');
    const no = refused(t, { t: 'playLand', obj: id, face: 'back' });
    expect(no.reason).toMatch(/front face up/);
    expect(no.fix).toMatchObject({ op: 'move', obj: id, to: 'battlefield' });
  });

  it('a modal double-faced card may be cast, or played as a land, with either face up (CR 712.8b, 712.9)', () => {
    const spell = modal(written('Ember Rite', 'Sorcery', '{1}{R}', 'Draw a card.', { back: written('Ash Hound', 'Creature — Dog', '{R}', '', { pt: '2/1' }) }));
    const t = playTable({ hands: [[spell, modal(diver)], []], libraries: [[basic('Island')], []] });
    expect(offered(t, 'Ember Rite')).toStrictEqual(['cast front', 'cast back']);
    expect(offered(t, 'Reef Diver')).toStrictEqual(['cast front', 'playLand back']);
    t.d.act(0, { t: 'cast', obj: t.sc.id('Ember Rite'), face: 'back' });
    t.settle();
    expect(t.sc.state.zones.battlefield.map((id) => [t.sc.state.objects[id]?.face, t.names([id])[0]])).toStrictEqual([['back', 'Ash Hound']]);
    t.d.act(0, { t: 'playLand', obj: t.sc.id('Reef Diver'), face: 'back' });
    expect(t.sc.find('Sunken Grotto')).toMatchObject({ zone: 'battlefield', face: 'back' });
  });

  it('a back face with no mana cost is not free even on a modal card (CR 118.6, 712.8c)', () => {
    const t = playTable({ hands: [[modal(cub)], []] });
    expect(offered(t, 'Dusk Cub')).toStrictEqual(['cast front']);
    expect(refused(t, { t: 'cast', obj: t.sc.id('Dusk Cub'), face: 'back' }).reason).toMatch(/no mana cost/);
  });
});

describe('a card with no mana cost', () => {
  it('cannot be cast by paying nothing; a cost of {0} can (CR 118.5, 118.6, 202.1b)', () => {
    const t = playTable({ hands: [[creature('Costless Imp', '', 1, 1), creature('Free Imp', '{0}', 1, 1), written('Costless Rite', 'Sorcery', '', 'Draw a card.')], []], libraries: [[basic('Forest')], []] });
    expect(offered(t, 'Costless Imp')).toStrictEqual([]);
    expect(offered(t, 'Costless Rite')).toStrictEqual([]);
    expect(offered(t, 'Free Imp')).toStrictEqual(['cast front']);
    const id = t.sc.id('Costless Imp');
    const no = refused(t, { t: 'cast', obj: id, face: 'front' });
    expect(no.reason).toMatch(/no mana cost/);
    expect(no.fix).toMatchObject({ op: 'move', obj: id, to: 'stack' });
    t.cast(0, 'Free Imp');
    expect(t.sc.find('Free Imp').zone).toBe('battlefield');
    expect(t.sc.state.players[0]?.pool).toHaveLength(15);
  });

  it('a mana cost that could not be read is not a cost of nothing', () => {
    const t = playTable({ hands: [[creature('Smudged Imp', '{ZZZ}', 1, 1)], []] });
    expect(t.sc.lib.defs['0/smudged imp']?.warnings.join(' ')).toMatch(/could not be read/);
    expect(offered(t, 'Smudged Imp')).toStrictEqual([]);
    expect(refused(t, { t: 'cast', obj: t.sc.id('Smudged Imp'), face: 'front' }).reason).toMatch(/no mana cost/);
  });

  it('is still cast for another cost a rule gives it: flashback from the graveyard (CR 118.9, 702.34a)', () => {
    const echo = written('Costless Echo', 'Sorcery', '', 'Draw a card.\nFlashback {1}{U}');
    const t = playTable({ graveyards: [[echo], []], libraries: [[basic('Island'), basic('Island')], []] });
    expect(offered(t, 'Costless Echo')).toStrictEqual(['cast front']);
    t.cast(0, 'Costless Echo');
    expect(t.sc.find('Costless Echo').zone).toBe('exile');
    expect(t.sc.state.players[0]?.pool).toHaveLength(13);
    const inHand = playTable({ hands: [[echo], []] });
    expect(offered(inHand, 'Costless Echo')).toStrictEqual([]);
  });

  it('a commander with no mana cost is not cast from the command zone either, whatever its tax (CR 903.8)', () => {
    const t = playTable({ command: [[asCommander(creature('Costless Chief', '', 3, 3, { supertypes: ['legendary'] }))], []] });
    expect(offered(t, 'Costless Chief')).toStrictEqual([]);
    expect(refused(t, { t: 'cast', obj: t.sc.id('Costless Chief'), face: 'front' }).reason).toMatch(/no mana cost/);
  });

  it('a land is played all the same: playing a land pays no cost, and a cost written on it is ignored (CR 305.1, 305.9)', () => {
    const t = playTable({ hands: [[written('Priced Field', 'Land', '{2}', '{T}: Add {G}.'), written('Living Field', 'Land Creature — Elemental', '{1}{G}', '', { pt: '1/1' })], []] });
    expect(offered(t, 'Priced Field')).toStrictEqual(['playLand front']);
    expect(offered(t, 'Living Field')).toStrictEqual(['playLand front']);
    expect(refused(t, { t: 'cast', obj: t.sc.id('Living Field'), face: 'front' }).reason).toBe('A land is played, not cast.');
    t.d.act(0, { t: 'playLand', obj: t.sc.id('Priced Field'), face: 'front' });
    expect(t.sc.state.players[0]?.pool).toHaveLength(15);
  });
});

describe('card data too sloppy to cast from', () => {
  it('a card whose type line names no card type is not offered, and says why when tried (CR 205.2a)', () => {
    const t = playTable({ hands: [[written('Typeless Thing', '', '{1}', 'Draw a card.')], []], libraries: [[basic('Forest')], []] });
    expect(offered(t, 'Typeless Thing')).toStrictEqual([]);
    const id = t.sc.id('Typeless Thing');
    for (const action of [{ t: 'cast', obj: id, face: 'front' }, { t: 'playLand', obj: id, face: 'front' }] as Action[]) {
      const no = refused(t, action);
      expect(no.reason).toMatch(/card type/);
      expect(no.fix).toMatchObject({ op: 'move', obj: id });
    }
    // The table can still put it where it belongs.
    t.d.act(0, { t: 'fix', op: { op: 'move', obj: id, to: 'battlefield', pos: 'top', controller: 0, tapped: false } });
    expect(t.sc.find('Typeless Thing').zone).toBe('battlefield');
  });

  it('and is not said to be played by the game itself, however well its text is read; a token without a type is no such card', () => {
    const t = playTable({ hands: [[readCard('Typeless Tale', 'Hero', '{1}', '{T}: Draw a card.'), readCard('Plain Tale', 'Sorcery', '{1}', 'Draw a card.')], []] });
    const def = (name: string): CardDef => Object.values(t.sc.lib.defs).find((d) => d.name === name) as CardDef;
    expect([cardIsAutomatic(def('Typeless Tale')), cardIsAutomatic(def('Plain Tale')), cardIsAutomatic({ ...def('Typeless Tale'), isToken: true })]).toStrictEqual([false, true, true]);
  });

  it('a token listed as a card is neither cast nor played (CR 108.2b, 111.1)', () => {
    const t = playTable({ hands: [[creature('Listed Sprite', '{G}', 1, 1), written('Listed Clearing', 'Land', '', '{T}: Add {G}.')], []] });
    expect(offered(t, 'Listed Sprite')).toStrictEqual(['cast front']);
    expect(offered(t, 'Listed Clearing')).toStrictEqual(['playLand front']);
    t.sc.lib = makeLibrary(Object.values(t.sc.lib.defs).map((d) => ({ ...d, isToken: true })));
    expect(offered(t, 'Listed Sprite')).toStrictEqual([]);
    expect(offered(t, 'Listed Clearing')).toStrictEqual([]);
    expect(refused(t, { t: 'cast', obj: t.sc.id('Listed Sprite'), face: 'front' }).reason).toMatch(/token/);
    expect(refused(t, { t: 'playLand', obj: t.sc.id('Listed Clearing'), face: 'front' }).reason).toMatch(/token/);
  });
});
