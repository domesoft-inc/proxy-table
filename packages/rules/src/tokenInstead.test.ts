// Replacement effects that make different tokens (CR 614.1a): another kind instead, or one of each.
import { describe, expect, it } from 'vitest';
import { isAutomatic } from './effects/automatic.js';
import { explainAbility } from './text/explain.js';
import { playTable, written } from './testing/play.js';
import type { PlayTable } from './testing/play.js';
import type { CardSpec } from './testing/scenario.js';

const read = (c: CardSpec) => { for (const a of c.extra) { expect([a.conf, isAutomatic(a), a.span?.text]).toStrictEqual(['understood', true, a.span?.text]); expect(explainAbility(a)).not.toMatch(/undefined|\[object/); } return c; };
const enchantment = (name: string, text: string) => read(written(name, 'Enchantment', '{W}', text));
const spell = (text: string) => read(written('Test Spell', 'Sorcery', '{0}', text));
const tokens = (t: PlayTable) => t.sc.state.zones.battlefield.map((id) => t.names([id])[0]!).filter((n) => !n.startsWith('Test ')).sort();

describe('other tokens instead', () => {
  const host = () => enchantment('Test Host', 'If one or more creature tokens would be created under your control, that many 4/4 white Angel creature tokens with flying and vigilance are created instead.');
  it('the same number of the other kind', () => {
    const t = playTable({ hands: [[spell('Create two 1/1 white Soldier creature tokens.')], []], battlefield: [[host()], []] });
    t.cast(0, 'Test Spell');
    expect(tokens(t)).toStrictEqual(['Angel', 'Angel']);
  });
  it('a token that is no creature is left alone', () => {
    const t = playTable({ hands: [[spell('Create a Treasure token.')], []], battlefield: [[host()], []] });
    t.cast(0, 'Test Spell');
    expect(tokens(t)).toStrictEqual(['Treasure']);
  });
});

describe('one of each instead', () => {
  const works = () => enchantment('Test Works', 'If you would create a Clue, Food, or Treasure token, instead create one of each.');
  it('a Treasure becomes one of each', () => {
    const t = playTable({ hands: [[spell('Create a Treasure token.')], []], battlefield: [[works()], []] });
    t.cast(0, 'Test Spell');
    expect(tokens(t)).toStrictEqual(['Clue', 'Food', 'Treasure']);
  });
  it('other tokens are left alone', () => {
    const t = playTable({ hands: [[spell('Create a 1/1 white Soldier creature token.')], []], battlefield: [[works()], []] });
    t.cast(0, 'Test Spell');
    expect(tokens(t)).toHaveLength(1);
  });
});
