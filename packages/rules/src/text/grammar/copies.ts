// Copies as cards write them (CR 707), storm and cascade:
//  - "copy target instant or sorcery spell", "copy that spell", "copy it twice", "copy it for each
//    spell cast before it this turn" (CR 707.10), and "You may choose new targets for the copy"
//    after it (CR 707.10c), folded into the instruction it speaks of (foldCopies);
//  - "they may copy this spell and may choose a new target for that copy": the copy is the other
//    player's;
//  - "create a token that's a copy of ..., except it isn't legendary / it's a 1/1 / it's a Spirit
//    in addition to its other types / it has haste" (CR 707.9), also "a token copy of" and
//    "three tokens that are copies of";
//  - "Storm" (CR 702.40) as a keyword line (copyKeywords.ts);
//  - "Legendary spells you cast have cascade" and "as you cast spells from your hand this turn,
//    they gain cascade" (CR 702.85).
// effect.ts, keyword.ts and compile.ts each list theirs with one line.
//
// Left unread on purpose: "except it's a Food artifact and loses all creature types" (whether it
// stays a creature is not said) and a copy "for each" of anything but the storm count. ("Becomes a
// copy of" is read in becomeCopy.ts, "enter as a copy of" in enterCopy.ts.)
import type { AbilityIR, ObjectFilter, PlayerRef, Quantity, Ref, StepIR, TriggerIR } from '../../ir.js';
import type { CardType, Modification } from '../../state.js';
import type { P, Steps } from './kit.js';
import { alt, lazy, lit, longest, many, map, not, opt, punct, seq, tok, word, andBetween } from './kit.js';
import { filterPhrase, sortFilter } from './filter.js';
import { amount } from './quantity.js';
import { counterKind } from './counterWords.js';
import { forEachFirst } from './forEachFirst.js';
import { forEachThisWay } from './thisWay.js';
import { player } from './player.js';
import { objectRef, target } from './target.js';
import { besidesTypes, colorWord, subtypeWord } from './vocab.js';
import { clause, granted } from './effect.js';

// ---------------------------------------------------------------------------------------------
// Copying a spell
// ---------------------------------------------------------------------------------------------

/** The spell an instruction copies: a target on the stack, the spell the event was about, or the spell itself. */
const spellRef: P<Ref> = alt<P<Ref>[]>(
  map(target, (r) => (r.t === 'target' && r.req.what === 'object' && r.req.filter?.zone === 'stack' && r.req.min === 1 && r.req.max === 1 ? r : null)),
  // Of either event: effects/copies.ts takes the ability where there is one.
  map(lit('that spell or ability'), () => ({ t: 'it' as const })),
  // (Named: after "you may discard a card. If you do, copy that spell" the last thing spoken of is a card; settleThat.ts.)
  map(alt(lit('that spell'), word('it')), () => ({ t: 'it' as const, noun: 'spell' as const })),
  map(lit('that ability'), () => ({ t: 'bound' as const, name: 'setOff' })),
  map(alt(lit('this spell'), lit('~')), () => ({ t: 'self' as const })),
);

/** How many copies: "twice", "three times", or the storm count (the binding triggers.ts gives a cast trigger). */
const howOften: P<Quantity> = alt<P<Quantity>[]>(
  map(word('twice'), () => 2),
  map(lit("for each time you've cast your commander from the command zone this game"), () => ({ commanderCasts: 'you' as const })),
  map(seq(amount, word('times')), ([n]) => (typeof n === 'number' || (typeof n === 'object' && 'x' in n && Object.keys(n).length === 1) ? n : null)),
  // "For each other instant and sorcery spell you've cast before it this turn", "... you've cast this turn": of a cast trigger, which knows the spell.
  map(seq(lit('for each other'), filterPhrase, lit("you've cast"), opt(lit('before it')), lit('this turn')), ([, f, , before]) => {
    const { zone, ...rest } = f.f;
    return zone !== 'stack' || rest.controller !== undefined || rest.other ? null : { turned: 'cast' as const, filter: sortFilter(rest), who: 'you' as const, butIt: before ? 'before' as const : true as const };
  }),
  map(seq(lit('for each'), opt(word('other')), word('spell'), opt(lit('that was')), lit('cast before it this turn')), () => ({ bound: 'castBefore' })),
);

const theCopy = alt(lit('the copy'), lit('the copies'), lit('that copy'), lit('those copies'), lit('each copy'), lit('any of the copies'), lit('any number of the copies'));
const newTargets = seq(lit('choose'), alt(lit('new targets'), lit('a new target')), word('for'), theCopy);

const copyStep = (what: Ref, n: Quantity | undefined, more: { newTargets?: true; by?: PlayerRef; optional?: true; except?: Modification[] } = {}): StepIR =>
  ({ op: 'copySpell', what, ...(n !== undefined && n !== 1 ? { n } : {}), ...more });

