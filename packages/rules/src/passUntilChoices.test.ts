// "Pass until" (passing.ts) and the choices a spell of somebody else asks for as it resolves.
import { expect, it } from 'vitest';
import { waitingOn } from './engine.js';
import { defaultStops } from './state.js';
import { playTable, written } from './testing/play.js';
import { basic } from './testing/scenario.js';

const bear = (name: string) => written(name, 'Creature — Beast', '{G}', '', { pt: '1/1' });
const piles = written('Test Parting', 'Sorcery', '{U}', 'Reveal the top four cards of your library and separate them into two piles. An opponent chooses one of those piles. Put that pile into your hand and the other into your graveyard.');

it.each(['endOfTurn', 'myTurn'] as const)('a pile that is mine to choose is still asked for, and the passing goes on after it (%s)', (k) => {
  const t = playTable({ players: 2, hands: [[piles]], pools: ['U'], libraries: [[bear('Test A'), bear('Test B'), basic('Island'), basic('Plains'), ...Array.from({ length: 6 }, () => basic('Swamp'))], Array.from({ length: 9 }, () => basic('Forest'))] });
  for (const p of t.sc.state.players) p.stops = defaultStops();
  const turn = t.sc.state.turn.number;
  t.d.act(1, { t: 'setStops', stops: { ...t.sc.state.players[1]!.stops, passUntil: { k, turn } } });
  t.put(0, 'Test Parting');
  const asked: string[] = [];
  for (let i = 0; i < 40 && t.sc.state.turn.number === turn; i++) {
    const w = waitingOn(t.sc.state)[0]!;
    if (w.seat === 1) asked.push(t.sc.state.pending?.prompts[0]?.body.k ?? 'priority');
    if (t.sc.state.pending) t.d.answerDefault(w.seat); else t.d.act(w.seat, { t: 'pass' });
  }
  // The spell itself, to answer or not, then the pile; no other stop of the turn.
  expect(asked).toStrictEqual(['priority', 'modes']);
  expect(t.sc.state.turn.number).toBe(turn + 1);
});
