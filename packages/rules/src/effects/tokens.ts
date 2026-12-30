// Creating tokens (CR 111, 707.2).
import { PREDEFINED_BACKS } from '../builtin.js';
import { PREDEFINED_TOKENS } from '../builtin.js';
import { chars } from '../characteristics.js';
import { clone } from '../clone.js';
import type { Quantity, StepIR, TokenSpec } from '../ir.js';
import type { CardDef } from '../library.js';
import { defByName, faceValues, findDef, printedValues } from '../library.js';
import { tokenBaseName, tokenEntryFor } from '../tokenDefs.js';
import { withExceptions } from '../copies.js';
import { copiableValuesOf } from '../copyValues.js';
import type { CopiableValues, Derived, GameObject, ObjId, Seat, StatValue, Target, TokenDef } from '../state.js';
import { findObject, objectsIn, opponentsOf, readTurnLog, turnLog } from '../state.js';
import { makePrompt } from '../agenda.js';
import { seatWord } from '../turnOrder.js';
import * as zones from '../zones.js';
import { attach } from './permanents.js';
import type { Out, Run, StepOf } from './context.js';
import { MANUAL, askFor, objectsOf, players, quantity, whole } from './context.js';
import type { Answer } from '../prompts.js';
import { markUsed, orderPrompt, tokenPlan } from '../replace.js';

/** The most tokens one instruction makes, and the most permanents the engine will fill a battlefield to (docs section 7). */
export const MAX_TOKENS = 100;
export const MAX_BATTLEFIELD = 1000;

// --- tokens ----------------------------------------------------------------------------------

function statOf(run: Run, q: Quantity | undefined): StatValue | null {
  if (q === undefined) return null;
  const n = quantity(run, q);
  // A size the engine cannot work out is not 0: the token is made by hand (makeTokens).
  if (n === null) run.blind = 'how big the token is';
  return { n: n ?? 0, star: false };
}

/** What a token is (CR 111.4, 111.10, 707.2), or null when the engine cannot tell. */
/** The card an object became when it changed zones, if it is still there. */
export function movedTo(run: Run, old: ObjId): GameObject | undefined {
  for (let i = run.state.events.length - 1; i >= 0; i--) {
    const e = run.state.events[i]?.e;
    if (e && e.k === 'zone' && e.old === old) return e.new === null ? undefined : findObject(run.state, e.new);
  }
  return undefined;
}

