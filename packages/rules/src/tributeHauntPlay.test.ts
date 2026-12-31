// Tribute (CR 702.104) and haunt (CR 702.55) from card text to the table.
import { describe, expect, it } from 'vitest';
import { decide, newMemory } from './bot/index.js';
import type { Answer, Prompt } from './prompts.js';
import { TRIBUTE_TITLE } from './promptTitles.js';
import { countNamed, playTable, readCard, readings, written, type PlayTable } from './testing/play.js';
import { basic, creature } from './testing/scenario.js';
import { viewFor } from './view.js';

const woods = Array.from({ length: 20 }, (_x, i) => basic('Forest', 'Spare Wood ' + i));
const libraries = [woods, woods];
const kill = readCard('Test Strike', 'Instant', '{0}', 'Destroy target creature.');
const sees = (t: PlayTable, name: string) => [...viewFor(t.sc.state, t.sc.lib, 1).battlefield, ...viewFor(t.sc.state, t.sc.lib, 1).exile].find((o) => o.rules?.name === name)?.rules;
const at = (t: PlayTable, name: string) => (p: Prompt): Answer | undefined => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: t.sc.id(name) }]] } : undefined);

describe('tribute (CR 702.104)', () => {
  const snake = readCard('Test Snake', 'Creature — Snake', '{0}', "Tribute 2 (As this creature enters, an opponent of your choice may put two +1/+1 counters on it.)\nWhen this creature enters, if tribute wasn't paid, create two 1/1 white Bird creature tokens with flying.", '1/1');
  const enter = (yes: boolean, players = 2) => {
    const t = playTable({ players, hands: [[snake]], libraries: Array.from({ length: players }, () => woods) });
    const asked: [string, number][] = [];
    t.cast(0, 'Test Snake', (p) => {
      if (/tribute/.test(p.title)) asked.push([p.body.k, p.seat]);
      return p.title === TRIBUTE_TITLE ? { k: 'yesNo', yes } : p.body.k === 'choosePlayer' ? { k: 'choosePlayer', seat: 2 } : undefined;
    });
    return { t, asked, pt: sees(t, 'Test Snake')?.pt, birds: countNamed(t, 'Bird') };
  };
  it('paid: it has the counters and the other ability does not trigger', () => {
    const { pt, birds, asked } = enter(true);
    expect([pt, birds, asked]).toStrictEqual([[3, 3], 0, [['yesNo', 1]]]);
  });
  it('not paid: the other ability triggers', () => {
    const { pt, birds } = enter(false);
    expect([pt, birds]).toStrictEqual([[1, 1], 2]);
  });
  it('with several opponents its controller chooses who is asked', () => {
    expect(enter(true, 3).asked).toStrictEqual([['choosePlayer', 0], ['yesNo', 2]]);
  });
  it('not paid counts still when the creature is gone before the trigger resolves', () => {
    const t = playTable({ hands: [[snake, kill]], libraries });
    t.d.act(0, { t: 'cast', obj: t.sc.id('Test Snake'), face: 'front' });
    t.d.run((s) => s.zones.stack.length === 1 && s.zones.battlefield.length === 1 && s.turn.priority === 0, 40);
    t.cast(0, 'Test Strike', at(t, 'Test Snake'));
    t.settle();
    expect(countNamed(t, 'Bird')).toBe(2);
  });
  it('the computer player pays a small tribute and not a great one', () => {
    const pays = (n: number): unknown => {
      const big = readCard('Test Big Snake', 'Creature — Snake', '{0}', 'Tribute ' + n + "\nWhen this creature enters, if tribute wasn't paid, you gain 4 life.", '1/1');
      const t = playTable({ hands: [[big]], libraries });
      let said: unknown = null;
      t.cast(0, 'Test Big Snake', (p) => {
        if (p.title !== TRIBUTE_TITLE) return undefined;
        const move = decide(viewFor(t.sc.state, t.sc.lib, p.seat), newMemory(), { level: 'steady', own: () => undefined, dice: () => 0.99 });
        said = move?.t === 'answer' ? move.answer : null;
        return said as Answer;
      });
      return said;
    };
    expect([pays(2), pays(6)]).toStrictEqual([{ k: 'yesNo', yes: true }, { k: 'yesNo', yes: false }]);
  });
});

