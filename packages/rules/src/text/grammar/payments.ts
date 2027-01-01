// Payments and choices by more than one player inside an effect (CR 118.12, 101.4):
//  - "each opponent may pay {2}" / "any player may pay {2}", followed by "If no one does, ..." or
//    "If a player does, ..." (one payment decides it) or by "For each opponent who doesn't, ..."
//    (every player decides for themselves: StepIR pay each);
//  - "each opponent may have you draw a card. For each opponent who doesn't, ...": the same with
//    nothing to pay;
//  - "... unless all players pay a combined cost of {5}" (StepIR pay together);
//  - "Create a token at the beginning of your upkeep unless ...": a triggered ability written with
//    its moment after its effect.
// effect.ts asks these at the start of a sentence; "you may pay {X}, where X is ..." is settled there too.
import type { CostIR, PlayerRef, StepIR } from '../../ir.js';
import type { P } from './kit.js';
import { alt, number, lit, map, opt, punct, seq, word } from './kit.js';
import { cost } from './cost.js';
import { clause } from './effect.js';
import { deed } from './offers.js';

type Pay = Extract<StepIR, { op: 'pay' }>;
type Group = 'eachOpponent' | 'eachPlayer';

const group: P<Group> = alt<P<Group>[]>(
  map(alt(lit('each opponent'), lit('each of your opponents'), lit('any opponent')), () => 'eachOpponent' as const),
  map(alt(lit('each player'), lit('any player')), () => 'eachPlayer' as const),
);

/** "each opponent may pay {2}", "any player may pay {1}": the sentence after says what a payment, or none, brings. */
const groupMayPay: P<Pay> = map(seq(group, lit('may pay'), cost), ([who, , c]): Pay => ({ op: 'pay', who, cost: c }));

/**
 * "Any player may pay 5 life", "any player may sacrifice a land of their choice": what is paid is not mana. Only
 * where one of them decides it; "each opponent may discard a card" is an instruction of its own (otherMay.ts).
 */
const anyMayDo: P<Pay> = map(seq(alt(map(lit('any opponent'), () => 'eachOpponent' as const), map(lit('any player'), () => 'eachPlayer' as const)), word('may'), deed), ([who, , c]): Pay => ({ op: 'pay', who, cost: c }));

/** "each opponent may have you draw a card": a choice with nothing to pay, each for themselves; what they allow is the then. */
const groupMayHave: P<Pay> = (t, i, c) => {
  const head = seq(group, lit('may have'))(t, i, c);
  if (!head) return null;
  // "have you draw a card" is "draw a card", done by you; "have ~ deal 2 damage to them" reads as it stands.
  const you = word('you')(t, head.i, c);
  const said = clause(t, you ? you.i : head.i, c);
  // "Any player may have ~ deal 5 damage to them": to the player who says yes.
  const body = said && { ...said, v: said.v.map((s): StepIR => (!you && s.op === 'damage' && s.to.t === 'it' ? { ...s, to: { t: 'player', p: 'thatPlayer' } } : s)) };
  if (!body || body.v.length === 0 || body.v.some((s) => s.op === 'manual')) return null;
  return { v: { op: 'pay', who: head.v[0], cost: { parts: [] }, each: true, then: { steps: body.v } }, i: body.i };
};

/** "Target opponent may have you draw three cards": that player's choice, with nothing to pay; "If the player doesn't, ..." follows. */
const oneMayHave: P<Pay> = (t, i, c) => {
  const head = alt(map(lit('target opponent may have you'), () => 'targetOpponent' as const), map(lit('defending player may have you'), () => 'defendingPlayer' as const))(t, i, c);
  const body = head ? clause(t, head.i, c) : null;
  return !body || body.v.length === 0 || /"op":"manual"|"t":"target"|targetPlayer|targetOpponent/.test(JSON.stringify(body.v)) ? null : { v: { op: 'pay', who: (head as { v: PlayerRef }).v, cost: { parts: [] }, then: { steps: body.v } }, i: body.i };
};

/** "~ deal 4 damage to them", after "has" or "have": to the player who agrees to it (pay, named). */
const dealThem: P<StepIR> = alt(map(seq(lit('~ deal'), number, lit('damage to them')), ([, n]): StepIR => ({ op: 'damage', n, to: { t: 'player', p: 'thatPlayer' } })),
  map(lit("~ deal damage to them equal to ~ 's power"), (): StepIR => ({ op: 'damage', n: { stat: 'power', of: { t: 'self' } }, to: { t: 'player', p: 'thatPlayer' } })));
