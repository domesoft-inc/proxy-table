// Wordings the card-text reader took for something else than they say: one game for each.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';

import type { Chooser, PlayTable } from './testing/play.js';
import { aimAt, both, option, playTable, playedWhole, readCard, say } from './testing/play.js';
import { basic } from './testing/scenario.js';
import { compileText } from './text/compile.js';

const deck = (n = 12) => Array.from({ length: n }, (_x, i) => basic('Forest', 'Spare Wood ' + i));
const spell = (text: string, name = 'Test Spell', cost = '{0}') => readCard(name, 'Instant', cost, text);
const being = (name: string, text = '', pt = '2/2', cost = '{G}', type = 'Creature — Test') => readCard(name, type, cost, text, pt);
const shown = (t: PlayTable, name: string) => chars(t.sc.state, t.sc.lib, t.sc.id(name));
const there = (t: PlayTable): string[] => t.names(t.sc.state.zones.battlefield).sort();
const conf = (text: string, isSpell = true) => compileText(text, { isSpell }).map((a) => a.conf);
const number = (n: number): Chooser => (p) => (p.body.k === 'chooseNumber' ? { k: 'chooseNumber', n } : p.body.k === 'x' ? { k: 'x', x: n } : undefined);

describe('as it enters', () => {
  it('a form it takes has its color and its card types (CR 614.1c, 105.3)', () => {
    const t = playedWhole({ hands: [[being('Shifter', 'As ~ enters, it becomes your choice of a 3/3 red creature or a 2/2 blue artifact creature with flying in addition to its other types.', '0/0')], []] });
    t.cast(0, 'Shifter', option(1));
    const d = shown(t, 'Shifter');
    expect([d.power, d.toughness, d.colors, d.types, d.keywords]).toEqual([2, 2, ['U'], ['creature', 'artifact'], ['flying']]);
  });
  it('a word of a form that is not understood is not passed over', () => {
    expect(conf('As ~ enters, it becomes your choice of a 3/3 strange creature or a 2/2 blue creature.', false)).toEqual(['none']);
  });
  it.each([
    ['sacrifice two creatures', ['Beast']],
    ['sacrifice a green creature', ['Beast']],
    ['you may sacrifice two creatures', ['Beast']],
  ])('%s: never itself (CR 614.13a)', (what, left) => {
    const t = playedWhole({ hands: [[being('Beast', 'As ~ enters, ' + what + '.')], []], battlefield: [[being('Ant')], []] });
    t.cast(0, 'Beast', both(say(true), (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.slice(0, p.body.max) } : undefined)));
    expect(there(t).filter((n) => n === 'Beast')).toEqual(left);
  });
  it('returns two lands, neither of them itself', () => {
    const t = playedWhole({ hands: [[readCard('Cave', 'Land', '', 'As ~ enters, return two lands you control to their owner\'s hand.')], []], battlefield: [[basic('Forest', 'Wood')], []] });
    t.d.act(0, { t: 'playLand', obj: t.sc.id('Cave'), face: 'front' });
    t.settle((p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.slice(0, p.body.max) } : undefined));
    expect(there(t)).toEqual(['Cave']);
  });
});
