// Collecting evidence (CR 701.59) from card text to the table.
import { describe, expect, it } from 'vitest';
import { decide, newMemory } from './bot/index.js';
import { EVIDENCE_TITLE } from './promptTitles.js';
import { countNamed, playTable, readCard, readings, written, type PlayTable } from './testing/play.js';
import { basic, creature } from './testing/scenario.js';
import { viewFor } from './view.js';

const woods = Array.from({ length: 9 }, (_x, i) => basic('Forest', 'Spare Wood ' + i));
const old = (name: string, n: number) => creature(name, '{' + n + '}', 1, 1);
const sleuth = readCard('Test Sleuth', 'Creature — Human Detective', '{2}', '{1}, Collect evidence 4: Draw a card.\nWhenever you collect evidence, create a 1/1 colorless Thopter artifact creature token with flying.', '2/2');
const deed = readCard('Test Deed', 'Sorcery', '{0}', 'As an additional cost to cast this spell, you may collect evidence 6. (Exile cards with total mana value 6 or greater from your graveyard.)\nDraw a card. If evidence was collected, draw two cards instead.');
const offered = (t: PlayTable, name: string) => viewFor(t.sc.state, t.sc.lib, 0).myActions.some((a) => a.action.t === 'activate' && a.action.obj === t.sc.id(name));
function use(t: PlayTable, choose?: Parameters<PlayTable['cast']>[2]): void {
  const act = viewFor(t.sc.state, t.sc.lib, 0).myActions.map((a) => a.action).find((a) => a.t === 'activate');
  t.activate(0, 'Test Sleuth', act?.t === 'activate' ? act.ability : -1, choose);
}

describe('collect evidence (CR 701.59)', () => {
  it('exiles the cards chosen, whose mana values must reach the number, and is seen by what waits for it', () => {
    const t = playTable({ battlefield: [[sleuth]], graveyards: [[old('Test A', 1), old('Test B', 3), old('Test C', 5), basic('Forest', 'Test Wood')]], libraries: [woods, woods] });
    let refused = '';
    use(t, (p, x) => {
      if (p.title !== EVIDENCE_TITLE) return undefined;
      try { x.d.act(0, { t: 'answer', prompt: p.id, answer: { k: 'chooseObjects', objs: [t.sc.id('Test B'), t.sc.id('Test Wood')] } } as never); } catch (e) { refused = String(e); }
      return { k: 'chooseObjects', objs: [t.sc.id('Test A'), t.sc.id('Test B')] };
    });
    expect(refused).toContain('total mana value 3');
    expect(['Test A', 'Test B', 'Test C', 'Test Wood'].map((n) => t.sc.find(n).zone)).toStrictEqual(['exile', 'exile', 'graveyard', 'graveyard']);
    expect([t.hand(0).length, countNamed(t, 'Thopter')]).toStrictEqual([1, 1]);
  });
  it('is not offered when the graveyard is too small (CR 701.59b)', () => {
    const t = playTable({ battlefield: [[sleuth]], graveyards: [[old('Test A', 1), old('Test B', 2)], [old('Test C', 5)]], libraries: [woods, woods] });
    expect(offered(t, 'Test Sleuth')).toBe(false);
  });
  it('as an additional cost: paid or not, and the spell knows (CR 701.59c)', () => {
    for (const [yes, cards] of [[true, 2], [false, 1]] as const) {
      const t = playTable({ hands: [[deed]], graveyards: [[old('Test C', 7)]], libraries: [woods, woods] });
      t.cast(0, 'Test Deed', (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes } : undefined));
      expect([t.hand(0).length, t.sc.find('Test C').zone]).toStrictEqual([cards, yes ? 'exile' : 'graveyard']);
    }
  });
  it('inside an effect, with what comes of it; the computer player gives up no more than it takes', () => {
    const crow = readCard('Test Crow', 'Creature — Bird', '{0}', 'When this creature enters, you may collect evidence 4. When you do, put a +1/+1 counter on target creature you control.', '1/1');
    const t = playTable({ hands: [[crow]], graveyards: [[old('Test A', 1), old('Test B', 2), old('Test C', 4)]], libraries: [woods, woods] });
    t.cast(0, 'Test Crow', (p) => {
      if (p.title !== EVIDENCE_TITLE) return p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined;
      const move = decide(viewFor(t.sc.state, t.sc.lib, 0), newMemory(), { level: 'steady', own: () => undefined, dice: () => 0.99 });
      return move?.t === 'answer' ? move.answer : undefined;
    });
    expect([t.sc.find('Test Crow').counters['+1/+1'], t.sc.find('Test A').zone, t.sc.find('Test C').zone]).toStrictEqual([1, 'graveyard', 'exile']);
  });
  it('as the price of ward', () => {
    const calm = readCard('Test Calm', 'Creature — Ox', '{2}', 'Ward—Collect evidence 4.', '2/2');
    const zap = readCard('Test Zap', 'Instant', '{0}', 'Destroy target creature.');
    for (const [n, zone] of [[4, 'graveyard'], [3, 'battlefield']] as const) {
      const t = playTable({ hands: [[zap]], battlefield: [[], [calm]], graveyards: [[old('Test A', n)]], libraries: [woods, woods] });
      t.cast(0, 'Test Zap', (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined));
      expect(t.sc.find('Test Calm').zone).toBe(zone);
    }
  });
  it('leaves an amount it cannot work out to the players', () => {
    expect(readings(written('Test Search', 'Creature — Ox', '{2}', 'When this creature enters, you may collect evidence X. When you do, draw X cards.', { pt: '1/1' }))).not.toStrictEqual(['understood']);
  });
});
