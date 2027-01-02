// What mana abilities make and who made it (mana.ts; CR 605.1b, 605.4a, 106.6, 106.12b, 601.2f).
import { describe, expect, it } from 'vitest';
import { legalActions } from './engine.js';
import { manaSources } from './mana.js';
import { aimAt, playedWhole, readCard } from './testing/play.js';
import type { PlayTable } from './testing/play.js';
import type { CardSpec } from './testing/scenario.js';
import { basic } from './testing/scenario.js';

const made = (t: PlayTable): string => t.sc.state.players[0]!.pool.map((u) => u.type).sort().join('');
const may = (t: PlayTable, name: string): boolean => legalActions(t.sc.state, t.sc.lib, 0).some(({ action: a }) => a.t === 'cast' && a.obj === t.sc.id(name));
const gain = (cost: string, text = '') => readCard('Test Gift', 'Sorcery', cost, text + 'You gain 1 life.');
const table = (field: CardSpec[], hand: CardSpec[] = []) => playedWhole({ pools: ['', ''], battlefield: [field, []], hands: [hand, []] });

describe('a mana ability whose cost came to nothing', () => {
  const filter = readCard('Test Filter', 'Artifact', '{1}', '{1}, {T}: Add {G}.');
  const aid = (n: number) => readCard('Test Aid', 'Enchantment — Aura', '{1}', `Enchant artifact\nEnchanted artifact's activated abilities cost {${n}} less to activate.`);
  it('is planned by a payment as any other', () => {
    const t = playedWhole({ pools: ['', ''], battlefield: [[filter], []], hands: [[gain('{G}')], []] });
    expect([may(t, 'Test Gift'), manaSources(t.sc.state, t.sc.lib, 0).length]).toStrictEqual([false, 0]);
    const u = playedWhole({ pools: ['CC', ''], battlefield: [[filter], []], hands: [[gain('{G}'), aid(1)], []] });
    u.cast(0, 'Test Aid', aimAt(['Test Filter']));
    u.sc.state.players[0]!.pool = [];
    u.cast(0, 'Test Gift');
    expect(u.life(0)).toBe(41);
  });
});

describe('X mana where an effect asks how much it is', () => {
  const well = readCard('Test Well', 'Land', '', 'Test Well enters with three charge counters on it.\n{T}, Remove X charge counters from Test Well: Add X mana of any one color.');
  const damp = (make: string) => readCard('Test Damp', 'Artifact', '{3}', `If a land is tapped for two or more mana, it produces ${make} instead of any other type and amount.`);
  it.each<[number, string]>([[3, 'C'], [1, 'G']])('X = %i makes %s', (x, out) => {
    const t = table([well, damp('{C}')]);
    t.sc.find('Test Well').counters.charge = 3;
    t.d.act(0, { t: 'manaAbility', obj: t.sc.id('Test Well'), ability: 1, choice: null });
    for (let i = 0; i < 4 && t.sc.state.pending; i++) {
      const p = t.sc.state.pending.prompts[0]!;
      t.d.act(0, { t: 'answer', prompt: p.id, answer: p.body.k === 'modes' ? { k: 'modes', modes: [4] } : { k: 'chooseNumber', n: x } } as never);
    }
    expect(made(t)).toBe(out);
  });
});

describe('mana another permanent adds', () => {
  it('was made by that permanent, whatever it is', () => {
    const dryad = readCard('Test Dryad', 'Creature — Dryad', '{G}', 'Whenever a player taps a Forest for mana, that player adds an additional {G}.', '1/1');
    const only = gain('{G}', 'Spend only mana produced by creatures to cast this spell.\n');
    const tapped = (field: CardSpec[]): PlayTable => {
      const t = table(field, [only]);
      t.d.act(0, { t: 'manaAbility', obj: t.sc.id('Forest'), ability: 0, choice: null });
      expect(made(t)).toBe('GG');
      return t;
    };
    const t = tapped([basic('Forest'), dryad]);
    t.cast(0, 'Test Gift');
    expect([t.life(0), made(t)]).toStrictEqual([41, 'G']);
    expect(may(tapped([basic('Forest'), readCard('Test Shrine', 'Enchantment', '{G}', dryad.card.text)]), 'Test Gift')).toBe(false);
  });
});
