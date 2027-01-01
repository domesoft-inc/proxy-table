// Designations of players and what goes with them, as cards write them:
//  - the monarch (CR 726): "you become the monarch", "if you're the monarch", "whenever you become
//    the monarch", "whenever the monarch draws a card", "you can't become the monarch";
//  - ascend and the city's blessing (CR 702.131): the keyword, "if you have the city's blessing";
//  - Auras on players (CR 303.4, 702.5d): "Enchant player", "Enchant opponent", "whenever
//    enchanted player casts a spell", "at the beginning of enchanted player's upkeep" ("enchanted
//    player" as the one an instruction is about is read with the other players, player.ts);
//  - emblems (CR 114): 'you get an emblem with "..."', the quoted abilities read by the same reader;
//  - state triggers (CR 603.8): "When you control no Islands, ...", "When ~ has no counters on it, ...".
// keyword.ts, effect.ts, condition.ts, static.ts and triggerEvents.ts list them among their own;
// text/settleDesignations.ts has the last word on what is carried out.
import { ownWords } from '../settleCast.js';
import type { AbilityIR, ConditionIR, PlayerRef, StaticIR, StepIR, TriggerIR } from '../../ir.js';
import { isAutomatic } from '../../effects/automatic.js';
import type { Token } from '../lexer.js';
import { DUNGEON_NAMES } from '../../dungeons.js';
import type { P } from './kit.js';
import { alt, lazy, lit, map, opt, punct, seq, tok, word } from './kit.js';
import { condition } from './condition.js';
import type { KeywordRead } from './keyword.js';
import { player } from './player.js';
import { itRef, objectRef } from './target.js';

type Steps = StepIR[];

// ---------------------------------------------------------------------------------------------
// Keywords
// ---------------------------------------------------------------------------------------------

/** "Ascend" (CR 702.131), and an enchant ability that names players (CR 702.5d; casting.ts and sba.ts read arg). */
export const designationKeywords: P<KeywordRead>[] = [
  map(seq(word('ascend')), () => ({ kw: 'ascend' as const })),
  map(seq(word('storied')), () => ({ kw: 'storied' as const })),
  map(seq(word('enchant'), word('player', 'opponent')), ([, who]) => ({ kw: 'enchant' as const, arg: who })),
];

// ---------------------------------------------------------------------------------------------
// Instructions
// ---------------------------------------------------------------------------------------------

/** One player and no more: only one can be the monarch (CR 726.3). */
const ONE_PLAYER: readonly PlayerRef[] = ['you', 'targetPlayer', 'targetOpponent', 'thatPlayer', 'chosenPlayer', 'defendingPlayer', 'controllerOfIt', 'ownerOfIt', 'enchantedPlayer', 'sourceController'];

const becomeMonarch: P<Steps> = map(seq(opt(player), word('become', 'becomes'), lit('the monarch')), ([p, verb]) => {
  const who: PlayerRef = p ?? 'you';
  if (!ONE_PLAYER.includes(who) || (who === 'you') !== (verb === 'become')) return null;
  return [{ op: 'becomeMonarch', who }];
});

const quoted: P<string> = tok((tk) => (tk.k === 'quote' ? tk.text : null));

/** What an emblem can have and the engine carries out from the command zone: static and triggered abilities it reads whole (CR 114.4). */
function emblemAbilities(nested: AbilityIR[]): AbilityIR[] | null {
  if (nested.length === 0) return null;
  const ok = nested.every((a) => a.conf === 'understood' && (a.kind === 'static' || a.kind === 'triggered' || (a.kind === 'activated' && !a.cost.tap && !a.cost.untap && !a.mana && a.loyalty === undefined) || (a.kind === 'replacement' && a.rep.event === 'damage')) && isAutomatic(a)
    // "~" in an emblem's words is nothing on the battlefield; in an ability it gives to creatures it is that creature (CR 113.3).
    && !/"nameIsSelf":true|"t":"self"|"t":"enchanted"|"t":"equipped"/.test(ownWords(a))
    && (a.kind !== 'static' || a.zone === undefined) && (a.kind !== 'triggered' || a.zone === undefined) && (a.kind !== 'activated' || a.zone === undefined));
  // An activated ability of an emblem is activated where the emblem is (CR 114.4, 602.2).
  return ok ? nested.map((a) => (a.kind === 'activated' ? { ...a, zone: 'command' as const } : a)) : null;
}

