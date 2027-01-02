// Cards revealed until there is one for each opponent, handed out one each, and goaded with no end
// (CR 701.20a, 110.2a, 608.2d, 611.2a, 701.15a-b).
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { goadedBy, ruleBoard } from './rules.js';
import { playedWhole, readCard, readings, written, type Chooser, type PlayTable } from './testing/play.js';
import { basic } from './testing/scenario.js';
import { defaultAnswer, waitingOn } from './index.js';

const being = (name: string) => readCard('Test ' + name, 'Creature — Bear', '{1}', '', '2/2');
const UNTIL = 'When ~ enters, reveal cards from the top of your library until you reveal X creature cards, where X is the number of opponents you have. ';
const swap = readCard('Test Giver', 'Creature — Bear', '{0}', UNTIL + "Put those creature cards onto the battlefield, then shuffle. They're goaded for the rest of the game. For each of those permanents, choose a different opponent. Each opponent gains control of the permanent for which they were chosen.", '1/1');
const direct = (rest: string) => readCard('Test Giver', 'Creature — Bear', '{0}', UNTIL + "Put those cards onto the battlefield, one under each opponent's control" + rest + " They're goaded for the rest of the game.", '1/1');
const library = [basic('Forest', 'W1'), being('Ant'), being('Bee'), basic('Forest', 'W2'), being('Cat'), being('Dog'), basic('Forest', 'W3')];
const table = (card: ReturnType<typeof being>, top = library, players = 4): PlayTable => playedWhole({ players, hands: [[card]], libraries: [top, ...Array.from({ length: players - 1 }, () => [basic('Forest'), basic('Forest'), basic('Forest')])] });
/** Gives each next one to the opponent furthest round the table that is still offered. */
const last: Chooser = (p) => (p.body.k === 'choosePlayer' ? { k: 'choosePlayer', seat: p.body.options.at(-1) as number } : undefined);
const whose = (t: PlayTable): Record<string, number> => Object.fromEntries(['Ant', 'Bee', 'Cat', 'Dog'].flatMap((n) => t.sc.all('Test ' + n, { zone: 'battlefield' }).map((o): [string, number] => [n, chars(t.sc.state, t.sc.lib, o.id).controller])));
const goaders = (t: PlayTable, name: string): number[] => [...goadedBy(t.sc.state, ruleBoard(t.sc.state, t.sc.lib), chars(t.sc.state, t.sc.lib, t.sc.id(name)))];
const asked = (t: PlayTable) => t.asked.flatMap((p) => (p.body.k === 'choosePlayer' ? [[p.seat, p.body.text, p.body.options]] : []));

describe.each([
  ['put there first and then given away', swap],
  ['put there under their control', direct(', then shuffle.')],
  ['the same, with the rest on the bottom', direct(', and the rest on the bottom of your library in any order.')],
])('%s', (_how, card) => {
  it('one for each opponent, as you say', () => {
    const t = table(card);
    t.cast(0, 'Test Giver', last);
    expect(whose(t)).toEqual({ Ant: 3, Bee: 2, Cat: 1 });
    // The last one has only one opponent left to go to.
    expect(asked(t)).toEqual([[0, 'Which opponent gets Test Ant?', [1, 2, 3]], [0, 'Which opponent gets Test Bee?', [1, 2]]]);
    expect(t.sc.find('Test Dog').zone).toBe('library');
    expect(t.sc.state.zones.library[0]).toHaveLength(4);
    expect(t.sc.find('Test Ant').owner).toBe(0);
  });
  it('fewer cards than opponents: some get none; one opponent: nothing is asked', () => {
    const few = table(card, [basic('Forest', 'W1'), being('Ant'), basic('Forest', 'W2')]);
    few.cast(0, 'Test Giver', last);
    expect(whose(few)).toEqual({ Ant: 3 });
    const two = table(card, library, 2);
    two.cast(0, 'Test Giver');
    expect([whose(two), asked(two)]).toEqual([{ Ant: 1 }, []]);
  });
  it('goaded by you, also after your next turn has come', () => {
    const t = table(card);
    t.cast(0, 'Test Giver');
    const read = () => ['Test Ant', 'Test Bee', 'Test Cat'].map((n) => goaders(t, n));
    expect(read()).toEqual([[0], [0], [0]]);
    const from = t.sc.state.turn.number;
    for (let i = 0; i < 900 && !(t.sc.state.turn.number > from && t.sc.state.turn.active === 1 && t.sc.state.turn.number > from + 4); i++) {
      const who = waitingOn(t.sc.state)[0]?.seat ?? 0;
      const next = defaultAnswer(t.sc.state, t.sc.lib, who);
      if (!next) throw new Error('nothing to do');
      t.d.act(who, next);
    }
    expect(t.sc.state.turn.number).toBeGreaterThan(from + 4);
    for (const n of ['Test Ant', 'Test Bee', 'Test Cat']) for (const o of t.sc.all(n, { zone: 'battlefield' })) expect(goaders(t, n), o.id).toEqual([0]);
  });
});

it('the rest keeps the order asked for when whose each is was asked after it', () => {
  const lowest = (words: string): string[] => {
    const t = playedWhole({ players: 4, hands: [[readCard('Test Giver', 'Creature — Bear', '{0}', UNTIL + 'Put those cards onto the battlefield' + words + ' the rest on the bottom of your library in any order.', '1/1')]], libraries: [library] });
    t.cast(0, 'Test Giver', (p, x) => (p.body.k === 'chooseObjects' && p.body.max > 0 ? { k: 'chooseObjects', objs: [...p.body.from].reverse() } : last(p, x)));
    return t.names(t.sc.state.zones.library[0]?.slice(0, 2) ?? []);
  };
  const handed = lowest(", one under each opponent's control, and");
  expect([...handed].sort()).toEqual(['W1', 'W2']);
  // As where nothing is handed out.
  expect(handed).toEqual(lowest(' and'));
});

it.each([
  // What becomes of the rest is not said.
  UNTIL + "Put those cards onto the battlefield, one under each opponent's control.",
  // One card is not one for each.
  "When ~ enters, reveal cards from the top of your library until you reveal a creature card. Put that card onto the battlefield, one under each opponent's control, then shuffle.",
  "When ~ enters, for each of those permanents, choose a different opponent. Each opponent gains control of the permanent for which they were chosen.",
])('left to the players: %s', (text) => expect(readings(written('Test Words', 'Creature — Bear', '{0}', text, { pt: '1/1' }))).toEqual(['none']));
