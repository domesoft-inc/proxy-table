// The most-played cards that were still by hand, one construct each, read from invented text and played once.
import { expect, it } from 'vitest';
import { chars } from './characteristics.js';
import type { Action } from './actions.js';
import { apply } from './engine.js';
import { aimAt, playedWhole, readCard, type PlayTable } from './testing/play.js';
import { compileText } from './text/compile.js';
import { placed } from './testing/scenario.js';

const of = (t: PlayTable, name: string) => chars(t.sc.state, t.sc.lib, t.sc.id(name));
const being = (name: string, pt = '2/2', text = '', type = 'Creature — Bear', cost = '{1}{G}') => readCard(name, type, cost, text, pt);
const spell = (text: string, cost = '{1}{G}', name = 'Test Spell', type = 'Sorcery') => readCard(name, type, cost, text);
const thing = (name: string, text: string, type = 'Artifact', cost = '{2}') => readCard(name, type, cost, text);
const understood = (text: string, isSpell = true) => compileText(text, { isSpell }).every((a) => a.conf === 'understood');

it("counters that can't be removed pay for nothing (CR 118.3)", () => {
  const keep = thing('Nightmare', "Stun counters can't be removed from permanents your opponents control.");
  const play = (text: string, mine: boolean): string | null => {
    const ox = placed(being('Ox', '2/2', text), { counters: { stun: 2 } } as never);
    const t = playedWhole({ battlefield: mine ? [[keep, ox], []] : [[keep], [ox]] });
    if (!mine) t.d.act(0, { t: 'pass' });
    const a: Action = text.includes('Add') ? { t: 'manaAbility', obj: t.sc.id('Ox'), ability: 0, choice: null } : { t: 'activate', obj: t.sc.id('Ox'), ability: 0 };
    const r = apply(t.sc.state, t.sc.lib, mine ? 0 : 1, a, t.sc.state.v);
    return r.ok ? null : r.reason;
  };
  for (const text of ['Remove a stun counter from this creature: You gain 3 life.', 'Remove a stun counter from a creature you control: You gain 3 life.', 'Remove a stun counter from this creature: Add {G}.']) {
    expect(play(text, true)).toBeNull();
    expect(play(text, false)).toMatch(/can't be removed|not enough|cannot|can't be paid/i);
  }
});
void understood; void aimAt; void of; void spell;
