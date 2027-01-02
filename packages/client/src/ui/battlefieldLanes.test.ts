// Lanes, piles and seats as pure arrangement: which cards share a pile and which never do, where an
// attached card goes, and where each opponent sits at tables of two to six.
import { describe, expect, it } from 'vitest';
import { cardView, indexCard, lookup } from '../testing/tableKit.js';
import { arrangeBattlefield, arrangeSeats, identicalCopies, initialOf, laneOf, pileKey, unitSpan, type BattlefieldUnit } from './viewModel.js';

const index = lookup([
  indexCard('Plains', 'Basic Land — Plains'),
  indexCard('Confluence Spire', 'Land'),
  indexCard('Dawn Recruit', 'Creature — Human Soldier'),
  indexCard('Copper Warden', 'Artifact Creature — Golem'),
  indexCard('Amber Idol', 'Artifact'),
  indexCard('Gloom Tithe', 'Enchantment — Aura'),
  indexCard('Goblin', 'Token Creature — Goblin', '', '', { isToken: true }),
]);
const names = (units: BattlefieldUnit[]): string[] => units.map((u) => `${u.cards[0]!.ref?.name ?? '?'}${u.cards.length > 1 ? ' x' + u.cards.length : ''}`);

describe('lanes', () => {
  it('puts creatures in front, lands at the back and everything else between', () => {
    expect(laneOf(cardView('Dawn Recruit'), index)).toBe('creatures');
    expect(laneOf(cardView('Copper Warden'), index)).toBe('creatures');
    expect(laneOf(cardView('Amber Idol'), index)).toBe('others');
    expect(laneOf(cardView('Gloom Tithe'), index)).toBe('others');
    expect(laneOf(cardView('Plains'), index)).toBe('lands');
    expect(laneOf(cardView('Confluence Spire'), index)).toBe('lands');
  });

  it('treats a card it cannot see as a creature, and a card missing from the database as "other"', () => {
    expect(laneOf(cardView('Plains', { faceDown: true }), index)).toBe('creatures');
    expect(laneOf(cardView('x', { ref: null }), index)).toBe('creatures');
    expect(laneOf(cardView('Nobody Knows This'), index)).toBe('others');
  });

  it('keeps the order the cards came in within each lane', () => {
    const lanes = arrangeBattlefield([cardView('Amber Idol'), cardView('Copper Warden'), cardView('Plains'), cardView('Dawn Recruit'), cardView('Confluence Spire')], index);
    expect(names(lanes.creatures)).toEqual(['Copper Warden', 'Dawn Recruit']);
    expect(names(lanes.others)).toEqual(['Amber Idol']);
    expect(names(lanes.lands)).toEqual(['Plains', 'Confluence Spire']);
  });

  it('lets what knows better than the database choose the lane', () => {
    const idol = cardView('Amber Idol');
    const lanes = arrangeBattlefield([idol], index, { lane: () => 'creatures' });
    expect(names(lanes.creatures)).toEqual(['Amber Idol']);
  });
});

