import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';

const smith = written('Smith', 'Creature — Human', '{U}', "{T}: Target artifact creature's controller sacrifices it. That player may search their library for a noncreature artifact card, put it onto the battlefield, then shuffle.", { pt: '1/1' });
const golem = written('Golem', 'Artifact Creature — Golem', '{3}', '', { pt: '3/3' });
const orb = written('Orb', 'Artifact', '{5}', '');

describe("a permanent its controller sacrifices (CR 701.21a)", () => {
  it('goes to their graveyard and they may search', () => {
    const t = playTable({ hands: [[], []], battlefield: [[smith], [golem]], libraries: [[], [orb]] });
    t.activate(0, 'Smith', 0, (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: t.sc.id('Golem') }]] }
      : p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.slice(0, 1) } : undefined));
    expect([t.sc.find('Golem').zone, t.sc.find('Orb').zone]).toEqual(['graveyard', 'battlefield']);
  });
});