function tokenDefOf(run: Run, spec: TokenSpec, of?: ObjId): TokenDef | null {
  const { state, lib } = run;
  if (spec.copyOf) {
    // "~" whose permanent is gone is still the object the ability came from (run.self is then null).
    // A target that left is still the object chosen, as it last was (CR 608.2h).
    const chosen = spec.copyOf.t === 'target' ? run.st.targets[spec.copyOf.i]?.[0] : undefined;
    // One that is still there under the same id was not moved: it is an illegal target and nothing copies it (CR 608.2b).
    const gone = chosen && 'obj' in chosen && !findObject(state, chosen.obj) && !run.st.lostTargets?.includes(chosen.obj) ? chosen.obj : undefined;
    const id = of ?? objectsOf(run, spec.copyOf)[0] ?? gone ?? (spec.copyOf.t === 'self' && run.st.kind !== 'spell' ? run.st.source ?? undefined : undefined);
    // "Exile this card from your graveyard: create a token that's a copy of it": it is the card in exile now.
    const o = id === undefined ? undefined : findObject(state, id) ?? (run.st.paid.exiled.includes(id) ? movedTo(run, id) : undefined);
    // CR 707.3: what it copies is the object's copiable values, a copy effect on it included.
    const values = o ? copiableValuesOf(state, lib, o) : null;
    if (!o) {
      // It has left the battlefield: the copy is of what it last was there (CR 608.2h; zones.ts keeps those values).
      const was = id === undefined ? undefined : state.leftValues?.[id];
      if (!was) return null;
      const made = spec.except ? withExceptions(was.values, spec.except.mods) : (clone(was.values) as CopiableValues);
      return made === null ? null : { values: spec.except?.halve ? halved(made, sizeAsItLeft(run, id as ObjId)) : made, def: was.def };
    }
    if (!values) return null;
    // "except it isn't legendary", "except it's a 1/1" (CR 707.9): part of what the token is (copies.ts).
    const made = spec.except ? withExceptions(values, spec.except.mods) : (clone(values) as CopiableValues);
    if (made === null) return null;
    return { values: spec.except?.halve ? halved(made, sizeAsItLeft(run, id as ObjId)) : made, def: o.tokenDef ? o.tokenDef.def : o.card !== null ? state.cards[o.card]?.def ?? null : null };
  }
  const given = spec.def !== undefined ? findDef(lib, spec.def) : undefined;
  // The card-database entries the creating card is linked to come first, then its owner's and its controller's.
  const maker = sourceDefOf(run);
  const how = { prefer: maker?.related ?? [], seats: [run.obj.owner, run.you] };
  if (spec.predefined !== undefined && Object.hasOwn(PREDEFINED_TOKENS, spec.predefined)) {
    // CR 111.10: the rules say what it is; an entry of the same name and types only lends its picture.
    const values = clone(PREDEFINED_TOKENS[spec.predefined]) as CopiableValues;
    const back = PREDEFINED_BACKS[spec.predefined];
    return { values, def: given?.key ?? tokenEntryFor(lib, values, { ...how, abilities: false })?.key ?? null, ...(back ? { back: clone(back) as CopiableValues } : {}) };
  }
  if (given && given.faces[0]) return { values: clone(faceValues(given.faces[0])) as CopiableValues, def: given.key };
  if (spec.types.length === 0) {
    // "a Lucky Coin token": only a name, so a card-database entry has to say what it is (CR 111.4).
    // The entry may be written "Lucky Coin Token"; a linked one first, then by name.
    if (spec.name === undefined) return null;
    const base = tokenBaseName(spec.name);
    const linked = how.prefer.map((key) => findDef(lib, key)).find((d) => d !== undefined && tokenBaseName(d.name) === base);
    const named = linked ?? [run.obj.owner, run.you].flatMap((seat) => [defByName(lib, seat, spec.name as string), defByName(lib, seat, spec.name + ' Token')]).find((d) => d !== undefined);
    return named && named.faces[0] ? { values: clone(faceValues(named.faces[0])) as CopiableValues, def: named.key } : null;
  }
  const values: CopiableValues = {
    // CR 111.4: its name is its subtypes plus "Token" unless the effect names it.
    name: spec.name ?? (spec.subtypes.length > 0 ? spec.subtypes.join(' ') : 'Token'),
    manaCost: [], colors: [...spec.colors], supertypes: [...spec.supertypes], types: [...spec.types], subtypes: [...spec.subtypes],
    power: statOf(run, spec.power), toughness: statOf(run, spec.toughness), loyalty: null, abilities: clone(spec.abilities),
  };
  // What the text says is what the token is; a card-database entry that is the very same token
  // (name, types, colours, power and toughness, abilities) names it, so its picture can be shown.
  return { values, def: tokenEntryFor(lib, values, { ...how, abilities: true })?.key ?? null };
}

/** The card definition of the spell, or of the source of the ability, that is resolving; undefined when it has none. */
/** "Half that creature's power and toughness, rounded up" (CR 707.9b). */
function halved(v: CopiableValues, was: Derived | null): CopiableValues {
  const half = (s: StatValue | null, last: number | null | undefined): StatValue | null => (s === null ? null : { n: Math.ceil((last ?? s.n) / 2), star: false });
  return { ...v, power: half(v.power, was?.power), toughness: half(v.toughness, was?.toughness) };
}

/** "Half that creature's power and toughness": as it last was on the battlefield, counters and all (CR 608.2h). */
function sizeAsItLeft(run: Run, id: ObjId): Derived | null {
  return (run.memo.res?.objs ?? []).find((item) => item.now === id || item.was === id)?.lki ?? null;
}

/** The card definition of the spell, or of the source of the ability, that is resolving. */
function sourceDefOf(run: Run): CardDef | undefined {
  const { state, lib } = run;
  const key = run.st.sourceLki?.def ?? (run.obj.card !== null ? state.cards[run.obj.card]?.def : undefined);
  return key ? findDef(lib, key) : undefined;
}

