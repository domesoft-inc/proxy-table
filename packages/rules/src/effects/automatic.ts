// Whether the engine carries out an effect or an ability entirely by itself (the confirm prompt,
// the coverage report).
import type { CostIR, EffectIR, ObjectFilter, StepIR } from '../ir.js';

/**
 * A combat cost the engine pays itself (CR 508.1g, 509.1d): mana without {X}, a stated amount of life,
 * and a stated number of permanents sacrificed, returned to hand or tapped. (Kept here, and not in rules.ts,
 * so that this file imports no engine module.)
 */
export const payableByEngine = (cost: CostIR): boolean => cost.parts.every((p) => (p.k === 'life' && typeof p.n === 'number')
  || ((p.k === 'sacrifice' || p.k === 'returnToHand' || p.k === 'tapOther') && p.what.t === 'choose' && typeof p.n === 'number' && p.totalPower === undefined))
  && !cost.tap && !cost.untap && !(cost.mana ?? []).some((s) => s.kind === 'x');

/** The instructions that end with the counter they speak of ("for as long as it has a flood counter on it"): those that make a continuous effect of the kind state.effects holds. */
const WHILE_COUNTER: readonly StepIR['op'][] = ['become', 'grant', 'pump', 'control'];

/** For the confirm prompt and tests: whether every instruction of an effect has an executor (none is manual). */
export function fullyAutomatic(steps: readonly StepIR[]): boolean {
  const ok = (e: EffectIR | undefined): boolean => e === undefined || fullyAutomatic(e.steps);
  return steps.every((s) => {
    if ('dur' in s && typeof s.dur === 'string' && s.dur.startsWith('whileCounter:') && !WHILE_COUNTER.includes(s.op)) return false;
    switch (s.op) {
      case 'manual': return false;
      case 'may': return ok(s.body) && ok(s.ifYouDo) && ok(s.whenYouDo) && ok(s.ifYouDont);
      case 'flip': return ok(s.win) && ok(s.lose);
      case 'modal': return s.modes.every((m) => ok(m));
      case 'delayed': case 'eachDoes': case 'eachOne': case 'process': return ok(s.body);
      case 'pay': case 'if': return ok(s.then) && ok(s.otherwise);
      default: return true;
    }
  });
}

/** The layers of power and toughness (CR 613.4): where a static ability a permanent is given is applied. */
const PT_LAYERS: readonly string[] = ['7a', '7b', '7c', '7d'];

/** Whether a description asks only what the layers before the sixth settled, or what no layer changes (CR 613.1). */
const SETTLED: readonly string[] = ['types', 'allTypes', 'subtypes', 'supertypes', 'colors', 'controller', 'other', 'token', 'commander', 'zone', 'name'];
const settledByThen = (f: ObjectFilter): boolean => Object.entries(f).every(([k, v]) => (k === 'not' ? settledByThen(v as ObjectFilter) : SETTLED.includes(k)));

/**
 * Whether the engine applies this part of a static ability a permanent was given (layers.ts applyGranted): a
 * rule, power and toughness, and what the permanent gives itself ("During your turn, this creature has
 * first strike") or the one it is attached to ("Equipped creature has flying", CR 613.8a): keywords and
 * abilities that change no characteristics. Changeling is not among those: it says what the permanent is, which layer 4 settled.
 * Others may be given keywords too ("Other commanders you control have lifelink"), when who they are does not hang on what any of them can do.
 */
export const givenPartWorks = (m: Extract<import('../ir.js').AbilityIR, { kind: 'static' }>['mods'][number]): boolean =>
  'rule' in m || PT_LAYERS.includes(m.layer) || (m.layer === '6' && 'filter' in m.affected && settledByThen(m.affected.filter) && m.modify.k === 'addAbilities' && m.modify.abilities.every((a) => a.kind === 'keyword' && a.kw !== 'changeling')) || (m.layer === '6' && 't' in m.affected && m.modify.k === 'addAbilities' && m.modify.abilities.every((a) => (a.kind === 'keyword' ? a.kw !== 'changeling' : a.kind === 'activated' || a.kind === 'triggered')));

/**
 * Whether the engine applies a replacement effect itself (replace.ts): the event and what happens
 * instead must be a pair it carries out, with numbers it can work out. "You may ... instead" is
 * applied only where somebody is asked: untapping instead of drawing (replaceTasks.ts).
 */
