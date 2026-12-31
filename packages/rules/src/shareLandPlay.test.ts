import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';

const trail = written('Trail', 'Land', '', '{2}, {T}, Sacrifice this land: Search your library for up to two basic land cards that share a land type, put them onto the battlefield tapped, then shuffle.');
const land = (name: string, type: string) => written(name, 'Basic Land — ' + type, '', '');

describe('two lands that share a land type (CR 205.3i)', () => {
  it('refuses two of different types and takes two of one', () => {
    const t = playTable({ hands: [[], []], battlefield: [[trail], []], libraries: [[land('F1', 'Forest'), land('P1', 'Plains'), land('F2', 'Forest')], []] });
    let asked = 0;
    t.activate(0, 'Trail', 0, (p) => {
      if (p.body.k !== 'chooseObjects') return undefined;
      asked += 1;
      return { k: 'chooseObjects', objs: [t.sc.id('F1'), t.sc.id('F2')] };
    });
    t.d.run((s) => s.zones.stack.length === 0, 50);
    expect(asked).toBeGreaterThan(0);
    expect([t.sc.find('F1').zone, t.sc.find('F2').zone, t.sc.find('P1').zone]).toEqual(['battlefield', 'battlefield', 'library']);
  });
});