describe('piles', () => {
  it('collapses identical cards into one pile, where the first of them was', () => {
    const cards = [cardView('Plains'), cardView('Confluence Spire'), cardView('Plains'), cardView('Plains')];
    const lanes = arrangeBattlefield(cards, index);
    expect(names(lanes.lands)).toEqual(['Plains x3', 'Confluence Spire']);
    expect(lanes.lands[0]!.cards.map((c) => c.iid)).toEqual([cards[0]!.iid, cards[2]!.iid, cards[3]!.iid]);
  });

  it('keeps tapped and untapped copies in separate piles', () => {
    const lanes = arrangeBattlefield([cardView('Plains'), cardView('Plains', { tapped: true }), cardView('Plains'), cardView('Plains', { tapped: true })], index);
    expect(names(lanes.lands)).toEqual(['Plains x2', 'Plains x2']);
    expect(lanes.lands.map((u) => u.cards[0]!.tapped)).toEqual([false, true]);
  });

  it('never piles a card with a counter, a commander, a face-down card or a hidden one', () => {
    expect(pileKey(cardView('Dawn Recruit'))).not.toBeNull();
    expect(pileKey(cardView('Dawn Recruit', { counters: { '+1/+1': 1 } }))).toBeNull();
    expect(pileKey(cardView('Dawn Recruit', { commander: true }))).toBeNull();
    expect(pileKey(cardView('Dawn Recruit', { faceDown: true }))).toBeNull();
    expect(pileKey(cardView('x', { ref: null }))).toBeNull();
    // A counter that went back to zero is no counter.
    expect(pileKey(cardView('Dawn Recruit', { counters: { '+1/+1': 0 } }))).toBe(pileKey(cardView('Dawn Recruit')));
    const lanes = arrangeBattlefield([cardView('Dawn Recruit'), cardView('Dawn Recruit', { counters: { '+1/+1': 2 } }), cardView('Dawn Recruit')], index);
    expect(names(lanes.creatures)).toEqual(['Dawn Recruit x2', 'Dawn Recruit']);
  });

  it('stacks the copies the player chose, counters and all, when counters and tap state match', () => {
    const two = (iid: string, extra = {}) => cardView('Dawn Recruit', { iid, counters: { '+1/+1': 2 }, ...extra });
    const cards = [two('a'), two('b'), two('c', { tapped: true }), two('d', { counters: { '+1/+1': 3 } })];
    expect(identicalCopies(cards[0]!, cards)).toEqual(['a', 'b']);
    const all = new Set(['a', 'b', 'c', 'd']);
    expect(names(arrangeBattlefield(cards, index, {}, new Set(), true, all).creatures)).toEqual(['Dawn Recruit x2', 'Dawn Recruit', 'Dawn Recruit']);
    // Chosen by hand, it holds even with piles switched off.
    expect(names(arrangeBattlefield(cards, index, {}, new Set(), false, all).creatures)).toEqual(['Dawn Recruit x2', 'Dawn Recruit', 'Dawn Recruit']);
  });

  it('keeps apart a token and a card of the same name, other printings, other owners and the other face', () => {
    const base = pileKey(cardView('Goblin'));
    expect(pileKey(cardView('Goblin', { token: true }))).not.toBe(base);
    expect(pileKey(cardView('Goblin', { ref: { name: 'Goblin', set: 'TST', num: '2' } }))).not.toBe(base);
    expect(pileKey(cardView('Goblin', { owner: 1 }))).not.toBe(base);
    expect(pileKey(cardView('Goblin', { transformed: true }))).not.toBe(base);
    expect(pileKey(cardView('Goblin'))).toBe(base);
  });

  it('stacks tokens of one name whatever their art', () => {
    const token = (num: string) => cardView('Goblin', { token: true, ref: { name: 'Goblin', set: 'TST', num } });
    const goblin = { typeLine: 'Token Creature — Goblin', printings: [{ set: 'TST', num: '1' }, { set: 'TST', num: '2' }] };
    const both = { findCard: () => goblin, byName: new Map() } as never;
    expect(pileKey(token('1'), '', false, both)).toBe(pileKey(token('2'), '', false, both));
  });

  it('keeps apart cards the game says different things about', () => {
    const sick = cardView('Dawn Recruit');
    const lanes = arrangeBattlefield([sick, cardView('Dawn Recruit'), cardView('Dawn Recruit')], index, { signature: (c) => (c === sick ? 'sick' : '') });
    expect(names(lanes.creatures)).toEqual(['Dawn Recruit', 'Dawn Recruit x2']);
  });

  it('tucks an attached card under its host, and a card with something attached joins no pile', () => {
    const [a, b, aura] = [cardView('Dawn Recruit'), cardView('Dawn Recruit'), cardView('Gloom Tithe')];
    const lanes = arrangeBattlefield([a, b, aura], index, { host: (c) => (c === aura ? b.iid : null) });
    expect(lanes.others).toEqual([]);
    expect(lanes.creatures.map((u) => [u.cards.map((c) => c.iid), u.attachments.map((c) => c.iid)])).toEqual([
      [[a.iid], []],
      [[b.iid], [aura.iid]],
    ]);
  });

  it('follows a chain of attachments to the card at its bottom, and survives a loop or a host elsewhere', () => {
    const [host, first, second, lost] = [cardView('Copper Warden'), cardView('Amber Idol'), cardView('Gloom Tithe'), cardView('Gloom Tithe')];
    const hosts = new Map([[first.iid, host.iid], [second.iid, first.iid], [lost.iid, 'not-here']]);
    const lanes = arrangeBattlefield([host, first, second, lost], index, { host: (c) => hosts.get(c.iid) ?? null });
    expect(lanes.creatures[0]!.attachments.map((c) => c.iid)).toEqual([first.iid, second.iid]);
    expect(names(lanes.others)).toEqual(['Gloom Tithe']);
    const [x, y] = [cardView('Amber Idol'), cardView('Amber Idol')];
    const loop = arrangeBattlefield([x, y], index, { host: (c) => (c === x ? y.iid : x.iid) });
    expect(loop.others.flatMap((u) => [...u.cards, ...u.attachments]).length).toBe(2);
  });

  it('marks a pile the player fanned out, and still keeps its cards together', () => {
    const cards = [cardView('Plains'), cardView('Confluence Spire'), cardView('Plains')];
    // Whichever of its cards was split off: one that joins later is drawn loose as well.
    const [pile, spire] = arrangeBattlefield(cards, index, {}, new Set([cards[2]!.iid])).lands;
    expect(pile!.fanned).toBe(true);
    expect(pile!.cards.length).toBe(2);
    expect(spire!.fanned).toBe(false);
  });

  it('draws every card alone when grouping is off', () => {
    const cards = [cardView('Plains'), cardView('Plains'), cardView('Plains')];
    expect(arrangeBattlefield(cards, index).lands).toHaveLength(1);
    expect(arrangeBattlefield(cards, index, {}, new Set(), false).lands.map((u) => u.cards.length)).toEqual([1, 1, 1]);
  });

  it('measures a unit in card widths: a tapped card lies on its side, a fan shows every card', () => {
    const unit = (cards: ReturnType<typeof cardView>[], extra: Partial<BattlefieldUnit> = {}): BattlefieldUnit => ({ key: 'k', cards, attachments: [], fanned: false, ...extra });
    expect(unitSpan(unit([cardView('Plains')]))).toBe(1);
    // A tapped card takes its long edge (1.4) and a little air on each side.
    expect(unitSpan(unit([cardView('Plains', { tapped: true })]))).toBe(1.46);
    expect(unitSpan(unit([cardView('Plains'), cardView('Plains')]))).toBeCloseTo(1.08);
    expect(unitSpan(unit([cardView('Plains'), cardView('Plains')], { fanned: true }))).toBeCloseTo(2.4);
    expect(unitSpan(unit([cardView('Dawn Recruit')], { attachments: [cardView('Gloom Tithe')] }))).toBeCloseTo(1.24);
  });
});

