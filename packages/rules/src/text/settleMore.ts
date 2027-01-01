// The last word on filters and amounts that speak of another object (ir.ts ObjectFilter powerVs,
// notRef, inCombatWith, attached; Ref oneOf; Quantity minus): each is kept only where the engine
// can judge it, and what "it", "the difference" and "the sacrificed creature" mean is settled from
// the ability around them. Anything else goes back to the players: the ability unread, or the one
// instruction by hand. compile.ts calls settleMore as an ability is finished.
import type { ConditionIR, EffectIR, ObjectFilter, Quantity, Ref, StepIR, TriggerIR } from '../ir.js';
import { xOfItself } from './linkedX.js';
import { SAID_BEFORE, SAME_AIM } from '../ir.js';
import { effectText } from './explain.js';
import { counterMovesFit } from './settleCounterMoves.js';
import { DIFFERENCE, SACRIFICED, TAPPED, TAPPED_FOR_COST } from './grammar/quantity.js';

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);

/** "Historic spells": either of several things printed on the card, which any spell shows (CR 700.6). */
const printedEither = (f: unknown): boolean => isRec(f) && Array.isArray(f.anyOf) && f.anyOf.every((g) => isRec(g) && Object.keys(g).every((k) => ['types', 'supertypes', 'subtypes'].includes(k)));

/** "creatures other than target creature": the target inside the filter is one of the ability's targets (CR 115.1); it takes the next number. */
export function numberOthers(r: Ref, next: () => number): Ref {
  if (r.t === 'several') return { ...r, of: r.of.map((x): Ref => (x.t === 'target' ? { ...x, i: next() } : x)) };
  // "target player's graveyard": the player is the target, and takes its own number.
  if (r.t === 'each' && r.of?.t === 'target') return { ...r, of: { ...r.of, i: next() } };
  if (r.t === 'each' && r.by?.t === 'target') return { ...r, by: { ...r.by, i: next() } };
  if (r.t !== 'each' || r.filter.notRef?.t !== 'target') return r;
  return { ...r, filter: { ...r.filter, notRef: { ...r.filter.notRef, i: next() } } };
}

/** The filter fields that look at the game around the object, wherever they are under v. A step's counters ({kind, n: number}) are not a filter's. */
function moreFields(v: unknown, out: Set<string> = new Set()): Set<string> {
  if (Array.isArray(v)) { for (const x of v) moreFields(x, out); return out; }
  if (!isRec(v)) return out;
  for (const [k, x] of Object.entries(v)) {
    if (x === undefined) continue;
    if (k === 'trait' && isRec(x)) out.add(x.colorsAll || x.enchants || x.controllerYard !== undefined || x.colorOfLastSpell || x.adventure || x.transformed || x.nameless || x.monarchs || x.attackedLastTurn || x.attackingChosen || x.plusByYou || x.notYours || x.attackingHost || x.isHost || x.colorOfHost || (isRec(x.most) && x.most.stat === 'manaValue') ? 'traitSeen' : 'trait');
    if (k === 'powerVs' || k === 'notRef' || k === 'sharesTypeWith' || k === 'kinOf' || k === 'sharesNameWith' || k === 'inCombatWith' || k === 'attached' || k === 'attachedTo' || k === 'anyOf' || k === 'damaged' || k === 'wasDealtDamage' || k === 'colorCount' || k === 'manaValueX' || k === 'manaValueVs' || k === 'powerIs' || k === 'parity' || k === 'enteredThisTurn' || k === 'diedThisTurn' || k === 'manaValueAmong' || k === 'manaValueYard' || k === 'sameNameAsSource' || k === 'dealtDamageTo' || k === 'hasDealtDamage') out.add(k);
    else if (k === 'counters' && isRec(x) && typeof x.kind === 'string' && (x.n === undefined || Array.isArray(x.n))) out.add(k);
    moreFields(x, out);
  }
  return out;
}

/** "With mana value X or less", "with power X or less": a description only an announced X completes. */
const saysX = (v: unknown): boolean => moreFields(v).has('manaValueX') || /"powerIs":\{"cmp":"[<>=]+","n":\{"x":true\}/.test(JSON.stringify(v));

/** v without what an ability of its own does after {X} was paid for it. */
const afterPaidX = (v: unknown): unknown => JSON.parse(JSON.stringify(v, (_k, x: unknown) => (isRec(x) && x.op === 'pay' && isRec(x.cost) && ((x.cost.mana ?? []) as Rec[]).some((m) => m.kind === 'x') && x.x === undefined && isRec(x.then)
  ? { ...x, then: { steps: (x.then.steps as Rec[]).map((s) => (s.op === 'may' && s.must === true && isRec(s.body) && (s.body.steps as unknown[]).length === 0 && s.whenYouDo ? { ...s, whenYouDo: null } : s)) } } : x)));

/** v without the abilities it hands out: those are read, and judged, by themselves. */
const unquoted = (v: unknown): unknown => JSON.parse(JSON.stringify(v, (k, x: unknown) => (k === 'abilities' ? undefined : x)));

/** What a static ability gives, without the triggered abilities in it, which were judged as they were read: "it" there is of their own event. */
const judgedAlone = (v: unknown): unknown => JSON.parse(JSON.stringify(v, (k, x: unknown) => (k === 'abilities' && Array.isArray(x) ? x.filter((a) => !(isRec(a) && a.kind === 'triggered')) : x)));

/** The references the comparing fields name, wherever they are under v. */
function comparedWith(v: unknown, out: Ref[] = []): Ref[] {
  if (Array.isArray(v)) { for (const x of v) comparedWith(x, out); return out; }
  if (!isRec(v)) return out;
  for (const [k, x] of Object.entries(v)) {
    if (k === 'powerVs' && isRec(x)) out.push(x.of as Ref);
    else if ((k === 'notRef' || k === 'sharesTypeWith' || k === 'sharesNameWith' || k === 'inCombatWith') && isRec(x)) out.push(x as Ref);
    comparedWith(x, out);
  }
  return out;
}

/** v with every "it" a comparing field names read as the source ("with greater power than its own" on "whenever ~ blocks a creature"). */
function itIsSelf<T>(v: T): T {
  if (Array.isArray(v)) return v.map(itIsSelf) as T;
  if (!isRec(v)) return v;
  const self = (x: unknown): unknown => (isRec(x) && x.t === 'it' ? { t: 'self' } : x);
  return Object.fromEntries(Object.entries(v).map(([k, x]) => {
    if (k === 'powerVs' && isRec(x)) return [k, { ...x, of: self(x.of) }];
    if (k === 'notRef' || k === 'inCombatWith') return [k, self(x)];
    return [k, itIsSelf(x)];
  })) as T;
}

/** itIsSelf for the first instruction after a death: only up to where a choice speaks of something else, which "it" is from then on. */
function firstIsSelf(s: StepIR): StepIR {
  return s.op === 'may' && /"t":"(?:target|each|choose)"/.test(JSON.stringify(s.body)) ? { ...s, body: itIsSelf(s.body) } : itIsSelf(s);
}

/** Whether a comparison under v is of two different stats with "its": the described object's own other stat (CR 208). */
function ownStat(v: unknown): boolean {
  if (Array.isArray(v)) return v.some(ownStat);
  if (!isRec(v)) return false;
  return Object.entries(v).some(([k, x]) => (k === 'powerVs' && isRec(x) && isRec(x.of) && x.of.t === 'it' && x.ofStat !== undefined) || ownStat(x));
}

/**
 * Whether a description under v asks a card outside the battlefield for what only a permanent has
 * (CR 122.1, 120.3): "exile target creature card from a graveyard with a memory counter on it"
 * puts the counter on the card, it does not look for one. A card in exile can have them (CR 122.1).
 */
function offBattlefield(v: unknown): boolean {
  if (Array.isArray(v)) return v.some(offBattlefield);
  if (!isRec(v)) return false;
  if (typeof v.zone === 'string' && v.zone !== 'battlefield' && ((v.counters !== undefined && v.zone !== 'exile') || v.damaged !== undefined || v.attached !== undefined || v.inCombatWith !== undefined)) return true;
  return Object.values(v).some(offBattlefield);
}

/** v with "it" in the description of a target read as the source: the targets of an activated ability are chosen before anything else is "it" (CR 602.2b). */
function itIsSelfInTargets<T>(v: T): T {
  if (Array.isArray(v)) return v.map(itIsSelfInTargets) as T;
  if (!isRec(v)) return v;
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === 'req' ? itIsSelf(x) : itIsSelfInTargets(x)])) as T;
}