/** "~'s controller", "that player", "they": the other player who may copy the spell. */
const mayCopy: P<'thatPlayer' | 'controllerOfIt' | 'thatOrController'> = alt<P<'thatPlayer' | 'controllerOfIt' | 'thatOrController'>[]>(
  map(alt(word('they'), lit('that player')), () => 'thatPlayer' as const),
  map(player, (p) => (p === 'controllerOfIt' || p === 'thatOrController' ? p : null)),
);

/** "You may choose new targets for target spell or ability", "... for it" (CR 115.7d): no question first, as every target may be left. */
export const choosesNewTargets: P<Steps> = map(seq(lit('you may choose new targets for'), alt<P<Ref>[]>(
  map(lit('target spell or ability'), () => ({ t: 'target' as const, i: 0, req: { what: 'object' as const, filter: { zone: 'stack' as const }, min: 1, max: 1, orAbility: true as const, text: 'target spell or ability' } })),
  map(target, (r) => (r.t === 'target' && r.req.what === 'object' && r.req.filter?.zone === 'stack' && r.req.min === 1 && r.req.max === 1 ? r : null)),
  map(alt(lit('that spell or ability'), lit('that spell'), word('it')), () => ({ t: 'it' as const })),
)), ([, what]): Steps => [{ op: 'newTargets', what }]);

/** Clauses effect.ts lists (the longest reading of a clause wins there). */
export const copyClauses: P<Steps>[] = [
  map(seq(word('copy'), spellRef, opt(howOften), opt(seq(opt(punct(',')), word('except'), opt(word('that')), lazy(() => spellExceptions)))), ([, what, n, but]): Steps | null => {
    if (but && what.t === 'bound') return null;
    // The storm count is known only to a trigger of the spell's own casting.
    if (typeof n === 'object' && what.t !== 'it' && what.t !== 'self' && !('commanderCasts' in n) && !('x' in n)) return null;
    return [copyStep(what, n, but ? { except: but[3] } : {})];
  }),
  // "Copy that spell if it targets a permanent or player, and you may choose new targets for the copy".
  map(seq(word('copy'), spellRef, lit('if it targets a permanent or player'), opt(seq(opt(punct(',')), lit('and you may'), newTargets))), ([, what, , again]): Steps | null =>
    (what.t === 'target' ? null : [{ op: 'if', cond: { c: 'spellTargets', what, filter: {}, player: true }, then: { steps: [copyStep(what, undefined, again ? { newTargets: true } : {})] } }])),
  // "they may copy this spell and may choose a new target for that copy": the other player decides, makes and controls the copy.
  map(seq(mayCopy, lit('may copy'), spellRef, opt(seq(word('and'), opt(word('they')), opt(word('may')), newTargets))), ([by, , what, again]): Steps =>
    [copyStep(what, undefined, { by, optional: true, ...(again ? { newTargets: true as const } : {}) })]),
  // "That player copies it and may choose new targets for the copy" (CR 707.10c): the copy is theirs.
  map(seq(lit('that player copies'), spellRef, opt(seq(word('and'), opt(word('they')), word('may'), newTargets))), ([, what, again]): Steps | null =>
    (what.t === 'target' ? null : [copyStep(what, undefined, { by: 'thatPlayer', ...(again ? { newTargets: true as const } : {}) })])),
  // Token copies with exceptions (below).
  lazy(() => copyEach),
  lazy(() => copyOfChosen),
  lazy(() => copyOfOwn),
  lazy(() => copyForOthers),
  lazy(() => copyForEachOpponent),
  lazy(() => tokenCopy),
  // "as you cast spells from your hand this turn, they gain cascade": for the rest of the turn each such spell cascades (CR 702.85a, 603.7b).
  map(seq(lit('as you cast spells from your hand this turn'), opt(punct(',')), alt(lit('they gain cascade'), lit('they have cascade'))), (): Steps =>
    [{ op: 'delayed', when: { ev: 'cast', whose: 'your', from: ['hand'], fromWhose: 'your' }, body: { steps: [{ op: 'cascade', of: { t: 'it' } }] }, dur: 'untilEOT' }]),
];

/** "Each copy targets a different one of those creatures": the things named just before, one for each copy (CR 707.10d). */
const aDifferentOne = seq(lit('each copy targets a different one of'), alt(word('them'), seq(word('those'), many(word('creature', 'creatures', 'permanent', 'permanents', 'player', 'players', 'golem', 'golems', 'spirit', 'spirits'), alt(seq(opt(punct(',')), word('and')), punct(',')), 1))));
const couldTarget = seq(alt(lit('that the spell'), lit('that that spell'), lit('that it'), lit('that spell'), lit('that ability'), lit('the spell')), lit('could target'));
const copiesIt: P<'thatPlayer' | undefined> = alt(map(word('copy'), () => undefined), map(lit('that player copies'), () => 'thatPlayer' as const));
/**
 * "Copy that spell for each other creature you control that the spell could target. Each copy targets a different one
 * of those creatures" (CR 707.10d), and "copy that spell. The copy targets ~" (CR 707.10e).
 */
