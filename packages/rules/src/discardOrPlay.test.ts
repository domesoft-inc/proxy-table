import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';

const talent = written('Talent', 'Enchantment', '{B}', 'When this enchantment enters, each opponent discards two cards unless they discard a nonland card.');
const rock = written('Rock', 'Artifact', '{1}', '');
const a = written('Land A', 'Land', '', '');
const b = written('Land B', 'Land', '', '');

describe('two cards, or one of the right kind (CR 118.12a)', () => {
  it('takes one nonland card when offered', () => {
    const t = playTable({ hands: [[talent], [rock, a, b]] });
    t.cast(0, 'Talent', (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.slice(0, p.body.max) } : undefined));
    expect(t.hand(1)).toHaveLength(2);
    expect(t.sc.find('Rock').zone).toBe('graveyard');
  });
  it('takes two when there is no such card', () => {
    const t = playTable({ hands: [[talent], [a, b]] });
    t.cast(0, 'Talent', (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.slice(0, p.body.max) } : undefined));
    expect(t.hand(1)).toHaveLength(0);
  });
});