const EMBLEM_FOR: readonly PlayerRef[] = ['eachOpponent', 'eachPlayer', 'targetPlayer', 'targetOpponent', 'thatPlayer'];
/** 'You get an emblem with "..."', 'each opponent gets an emblem with "..."' (CR 114.2). The quoted words are read whole or the instruction is left to the players. */
const getEmblem: P<Steps> = map(seq(alt<P<PlayerRef>[]>(map(lit('you get an emblem with'), () => 'you' as const), map(seq(player, lit('gets an emblem with')), ([p]) => (EMBLEM_FOR.includes(p) ? p : null))), quoted, opt(map(seq(word('and'), quoted), ([, q]) => q))), ([who, q, second], c) => {
  const abilities = emblemAbilities([...c.compileQuoted(q), ...(second === undefined ? [] : c.compileQuoted(second))]);
  return abilities ? [{ op: 'emblem', abilities, ...(who === 'you' ? {} : { who }) }] : null;
});

/** "~ becomes prepared", "each creature you control becomes prepared", "target creature becomes unprepared" (CR 723.3a-b). */
const becomePrepared: P<Steps> = map(
  seq(alt(objectRef, itRef), word('become', 'becomes'), word('prepared', 'unprepared')),
  ([what, , w]) => [{ op: 'designate', what, as: 'prepared', ...(w === 'unprepared' ? { off: true as const } : {}) }],
);

/** "Target Mount you control becomes saddled until end of turn" (CR 702.171b). */
const becomesSaddled: P<Steps> = map(seq(alt(objectRef, itRef), word('become', 'becomes'), lit('saddled until end of turn')), ([what]) => [{ op: 'designate', what, as: 'saddled' }]);

/** "~ becomes solved", as "to solve" is written out (CR 720.3a). */
const becomesSolved: P<Steps> = map(lit('~ becomes solved'), () => [{ op: 'designate', what: { t: 'self' }, as: 'solved' }]);

/** "It becomes plotted", of a card just exiled (CR 702.170c; plot.ts). */
const becomesPlotted: P<Steps> = map(seq(itRef, lit('becomes plotted')), ([what]) => [{ op: 'designate', what, as: 'plotted' }]);

/** "It becomes night" (CR 732.1). */
const becomesDayNight: P<Steps> = map(seq(lit('it becomes'), word('day', 'night')), ([, is]) => [{ op: 'dayNight', is: is as 'day' | 'night' }]);

/** The clauses of this file; effect.ts lists them. */
/** "Venture into the dungeon" (CR 701.49), "you take the initiative" (CR 727.3). */
const ventures: P<Steps> = map(seq(opt(word('you')), lit('venture into the dungeon')), () => [{ op: 'venture' }]);
const takesInitiative: P<Steps> = map(seq(opt(player), word('take', 'takes'), lit('the initiative')), ([p, verb]) => {
  const who = p ?? 'you';
  return ONE_PLAYER.includes(who) && (who === 'you') === (verb === 'take') ? [{ op: 'takeInitiative', who }] : null;
});

export const designationClauses: P<Steps>[] = [becomesSolved, ventures, takesInitiative, becomesPlotted, becomesDayNight, becomeMonarch, getEmblem, becomePrepared, becomesSaddled];

// ---------------------------------------------------------------------------------------------
// Conditions
// ---------------------------------------------------------------------------------------------

const MONARCH: ConditionIR = { c: 'designated', as: 'monarch' };
const INITIATIVE: ConditionIR = { c: 'designated', as: 'initiative' };
/** The name of one of the dungeons (dungeons.ts). */
const dungeonName: P<string> = alt<P<string>[]>(...DUNGEON_NAMES.map((n) => map(lit(n.toLowerCase()), () => n)));
const BLESSING: ConditionIR = { c: 'designated', as: 'cityBlessing' };
const STORY: ConditionIR = { c: 'designated', as: 'enduringStory' };
const no = (cond: ConditionIR): ConditionIR => ({ c: 'not', cond });