/** v with "another target ... card from a graveyard" read as another than what the event was about (CR 115.3 has no word on it: the card's "another" follows what it named last). */
function notTheDead(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(notTheDead);
  if (!isRec(v)) return v;
  const f = v.filter;
  if (v.what === 'object' && typeof v.text === 'string' && isRec(f) && f.other === true && f.zone === 'graveyard' && f.notRef === undefined) return { ...v, filter: { ...f, notRef: { t: 'it' } } };
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, notTheDead(x)]));
}

/** What a trigger or a condition can look at besides the object (triggers.ts moreEnv): the source and what it is attached to. */
const seenFromSource = (v: unknown): boolean => comparedWith(v).every((r) => r.t === 'self' || r.t === 'enchanted' || r.t === 'equipped');
const only = (v: unknown, ...allowed: string[]): boolean => [...moreFields(v)].every((k) => allowed.includes(k));

/**
 * "Whenever you cast a spell with mana value less than ~'s power", "... greater than the number of experience counters
 * you have": amounts the trigger can work out as the spell is cast (triggers.ts quantity), of the source or of you.
 */
const countsFromSource = (w: TriggerIR): boolean => {
  const n = w.ev === 'cast' && !w.or ? w.filter?.manaValueVs?.n : undefined;
  return typeof n === 'object' && !moreFields([w.filter?.not, w.filter?.anyOf]).has('manaValueVs') && (('countersOn' in n && n.countersOn.t === 'self') || ('stat' in n && n.of.t === 'self') || ('playerCounters' in n && n.of === 'you') || ('cards' in n && n.of === 'you' && n.cards === 'hand'));
};

/** Events of one or more cards that move together, which effects/pick.ts finds again. */
const KEEPS_TOGETHER: readonly string[] = ['enters', 'mills', 'discards', 'leavesGraveyard', 'putIntoGraveyard'];
/** Trigger events that say which player "that player" is (triggers.ts binds it), as compile.ts has them. */
const NAMES_A_PLAYER: readonly string[] = ['cast', 'draws', 'gainsLife', 'step', 'mills', 'putIntoGraveyard'];
export const namesPlayer = (w: TriggerIR | undefined): boolean =>
  w !== undefined && (NAMES_A_PLAYER.includes(w.ev) || (w.ev === 'dealsDamage' && !w.victim && w.whose !== undefined));

/** The parts of an instruction that are groups of instructions of their own. */
const NESTED = ['body', 'ifYouDo', 'whenYouDo', 'ifYouDont', 'then', 'otherwise', 'win', 'lose'] as const;

/** Events about one card or permanent, which "it" and "that spell" then are. */
const ABOUT_AN_OBJECT: readonly string[] = ['cast', 'enters', 'dies', 'leaves', 'attacks', 'blocks', 'becomesBlocked', 'exiled', 'discards', 'putIntoGraveyard', 'playsLand', 'sacrificed', 'becomesTarget', 'tapped', 'dealsDamage', 'dealtDamage'];

interface Around {
  /** An instruction came before this one, so there may be something it speaks of. */
  named?: boolean;
  /** The instruction before put the cards a search found into a hand: "one of them" is one of those. */
  found?: boolean;
  when?: TriggerIR;
  /** Exactly one permanent is sacrificed to pay for the ability, or was by the instruction this one hangs on. */
  sacrificed: boolean;
  /** Exactly one other permanent is tapped to pay for the ability: "the tapped creature", "the creature tapped this way" (CR 608.2h). */
  tapCost?: boolean;
  /** One of the ability's trigger events is its subject leaving the battlefield. */
  gone?: boolean;
  /** The two numbers the "if" this instruction hangs on compared. */
  compared?: Quantity | null;
  /** The instruction before made several objects "it" (it spoke of each of a kind). */
  eachIt?: boolean;
}

const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
const byHand = (s: StepIR): StepIR => ({ op: 'manual', text: cap(effectText({ steps: [s] })) });

/** One sacrifice of one permanent by the controller ("sacrifice an artifact"). */
function oneSacrifice(e: EffectIR | undefined): boolean {
  // "Sacrifice one of them": chosen, then sacrificed.
  if (e?.steps.length === 2 && e.steps[0]?.op === 'chooses' && e.steps[0].n === 1 && e.steps[1]?.op === 'sacrifice' && e.steps[1].what.t === 'it') return true;
  const s = e?.steps.length === 1 ? e.steps[0] : undefined;
  return s !== undefined && s.op === 'playerSacrifices' && s.who === 'you' && s.n === 1 && !s.all;
}

