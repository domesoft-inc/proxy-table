// "... unless they sacrifice ... or discard ...": each player chooses between both, then all pay at once (CR 101.4, 118.12a, 608.2f).
import { describe, expect, it } from 'vitest';
import { both, pick, playTable, readCard, type Chooser, type PlayTable } from './testing/play.js';
import { basic, creature, placed, type CardSpec } from './testing/scenario.js';

const toll = readCard('Test Toll', 'Sorcery', '{0}', 'Each opponent loses 3 life unless they sacrifice a nonland permanent of their choice or discard a card.');
const witness = readCard('Test Witness', 'Enchantment', '{1}', 'Whenever one or more players discard one or more cards, you gain 10 life.');
const ox = (n: string) => creature('Test Ox ' + n, '{1}', 2, 2);
/** Seat by seat: 'first', 'second' or 'neither' of the two ways. */
const plan = (t: PlayTable, said: Record<number, 'first' | 'second' | 'neither'>, log: string[]): Chooser => (p) => {
  if (p.body.k !== 'yesNo') return undefined;
  const second = !/sacrifice/i.test(p.body.text);
  const moved = t.sc.state.zones.graveyard.flat().filter((id) => t.names([id])[0] !== 'Test Toll').length;
  log.push(p.seat + (second ? ' discard' : ' sacrifice') + ' ' + moved);
  return { k: 'yesNo', yes: said[p.seat] === (second ? 'second' : 'first') };
};

describe('each opponent, one of two ways', () => {
  const table = (mine: CardSpec[] = []) => playTable({ players: 4, hands: [[toll], [basic('Forest', 'Card 1')], [basic('Forest', 'Card 2')], [basic('Forest', 'Card 3')]], battlefield: [mine, [ox('1')], [ox('2')], [ox('3')]] });
  it('everybody has chosen before anything is given up', () => {
    const t = table();
    const log: string[] = [];
    t.cast(0, 'Test Toll', both(plan(t, { 1: 'second', 2: 'first', 3: 'neither' }, log), pick('Card 1')));
    expect(log).toStrictEqual(['1 sacrifice 0', '1 discard 0', '2 sacrifice 0', '3 sacrifice 0', '3 discard 0']);
    expect([1, 2, 3].map((s) => t.life(s))).toStrictEqual([40, 40, 37]);
    expect([t.sc.find('Card 1').zone, t.sc.find('Test Ox 1').zone, t.sc.find('Test Ox 2').zone, t.hand(2).length, t.sc.find('Test Ox 3').zone, t.hand(3).length]).toStrictEqual(['graveyard', 'battlefield', 'graveyard', 1, 'battlefield', 1]);
  });
  it('what several of them discard is discarded at one time', () => {
    const t = table([witness]);
    t.cast(0, 'Test Toll', both(plan(t, { 1: 'second', 2: 'second', 3: 'second' }, []), pick('Card 1')));
    expect([t.life(0), t.hand(1).length, t.hand(2).length, t.hand(3).length]).toStrictEqual([50, 0, 0, 0]);
  });
  it('who can pay only one way is asked about that one, and who can pay neither about none', () => {
    const t = playTable({ players: 3, hands: [[toll], [basic('Forest', 'Card 1')], []], battlefield: [[], [], []] });
    const log: string[] = [];
    t.cast(0, 'Test Toll', both(plan(t, { 1: 'second' }, log), pick('Card 1')));
    expect([log, t.life(1), t.life(2)]).toStrictEqual([['1 discard 0'], 40, 37]);
  });
  it.each([[0, 2], [1, 2]])('with X = %i the other way still costs what it says', (x, left) => {
    const levy = readCard('Test Levy', 'Sorcery', '{X}', 'Each opponent loses 3 life unless they pay {X} or {1}.');
    const t = playTable({ hands: [[levy], []], pools: ['CCC', 'CCC'] });
    let n = 0;
    t.cast(0, 'Test Levy', (p) => (p.body.k === 'x' ? { k: 'x', x } : p.seat === 1 && p.body.k === 'yesNo' ? { k: 'yesNo', yes: ++n === 2 } : undefined));
    expect([n, t.life(1), t.sc.state.players[1]!.pool.length]).toStrictEqual([2, 40, left]);
  });
});

describe('counters taken off one permanent, of more than one kind (CR 118.3, 601.2b)', () => {
  const bell = (text: string) => readCard('Test Bell', 'Artifact', '{1}', '{0}: ' + (text.includes('unless') ? text : 'Each opponent loses 3 life unless they ' + text) + '.');
  /** Everybody takes the counters; the payer of each turn names the kind. Returns the kinds asked about, in order. */
  const ring = (text: string, counters: Record<string, number>, want: string[], players = 2) => {
    const t = playTable({ players, pools: Array.from({ length: players }, () => ''), battlefield: [[placed(bell(text), { counters })]] });
    const offered: string[][] = [];
    t.activate(0, 'Test Bell', 0, (p) => {
      if (p.body.k === 'yesNo') return { k: 'yesNo', yes: /counter/.test(p.body.text) };
      if (p.body.k !== 'divide') return undefined;
      const kind = want[offered.length];
      offered.push([...p.body.of ?? []]);
      return { k: 'divide', amounts: (p.body.of ?? []).map((x) => (x === kind + ' counters' ? 1 : 0)) };
    });
    return [offered, t.sc.find('Test Bell').counters, t.sc.state.players.slice(1).map((p) => p.life)];
  };
  const kinds = ['charge counters', 'time counters'];
  it.each(['discard a card or remove a counter from ~', 'remove a counter from ~ or discard a card'])('the payer names the kind: %s', (text) => {
    expect(ring(text, { charge: 1, time: 1 }, ['time'])).toStrictEqual([[kinds], { charge: 1 }, [40]]);
  });
  it('each of several payers their own, and where one before took the last of a kind another comes off', () => {
    expect(ring('discard a card or remove a counter from ~', { charge: 2, time: 1 }, ['time', 'charge'], 3)).toStrictEqual([[kinds, kinds], { charge: 1 }, [40, 40]]);
    expect(ring('discard a card or remove a counter from ~', { charge: 2, time: 1 }, ['time', 'time'], 3)).toStrictEqual([[kinds, kinds], { charge: 1 }, [40, 40]]);
  });
  it.each([
    'remove a counter from ~ and remove a charge counter from ~',
    'remove a charge counter from ~ and remove a counter from ~',
  ])('the kind named is for that part of the price alone: %s', (price) => {
    const text = 'For each opponent, ~ deals 1 damage to that player unless they pay {1} or ' + price;
    expect(ring(text, { charge: 1, time: 1 }, ['time'])).toStrictEqual([[kinds], {}, [40]]);
    expect(ring(text, { charge: 2, time: 2 }, ['time'])).toStrictEqual([[kinds], { charge: 1, time: 1 }, [40]]);
    expect(ring(text, { charge: 2, time: 2 }, ['charge'])).toStrictEqual([[kinds], { time: 2 }, [40]]);
  });
});
