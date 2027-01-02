// Instructions that decide what happens next: "if", a coin flip, reflexive and delayed triggers
// (CR 603.7, 603.12, 705).
import { laterDuration } from '../later.js';
import { makePrompt, pushTask } from '../agenda.js';
import { allChars, chars } from '../characteristics.js';
import { clone } from '../clone.js';
import { emit } from '../events.js';
import type { AbilityOf, ConditionIR, EffectIR, StepIR } from '../ir.js';
import { dataSpan } from '../ir.js';
import { matchBody } from '../layers.js';
import type { Answer } from '../prompts.js';
import { newId, nextInt } from '../rng.js';
import { COIN_TITLE, FLIP_ON_TITLE } from '../promptTitles.js';
import { ruleBoard } from '../rules.js';
import { manaSpent, spentFrom } from '../spent.js';
import { condition, playerOfEvent, syncTurnLog } from '../triggers.js';
import * as zones from '../zones.js';
import { MAY_TITLE, inWords, lookingAt, openName } from './choices.js';
import type { Out, Run, StepOf } from './context.js';
import { MANUAL, SACRIFICED, THOSE, askFor, derivedOf, describe, filterEnv, handOn, objectsOf, paidSource, players, quantity, sourceDerived, whole } from './context.js';
import type { Derived, GameState, ObjId, Seat, Target } from '../state.js';
import { ANNOUNCED_X, findObject, isPlaying, MADE_AT, readTurnLog, tally } from '../state.js';

/** The most coins one instruction flips: each is a line in the log. */
const MAX_FLIPS = 100;
import { damagedObjects, dealtLike, mostDealtTo, resultItems, resultObjects } from './results.js';
import { activatedTimes, resolvedTimes, turnFact } from '../turnFacts.js';

/** What a spell that is on the stack no more targeted, from the last event that announced it; nothing when it had no target. */
function lastTargets(state: GameState, id: ObjId): Target[] {
  for (let i = state.events.length - 1; i >= 0; i--) {
    const b = state.events[i]?.e;
    if (b?.k === 'target' && b.obj === id) return b.targets;
  }
  return [];
}

type Shared = NonNullable<Extract<ConditionIR, { c: 'result' }>['share']>;
/** What an object has that another may have too (CR 105.2, 205.2a, 201.2). */
const sharedKeys = (d: Derived, by: Shared): string[] => (by === 'color' ? [...d.colors] : by === 'cardType' ? [...d.types] : by === 'allCardTypes' ? [[...d.types].sort().join()] : d.name ? [d.name] : []);
/** The most of them that have one of these in common. */
const mostAlike = (each: readonly { keys: readonly string[]; many?: number | undefined }[]): number => Math.max(0, ...[...new Set(each.flatMap((x) => x.keys))].map((k) => tally(each.filter((x) => x.keys.includes(k)))));

export function ifStep(run: Run, step: StepOf<'if'>, answers: Answer[] | null): Out {
  const { state } = run;
  // Back from the look alone (below): the condition is asked again.
  const looked = answers?.[0]?.k === 'chooseObjects';
  if (answers && !looked) {
    const a = answers[0];
    return a?.k === 'yesNo' && a.yes ? step.then.steps : step.otherwise?.steps ?? [];
  }
  // "As though it had no +1/+1 counters on it": once, the next time it adapts this turn.
  const adapts = step.adapt && run.self !== null ? findObject(state, run.self) : undefined;
  const fresh = adapts?.adaptsFresh === state.turn.number;
  if (adapts) delete adapts.adaptsFresh;
  const holds = fresh || holdsNow(run, step.cond);
  if (holds === null) {
    // The engine cannot tell: the controller says (docs section 2.6).
    return askFor(run, makePrompt(state, {
      seat: run.you, for: run.obj.id, title: 'checking a condition',
      body: { k: 'yesNo', text: 'Is this true? ' + (step.cond.c === 'manual' ? step.cond.text : step.cond.c === 'couldNot' ? 'what the card said to do just before could not be done' : step.cond.c === 'unpaid' ? 'the player did not pay' : 'the condition of this effect') }, default: { k: 'yesNo', yes: false },
    }));
  }
  // "If a creature card is put into a graveyard this way, return it to the battlefield. Sacrifice it at ...": none returned, so
  // there is none to sacrifice, and never the creature that was to be destroyed and was not (CR 608.2c).
  if (!holds && !step.otherwise && step.cond.c === 'result' && step.then.steps.some((s) => s.op === 'move' && s.what.t === 'it')) run.memo.them = [];
  const [taken, other] = holds ? [step.then.steps, step.otherwise?.steps ?? []] : [step.otherwise?.steps ?? [], step.then.steps];
  // "Look at the top card of your library. If it's a land card, you may ...": a question for a land card alone would tell
  // everybody what it is (CR 400.2, 701.20e, hidden.ts). Whoever looks at another card is told to go on, which to the others is the same.
  const title = asksAbout(run, step) ? offerTitle(other) : null;
  if (!looked && title !== null && offerTitle(taken) !== title) {
    const seen = (run.memo.aside ?? []).filter((id) => findObject(state, id)?.zone === 'library');
    return askFor(run, makePrompt(state, {
      seat: run.you, for: run.obj.id, title, private: true,
      body: { k: 'chooseObjects', from: seen, min: 0, max: 0, text: 'You are looking at ' + (seen.length === 1 ? 'this card. Nothing can be done with it now: go on when you have seen it.' : 'these cards. Nothing can be done with them now: go on when you have seen them.') },
      default: { k: 'chooseObjects', objs: [] },
    }));
  }
  return taken;
}

