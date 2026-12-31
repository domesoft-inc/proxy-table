import { describe, expect, it } from 'vitest';
import { aimAt, playTable, readCard, written } from './testing/play.js';
import { creature, findAll } from './testing/scenario.js';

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
  it('what is said of them after it is said of them, not of you: "... sacrifices it, then creates X tokens"', () => {
    const swarm = readCard('Swarm Bargain', 'Instant', '{G}', "Target creature's controller sacrifices it, then creates X 1/1 green Elf creature tokens, where X is that creature's power.");
    const toll = readCard('Test Toll', 'Instant', '{B}', "Target creature's controller sacrifices it and loses 2 life.");
    const t = playTable({ hands: [[swarm, toll], []], battlefield: [[], [golem, creature('Test Bear', '{G}', 2, 2)]] });
    t.cast(0, 'Swarm Bargain', aimAt(['Golem']));
    const elves = findAll(t.sc.state, t.sc.lib, 'Elf');
    expect(elves.map((o) => o.controller)).toStrictEqual([1, 1, 1]);
    t.cast(0, 'Test Toll', aimAt(['Test Bear']));
    expect([t.life(0), t.life(1)]).toStrictEqual([40, 38]);
  });
});
