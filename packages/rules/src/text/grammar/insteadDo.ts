// What happens in the place of damage or of a draw, or besides damage that is prevented (CR 614.6, 615.5):
// "If a source you control would deal damage to an opponent, prevent that damage and each opponent mills
// that many cards", "If damage would be dealt to ~, put that many +1/+1 counters on it instead", "If you
// would draw a card, return a card from your graveyard to your hand instead. If you can't, you lose the
// game". Carried out at once by atOnce.ts, so only plain instructions are read: nothing with a target.
import type { EventFilter, ObjectFilter, ReplacementIR, StepIR } from '../../ir.js';
import type { ParseCtx, P } from './kit.js';
import { alt, lazy, lit, map, opt, punct, seq, word } from './kit.js';
import { condition } from './condition.js';
import type { Recipient } from './damageInstead.js';
import { aSource, recipient } from './damageInstead.js';
import { effectBody } from './effect.js';
import { filterPhrase } from './filter.js';

type Rep = ReplacementIR;
type Toks = Parameters<P<unknown>>[0];
const comma = opt(punct(','));

/** Instructions atOnce.ts may be handed, each about "you", the player or the object of the event, or ~. */
const PLAIN: ReadonlySet<string> = new Set(['draw', 'outside', 'mill', 'loseLife', 'gainLife', 'counters', 'token', 'exile', 'returnToHand', 'move', 'playerSacrifices', 'dig', 'if', 'loseGame', 'may', 'discard', 'scry', 'look', 'impulse', 'chooses', 'sacrifice', 'search', 'shuffle', 'shuffleInto']);

/** Instructions after which "it" is what they made, found or moved, no longer what the event was about. */
const RENEWS: ReadonlySet<string> = new Set(['chooses', 'dig', 'exile', 'impulse', 'look', 'move', 'outside', 'playerSacrifices', 'returnToHand', 'sacrifice', 'search', 'token']);
/** "It" said of ~, up to the first instruction that gives the word something else to mean. "That creature" stays the one of the event. */
function ofSelf(steps: readonly StepIR[]): StepIR[] {
  let renewed = false;
  const said = <T>(x: T): T => JSON.parse(JSON.stringify(x).replace(renewed ? /\{"t":"bound","name":"it"[^{}]*\}/g : /\{"t":"(?:it|bound","name":"it)"[^{}]*\}/g, '{"t":"self"}')) as T;
  const walk = (list: readonly StepIR[]): StepIR[] => list.map((s) => {
    const inner = Object.entries(s).filter(([, v]) => Array.isArray((v as { steps?: unknown } | null)?.steps)) as [string, { steps: StepIR[] }][];
    const own = said(Object.fromEntries(Object.entries(s).filter(([k]) => !inner.some(([x]) => x === k)))) as Record<string, unknown>;
    // Of two branches each begins with what "it" was before them.
    const before = renewed;
    let after = renewed || RENEWS.has(s.op);
    const bodies = inner.map(([k, body]) => { renewed = before; const done = { ...body, steps: walk(body.steps) }; after ||= renewed; return [k, done] as const; });
    renewed = after;
    return { ...own, ...Object.fromEntries(bodies) } as unknown as StepIR;
  });
  return walk(steps);
}

/** The steps, if they are plain and speak of nothing the event does not give; what is said of the damaged object is said of ~ where that is what is damaged. */
function plain(steps: readonly StepIR[], event: { player: boolean; amount: boolean; self: boolean; it: boolean }): StepIR[] | null {
  const said = event.self ? ofSelf(steps) : [...steps];
  const words = JSON.stringify(said);
  // "An opponent of your choice gains control of it": the player is the one just chosen.
  if (said.length === 2 && said[0]?.op === 'choosePlayer' && said[1]?.op === 'control' && said[1].who === 'thatPlayer' && said[1].what.t === 'self') return said;
  if (/"(?:t|k)":"target"|"op":"manual"|"c":"manual"|"req":/.test(words)) return null;
  if (!event.player && /"thatPlayer"|"t":"bound","name":"player"/.test(words)) return null;
  if (!event.amount && words.includes('"bound":"amount"')) return null;
  if (/"bound":"(?!amount")/.test(words)) return null;
  if (!event.it && !event.self && said[0] && /"t":"(?:it|bound|them|oneOf)"/.test(JSON.stringify(said[0]))) return null;
  const known = (list: readonly StepIR[]): boolean => list.every((s) => PLAIN.has(s.op));
  return known(said) ? said : null;
}

