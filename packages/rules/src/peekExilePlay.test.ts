import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';

const peeper = written('Peeper', 'Creature — Vampire', '{B}', "When this creature enters, look at target opponent's hand. You may choose a nonland card from it. If you do, that player exiles that card, then draws a card.", { pt: '2/2' });
const rock = written('Rock', 'Artifact', '{1}', '');
const next = written('Next', 'Artifact', '{2}', '');

describe('taking a card from a hand, and a card back for it (CR 608.2c)', () => {
  const run = (take: boolean) => {
    const t = playTable({ hands: [[peeper], [rock]], libraries: [[], [next]] });
    t.cast(0, 'Peeper', (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: take ? p.body.from.slice(0, 1) : [] } : undefined));
    return [t.sc.find('Rock').zone, t.sc.find('Next').zone];
  };
  it('draws only when a card was taken', () => {
    expect(run(true)).toEqual(['exile', 'hand']);
    expect(run(false)).toEqual(['hand', 'library']);
  });
});
