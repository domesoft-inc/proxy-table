import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';

const anchor = written('Anchor', 'Sorcery', '{U}', "As an additional cost to cast this spell, sacrifice an artifact or creature.\nSearch your library for an Equipment card, put that card onto the battlefield, then shuffle. If it has mana value less than the sacrificed permanent's mana value, scry 2.");
const ox = written('Ox', 'Creature — Ox', '{4}{G}', '', { pt: '2/2' });
const rod = written('Rod', 'Artifact — Equipment', '{1}', '');
const fill = (i: number) => written('F' + i, 'Sorcery', '{9}', '');

describe('a cheaper find than what was given up', () => {
  it('scries', () => {
    const t = playTable({ hands: [[anchor], []], battlefield: [[ox], []], libraries: [[rod, fill(1), fill(2)], []] });
    t.cast(0, 'Anchor', (p) => (p.body.k === 'chooseObjects' && p.body.from.includes(t.sc.id('Rod')) ? { k: 'chooseObjects', objs: [t.sc.id('Rod')] } : undefined));
    expect(t.sc.find('Rod').zone).toBe('battlefield');
    expect(t.asked.filter((p) => p.body.k === 'chooseObjects').length).toBeGreaterThan(2);   // the sacrifice, the search, then the scry
  });
});