/** "If that player has more cards in hand than you, draw cards equal to the difference": between the two (CR 107.1b). Of one player only: "an opponent" could be several. */
function comparedIn(cond: ConditionIR): Quantity | null {
  const of = cond.c === 'forPlayer' && cond.who === 'thatPlayer' ? cond.cond : cond;
  return of.c === 'compare' && of.cmp !== '=' && of.cmp !== '!=' ? { minus: [of.a, of.b], abs: true } : null;
}

/** "the difference" after "blocked by a creature with toughness less than its power": the greater number less the smaller (CR 107.1b). */
function differenceOf(when: TriggerIR | undefined): Quantity | null {
  const vs = when?.opposing?.powerVs;
  if (!vs || vs.of.t !== 'self' || (vs.cmp !== '<' && vs.cmp !== '>')) return null;
  const stat = vs.stat ?? 'power';
  // "It" is the creature on the other side (triggers.ts binds it when the trigger has opposing).
  const theirs: Quantity = { stat, of: { t: 'it' } };
  const mine: Quantity = { stat: vs.ofStat ?? stat, of: { t: 'self' } };
  return vs.cmp === '<' ? { minus: [mine, theirs] } : { minus: [theirs, mine] };
}

function replaceDifference<T>(v: T, q: Quantity): T {
  if (Array.isArray(v)) return v.map((x) => replaceDifference(x, q)) as T;
  if (!isRec(v)) return v;
  if (v.bound === DIFFERENCE) return q as T;
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, replaceDifference(x, q)])) as T;
}

function settleSteps(steps: readonly StepIR[], around: Around): StepIR[] {
  return steps.map((step, index): StepIR => {
    const rec = step as unknown as Rec;
    const before = steps[index - 1];
    // Nothing but the shuffle has come since the search: "them" is still what it found.
    const since = steps.slice(0, index).filter((s) => s.op !== 'shuffle').pop();
    around = { ...around, eachIt: before !== undefined && before.op === 'grant' && before.what.t === 'each',
      ...(since !== undefined ? { found: since.op === 'search' && since.to === 'hand' } : {}) };
    // The instruction itself, without the groups of instructions it carries: those are settled one by one.
    const own = JSON.stringify(Object.fromEntries(Object.entries(rec).filter(([k]) => !(NESTED as readonly string[]).includes(k) && k !== 'modes')));
    let out: StepIR = step;
    if (own.includes('"eachOtherOpponent"') && !namesPlayer(around.when)) return byHand(step);
    // "The player or planeswalker it's attacking": of one creature that attacks.
    if (own.includes('"t":"bound","name":"attacked"') && (around.when?.ev !== 'attacks' || around.when.oneOrMore || around.when.or)) return byHand(step);
    // "That source's controller" is known of an event of damage only (CR 608.2h).
    if (own.includes('"controllerOfSource"') && around.when !== undefined && around.when.ev !== 'dealsDamage' && around.when.ev !== 'dealtDamage') return byHand(step);
    // "One of them" is one of the cards of the event (effects/pick.ts finds them): only an event of cards that move keeps them together.
    // Or one of the cards a search just put into a hand. One of a described group ("populate") needs no such thing.
    // Or one of the targets the instruction just before tapped or untapped.
    const several = before !== undefined && (before.op === 'tap' || before.op === 'untap') && before.what.t === 'target' && before.what.req.max > 1;
    if (own.includes('"t":"oneOf","of":{"t":"it"') && !around.found && !several && !(around.when !== undefined && KEEPS_TOGETHER.includes(around.when.ev) && around.when.oneOrMore && !around.when.or)) return byHand(step);
    // "Creatures you control attacking that player": the one player the event says was attacked ("you attack a player" triggers once for each, CR 603.2c).
    if (own.includes('"attackingThat"') && !(around.when?.ev === 'attacks' && around.when.defender && !(around.when.oneOrMore && (around.when.more?.players || around.when.defender === 'you' || around.when.defender === 'youOrYours')) && !around.when.or)) return byHand(step);
    // (What an emblem or a token can do for itself was settled with its own cost.)
    if (!around.sacrificed && own.includes('"name":"' + SACRIFICED + '"') && JSON.stringify(rec, (k, v: unknown) => ((NESTED as readonly string[]).includes(k) || k === 'modes' || k === 'abilities' ? undefined : v)).includes('"name":"' + SACRIFICED + '"')) return byHand(step);
    // "Tap target creature. ..., where X is the tapped creature's power": what the instruction before tapped.
    if (own.includes('"name":"' + TAPPED + '"')) {
      if (around.tapCost && !steps.slice(0, index).some((s) => s.op === 'tap')) out = JSON.parse(JSON.stringify(out).split('"name":"' + TAPPED + '"').join('"name":"' + TAPPED_FOR_COST + '"')) as StepIR;
      else if (before?.op !== 'tap' || before.orUntap || before.what.t !== 'target' || before.what.req.max !== 1) return byHand(step);
      else out = JSON.parse(JSON.stringify(out).split('{"t":"bound","name":"' + TAPPED + '"}').join('{"t":"it"}')) as StepIR;
    }
    if (own.includes('"bound":"' + DIFFERENCE + '"')) {
      const q = around.compared ?? differenceOf(around.when);
      if (q === null) return byHand(step);
      out = replaceDifference(out, q);
    }
    // A permanent that has left the battlefield is in combat with nothing (CR 506.4): what it "was blocking" is not known any more.
    // Of the source itself the turn's log keeps what it fought in this combat (turnFacts.ts foughtTheGone); of anything else nothing does.
    if (around.gone && own.includes('"inCombatWith"') && !own.includes('"inCombatWith":{"t":"self"}')) return byHand(step);
    // "with power greater than its toughness": its own, which no field says.
    if (ownStat(JSON.parse(own))) return byHand(step);
    if (offBattlefield(JSON.parse(own))) return byHand(step);
    // "With the same name as that card": somebody has to have named one, the event or an instruction before.
    if (index === 0 && !around.named && own.includes('"sharesNameWith":{"t":"it"}') && !(around.when !== undefined && ABOUT_AN_OBJECT.includes(around.when.ev))) return byHand(step);
    if (index > 0) around = { ...around, named: true };
    // "Each creature ... gets +X/+X, where X is that creature's power": a different number for each.
    if ((step.op === 'pump' || step.op === 'counters') && around.eachIt && own.includes('"stat"') && /"of":\{"t":"it"[,}]/.test(own)) return byHand(step);
    const next = { ...(out as unknown as Rec) };
    for (const k of NESTED) {
      const e = next[k];
      if (!isRec(e) || !Array.isArray(e.steps)) continue;
      const after = k === 'ifYouDo' && step.op === 'may' && oneSacrifice(step.body);
      // A delayed trigger has an event of its own (CR 603.7).
      next[k] = { ...e, steps: settleSteps(e.steps as StepIR[], step.op === 'delayed' ? { sacrificed: false, ...(step.when.of === undefined ? { when: step.when } : {}) } : k === 'whenYouDo' ? { sacrificed: step.op === 'may' && oneSacrifice(step.body), ...(step.op === 'may' && step.must && step.body.steps.length === 1 && step.body.steps[0]?.op === 'dig' ? { found: true } : {}) } : { ...around, sacrificed: around.sacrificed || after, ...(k === 'then' && step.op === 'if' ? { compared: comparedIn(step.cond) } : {}) }) };
    }
    if (Array.isArray(next.modes)) next.modes = (next.modes as EffectIR[]).map((m) => ({ ...m, steps: settleSteps(m.steps, around) }));
    return next as unknown as StepIR;
  });
}

