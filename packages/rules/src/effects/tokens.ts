// Creating tokens (CR 111, 707.2).
import { byGiver } from '../statics.js';
import { chooseAttacked } from './attackWhat.js';
import { PREDEFINED_TOKENS } from '../builtin.js';
import { chars } from '../characteristics.js';
import { clone } from '../clone.js';
import type { AbilityIR, Quantity, Ref, StepIR, TokenSpec } from '../ir.js';
import type { CardDef } from '../library.js';
import { defByName, faceOf, faceValues, findDef, hasBack, printedValues } from '../library.js';
import { statedToken, tokenBaseName } from '../tokenDefs.js';
import { withExceptions } from '../copies.js';
import { copiableValuesOf, otherFace } from '../copyValues.js';
import type { CopiableValues, Derived, GameObject, ObjId, Seat, StatValue, Target, TokenDef } from '../state.js';
import { MAX_BATTLEFIELD, findObject, howMany, objectsIn, opponentsOf, readTurnLog, tally, turnLog } from '../state.js';
import { canSwarm, CROWD, LOOSE, MAX_SWARM, standForRest } from '../swarm.js';
import { makePrompt } from '../agenda.js';
import { seatWord } from '../turnOrder.js';
import * as zones from '../zones.js';
import { tokenHasHost } from './aside.js';
import { emit } from '../events.js';
import { EXILED_HERE, attach } from './permanents.js';
import { noteLinks } from '../linked.js';
import type { Out, QStep, Run, StepOf } from './context.js';
import { SACRIFICED, announcedTargets, movedTo, MANUAL, askFor, derivedOf, objectsOf, players, quantity, sourceDerived, whole } from './context.js';
import type { Answer, Prompt } from '../prompts.js';
import { markUsed, orderPrompt, tokenPlan } from '../replace.js';

/** The most tokens one instruction makes, and the most permanents the engine will fill a battlefield to (docs section 7). */
export const MAX_TOKENS = 100;
export { MAX_BATTLEFIELD };

// --- tokens ----------------------------------------------------------------------------------

function statOf(run: Run, q: Quantity | undefined): StatValue | null {
  if (q === undefined) return null;
  const n = quantity(run, q);
  // A size the engine cannot work out is not 0: the token is made by hand (makeTokens).
  if (n === null) run.blind = 'how big the token is';
  return { n: n ?? 0, star: false };
}

/** "Except it has no mana cost" (CR 707.9b, 702.129a). */
const costless = (spec: TokenSpec, v: CopiableValues): CopiableValues => {
  if (!spec.except?.noManaCost) return v;
  const { zeroCost: _z, ...rest } = v;
  return { ...rest, manaCost: [] };
};

/**
 * The id "it" had on the battlefield, when it is what has left there since this spell or ability was made
 * (CR 608.2h, 707.2); undefined for anything else, null when what it was there is not known (it was face down).
 */
function asItLeft(run: Run, ref: Ref): ObjId | null | undefined {
  const id = objectsOf(run, ref)[0];
  const here = id === undefined ? undefined : findObject(run.state, id);
  if (here?.zone === 'battlefield' || here?.zone === 'stack') return undefined;
  const blind = run.blind;
  const was = derivedOf(run, ref);
  run.blind = blind;
  if (!was || was.zone !== 'battlefield' || was.id === id) return undefined;
  return run.state.leftValues?.[was.id] ? was.id : was.faceDown ? null : undefined;
}

/** What a token is (CR 111.4, 111.10, 707.2), or null when the engine cannot tell. */
function tokenDefOf(run: Run, spec: TokenSpec, of?: ObjId): TokenDef | null {
  const def = plainDefOf(run, spec, of);
  return def && spec.except?.embalmed ? { ...def, embalmed: true } : def;
}

