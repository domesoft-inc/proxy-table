import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';

const survey = written('Survey', 'Sorcery', '{G}', 'Look at the top six cards of your library. Put up to two land cards from among them onto the battlefield tapped and the rest on the bottom of your library in a random order. If you put fewer than two lands onto the battlefield this way, proliferate a number of times equal to the difference.');
const rock = written('Stone', 'Artifact', '{1}', '');
const field = written('Field', 'Land', '', '');
const fill = (i: number) => written('F' + i, 'Sorcery', '{9}', '');

describe('lands put down, and proliferate for each one short', () => {
  it('proliferates once when only one land is found', () => {
    const t = playTable({ hands: [[survey], []], battlefield: [[rock], []], libraries: [[field, fill(1), fill(2), fill(3), fill(4), fill(5)], []] });
    t.sc.find('Stone').counters.charge = 1;
    const events = t.cast(0, 'Survey', (p) => p.body.k === 'chooseObjects' && p.body.from.includes(t.sc.id('Stone')) ? { k: 'chooseObjects', objs: [t.sc.id('Stone')] } : (p.body.k === 'chooseObjects' && p.body.max > 0 && p.body.from.includes(t.sc.id('Field')) ? { k: 'chooseObjects', objs: [t.sc.id('Field')] }
      : undefined));
    expect(t.sc.find('Field').status.tapped).toBe(true);
    expect(t.sc.find('Stone').counters.charge).toBe(2);
    expect(events.filter((e) => e.e.k === 'proliferated')).toHaveLength(1);
  });
});
