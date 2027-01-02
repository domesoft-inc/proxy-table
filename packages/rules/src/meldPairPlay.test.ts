// "If you both own and control ~ and a creature named Mara, exile them, then meld them into ..." (CR 701.42, 712.4a),
// as a triggered and an activated ability, behind a payment, and beside another condition.
import { describe, expect, it } from 'vitest';
import type { Card } from '@proxytable/shared';
import { chars } from './characteristics.js';
import { playTable, written } from './testing/play.js';
import type { PlayTable } from './testing/play.js';
import { basic, placed, type CardSpec } from './testing/scenario.js';
import { compileCard } from './text/compile.js';
import { explainAbility } from './text/explain.js';

const NAMES = ['Mara, the Left', 'Orrin, the Right', 'Mara, Whole Again'];
const whole = written('Mara, Whole Again', 'Legendary Creature — Angel', '', 'Flying', { pt: '9/10' });
const read = (text: string) => compileCard({ ...written('Mara, the Left', 'Legendary Creature — Angel', '{2}', text, { pt: '4/3' }).card, cmc: 2, printings: [] } as unknown as Card, null, { names: NAMES }).faces[0]?.abilities ?? [];
const left = (text: string): CardSpec => ({ ...written('Mara, the Left', 'Legendary Creature — Angel', '{2}', '', { pt: '4/3', back: whole }), extra: read(text) });
const right = (type = 'Legendary Creature — Angel'): CardSpec => written('Orrin, the Right', type, '{2}', '', type.includes('Creature') ? { pt: '5/5' } : {});
const AND = 'if you both own and control Mara and a creature named Orrin, the Right, ';
const MELD = 'exile them, then meld them into Mara, Whole Again.';
const on = (t: PlayTable): string[] => t.names(t.sc.state.zones.battlefield).sort();
const end = (t: PlayTable): void => { t.d.act(0, { t: 'fix', op: { op: 'setStep', step: 'end', active: 0 } }); t.settle((p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined)); };

describe('two cards that meld', () => {
  it('is read, and said again', () => {
    const [a] = read('At the beginning of your end step, ' + AND + MELD);
    expect([a?.conf, a && explainAbility(a)]).toEqual(['understood', 'At the beginning of your end step, if you both own and control ~ and a creature named Orrin, the Right, exile them, then meld them into the other side of ~.']);
    expect(read('At the beginning of your end step, ' + MELD).map((x) => x.conf)).toEqual(['none']);
    expect(read('At the beginning of your end step, ' + AND + 'exile them, then meld them into Mara, Whole Again and draw a card.').map((x) => x.conf)).toEqual(['none']);
  });
  it('become one permanent at the end step, both cards in it', () => {
    const t = playTable({ battlefield: [[left('At the beginning of your end step, ' + AND + MELD), right()], []] });
    end(t);
    expect([on(t), t.sc.state.zones.exile.length]).toEqual([['Mara, Whole Again'], 1]);
    const d = chars(t.sc.state, t.sc.lib, t.sc.id('Mara, Whole Again'));
    expect([d.power, d.toughness, d.types]).toEqual([9, 10, ['creature']]);
  });
  it('do not when the other is missing, no creature, or somebody else\'s', () => {
    for (const mine of [[], [right('Legendary Artifact')], [placed(right(), { controller: 1 } as never)]]) {
      const t = playTable({ battlefield: [[left('At the beginning of your end step, ' + AND + MELD), ...mine], []] });
      end(t);
      expect(on(t)).toContain('Mara, the Left');
    }
  });
  it('by an activated ability, and by one behind a payment', () => {
    const t = playTable({ battlefield: [[left('{3}, {T}: If you both own and control Mara and a creature named Orrin, the Right, ' + MELD), right()], []] });
    t.activate(0, 'Mara, the Left', 0);
    expect(on(t)).toEqual(['Mara, Whole Again']);
    for (const [pool, done] of [['WWW', true], ['WW', false]] as const) {
      const u = playTable({ pools: [pool, ''], battlefield: [[left('At the beginning of your end step, ' + AND + 'you may pay {3}. If you do, ' + MELD), right()], []] });
      end(u);
      expect(on(u).includes('Mara, Whole Again')).toBe(done);
    }
  });
  it('only with enough lands in the graveyard, when that is asked too', () => {
    for (const n of [3, 4]) {
      const t = playTable({ battlefield: [[left('At the beginning of your end step, if there are four or more land cards in your graveyard and you both own and control Mara and a creature named Orrin, the Right, ' + MELD), right()], []],
        graveyards: [Array.from({ length: n }, (_x, i) => basic('Forest', 'Wood ' + i)), []] });
      end(t);
      expect(on(t).includes('Mara, Whole Again')).toBe(n === 4);
    }
  });
});
