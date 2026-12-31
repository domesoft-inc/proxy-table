import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';

const gains = written('Gains', 'Sorcery', '{B}', 'Exile Gains. Each player discards their hand, then returns up to three cards from their graveyard to their hand.');
const rock = written('Rock', 'Artifact', '{1}', '');
const old = written('Old', 'Artifact', '{2}', '');

describe('each player empties a hand and takes cards back', () => {
  it('asks each player and exiles the spell', () => {
    const t = playTable({ hands: [[gains], [rock]], graveyards: [[old], []] });
    t.cast(0, 'Gains', (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.slice(0, p.body.max) } : undefined));
    expect([t.sc.find('Old').zone, t.sc.find('Rock').zone, t.sc.find('Gains').zone]).toEqual(['hand', 'hand', 'exile']);
  });
});

describe('a spell that puts itself away before its last instruction', () => {
  it.each([
    ['Exile Test Rite. You gain 3 life.', 43, 1],
    ['You gain 3 life. Exile Test Rite. You gain 5 life. Draw a card.', 48, 2],
  ])('%s: the rest still happens', (text, life, hand) => {
    const t = playTable({ hands: [[written('Test Rite', 'Sorcery', '{B}', text), rock], []], libraries: [[old], []] });
    t.cast(0, 'Test Rite');
    expect([t.life(0), t.hand(0).length, t.sc.find('Test Rite').zone]).toStrictEqual([life, hand, 'exile']);
  });

  it('back in the hand first: the rest is done by hand, never left out in silence', () => {
    const t = playTable({ hands: [[written('Test Rite', 'Sorcery', '{B}', "You gain 3 life. Return Test Rite to its owner's hand, then discard a card at random.")], []] });
    const asked: string[] = [];
    t.cast(0, 'Test Rite', (p) => { asked.push(p.body.k); return undefined; });
    expect(t.life(0)).toBe(43);
    expect(asked).toContain('resolveByHand');
  });
});