/** What the others read while the player is asked by the first of these instructions whether they do something; null when it asks nothing of the kind. */
function offerTitle(steps: readonly StepIR[]): string | null {
  const [first] = steps;
  if (first?.op === 'may' && first.who === 'you' && !first.whoRef && !first.must) return MAY_TITLE;
  return first?.op === 'castNow' && first.optional && !first.by && first.what.t === 'it' ? 'deciding whether to ' + (first.play ? 'play' : 'cast') + ' a card' : null;
}

/** Whether what is done next hangs on a card that only the player who looks at it knows, and one answer to that would be a question to them. */
export const asksAbout = (run: Run, step: StepOf<'if'>): boolean => lookingAt(run, run.you) && /"t":"(it|aside)"/.test(JSON.stringify(step.cond))
  && (offerTitle(step.then.steps) !== null || offerTitle(step.otherwise?.steps ?? []) !== null);

/** Where a run of flips stands while the player who flips is asked something (memo.scr). */
interface Flips { done: number; won: number; /** The coins of the first time this turn come up heads. */ sure: boolean; open?: 'coin' | 'more' }

/** Whether the player who flips has flipped a coin this turn (the turn's log has each flip). */
export const flippedBefore = (run: Run, seat: Seat): boolean => (readTurnLog(run.state)?.flips ?? []).includes(seat);

