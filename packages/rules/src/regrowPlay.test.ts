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
