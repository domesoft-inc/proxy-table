import { describe, expect, it } from 'vitest';
import { written, playTable, readings } from './testing/play.js';
import { chars } from './characteristics.js';

const page = written('Page', 'Sorcery', '{G}', 'You gain 1 life.');
const yes = (p: { body: { k: string } }) => (p.body.k === 'yesNo' ? { k: 'yesNo' as const, yes: true } : undefined);

describe('review findings', () => {
  it('asks each player how many to draw (CR 121.1)', () => {
    const call = written('Call', 'Sorcery', '{U}', 'Each player draws up to two cards.');
    const t = playTable({ hands: [[call], []], libraries: [[page, page], [page, page]] });
    t.cast(0, 'Call', (p) => (p.body.k === 'chooseNumber' ? { k: 'chooseNumber', n: p.seat === 0 ? 0 : 2 } : undefined));
    expect(t.sc.state.players.map((_p, i) => t.sc.state.zones.hand[i]!.length)).toEqual([0, 2]);
  });

  it('counts a paid multikicker as kicked (CR 702.33c)', () => {
    const drum = written('Drum', 'Sorcery', '{G}', 'Multikicker {1}\nYou gain 1 life. If this spell was kicked, you gain 5 life.');
    const forests = [0, 1].map((i) => written('Wood ' + i, 'Basic Land — Forest', '', ''));
    const t = playTable({ hands: [[drum], []], battlefield: [forests, []] });
    t.cast(0, 'Drum', (p) => (p.body.k === 'chooseNumber' ? { k: 'chooseNumber', n: 1 } : yes(p)));
    expect(t.sc.state.players[0]!.life).toBe(46);
  });

  it('sacrifices the greatest mana value, not the greatest power (CR 202.3)', () => {
    const edict = written('Edict', 'Sorcery', '{B}', 'Each opponent sacrifices a creature with the greatest mana value among creatures and planeswalkers they control.');
    const big = written('Big', 'Creature — Ox', '{5}', '', { pt: '2/2' });
    const small = written('Small', 'Creature — Ox', '{1}', '', { pt: '5/5' });
    const t = playTable({ hands: [[edict], []], battlefield: [[], [big, small]] });
    t.cast(0, 'Edict');
    expect([t.sc.find('Big').zone, t.sc.find('Small').zone]).toEqual(['graveyard', 'battlefield']);
  });

  it('does not read +X/+X as a number', () => {
    const tilt = written('Tilt', 'Instant', '{W}', 'Exile target Equipment, or creatures you control get +X/+X until end of turn.');
    expect(JSON.stringify(tilt.extra)).not.toContain('null');
  });

  it('gives a second target inside "creatures target player controls" its own number (CR 115.1)', () => {
    const both = written('Both', 'Sorcery', '{W}', 'Tap creatures target player controls. Untap target creature.');
    expect(readings(both)).toEqual(['understood']);
    expect(JSON.stringify(both.extra)).toContain('"i":1');
  });

  it('asks once for a spell that is copied and then returned', () => {
    const turn = written('Back Turn', 'Instant', '{U}', "Copy target instant or sorcery spell, then return it to its owner's hand. You may choose new targets for the copy.");
    expect(JSON.stringify(turn.extra)).not.toContain('"i":1');
  });

  it('keeps untargeted damage off a protected player (CR 702.16e)', () => {
    const ward = written('Ward', 'Enchantment', '{W}', 'You and creatures you control have protection from artifacts.');
    const fan = written('Fan', 'Artifact', '{1}', '{T}: Fan deals 1 damage to each opponent.');
    const t = playTable({ battlefield: [[fan], [ward]] });
    t.activate(0, 'Fan', 0);
    expect(t.sc.state.players[1]!.life).toBe(40);
  });

  it('counts a static ability behind the second door (CR 709.5)', () => {
    const house = written('Porch // Loft', 'Enchantment — Room', '{W} // {1}{W}', 'You gain 1 life whenever a creature you control dies.\n\n---\n\nCreatures you control get +1/+1.', { layout: 'split' });
    const cub = written('Cub', 'Creature — Bear', '{G}', '', { pt: '2/2' });
    const t = playTable({ battlefield: [[house, cub], []] });
    t.sc.state.objects[t.sc.state.zones.battlefield[0]!]!.unlocked = [1];
    t.sc.state.nextTimestamp++;
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Cub')).power).toBe(3);
  });
});