export function flip(run: Run, step: StepOf<'flip'>, answers: Answer[] | null = null): Out {
  const { state } = run;
  const seat = step.who === undefined ? run.you : players(run, step.who)[0];
  if (seat === undefined) return 'next';
  // "Flip a coin three times": each flip is its own, and the flips won are counted ("for each flip you won").
  const n = step.n === undefined ? step.untilLost ? MAX_FLIPS : 1 : whole(quantity(run, step.n));
  if (n === null || n > MAX_FLIPS) return MANUAL('Flip the coins (the engine could not work out how many).');
  const mine = ruleBoard(state, run.lib).mods.filter((m) => m.src.controller === seat);
  const had = run.memo.scr as Flips | null;
  const at: Flips = had && typeof had === 'object' && 'won' in had ? { ...had } : { done: 0, won: 0, sure: mine.some((m) => m.rule.k === 'firstCoinsWon') && !flippedBefore(run, seat) };
  const pick = answers?.[0]?.k === 'modes' ? answers[0].modes[0] ?? 0 : 0;
  // (Where only heads and tails count nobody wins, unless an effect says that they do, CR 705.2-705.3.)
  const settle = (won: boolean, sure = false): void => { emit(state, 'public', step.faces ? { k: 'coin', seat, won: sure, heads: won } : { k: 'coin', seat, won }); at.done += 1; if (won) at.won += 1; };
  const finish = (won: number): void => {
    run.memo.scr = null;
    run.st.bindings.flipsWon = { n: won };
    run.st.bindings.flipsLost = { n: at.done - at.won };
  };
  const ask = (open: 'coin' | 'more', title: string, texts: string[], first: number): Out => {
    run.memo.scr = { ...at, open } as unknown as Run['memo']['scr'];
    return askFor(run, makePrompt(state, { seat, for: run.obj.id, title, body: { k: 'modes', min: 1, max: 1, texts }, default: { k: 'modes', modes: [first] } }));
  };
  const was = at.open;
  delete at.open;
  if (was === 'coin') settle(pick === 0);
  let agreed = was === 'more' && pick === 0;
  while (at.done < n && !(step.untilLost && at.done > at.won) && (was !== 'more' || pick === 0)) {
    if (step.stop && at.done > 0 && !agreed) return ask('more', FLIP_ON_TITLE, ['Flip again', 'Stop (flips won: ' + at.won + ')'], 1);
    agreed = false;
    // CR 705.2: the seeded generator flips; the player who flips wins or loses. Each "flip two coins and ignore one" doubles the coins.
    const sure = at.sure && (step.untilLost !== true || at.done === 0);
    const coins = sure ? [true] : Array.from({ length: 2 ** Math.min(5, mine.filter((m) => m.rule.k === 'twoCoins').length) }, () => nextInt(state, 2) === 1);
    if (coins.length > 1) emit(state, 'public', { k: 'note', text: coins.length + ' coins are flipped for one: ' + coins.filter((c) => c).length + (step.faces ? ' heads.' : ' would win.') });
    if (new Set(coins).size > 1) return ask('coin', COIN_TITLE, step.faces ? ['Keep the coin that shows heads', 'Keep the coin that shows tails'] : ['Keep the coin that wins the flip', 'Keep the coin that loses the flip'], 0);
    settle(coins[0] === true, sure);
  }
  run.memo.scr = null;
  if (step.faces) { run.st.bindings.heads = { n: at.won }; return 'next'; }
  const lost = at.done > at.won;
  run.st.bindings.flipsWon = { n: step.wasted && lost ? 0 : at.won };
  run.st.bindings.flipsLost = { n: at.done - at.won };
  return step.n === undefined && !step.untilLost ? (at.won > 0 ? step.win : step.lose)?.steps ?? [] : 'next';
}

export function reflexive(run: Run, step: StepOf<'_reflexive'>): Out {
  const { state, lib, memo } = run;
  if (step.ifThem && memo.them.length === 0) return 'next';
  // CR 603.12: the reflexive triggered ability goes on the stack, with targets chosen then.
  const ability: AbilityOf<'triggered'> = {
    kind: 'triggered', conf: run.st.confidence, span: dataSpan(step.text), when: { ev: 'step' }, optional: false, effect: clone(step.effect),
  };
  const bindings = clone(run.st.bindings);
  handOn(bindings, memo.them);
  const many = step.tally ? resultItems(run, step.tally, step.tallyOf) : null;
  if (many !== null) bindings.amount = { n: tally(many.map((x) => x.lki)) };
  // "Sacrifice a creature. When you do, ... the sacrificed creature's power": the one just sacrificed, as it last was (CR 603.12, 608.2h).
  if (JSON.stringify(step.effect).includes('"name":"' + SACRIFICED + '"')) {
    const was = derivedOf(run, { t: 'bound', name: SACRIFICED });
    if (was) bindings[SACRIFICED] = { lki: clone(was) };
  }
  const made = zones.createStackAbility(state, lib, {
    kind: 'triggered', controller: run.you, source: run.st.source ?? (run.st.kind === 'spell' ? run.obj.id : null), ability, abilityIndex: null,
    text: step.text, confidence: run.st.confidence, bindings, sourceLki: sourceDerived(run),
  });
  // "Pay {X}. When you do, ... X": the X just chosen.
  const st = state.objects[made]?.stack;
  if (st && run.st.x !== null) st.x = run.st.x;
  emit(state, 'public', { k: 'trigger', obj: made, controller: run.you });
  pushTask(state, { k: 'custom', module: 'triggers', name: 'targets', stage: 0, memo: { obj: made } });
  return 'next';
}

/** What a delayed ability is called where it waits and on the stack: its words, and which object they speak of, so that two of a kind can be told apart (CR 603.7c). */
function laterText(run: Run, body: EffectIR, bindings: Run['st']['bindings']): string {
  const it = JSON.stringify(body).includes('"t":"it"') ? bindings.it : undefined;
  const seen = it && 'obj' in it ? openName(run, it.obj) : '';
  return inWords(run, body) + (seen === '' ? '' : ' (' + seen + ')');
}

