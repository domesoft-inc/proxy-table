import { describe, expect, it } from 'vitest';
import { isAutomatic } from './effects/automatic.js';
import type { Answer, Prompt } from './prompts.js';
import { PICK_TITLE, PILE_TITLE, SEPARATE_TITLE } from './promptTitles.js';
import { basic, creature } from './testing/scenario.js';
import { aimAt, both, playTable, written } from './testing/play.js';

// Piles you make and another player chooses from, cards another player chooses among (CR 701.33),
// and excess damage "dealt to that creature" (CR 120.10).

const reads = (type: string, text: string): boolean => written('Test Words', type, '{X}{1}', text).extra?.every(isAutomatic) ?? false;
const forests = (n: number) => Array.from({ length: n }, () => basic('Forest'));
type Names = (ids: readonly string[]) => string[];
/** Takes the cards of these names where the question has this title. */
const take = (title: string, ...cards: string[]) => (p: Prompt, u: { names: Names }): Answer | undefined =>
  (p.title === title && p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.filter((id) => cards.includes(u.names([id])[0] ?? '')) } : undefined);

describe('reading them', () => {
  it.each([
    ['Instant', 'Reveal the top five cards of your library and separate them into two piles. An opponent chooses one of those piles. Put that pile into your hand and the other into your graveyard.'],
    ['Sorcery', 'Reveal the top X plus one cards of your library and separate them into two piles. An opponent chooses one of those piles. Put that pile into your hand and the other into your graveyard.'],
    ['Sorcery', 'Separate all permanents target player controls into two piles. That player sacrifices all permanents in the pile of their choice.'],
    ['Sorcery', "Separate all creature cards in your graveyard into two piles. Exile the pile of an opponent's choice and return the other to the battlefield."],
    ['Sorcery', 'Reveal the top five cards of your library. An opponent chooses a creature card from among them. Put that card onto the battlefield and the rest into your graveyard.'],
    ['Instant', 'Search your library for up to four cards with different names and reveal them. Target opponent chooses two of those cards. Put the chosen cards into your graveyard and the rest into your hand. Then shuffle.'],
    ['Sorcery', '~ deals X damage to target creature. Create a number of tapped Treasure tokens equal to the amount of excess damage dealt to that creature this way.'],
    ['Instant', '~ deals 5 damage to any target. If excess damage was dealt to a permanent this way, create that many tapped Treasure tokens.'],
  ])('%s: %s', (type, text) => { expect(reads(type, text)).toBe(true); });

  it.each([
    // A face-down pile is a secret of the one who made it.
    ['Sorcery', 'Look at the top four cards of your library and separate them into a face-down pile and a face-up pile. An opponent chooses one of the piles. Put that pile into your hand and the other into your graveyard.'],
    ['Sorcery', 'Search your library for three cards and reveal them. Target opponent chooses three. Put that card into your hand and the rest into your graveyard. Then shuffle.'],
    ['Sorcery', 'Search your library for three cards and reveal them. Target opponent chooses one. Put that card into your hand and the rest into your graveyard.'],
    // Damage to a player is no damage to a creature.
    ['Instant', '~ deals 5 damage to any target. If excess damage was dealt to a creature this way, draw a card.'],
  ])('leaves by hand %s: %s', (type, text) => { expect(reads(type, text)).toBe(false); });
});

