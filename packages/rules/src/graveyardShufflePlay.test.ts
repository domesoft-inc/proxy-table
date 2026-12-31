// More about targets that all come "from a single graveyard" (CR 404.2, 601.2c).
import { describe, expect, it } from 'vitest';
import type { TargetReq } from './ir.js';
import { apartProblem } from './targetChoice.js';
import { aimAt, both, playTable, readCard, readings, written } from './testing/play.js';

const deck = (name: string) => readCard(name, 'Sorcery', '{U}', 'Draw a card.');
const [a, b, c, d] = ['Test Ash', 'Test Bone', 'Test Clay', 'Test Dust'].map(deck) as [ReturnType<typeof deck>, ReturnType<typeof deck>, ReturnType<typeof deck>, ReturnType<typeof deck>];

describe('cards from a single graveyard', () => {
  it('exiles those chosen, when one graveyard holds them all', () => {
    const spell = readCard('Test Sweep', 'Sorcery', '{B}', 'Exile up to three target cards from a single graveyard.');
    const t = playTable({ hands: [[spell], []], graveyards: [[c], [a, b, d]] });
    t.cast(0, 'Test Sweep', aimAt(['Test Ash', 'Test Bone']));
    expect(t.sc.state.zones.graveyard.map((z) => t.names(z).filter((n) => n !== 'Test Sweep'))).toEqual([['Test Clay'], ['Test Dust']]);
  });
  it('refuses cards of two graveyards together', () => {
    const spell = readCard('Test Sweep', 'Sorcery', '{X}{B}', 'Exile X target cards from a single graveyard.');
    const t = playTable({ hands: [[spell], []], graveyards: [[c], [a, b, d]] });
    expect(() => t.cast(0, 'Test Sweep', both((p) => (p.body.k === 'x' ? { k: 'x', x: 2 } : undefined), aimAt(['Test Ash', 'Test Clay'])))).toThrow(/one graveyard/);
    const req: TargetReq = { what: 'object', filter: { zone: 'graveyard' }, min: 0, max: 3, text: 'up to three target cards from a single graveyard', equal: { stat: 'graveyard', values: { x: 0, y: 1, z: 1 } } };
    expect(apartProblem([req], [[{ obj: 'x' }, { obj: 'y' }]])).toMatch(/one graveyard/);
    expect(apartProblem([req], [[{ obj: 'z' }, { obj: 'y' }]])).toBeNull();
  });
  it('one card alone is not said so', () => {
    expect(readings(written('Test Odd', 'Sorcery', '{B}', 'Exile target card from a single graveyard.'))).toEqual(['none']);
  });
  it('two targets of one graveyard need a graveyard that has two', () => {
    const spell = readCard('Test Pair', 'Sorcery', '{B}', 'Exile two target cards from a single graveyard.');
    const offered = (yards: typeof a[][]): boolean => {
      const t = playTable({ hands: [[spell], []], graveyards: yards });
      try { t.cast(0, 'Test Pair'); } catch { return false; }
      return t.sc.state.zones.exile.length === 2;
    };
    expect(offered([[c], [a]])).toBe(false);
    // What is taken when nobody says otherwise is a legal choice too.
    expect(offered([[c], [a, b]])).toBe(true);
  });
});

describe('a player shuffles target cards from their graveyard into their library', () => {
  const spell = readCard('Test Stream', 'Instant', '{U}', 'Target player shuffles up to three target cards from their graveyard into their library.');
  const table = () => playTable({ hands: [[spell], []], graveyards: [[c], [a, b, d]], libraries: [[], [deck('Test Old')]] });
  it('takes only cards of that player', () => {
    const t = table();
    t.cast(0, 'Test Stream', aimAt([1], ['Test Ash', 'Test Bone']));
    expect(t.names(t.sc.state.zones.library[1]!).sort()).toEqual(['Test Ash', 'Test Bone', 'Test Old']);
    expect(t.names(t.sc.state.zones.graveyard[1]!)).toEqual(['Test Dust']);
    expect(() => table().cast(0, 'Test Stream', aimAt([1], ['Test Clay']))).toThrow(/player chosen before/);
  });
  it('shuffles that library when no card is chosen', () => {
    const t = playTable({ hands: [[spell], []], libraries: [[], [a, b, c, d]] });
    const shuffled = JSON.stringify(t.sc.state.rng);
    t.cast(0, 'Test Stream', aimAt([1], []));
    expect(JSON.stringify(t.sc.state.rng)).not.toBe(shuffled);
  });
  it('cards, and theirs, or it is not read', () => {
    expect(readings(written('Test Odd', 'Instant', '{U}', 'Target player shuffles up to three target creatures from their graveyard into their library.'))).toEqual(['none']);
  });
});