/** "Target opponent may have ~ deal 4 damage to them": "If that player doesn't, ..." follows. */
const oneMayBurn: P<Pay> = map(seq(alt(map(lit('target opponent'), () => 'targetOpponent' as const), map(lit('that player'), () => 'thatPlayer' as const)), lit('may have'), dealThem), ([who, , hurt]): Pay => ({ op: 'pay', who, cost: { parts: [] }, named: true, then: { steps: [hurt] } }));
/** "... unless its controller has ~ deal 6 damage to them" (CR 118.12a, 120.1): not a payment, so it can be chosen at any life total. */
export const unlessBurned: P<{ who: PlayerRef; hurt: StepIR }> = map(seq(word('unless'), alt<P<PlayerRef>[]>(
  map(alt(lit('its controller'), lit("that creature's controller"), lit("that spell's controller"), lit("that land's controller")), () => 'controllerOfIt' as const),
  map(lit('that player'), () => 'thatPlayer' as const), map(lit('target opponent'), () => 'targetOpponent' as const)), word('has'), dealThem), ([, who, , hurt]) => ({ who, hurt }));

/** A sentence that offers a payment or a choice to each of several players, or a choice to one opponent. */
export const groupOffer: P<Pay> = alt(groupMayPay, anyMayDo, groupMayHave, oneMayHave, oneMayBurn);

const someone = alt(lit('each opponent'), lit('each player'), lit('each of them'), lit('each one'));
/** "For each opponent who doesn't, ...": what follows is done once for each such player (pay each, otherwise). */
export const forEachWhoDoesnt = seq(lit('for'), someone, word('who', 'that'), alt(word("doesn't"), lit('does not')), opt(punct(',')));
/** "For each opponent who does, ...": once for each player who paid or agreed (pay each, then). */
export const forEachWhoDoes = seq(lit('for'), someone, word('who', 'that'), word('does'), opt(punct(',')));
/** "If no one does, ...", "If no player does, ...": nobody of the group paid. */
export const ifNoOneDoes = seq(word('if'), alt(lit('no one'), lit('no player'), lit('no opponent'), word('nobody')), word('does'), opt(punct(',')));
/** "If a player does, ...", "If any opponent does, ...": somebody paid. */
export const ifAnyoneDoes = seq(word('if'), alt(lit('a player'), lit('any player'), lit('an opponent'), lit('any opponent'), word('anyone', 'someone')), word('does'), opt(punct(',')));

/** "unless all players pay a combined cost of {5}", "unless the players pay {5} between them": one cost shared out. */
export const unlessTogether: P<{ who: PlayerRef; cost: CostIR; together: true }> = alt(
  map(seq(word('unless'), alt(lit('all players'), lit('the players'), word('players')), word('pay'), alt(lit('a combined cost of'), lit('a combined total of'), lit('a total of'), lit('a combined')), cost),
    ([, , , , c]) => ({ who: 'eachPlayer' as const, cost: c, together: true as const })),
  map(seq(word('unless'), alt(lit('all players'), lit('the players'), word('players')), word('pay'), cost, alt(lit('between them'), word('combined', 'together'))),
    ([, , , c]) => ({ who: 'eachPlayer' as const, cost: c, together: true as const })),
);

/** "Any opponent may have you put that card into your graveyard": one card, which can be put there only once, so the first who accepts ends it. */
export const happensOnce = (l: Pay): boolean => l.each === true && isFree(l.cost) && !l.otherwise && l.then?.steps.length === 1 && l.then.steps.every((x) => x.op === 'move' && x.what.t === 'it' && (x.to === 'graveyard' || x.to === 'hand'));
/** Asked one after the other until somebody accepts, and not each for themselves (CR 101.4, 608.2d). */
export function firstDecides(l: Pay): Pay { const { each: _e, ...rest } = l; return rest; }

