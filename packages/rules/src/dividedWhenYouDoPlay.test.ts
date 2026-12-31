// A divided amount after "when you do" and "if you do" (CR 601.2d, 603.3d, 603.12a).
import { describe, expect, it } from 'vitest';
import { both, countersOf, playTable, readCard, readings, say, written, type Chooser } from './testing/play.js';
import { basic } from './testing/scenario.js';

const elf = (name: string): ReturnType<typeof readCard> => readCard(name, 'Creature — Elf', '{G}', '', '2/6');
const relic = readCard('Test Relic', 'Artifact', '{1}', '');
const charm = (text: string): ReturnType<typeof readCard> => readCard('Test Charm', 'Sorcery', '{G}', text);
/** Both named creatures as the targets, and these shares. */
const split = (names: string[], ...amounts: number[]): Chooser => (p, t) => (p.body.k === 'targets' ? { k: 'targets', chosen: [names.map((n) => ({ obj: t.sc.find(n).id }))] } : p.body.k === 'divide' ? { k: 'divide', amounts } : undefined);
const FOES = ['Test Archer', 'Test Druid'];

describe('divided after a choice', () => {
  it.each(['When you do', 'If you do'])('%s: the damage of an artifact given up', (then) => {
    const text = 'When Test Smith enters, you may sacrifice an artifact. ' + then + ', Test Smith deals 4 damage divided as you choose among any number of targets.';
    for (const yes of [true, false]) {
      const t = playTable({ hands: [[readCard('Test Smith', 'Creature — Dwarf', '{R}', text, '1/1')], []], battlefield: [[relic], FOES.map(elf)] });
      t.cast(0, 'Test Smith', both(say(yes), split(FOES, 3, 1)));
      expect(FOES.map((n) => t.sc.find(n).damage)).toStrictEqual(yes ? [3, 1] : [0, 0]);
    }
  });
  it('X counters, X just paid', () => {
    const t = playTable({ hands: [[charm('You may pay {X}. When you do, distribute X +1/+1 counters among any number of target Elves.')], []], battlefield: [[...FOES.map(elf), basic('Forest'), basic('Forest'), basic('Forest')], []] });
    t.cast(0, 'Test Charm', both(split(FOES, 1, 2), (p) => (p.body.k === 'chooseNumber' ? { k: 'chooseNumber', n: 3 } : undefined), say(true)));
    expect(FOES.map((n) => countersOf(t, n))).toStrictEqual([1, 2]);
  });
  it('X paid only on resolution is not there to divide: by hand', () => {
    expect(readings(written('Test Charm', 'Sorcery', '{G}', 'You may pay {X}. If you do, distribute X +1/+1 counters among any number of target Elves.'))).not.toContain('understood');
  });
});