/** Rule changes rules.ts judges with the whole battlefield at hand, so what is attached can be asked. */
/** Rules whose descriptions may compare power with an amount of the board or your hand (rules.ts onBoard): "creatures with power greater than the number of cards in your hand can't attack". */
/** The rules whose subject may be compared with the source, which is on the battlefield with it (rules.ts affects). */
const OF_SOURCE: readonly string[] = ['cantAttack', 'cantBlock', 'cantBeBlocked', 'mustAttack'];
const BY_POWER: readonly string[] = ['cantAttack', 'cantBlock', 'cantBeBlocked', 'cantBeBlockedBy'];
const powersOnBoard = (rule: Rec): boolean => [rule.affected && (rule.affected as Rec).filter, rule.by].every((f) => {
  const n = isRec(f) && isRec(f.powerIs) ? f.powerIs.n : undefined;
  return n === undefined || typeof n === 'number' || (isRec(n) && (n.cards === 'hand' && n.of === 'you' || (isRec(n.count) && (n.count.zone ?? 'battlefield') === 'battlefield' && n.distinct === undefined && moreFields(n.count).size === 0)));
});
const AFFECTED_BY_BOARD: readonly string[] = ['cantAttack', 'cantBlock', 'cantBeBlocked', 'cantBeBlockedBy', 'mustAttack', 'doesntUntap', 'ignoresDefender', 'attacksAsHasty', 'cantActivate', 'crewBonus', 'winOnEmptyDraw', 'drawInOthers', 'attackLimit', 'combatLimit', 'damageByToughness', 'keepsDamage'];
/** "It connives" of an ability whose event was not about a permanent of its controller's: who draws and discards is then not "you" (CR 701.50a). */
const connivesIt = (v: unknown): boolean => /"op":"acted","what":\{"t":"bound","name":"it"\},"act":"connives"/.test(JSON.stringify(v, (k, x: unknown) => (k === 'abilities' || (isRec(x) && x.op === 'eachOne') ? undefined : x)));
/** The size of the source, or of what it is attached to. */
const OWN_SIZE = /\{"stat":"(?:power|toughness)","of":\{"t":"(?:self|equipped|enchanted)"\}\}/;
/** A mana value compared with a number of things on the battlefield, or of counters on ~: castWays.ts counts those as it asks. */
const comparedOnBoard = (f: unknown): boolean => {
  const n = isRec(f) && isRec(f.manaValueVs) ? f.manaValueVs.n : undefined;
  return isRec(n) && (isRec(n.count) ? Object.keys(n).length === 1 : isRec(n.countersOn) && n.countersOn.t === 'self') && !/"t":"(?!self)|"bound"|"zone"/.test(JSON.stringify(n));
};
const WORDS = /topCard|"name":"attacked"|"controllerOfSource"|commonColor|"quality":|"a":\{"stat":"(?:power|toughness)"|"act":"connives"|"k":"(?:inCombat|attackedOrBlocked|wasHurt|hitCreature)"|"by":\{"t":"it"\}|"damageOn"|"(?:manaValueX|manaValueVs|powerIs|parity|manaValueAmong|manaValueYard|enteredThisTurn|diedThisTurn|dealtDamageTo|hasDealtDamage|powerVs|sameNameAsSource|notRef|sharesNameWith|kinOf|inCombatWith|attached|attachedTo|anyOf|damaged|wasDealtDamage|colorCount|counters|trait)"|"attackingThat"|"t":"oneOf"|"eachOtherOpponent"|"attackingOpponent"|"bound":"difference"|"name":"(?:sacrificed|tapped)"|"op":"grant"/;

/**
 * The ability with those fields settled; null when it has one the engine could not judge where it
 * stands, and the whole ability is then left unread.
 */
/** "Each opponent sacrifices a creature. ... the sacrificed creature": theirs, which no field names yet, so it is not the one paid. */
const otherSacrifices = /\b(?:each|target|that) (?:other )?(?:opponent|player)s? sacrifices?\b/i;

/**
 * "~ deals X damage to each creature and each player", "that creature gets +X/+X and you lose X life, where X is that card's
 * mana value": one X, worked out before either happens (CR 608.2c, 608.2h). After the first instruction "it" is what that was about.
 */
function putRight(value: unknown): unknown {
  if (typeof value !== 'object' || value === null) return value;
  if (Array.isArray(value)) return value.map(putRight);
  const rec = Object.fromEntries(Object.entries(value).map(([k, v]) => [k, putRight(v)]));
  if (!Array.isArray(rec.steps)) return rec;
  const steps = rec.steps as Record<string, unknown>[];
  for (let i = 0; i + 1 < steps.length; i++) {
    const [a, b] = [steps[i], steps[i + 1]] as [Record<string, unknown>, Record<string, unknown>];
    const about = (a.what ?? a.to) as Ref | undefined;
    const n = JSON.stringify(a.op === 'pump' ? a.p : a.n);
    // "Exile it if it's an instant or sorcery card. You may cast that card ...": the card exiled, so of no other (CR 608.2c).
    const then = a.op === 'if' && a.otherwise === undefined ? (a.then as { steps: Record<string, unknown>[] }).steps : [];
    if (b.op === 'mayCast' && (b.what as Ref).t === 'it' && then.length === 1 && then[0]?.op === 'exile' && (then[0].what as Ref).t === 'it') {
      return { ...rec, steps: [...steps.slice(0, i), { ...a, then: { steps: [...then, ...steps.slice(i + 1)] } }] };
    }
    // "Gain control of target permanent an opponent controls. That opponent draws ...": the one who had it, asked before it changes hands.
    if (a.op === 'control' && a.who === undefined && about?.t === 'target' && about.req.filter?.controller === 'opponent' && b.who === 'controllerOfIt') {
      const both = { op: 'eachDoes', who: 'controllerOfIt', body: { steps: [{ ...a, what: { t: 'it' } }, { ...b, who: 'thatPlayer' }] } };
      return { ...rec, steps: [...steps.slice(0, i), { op: 'aim', what: about }, both, ...steps.slice(i + 2)] };
    }
    if ((a.op !== 'pump' && a.op !== 'damage') || a.from !== undefined || b.from !== undefined || about === undefined || about.t === 'it' || about.t === 'player') continue;
    if (/^\{"stat":"\w+","of":\{"t":"it"[^{}]*\}\}$/.test(n ?? '') && JSON.stringify(b.n) === n) steps[i + 1] = { ...b, n: { ...(b.n as object), again: true } };
  }
  return rec;
}

export function settleMore<T extends { kind: string }>(told: T, text = ''): T | null {
  const body = 'effect' in told ? { ...told, effect: putRight(told.effect) } : told;
  const settled = settleFields(body, text);
  if (settled === null || settled.kind !== 'triggered') return settled;
  // "Whenever a creature you control dies, return another target card from your graveyard": other than that creature.
  // "When ~ dies": other than the card ~ became, which is a new object (CR 400.7) and not ~ itself.
  const { when, effect } = settled as unknown as { when: TriggerIR; effect: EffectIR };
  const died = [when, ...(when.or ?? [])].every((w) => w.ev === 'dies' && !w.oneOrMore);
  return died && JSON.stringify(effect).includes('"other":true') ? { ...settled, effect: notTheDead(effect) } as unknown as T : settled;
}

/** "Destroy all Equipment attached to that creature": only after instructions that are all about the one creature an effect targets. */
function attachedToThat(body: { kind: string; effect?: EffectIR }): boolean {
  const steps = body.effect?.steps ?? [];
  const at = steps.findIndex((s) => JSON.stringify(s).includes('"attachedTo":"that"'));
  if (body.kind === 'static' || at < 1 || JSON.stringify({ ...body, effect: null }).includes('"attachedTo":"that"')) return false;
  const before = JSON.stringify(steps.slice(0, at));
  if (/"t":"(?:each|choose|several|oneOf|bound|linked|result|aside|top)"/.test(before) || (before.match(/"t":"target"/g) ?? []).length !== 1) return false;
  const aimed = steps.slice(0, at).flatMap((s) => Object.values(s) as unknown[]).find((v): v is Extract<Ref, { t: 'target' }> => isRec(v) && v.t === 'target');
  // "Exile target creature and all Auras attached to it": of that target and nothing else, however many there are (grammar/tailSpells.ts).
  const here = steps[at] as { what?: Ref } | undefined;
  if (aimed?.req.what === 'object' && at === 1 && steps[0]?.op === 'aim' && here?.what?.t === 'several' && here.what.of.length === 2 && here.what.of[0]?.t === 'target' && (here.what.of[0].i === SAME_AIM || here.what.of[0].i === aimed.i)) return true;
  // The instruction itself aims at nothing: what a target must be is judged before anything is "that creature".
  return aimed !== undefined && aimed.req.what === 'object' && aimed.req.max === 1 && !JSON.stringify(steps[at]).includes('"t":"target"');
}

/** "with toughness greater than its power", of whatever is described: its own other number (ir.ts Trait own, CR 208). "Than his power" is the card's. */
function ownNumbers<T>(v: T): T {
  if (Array.isArray(v)) return v.map(ownNumbers) as T;
  if (!isRec(v)) return v;
  const vs = v.powerVs as NonNullable<ObjectFilter['powerVs']> | undefined;
  if (isRec(vs) && vs.of.t === 'it' && vs.ofStat !== undefined && v.trait === undefined) {
    const { powerVs: _vs, ...rest } = v;
    return ownNumbers({ ...rest, trait: { own: { stat: vs.stat ?? 'power', cmp: vs.cmp, than: vs.ofStat } } }) as unknown as T;
  }
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, ownNumbers(x)])) as T;
}

