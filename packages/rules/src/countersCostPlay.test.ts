import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';

const warden = written('Warden', 'Creature — Wall', '{U}', '{1}, Remove three counters from among other artifacts, creatures, and planeswalkers you control: Put an indestructible counter on this creature.', { pt: '3/5' });
const ox = written('Ox', 'Creature — Ox', '{G}', '', { pt: '2/2' });
const rod = written('Rod', 'Artifact', '{2}', '');

describe('removing counters from among permanents (CR 118.3)', () => {
  it('asks where each comes from and what kind', () => {
    const t = playTable({ hands: [[], []], battlefield: [[warden, ox, rod], []] });
    t.sc.state.objects[t.sc.id('Ox')]!.counters['+1/+1'] = 2;
    t.sc.state.objects[t.sc.id('Rod')]!.counters.charge = 1;
    t.sc.state.objects[t.sc.id('Rod')]!.counters.stun = 1;
    let n = 0;
    t.activate(0, 'Warden', 0, (p) => {
      if (p.body.k === 'chooseObjects') return { k: 'chooseObjects', objs: [n++ < 2 ? t.sc.id('Ox') : t.sc.id('Rod')] };
      if (p.body.k === 'chooseType') return { k: 'chooseType', type: 'stun' };
      return undefined;
    });
    expect([t.sc.find('Ox').counters['+1/+1'], t.sc.find('Rod').counters, t.sc.find('Warden').counters.indestructible]).toEqual([undefined, { charge: 1 }, 1]);
  });
});
