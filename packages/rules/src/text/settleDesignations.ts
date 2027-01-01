// The last word on designations of players, Auras on players and state triggers
// (grammar/designations.ts): what the grammar read is kept only where the engine carries it out
// as written. Anything else makes the ability unread, never half right.
import type { AbilityIR, ConditionIR, Ref, StepIR } from '../ir.js';
import { isFlipCard } from '../halves.js';
import type { AbilityBody } from './templates/table.js';

/** "enchanted player" or "the monarch" as the player of an instruction, an amount or a rule. */
const NAMED = /"(?:who|of|lifeOf|under)":"(?:enchantedPlayer|monarch|hostController|hostOwner)"/;
const ENCHANTED = /"(?:who|of|lifeOf|under|p)":"(?:enchantedPlayer|hostController|hostOwner)"/;

/** Instructions that take the source off the battlefield. */
const LEAVES: readonly string[] = ['sacrifice', 'destroy', 'exile', 'returnToHand'];

/** Whether the state is one of having so many counters of a kind on the permanent itself: not one of having few. */
const emptied = (cond: ConditionIR, kind: string): boolean => cond.c === 'compare' && (cond.cmp === '>=' || cond.cmp === '>' || cond.cmp === '=') && typeof cond.b === 'number' && cond.b + (cond.cmp === '>' ? 1 : 0) > 0
  && typeof cond.a === 'object' && 'countersOn' in cond.a && cond.a.countersOn.t === 'self' && cond.a.kind === kind;

/** Abilities handed to something else (a token's, a granted one): their words are their own. */
function withoutNested(steps: readonly StepIR[]): string {
  return JSON.stringify(steps, (key, value: unknown) => (key === 'abilities' ? [] : value));
}

/** The rules that say whom they are about in these words, and ask it each time. */
const KNOWN_WHO: readonly (readonly [string, string])[] = [['playerCant', 'enchantedPlayer'], ['playerCant', 'hostController'], ['mustAttackMost', 'hostController'], ['costChange', 'enchantedPlayer']];

/**
 * - "Enchanted player" and "the monarch" are somebody only while an effect resolves (effects/
 *   context.ts players): in a static ability, a replacement effect, a condition or a cost the
 *   engine would not know whom the words mean. An instant or sorcery is attached to nobody.
 * - A state trigger (CR 603.8) triggers again as soon as it has left the stack while its state is
 *   still true. It is read only when its effect first takes its own source off the battlefield
 *   ("sacrifice ~", "sacrifice it"): then it cannot trigger twice, whatever the state. Or when all it does is make
 *   somebody win or lose, which the table confirms (effects/gameEnd.ts). Any other
 *   is left to the players, who know when to stop.
 */