type Tok = Toks[number];
const TOP = lit('that many cards from the top of');
const TWICE = lit('twice that many');
const MANY = lit('that many');
/** "That many" said as an X, which every instruction can be about: "exile that many cards from the top of your library" as "exile the top X cards of your library". */
function asX(t: Toks, c: ParseCtx): { toks: Tok[]; twice: boolean } {
  const out: Tok[] = [];
  const all = t.map((_k, i) => (TWICE(t, i, c) ? 'twice' : TOP(t, i, c) || (MANY(t, i, c) && !(i > 0 && TWICE(t, i - 1, c))) ? 'once' : null));
  // Every one of them twice is an X of twice as many; beside a plain "that many" it is said as "twice X".
  const twice = all.includes('twice') && !all.includes('once');
  for (let i = 0; i < t.length;) {
    const at = t[i] as Tok;
    const w = (s: string): Tok => ({ ...at, k: 'word', w: s, raw: s }) as Tok;
    const top = TOP(t, i, c);
    const two = top ? null : TWICE(t, i, c);
    const many = two ?? MANY(t, i, c);
    if (top) out.push(w('the'), w('top'), w('x'), w('cards'), w('of'));
    else if (two && !twice) out.push(w('twice'), w('x'));
    else if (many) out.push(w('x'));
    else out.push(at);
    i = top?.i ?? many?.i ?? i + 1;
  }
  return { toks: out, twice };
}
const AMOUNT = JSON.stringify({ bound: 'amount' });

/** The rest of the words as instructions; dropping: without the "instead" that ends the first sentence. */
function rest(t: Toks, i: number, c: ParseCtx, dropping: boolean): StepIR[] | null {
  let toks = t.slice(i);
  if (dropping) {
    const dot = toks.findIndex((k) => k.k === 'punct' && k.p === '.');
    const at = dot < 0 ? toks.length : dot;
    const last = toks[at - 1];
    if (!(last?.k === 'word' && last.w === 'instead')) return null;
    toks = [...toks.slice(0, at - 1), ...toks.slice(at)];
  }
  const said = asX(toks, c);
  const read = effectBody('', said.toks, c);
  if (Object.keys(read).length !== 1 || read.steps.length === 0) return null;
  const words = JSON.stringify(read.steps);
  // "If you can't" of an amount: done in part is not done, and nothing tells that apart.
  if (words.includes('"c":"couldNot"') && words.includes('{"x":true}')) return null;
  return JSON.parse(words.replaceAll('{"x":true}', said.twice ? '{"times":2,"of":' + AMOUNT + '}' : AMOUNT)) as StepIR[];
}

// --- damage -------------------------------------------------------------------------------------

const combatWord: P<Pick<EventFilter, 'combat'>> = map(opt(word('combat', 'noncombat')), (w) => (w === undefined ? {} : { combat: w === 'combat' }));
const sourced: P<ObjectFilter | 'self'> = alt<P<ObjectFilter | 'self'>[]>(
  map(lit('~'), () => 'self' as const), aSource,
  map(seq(word('a', 'an'), filterPhrase), ([, f]) => (f.plural || !(f.f.zone === undefined || f.f.zone === 'battlefield' || f.f.zone === 'stack') ? null : f.f)),
);
const event: P<EventFilter> = map(seq(word('if'), alt<P<EventFilter>[]>(
  map(seq(combatWord, lit('damage would be dealt to'), recipient), ([combat, , to]) => ({ ...combat, ...to })),
  map(seq(lit('~ would be dealt'), combatWord, word('damage')), ([, combat]) => ({ ...combat, what: 'self' as const })),
  map(seq(sourced, lit('would deal'), combatWord, lit('damage to'), recipient), ([source, , combat, , to]) => ({ source, ...combat, ...to })),
), comma), ([, m]) => m);