/** CR 508.4: what each opponent's tokens attack is chosen first; then each lot is made as any tokens are. */
function tokensPerOpponent(run: Run, step: Extract<StepIR, { op: 'token' }>, answers: Answer[] | null): Out {
  const { state, lib } = run;
  const source = state.turn.combat?.attackers.find((a) => a.id === (run.self ?? run.st.source));
  // The source may have left since it attacked: the player it attacked is still the one left out (CR 608.2h).
  const bound = run.st.bindings.defender;
  const attacked = source?.defender ?? (bound && 'player' in bound ? bound.player : null);
  const plan = opponentsOf(state, run.you).filter((seat) => !(step.otherOpponents && attacked === seat)).map((seat) => ({
    seat,
    walkers: step.attackingPlayer ? [] : objectsIn(state, 'battlefield').map((o) => chars(state, lib, o.id)).filter((d) => d.controller === seat && d.types.includes('planeswalker')).map((d) => d.id),
  }));
  const choosing = plan.filter((p) => p.walkers.length > 0);
  if (!answers && choosing.length > 0 && state.turn.combat && state.turn.active === run.you) {
    return askFor(run, choosing.map((p) => makePrompt(state, {
      seat: run.you, for: run.obj.id, title: 'choosing what a token attacks',
      body: { k: 'chooseObjects', from: p.walkers, min: 0, max: 1, text: 'A planeswalker of ' + seatWord(p.seat) + ' for the token to attack (none: it attacks the player)' },
      default: { k: 'chooseObjects', objs: [] },
    })));
  }
  const one: typeof step = { ...step };
  delete one.eachOpponent;
  run.memo.them = [];
  return plan.map((p) => {
    const a = answers?.[choosing.indexOf(p)];
    const walker = a && a.k === 'chooseObjects' ? a.objs.find((id) => p.walkers.includes(id)) : undefined;
    return { op: '_tokenAt' as const, step: one, attacks: walker !== undefined ? { obj: walker } : { player: p.seat } };
  });
}

/** One lot of them, counted with the ones made before it ("those tokens"). */
export function tokenAt(run: Run, step: StepOf<'_tokenAt'>, answers: Answer[] | null): Out {
  const before = [...run.memo.them];
  const out = makeTokens(run, step.step, answers, step.attacks);
  if (out === 'asked') return out;
  run.memo.them = [...before, ...run.memo.them];
  return out;
}

/** An Equipment on a creature that offers its controller copies in place of their first tokens this turn. */
function crownFor(run: Run, seats: readonly Seat[]): { seat: Seat; equipment: ObjId; host: ObjId } | null {
  const { state, lib } = run;
  for (const id of state.zones.battlefield) {
    const on = findObject(state, id)?.attachedTo;
    if (!on || !('obj' in on) || readTurnLog(state)?.counts?.['crown:' + id]) continue;
    const d = chars(state, lib, id);
    if (!seats.includes(d.controller) || !d.abilities.some((a) => a.ir.kind === 'static' && a.ir.mods.some((m) => 'rule' in m && m.rule.k === 'copyEquippedTokens'))) continue;
    if (chars(state, lib, on.obj).types.includes('creature')) return { seat: d.controller, equipment: id, host: on.obj };
  }
  return null;
}