/** What a fact of the turn, or the damage dealt to "it", is about, where "it" can only be the source. amounts: only the damage. */
const factsOfSelf = <T>(v: T, amounts = false): T => (v === undefined ? v : JSON.parse(JSON.stringify(v).split('"damageOn":{"t":"it"}').join('"damageOn":{"t":"self"}')
  .replace(/"k":"(dealtDamage|attackedOrBlocked|wasHurt)","(by|what)":\{"t":"it"\}/g, (all, k: string, as: string) => (amounts ? all : '"k":"' + k + '","' + as + '":{"t":"self"}'))) as T);

function settleFields<T extends { kind: string }>(read: T, text: string): T | null {
  const body = JSON.stringify(read).includes('"ofStat"') && !/\bthan (?:his|her) (?:power|toughness)\b/i.test(text) ? ownNumbers(read) : read;
  if (!counterMovesFit(body)) return null;
  if (!WORDS.test(JSON.stringify(body))) return body;
  // "for each Aura attached to it": the source, where the sentence is about nothing else.
  if (JSON.stringify(body).includes('"attachedTo":"it"')) {
    const mods = body.kind === 'static' ? (body as unknown as { mods: { affected?: Ref; rule?: unknown }[] }).mods : [];
    const own = body.kind === 'static' ? mods.every((m) => m.affected?.t === 'self')
      : body.kind === 'triggered' && (body as unknown as { when: TriggerIR }).when.filter?.nameIsSelf === true && (body as unknown as { effect: EffectIR }).effect.steps.length === 1
        // ("... on target creature for each Aura attached to it": the target's, which nothing here says. "Destroy target
        // Equipment attached to it" names nothing else.)
        && !/"t":"(?:target|each|choose|several|oneOf)"/.test(JSON.stringify((body as unknown as { effect: EffectIR }).effect, (_k, v: unknown) => (isRec(v) && typeof v.t === 'string' && JSON.stringify(v).includes('"attachedTo":"it"') ? undefined : v)));
    // "Equipped creature gets +1/+0 for each Equipment attached to it": what the source is attached to itself.
    const host = body.kind === 'static' && mods.length > 0 && mods.every((m) => (m.affected?.t === 'equipped' || m.affected?.t === 'enchanted') || !JSON.stringify(m).includes('"attachedTo":"it"'));
    if (host) return settleMore(JSON.parse(JSON.stringify(body).split('"attachedTo":"it"').join('"attachedTo":"host"')) as T, text);
    return own ? settleMore(JSON.parse(JSON.stringify(body).split('"attachedTo":"it"').join('"attachedTo":"self"')) as T, text) : null;
  }
  if (JSON.stringify(body).includes('"attachedTo":"that"') && !attachedToThat(body as unknown as { kind: string; effect?: EffectIR })) return null;
  const b = body as unknown as Rec;
  // "Return another permanent card from your graveyard": than the ones a spell just had sacrificed; elsewhere "another" is than something else.
  if (JSON.stringify(body).includes('"notRef":{"t":"result","of":"sacrificed"}') && !((body.kind === 'spell' || body.kind === 'triggered') && JSON.stringify(body).includes('"op":"playerSacrifices"'))) return null;
  // A static ability that asks its own power would have to know it before it is worked out (CR 613.4).
  // (One that only makes a rule is asked once everything is worked out: rules.ts readBoard, CR 613.11.)
  if (body.kind === 'static' && !((b.mods ?? []) as Rec[]).every((m) => isRec(m.rule)) && OWN_SIZE.test(JSON.stringify(b.cond ?? null))) return null;
  // (Worked out for each permanent in the layers: only of what a static ability gives.)
  if (JSON.stringify(body).includes('"quality":{"k"') && !(body.kind === 'static' && ((b.mods ?? []) as Rec[]).every((m) => isRec(m.modify) && !JSON.stringify(m.modify).includes('"kind":"static"')))) return null;
  if (body.kind !== 'static' && JSON.stringify(body).includes('"c":"commonColor"')) return null;
  // The top card of a library: only a static ability asks what it is, and "that card" is the one its condition named (CR 401.6).
  if (JSON.stringify(body).includes(body.kind === 'static' ? '"of":"topCard"' : '"c":"topCard"') && !(body.kind === 'static' && (b.cond as ConditionIR | undefined)?.c === 'topCard' && (b.cond as { zone?: string }).zone === 'library')) return null;
  // "Each other opponent" needs an event that names a player: only an instruction can have one.
  if (body.kind !== 'triggered' && body.kind !== 'activated' && body.kind !== 'spell' && JSON.stringify(body).includes('"eachOtherOpponent"')) return null;
  // "Each opponent attacking that player" needs the attack on the player the Aura enchants: only there is the one attacking known to attack them.
  if (JSON.stringify(body).includes('"attackingOpponent"') && !(body.kind === 'triggered' && (b.when as TriggerIR).ev === 'attacks' && (b.when as TriggerIR).defender === 'enchanted' && !(b.when as TriggerIR).or)) return null;
  // "Target Villain you control gains menace. It connives.": of an event without an object "it" is that target, which is yours (CR 701.50a).
  if (connivesIt(body) && body.kind === 'triggered' && (b.when as TriggerIR).ev === 'step') {
    const eff = (b.effect as EffectIR).steps;
    const named = eff.filter((s) => JSON.stringify(s).includes('"t":"target"'));
    const w = named.length === 1 && 'what' in (named[0] as StepIR) ? (named[0] as unknown as { what: Ref }).what : undefined;
    if (w?.t === 'target' && w.req.max === 1 && w.req.filter?.controller === 'you' && eff[0] === named[0]) {
      return settleMore(JSON.parse(JSON.stringify(body).split('{"t":"bound","name":"it"}').join(JSON.stringify({ ...w, i: SAID_BEFORE }))) as T, text);
    }
  }
  if (connivesIt(body) && !(body.kind === 'triggered' && [b.when as TriggerIR, ...((b.when as TriggerIR).or ?? [])].every((w) => !w.oneOrMore && (w.opposing ? w.opposing.controller === 'you' : w.filter?.controller === 'you' || w.filter?.nameIsSelf === true)))) return null;
  switch (body.kind) {
    case 'static': {
      for (const mod of (b.mods ?? []) as Rec[]) {
        if (isRec(mod.rule)) {
          // rules.ts and mana.ts judge these without the library or anything to compare with.
          const k = mod.rule.k;
          // What the spell targets is on the battlefield, judged like the subject of an event (playerRules.ts spellCostChanges).
          // (That a card has an Adventure is printed on it, traits.ts.)
          const { targets, ...rest } = k === 'costChange' && isRec(mod.rule.spells) && JSON.stringify(mod.rule.spells.trait) === '{"adventure":true}' ? { ...mod.rule, spells: { ...mod.rule.spells, trait: undefined } } : mod.rule;
          if (k === 'costChange' && targets !== undefined && !only(targets, 'colorCount', 'counters', 'damaged', 'wasDealtDamage', 'enteredThisTurn', 'anyOf', 'attached', ...(JSON.stringify(targets).includes('"controllerYard"') ? ['traitSeen'] : []))) return null;
          // What a reduction counts is counted on the battlefield with the full matcher (playerRules.ts counted).
          if (k === 'costChange' && rest.per !== undefined) { if (!only({ per: rest.per }, 'colorCount', 'anyOf', 'counters', 'attached', ...(/"trait":(?!\{"adventure":true\})/.test(JSON.stringify(rest.per)) ? [] : ['traitSeen'])) || !only({ ...rest, per: undefined }, 'colorCount')) return null; continue; }
          // So many more blocks for each of what is attached or lies there: counted with the full matcher as blocks are chosen (rules.ts blockLimit).
          if (k === 'extraBlocks' && only({ per: rest.per }, 'colorCount', 'anyOf', 'counters', 'attachedTo') && only({ affected: rest.affected })) continue;
          // The other creatures of a declaration are judged with the full matcher, beside the source (combat.ts loneAttacker).
          if ((k === 'cantAttackUnless' || k === 'cantBlockUnless') && only(mod, 'counters', 'colorCount', 'anyOf', 'powerVs') && comparedWith(mod).every((r) => r.t === 'self')) continue;
          // What is given up is chosen on the battlefield, and the turn's log knows it (costs.ts).
          if ((k === 'additionalCost' || k === 'altCost') && only(mod, 'counters', 'damaged', 'colorCount', 'anyOf', 'traitSeen', 'hasDealtDamage', 'enteredThisTurn', ...(/"manaValueX":"="/.test(JSON.stringify(mod.rule)) ? ['manaValueX'] : []))) continue;
          // The spell is judged with what there is to compare it with (castWays.ts fits).
          if (k === 'altCostOf' && comparedOnBoard((mod.rule as Rec).spells)) { if (!only(mod, 'manaValueVs', 'colorCount')) return null; continue; }
          // "Creatures with power equal to or greater than the enchanted creature's toughness": known as blocks are chosen (filterMore.ts).
          if (k === 'cantBlockThose' && comparedWith(mod.rule).every((r) => r.t === 'enchanted') && only(mod, 'powerVs')) continue;
          if (k === 'costChange' || k === 'castFrom' ? !only(rest, 'colorCount', ...(/"trait":(?!\{"own":)/.test(JSON.stringify(rest)) ? [] : ['trait']), ...(k === 'castFrom' && comparedOnBoard(rest.cards) ? ['manaValueVs'] : []), ...(printedEither(rest.spells) || (k === 'castFrom' && printedEither(rest.cards)) ? ['anyOf'] : [])) : !only(mod, 'counters', 'damaged', 'colorCount', 'anyOf', 'traitSeen', ...(AFFECTED_BY_BOARD.includes(String(k)) ? ['attached', 'trait'] : []), ...(BY_POWER.includes(String(k)) && powersOnBoard(mod.rule) ? ['powerIs'] : []), ...(OF_SOURCE.includes(String(k)) && comparedWith(mod.rule).every((r) => r.t === 'self') ? ['powerVs', 'sameNameAsSource'] : []))) return null;
        } else if ((mod.fits !== undefined && !only({ filter: mod.fits }, 'attached', 'counters', 'colorCount', 'anyOf')) || !only({ affected: mod.affected }, ...(/"attachedTo":"your(?:Creature|Permanent)"/.test(JSON.stringify(mod.affected)) ? ['attachedTo'] : []), 'attached', 'enteredThisTurn', 'counters', 'damaged', 'colorCount', 'anyOf', 'traitSeen', ...(/"trait":(?!\{"notYours":true\})/.test(String(mod.layer).startsWith('7') ? JSON.stringify(mod.affected).replace('"trait":{"makesMana":true}', '') : JSON.stringify(mod.affected)) ? [] : ['trait']), ...(comparedWith(mod.affected).every((r) => r.t === 'self') ? ['inCombatWith'] : []), 'attackingFoe') || !only({ modify: judgedAlone(mod.modify) }, 'attached', 'attachedTo', 'counters', 'damaged', 'colorCount', 'anyOf', 'traitSeen', ...((mod.modify as Rec).k === 'addActivatedOf' ? ['sameNameAsSource'] : []))) return null;
      }
      // "Two or more Equipment are attached to it", "it's blocking or blocked by a Goblin": counted by statics.ts, as attachments and combat stand.
      const near = /"attachedTo":"(?:self|host)"/.test(JSON.stringify(b.cond) ?? '') ? ['attachedTo'] : /"inCombatWith":\{"t":"(?:self|equipped)"\}/.test(JSON.stringify(b.cond) ?? '') ? ['inCombatWith'] : [];
      return only({ cond: b.cond }, 'attached', 'counters', 'damaged', 'colorCount', 'anyOf', 'enteredThisTurn', 'traitSeen', ...near) ? body : null;
    }
    case 'triggered': {
      const first = b.when as TriggerIR;
      const mineOnly = [first, ...(first.or ?? [])].every((w) => w.filter?.nameIsSelf === true);
      // "When ~ dies, if 4 or more damage was dealt to it", "if it dealt combat damage to a player": the source, with nothing else it could be.
      const cond = mineOnly ? factsOfSelf(b.ifCond as ConditionIR | undefined) : b.ifCond as ConditionIR | undefined;
      if (!mineOnly && /"(?:damageOn|by)":\{"t":"it"\}|"k":"(?:attackedOrBlocked|wasHurt)","what":\{"t":"it"\}/.test(JSON.stringify(cond ?? null))) return null;
      if (!mineOnly && JSON.stringify(b.effect).includes('"damageOn":{"t":"it"}')) return null;
      // A list of events ("dies or is exiled"): what holds for the ability must hold for each of them.
      const events = [first, ...(first.or ?? [])];
      const mine = events.every((w) => w.filter?.nameIsSelf === true);
      // "When ~ dies, if it was blocking or blocked this turn": the source, as nothing else is known of what fought.
      const fought = cond?.c === 'turnFact' && cond.fact.k === 'inCombat' && cond.fact.what.t === 'it';
      if (fought && !mine) return null;
      // An X in a description is the X announced for a spell or an activated ability (CR 107.3a); a trigger has none.
      // But "When ~ enters", of its effect: the X of the spell it was (CR 107.3m).
      // And "you may pay {X}. When you do, return target creature card with mana value X": the X just paid, known as those targets are chosen (CR 603.12a).
      if (saysX(unquoted(xOfItself(b as { kind: string }) ? { ...b, effect: null } : afterPaidX(b)))) return null;
      const hasIt = comparedWith({ when: first, cond }).some((r) => r.t === 'it');
      if (hasIt && !mine) return null;
      // "with toughness less than its power" is the described creature's own power, which no field
      // says; "than his power" on a card that calls its creature "he" is the source's.
      if (hasIt && ownStat({ when: first, cond }) && !/\bthan (?:his|her) (?:power|toughness)\b/i.test(text)) return null;
      const when = hasIt ? itIsSelf(first) : first;
      const ifCond = fought && cond.c === 'turnFact' && cond.fact.k === 'inCombat' ? { ...cond, fact: { ...cond.fact, what: { t: 'self' as const } } } : hasIt && cond ? itIsSelf(cond) : cond;
      if (!seenFromSource({ when, ifCond }) || moreFields({ when, ifCond }).has('notRef') || moreFields({ when: countsFromSource(when) ? null : when, ifCond }).has('manaValueVs') || moreFields({ when, ifCond }).has('powerIs') || moreFields({ when, ifCond }).has('parity') || offBattlefield({ when, ifCond })) return null;
      const gone = events.some((w) => w.ev === 'dies' || w.ev === 'leaves');
      const said = mineOnly ? factsOfSelf(b.effect as EffectIR, true) : b.effect as EffectIR;
      // "... destroy all creatures blocking or blocked by it", first thing after "When ~ dies": by ~.
      const effect = mine && gone && said.steps[0] ? { ...said, steps: [firstIsSelf(said.steps[0]), ...said.steps.slice(1)] } : said;
      return { ...b, when, ...(ifCond ? { ifCond } : {}), effect: { ...effect, steps: settleSteps(effect.steps, { ...(events.length === 1 ? { when } : {}), ...(ifCond ? { compared: comparedIn(ifCond) } : {}), sacrificed: false, gone }) } } as unknown as T;
    }
    case 'activated': {
      const cost = b.cost as { mana?: { kind?: string }[]; parts?: { k?: string; n?: unknown }[] } | undefined;
      // "with mana value X or less": only with an X in the cost, announced before the targets are chosen (CR 107.3a, 601.2b-c).
      if (saysX(unquoted(b)) && !(b.kind === 'activated' && b.loyaltyX) && !(cost?.mana ?? []).some((s) => s.kind === 'x') && !(cost?.parts ?? []).some((p) => typeof p.n === 'object' && p.n !== null && 'x' in p.n)
        && !JSON.stringify(cost?.parts ?? []).includes('"manaValueX":"="')) return null;
      // costs.ts judges what may be paid with mana.ts' small matcher, and what needs the source or an X with the full one.
      if (!only({ cost }, 'colorCount', 'counters', 'damaged', 'anyOf', 'attached', 'attachedTo', 'manaValueX') || !seenFromSource({ cond: b.cond })) return null;
      const sacs = (cost?.parts ?? []).filter((p) => p.k === 'sacrifice');
      const taps = (cost?.parts ?? []).filter((p) => p.k === 'tapOther');
      const effect = itIsSelfInTargets(b.effect as EffectIR);
      // "[-2]: Sacrifice a creature. When you do, ...": the one it has sacrificed itself, where nothing was sacrificed to pay.
      const first = (effect.steps as StepIR[])[0];
      return { ...b, effect: { ...effect, steps: settleSteps(effect.steps, { sacrificed: (sacs.length === 1 && (sacs[0]?.n === undefined || sacs[0]?.n === 1)) || (sacs.length === 0 && first?.op === 'may' && first.must === true && oneSacrifice(first.body)), tapCost: taps.length === 1 && taps[0]?.n === 1 }) } } as unknown as T;
    }
    case 'spell': {
      const effect = b.effect as EffectIR;
      // A spell that speaks of "the sacrificed creature" with no instruction to sacrifice one means
      // the one given up as an additional cost to cast it (CR 601.2b, 608.2h).
      return { ...b, effect: { ...effect, steps: settleSteps(effect.steps, { sacrificed: !otherSacrifices.test(text) }) } } as unknown as T;
    }
    case 'replacement': {
      // The source of damage is matched against the permanent as it is (replace.ts, matchBody), counters included.
      const rep = b.rep as { event?: string; match?: { source?: unknown } } | undefined;
      if (rep?.event === 'damage' && rep.match) {
        const { source, ...rest } = rep.match;
        const { unless, ...other } = rep as { unless?: unknown };
        return moreFields({ rep: { ...other, match: rest } }).size === 0 && only({ source }, 'counters', 'anyOf', 'attached', 'inCombatWith') && comparedWith(source).every((r) => r.t === 'self') && only({ unless }, ...ASKED) ? body : null;
      }
      // The source of an ability that triggers again likewise (replace.ts extraTriggers).
      if (rep?.event === 'triggerFires' && rep.match) {
        const { source, sourceSpell, cause, ...rest } = rep.match as { source?: unknown; sourceSpell?: unknown; cause?: unknown };
        // ("An Equipment attached to ~": only the source itself is known there.)
        if (/"attachedTo":"(?!self")/.test(JSON.stringify(rep.match))) return null;
        const { unless: off, ...others } = rep as { unless?: unknown };
        return moreFields({ rep: { ...others, match: rest } }).size === 0 && only({ unless: off }, ...ASKED) && only({ source }, 'anyOf', 'trait', 'traitSeen', 'attachedTo') && only({ sourceSpell }) && only({ cause }, 'anyOf') ? body : null;
      }
      // What counters are put on, what would die, what would enter: judged with the whole matcher (replace.ts matchBody).
      if (rep?.event === 'counters' || rep?.event === 'zoneChange' || rep?.event === 'enter') {
        const { what: said, ...match } = (rep.match ?? {}) as Rec;
        // (That a card has an Adventure is printed on it: replace.ts looks at the library.)
        const what = rep.event === 'enter' && isRec(said) && JSON.stringify(said.trait) === '{"adventure":true}' ? { ...said, trait: undefined } : said;
        const { unless, ...other } = rep as { unless?: unknown };
        if ((b.rep as { apply: Rec }).apply.k !== 'entersAsCopy' && moreFields(said).size > 0) return moreFields({ rep: { ...other, match } }).size === 0 && only({ what }, 'counters', 'anyOf', 'attached') && only({ unless }, ...ASKED) ? body : null;
      }
      // "Enter as a copy of any creature card in your graveyard that was put there ...": the full matcher looks (enterCopy.ts).
      const copied = b.rep as { apply?: Rec } | undefined;
      if (copied?.apply?.k === 'entersAsCopy') {
        const { of, except, ...others } = copied.apply;
        // "Except it has '...'": an ability in quotes was read, and settled, as one of its own.
        const rest = { ...others, except: (Array.isArray(except) ? except as Rec[] : []).map((e) => (e.k === 'addAbilities' && Array.isArray(e.abilities) ? { ...e, abilities: e.abilities.filter((a: Rec) => a.conf !== 'understood') } : e)) };
        return moreFields(rest).size === 0 && !offBattlefield({ of }) && only({ of }, 'counters', 'damaged', 'attached', 'colorCount', 'anyOf', 'enteredThisTurn', 'diedThisTurn') ? body : null;
      }
      // "Enters with a +1/+1 counter on it for each other creature you control with a +1/+1 counter on it" (replace.ts anyAmount).
      const many = b.rep as { apply?: Rec };
      if (many.apply?.k === 'entersWithCounters' && isRec(many.apply.n) && 'count' in many.apply.n) {
        const { n, ...rest } = many.apply;
        return moreFields({ rep: { ...many, apply: rest } }).size === 0 && only({ n }, 'counters') ? body : null;
      }
      // What holds an effect off is asked as a trigger's condition is (replace.ts excused).
      const { unless, ...whole } = b.rep as { unless?: unknown };
      return moreFields({ rep: whole }).size === 0 && only({ unless }, ...ASKED) ? body : null;
    }
    // Keywords with a description (protection), other replacement effects: their matchers do not know these fields.
    default: return moreFields(body).size === 0 ? body : null;
  }
}

const ASKED = ['counters', 'damaged', 'colorCount', 'anyOf', 'attached', 'enteredThisTurn'] as const;

/** For tests: whether a filter uses any of the fields this file settles. */
export const usesMore = (f: ObjectFilter): boolean => moreFields({ f }).size > 0;