const about = (m: Recipient): { player: boolean; amount: boolean; self: boolean; it: boolean } =>
  ({ player: m.recipient === 'player' || m.player === 'eachOpponent' || m.player === 'eachPlayer', amount: true, self: m.what === 'self', it: m.what !== undefined && m.what !== 'self' && !m.orYou });

const FOR_EACH = lit('for each 1 damage prevented this way');
/** "Create a 3/1 token for each 1 damage prevented this way": the instruction about one, done that many times. */
function forEachOne(t: Toks, i: number, c: ParseCtx): StepIR[] | null {
  const at = t.findIndex((_k, k) => k >= i && FOR_EACH(t, k, c) !== null);
  const end = at < 0 ? null : FOR_EACH(t, at, c);
  if (!end || !(end.i === t.length || (end.i === t.length - 1 && punct('.')(t, end.i, c)))) return null;
  const steps = rest(t.slice(0, at), i, c, false);
  const s = steps?.length === 1 ? steps[0] : undefined;
  return s && (s.op === 'token' || s.op === 'counters' || s.op === 'draw' || s.op === 'mill') && s.n === 1 ? [{ ...s, n: { bound: 'amount' } }] : null;
}

const prevented: P<Rep> = (all, i, c) => {
  let t = all;
  const head = seq(event, lit('prevent that damage'), alt<P<unknown>[]>(punct('.'), seq(punct(','), opt(word('and'))), word('and')))(t, i, c);
  if (!head) return null;
  const match = head.v[0];
  // "Prevent that damage, remove ..., and create ...": a list of three, of which the first is said already.
  const stop = t.findIndex((k, n) => n >= head.i && k.k === 'punct' && k.p === '.');
  const from = head.i;
  t = t.filter((k, n) => !(n >= from && (stop < 0 || n < stop) && k.k === 'punct' && k.p === ',' && word('and')(t, n + 1, c) !== null));
  const each = forEachOne(t, head.i, c);
  const steps = plain(each ?? rest(t, head.i, c, false) ?? [], about(match));
  if (!steps || steps.length === 0) return null;
  return { v: { event: 'damage', match, apply: { k: 'prevent', n: 'all', then: { steps }, ...(each ? { ofPrevented: true as const } : {}) } }, i: all.length };
};
/** "... that player mills that many cards instead", "... instead that player mills that many cards". */
const turned: P<Rep> = (t, i, c) => {
  const head = event(t, i, c);
  if (!head) return null;
  const first = word('instead')(t, head.i, c);
  const steps = plain(rest(t, first ? first.i : head.i, c, first === null) ?? [], about(head.v));
  // (An amount that is not spoken of would be forgotten: "it deals 2 damage instead" and the like are not this.)
  if (!steps || steps.length === 0 || !JSON.stringify(steps).includes('"bound":"amount"')) return null;
  return { v: { event: 'damage', match: head.v, apply: { k: 'change', by: 0, times: 0, then: { steps } } }, i: t.length };
};

// --- a draw -------------------------------------------------------------------------------------