/** "you're the monarch", "you have the city's blessing", and their negations. */
export const designationCondition: P<ConditionIR> = alt<P<ConditionIR>[]>(
  map(alt(lit("you're not the monarch"), lit("you aren't the monarch"), lit('you are not the monarch')), () => no(MONARCH)),
  map(alt(lit("you're the monarch"), lit('you are the monarch')), () => MONARCH),
  map(alt(lit("you don't have the city's blessing"), lit("you do not have the city's blessing")), () => no(BLESSING)),
  map(lit("you have the city's blessing"), () => BLESSING),
  map(alt(lit("you don't have an enduring story"), lit('you do not have an enduring story')), () => no(STORY)),
  map(lit('you have an enduring story'), () => STORY),
  map(seq(alt(lit("it's"), lit('it is')), word('day', 'night')), ([, is]) => ({ c: 'dayNight' as const, is: is as 'day' | 'night' })),
  map(seq(alt(lit("it's not"), lit("it isn't")), word('day', 'night')), ([, is]) => no({ c: 'dayNight', is: is as 'day' | 'night' })),
  map(alt(lit("it's neither day nor night"), lit('it is neither day nor night')), () => ({ c: 'dayNight' as const, is: 'neither' as const })),
  map(lit("you don't have the initiative"), () => no(INITIATIVE)),
  map(lit('you have the initiative'), () => INITIATIVE),
  map(lit("you've completed a dungeon"), () => ({ c: 'completedDungeon' as const })),
  map(lit("you haven't completed a dungeon"), () => no({ c: 'completedDungeon' })),
  map(seq(lit("you haven't completed"), dungeonName), ([, name]) => no({ c: 'completedDungeon', name })),
  map(seq(lit("you've completed"), dungeonName), ([, name]) => ({ c: 'completedDungeon' as const, name })),
  // Somebody is, and it is not you (CR 725.3, 102.2).
  map(lit('an opponent is the monarch'), () => ({ c: 'all' as const, conds: [no({ c: 'designated', as: 'noMonarch' }), no(MONARCH)] })),
  map(lit('there is no monarch'), () => ({ c: 'designated' as const, as: 'noMonarch' as const })),
);

// ---------------------------------------------------------------------------------------------
// Static abilities
// ---------------------------------------------------------------------------------------------

type Group = 'you' | 'eachOpponent' | 'eachPlayer';
const group: P<Group> = alt<P<Group>[]>(
  map(word('you'), () => 'you' as const),
  map(alt(lit('your opponents'), lit('each opponent'), word('opponents')), () => 'eachOpponent' as const),
  map(alt(lit('each player'), word('players')), () => 'eachPlayer' as const),
);

/** "If it's neither day nor night, it becomes day as ~ enters" (CR 732.1). */
export const dayStatic: P<{ mods: StaticIR[] }> = map(lit("if it's neither day nor night , it becomes day as ~ enters"), () => ({ mods: [{ rule: { k: 'dayAsEnters' as const } }] }));

/** "Day becomes night or night becomes day", "night becomes day" (CR 732.1a). */
export const dayNightEvent: P<TriggerIR> = alt<P<TriggerIR>[]>(
  map(alt(lit('day becomes night or night becomes day'), lit('night becomes day or day becomes night')), () => ({ ev: 'dayNight' as const })),
  map(lit('night becomes day'), () => ({ ev: 'dayNight' as const, becomes: 'day' as const })),
  map(lit('day becomes night'), () => ({ ev: 'dayNight' as const, becomes: 'night' as const })),
);

/** "You can't become the monarch" (CR 726.1, 101.2). "may not" is how some cards say "can't". */
export const monarchStatic: P<{ mods: StaticIR[] }> = map(
  seq(group, alt(word("can't", 'cannot'), lit('can not'), lit('may not')), lit('become the monarch')),
  ([who]) => ({ mods: [{ rule: { k: 'playerCant' as const, who, what: 'becomeMonarch' as const } }] }),
);

// ---------------------------------------------------------------------------------------------
// Triggers
// ---------------------------------------------------------------------------------------------

const wordTok = (w: string, like: Token): Token => ({ k: 'word', w, raw: w, from: like.from, to: like.to });
const isWord = (tk: Token | undefined, ...ws: string[]): boolean => tk !== undefined && tk.k === 'word' && ws.includes(tk.w);

/** "enchanted player" or "the monarch" at i: which, or null. */
function namedAt(t: readonly Token[], i: number, possessive: boolean): 'enchanted' | 'monarch' | 'chosen' | null {
  if (!possessive && isWord(t[i], 'the') && isWord(t[i + 1], 'chosen') && isWord(t[i + 2], 'player')) return 'chosen';
  if (isWord(t[i], 'enchanted') && isWord(t[i + 1], possessive ? "player's" : 'player')) return 'enchanted';
  if (isWord(t[i], 'the') && isWord(t[i + 1], possessive ? "monarch's" : 'monarch')) return 'monarch';
  return null;
}

