// "If you would copy a spell one or more times, instead copy it that many times plus an additional time. You may choose new
// targets for the additional copy" (CR 614.1a, 707.10, 707.10c).
import { describe, expect, it } from 'vitest';
import { aimAt, both, playedWhole, readCard, type Chooser } from './testing/play.js';
import { creature } from './testing/scenario.js';

const staff = (name: string) => readCard(name, 'Artifact', '{0}', 'If you would copy a spell one or more times, instead copy it that many times plus an additional time. You may choose new targets for the additional copy.');
const ping = () => readCard('Test Ping', 'Instant', '{0}', 'Test Ping deals 1 damage to target creature.');
const ox = () => creature('Test Ox', '{2}', 2, 20);
const elk = () => creature('Test Elk', '{2}', 2, 20);

/** Ping at the Ox, then copied in response by a spell of seat `by`; every question about new targets is answered with the Elk. */
function copied(text: string, own: number, theirs: number, by: 0 | 1 = 0) {
  const twin = readCard('Test Twin', 'Instant', '{0}', text);
  const staffs = (n: number, of: string) => Array.from({ length: n }, (_x, i) => staff(of + ' Staff ' + 'AB'[i]));
  const t = playedWhole({ hands: by === 0 ? [[ping(), twin], []] : [[ping()], [twin]], battlefield: [[...staffs(own, 'Test'), ox(), elk()], staffs(theirs, 'Their')] });
  let asked = 0;
  const anew: Chooser = (p, ...more) => {
    if (p.body.k !== 'targets' || p.title !== 'choosing new targets for a copy') return undefined;
    asked += 1;
    return aimAt(['Test Elk'])(p, ...more);
  };
  t.put(0, 'Test Ping', aimAt(['Test Ox']));
  if (by === 1) t.d.pass(0);
  t.cast(by, 'Test Twin', anew);
  t.settle(both(anew));
  const hurt = (n: string) => t.sc.state.objects[t.sc.id(n)]?.damage;
  return { ox: hurt('Test Ox'), elk: hurt('Test Elk'), asked };
}

describe('an additional copy', () => {
  it('is made, and only it may get new targets when the effect itself says nothing of them', () => {
    expect(copied('Copy target instant or sorcery spell.', 0, 0)).toStrictEqual({ ox: 2, elk: 0, asked: 0 });
    expect(copied('Copy target instant or sorcery spell.', 1, 0)).toStrictEqual({ ox: 2, elk: 1, asked: 1 });
  });
  it('comes on top of several, and each such rule adds one', () => {
    expect(copied('Copy target instant or sorcery spell twice.', 1, 0)).toStrictEqual({ ox: 3, elk: 1, asked: 1 });
    expect(copied('Copy target instant or sorcery spell.', 2, 0)).toStrictEqual({ ox: 2, elk: 2, asked: 2 });
    expect(copied('Copy target instant or sorcery spell. You may choose new targets for the copy.', 1, 0)).toStrictEqual({ ox: 1, elk: 2, asked: 2 });
  });
  it('is for the copies of its controller, whoever cast the spell', () => {
    expect(copied('Copy target instant or sorcery spell.', 0, 1)).toStrictEqual({ ox: 2, elk: 0, asked: 0 });
    expect(copied('Copy target instant or sorcery spell.', 1, 0, 1)).toStrictEqual({ ox: 2, elk: 0, asked: 0 });
    expect(copied('Copy target instant or sorcery spell.', 0, 1, 1)).toStrictEqual({ ox: 2, elk: 1, asked: 1 });
  });
  it('adds none where nothing is copied, nor to copies of an ability', () => {
    // Storm (CR 702.40a): none for the first spell of the turn, one and one more for the second.
    const gust = (name: string) => readCard(name, 'Sorcery', '{0}', 'You gain 1 life.\nStorm');
    const g = playedWhole({ hands: [[gust('Test Gust'), gust('Test Gale')], []], battlefield: [[staff('Test Staff')], []] });
    g.cast(0, 'Test Gust');
    expect(g.life(0)).toBe(41);
    g.cast(0, 'Test Gale');
    expect(g.life(0)).toBe(44);
    const rod = readCard('Test Rod', 'Artifact', '{0}', '{T}: You gain 1 life.');
    const echo = readCard('Test Echo', 'Instant', '{0}', 'Copy target activated ability you control.');
    const t = playedWhole({ hands: [[echo], []], battlefield: [[staff('Test Staff'), rod], []] });
    t.d.act(0, { t: 'activate', obj: t.sc.id('Test Rod'), ability: 0 });
    t.cast(0, 'Test Echo');
    t.settle();
    expect(t.life(0)).toBe(42);
  });
});
