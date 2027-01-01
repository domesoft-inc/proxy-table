// "For each player, choose friend or foe. Each friend <does this>. Each foe <does that>." Each half is read as the
// same sentence about each player (effects/friendOrFoe.ts narrows who that is); both halves must be read whole.
import type { StepIR } from '../../ir.js';
import { effectBody } from './effect.js';
import type { P, ParseCtx } from './kit.js';
import { lit, opt, punct, seq } from './kit.js';

type Toks = Parameters<P<unknown>>[0];
const head = seq(lit('for each player'), opt(punct(',')), lit('choose friend or foe'), punct('.'));

/** The sentences from i on that speak of each friend, or of each foe, as sentences about each player; null when they say anything the engine does not do by itself. */
function half(t: Toks, from: number, c: ParseCtx, side: 'friend' | 'foe'): { steps: StepIR[]; i: number } | null {
  const said: Toks[number][] = [];
  let i = from;
  while (i < t.length) {
    const dot = t.findIndex((k, j) => j >= i && k.k === 'punct' && k.p === '.');
    const end = dot < 0 ? t.length : dot + 1;
    const line = t.slice(i, end);
    const at = line.findIndex((k, j) => k.k === 'word' && k.w === side && j > 0 && lit('each')(line, j - 1, c) !== null);
    if (at < 0) break;
    // "Each friend draws a card and each player gains 1 life": every player, whom the side they are on would leave out.
    if (line.some((k) => k.k === 'word' && /^players?$/.test(k.w))) return null;
    said.push(...line.map((k, j) => (j === at ? { ...k, w: 'player', raw: 'player' } as Toks[number] : k)));
    i = end;
  }
  if (said.length === 0 || said.some((k) => k.k === 'word' && /^(?:friends?|foes?)$/.test(k.w))) return null;
  const read = effectBody('', said, c);
  if (Object.keys(read).length !== 1 || read.steps.length === 0) return null;
  // A target would be chosen before anybody is a friend; "each opponent" is not one of the two groups.
  const words = JSON.stringify(read.steps);
  if (!read.steps.some((s) => JSON.stringify(s).includes('"eachPlayer"')) || /"op":"manual"|"c":"manual"|"t":"target"|"target(?:Player|Opponent)"|"eachOpponent"|"op":"keepOnly"|"c":"forPlayer"/.test(words)) return null;
  return { steps: read.steps, i };
}

export const friendOrFoe: P<StepIR[]> = (t, i, c) => {
  const h = head(t, i, c);
  if (!h) return null;
  const friends = half(t, h.i, c, 'friend');
  const foes = friends && half(t, friends.i, c, 'foe');
  if (!foes) return null;
  // The period of the last sentence is left for what joins the sentences.
  const last = t[foes.i - 1];
  const end = last?.k === 'punct' && last.p === '.' ? foes.i - 1 : foes.i;
  return { v: [{ op: 'friendOrFoe' }, { op: 'side', of: 'friend' }, ...friends.steps, { op: 'side', of: 'foe' }, ...foes.steps, { op: 'side' }], i: end };
};