/**
 * "enchanted player casts a spell", "the monarch draws a card": whatever event the reader knows
 * of "a player", said of that one player (TriggerIR.player). base reads one event.
 */
export function namedPlayerEvent(base: P<TriggerIR>): P<TriggerIR> {
  return (t, i, c) => {
    const who = namedAt(t, i, false);
    if (who === null) return null;
    // "The chosen player": one word more, so what is read ends one later (CR 607.2d; text/enterChoice.ts keeps it to cards that choose one).
    const more = who === 'chosen' ? 1 : 0;
    const as = [...t.slice(0, i), wordTok('a', t[i] as Token), wordTok('player', t[i + 1] as Token), ...t.slice(i + 2 + more)];
    const r = base(as, i, c);
    // Only an event the reader took as "a player does ...": one of that player's own doing.
    if (!r || r.v.whose !== 'each' || r.v.or || r.v.subject !== undefined || r.v.ev === 'dealsDamage' || (r.v.ev === 'dealtDamage' && !r.v.toPlayer)) return null;
    // (An enchanted "player" that attacks is a creature of the card's own.)
    if (r.v.ev === 'attacks' && r.v.defender === undefined) return null;
    return { v: { ...r.v, player: who }, i: r.i + more };
  };
}

/**
 * "Whenever a creature enchanted player controls enters", "... dies", "a land the chosen player controls enters": what the reader
 * knows of "a creature", where who controls it, or last did, is that one player (TriggerIR.player; CR 303.4m, 603.10a).
 */
export function namedControllerEvent(base: P<TriggerIR>): P<TriggerIR> {
  return (t, i, c) => {
    if (!isWord(t[i], 'a', 'an')) return null;
    for (let k = i + 2; k < i + 7 && t[k]?.k === 'word'; k++) {
      const who = namedAt(t, k, false);
      if (who === null) continue;
      const long = who === 'chosen' ? 4 : 3;
      if (!isWord(t[k + long - 1], 'controls')) return null;
      const r = base([...t.slice(0, k), ...t.slice(k + long)], i, c);
      if (!r || r.i <= k || (r.v.ev !== 'enters' && r.v.ev !== 'dies') || r.v.or || r.v.oneOrMore || r.v.whose !== undefined || r.v.subject !== undefined || r.v.player !== undefined || r.v.filter === undefined || r.v.filter.controller !== undefined) return null;
      return { v: { ...r.v, player: who }, i: r.i + long };
    }
    return null;
  };
}

/** "At the beginning of enchanted player's upkeep", "... of the monarch's end step". plain reads the whole trigger. */
export function namedPlayerStep(plain: P<TriggerIR>): P<TriggerIR> {
  return (t, i, c) => {
    if (!isWord(t[i], 'at') || !isWord(t[i + 1], 'the') || !isWord(t[i + 2], 'beginning') || !isWord(t[i + 3], 'of')) return null;
    const theirs = isWord(t[i + 4], 'enchanted') && isWord(t[i + 5], "creature's", "permanent's", "land's", "artifact's") && isWord(t[i + 6], "controller's");
    const who = theirs ? 'attachedController' : namedAt(t, i + 4, true);
    if (who === null) return null;
    const as = [...t.slice(0, i + 4), wordTok('each', t[i + 4] as Token), wordTok("player's", t[i + 5] as Token), ...t.slice(i + (theirs ? 7 : 6))];
    const r = plain(as, i, c);
    if (!r || r.v.ev !== 'step' || r.v.whose !== 'each') return null;
    // With three words read as two, the place reached is one further on in the card's own words.
    return { v: { ...r.v, player: who }, i: r.i + (theirs ? 1 : 0) };
  };
}

const whose: P<'your' | 'opponent' | 'each'> = alt(
  map(word('you'), () => 'your' as const),
  map(lit('an opponent'), () => 'opponent' as const),
  map(lit('a player'), () => 'each' as const),
);