export function settleDesignations(body: AbilityBody | null): AbilityBody | null {
  if (body === null) return null;
  const all = JSON.stringify(body);
  // ("Enchanted player can't gain life": playerRules.ts knows who that is for as long as it is attached, CR 303.4m.)
  // (So with who controls what an Aura is on, whom creatures must attack, whose spells cost more and the monarch's control: each is asked as it applies.)
  if (body.kind === 'static' && !NAMED.test(JSON.stringify({ ...body, mods: body.mods.map((m) => ('rule' in m ? (KNOWN_WHO.some(([k, who]) => m.rule.k === k && 'who' in m.rule && m.rule.who === who) ? { ...m.rule, who: 'you' } : m) : m.layer === '2' ? { ...m, modify: null } : m)) }))) return body;
  if (body.kind === 'static' || body.kind === 'replacement' || body.kind === 'keyword') return NAMED.test(all) ? null : body;
  if (body.kind !== 'spell' && body.kind !== 'activated' && body.kind !== 'triggered') return body;
  if (body.kind === 'spell' && ENCHANTED.test(all)) return null;
  // "The exiled card's owner" is about what another ability of the permanent exiled (CR 607.2a), not about this effect's own exile.
  if (all.includes('"ownersOfExiled"') && (body.kind === 'spell' || /"op":"exile/.test(all))) return null;
  if (body.kind === 'activated' && (NAMED.test(JSON.stringify(body.cost)) || (body.cond !== undefined && NAMED.test(JSON.stringify(body.cond))))) return null;
  if (body.kind !== 'triggered') return body;
  if (body.ifCond !== undefined && NAMED.test(JSON.stringify(body.ifCond))) return null;
  // A trigger about "enchanted player" or "the monarch" is one event of one player.
  if (body.when.player !== undefined && NAMED.test(JSON.stringify(body.when))) return null;
  if (body.when.ev !== 'state') return /"ev":"state"/.test(withoutNested(body.effect.steps)) ? null : body;
  if (body.optional || body.limit !== undefined || body.when.cond === undefined) return null;
  const [said, ...others] = body.effect.steps;  // The reader joins "Sacrifice it. When you do, ..." into one instruction: taken apart again here.
  const joined = said?.op === 'may' && said.must && said.whenYouDo && said.body.steps.length === 1 ? said.whenYouDo.steps : null;
  if (joined && /"t":"target"|"op":"manual"|"c":"manual"/.test(JSON.stringify(joined))) return null;
  const first = joined && said?.op === 'may' ? said.body.steps[0] : said;
  const rest: StepIR[] = joined ? [{ op: 'if', cond: { c: 'couldNot' }, then: { steps: [] }, otherwise: { steps: [...joined, ...others] } }] : others;
  // "When ~ has twenty or more counters on it, you win the game": the table is asked, and after a no the state waits (stateTriggers.ts refuseState).
  if (first && rest.length === 0 && (first.op === 'winGame' || first.op === 'loseGame') && first.whoRef === undefined && !/target/i.test(first.who)) return body;
  // "When ~ has flying, flip it": the ability goes with the upper half (CR 710.2).
  if (first?.op === 'flipOver' && rest.length === 0) return { ...body, effect: { steps: [{ op: 'flipOver', what: { t: 'self' } }] } };
  // "When a player has no cards in hand, if this permanent is an enchantment, it becomes a 4/4 Crocodile creature": it is none any more, so what the ability asks (CR 603.4) no longer holds.
  if (first?.op === 'become' && rest.length === 0 && first.dur === 'permanent' && (first.what.t === 'self' || first.what.t === 'it')
    && body.ifCond?.c === 'is' && body.ifCond.what.t === 'self' && JSON.stringify(body.ifCond.filter) === '{"types":["enchantment"]}'
    && first.mods.some((m) => m.layer === '4' && m.modify.k === 'setTypes' && m.modify.types?.includes('enchantment') === false)) return { ...body, effect: { steps: [{ ...first, what: { t: 'self' } }] } };
  // "When there are four or more tide counters on ~, remove all tide counters from it": with them gone the state no longer holds.
  if (first?.op === 'counters' && rest.length === 0 && first.remove && first.all && (first.on.t === 'self' || first.on.t === 'it') && emptied(body.when.cond, first.kind)) return { ...body, effect: { steps: [{ ...first, on: { t: 'self' } }] } };
  // "When ~ has two or fewer loyalty counters on him, transform him": the ability is of that face alone (CR 712.8).
  if (first?.op === 'transform' && rest.length === 0 && (first.what.t === 'self' || first.what.t === 'it')) return { ...body, effect: { steps: [{ ...first, what: { t: 'self' } }] } };
  if (!first || !LEAVES.includes(first.op) || !('what' in first)) return null;
  const what = (first as { what: Ref }).what;
  if (what.t !== 'self' && what.t !== 'it') return null;
  // "it" in a state trigger is its source: no event named anything else.
  const leave = { ...first, what: { t: 'self' } } as StepIR;
  // "Sacrifice it. When you do, ..." (CR 603.12): with nothing to target, the rest is done at once
  // if the sacrifice happened (the condition couldNot looks at the instruction before).
  const [link, ...after] = rest;
  if (link && link.op === 'manual' && /^when you do$/i.test(link.text.trim()) && after.length > 0 && !/"t":"target"|"op":"manual"|"c":"manual"/.test(JSON.stringify(after))) {
    return { ...body, effect: { steps: [leave, { op: 'if', cond: { c: 'couldNot' }, then: { steps: [] }, otherwise: { steps: after } }] } };
  }
  return { ...body, effect: { steps: [leave, ...rest] } };
}

/** "Flip it" is said by a flip card of its lower half (CR 710.4); a card that has none leaves the word to the players. */
export const settleFlips = (abilities: AbilityIR[], card: { layout?: string }): AbilityIR[] =>
  (isFlipCard(card) ? abilities : abilities.map((a): AbilityIR => (a.kind !== 'unread' && /"op":"flipOver"|"flipped":true/.test(JSON.stringify(a)) ? { kind: 'unread', text: a.span.text, conf: 'none', span: a.span, why: 'the card has no lower half to flip to' } : a)));

/** Words that speak of the enchanted "player" as of a creature: a card of a sport, not CR 702.5d. */
const PLAYER_AS_CREATURE = /\benchanted (?:player|opponent)(?:'s)? (?:gets? [+-]|power\b|toughness\b|attacks?\b(?! you\b)|blocks?\b|can['\u{2019}]t block\b|can['\u{2019}]t be blocked\b)/iu;

/**
 * The abilities of one face together. "Enchant player" is read as the enchant ability of CR 702.5d
 * only when nothing else on the card speaks of that "player" as of a creature ("enchanted player
 * gets +2/+2"): there the word means something of the card's own, and the players attach it.
 */
export function settleEnchantPlayer(abilities: AbilityIR[]): AbilityIR[] {
  if (!abilities.some((a) => a.kind !== 'keyword' && PLAYER_AS_CREATURE.test(a.span.text))) return abilities;
  return abilities.map((a): AbilityIR => (a.kind === 'keyword' && a.kw === 'enchant' && a.filter === undefined && /player|opponent/.test(a.arg ?? '')
    ? { kind: 'unread', text: a.span.text, conf: 'none', span: a.span, why: 'the card speaks of the enchanted player as of a creature' } : a));
}