/** What a sentence that follows a group's payment makes of it; null when the sentence is none of these or the payment has that part already. */
export function afterGroupPay(last: Pay, which: 'eachNot' | 'eachDoes' | 'none' | 'any', body: { steps: StepIR[] }): Pay | null {
  if (last.who !== 'eachOpponent' && last.who !== 'eachPlayer') return null;
  if (last.together) return null;
  switch (which) {
    case 'eachNot': return last.otherwise ? null : { ...last, each: true, otherwise: body };
    case 'eachDoes': return last.then && !(last.each && isFree(last.cost)) ? null : last.then ? null : { ...last, each: true, then: body };
    // One payment decides it: only while nothing has said that each decides alone.
    case 'none': return last.each || last.otherwise ? null : { ...last, otherwise: body };
    case 'any': return last.each ? null : !last.then ? { ...last, then: body } : happensOnce({ ...last, each: true }) ? { ...last, then: { steps: [...last.then.steps, ...body.steps] } } : null;
  }
}
const isFree = (c: CostIR): boolean => (c.mana ?? []).length === 0 && c.parts.length === 0 && !c.tap && !c.untap;

/** "each opponent may have you draw a card' For each opponent who doesn't, ...": a slip of the key beside the full stop, mended in place (same length, so spans hold). */
export function mendOffer(text: string): string {
  // Two copy wordings whose second sentence changes what the first does: each is written as one sentence (grammar/copies.ts).
  const half = /(^|[.:] )Destroy (target [^.]+)\. If that creature dies this way, its controller creates two tokens that are copies of that creature, except their power is half that creature's power and their toughness is half that creature's toughness\. Round up each time\./.exec(text);
  if (half) return text.replace(half[0], (half[1] ?? '') + 'Destroy ' + half[2] + ', then its controller creates two half-sized copies of it.');
  const more = /(a token that's a copy of target [^.]+)\. If that token is an? (\w+), instead create two tokens that are copies of it\./.exec(text);
  if (more) return text.replace(more[0], more[1] + ', or two such tokens if it is a ' + more[2] + '.');
  // "..., choose an artifact or land that player controls. Destroy the chosen permanents.": what was chosen just before.
  const picks = /(\bfor each (?:opponent|player), (?:you )?choose an? [^.]+)\. (Destroy|Exile|Tap) the chosen (?:permanents|creatures)\./.exec(text);
  if (picks) return text.replace(picks[0], picks[1] + ', then ' + (picks[2] as string).toLowerCase() + ' them.');
  // "Choose up to four target cards ... . Return them to the battlefield": the same targets, returned in one sentence.
  const chosen = /^Choose ((?:up to \w+ )?target [^.]+)\. Return them (to [^.]+)\.$/.exec(text);
  if (chosen) return 'Return ' + chosen[1] + ' ' + chosen[2] + '.';
  // "Then if there are three or more bore counters on it, remove those counters and ...": which counters, said once (CR 608.2c).
  text = text.replace(/\bif (?:there are|(it|~) has) (\w+) or more (\S+) counters on (it|~), (you may )?remove (?:those counters|them all|all of them|them|all those counters)(?: from (?:it|~))?(?= and |, |\.)/i,
    (_m, _who: string | undefined, n: string, kind: string, on: string, may: string | undefined) => 'if ' + on + ' has ' + n + ' or more ' + kind + ' counters on it, ' + (may ?? '') + 'remove all ' + kind + ' counters from ' + on);
  return text.replace(/(\bmay (?:have|pay) [^.'"]*?)' (?=For each (?:opponent|player) who)/, (_m, a: string) => a + '. ');
}

const MOMENT = /^(.+?),? (at the beginning of (?:your|each|each player's|each opponent's|each of your) (?:upkeep|upkeeps|end step|end steps|draw step|precombat main phase|combat|combat on your turn))( unless .+?)?\.?$/i;

/**
 * "Create a 5/5 Dragon creature token at the beginning of your upkeep unless ...": the same
 * ability with its moment written first (CR 603.1), or null when the line is not of that shape.
 * Only a line that is not already a trigger, a cost or a condition of its own.
 */
export function momentFirst(text: string): string | null {
  if (/^(?:when|whenever|at|if|as long as|until)\b/i.test(text) || /^[^.]*:/.test(text)) return null;
  const m = MOMENT.exec(text.trim());
  if (!m || /[.;]/.test(m[1] as string)) return null;
  const effect = m[1] as string;
  return (m[2] as string).charAt(0).toUpperCase() + (m[2] as string).slice(1) + ', ' + effect.charAt(0).toLowerCase() + effect.slice(1) + (m[3] ?? '') + '.';
}