function plainDefOf(run: Run, spec: TokenSpec, of?: ObjId): TokenDef | null {
  const { state, lib } = run;
  if (spec.copyOf) {
    // The exceptions are about each face (CR 707.8a, 707.9).
    const sides = ({ back, up }: Pick<TokenDef, 'back' | 'up'>): Pick<TokenDef, 'back' | 'up'> => {
      const made = back && (spec.except ? withExceptions(back, spec.except.mods) : (clone(back) as CopiableValues));
      return made ? { back: costless(spec, made), ...(up ? { up } : {}) } : {};
    };
    // "~" whose permanent is gone is still the object the ability came from (run.self is then null).
    // A target that left is still the object chosen, as it last was (CR 608.2h).
    const chosen = spec.copyOf.t === 'target' ? announcedTargets(run, spec.copyOf.i)[0] : undefined;
    // One that is still there under the same id was not moved: it is an illegal target and nothing copies it (CR 608.2b).
    const gone = chosen && 'obj' in chosen && !findObject(state, chosen.obj) && !run.st.lostTargets?.includes(chosen.obj) ? chosen.obj : undefined;
    // "Exile target permanent. ... a token that's a copy of it": as it last was there, be it a token that is no more or a card that was a copy of something.
    const left = of === undefined && spec.copyOf.t === 'it' ? asItLeft(run, spec.copyOf) : undefined;
    if (left === null) return null;
    // "The sacrificed creature": what the cost took, as it last was (CR 608.2h).
    const gave = spec.copyOf.t === 'bound' && spec.copyOf.name === SACRIFICED ? run.st.paid.sacrificed[0] : undefined;
    if (spec.copyOf.t === 'bound' && spec.copyOf.name === SACRIFICED && gave === undefined) return null;
    const id = of ?? gave ?? left ?? objectsOf(run, spec.copyOf)[0] ?? gone ?? (spec.copyOf.t === 'self' && run.st.kind !== 'spell' ? run.st.source ?? undefined : undefined);
    // "Exile this card from your graveyard: create a token that's a copy of it": it is the card in exile now.
    const o = id === undefined ? undefined : findObject(state, id) ?? (run.st.paid.exiled.includes(id) ? movedTo(run, id) : undefined);
    // CR 707.3: what it copies is the object's copiable values, a copy effect on it included.
    const values = o ? copiableValuesOf(state, lib, o) : null;
    if (!o) {
      // It has left the battlefield: the copy is of what it last was there (CR 608.2h; zones.ts keeps those values).
      const was = id === undefined ? undefined : state.leftValues?.[id];
      if (!was) {
        // A card that was not a permanent ("Exile ~ from your graveyard: create a token that's a copy
        // of it"): what is printed on it, which is all there is to copy of it there (CR 707.2).
        const printed = spec.copyOf.t === 'self' && id !== undefined ? sourceDefOf(run) : undefined;
        const face = printed?.faces[0];
        if (!printed || !face) return null;
        const copy = spec.except ? withExceptions(faceValues(face), spec.except.mods) : (clone(faceValues(face)) as CopiableValues);
        return copy === null ? null : { values: costless(spec, copy), def: printed.key, ...(hasBack(printed) ? sides({ back: faceValues(faceOf(printed, 'back')) as CopiableValues }) : {}) };
      }
      const made = spec.except ? withExceptions(was.values, spec.except.mods) : (clone(was.values) as CopiableValues);
      return made === null ? null : { values: costless(spec, spec.except?.halve ? halved(made, sizeAsItLeft(run, id as ObjId)) : made), def: was.def, ...sides(was) };
    }
    if (!values) return null;
    // "except it isn't legendary", "except it's a 1/1" (CR 707.9): part of what the token is (copies.ts).
    const made = spec.except ? withExceptions(values, spec.except.mods) : (clone(values) as CopiableValues);
    if (made === null) return null;
    return { values: costless(spec, spec.except?.halve ? halved(made, sizeAsItLeft(run, id as ObjId)) : made), def: o.tokenDef ? o.tokenDef.def : o.card !== null ? state.cards[o.card]?.def ?? null : null, ...sides(otherFace(state, lib, o)) };   // CR 707.8a: both faces are copied
  }
  const given = spec.def !== undefined ? findDef(lib, spec.def) : undefined;
  // The card-database entries the creating card is linked to come first, then its owner's and its controller's.
  const maker = sourceDefOf(run);
  const how = { prefer: maker?.related ?? [], seats: [run.obj.owner, run.you] };
  if (spec.predefined !== undefined && Object.hasOwn(PREDEFINED_TOKENS, spec.predefined)) {
    const made = statedToken(lib, spec, how, () => null);
    return given ? { ...made, def: given.key } : made;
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
  const made = statedToken(lib, spec, how, (q) => statOf(run, q));
  if (made === null || run.self === null) return made;
  const by = run.self;
  // (What an Equipment token gives by an ability of its own has the token for its giver, not what made it.)
  const gives = (ir: AbilityIR): boolean => ir.kind === 'static' && ir.mods.some((m) => 'modify' in m && m.modify.k === 'addAbilities');
  return { ...made, values: { ...made.values, abilities: made.values.abilities.map((ir) => (gives(ir) ? ir : byGiver(ir, by))) } };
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
  const out = makeTokens(run, step.step, answers, step.attacks, before);
  if (out === 'asked') return out;
  run.memo.them = [...before, ...run.memo.them];
  return out;
}

/** An offer to have other tokens than those an effect would create: copies of host, or of one of hosts, or one of these kinds. */
interface Crown { seat: Seat; equipment: ObjId; host?: ObjId; hosts?: ObjId[]; tokens?: TokenSpec[] }
/** What was said to an offer: no; the object to copy; which of the kinds. */
type CrownSaid = false | ObjId | number;

/** Every permanent that offers its controller other tokens in place of their first ones this turn, or of any (CR 614.1a). */
function crownsFor(run: Run, seats: readonly Seat[]): Crown[] {
  const { state, lib } = run;
  const out: Crown[] = [];
  for (const id of state.zones.battlefield) {
    const d = chars(state, lib, id);
    if (!seats.includes(d.controller)) continue;
    const rule = d.abilities.flatMap((a) => (a.ir.kind === 'static' ? a.ir.mods : [])).flatMap((m) => ('rule' in m && m.rule.k === 'copyEquippedTokens' ? [m.rule] : []))[0];
    if (!rule || (rule.yourTurn && state.turn.active !== d.controller)) continue;
    if (rule.tokens) { out.push({ seat: d.controller, equipment: id, tokens: rule.tokens }); continue; }
    if (readTurnLog(state)?.counts?.['crown:' + id]) continue;
    if (rule.of === 'chosen') {
      const hosts = state.zones.battlefield.filter((x) => x !== id && chars(state, lib, x).types.includes('creature'));
      if (hosts.length > 0) out.push({ seat: d.controller, equipment: id, hosts });
      continue;
    }
    const on = findObject(state, id)?.attachedTo;
    if (!on || !('obj' in on)) continue;
    if (rule.of === 'enchanted' || chars(state, lib, on.obj).types.includes('creature')) out.push({ seat: d.controller, equipment: id, host: on.obj });
  }
  return out;
}
function crownPrompt(run: Run, crown: Crown): Prompt {
  const { state, lib } = run;
  const by = ' (' + chars(state, lib, crown.equipment).name + ')';
  return makePrompt(state, { seat: crown.seat, for: crown.equipment, title: 'deciding which tokens to create',
    ...(crown.tokens ? { body: { k: 'modes' as const, min: 1, max: 1, texts: ['Create the tokens as they are.', ...crown.tokens.map((t) => 'Create that many ' + tokenWords(t) + ' instead.' + by)] }, default: { k: 'modes' as const, modes: [0] } }
      : crown.hosts ? { body: { k: 'chooseObjects' as const, from: crown.hosts, min: 0, max: 1, text: 'Create copies of a creature instead? Choose it, or none to create the tokens as they are.' + by }, default: { k: 'chooseObjects' as const, objs: [] } }
        : { body: { k: 'yesNo' as const, text: 'Create copies of ' + chars(state, lib, crown.host as ObjId).name + ' instead?' }, default: { k: 'yesNo' as const, yes: false } }) });
}
const tokenWords = (t: TokenSpec): string => (t.power === undefined ? '' : String(t.power) + '/' + String(t.toughness) + ' ') + (t.name ?? t.subtypes.join(' ')) + ' tokens';
function crownAnswer(crown: Crown, a: Answer): CrownSaid {
  if (crown.tokens) { const k = a.k === 'modes' ? a.modes[0] ?? 0 : 0; return k > 0 && crown.tokens[k - 1] ? k - 1 : false; }
  if (crown.hosts) { const x = a.k === 'chooseObjects' ? a.objs[0] : undefined; return x !== undefined && crown.hosts.includes(x) ? x : false; }
  return a.k === 'yesNo' && a.yes && crown.host !== undefined ? crown.host : false;
}

export function makeTokens(run: Run, step: Extract<StepIR, { op: 'token' }>, answers: Answer[] | null = null, attacks: Target | null = null, before: readonly ObjId[] = []): Out {
  const { state, lib, memo } = run;
  // "Exile target creature. Create a token with "When this token dies, return the exiled card ..."": what this effect exiled, linked to the token (CR 607.2a).
  const exiledHere = JSON.stringify(step.spec.abilities).includes(EXILED_HERE) ? objectsOf(run, { t: 'result', of: 'exiled' }) : [];
  if (exiledHere.length > 0) step = { ...step, spec: { ...step.spec, abilities: JSON.parse(JSON.stringify(step.spec.abilities).replaceAll(EXILED_HERE, '{"t":"linked","key":"exiled"}')) as TokenSpec['abilities'] } };
  if (step.eachOpponent && !attacks) return tokensPerOpponent(run, step, answers);
  const n = whole(quantity(run, step.n));
  // Copies of several: one lot for each object that matches as the instruction runs.
  const each = step.spec.copyOf && (step.spec.copyOf.t === 'each' || step.every) ? objectsOf(run, step.spec.copyOf) : null;
  const defs = each ? each.map((id) => tokenDefOf(run, step.spec, id)) : [tokenDefOf(run, step.spec)];
  /** Copies of each of a swarm are as many as it stands for (swarm.ts). */
  const ofEach = (k: number): number => howMany(each ? findObject(state, each[k] as ObjId) : null);
  if (each && each.length === 0) { memo.them = []; return 'next'; }
  // "A copy of the exiled card" with no card exiled, or none there any more: no token (CR 609.3, 607.2a).
  if (step.spec.copyOf?.t === 'linked' && objectsOf(run, step.spec.copyOf).length === 0) { memo.them = []; return 'next'; }
  // Nothing was chosen as that target, or it was gone or illegal before this began: no token of it (CR 608.2b).
  const copied = step.spec.copyOf;
  if (copied?.t === 'target' && !defs[0] && !run.blind && announcedTargets(run, copied.i).every((x) => 'obj' in x && (findObject(state, x.obj) !== undefined || run.st.lostTargets?.includes(x.obj)))) { memo.them = []; return 'next'; }
  // "A copy of equipped creature" with nothing equipped: there is none to copy (CR 609.3).
  if (copied?.t === 'equipped' && !defs[0] && !run.blind) { memo.them = []; return 'next'; }
  // "A copy of a token you control" with none to choose: no token either (CR 609.3).
  if (copied?.t === 'it' && !defs[0] && !run.blind && memo.none === true && memo.them.length === 0) return 'next';
  const withN = step.enters ? whole(quantity(run, step.enters.n)) : 0;
  // "Create a Clue token and a Food token": all in one event, so one effect that adds or swaps tokens sees them together (CR 614.1a).
  const besides = (step.also ?? []).map((a) => ({ def: tokenDefOf(run, a.spec), n: whole(quantity(run, a.n)) }));
  if (n === null || withN === null || defs.some((d) => !d) || besides.some((b) => !b.def || b.n === null) || run.blind) return MANUAL('Create the token' + (step.spec.name ? ' (' + step.spec.name + ')' : '') + ': the engine could not work out what it is or how many.');
  // "If one or more tokens would be created under your control, twice that many ..." (CR 614.1a):
  // what each player really creates, in the order that player chose when two or more effects apply
  // (CR 616.1; the picks so far are in memo.scr). Nothing is created before every order is known.
  const kept = Array.isArray(memo.scr) ? { picks: memo.scr as number[] } : (memo.scr as { picks?: number[]; crowns?: Crown[]; said?: CrownSaid[] } | null) ?? {};
  const picks = [...(kept.picks ?? [])];
  if (answers && answers[0]?.k === 'replacement') picks.push(answers[0].choice);
  const picker = { picks, used: 0 };
  const seats = players(run, step.under ?? 'you', step.underRef);
  // "The first time you would create one or more tokens each turn, you may instead ..." (CR 614.1a):
  // the first time passes whether or not it is taken up.
  // Each such effect is offered in turn, whether or not one before it was taken up; all have had their first time.
  const crowns = kept.crowns ?? (n > 0 || besides.some((b) => (b.n ?? 0) > 0) ? crownsFor(run, seats) : []);
  const said = [...(kept.said ?? [])];
  const open = crowns[said.length];
  if (open && answers?.[0] && answers[0].k !== 'replacement') said.push(crownAnswer(open, answers[0]));
  while (said.length < crowns.length) {
    const crown = crowns[said.length] as Crown;
    memo.scr = { picks, crowns, said } as never;
    return askFor(run, crownPrompt(run, crown));
  }
  // One after another where several are taken up: each still applies to what the others made of the tokens (CR 616.1f).
  const swapsOf = (seat: Seat): NonNullable<Parameters<typeof tokenPlan>[6]> => crowns.flatMap((crown, at) => {
    const what = said[at];
    const def = crown.seat !== seat ? null : (typeof what === 'number' ? tokenDefOf(run, crown.tokens?.[what] as TokenSpec) : typeof what === 'string' ? tokenDefOf(run, { colors: [], supertypes: [], types: [], subtypes: [], abilities: [], copyOf: { t: 'self' } }, what) : null);
    if (!def) return [];
    const src = chars(state, lib, crown.equipment);
    const as: TokenSpec = { name: def.values.name, colors: [], supertypes: [], types: [], subtypes: [], abilities: [] };
    return [{ def, as: { key: 'crown:' + crown.equipment, source: crown.equipment, src, controller: seat, name: src.name, self: false, rep: { event: 'token', match: { player: 'you' }, apply: { k: 'otherTokens', tokens: [as] } } } }];
  });
  const plans: ReturnType<typeof tokenPlan>[] = [];
  for (const seat of seats) {
    const plan = tokenPlan(state, lib, seat, [...(defs as TokenDef[]).map((def, k) => ({ def, n: Math.min(MAX_SWARM, n * ofEach(k)) })), ...(besides as { def: TokenDef; n: number }[])], picker, (spec, q) => {
      const d = tokenDefOf(run, spec);
      const k = whole(quantity(run, q));
      const blind = run.blind;
      run.blind = null;
      return d && k !== null && !blind ? { def: d, n: k } : null;
    }, swapsOf(seat));
    if (plan.ask) {
      memo.scr = { picks, crowns, said } as never;
      return askFor(run, orderPrompt(state, { seat, options: plan.ask.map((o) => o + ' (tokens you would create)') }));
    }
    plans.push(plan);
  }
  for (const plan of plans) for (const c of plan.applied) markUsed(state, c);
  for (const c of crowns) if (!c.tokens) (turnLog(state).counts ??= {})['crown:' + c.equipment] = 1;
  // CR 303.4: a Role with no creature it can enchant is not created at all.
  if (step.spec.subtypes.includes('Role') && step.attachTo) {
    const to = objectsOf(run, step.attachTo)[0];
    const host = to === undefined ? undefined : findObject(state, to);
    if (!host || host.zone !== 'battlefield' || !chars(state, lib, host.id).types.includes('creature')) { memo.them = []; return 'next'; }
  }
  // An Aura among them that is told what it goes on, by this or by the next instruction, is not asked about.
  const told = step.attachTo !== undefined || memo.q[1]?.op === 'attach';
  const made: ObjId[] = [];
  // With those a loop made before them (CR 608.2f).
  const others = [...before, ...(step.withLast ? memo.them : []), ...(memo.madeHere ?? [])];
  const byHand: string[] = plans.flatMap((p) => p.byHand);
  for (const [k, seat] of seats.entries()) {
    const room = Math.max(0, MAX_BATTLEFIELD - state.zones.battlefield.length);
    let attacking: Target | null = null;
    if (step.attacking && state.turn.combat && state.turn.active === seat) {
      // CR 508.4: what the source attacks, else the first defending player, until its controller has chosen (attackWhat.ts).
      const src = state.turn.combat.attackers.find((a) => a.id === (run.self ?? run.st.source));
      const other = state.turn.combat.attackers[0];
      attacking = src?.target ?? (src ? { player: src.defender } : other ? { player: other.defender } : opponentsOf(state, seat)[0] !== undefined ? { player: opponentsOf(state, seat)[0] as Seat } : null);
      // "attacking defending player": that player, also when the source attacks one of their planeswalkers or battles (CR 506.2).
      if (step.attackingPlayer && src) attacking = { player: src.defender };
      // "that's attacking that opponent": the player the event was about.
      if (step.attackingWho) { const whom = players(run, step.attackingWho)[0]; attacking = whom === undefined ? null : { player: whom }; }
      // Myriad says what each of its tokens attacks (effects/myriad.ts, CR 702.116a).
      if (attacks) attacking = attacks;
    }
    // A token an effect added is only created: "tapped and attacking" is said of the tokens the instruction makes.
    for (const g of plans[k]?.groups ?? []) {
      // CR 303.4g: a token that is an Aura with nothing to enchant isn't created.
      if (!told && !tokenHasHost(run, g.def, seat)) continue;
      const left = Math.max(0, MAX_BATTLEFIELD - state.zones.battlefield.length);
      const making = Math.min(g.n, MAX_TOKENS, room, left, MAX_SWARM - tally(state.zones.battlefield.map((id) => state.objects[id] ?? {})));
      const create = (k: number): ObjId[] => zones.createToken(state, lib, g.def, seat, { n: k, tapped: !g.added && step.tapped === true, attacking: g.added ? null : attacking, beside: [...others, ...made], ...(step.enters && !g.added && withN > 0 ? { counters: { kind: step.enters.kind, n: withN } } : {}) });
      // While a pile of triggers resolves (piles.ts) a crowd comes as one that stands for many, or the next of the pile would find the table full.
      const few = state.piles !== undefined && making > CROWD ? LOOSE + 1 : making;
      const lot = create(few);
      // More than are made one by one: the last of them stands for all the others (swarm.ts).
      const last = findObject(state, lot[lot.length - 1] ?? '');
      if (last && g.n > few && !step.attachTo && canSwarm(last) && !chars(state, lib, last.id).subtypes.includes('Aura')) {
        standForRest(state, last, g.n - few + 1);
      } else if (few < making) lot.push(...create(making - few));
      made.push(...lot);
    }
  }
  for (const id of exiledHere.length > 0 ? made : []) noteLinks(state, id, 'exiled', exiledHere);
  memo.madeHere?.push(...made);
  // CR 701.16a, 603.2c: each time is one, whatever was created for it.
  if (step.investigate) for (const seat of seats) for (let i = 0; i < Math.min(n, MAX_TOKENS); i++) emit(state, 'public', { k: 'did', act: 'investigates', seat });
  // "All tokens created with ~": noted only where the one that makes them asks.
  const maker = made.length > 0 ? sourceDerived(run) : null;
  if (maker && JSON.stringify(maker.abilities).includes('"madeBySource":true')) for (const id of made) { const o = findObject(state, id); if (o) o.madeBy = maker.id; }
  if (step.attachTo) {
    // "a token attached to target creature" (CR 303.4f, 301.5): attached as it is made, where the rules allow.
    const to = objectsOf(run, step.attachTo)[0];
    if (to !== undefined) for (const id of made) attach(state, lib, id, to);
  }
  if (step.blocking) {
    // CR 509.4: only a creature attacking its controller (or what they protect) is blocked by it; no creature "blocks" by entering so, but one that was unblocked becomes blocked (CR 509.3c).
    const combat = state.turn.combat;
    const met = objectsOf(run, step.blocking).map((id) => combat?.attackers.find((a) => a.id === id)).find((a) => a !== undefined);
    for (const id of made) {
      if (!combat || !met || findObject(state, id)?.controller !== met.defender || !chars(state, lib, id).types.includes('creature')) continue;
      combat.blockers.push({ id, blocking: [met.id] });
      met.blockedBy.push(id);
      if (!met.blocked) { met.blocked = true; emit(state, 'public', { k: 'becameBlocked', obj: met.id }); }
    }
  }
  // CR 508.4: what each attacks is its controller's choice, unless the instruction says it.
  if (step.attacking && !step.attackingPlayer && !step.attackingWho && !attacks) chooseAttacked(run, made);
  // "Create a … Role token attached to target creature. When you do, that creature fights …": the creature, which the Role is not (CR 608.2c).
  const host = step.attachTo && made.length > 0 && step.spec.subtypes.includes('Role') ? objectsOf(run, step.attachTo)[0] : undefined;
  memo.them = host !== undefined ? [host] : made;
  const loose = told ? [] : made.filter((id) => chars(state, lib, id).subtypes.includes('Aura'));
  const after: QStep[] = [...(loose.length > 0 ? [{ op: '_auraTokens' as const, ids: loose, beside: [...before, ...made] }] : []), ...byHand.map((text) => ({ op: 'manual' as const, text }))];
  return after.length > 0 ? after : 'next';
}