export function replacementApplied(rep: import('../ir.js').ReplacementIR, nested: (abs: readonly import('../ir.js').AbilityIR[]) => boolean = () => true, lasting = false): boolean {
  const a = rep.apply;
  // "That player" is settled as an effect begins (effects/replace.ts); a static ability has nobody behind the words.
  if (rep.match.sideOf !== undefined && !lasting) return false;
  if (rep.optional && a.k === 'entersWithCounters') return rep.match.what === 'self';
  if (rep.optional && a.k === 'moveInstead') return (rep.match.anywhere === 'yours' && rep.match.discardedBy !== undefined) || ((rep.match.anywhere === 'self' || (rep.match.anywhere === undefined && rep.match.what === 'self')) && a.to === 'library');
  if (rep.optional && a.k !== 'entersAsCopy') return rep.event === 'draw' && (a.k === 'untapInstead' || a.k === 'revealKindInstead');
  const fixed = a.k === 'change' && typeof a.by === 'number';
  switch (rep.event) {
    case 'enter': return (a.k === 'asEnters' && rep.match.what === 'self' && fullyAutomatic(a.effect.steps)) || (a.k === 'moveInstead' && a.to === 'exile' && rep.match.notCast === true && rep.match.what !== undefined) || (a.k === 'payToEnter' && rep.match.what === 'self') || a.k === 'sacrificesForCounters' || a.k === 'entersTapped' || a.k === 'entersUntapped' || (a.k === 'entersAlso' && typeof rep.match.what === 'object') || (a.k === 'entersPrepared' && rep.match.what === 'self') || (a.k === 'entersAsCopy' && (rep.match.what === 'self' || a.fixed !== undefined) && nested((a.except ?? []).flatMap((m) => (m.k === 'addAbilities' ? m.abilities : [])))) || (a.k === 'takesCounters' && rep.match.what === 'self') || a.k === 'entersWithCounters' || (a.k === 'chooseAsEnters' && (rep.match.what === undefined || rep.match.what === 'self')) || (a.k === 'entersUnder' && rep.match.what === 'self');
    case 'zoneChange': return (a.k === 'moveInstead' && (a.then === undefined || fullyAutomatic(a.then.steps))) || a.k === 'returnInstead';
    // An amount to add is worked out as the damage would be dealt; what the reader takes is what triggers.ts can tell (grammar/damageInstead.ts).
    case 'damage': return ((a.k === 'prevent' || a.k === 'change') && (a.then === undefined || fullyAutomatic(a.then.steps))) || a.k === 'redirect';
    case 'token': return (a.k === 'change' && a.by === 0) || (a.k === 'also' && nested(a.token.abilities)) || (a.k === 'otherTokens' && a.tokens.every((t) => nested(t.abilities)));
    case 'counters': return fixed && (rep.match.player === 'you' || rep.match.what !== undefined || rep.match.by !== undefined);
    case 'life': return (fixed && rep.match.life === 'gain') || a.k === 'loseInstead';
    case 'drawing': return a.k === 'eachDrawsOne' || (fixed && a.times === undefined);
    case 'draw': return a.k === 'drawInstead' || (a.k === 'instead' && fullyAutomatic(a.effect.steps)) || (fixed && a.by === 0);
    case 'lose': return a.k === 'instead' && fullyAutomatic(a.effect.steps);
    case 'mill': return fixed;
    case 'triggerFires': return fixed;
    case 'proliferate': return a.k === 'change' && a.times === 2;
    case 'surveil': return fixed;
    case 'explore': return (a.k === 'change' && a.times === 2) || a.k === 'instead';
    case 'scry': return fixed || a.k === 'instead' && a.effect.steps.length === 1 && a.effect.steps[0]?.op === 'draw' || a.k === 'instead' && a.effect.steps.length === 1 && a.effect.steps.every((s) => (s.op === 'loseLife' || s.op === 'gainLife') && typeof s.n === 'number' && s.who === 'thatPlayer');
    default: return false;
  }
}

/** Keywords the engine knows by name but does not carry out (the table does). */
const KEYWORDS_BY_HAND: readonly string[] = [];

/**
 * Whether the engine plays the whole card by itself: every ability of it, and a card type on every face, without which it can be
 * neither cast nor played (CR 205.2a, casting.ts). A token is never cast.
 */
export function cardIsAutomatic(def: import('../library.js').CardDef): boolean {
  return def.faces.every((f) => (def.isToken || f.types.length > 0) && f.abilities.every(isAutomatic));
}

/**
 * Whether the engine carries out the whole ability with no "resolve by hand" in it: it was
 * understood, every step has an executor, every cost can be paid by the engine, and a static or
 * replacement ability is one the engine applies itself.
 */
/** "The greatest power among creatures on the battlefield": a static ability cannot work that out (statics.ts). */
const totalsOnBattlefield = (v: unknown): boolean => typeof v === 'object' && v !== null
  && (('total' in v && v.total !== 'counters' && 'of' in v && ((v as { of: { zone?: string } }).of.zone ?? 'battlefield') === 'battlefield') || Object.values(v).some(totalsOnBattlefield));