export function grantRebound(run: Run, step: StepOf<'grantRebound'>): Out {
  for (const id of objectsOf(run, step.what)) {
    const spell = findObject(run.state, id);
    if (spell?.zone === 'stack' && spell.stack) spell.stack.rebound = true;
  }
  return 'next';
}

export function uncounterable(run: Run, step: StepOf<'uncounterable'>): Out {
  for (const id of objectsOf(run, step.what)) {
    const spell = findObject(run.state, id);
    if (spell?.zone === 'stack' && spell.stack?.kind === 'spell') spell.stack.uncounterable = true;
  }
  return 'next';
}

export function delayed(run: Run, step: StepOf<'delayed'>): Out {
  const { state, memo } = run;
  // CR 603.7: it triggers once, at the next such moment; with "this turn", every time until the turn ends (603.7b).
  const when = clone(step.when);
  if (step.watch === 'damaged') {
    // "If that creature dies this way": only what the damage was really dealt to is watched
    // (CR 603.7c), by the id it has on the battlefield; nothing damaged, nothing to wait for.
    when.objs = damagedObjects(run).filter((id) => state.objects[id]?.zone === 'battlefield');
    if (when.objs.length === 0) return 'next';
  }
  if (step.watch === 'object' && step.on) {
    // "When that creature dies this turn", "when it becomes tapped this turn": that permanent as it is now (CR 603.7c, 400.7).
    when.objs = objectsOf(run, step.on).filter((id) => state.objects[id]?.zone === 'battlefield');
    if (when.objs.length === 0) return run.blind === null ? 'next' : MANUAL(describe(step.body) + ' (later; the engine could not tell what to watch)');
    for (const other of when.or ?? []) other.objs = when.objs;
  }
  if (step.watch === 'shield') {
    // "When damage is prevented this way": only the shield the instruction before made (CR 615.13); none made, nothing to wait for.
    if (typeof memo.shield !== 'string') return 'next';
    when.objs = [memo.shield];
  }
  const bindings = clone(run.st.bindings);
  handOn(bindings, memo.them);
  // "When ~ leaves the battlefield this turn, destroy that creature", "Choose target creature. Whenever you attack this turn, ~ deals damage to that creature": the one spoken of, beside what the event will be about (CR 603.7c).
  if (JSON.stringify(step.body).includes('"name":"aimed"') && memo.them[0] !== undefined) bindings.aimed = { obj: memo.them[0] };
  // "When you next cast a spell this turn, copy that spell X times": the X of the spell or ability that says so (CR 107.3, 603.7); an event that tells an X of its own still says that one.
  if (typeof run.st.x === 'number' && JSON.stringify(step.body).includes('"x":true')) bindings[ANNOUNCED_X] = { n: run.st.x };
  // "Exile ~: Return it at the beginning of the next end step": the card as the cost left it (CR 400.7j, 603.7c).
  const paid = paidSource(run);
  if (paid !== null && bindings.it === undefined) bindings.it = { obj: paid };
  if (step.tally) {
    const many = resultItems(run, step.tally);
    if (many === null) return MANUAL(describe(step.body) + ' (later; the engine could not tell how many)');
    bindings.amount = { n: many.length };
  }
  // Of several that are watched, "it" is the one the event will be about, not the others with it.
  if (step.watch === 'object' || step.watch === 'damaged') for (const name of Object.keys(bindings)) if (/^also\d+$/.test(name)) delete bindings[name];
  // "... for each of those cards that are still exiled": the cards the instruction before exiled, each by its id there (CR 603.7c, 400.7).
  // A delayed trigger that was handed those cards and sets up another one (it exiled none itself)
  // hands the same cards on, all of them: "it" alone would be one card.
  const handed = Object.keys(bindings).filter((name) => THOSE.test(name));
  if (JSON.stringify(step.body).includes('"stillExiled"') && (memo.impulsed === true || handed.length === 0)) {
    for (const name of handed) delete bindings[name];
    memo.them.forEach((id, i) => { bindings['those' + i] = { obj: id }; });
  }
  // "Whenever ... this turn, copy the exiled card": the cards this effect exiled, by their ids there (CR 603.7c).
  if (/"what":\{"t":"result","of":"exiled"\}/.test(JSON.stringify(step.body)) && JSON.stringify(step.body).includes('"copy":true')) {
    for (const name of handed) delete bindings[name];
    resultObjects(run, 'exiled').forEach((id, i) => { bindings['those' + i] = { obj: id }; });
  }
  else if (/"t":"result","of":"exiled"/.test(JSON.stringify(step.body)) && memo.res?.ran.exiled !== undefined) {
    // "When that token leaves the battlefield, put the exiled card into your hand": the card this effect exiled, by its id there.
    for (const name of handed) delete bindings[name];
    resultObjects(run, 'exiled').forEach((id, i) => { bindings['those' + i] = { obj: id }; });
  }
  if (when.of !== undefined) {
    // "At the beginning of its controller's next end step": who that is, is settled now (CR 603.7c),
    // by the permanent as it last was on the battlefield (CR 608.2h); that player is "that player" in the body.
    const was = when.of === 'controllerOfIt' || when.of === 'ownerOfIt' ? derivedOf(run, { t: 'it' }) : null;
    const seat = was ? (when.of === 'ownerOfIt' ? was.owner : was.controller) : players(run, when.of)[0];
    // "Exile up to one target creature. Return that card ... at the beginning of its owner's next end step", with no target: nothing comes back later.
    if (seat === undefined && (when.of === 'controllerOfIt' || when.of === 'ownerOfIt') && memo.them.length === 0 && run.obj.stack?.targets.every((g) => g.length === 0) && step.body.steps.every((s) => 'what' in s && (s.what as { t?: string }).t === 'it')) return 'next';
    if (seat === undefined || !isPlaying(state, seat)) return MANUAL(describe(step.body) + ' (later; the engine could not tell in whose turn)');
    delete when.of;
    when.seat = seat;
    bindings.player = { player: seat };
  }
  // "Target player loses 2 life. At the beginning of the next end step, that player loses 2 life": the one spoken of now, not whose turn it is then (CR 603.7c).
  else if (/"thatPlayer"|"t":"bound","name":"player"/.test(JSON.stringify(step.body))) {
    const blind = run.blind;
    const seats = players(run, 'thatPlayer');
    run.blind = blind;
    if (seats.length === 1) bindings.player = { player: seats[0] as Seat };
  }
  if (/"op":"transform/.test(JSON.stringify(step.body))) bindings[MADE_AT] = { n: state.nextTimestamp };
  // "~ deals that much damage" later: the spell is its source, as it is now (CR 603.7d, 608.2h).
  const spell = run.obj.stack?.kind === 'spell' && JSON.stringify(step.body).includes('"op":"damage"') ? sourceDerived(run) : null;
  state.delayed.push({
    id: newId(state, 'd', (id) => state.delayed.some((d) => d.id === id)), created: state.eventSeq, controller: run.you,
    // ("When ~ dies, return it to your hand at the beginning of the next end step": the card it became, CR 400.7e.)
    source: run.self ?? paid ?? objectsOf(run, { t: 'self' })[0] ?? null,
    ...(spell ? { spell: clone(spell) } : {}), when, effect: clone(step.body), bindings, once: step.dur === undefined || step.once === true, duration: step.dur === 'untilEOT' || step.dur === 'untilYourNextTurn' ? step.dur : step.dur === 'endOfCombat' ? { untilStep: 'endCombat', turn: state.turn.number } : 'permanent', confidence: run.st.confidence,
    text: laterText(run, step.body, bindings), ...(step.dur === 'check' ? { untilChecked: true as const } : {}),
  });
  return 'next';
}

export function holdsNow(run: Run, cond: ConditionIR): boolean | null {
  // What this very effect has done so far this turn counts (CR 608.2h): the log is brought up to date first.
  if (/"(?:turned|happened)"/.test(JSON.stringify(cond)) || cond.c === 'happened' || cond.c === 'turnFact' || (cond.c === 'is' && cond.filter.enteredThisTurn)) syncTurnLog(run.state, run.lib);
  // "If you control a creature with greater power than that creature": what the instruction speaks of is known only here.
  if (cond.c === 'controls' && !cond.powers && JSON.stringify(cond.filter).includes('"t":"it"')) {
    const n = quantity(run, { count: { ...cond.filter, controller: cond.filter.controller ?? 'you' } });
    const [cmp, than] = cond.n ?? ['>=', 1];
    return n === null ? null : { '<': n < than, '<=': n <= than, '=': n === than, '>=': n >= than, '>': n > than, '!=': n !== than }[cmp];
  }
  switch (cond.c) {
    case 'controllerPoisoned': {
      const id = objectsOf(run, cond.what)[0];
      return id === undefined ? false : (run.state.players[run.state.objects[id]?.controller ?? -1]?.poison ?? 0) >= (cond.n ?? 1);
    }
    case 'targeted': return (run.obj.stack?.targets[cond.i]?.length ?? 0) > 0;
    case 'is': {
      // What the instruction speaks of, as it is now or last was (CR 608.2h); nothing there, nothing true.
      // "If it's an instant or sorcery card", of a face-down creature that died: the card as it lies there, which it was not before (CR 708.9).
      const card = cond.filter.types?.every((ty) => ty === 'instant' || ty === 'sorcery') ? objectsOf(run, cond.what).find((id) => findObject(run.state, id)?.zone === 'graveyard') : undefined;
      const d = card === undefined ? derivedOf(run, cond.what) : chars(run.state, run.lib, card);
      if (!d) return false;
      const { zone: _z, ...f } = cond.filter;
      return matchBody(run.state, f, d, run.you, run.self, filterEnv(run));
    }
    case 'controls': {
      // "A white permanent other than that creature or ~": that creature is what this effect spoke of.
      if (!cond.filter.notRef || !cond.filter.other || cond.n || cond.powers) return inGeneral(run, cond);
      const { notRef, ...plain } = cond.filter;
      const out = objectsOf(run, notRef);
      return allChars(run.state, run.lib, 'battlefield').some((d) => !out.includes(d.id) && matchBody(run.state, { ...plain, controller: plain.controller ?? 'you' }, d, run.you, run.self ?? run.st.source, filterEnv(run)));
    }
    case 'not': {
      const v = holdsNow(run, cond.cond);
      return v === null ? null : !v;
    }
    case 'all': case 'any': {
      const vs = cond.conds.map((x) => holdsNow(run, x));
      if (cond.c === 'all') return vs.includes(false) ? false : vs.includes(null) ? null : true;
      return vs.includes(true) ? true : vs.includes(null) ? null : false;
    }
    case 'compare': {
      const a = quantity(run, cond.a);
      const b = quantity(run, cond.b);
      if (a === null || b === null) return null;
      return { '<': a < b, '<=': a <= b, '=': a === b, '>=': a >= b, '>': a > b, '!=': a !== b }[cond.cmp];
    }
    // What the instruction just before did (effects.ts keeps it in the memo); null when it was not watched.
    case 'castThisWay': {
      const spell = run.memo.them.map((id) => findObject(run.state, id)).find((o) => o?.zone === 'stack' && o.stack?.kind === 'spell');
      return spell !== undefined && (!cond.filter || matchBody(run.state, { ...cond.filter, controller: 'any' }, chars(run.state, run.lib, spell.id), run.you, run.self, filterEnv(run)));
    }
    case 'spellTargets': {
      // A spell that has left the stack since targeted what it last did there (CR 608.2h): its targets were announced.
      const there = objectsOf(run, cond.what).filter((id) => findObject(run.state, id)?.stack);
      const about = cond.what.t === 'it' ? run.st.bindings.it : cond.what.t === 'bound' ? run.st.bindings[cond.what.name] : undefined;
      // (A target of this effect, such as the spell it has countered: as it was announced, whatever is spoken of since.)
      const aimed = cond.what.t === 'target' ? (run.st.targets[cond.what.i] ?? []).flatMap((t) => ('obj' in t ? lastTargets(run.state, t.obj) : [])) : null;
      const list = there.length === 0 && aimed ? aimed : there.length === 0 && about && 'obj' in about ? lastTargets(run.state, about.obj) : there.flatMap((id) => findObject(run.state, id)?.stack?.targets ?? []).flat();
      return list.some((t) => ('player' in t ? cond.player === true : findObject(run.state, t.obj)?.zone === 'battlefield' && matchBody(run.state, cond.filter, chars(run.state, run.lib, t.obj), run.you, run.self, filterEnv(run))));
    }
    case 'playerChosen': return run.st.bindings.player !== undefined;
    case 'activatedTimes': {
      const at = run.st.abilityIndex;
      const source = run.self === null ? undefined : findObject(run.state, run.self);
      return source !== undefined && at !== null && source.usedAbilities.filter((i) => i === at).length >= cond.n;
    }
    case 'stillThere': return objectsOf(run, { t: 'aside' }).length > 0;
    case 'nobodyChosen': return run.memo.nobody === true;
    case 'couldNot': return typeof run.memo.did === 'boolean' ? !run.memo.did : null;
    case 'someoneDid': return run.memo.accepted === undefined ? null : run.memo.accepted.length > 0;
    case 'unpaid': return typeof run.memo.paid === 'boolean' ? !run.memo.paid : null;
    // What an earlier instruction of this effect really did (results.ts, CR 608.2c).
    case 'result': {
      if (cond.hand) return true;
      const items = resultItems(run, cond.of, cond.filter, cond.paid, cond.was);
      if (items === null) return null;
      const [cmp, n] = cond.n ?? ['>=', 1];
      const have = cond.share === undefined ? tally(items.map((x) => x.lki)) : mostAlike(items.map((x) => ({ keys: sharedKeys(x.lki, cond.share as Shared), ...(x.lki.many === undefined ? {} : { many: x.lki.many }) })));
      return { '<': have < n, '<=': have <= n, '=': have === n, '>=': have >= n, '>': have > n, '!=': have !== n }[cmp];
    }
    case 'spentFrom': {
      // CR 106.4: where the mana that paid for it came from; the controller says when that is no longer known.
      const units = manaSpent(run.state, run.obj, cond.of);
      return units === null ? null : spentFrom(run.state, run.lib, units, cond.filter, run.you);
    }
    case 'dealtThisWay': {
      if (cond.who === 'object') return dealtLike(run, cond.filter);
      const seats = cond.who === 'you' ? [run.you] : cond.who === 'thatPlayer' ? players(run, 'thatPlayer') : cond.who === 'anOpponent' ? players(run, 'eachOpponent') : players(run, 'eachPlayer');
      const most = mostDealtTo(run, seats);
      const [cmp, n] = cond.n;
      // "an opponent was dealt 4 or more": true of one of them; the other comparisons are not written on cards.
      return cmp === '>=' ? most >= n : cmp === '>' ? most > n : null;
    }
    // Facts of this turn (turnFacts.ts): how often this ability has resolved, and of what the effect speaks of.
    case 'turnFact': {
      if (cond.fact.k === 'resolved') {
        const n = resolvedTimes(run.state, run.st);
        return n === null ? null : n === cond.fact.nth || n === cond.fact.also;
      }
      if (cond.fact.k === 'activated') {
        const n = activatedTimes(run.state, run.st);
        return n === null ? null : n >= cond.fact.n;
      }
      return turnFact(run.state, cond.fact, {
        controller: run.you,
        idOf: (ref) => (ref.t === 'self' ? run.self ?? run.st.source : derivedOf(run, ref)?.id ?? null),
        fits: (f, id) => matchBody(run.state, f, chars(run.state, run.lib, id), run.you, run.self, filterEnv(run)),
      });
    }
    default: return inGeneral(run, cond);
  }
}

/** What is true of the game as it is, whatever the effect has done. */
function inGeneral(run: Run, cond: ConditionIR): boolean | null {
  const def = run.st.bindings.defender;
  // The player the event was about, or the one an earlier instruction named. Asked only when the condition
  // speaks of them: with nobody to be found the engine notes that it is blind.
  const speaks = JSON.stringify(cond, (k, v: unknown) => (k === 'playersWho' ? undefined : v)).includes('"who":"thatPlayer"');
  const it = (cond.c === 'forPlayer' && cond.who === 'thatPlayer') || cond.c === 'sameNamed' ? derivedOf(run, { t: 'it' }) ?? undefined : undefined;
  // "Target opponent ... . If that player lost life this turn": whoever was targeted, before whoever controls what the event was about.
  const aimed = speaks && run.st.bindings.player === undefined && run.st.targets.some((ts) => ts.some((x) => 'player' in x));
  const about = (aimed ? undefined : playerOfEvent(run.st.bindings, it)) ?? (speaks ? players(run, 'thatPlayer')[0] : undefined);
  return condition(run.state, run.lib, cond, { controller: run.you, source: run.self, lki: run.st.sourceLki, ...(about === undefined ? {} : { player: about, that: about }), ...(def && 'player' in def ? { defender: def.player } : {}), ...(cond.c === 'sameNamed' && it ? { it } : {}) });
}
