// More answers to prompts (Chooser), beside those of play.ts, which hands all of these on.
import type { Answer, Prompt } from '../prompts.js';
import type { Chooser, PlayTable } from './play.js';

/** A Chooser that looks at the prompt alone, so a test may also ask it without a table. */
type ByPrompt = (p: Prompt, t?: PlayTable) => Answer | undefined;

export const yes: ByPrompt = (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined);
export const no: ByPrompt = (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: false } : undefined);
/** These seats say yes, every other no. */
export const yesFrom = (...seats: number[]): ByPrompt => (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: seats.includes(p.seat) } : undefined);
export const xIs = (x: number): ByPrompt => (p) => (p.body.k === 'x' ? { k: 'x', x } : undefined);
/** Pays as the engine proposes. */
export const payPlan: ByPrompt = (p) => (p.body.k === 'pay' ? { k: 'pay', plan: p.body.plan } : undefined);
export const typeIs = (type: string): ByPrompt => (p) => (p.body.k === 'chooseType' ? { k: 'chooseType', type } : undefined);
export const modes = (...chosen: number[]): ByPrompt => (p) => (p.body.k === 'modes' ? { k: 'modes', modes: chosen } : undefined);
export const playerIs = (seat: number): ByPrompt => (p) => (p.body.k === 'choosePlayer' ? { k: 'choosePlayer', seat } : undefined);
export const divideAs = (...amounts: number[]): ByPrompt => (p) => (p.body.k === 'divide' ? { k: 'divide', amounts } : undefined);
/** The way to cast a spell whose words match. */
export const castWay = (re: RegExp): ByPrompt => (p) => (p.title === 'choosing how to cast a spell' && p.body.k === 'modes' ? { k: 'modes', modes: [p.body.texts.findIndex((x) => re.test(x))] } : undefined);
/** The same, but a test fails that asks for a way that is not there. */
export const castWayOrThrow = (re: RegExp): ByPrompt => (p) => {
  if (p.title !== 'choosing how to cast a spell' || p.body.k !== 'modes') return undefined;
  const i = p.body.texts.findIndex((x) => re.test(x));
  if (i < 0) throw new Error('no such way: ' + p.body.texts.join(' | '));
  return { k: 'modes', modes: [i] };
};
/** The one target, found when it is asked for. */
export const targetNamed = (t: PlayTable, name: string): ByPrompt => (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: t.sc.id(name) }]] } : undefined);
export const targetPlayer = (seat: number): ByPrompt => (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ player: seat }]] } : undefined);
/** Chooses those of these names that are offered, and leaves the prompt alone when they are too few for it. */
export const want = (...names: string[]): Chooser => (p, t) => {
  if (p.body.k !== 'chooseObjects' || p.body.max === 0) return undefined;
  const left = [...names];
  const objs = p.body.from.filter((id) => { const i = left.indexOf(t.names([id])[0] as string); if (i >= 0) left.splice(i, 1); return i >= 0; }).slice(0, p.body.max);
  return objs.length < p.body.min ? undefined : { k: 'chooseObjects', objs };
};
