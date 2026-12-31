import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { playTable, readings, written } from './testing/play.js';
import type { Chooser } from './testing/play.js';

const mimic = written('Quiet Mimic', 'Creature — Shapeshifter', '{U}', "You may have this creature enter as a copy of any creature on the battlefield, except it's an artifact in addition to its other types.", { pt: '0/0' });
const greeter = written('Door Greeter', 'Creature — Human', '{W}', 'When Door Greeter enters, you gain 1 life.', { pt: '1/1' });
const hydra = written('Coiled Thing', 'Creature — Snake', '{G}', 'Coiled Thing enters with two +1/+1 counters on it.', { pt: '1/1' });
const cave = written('Mirror Hollow', 'Land', '', 'You may have this land enter tapped as a copy of any land on the battlefield.');
const spring = written('Plain Spring', 'Basic Land — Island', '', '');

const choose = (name: string): Chooser => (prompt, t) => {
  if (prompt.body.k !== 'chooseObjects') return undefined;
  const found = prompt.body.from.find((id) => chars(t.sc.state, t.sc.lib, id).name === name);
  return { k: 'chooseObjects', objs: found ? [found] : [] };
};

describe('entering as a copy', () => {
  it('is read', () => {
    expect([...readings(mimic), ...readings(cave)]).toEqual(['understood', 'understood']);
  });

  it('takes the copied values before its abilities are looked at, with the exception', () => {
    const t = playTable({ hands: [[mimic], []], battlefield: [[greeter], []] });
    t.cast(0, 'Quiet Mimic', choose('Door Greeter'));
    t.settle(choose('Door Greeter'));
    expect(t.life(0)).toBe(41);
    const copy = t.sc.state.zones.battlefield.map((id) => chars(t.sc.state, t.sc.lib, id)).filter((d) => d.name === 'Door Greeter');
    expect(copy.length).toBe(2);
    expect(copy.some((d) => d.types.includes('artifact'))).toBe(true);
  });

  it('enters with the counters the copied card enters with', () => {
    const t = playTable({ hands: [[mimic], []], battlefield: [[hydra], []] });
    t.cast(0, 'Quiet Mimic', choose('Coiled Thing'));
    t.settle(choose('Coiled Thing'));
    const made = t.sc.state.zones.battlefield.map((id) => chars(t.sc.state, t.sc.lib, id)).find((d) => d.types.includes('artifact'));
    expect([made?.power, made?.toughness]).toEqual([3, 3]);
  });

  it('dies as itself when nothing is chosen, and a land copy enters tapped', () => {
    const t = playTable({ hands: [[mimic, cave], []], battlefield: [[spring], []] });
    t.cast(0, 'Quiet Mimic', choose('nothing'));
    t.settle(choose('nothing'));
    expect(t.sc.state.zones.battlefield.length).toBe(1);
    t.d.act(0, { t: 'playLand', obj: t.sc.id('Mirror Hollow'), face: 'front' });
    t.settle(choose('Plain Spring'));
    const lands = t.sc.state.zones.battlefield.map((id) => chars(t.sc.state, t.sc.lib, id));
    expect(lands.map((d) => d.name)).toEqual(['Plain Spring', 'Plain Spring']);
    expect(lands[1]?.tapped).toBe(true);
  });
});