describe('where the opponents sit', () => {
  const places = (opponents: number): string[] => arrangeSeats(opponents).spots.map((s) => `r${s.row}c${s.column}${s.span > 1 ? 'x' + s.span : ''}`);

  it('seats one, two or three opponents across the top in turn order', () => {
    expect(arrangeSeats(1)).toEqual({ rows: 1, columns: 1, spots: [{ row: 1, column: 1, span: 1 }] });
    expect(places(2)).toEqual(['r1c1', 'r1c2']);
    expect(arrangeSeats(3)).toMatchObject({ rows: 1, columns: 3 });
    expect(places(3)).toEqual(['r1c1', 'r1c2', 'r1c3']);
  });

  it('seats four opponents two by two, clockwise from the viewer\'s left', () => {
    expect(arrangeSeats(4)).toMatchObject({ rows: 2, columns: 2 });
    expect(places(4)).toEqual(['r2c1', 'r1c1', 'r1c2', 'r2c2']);
  });

  it('seats five opponents as three over two, each row filling the width', () => {
    const seats = arrangeSeats(5);
    expect(seats).toMatchObject({ rows: 2, columns: 6 });
    expect(places(5)).toEqual(['r2c1x3', 'r1c1x2', 'r1c3x2', 'r1c5x2', 'r2c4x3']);
    for (const row of [1, 2]) expect(seats.spots.filter((s) => s.row === row).reduce((sum, s) => sum + s.span, 0)).toBe(6);
  });

  it('seats six as four over two and seven as five over two', () => {
    expect(arrangeSeats(6)).toMatchObject({ rows: 2, columns: 4 });
    expect(places(6)).toEqual(['r2c1x2', 'r1c1', 'r1c2', 'r1c3', 'r1c4', 'r2c3x2']);
    expect(arrangeSeats(7)).toMatchObject({ rows: 2, columns: 10 });
    expect(places(7)).toEqual(['r2c1x5', 'r1c1x2', 'r1c3x2', 'r1c5x2', 'r1c7x2', 'r1c9x2', 'r2c6x5']);
  });

  it('gives every opponent a place of their own at every size', () => {
    for (let n = 0; n <= 8; n++) {
      const seats = arrangeSeats(n);
      expect(seats.spots.length).toBe(n);
      const taken = new Set<string>();
      for (const s of seats.spots) {
        expect(s.row).toBeLessThanOrEqual(seats.rows);
        for (let c = s.column; c < s.column + s.span; c++) {
          expect(c).toBeLessThanOrEqual(seats.columns);
          expect(taken.has(`${s.row}:${c}`)).toBe(false);
          taken.add(`${s.row}:${c}`);
        }
      }
    }
  });

  it('draws a letter for each player', () => {
    expect(initialOf('rowan')).toBe('R');
    expect(initialOf('  ')).toBe('?');
  });
});