describe('playing them', () => {
  const Sift = written('Test Sift', 'Sorcery', '{1}', 'Search your library for up to four cards with different names and reveal them. Target opponent chooses two of those cards. Put the chosen cards into your graveyard and the rest into your hand. Then shuffle.');

  it('the opponent chooses among the cards found, and the library is shuffled last', () => {
    const t = playTable({ hands: [[Sift]], libraries: [[...forests(3), basic('Island'), basic('Swamp'), basic('Plains'), basic('Mountain')]] });
    const asked: (string | number)[] = [];
    t.cast(0, 'Test Sift', both(aimAt([1]), (p, u) => {
      if (p.title === PICK_TITLE) asked.push(p.seat, p.body.k === 'chooseObjects' ? p.body.min : -1);
      return take(PICK_TITLE, 'Island', 'Swamp')(p, u) ?? take('searching their library', 'Island', 'Swamp', 'Plains', 'Mountain')(p, u);
    }));
    expect(asked).toStrictEqual([1, 2]);
    expect(t.names(t.hand(0)).sort()).toStrictEqual(['Mountain', 'Plains']);
    expect(t.names(t.sc.state.zones.graveyard[0] ?? []).sort()).toStrictEqual(['Island', 'Swamp', 'Test Sift']);
    expect(t.names(t.sc.state.zones.library[0] ?? [])).toStrictEqual(['Forest', 'Forest', 'Forest']);
  });

  it('with no more found than are chosen nobody is asked, and all are chosen', () => {
    const t = playTable({ hands: [[Sift]], libraries: [[...forests(3), basic('Island')]] });
    t.cast(0, 'Test Sift', both(aimAt([1]), (p, u) => { expect(p.title).not.toBe(PICK_TITLE); return take('searching their library', 'Island')(p, u); }));
    expect(t.names(t.sc.state.zones.graveyard[0] ?? []).sort()).toStrictEqual(['Island', 'Test Sift']);
    expect(t.hand(0)).toHaveLength(0);
  });

  it('you make the piles, an opponent chooses the one that goes to your hand', () => {
    const Omen = written('Test Omen', 'Sorcery', '{1}', 'Reveal the top three cards of your library and separate them into two piles. An opponent chooses one of those piles. Put that pile into your hand and the other into your graveyard.');
    const t = playTable({ hands: [[Omen]], libraries: [[basic('Island'), basic('Swamp'), basic('Plains'), ...forests(2)]] });
    const seats: number[] = [];
    t.cast(0, 'Test Omen', (p, u) => {
      if (p.title === SEPARATE_TITLE || p.title === PILE_TITLE) seats.push(p.seat);
      return p.title === PILE_TITLE ? { k: 'modes', modes: [0] } : take(SEPARATE_TITLE, 'Island')(p, u);
    });
    expect(seats).toStrictEqual([0, 1]);
    expect(t.names(t.hand(0))).toStrictEqual(['Island']);
    expect(t.names(t.sc.state.zones.graveyard[0] ?? []).sort()).toStrictEqual(['Plains', 'Swamp', 'Test Omen']);
  });

  it('a player sacrifices the pile they choose of what they control, and keeps the other', () => {
    const Rift = written('Test Rift', 'Sorcery', '{1}', 'Separate all permanents target player controls into two piles. That player sacrifices all permanents in the pile of their choice.');
    const t = playTable({ hands: [[Rift]], battlefield: [[creature('Test Mine', '{1}', 1, 1)], [creature('Test Ox', '{1}', 2, 2), creature('Test Elk', '{1}', 3, 3), basic('Island')]] });
    const seats: number[] = [];
    t.cast(0, 'Test Rift', both(aimAt([1]), (p, u) => {
      if (p.title === SEPARATE_TITLE || p.title === PILE_TITLE) seats.push(p.seat);
      return p.title === PILE_TITLE ? { k: 'modes', modes: [1] } : take(SEPARATE_TITLE, 'Test Ox', 'Island')(p, u);
    }));
    expect(seats).toStrictEqual([0, 1]);
    const field = t.names(t.sc.state.zones.battlefield);
    expect([field.includes('Test Ox'), field.includes('Island'), field.includes('Test Elk'), field.includes('Test Mine')]).toStrictEqual([true, true, false, true]);
  });

  it('the opponent can only choose a card of the kind asked for', () => {
    const Call = written('Test Call', 'Sorcery', '{1}', 'Reveal the top three cards of your library. An opponent chooses a creature card from among them. Put that card onto the battlefield and the rest into your graveyard.');
    const t = playTable({ hands: [[Call]], libraries: [[creature('Test Elk', '{4}', 3, 3), basic('Swamp'), creature('Test Ox', '{1}', 2, 2), ...forests(2)]] });
    t.cast(0, 'Test Call', (p, u) => {
      if (p.title === PICK_TITLE && p.body.k === 'chooseObjects') expect(u.names(p.body.from).sort()).toStrictEqual(['Test Elk', 'Test Ox']);
      return undefined;
    });
    // What is proposed to the opponent is the cheapest.
    expect(t.names(t.sc.state.zones.battlefield)).toContain('Test Ox');
    expect(t.names(t.sc.state.zones.graveyard[0] ?? []).sort()).toStrictEqual(['Swamp', 'Test Call', 'Test Elk']);
  });

  it('tokens for the excess damage dealt to the creature', () => {
    const Levy = written('Test Levy', 'Sorcery', '{1}', '~ deals 5 damage to target creature. Create a number of tapped Treasure tokens equal to the amount of excess damage dealt to that creature this way.');
    const t = playTable({ hands: [[Levy]], battlefield: [[], [creature('Test Ox', '{1}', 2, 2)]] });
    t.cast(0, 'Test Levy', aimAt(['Test Ox']));
    expect(t.names(t.sc.state.zones.battlefield).filter((n) => n === 'Treasure')).toHaveLength(3);
  });
});