export const copyAimed: P<Steps> = alt<P<Steps>[]>(
  map(seq(copiesIt, spellRef, lit('for each other'), filterPhrase, opt(seq(word('or'), word('player'))), opt(lit('they control')), couldTarget, punct('.'), aDifferentOne), ([by, what, , f, players, theirs]): Steps | null => {
    if (f.plural || (f.f.zone !== undefined && f.f.zone !== 'battlefield') || (f.f.controller !== undefined && (theirs !== undefined || f.f.controller !== 'you')) || (by === undefined && theirs !== undefined) || (by !== undefined && f.f.controller !== undefined)) return null;
    return [{ op: 'copySpell', what, ...(by ? { by } : {}), aim: { each: theirs ? { ...f.f, controller: 'thatPlayer' } : f.f, ...(players ? { players: true as const } : {}) } }];
  }),
  map(seq(opt(lit('you may')), word('copy'), spellRef, punct('.'), lit('the copy targets'), alt<P<Ref>[]>(map(lit('~'), () => ({ t: 'self' as const })), map(alt(lit('that token'), lit('the token')), () => ({ t: 'it' as const })))), ([may, , what, , , at]): Steps =>
    [{ op: 'copySpell', what, ...(may ? { optional: true as const } : {}), aim: { at } }]),
);

/** "Copy that spell if it targets a permanent or player .... If you don't copy a spell this way, draw a card.": what happens instead of the copying. */
export const copyOrElse: P<Steps> = map(
  seq(lazy(() => longest(...copyClauses)), punct('.'), lit("if you don't copy a spell this way"), opt(punct(',')), lazy(() => clause)),
  ([[s], , , , then]): Steps | null => (s?.op !== 'if' || s.then.steps[0]?.op !== 'copySpell' || then.some((x) => x.op === 'manual') ? null : [{ ...s, otherwise: { steps: then } }]),
);

const NEW_TARGETS_WORDS = /^(?:(?:you|they) (?:may|can) )?choose (?:new targets|a new target) for (?:the copy|the copies|that copy|those copies|each copy|any of the copies|any number of the copies)\.?$/i;

/** The copySpell an instruction list ends in, however deep in "you may" and "if": with f applied, or null. */
function amendCopy(steps: readonly StepIR[], f: (s: Extract<StepIR, { op: 'copySpell' }>) => StepIR): StepIR[] | null {
  const last = steps[steps.length - 1];
  if (!last) return null;
  const put = (s: StepIR): StepIR[] => [...steps.slice(0, -1), s];
  if (last.op === 'copySpell') return put(f(last));
  // "Copy target spell, then return it to its owner's hand. You may choose new targets for the copy."
  if (last.op === 'returnToHand' && steps[steps.length - 2]?.op === 'copySpell') { const before = amendCopy(steps.slice(0, -1), f); return before ? [...before, last] : null; }
  if (last.op === 'may' && !last.ifYouDo && !last.whenYouDo && !last.ifYouDont) { const inner = amendCopy(last.body.steps, f); return inner ? put({ ...last, body: { steps: inner } }) : null; }
  if (last.op === 'delayed' && last.when.ev === 'cast') { const inner = amendCopy(last.body.steps, f); return inner ? put({ ...last, body: { steps: inner } }) : null; }
  // "Copy target spell. If ~ was cast from a graveyard, copy that spell twice instead.": either way.
  if (last.op === 'if' && last.otherwise) {
    const then = amendCopy(last.then.steps, f);
    const otherwise = amendCopy(last.otherwise.steps, f);
    return then && otherwise ? put({ ...last, then: { steps: then }, otherwise: { steps: otherwise } }) : null;
  }
  // "Its controller may discard a card. If they do, they may copy ~.", "You may tap three untapped creatures you control. If you do, copy that spell."
  if (last.op === 'may' && last.ifYouDo && !last.whenYouDo && !last.ifYouDont) { const inner = amendCopy(last.ifYouDo.steps, f); return inner ? put({ ...last, ifYouDo: { steps: inner } }) : null; }
  if (last.op === 'if' && !last.otherwise) { const inner = amendCopy(last.then.steps, f); return inner ? put({ ...last, then: { steps: inner } }) : null; }
  // "That player may pay {2}. If they don't, you may copy that spell. You may choose new targets for the copy."
  if (last.op === 'pay' && !last.then && last.otherwise && !last.each) { const inner = amendCopy(last.otherwise.steps, f); return inner ? put({ ...last, otherwise: { steps: inner } }) : null; }
  // "If you win the flip, copy that spell. You may choose new targets for the copy.": the one of the two that copies.
  if (last.op === 'flip' && last.n === undefined && !last.untilLost) {
    const [win, lose] = [last.win, last.lose].map((e) => (e ? amendCopy(e.steps, f) : null));
    return win && !lose ? put({ ...last, win: { steps: win } }) : lose && !win ? put({ ...last, lose: { steps: lose } }) : null;
  }
  if (last.op === 'pay' && last.then && !last.otherwise && !last.each) { const inner = amendCopy(last.then.steps, f); return inner ? put({ ...last, then: { steps: inner } }) : null; }
  return null;
}

