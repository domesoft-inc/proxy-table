// "Your team" in a game without teams is you (CR 102.4).
import { expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { both, pick, playedWhole, readCard, say } from './testing/play.js';

const being = (name: string, kind: string, text = '') => readCard('Test ' + name, 'Creature — ' + kind, '{1}', text, '2/2');
const has = (t: ReturnType<typeof playedWhole>, name: string, kw: string): boolean => chars(t.sc.state, t.sc.lib, t.sc.id(name)).abilities.some((a) => a.ir.kind === 'keyword' && a.ir.kw === kw);

it('what your team controls is what you control', () => {
  const t = playedWhole({ players: 3, battlefield: [[being('Captain', 'Knight', 'Warriors your team controls have haste.'), being('Ax', 'Warrior')], [being('Foe', 'Warrior')], []] });
  expect(['Test Ax', 'Test Foe', 'Test Captain'].map((n) => has(t, n, 'haste'))).toEqual([true, false, false]);
});

it('counters: one more on yours, not on theirs', () => {
  const pir = being('Helper', 'Elf', 'If one or more counters would be put on a permanent your team controls, that many plus one of each of those kinds of counters are put on that permanent instead.');
  const t = playedWhole({ players: 2, hands: [[readCard('Test Gift', 'Sorcery', '{0}', 'Put two +1/+1 counters on each creature.')], []], battlefield: [[pir], [being('Foe', 'Warrior')]] });
  t.cast(0, 'Test Gift');
  expect(['Test Helper', 'Test Foe'].map((n) => t.sc.find(n).counters['+1/+1'])).toEqual([3, 2]);
});

it('a discard is offered to you alone, and only the discard draws', () => {
  for (const yes of [true, false]) {
    const seeker = being('Seeker', 'Warrior', 'When ~ enters, each player on your team may discard a card, then each player who discarded a card this way draws a card.');
    const rock = (n: number) => readCard('Test Rock ' + n, 'Artifact', '{1}', '');
    const t = playedWhole({ players: 2, hands: [[seeker, rock(1)], [rock(2)]], libraries: [[rock(3)], [rock(4)]] });
    t.cast(0, 'Test Seeker', both(say(yes), pick('Test Rock 1')));
    expect([t.names(t.hand(0)), t.hand(1).length], String(yes)).toEqual([[yes ? 'Test Rock 3' : 'Test Rock 1'], 1]);
  }
});

it('any number of creatures of yours given up, two mana for each', () => {
  const t = playedWhole({ players: 2, pools: ['', ''], hands: [[readCard('Test Harvest', 'Sorcery', '{0}', 'Your team may sacrifice any number of creatures. For each creature sacrificed this way, you add {B}{B}.')], []], battlefield: [[being('Ax', 'Ox'), being('Bo', 'Ox'), being('Cy', 'Ox')], [being('Foe', 'Ox')]] });
  t.cast(0, 'Test Harvest', both(say(true), pick('Test Ax', 'Test Bo')));
  expect([t.sc.state.players[0]!.pool.map((u) => u.type), t.sc.find('Test Cy').zone, t.sc.find('Test Foe').zone]).toEqual([['B', 'B', 'B', 'B'], 'battlefield', 'battlefield']);
});
