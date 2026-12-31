// "Pass until" (passing.ts) and the choices a spell of somebody else asks for as it resolves.
import { expect, it } from 'vitest';
import { waitingOn } from './engine.js';
import type { Answer, Prompt } from './prompts.js';
import { defaultStops } from './state.js';
import { playTable, written } from './testing/play.js';
import { basic, placed } from './testing/scenario.js';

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

it.each(['endOfTurn', 'myTurn'] as const)('which damage a shield of mine takes is still asked, and the passing goes on after it (CR 615.7, %s)', (k) => {
  const monk = written('Test Monk', 'Creature — Human Monk', '{1}', '{0}: The next 1 damage that would be dealt to Test Monk this turn is dealt to target creature you control instead.', { pt: '4/4' });
  const rod = written('Test Rod', 'Artifact', '{1}', '{0}: Each creature you control deals damage equal to its power to target creature.');
  const big = (name: string, pt: string) => written(name, 'Creature — Beast', '{G}', '', { pt });
  const forests = () => Array.from({ length: 9 }, () => basic('Forest'));
  // It is the turn of the player with the artifact; the passing player's shield is up.
  const t = playTable({ players: 2, turn: { active: 1 }, libraries: [forests(), forests()], battlefield: [[placed(monk, {}), placed(big('Test Ox', '9/9'), {})], [placed(rod, {}), placed(big('Test Yak', '3/5'), {}), placed(big('Test Cub', '1/5'), {})]] });
  const aim = (name: string) => (p: Prompt): Answer | undefined => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: t.sc.id(name) }]] } : undefined);
  t.d.pass(1);
  t.activate(0, 'Test Monk', 0, aim('Test Ox'));
  for (const p of t.sc.state.players) p.stops = defaultStops();
  const turn = t.sc.state.turn.number;
  t.d.act(0, { t: 'setStops', stops: { ...t.sc.state.players[0]!.stops, passUntil: { k, turn } } });
  while (t.sc.state.turn.priority !== 1) t.d.act(waitingOn(t.sc.state)[0]!.seat, { t: 'pass' });
  t.d.act(1, { t: 'activate', obj: t.sc.id('Test Rod'), ability: 0 });
  const asked: string[] = [];
  for (let i = 0; i < 40 && t.sc.state.turn.number === turn; i++) {
    const w = waitingOn(t.sc.state)[0]!;
    const prompt = t.sc.state.pending?.prompts.find((p) => p.seat === w.seat);
    if (w.seat === 0) asked.push(prompt?.body.k ?? 'priority');
    if (prompt?.body.k === 'targets') t.d.act(w.seat, { t: 'answer', prompt: prompt.id, answer: aim('Test Monk')(prompt) as Answer });
    // Not the first, which is the default: the smaller one's.
    else if (prompt?.body.k === 'replacement') t.d.act(w.seat, { t: 'answer', prompt: prompt.id, answer: { k: 'replacement', choice: 1 } });
    else if (prompt) t.d.answerDefault(w.seat);
    else t.d.act(w.seat, { t: 'pass' });
  }
  expect(asked).toStrictEqual(['priority', 'replacement']);
  expect(t.sc.state.events.flatMap(({ e }) => (e.k === 'damage' && 'obj' in e.to && e.to.obj === t.sc.id('Test Ox') ? [[t.names([e.src])[0], e.n]] : []))).toStrictEqual([['Test Cub', 1]]);
  expect(t.sc.state.turn.number).toBe(turn + 1);
});
