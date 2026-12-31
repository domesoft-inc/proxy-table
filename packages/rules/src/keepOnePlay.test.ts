import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';

const general = written('General', 'Legendary Planeswalker — General', '{B}', '[−1]: Each opponent chooses a permanent they control of each permanent type and sacrifices the rest.', { loyalty: '4' });
const roamer = written('Roamer', 'Legendary Planeswalker — Roamer', '{W}', '[−1]: For each player, choose a creature that player controls. Each player sacrifices all creatures they control not chosen this way.', { loyalty: '4' });
const bear = written('Bear', 'Creature — Bear', '{1}{G}', '', { pt: '2/2' });
const ox = written('Ox', 'Creature — Ox', '{4}{G}', '', { pt: '5/5' });
const rock = written('Rock', 'Artifact', '{1}', '');
const stone = written('Stone', 'Artifact', '{2}', '');

const names = (t: ReturnType<typeof playTable>): string[] => ['Bear', 'Ox', 'Rock', 'Stone'].filter((n) => t.sc.find(n).zone === 'battlefield');

describe('keeping one and sacrificing the rest (CR 701.21)', () => {
  it('keeps one of each permanent type of an opponent', () => {
    const t = playTable({ hands: [[], []], battlefield: [[general], [bear, ox, rock, stone]] });
    t.sc.find('General').counters.loyalty = 4;
    t.activate(0, 'General', 0, (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.slice(-1) } : undefined));
    expect(names(t)).toEqual(['Ox', 'Stone']);
  });
  it('keeps one creature of each player and leaves the rest of the board', () => {
    const t = playTable({ hands: [[], []], battlefield: [[roamer, bear], [ox, written('Cub', 'Creature — Bear', '{G}', '', { pt: '1/1' }), rock]] });
    t.sc.find('Roamer').counters.loyalty = 4;
    t.activate(0, 'Roamer', 0, (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.slice(0, 1) } : undefined));
    expect([t.sc.find('Bear').zone, t.sc.find('Ox').zone, t.sc.find('Cub').zone, t.sc.find('Rock').zone]).toEqual(['battlefield', 'battlefield', 'graveyard', 'battlefield']);
  });
});
