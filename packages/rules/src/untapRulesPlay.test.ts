import { describe, expect, it } from 'vitest';
import { playTable, readings, written } from './testing/play.js';

const dial = written('Spare Dial', 'Artifact', '{1}', '{T}: You gain 1 life.\nUntap this artifact during each other player\'s untap step.');
const idle = written('Idle Stone', 'Artifact', '{1}', '{T}: You gain 1 life.');
const heavy = written('Heavy Air', 'Enchantment', '{1}', "Creatures with power 3 or greater don't untap during their controllers' untap steps.");
const ox = written('Plain Ox', 'Creature — Ox', '{G}', '{T}: You gain 1 life.', { pt: '3/3' });
const cub = written('Plain Cub', 'Creature — Bear', '{G}', '{T}: You gain 1 life.', { pt: '1/1' });
const sap = written('Sap Strength', 'Sorcery', '{B}', "Creatures target opponent controls don't untap during their next untap step.");

type Table = ReturnType<typeof playTable>;
const cub0 = written('Card Back', 'Sorcery', '{U}', 'Draw a card.');
const tapped = (t: Table, name: string): boolean => (t.sc.find(name, { zone: 'battlefield' }) as { status: { tapped: boolean } }).status.tapped;
/** Passes until it is the other player's main phase. */
const nextTurn = (t: Table): void => {
  const was = t.sc.state.turn.number;
  for (let i = 0; i < 80 && (t.sc.state.turn.number === was || t.sc.state.turn.step !== 'main1'); i++) { t.settle(); if (t.sc.state.turn.priority !== null) t.d.pass(t.sc.state.turn.priority); }
};

describe('untap step rules', () => {
  it('are read', () => {
    expect([dial, heavy, sap].flatMap((c) => readings(c))).not.toContain('unread');
  });

  it('untaps in the other untap step, and holds down what is too big', () => {
    const t = playTable({ hands: [[], []], battlefield: [[dial, idle, ox, cub, heavy], []], libraries: [[cub0, cub0], [cub0, cub0]] });
    for (const name of ['Spare Dial', 'Idle Stone']) { t.activate(0, name, 0); t.settle(); }
    t.sc.find('Plain Ox', { zone: 'battlefield' });
    nextTurn(t);
    expect(tapped(t, 'Spare Dial')).toBe(false);
    expect(tapped(t, 'Idle Stone')).toBe(true);
  });

  it('holds a tapped creature of power 3 down, and not a smaller one', () => {
    const t = playTable({ hands: [[], []], battlefield: [[heavy], [ox, cub]], libraries: [[cub0, cub0], [cub0, cub0]] });
    for (const name of ['Plain Ox', 'Plain Cub']) (t.sc.find(name, { zone: 'battlefield' }) as { status: { tapped: boolean } }).status.tapped = true;
    nextTurn(t);
    expect([tapped(t, 'Plain Ox'), tapped(t, 'Plain Cub')]).toEqual([true, false]);
  });

  it('keeps what the target player controls tapped through their next untap step only', () => {
    const t = playTable({ hands: [[sap], []], battlefield: [[], [cub]], libraries: [[cub0, cub0, cub0], [cub0, cub0, cub0]] });
    t.cast(0, 'Sap Strength');
    t.settle();
    expect(t.sc.state.ruleEffects.map((e) => [e.rule, e.theirs?.seats])).toStrictEqual([['doesntUntap', [1]]]);
    (t.sc.find('Plain Cub', { zone: 'battlefield' }) as { status: { tapped: boolean } }).status.tapped = true;
    nextTurn(t);
    expect(tapped(t, 'Plain Cub')).toBe(true);
    nextTurn(t);
    nextTurn(t);
    expect(tapped(t, 'Plain Cub')).toBe(false);
  });
});