/** "you become the monarch", "an opponent becomes the monarch" (CR 726.3). */
export const becomesMonarchEvent: P<TriggerIR> = map(seq(whose, word('become', 'becomes'), lit('the monarch')), ([w]) => ({ ev: 'becomesMonarch' as const, whose: w }));

/** "you complete a dungeon" (CR 309.7). */
export const completesDungeonEvent: P<TriggerIR> = map(seq(whose, word('complete', 'completes'), lit('a dungeon')), ([w]) => ({ ev: 'completesDungeon' as const, whose: w }));

/** "you win a coin flip", "a player wins a coin flip" (CR 705.2). */
export const winsFlipEvent: P<TriggerIR> = map(seq(whose, word('win', 'wins'), lit('a coin flip')), ([w]) => ({ ev: 'winsFlip' as const, whose: w }));

/** "The Ring tempts you" as an event (CR 701.54d). */
export const ringTemptsEvent: P<TriggerIR> = map(lit('the ring tempts you'), () => ({ ev: 'ringTempts' as const, whose: 'your' as const }));

/** What a state trigger may watch: only what the engine can tell at any moment from the board. */
function watchable(cond: ConditionIR): boolean {
  switch (cond.c) {
    case 'controls': return true;
    case 'compare': return !/"(?:happened|bound|result|spent|x|players|targets)":/.test(JSON.stringify([cond.a, cond.b]));
    case 'not': return watchable(cond.cond);
    case 'all': case 'any': return cond.conds.every(watchable);
    case 'is': return cond.what.t === 'self';
    case 'designated': return true;
    case 'forPlayer': return cond.who !== 'defendingPlayer' && watchable(cond.cond);
    default: return false;
  }
}

/**
 * A state trigger (CR 603.8): "When" and a state, not an event. Read only after every event the
 * reader knows has failed (compile.ts), with the comma that ends the state.
 */
export const stateTrigger: P<TriggerIR> = map(
  seq(word('when', 'whenever'), lazy(() => condition), punct(',')),
  ([, cond]) => (watchable(cond) ? { ev: 'state' as const, cond } : null),
);

// ---------------------------------------------------------------------------------------------
// An ability a player is given
// ---------------------------------------------------------------------------------------------

/** Events of a player's own doing that an ability "whenever you ..." can be about. */
const OWN_EVENTS: readonly string[] = ['cast', 'draws', 'gainsLife', 'losesLife', 'discards', 'mills', 'sacrificed', 'playsLand', 'activates'];
/** Instructions that are about the player alone, with a plain number. */
const OWN_STEPS: readonly string[] = ['loseLife', 'gainLife', 'draw', 'discard', 'mill'];

/**
 * 'The monarch has "Whenever you draw a card, you lose 2 life."', and the same of "enchanted
 * player": an ability of a player. The engine carries it out as a trigger of the permanent that
 * says so, about that player: the same instructions at the same moment (as "spells you cast have
 * cascade", grammar/copies.ts). What differs: the ability on the stack is controlled by the
 * permanent's controller, not by the player it speaks of. Only abilities that are about nothing
 * but that player ("you lose 2 life", "you draw a card") are read so.
 */
export const playerHasAbility: P<{ kind: 'triggered'; when: TriggerIR; optional: false; effect: { steps: StepIR[] } }> = (t, i, c) => {
  const who = namedAt(t, i, false);
  if (who === null || !isWord(t[i + 2], 'has', 'gains', 'have', 'gain')) return null;
  const q = quoted(t, i + 3, c);
  if (!q) return null;
  const nested = c.compileQuoted(q.v);
  const a = nested[0];
  if (nested.length !== 1 || !a || a.kind !== 'triggered' || a.conf !== 'understood' || a.optional || a.ifCond || a.limit || a.zone) return null;
  const w = a.when;
  if (w.whose !== 'your' || w.or || w.player || !OWN_EVENTS.includes(w.ev)) return null;
  const steps: StepIR[] = [];
  for (const s of a.effect.steps) {
    if (!OWN_STEPS.includes(s.op) || !('who' in s) || s.who !== 'you' || !('n' in s) || typeof s.n !== 'number' || Object.keys(s).some((k) => !['op', 'who', 'n'].includes(k))) return null;
    steps.push({ ...s, who: 'thatPlayer' } as StepIR);
  }
  if (steps.length === 0) return null;
  return { v: { kind: 'triggered', when: { ...w, whose: 'each', player: who }, optional: false, effect: { steps } }, i: q.i };
};
