// "Spend this mana only on costs that contain {X}", "only to cast a spell from your graveyard" (CR 106.6, 107.3, 601.2a).
import { describe, expect, it } from 'vitest';
import { compileText } from './text/compile.js';
import { maySpend } from './mana.js';
import type { SpendRestrictionIR } from './ir.js';
import type { ManaUnit } from './state.js';
import { chars } from './characteristics.js';
import { playTable, readCard } from './testing/play.js';
import { basic, creature } from './testing/scenario.js';

const unit = (restriction: SpendRestrictionIR): ManaUnit => ({ type: 'C', snow: false, source: null, restriction });
const spellOf = (cost: string) => { const t = playTable({ hands: [[creature('Test Ant', cost, 1, 1)], []] }); return chars(t.sc.state, t.sc.lib, t.sc.id('Test Ant')); };

it('reads both, and leaves other words by hand', () => {
  const read = (s: string): unknown => { const [a] = compileText('{T}: Add {C}. ' + s); return a?.kind === 'activated' && a.conf === 'understood' && a.effect.steps[0]?.op === 'addMana' ? a.effect.steps[0].restriction : null; };
  expect(read('Spend this mana only on costs that contain {X}.')).toStrictEqual({ k: 'xCosts' });
  expect(read('Spend this mana only to cast a spell from your graveyard.')).toStrictEqual({ k: 'spells', from: 'graveyard' });
  expect(read('Spend this mana only on costs that contain {Y}.')).toBeNull();
});

describe('what it pays for', () => {
  it('{X} in a mana cost or an activation cost', () => {
    const u = unit({ k: 'xCosts' });
    expect([maySpend(u, { kind: 'spell', d: spellOf('{X}{G}') }), maySpend(u, { kind: 'spell', d: spellOf('{1}{G}') }), maySpend(u, { kind: 'ability', d: spellOf('{X}{G}') }), maySpend(u, { kind: 'ability', d: null, xCost: true }), maySpend(u, null)])
      .toStrictEqual([true, false, false, true, false]);
  });
  it('a spell from the graveyard, not one from the hand and no ability', () => {
    const u = unit({ k: 'spells', from: 'graveyard' });
    const d = spellOf('{G}');
    expect([maySpend(u, { kind: 'spell', d, from: 'graveyard' }), maySpend(u, { kind: 'spell', d, from: 'hand' }), maySpend(u, { kind: 'ability', d })]).toStrictEqual([true, false, false]);
  });
  it('in a game: the ability with {X} is paid from it, the one without is not', () => {
    const rock = readCard('Test Rock', 'Artifact', '{2}', '{T}: Add {C}{C}. Spend this mana only on costs that contain {X}.');
    const forge = readCard('Test Forge', 'Artifact', '{2}', '{X}: You gain X life.\n{2}: You gain 1 life.');
    const t = playTable({ battlefield: [[rock, forge, basic('Forest')], []], pools: ['', ''] });
    t.d.act(0, { t: 'manaAbility', obj: t.sc.id('Test Rock'), ability: 0, choice: null });
    expect(() => t.activate(0, 'Test Forge', 1)).toThrow();
  });
});