describe('haunt (CR 702.55)', () => {
  const ghost = readCard('Test Ghost', 'Creature — Spirit', '{0}', 'Haunt (When this creature dies, exile it haunting target creature.)\nWhen this creature enters or the creature it haunts dies, you gain 3 life.', '1/1');
  const prayer = readCard('Test Prayer', 'Sorcery', '{0}', 'You gain 1 life.\nHaunt (When this spell card is put into a graveyard after resolving, exile it haunting target creature.)\nWhen the creature this card haunts dies, you gain 5 life.');
  const strikes = (n: number) => Array.from({ length: n }, (_x, i) => readCard('Test Strike ' + i, 'Instant', '{0}', 'Destroy target creature.'));
  const ox = creature('Test Ox', '{1}', 2, 2);
  const cow = creature('Test Cow', '{1}', 2, 2);
  it('a creature: exiled as it dies, and triggers again when the creature it haunts dies', () => {
    const t = playTable({ hands: [[ghost, ...strikes(3)]], battlefield: [[], [ox, cow]], libraries });
    t.cast(0, 'Test Ghost');
    expect(t.life(0)).toBe(43);
    let first = true;
    t.cast(0, 'Test Strike 0', (p) => { if (p.body.k !== 'targets') return undefined; const name = first ? 'Test Ghost' : 'Test Ox'; first = false; return at(t, name)(p); });
    expect(t.sc.find('Test Ghost').zone).toBe('exile');
    expect([sees(t, 'Test Ghost')?.marks, sees(t, 'Test Ox')?.marks]).toStrictEqual([['haunting Test Ox'], ['haunted by Test Ghost']]);
    t.cast(0, 'Test Strike 1', at(t, 'Test Cow'));
    expect(t.life(0)).toBe(43);
    t.cast(0, 'Test Strike 2', at(t, 'Test Ox'));
    expect([t.life(0), t.sc.find('Test Ghost').zone]).toStrictEqual([46, 'exile']);
  });
  it('a sorcery: after it resolves, not when it is countered', () => {
    const t = playTable({ hands: [[prayer, ...strikes(1)]], battlefield: [[], [ox]], libraries });
    t.cast(0, 'Test Prayer', at(t, 'Test Ox'));
    expect([t.life(0), t.sc.find('Test Prayer').zone]).toStrictEqual([41, 'exile']);
    t.cast(0, 'Test Strike 0', at(t, 'Test Ox'));
    expect(t.life(0)).toBe(46);
    const stop = readCard('Test Stop', 'Instant', '{0}', 'Counter target spell.');
    const u = playTable({ hands: [[prayer, stop]], battlefield: [[], [ox]], libraries });
    u.put(0, 'Test Prayer');
    u.cast(0, 'Test Stop', at(u, 'Test Prayer'));
    u.settle();
    expect([u.life(0), u.sc.find('Test Prayer').zone]).toStrictEqual([40, 'graveyard']);
  });
  it('with no creature to haunt the card stays in the graveyard; a fix sets what it haunts', () => {
    const t = playTable({ hands: [[prayer, ...strikes(1)]], battlefield: [[], []], libraries });
    t.cast(0, 'Test Prayer');
    expect(t.sc.find('Test Prayer').zone).toBe('graveyard');
    const u = playTable({ hands: [strikes(1)], exile: [[prayer]], battlefield: [[], [ox]], libraries });
    u.d.act(0, { t: 'fix', op: { op: 'haunt', obj: u.sc.id('Test Prayer'), on: u.sc.id('Test Ox') } });
    expect(sees(u, 'Test Prayer')?.marks).toStrictEqual(['haunting Test Ox']);
    u.cast(0, 'Test Strike 0', at(u, 'Test Ox'));
    expect(u.life(0)).toBe(45);
  });
  it('is read whole or not at all', () => {
    const all = (text: string) => readings(written('Test Card', 'Creature — Spirit', '{1}', text));
    expect(all('When this creature enters or the creature it haunts dies, choose one —\n• You gain 1 life.\n• Draw a card.')).toStrictEqual(['understood', 'understood']);
    expect(all('When this creature enters or the creature it haunts dies, feel sad.')).not.toContain('understood');
    expect(all("When this creature enters, if tribute wasn't paid, sing.")).not.toContain('understood');
  });
});
