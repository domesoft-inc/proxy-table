import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';
import { chars } from './characteristics.js';

const circlet = written('Circlet', 'Artifact — Equipment', '{4}', 'As long as this Equipment is attached to a creature, the first time you would create one or more tokens each turn, you may instead create that many tokens that are copies of equipped creature.\nEquip {2}');
const ox = written('Ox', 'Creature — Ox', '{G}', '', { pt: '2/2' });
const call = written('Call', 'Sorcery', '{W}', 'Create two 1/1 white Soldier creature tokens.');
const again = written('Call Again', 'Sorcery', '{W}', 'Create two 1/1 white Soldier creature tokens.');

describe('copies of the equipped creature in place of tokens (CR 614.1a)', () => {
  it('offers it the first time each turn only', () => {
    const t = playTable({ hands: [[call, again], []], battlefield: [[circlet, ox], []] });
    t.sc.state.objects[t.sc.id('Circlet')]!.attachedTo = { obj: t.sc.id('Ox') };
    const yes = (p: import('./prompts.js').Prompt): import('./prompts.js').Answer | undefined => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined);
    const names = () => t.sc.state.zones.battlefield.filter((id) => t.sc.state.objects[id]!.kind === 'token').map((id) => chars(t.sc.state, t.sc.lib, id).name);
    t.cast(0, 'Call', yes);
    expect(names()).toEqual(['Ox', 'Ox']);
    t.cast(0, 'Call Again', yes);
    expect(names().slice(2)).toEqual(['Soldier', 'Soldier']);
  });
});