const besides = lit('except the first one they draw in each of their draw steps');
const drawer: P<EventFilter> = alt<P<EventFilter>[]>(
  map(lit('if you would draw a card'), () => ({ player: 'you' as const })),
  map(seq(lit('if an opponent would draw a card'), opt(besides)), ([, b]) => ({ player: 'eachOpponent' as const, ...(b !== undefined ? { notStepDraw: true as const } : {}) })),
  map(lit('if a player would draw a card'), () => ({ player: 'eachPlayer' as const })),
);
const skips: P<true> = map(alt(lit('that player skips that draw instead'), lit('skip that draw instead'), lit('instead that player skips that draw')), () => true as const);
const draws: P<Rep> = (t, i, c) => {
  const head = seq(drawer, opt(seq(word('while'), condition)), comma)(t, i, c);
  if (!head) return null;
  const [match, held] = head.v;
  const done = (steps: StepIR[], at: number): { v: Rep; i: number } => ({ v: { event: 'draw', match, apply: { k: 'instead', effect: { steps } }, ...(held ? { unless: { c: 'not', cond: held[1] } } : {}) }, i: at });
  const skip = skips(t, head.i, c);
  if (skip) return done([], skip.i);
  const yours = match.player === 'you';
  const may = yours ? lit('you may')(t, head.i, c) : null;
  // "You may skip that draw instead", "you may put a study counter on ~ instead": asked for each draw, which happens where the player says no.
  if (may) {
    const none = skips(t, may.i, c);
    const early = word('instead')(t, may.i, c);
    const body = none ? [] : plain(rest(t, early ? early.i : may.i, c, early === null) ?? [], { player: false, amount: false, self: false, it: false });
    // (A search and its shuffle are one thing to do.)
    if (!body || (!none && body.length !== 1 && body.map((s) => s.op).join() !== 'search,shuffle')) return null;
    return done([{ op: 'may', who: 'you', body: { steps: body }, ifYouDont: { steps: [{ op: 'draw', who: 'you', n: 1 }] } }], none ? none.i : t.length);
  }
  const first = word('instead')(t, head.i, c);
  const steps = plain(rest(t, first ? first.i : head.i, c, first === null) ?? [], { player: !yours, amount: false, self: false, it: false });
  // ("Draw a card instead" is that very draw: nothing a card says.)
  if (!steps || steps.length === 0 || (steps.length === 1 && steps[0]?.op === 'draw')) return null;
  return done(steps, t.length);
};

const nextDrawHead = lazy(() => seq(lit('the next time you would draw a card this turn'), comma));
/** "The next time you would draw a card this turn, each opponent discards a card instead" (CR 614.1a, 614.11): for one draw, the effect that makes it. */
export const nextDraw: P<StepIR[]> = (t, i, c) => {
  const head = nextDrawHead(t, i, c);
  if (!head) return null;
  const first = word('instead')(t, head.i, c);
  const steps = plain(rest(t, first ? first.i : head.i, c, first === null) ?? [], { player: false, amount: false, self: false, it: false });
  if (!steps || steps.length === 0 || (steps.length === 1 && steps[0]?.op === 'draw')) return null;
  return { v: [{ op: 'replace', rep: { event: 'draw', match: { player: 'you' }, apply: { k: 'instead', effect: { steps } } }, dur: 'untilEOT', once: true }], i: t.length };
};

// --- losing the game ------------------------------------------------------------------------------

/** What takes the place of losing: the instructions after "instead", the new life total among them. */
const keepsOn = (t: Toks, i: number, c: ParseCtx): StepIR[] | null => {
  const steps = rest(t, i, c, false);
  const words = JSON.stringify(steps ?? []);
  if (!steps || !steps.every((s) => s.op === 'draw' || s.op === 'setLife' || (s.op === 'exile' && s.what.t === 'self'))) return null;
  return steps.some((s) => s.op === 'setLife') && !/"bound"|"x":true/.test(words) ? steps : null;
};
/** "If you would lose the game, instead exile ~ and your life total becomes 1" (CR 104.3, 614.1a). One that stays would be asked again without end. */
const wouldLose: P<Rep> = (t, i, c) => {
  const head = seq(lit('if you would lose the game'), comma, word('instead'))(t, i, c);
  const steps = head ? keepsOn(t, head.i, c) : null;
  return steps?.some((s) => s.op === 'exile') ? { v: { event: 'lose', match: { player: 'you' }, apply: { k: 'instead', effect: { steps } } }, i: t.length } : null;
};
const nextLossHead = lazy(() => seq(lit('the next time you would lose the game this turn'), comma, word('instead')));
/** "The next time you would lose the game this turn, instead draw seven cards and your life total becomes 1": once, by the effect that makes it. */
export const nextLoss: P<StepIR[]> = (t, i, c) => {
  const head = nextLossHead(t, i, c);
  const steps = head ? keepsOn(t, head.i, c) : null;
  return steps ? { v: [{ op: 'replace', rep: { event: 'lose', match: { player: 'you' }, apply: { k: 'instead', effect: { steps } } }, dur: 'untilEOT', once: true }], i: t.length } : null;
};

/** Read after every older form: these take all the words that are left. */
export const insteadDo: P<Rep> = alt<P<Rep>[]>(prevented, turned, draws, wouldLose);