/** "Its controller may pay {R}{R}. If they do, they may copy ~": the one who was offered it copies (CR 608.2c). */
const copiedBy = (then: { steps: StepIR[] } | undefined, who: PlayerRef): { steps: StepIR[] } | undefined =>
  (then && who !== 'you' ? { steps: then.steps.map((s) => (s.op === 'copySpell' && s.by === 'thatPlayer' ? { ...s, by: who } : s)) } : then);

/**
 * What effect.ts does last with the instructions it read:
 *  - "You may choose new targets for the copy." after an instruction that copies a spell is no
 *    instruction of its own: the copy before it gets newTargets (CR 707.10c);
 *  - "... may pay {2}. If they do, A. Otherwise, B." with B the last instruction: B is what happens
 *    when the payment is not made (CR 118.12).
 * Anything else is left as it was read. whole: the words of the effect, for the one case below.
 */
export function foldCopies(steps: StepIR[], whole?: string): StepIR[] {
  // "... a copy of X, except <words not read>": a plain copy would be made and the exception left
  // to the players afterwards, when it may decide what the token is as it enters (CR 707.9b). The
  // whole effect is the players' instead.
  if (whole !== undefined) {
    for (const [i, s] of steps.entries()) {
      const next = steps[i + 1];
      if (s.op === 'token' && s.spec.copyOf !== undefined && next?.op === 'manual' && (s.spec.except !== undefined || /^[,\s]*except\b/i.test(next.text))) return [{ op: 'manual', text: whole }];
    }
  }
  const inside = (e: { steps: StepIR[] } | undefined): { steps: StepIR[] } | undefined => (e === undefined ? undefined : { steps: foldCopies(e.steps) });
  const drop = <T extends object>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;
  let out: StepIR[] = [];
  for (const raw of steps) {
    const s: StepIR = raw.op === 'may' ? drop({ ...raw, body: { steps: foldCopies(raw.body.steps) }, ifYouDo: copiedBy(inside(raw.ifYouDo), raw.who), ifYouDont: inside(raw.ifYouDont) })
      : raw.op === 'pay' ? drop({ ...raw, then: copiedBy(inside(raw.then), raw.who), otherwise: inside(raw.otherwise) })
        : raw.op === 'flip' ? drop({ ...raw, win: inside(raw.win), lose: inside(raw.lose) })
          : raw.op === 'if' ? drop({ ...raw, then: { steps: foldCopies(raw.then.steps) }, otherwise: inside(raw.otherwise) })
          : raw.op === 'delayed' ? { ...raw, body: { steps: foldCopies(raw.body.steps) } }
            : raw;
    const said = s.op === 'may' && s.who === 'you' && !s.ifYouDo && !s.whenYouDo && !s.ifYouDont && s.body.steps.length === 1 && s.body.steps[0]?.op === 'manual' ? s.body.steps[0].text
      : s.op === 'manual' ? s.text : null;
    if (said !== null && NEW_TARGETS_WORDS.test(said.trim())) {
      // "They" are the other player who may copy the spell, and nobody else.
      const they = /^they/i.test(said.trim());
      let meant = true;
      const amended = amendCopy(out, (c) => { if (they !== (c.by !== undefined)) meant = false; return { ...c, newTargets: true }; });
      if (!meant) { out.push(s); continue; }
      if (amended) { out = amended; continue; }
    }
    // "Copy it. The copy isn't legendary."
    if (s.op === 'manual' && NOT_LEGENDARY.test(s.text.trim())) {
      const amended = amendCopy(out, (c) => ({ ...c, except: [...(c.except ?? []), { k: 'removeTypes', supertypes: ['legendary'], types: [], subtypes: [] }] }));
      if (amended) { out = amended; continue; }
    }
    // "Copy target spell, then return it to its owner's hand": "it" is the spell that was copied.
    const copied = out[out.length - 1];
    if (s.op === 'returnToHand' && s.what.t === 'it' && copied?.op === 'copySpell' && copied.what.t === 'target') { out = [...out.slice(0, -1), { ...copied, thenReturn: true }]; continue; }
    out.push(s);
  }
  // "Otherwise, B." after a payment with its "if they do".
  const n = out.length;
  const pay = out[n - 3];
  const word_ = out[n - 2];
  const other = out[n - 1];
  if (n >= 3 && pay && pay.op === 'pay' && pay.then && !pay.otherwise && !pay.each && word_?.op === 'manual' && /^otherwise[,.]?$/i.test(word_.text.trim()) && other && other.op !== 'manual') {
    out = [...out.slice(0, n - 3), { ...pay, otherwise: { steps: [other] } }];
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// A token that is a copy, with exceptions (CR 707.9)
// ---------------------------------------------------------------------------------------------

const copyHead: P<Quantity> = alt<P<Quantity>[]>(
  map(alt(lit("a token that's a copy of"), lit('a token that is a copy of'), lit('a token copy of'), lit('a copy token of')), () => 1),
  map(seq(amount, alt(lit('tokens that are copies of'), lit('token copies of'))), ([n]) => n),
);

// (Alone it goes on from the exception before it: "it isn't legendary, is an artifact in addition to its other types, and has myriad".)
const isOne = alt(lit("it's"), lit('it is'), lit('the token is'), lit('the copy is'), word('is'));
const isMany = alt(lit('the copies are'), lit("they're"), lit('they are'), lit('the tokens are'));
const is = alt(isOne, isMany);
/** The same with the subject said once: "except it isn't legendary and is a Mutant in addition to its other types". */
const isToo = alt(is, word('is', 'are'));
const has = seq(opt(alt(word('it', 'they'), lit('the token'), lit('the tokens'))), word('has', 'have', 'gains', 'gain'));
const ptNumbers: P<[number, number]> = tok((tk) => (tk.k === 'pt' && /^\d+$/.test(tk.p) && /^\d+$/.test(tk.t) ? [Number(tk.p), Number(tk.t)] as [number, number] : null));
const CARD_TYPE_WORDS: readonly CardType[] = ['artifact', 'creature', 'enchantment', 'land'];

/** "a Spirit", "an artifact", "a Zombie Soldier": card types and subtypes a copy is as well. */
const moreTypes: P<{ types: CardType[]; subtypes: string[] }> = (t, i, c) => {
  const types: CardType[] = [];
  const subtypes: string[] = [];
  let at = i;
  for (;;) {
    const tk = t[at];
    const type = tk && tk.k === 'word' ? CARD_TYPE_WORDS.find((x) => x === tk.w || x + 's' === tk.w) : undefined;
    if (type) { types.push(type); at++; continue; }
    const sub = subtypeWord(c.ownSubtypes)(t, at, c);
    if (!sub || sub.v.plural) break;
    subtypes.push(sub.v.subtype);
    at = sub.i;
  }
  return types.length + subtypes.length > 0 ? { v: { types, subtypes }, i: at } : null;
};

/** One exception. Each is read whole or the instruction is not read at all. */
export const exception: P<Modification> = alt<P<Modification>[]>(
  map(alt(
    lit("it isn't legendary if the spell is legendary"), lit("the copy isn't legendary"), lit('the copy is not legendary'), lit("the copies aren't legendary"), lit('the copies are not legendary'),
    lit("it isn't legendary"), lit('it is not legendary'), lit("it's not legendary"), lit("the token isn't legendary"), lit('the token is not legendary'),
    lit("they aren't legendary"), lit('they are not legendary'), lit("they're not legendary"), lit("the tokens aren't legendary"), lit('the tokens are not legendary'),
  ), (): Modification => ({ k: 'removeTypes', supertypes: ['legendary'], types: [], subtypes: [] })),
  // "it's a legendary Elf in addition to its other types"
  map(seq(is, word('legendary'), opt(besidesTypes)), (): Modification => ({ k: 'addTypes', supertypes: ['legendary'], types: [], subtypes: [] })),
  map(seq(is, many(colorWord, word('and'), 1), lit('in addition to (its|their) other colors')), ([, colors]): Modification => ({ k: 'addColors', colors })),
  // "it's white" and no more: that colour instead of the ones it has (CR 105.3).
  map(seq(is, many(colorWord, word('and'), 1), (t, i) => (t[i] === undefined || t[i]?.k === 'punct' || (t[i]?.k === 'word' && (t[i] as { w: string }).w === 'and') ? { v: true, i } : null)), ([, colors]): Modification => ({ k: 'setColors', colors })),
  map(seq(isToo, opt(word('a', 'an')), opt(word('legendary')), moreTypes, besidesTypes), ([, , legendary, ts]): Modification =>
    ({ k: 'addTypes', supertypes: legendary === undefined ? [] : ['legendary'], types: ts.types, subtypes: ts.subtypes })),
  // "it's an artifact", "it's an enchantment and loses all other card types": that one only, its supertypes stay (CR 205.1a).
  map(seq(is, word('a', 'an'), word('artifact', 'enchantment'), not(word('creature', 'artifact', 'enchantment', 'land', 'in', 'with', 'token')), opt(seq(opt(punct(',')), word('and'), opt(word('it')), lit('loses all other card types')))), ([, , type]): Modification =>
    ({ k: 'setTypes', supertypes: null, types: [type as CardType], subtypes: null })),
  map(alt(lit('it has no mana cost'), lit('they have no mana cost')), (): Modification => ({ k: 'noManaCost' })),
  map(seq(has, lazy(() => granted)), ([, abilities]): Modification => ({ k: 'addAbilities', abilities: abilities as AbilityIR[] })),
);

/** "it's a 1/1" and nothing more: for the permanent that becomes a copy (becomeCopy.ts). */
export const sizeException: P<Modification> = map(seq(is, opt(word('a', 'an')), ptNumbers), ([, , [p, tg]]): Modification => ({ k: 'setPT', power: p, toughness: tg }));

/**
 * "it's a 3/3", or "it's a 3/3 Dragon with flying and devoid": the subtypes said take the place of
 * the creature types it copies, its card types stay (CR 205.1a, 707.9b).
 */
const numbered: P<Modification[]> = map(
  seq(is, opt(word('a', 'an')), ptNumbers, opt(many(colorWord, word('and'), 1)), opt(seq(moreTypes, not(lit('in addition')))), opt(seq(word('with'), lazy(() => granted)))),
  ([, , [p, tg], colors, ts, w]): Modification[] | null => (ts && ts[0].types.some((x) => x !== 'creature') ? null : [
    { k: 'setPT', power: p, toughness: tg },
    // "a 4/4 black Zombie": no other colour either (CR 105.3).
    ...(colors ? [{ k: 'setColors' as const, colors }] : []),
    ...(ts && ts[0].subtypes.length > 0 ? [{ k: 'setTypes' as const, supertypes: null, types: null, subtypes: ts[0].subtypes, creatureTypes: true as const }] : []),
    ...(w ? [{ k: 'addAbilities' as const, abilities: w[1] as AbilityIR[] }] : []),
  ]),
);
/** "it's a 3/3 black Zombie creature in addition to its other types": that size and colour, and those types as well (CR 707.9b). */
export const sizedAsWell: P<Modification[]> = map(
  seq(is, opt(word('a', 'an')), ptNumbers, opt(many(colorWord, word('and'), 1)), moreTypes, opt(seq(word('with'), lazy(() => granted))),
    alt(map(besidesTypes, () => false), map(lit('in addition to (its|their) other colors and types'), () => true))),
  ([, , [p, tg], colors, ts, w, both]): Modification[] | null => (both && !colors ? null : [
    { k: 'setPT', power: p, toughness: tg },
    // "... in addition to its other colors and types": that colour as well.
    ...(colors ? [{ k: both ? 'addColors' as const : 'setColors' as const, colors }] : []),
    { k: 'addTypes', supertypes: [], types: ts.types, subtypes: ts.subtypes },
    ...(w ? [{ k: 'addAbilities' as const, abilities: w[1] as AbilityIR[] }] : []),
  ]),
);

const exceptions: P<Modification[]> = map(many(alt<P<Modification[]>[]>(sizedAsWell, numbered, map(exception, (m) => [m])), andBetween, 1), (l) => l.flat());

/** Of the copy of a spell, also "the copy is red" (CR 105.3). */
const spellExceptions: P<Modification[]> = alt(exceptions, map(seq(lit('the copy is'), colorWord), ([, c]): Modification[] => [{ k: 'setColors', colors: [c] }]));
const NOT_LEGENDARY = /^the cop(?:y isn't|ies aren't) legendary\.?$/i;

/** "For each token you control, create a token that's a copy of that permanent": one of each, all at once (CR 707.2). */
/** "Choose any number of target creatures you control. For each of them, create a token that's a copy of that creature, except it has haste." */
const copyOfChosen: P<Steps> = map(
  seq(lit('for each of them'), opt(punct(',')), word('create'), alt(lit('a tapped'), word('a')), alt(lit("token that's a copy of it"), lit("token that's a copy of that creature"), lit("token that's a copy of that permanent")), opt(seq(opt(punct(',')), word('except'), exceptions))),
  ([, , , lead, , except]): Steps => [{ op: 'token', n: 1, every: true, ...(lead === 'a' ? {} : { tapped: true as const }), spec: { colors: [], supertypes: [], types: [], subtypes: [], abilities: [], copyOf: { t: 'it' }, ...(except ? { except: { mods: except[2] } } : {}) } }],
);

/** What there is one copy of each of: "each creature you control", "each creature target player controls", "each card exiled this way", "each of X target permanents". */
const eachThing: P<Ref> = alt<P<Ref>[]>(
  map(seq(lit('for each of'), target), ([, r]) => (r.t === 'target' && r.req.what === 'object' && r.req.max !== 1 ? r : null)),
  map(forEachThisWay, (q) => (typeof q === 'object' && 'result' in q && q.result === 'exiled' && q.by === undefined && Object.keys(q).every((k) => k === 'result' || k === 'filter') ? { t: 'result' as const, of: 'exiled' as const, ...(q.filter ? { only: q.filter } : {}) } : null)),
  map(seq(word('for'), objectRef), ([, r]) => (r.t === 'each' && (r.of === undefined || r.of.t === 'target') && r.by === undefined ? { ...r, filter: sortFilter(r.filter) } : r.t === 'result' && r.of === 'exiled' ? r : null)),
  map(seq(lit('for each'), filterPhrase), ([, f]) => ({ t: 'each' as const, filter: sortFilter(f.f) })),
);
const copyEach: P<Steps> = map(
  seq(eachThing, opt(punct(',')), word('create'), alt<P<{ n: Quantity; attacking: boolean }>[]>(
    map(lit("a tapped and attacking token that's a copy of"), () => ({ n: 1, attacking: true })),
    map(lit("a token that's a copy of"), () => ({ n: 1, attacking: false })),
    map(seq(amount, lit('tokens that are copies of')), ([n]) => ({ n, attacking: false })),
  ), alt(map(lit('that (permanent|token|creature|artifact|enchantment|land|card)'), () => false), map(word('it'), () => true)), opt(seq(opt(punct(',')), word('except'), exceptions))),
  // Bare "it" is each of them only where nothing else can be meant: noted, and settleThat.ts decides.
  ([of, , , { n, attacking }, it, except]): Steps | null => (it && of.t === 'target' ? null : [{ op: 'token', n, ...(of.t === 'each' ? {} : { every: true as const }), ...(attacking ? { tapped: true as const, attacking: true as const } : {}), spec: {
    colors: [], supertypes: [], types: [], subtypes: [], abilities: [], copyOf: it && of.t === 'each' ? { ...of, saidIt: true as const } : of, ...(except ? { except: { mods: except[2] } } : {}) } }]),
);

/** "For each other opponent, create a token that's a copy of ~ tapped and attacking that player, except it isn't legendary" (CR 508.4). */
const copyForOthers: P<Steps> = map(
  seq(lit('for each other opponent'), punct(','), word('create'), lit("a token that's a copy of ~ tapped and attacking that player"), punct(','), word('except'), exceptions),
  ([, , , , , , mods]): Steps => [{ op: 'token', n: 1, tapped: true, attacking: true, attackingPlayer: true, eachOpponent: true, otherOpponents: true, spec: { colors: [], supertypes: [], types: [], subtypes: [], abilities: [], copyOf: { t: 'self' }, except: { mods } } }],
);

/**
 * "Destroy target creature. If it dies this way, its controller creates two copies of it at half its
 * size, rounded up" (CR 707.9b), in the words of the card.
 */
const halfCopies: P<Steps> = map(
  seq(lit('destroy'), objectRef, punct('.'), lit('if that creature dies this way'), punct(','), lit('its controller creates two tokens that are copies of that creature'), punct(','),
    lit("except their power is half that creature's power and their toughness is half that creature's toughness"), punct('.'), lit('round up each time')),
  ([, what]): Steps | null => (what.t === 'target' ? [
    { op: 'destroy', what },
    { op: 'if', cond: { c: 'result', of: 'died' }, then: { steps: [{ op: 'token', n: 2, under: 'controllerOfIt', spec: { colors: [], supertypes: [], types: [], subtypes: [], abilities: [], copyOf: { t: 'result', of: 'died' }, except: { mods: [], halve: true } } }] } },
  ] : null),
);

/** "Create a token that's a copy of target token you control, two of them if it is a Squirrel": in one step, both sentences together. */
const copyMoreIf: P<Steps> = map(
  seq(word('create'), lit("a token that's a copy of"), objectRef, punct('.'), lit('if that token is'), word('a', 'an'), subtypeWord([]), punct(','), lit('instead create two tokens that are copies of it')),
  ([, , what, , , , sub]): Steps | null => {
    if (what.t !== 'target') return null;
    const make = (n: number): { steps: Steps } => ({ steps: [{ op: 'token', n, spec: { colors: [], supertypes: [], types: [], subtypes: [], abilities: [], copyOf: what } }] });
    return [{ op: 'if', cond: { c: 'is', what, filter: { subtypes: [sub.subtype] } }, then: make(2), otherwise: make(1) }];
  },
);

/** The copy rules of several sentences: the two above, and a copy with the sentence after it: "The tokens enter tapped and attacking.", and with a count said first (forEachFirst.ts). */
const entersLater: P<Steps> = map(lazy(() => tokenCopy), (s) => (s[0]?.op === 'token' && s[0].tapped ? s : null));
export const copiesAcross: P<Steps> = alt(halfCopies, copyMoreIf, entersLater, lazy(() => forEachFirst(entersLater)));

/** "create a token that's a copy of target creature, except it isn't legendary and it's a 1/1". */
const entersHow: P<{ tapped: true; attacking?: true }> = map(seq(word('tapped'), opt(lit('and attacking'))), ([, a]) => ({ tapped: true as const, ...(a ? { attacking: true as const } : {}) }));
/** "It enters with an additional +1/+1 counter on it": said of the token as it is created, after any other exception (CR 122.6, 707.9). */
const oneMore: P<{ kind: string; n: number }> = map(seq(lit('it enters with an additional'), counterKind, lit('counter on it')), ([, kind]) => ({ kind, n: 1 }));
/** What a token is a copy of; also what was given up to pay for the ability, as it last was (CR 608.2h, 707.2). */
const copied: P<Ref> = alt(objectRef,
  // "One of them": of those the event was about (CR 608.2d).
  map(alt(lit('one of them'), lit('one of those (creatures|tokens|permanents|artifacts)')), (): Ref => ({ t: 'oneOf', of: { t: 'it' } })),
  // "a copy of a creature card exiled with ~" (CR 607.2a): one of them, chosen as it is done (CR 608.2d).
  map(seq(word('a', 'an'), filterPhrase), ([, f]): Ref | null => {
    const { zone: _z, linkedTo, ...only } = f.f;
    return f.plural || linkedTo !== 'exiled' ? null : { t: 'oneOf', of: { t: 'linked', key: 'exiled', ...(Object.keys(only).length > 0 ? { only } : {}) } };
  }),
  map(lit('the sacrificed (creature|artifact|permanent|enchantment|token)'), (): Ref => ({ t: 'bound', name: 'sacrificed' })));
const copyExceptions: P<{ mods?: Modification[]; enters?: { kind: string; n: number } }> = alt<P<{ mods?: Modification[]; enters?: { kind: string; n: number } }>[]>(
  map(oneMore, (enters) => ({ enters })),
  map(seq(exceptions, opt(punct(',')), word('and'), oneMore), ([mods, , , enters]) => ({ mods, enters })),
  map(exceptions, (mods) => ({ mods })),
);
const tokenCopy: P<Steps> = map(
  seq(word('create', 'creates'), alt(
    map(copyHead, (n) => ({ n, how: {} })),
    // "a tapped and attacking token that's a copy of another target creature" (CR 508.4).
    map(seq(word('a'), entersHow, lit("token that's a copy of")), ([, how]) => ({ n: 1 as Quantity, how })),
    map(seq(amount, entersHow, lit('tokens that are copies of')), ([n, how]) => ({ n, how })),
  ), copied, opt(seq(opt(punct(',')), word('except'), copyExceptions)), opt(seq(punct('.'), lit('the (token|tokens) (enters|enter)'), lazy(() => entersSo)))),
  ([, { n, how }, of, except, after]): Steps => [{
    op: 'token', n, ...how, ...(after ? after[2] : {}), ...(except?.[2].enters ? { enters: except[2].enters } : {}),
    spec: { colors: [], supertypes: [], types: [], subtypes: [], abilities: [], copyOf: of, ...(except?.[2].mods ? { except: { mods: except[2].mods } } : {}) },
  }],
);

/** "For each opponent, create a tapped token that's a copy of the exiled card attacking that opponent" (CR 508.4): one for each, each attacking its own. */
const copyForEachOpponent: P<Steps> = map(
  seq(lit('for each opponent'), punct(','), word('create'), lit("a tapped token that's a copy of"), copied, lit('attacking that (player|opponent)')),
  ([, , , , of]): Steps => [{ op: 'token', n: 1, tapped: true, attacking: true, attackingPlayer: true, eachOpponent: true, spec: { colors: [], supertypes: [], types: [], subtypes: [], abilities: [], copyOf: of } }],
);

/** "The token enters tapped and attacking that player": the one the event is about. */
const entersSo: P<{ tapped: true; attacking?: true; attackingWho?: 'thatPlayer' }> = map(seq(entersHow, opt(lit('that (player|opponent)'))), ([how, that]) => (that === undefined ? how : how.attacking ? { ...how, attackingWho: 'thatPlayer' as const } : null));

/** "Create a token that's a copy of a non-Saga token you control": one of yours, chosen as the effect resolves (CR 608.2d), no target. */
const copyOfOwn: P<Steps> = map(
  seq(word('create'), lit("a token that's a copy of"), word('a', 'an'), filterPhrase, opt(seq(opt(punct(',')), word('except'), exceptions))),
  ([, , , f, except]): Steps | null => {
    if (f.plural || f.f.controller !== 'you' || (f.f.zone !== undefined && f.f.zone !== 'battlefield')) return null;
    const { controller: _c, ...filter } = f.f;
    return [{ op: 'chooses', who: 'you', filter, n: 1 }, { op: 'token', n: 1, spec: { colors: [], supertypes: [], types: [], subtypes: [], abilities: [], copyOf: { t: 'it' }, ...(except ? { except: { mods: except[2] } } : {}) } }];
  },
);

// ---------------------------------------------------------------------------------------------
// Cascade given to spells
// ---------------------------------------------------------------------------------------------

/**
 * "Legendary spells you cast have cascade" (CR 702.85a). Each such spell has the ability "when
 * you cast this spell, cascade"; the engine carries that out as a trigger of the permanent that
 * says so, for each spell that fits as it is cast: the same instructions at the same moment, by
 * the same player. (What differs: the ability on the stack has the permanent as its source, not
 * the spell.) The filter is read whole or the line is not read.
 */
export const spellsHaveCascade: P<{ kind: 'triggered'; when: TriggerIR; optional: false; effect: { steps: StepIR[] } }> = map(
  seq(filterPhrase, lit('you cast'), word('have', 'has', 'gain', 'gains'), word('cascade'), opt(lit('while ~ is on the battlefield'))),
  ([f]) => {
    if (f.f.zone !== 'stack' || !f.plural) return null;
    const filter: ObjectFilter = { ...f.f };
    delete filter.zone;
    const when: TriggerIR = { ev: 'cast', whose: 'your', ...(Object.keys(filter).length > 0 ? { filter: sortFilter(filter) } : {}) };
    return { kind: 'triggered' as const, when, optional: false as const, effect: { steps: [{ op: 'cascade', of: { t: 'it' } } as StepIR] } };
  },
);
