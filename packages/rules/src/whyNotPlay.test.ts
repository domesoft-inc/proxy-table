// Why a card in hand cannot be played right now: every reason at once, in words a player can act on.
import { describe, expect, it } from 'vitest';
import { whyNot } from './casting.js';
import { legalActions } from './engine.js';
import { playTable, written } from './testing/play.js';

const ogre = written('Test Ogre', 'Creature — Ogre', '{3}{R}', '', { pt: '4/4' });
const doom = written('Test Doom', 'Instant', '{B}', 'Destroy target creature.');
const field = written('Test Field', 'Land', '', '{T}: Add {C}.');

const reasons = (t: ReturnType<typeof playTable>, seat: number, name: string): string[] => {
  const id = t.hand(seat).find((c) => t.names([c])[0] === name)!;
  return whyNot(t.sc.state, t.sc.lib, seat, id);
};

describe('why a card cannot be played', () => {
  it('says nothing for a card that can be played', () => {
    const t = playTable({ hands: [[ogre, field], []] });
    expect(reasons(t, 0, 'Test Ogre')).toEqual([]);
    expect(reasons(t, 0, 'Test Field')).toEqual([]);
  });

  it('lists timing and mana together on somebody else\'s turn', () => {
    const t = playTable({ hands: [[], [ogre]], pools: ['', ''] });
    expect(reasons(t, 1, 'Test Ogre')).toEqual([
      'You do not have priority.',
      'You can cast Test Ogre only on your own turn.',
      'Not enough mana: it costs 4 and you cannot make that much now.',
    ]);
  });

  it('tells wrong colours from too little mana', () => {
    const t = playTable({ hands: [[ogre], []], pools: ['CCCC', ''] });
    expect(reasons(t, 0, 'Test Ogre')).toEqual(['Wrong colours: you can make enough mana, but not the colours it needs.']);
  });

  it('says when there is nothing to target', () => {
    const t = playTable({ hands: [[doom], []] });
    expect(reasons(t, 0, 'Test Doom')).toEqual(['There is nothing legal for it to target.']);
  });

  it('explains a second land', () => {
    const t = playTable({ hands: [[field, { ...field }], []] });
    t.d.act(0, { t: 'playLand', obj: t.hand(0)[0]!, face: 'front' });
    expect(reasons(t, 0, 'Test Field')).toEqual([expect.stringMatching(/land/)]);
  });

  // The spell's own additional cost (CR 601.2b, 601.2h, 118.8): the part that cannot be paid is named, not the mana.
  describe('a cost that is not mana and cannot be paid', () => {
    const rite = written('Test Rite', 'Sorcery', '{B}', 'As an additional cost to cast this spell, sacrifice a creature.\nDraw two cards.');
    const toss = written('Test Toss', 'Instant', '{R}', 'As an additional cost to cast this spell, discard a card.\nDraw two cards.');
    const pain = written('Test Pain', 'Sorcery', '{B}', 'As an additional cost to cast this spell, pay 50 life.\nDraw two cards.');
    const offered = (t: ReturnType<typeof playTable>, name: string): boolean => legalActions(t.sc.state, t.sc.lib, 0).some((h) => h.action.t === 'cast' && t.names([h.action.obj])[0] === name);

    it('nothing to sacrifice, with the mana there: says so, and says nothing of mana', () => {
      const t = playTable({ hands: [[rite], []] });
      expect(offered(t, 'Test Rite')).toBe(false);
      expect(reasons(t, 0, 'Test Rite')).toEqual(['You cannot pay its other cost: Sacrifice a creature.']);
    });

    it('nothing to sacrifice and no mana: both are said', () => {
      const t = playTable({ hands: [[rite], []], pools: ['', ''] });
      expect(reasons(t, 0, 'Test Rite')).toEqual(['You cannot pay its other cost: Sacrifice a creature.', 'Not enough mana: it costs 1 and you cannot make that much now.']);
    });

    it('with a creature to sacrifice it is offered, and without the mana only the mana is said', () => {
      const t = playTable({ hands: [[rite], []], battlefield: [[ogre], []] });
      expect(offered(t, 'Test Rite')).toBe(true);
      expect(reasons(t, 0, 'Test Rite')).toEqual([]);
      t.sc.state.players[0]!.pool = [];
      expect(reasons(t, 0, 'Test Rite')).toEqual(['Not enough mana: it costs 1 and you cannot make that much now.']);
    });

    it('no other card to discard (the spell itself is not in hand as it is paid for, CR 601.2a)', () => {
      const alone = playTable({ hands: [[toss], []] });
      expect(offered(alone, 'Test Toss')).toBe(false);
      expect(reasons(alone, 0, 'Test Toss')).toEqual(['You cannot pay its other cost: Discard a card.']);
      const two = playTable({ hands: [[toss, ogre], []] });
      expect(offered(two, 'Test Toss')).toBe(true);
    });

    it('life the player does not have, asked by the spell itself', () => {
      const t = playTable({ hands: [[pain], []] });
      expect(offered(t, 'Test Pain')).toBe(false);
      expect(reasons(t, 0, 'Test Pain')).toEqual(['Not enough life: it costs 50 life and you have 40.']);
    });
  });

  it('answers nothing about somebody else\'s card', () => {
    const t = playTable({ hands: [[doom], [ogre]], pools: ['', ''] });
    expect(whyNot(t.sc.state, t.sc.lib, 0, t.hand(1)[0]!)).toEqual([]);
    expect(whyNot(t.sc.state, t.sc.lib, 0, t.hand(0)[0]!)).not.toEqual([]);
  });
});