export function isAutomatic(a: import('../ir.js').AbilityIR): boolean {
  type AbilityIR = import('../ir.js').AbilityIR;
  if (a.conf !== 'understood') return false;
  const costOk = (c: CostIR | undefined): boolean => c === undefined || c.parts.every((p) => p.k !== 'unread');
  const nested = (abs: readonly AbilityIR[]): boolean => abs.every(isAutomatic);
  // A static ability a permanent is given, when it changes characteristics (CR 613.1), is applied
  // only if every part of it is one layers.ts applyGranted applies; given one that changes types,
  // colours or the abilities of others, the permanent says "check this". Rule changes are read as given.
  const given = (abs: readonly AbilityIR[]): boolean => nested(abs) && abs.every((x) => x.kind !== 'static' || x.mods.every(givenPartWorks));
  const stepsOk = (steps: readonly StepIR[]): boolean => fullyAutomatic(steps) && steps.every((s, i) => {
    // "If a permanent you control would be put into a graveyard this turn, exile it instead. Return it ...": "it" is what will be exiled, and nothing keeps that.
    if (s.op === 'replace' && s.rep.event === 'zoneChange' && s.what === undefined && JSON.stringify(steps.slice(i + 1)).includes('"t":"it"')) return false;
    if (s.op === 'grant') return given(s.abilities);
    if (s.op === 'become') return s.mods.every((m) => m.modify.k !== 'addAbilities' || given(m.modify.abilities));
    if (s.op === 'token') return nested(s.spec.abilities) && (s.also ?? []).every((a) => nested(a.spec.abilities));
    if (s.op === 'may') return stepsOk(s.body.steps) && stepsOk(s.ifYouDo?.steps ?? []) && stepsOk(s.whenYouDo?.steps ?? []) && stepsOk(s.ifYouDont?.steps ?? []);
    if (s.op === 'flip') return stepsOk(s.win?.steps ?? []) && stepsOk(s.lose?.steps ?? []);
    if (s.op === 'modal') return s.modes.every((m) => stepsOk(m.steps));
    if (s.op === 'pay' || s.op === 'if') return (s.op === 'if' ? s.cond.c !== 'manual' : costOk(s.cost)) && stepsOk(s.then?.steps ?? []) && stepsOk(s.otherwise?.steps ?? []);
    if (s.op === 'delayed' || s.op === 'eachDoes' || s.op === 'eachOne') return stepsOk(s.body.steps);
    if (s.op === 'addMana') return s.restriction?.k !== 'manual';
    if (s.op === 'combatRule') return !('cost' in s.rule) || payableByEngine({ ...s.rule.cost, ...(s.rule.cost.mana ? { mana: s.rule.cost.mana.filter((m) => m.kind !== 'x') } : {}) });   // (an X is settled as the effect begins: effects/combat.ts)
    if (s.op === 'replace') return replacementApplied(s.rep, undefined, true) && (s.rep.event === 'zoneChange' ? s.what !== undefined || (s.rep.match.what !== undefined && s.rep.match.what !== 'self') || s.rep.match.anywhere === 'yours' : s.rep.event === 'damage' || s.rep.event === 'token' || (s.rep.event === 'counters' && s.rep.apply.k === 'change') || (s.rep.event === 'enter' && (s.rep.apply.k === 'entersTapped' || s.rep.apply.k === 'moveInstead' || (s.rep.apply.k === 'entersWithCounters' && typeof s.rep.apply.n === 'number')) && s.rep.match.what !== 'self') || ((s.rep.event === 'draw' || s.rep.event === 'lose') && s.once === true));
    return true;
  });
  switch (a.kind) {
    case 'keyword': return !KEYWORDS_BY_HAND.includes(a.kw) && costOk(a.cost);
    case 'spell': return stepsOk(a.effect.steps);
    case 'activated': return costOk(a.cost) && a.cond?.c !== 'manual' && stepsOk(a.effect.steps);
    // "Whenever you cast a creature spell, it becomes ...": the spell and the permanent it becomes; the engine changes permanents only (effects/become.ts).
    case 'triggered': return a.ifCond?.c !== 'manual' && stepsOk(a.effect.steps) && !(a.when.ev === 'cast' && a.effect.steps[0]?.op === 'become' && a.effect.steps[0].what.t === 'it');
    case 'static':
      return a.cond?.c !== 'manual' && !totalsOnBattlefield(a.cond) && a.mods.every((m) => ('rule' in m
        ? m.rule.k !== 'manual' && !(m.rule.k === 'openingHand' && m.rule.later && !stepsOk(m.rule.later.effect.steps)) && !((m.rule.k === 'attackCost' || m.rule.k === 'blockCost') && !m.rule.perCounters && m.rule.x === undefined && !payableByEngine(m.rule.cost))
          // A cost to cast the card that was not read whole is paid by hand; so is a condition nobody read (castWays.ts).
          && !((m.rule.k === 'altCost' || m.rule.k === 'additionalCost') && !costOk(m.rule.cost)) && !(m.rule.k === 'additionalCost' && m.rule.or && !(costOk(m.rule.or) && costOk(m.rule.orToo))) && !(m.rule.k === 'altCost' && m.rule.cond?.c === 'manual')
        : m.modify.k !== 'addAbilities' || given(m.modify.abilities)));
    case 'replacement': return replacementApplied(a.rep, nested);
    case 'deckRule': return true;
    default: return false;
  }
}
