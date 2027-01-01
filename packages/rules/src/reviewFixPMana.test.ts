// What a source that goes to pay for its own mana still says, and the mana other permanents add (mana.ts, tapMade.ts; CR 106.12, 605.3b, 605.4a).
import { describe, expect, it } from 'vitest';
import { manaSources } from './mana.js';
import type { Chooser, PlayTable } from './testing/play.js';
import { aimAt, both, playedWhole, readCard } from './testing/play.js';
import type { CardSpec } from './testing/scenario.js';
import { basic, placed } from './testing/scenario.js';

const made = (t: PlayTable): string => t.sc.state.players[0]!.pool.map((u) => u.type).sort().join('');
const table = (field: (CardSpec | ReturnType<typeof placed>)[], pool = '', hand: CardSpec[] = []): PlayTable =>
  playedWhole({ pools: [pool, ''], battlefield: [field, []], hands: [hand, []], libraries: [Array.from({ length: 5 }, () => basic('Forest')), []] });
const tap = (t: PlayTable, name: string, ability: number, choice: number | null, choose: Chooser = () => undefined): void => {
  t.d.act(0, { t: 'manaAbility', obj: t.sc.id(name), ability, choice });
  for (let i = 0; i < 6 && t.sc.state.pending; i++) {
    const p = t.sc.state.pending.prompts[0]!;
    t.asked.push(p);
    t.d.act(0, { t: 'answer', prompt: p.id, answer: choose(p, t) ?? p.default } as never);
  }
};
const TWICE = 'If you tap a permanent for mana, it produces twice as much of that mana instead.';
const twice = readCard('Test Mirror', 'Enchantment', '{1}', TWICE);

describe('a source sacrificed for its own mana', () => {
  it.each([['', 1], [', next to an effect that doubles it', 2]])('whose ability does something else too%s: it was tapped for the mana all the same (CR 106.12b, 608.2h)', (how, n) => {
    const orb = readCard('Test Orb', 'Artifact', '{1}', '{1}, {T}, Sacrifice ~: Add {G}. You gain 1 life.');
    const t = table([orb, ...(how ? [twice] : [])], 'C');
    t.activate(0, 'Test Orb', 0);
    expect([made(t), t.life(0), t.sc.find('Test Orb').zone]).toStrictEqual(['G'.repeat(n), 41, 'graveyard']);
  });
  it.each([['{T}', 'GG'], ['{T}, Sacrifice ~', 'G']])('"%s": what it says of mana itself goes with it', (cost, out) => {
    const t = table([readCard('Test Lens', 'Artifact', '{1}', TWICE + '\n' + cost + ': Add {G}.')]);
    expect(manaSources(t.sc.state, t.sc.lib, 0).map((s) => s.produces)).toStrictEqual([[[...out]]]);
    tap(t, 'Test Lens', 1, null);
    expect(made(t)).toBe(out);
  });
  it('what another permanent says stays', () => {
    const t = table([twice, readCard('Test Chip', 'Artifact', '{1}', '{T}, Sacrifice ~: Add {G}.')]);
    tap(t, 'Test Chip', 0, null);
    expect(made(t)).toBe('GG');
  });
});

describe('mana added to that of a land', () => {
  const well = readCard('Test Well', 'Land', '', 'Test Well enters with three charge counters on it.\n{T}, Remove X charge counters from Test Well: Add X mana of any one color.');
  const growth = readCard('Test Growth', 'Enchantment — Aura', '{0}', 'Enchant land\nWhenever enchanted land is tapped for mana, its controller adds an additional two mana in any combination of colors.');
  it('is chosen also where the land makes X (CR 605.4a)', () => {
    const t = table([placed(well, { counters: { charge: 3 } })], '', [growth]);
    t.cast(0, 'Test Growth', aimAt(['Test Well']));
    const asked: string[] = [];
    tap(t, 'Test Well', 1, null, (p) => {
      if (p.body.k === 'chooseNumber') return { k: 'chooseNumber', n: 2 };
      if (p.body.k !== 'modes') return undefined;
      const { texts } = p.body;
      asked.push(String(texts.length));
      return { k: 'modes', modes: [texts.length === 5 ? 4 : texts.findIndex((x) => x.endsWith('{U}{B}'))] };
    });
    expect([asked, made(t), t.sc.find('Test Well').counters.charge]).toStrictEqual([['5', '15'], 'BGGU', 1]);
  });
  it('of the chosen color only (CR 607.2d)', () => {
    const oath = readCard('Test Oath', 'Enchantment', '{0}', "As ~ enters, choose a color.\nWhenever a land's ability causes you to add one or more mana of the chosen color, add an additional one mana of that color.");
    const t = table([readCard('Test Pond', 'Land', '', '{T}: Add {C}{G}.')], '', [oath]);
    t.cast(0, 'Test Oath', both((p) => (p.body.k === 'chooseColor' ? { k: 'chooseColor', color: 'G' } : undefined)));
    expect(manaSources(t.sc.state, t.sc.lib, 0).map((s) => s.produces)).toStrictEqual([[['C', 'G', 'G']]]);
    tap(t, 'Test Pond', 0, null);
    expect(made(t)).toBe('CGG');
  });
});