export function makeTokens(run: Run, step: Extract<StepIR, { op: 'token' }>, answers: Answer[] | null = null, attacks: Target | null = null): Out {
  const { state, lib, memo } = run;
  if (step.eachOpponent && !attacks) return tokensPerOpponent(run, step, answers);
  const n = whole(quantity(run, step.n));
  // Copies of several: one lot for each object that matches as the instruction runs.
  const each = step.spec.copyOf && (step.spec.copyOf.t === 'each' || step.every) ? objectsOf(run, step.spec.copyOf) : null;
  const defs = each ? each.map((id) => tokenDefOf(run, step.spec, id)) : [tokenDefOf(run, step.spec)];
  if (each && each.length === 0) { memo.them = []; return 'next'; }
  if (n === null || defs.some((d) => !d) || run.blind) return MANUAL('Create the token' + (step.spec.name ? ' (' + step.spec.name + ')' : '') + ': the engine could not work out what it is or how many.');
  // "If one or more tokens would be created under your control, twice that many ..." (CR 614.1a):
  // what each player really creates, in the order that player chose when two or more effects apply
  // (CR 616.1; the picks so far are in memo.scr). Nothing is created before every order is known.
  const kept = Array.isArray(memo.scr) ? { picks: memo.scr as number[] } : (memo.scr as { picks?: number[]; copyOf?: ObjId | null } | null) ?? {};
  const picks = [...(kept.picks ?? [])];
  if (answers && answers[0]?.k === 'replacement') picks.push(answers[0].choice);
  const picker = { picks, used: 0 };
  const seats = players(run, step.under ?? 'you', step.underRef);
  // "The first time you would create one or more tokens each turn, you may instead ..." (CR 614.1a):
  // the first time passes whether or not it is taken up.
  let crowned = kept.copyOf;
  if (crowned === undefined && n > 0) {
    const crown = crownFor(run, seats);
    if (crown) {
      if (!answers) {
        memo.scr = { picks };
        return askFor(run, makePrompt(state, {
          seat: crown.seat, for: crown.equipment, title: 'deciding whether to copy the equipped creature',
          body: { k: 'yesNo', text: 'Create copies of ' + chars(state, lib, crown.host).name + ' instead?' }, default: { k: 'yesNo', yes: false },
        }));
      }
      crowned = answers[0]?.k === 'yesNo' && answers[0].yes ? crown.host : null;
      (turnLog(state).counts ??= {})['crown:' + crown.equipment] = 1;
      answers = null;
    }
  }
  const copies = crowned ? tokenDefOf(run, { colors: [], supertypes: [], types: [], subtypes: [], abilities: [], copyOf: { t: 'self' } }, crowned) : null;
  if (copies) defs.splice(0, defs.length, ...defs.map(() => copies));
  const plans: ReturnType<typeof tokenPlan>[] = [];
  for (const seat of seats) {
    const plan = tokenPlan(state, lib, seat, (defs as TokenDef[]).map((def) => ({ def, n })), picker, (spec, q) => {
      const d = tokenDefOf(run, spec);
      const k = whole(quantity(run, q));
      const blind = run.blind;
      run.blind = null;
      return d && k !== null && !blind ? { def: d, n: k } : null;
    });
    if (plan.ask) {
      memo.scr = { picks, copyOf: crowned ?? null };
      return askFor(run, orderPrompt(state, { seat, options: plan.ask.map((o) => o + ' (tokens you would create)') }));
    }
    plans.push(plan);
  }
  for (const plan of plans) for (const c of plan.applied) markUsed(state, c);
  // CR 303.4: a Role with no creature it can enchant is not created at all.
  if (step.spec.subtypes.includes('Role') && step.attachTo) {
    const to = objectsOf(run, step.attachTo)[0];
    const host = to === undefined ? undefined : findObject(state, to);
    if (!host || host.zone !== 'battlefield' || !chars(state, lib, host.id).types.includes('creature')) { memo.them = []; return 'next'; }
  }
  const made: ObjId[] = [];
  const byHand: string[] = plans.flatMap((p) => p.byHand);
  for (const [k, seat] of seats.entries()) {
    const room = Math.max(0, MAX_BATTLEFIELD - state.zones.battlefield.length);
    let attacking: Target | null = null;
    if (step.attacking && state.turn.combat && state.turn.active === seat) {
      // CR 508.4: it attacks what the source attacks, else the first defending player.
      const src = state.turn.combat.attackers.find((a) => a.id === (run.self ?? run.st.source));
      const other = state.turn.combat.attackers[0];
      attacking = src?.target ?? (src ? { player: src.defender } : other ? { player: other.defender } : opponentsOf(state, seat)[0] !== undefined ? { player: opponentsOf(state, seat)[0] as Seat } : null);
      // "attacking defending player": that player, also when the source attacks one of their planeswalkers or battles (CR 506.2).
      if (step.attackingPlayer && src) attacking = { player: src.defender };
      // Myriad says what each of its tokens attacks (effects/myriad.ts, CR 702.116a).
      if (attacks) attacking = attacks;
    }
    // A token an effect added is only created: "tapped and attacking" is said of the tokens the instruction makes.
    for (const g of plans[k]?.groups ?? []) {
      const left = Math.max(0, MAX_BATTLEFIELD - state.zones.battlefield.length);
      made.push(...zones.createToken(state, lib, g.def, seat, { n: Math.min(g.n, MAX_TOKENS, room, left), tapped: !g.added && step.tapped === true, attacking: g.added ? null : attacking }));
    }
  }
  if (step.attachTo) {
    // "a token attached to target creature" (CR 303.4f, 301.5): attached as it is made, where the rules allow.
    const to = objectsOf(run, step.attachTo)[0];
    if (to !== undefined) for (const id of made) attach(state, lib, id, to);
  }
  memo.them = made;
  return byHand.length > 0 ? byHand.map((text) => ({ op: 'manual' as const, text })) : 'next';
}
