// Token specifications from text: "two 1/1 white Soldier creature tokens with flying", "a
// Treasure token", "a 2/2 red Dragon creature token named Ember with \"...\"" (CR 111.4, 111.10).
import type { Color } from '@proxytable/shared';
import type { AbilityIR, EffectIR, ObjectFilter, Quantity, Ref, StepIR, TokenSpec } from '../../ir.js';
import { keywordAbility } from '../../ir.js';
import { ofGiver } from '../settleGiver.js';
import type { CardType, Supertype } from '../../state.js';
import { tokenBaseName } from '../../tokenDefs.js';
import type { P } from './kit.js';
import { ahead, alt, lit, many, map, not, opt, punct, seq, tok, word } from './kit.js';
import { keywordList, keywordRead } from './keyword.js';
import { cardName } from './named.js';
import { objectRef } from './target.js';
import { count, forEach, quantityPhrase, thatMany, withForEach } from './quantity.js';
import { PLAIN_KEYWORDS, RULES_WORDS, colorWord, keywordName, singular, subtype, titleCase } from './vocab.js';

/** The predefined tokens of CR 111.10 the compiler knows by name. */
export const PREDEFINED_TOKENS: readonly string[] = ['Treasure', 'Food', 'Clue', 'Blood', 'Gold', 'Powerstone', 'Map', 'Junk', 'Shard', 'Mutagen', 'Incubator', 'Lander', 'Vibranium', 'Heartwood', 'Walker'];

export interface TokenRead { spec: TokenSpec; n: Quantity; tapped?: true; attacking?: true; attackingPlayer?: true; attackingWho?: 'defendingPlayer' | 'thatPlayer'; attachTo?: Ref; blocking?: Ref }

const tokenWord = word('token', 'tokens');

const predefined: P<string> = tok((tk) => {
  if (tk.k !== 'word') return null;
  const s = titleCase(singular(tk.w).w);
  return PREDEFINED_TOKENS.includes(s) ? s : null;
});

const colorList: P<Color[]> = alt<P<Color[]>[]>(
  map(word('colorless'), () => []),
  map(many(colorWord, alt(seq(punct(','), word('and')), punct(','), word('and')), 1), (cs) => cs),
);

const tokenType: P<CardType> = tok((tk) => {
  if (tk.k !== 'word') return null;
  return ['artifact', 'creature', 'enchantment', 'land'].includes(tk.w) ? (tk.w as CardType) : null;
});

const statPart = (s: string): Quantity | null => (s === 'X' ? { x: true } : /^\d+$/.test(s) ? Number(s) : null);

const pt: P<[Quantity, Quantity]> = tok((tk) => {
  if (tk.k !== 'pt') return null;
  const p = statPart(tk.p);
  const t = statPart(tk.t);
  return p === null || t === null ? null : [p, t];
});

/** A capitalised word of a token's name. */
const nameWord: P<string> = tok((tk) => (tk.k === 'word' && /^[A-Z]/.test(tk.raw) && !RULES_WORDS.has(tk.w) ? tk.raw : null));

/** "named Ember Wisp": capitalised words up to "with" or the end. */
export const tokenName: P<string> = map(seq(word('named'), many(alt(nameWord, map(seq(word('of'), opt(word('the')), nameWord), ([, the, w]) => 'of ' + (the ? 'the ' : '') + w)), undefined, 1)), ([, ws]) => ws.join(' '));

/** 'with "Spells you cast cost {2} less to cast" and "{T}: Draw a card."', 'with indestructible, "Equipped creature gets +5/+5," and equip {0}': a list with more than one thing that is no plain keyword. */
const mixedList: P<AbilityIR[]> = (t, i, c) => {
  const r = seq(word('with'), many(alt<P<AbilityIR | string>[]>(
    map(tok((tk) => (tk.k === 'quote' ? tk.text : null)), (text) => text),
    map(keywordName, (k) => (PLAIN_KEYWORDS.has(k) ? keywordAbility(k) : null)),
    map(keywordRead, ({ kw, ...extra }) => (kw === 'equip' || kw === 'ward' ? keywordAbility(kw, extra) : null)),
  ), alt(seq(punct(','), word('and')), punct(','), word('and')), 2))(t, i, c);
  if (!r || !r.v[1].some((x) => typeof x === 'string') || r.v[1].filter((x) => typeof x === 'string' || (x.kind === 'keyword' && (x.kw === 'equip' || x.kw === 'ward'))).length < 2) return null;
  const nested = r.v[1].map((x) => (typeof x === 'string' ? c.compileQuoted(x.replace(/,$/, '.')) : [x]));
  return nested.some((n) => n.length === 0) ? null : { v: nested.flat(), i: r.i };
};

/** "with flying and haste", "with \"...\"", "with flying and \"...\"". */
const withAbilities: P<AbilityIR[]> = (t, i, c) => {
  const mixed = mixedList(t, i, c);
  if (mixed) return mixed;
  // "with crew 2", "with flying and crew 2", 'with toxic 1 and "..."': a keyword that takes a number or a cost, last or before a quoted ability (CR 702.122, 702.6, 702.21, 702.164).
  const costed = seq(word('with'), many(seq(map(keywordName, (k) => (PLAIN_KEYWORDS.has(k) ? k : null)), alt(seq(punct(','), word('and')), punct(','), word('and')))), keywordRead, opt(seq(word('and'), tok((tk) => (tk.k === 'quote' ? tk.text : null)))))(t, i, c);
  if (costed && ['crew', 'saddle', 'equip', 'ward', 'toxic', 'devour', 'annihilator', 'rampage', 'afflict', 'bushido', 'mobilize', 'renown', 'firebending'].includes(costed.v[2].kw)) {
    const { kw, ...extra } = costed.v[2];
    const nested = costed.v[3] ? c.compileQuoted(costed.v[3][1]) : [];
    return costed.v[3] && nested.length === 0 ? null : { v: [...costed.v[1].map(([k]) => keywordAbility(k)), keywordAbility(kw, extra), ...nested], i: costed.i };
  }
  const kws = seq(word('with'), keywordList, opt(seq(opt(punct(',')), word('and'), tok((tk) => (tk.k === 'quote' ? tk.text : null)))))(t, i, c);
  if (kws) {
    const [, ks, q] = kws.v;
    const abilities: AbilityIR[] = ks.map((k) => keywordAbility(k));
    if (q) {
      const nested = c.compileQuoted(q[2]);
      if (nested.length === 0) return null;
      abilities.push(...nested);
    }
    return { v: abilities, i: kws.i };
  }
  // "with firebending 1": a keyword with its number.
  const counted = seq(word('with'), keywordRead)(t, i, c);
  if (counted && counted.v[1].n !== undefined) {
    const { kw, ...extra } = counted.v[1];
    // 'with toxic 1 and "This token can't block."'
    const also = seq(word('and'), tok((tk) => (tk.k === 'quote' ? tk.text : null)))(t, counted.i, c);
    if (!also) return { v: [keywordAbility(kw, extra)], i: counted.i };
    const nested = c.compileQuoted(also.v[1]);
    return nested.length === 0 ? null : { v: [keywordAbility(kw, extra), ...nested], i: also.i };
  }
  const enchants = seq(word('with'), enchantAndMore)(t, i, c);
  if (enchants) return { v: enchants.v[1], i: enchants.i };
  const quoted = seq(word('with'), tok((tk) => (tk.k === 'quote' ? tk.text : null)))(t, i, c);
  if (quoted) {
    const nested = c.compileQuoted(quoted.v[1]);
    if (nested.length === 0) return null;
    // 'with "Equipped creature gets +1/+1" and equip {2}': a keyword with its cost after the quoted ability (CR 702.6).
    const more = seq(word('and'), keywordRead)(t, quoted.i, c);
    if (more && (more.v[1].kw === 'equip' || more.v[1].kw === 'ward')) {
      const { kw, ...extra } = more.v[1];
      return { v: [...nested, keywordAbility(kw, extra)], i: more.i };
    }
    return { v: nested, i: quoted.i };
  }
  return null;
};

/** 'enchant creature you control and "Enchanted creature ..."': what an Aura that is made, or that a card becomes, has (CR 303.4a). */
export const enchantAndMore: P<AbilityIR[]> = (t, i, c) => {
  if (!lit('enchant')(t, i, c)) return null;
  let q = i + 1;
  while (q < t.length && q < i + 8 && t[q]?.k === 'word' && !(lit('and')(t, q, c) && t[q + 1]?.k === 'quote')) q += 1;
  const quote = lit('and')(t, q, c) ? t[q + 1] : undefined;
  if (quote?.k !== 'quote') return null;
  const words = t.slice(i + 1, q).map((tk) => (tk.k === 'word' ? tk.raw : '')).join(' ');
  const enchant = c.compileQuoted('Enchant ' + words);
  const nested = c.compileQuoted(quote.text);
  return enchant.length !== 1 || enchant[0]?.kind !== 'keyword' || enchant[0].kw !== 'enchant' || nested.length === 0 ? null : { v: [...enchant, ...nested], i: q + 2 };
};
/** "It's an Aura enchantment with ... and it loses all other abilities", of a card just put onto the battlefield. */
export const madeAura: P<{ asAura: AbilityIR[]; keeps?: true }> = map(seq(lit("it's an aura enchantment with"), enchantAndMore, opt(seq(opt(punct(',')), lit('and it loses all other abilities')))), ([, asAura, loses]) => ({ asAura, ...(loses ? {} : { keeps: true as const }) }));

/** 'named Ember with "Equipped creature has \'{T}, Sacrifice Ember: ...\'"': the token's own ability, and one it gives, name it as a card's do (settleGiver.ts). */
const namesItself: P<{ name?: string; abilities?: AbilityIR[] }> = (t, i, c) => {
  const named = tokenName(t, i, c);
  if (!named) return null;
  let q = named.i;
  while (q < t.length && t[q]?.k !== 'quote' && !(t[q]?.k === 'punct' && (t[q] as { p?: string }).p === '.')) q += 1;
  const quote = t[q];
  if (quote?.k !== 'quote' || !new RegExp('\\b' + named.v + '\\b').test(quote.text)) return null;
  const own = quote.text.replace(new RegExp('\\b' + named.v + '\\b', 'g'), '~');
  const made = withAbilities(t.map((x, k) => (k === q ? { ...quote, text: own } : x)), named.i, c);
  const meant = made?.v.map((a) => (a.kind === 'static' ? ofGiver(a, '"' + quote.text.replace(/~/g, 'this creature') + '"', named.v) : a));
  return !made || !meant || meant.includes(null) ? null : { v: { name: named.v, abilities: meant as AbilityIR[] }, i: made.i };
};

/** The name and the abilities, said in either order: 'named Ember with flying', 'with trample named Buck'. */
const nameAndAbilities: P<{ name?: string; abilities?: AbilityIR[] }> = alt(
  namesItself,
  map(seq(tokenName, opt(withAbilities)), ([name, abilities]) => ({ name, ...(abilities ? { abilities } : {}) })),
  map(seq(withAbilities, opt(tokenName)), ([abilities, name]) => ({ abilities, ...(name !== undefined ? { name } : {}) })),
  map(lit(''), () => ({})),
);

const supertype: P<Supertype> = map(word('legendary', 'snow'), (w) => w as Supertype);

/** A described token: [legendary] P/T colours subtypes types token(s) [named N] [with ...]. */
const described: P<TokenSpec> = map(
  // (No colour word: the token has no colour, CR 105.2c, 111.4.)
  seq(opt(supertype), pt, opt(colorList), many(subtype), many(tokenType), tokenWord, nameAndAbilities),
  ([sup, [p, tg], said, subs, types, , { name, abilities }]) => {
    const colors = said ?? [];
    // "a 1/1 white Soldier token": a token with power and toughness is a creature (CR 111.4).
    if (subs.length === 0 && types.length === 0) return null;
    const spec: TokenSpec = {
      ...(name !== undefined ? { name } : {}),
      colors, supertypes: sup ? [sup] : [], types: types.length === 0 ? ['creature'] : types, subtypes: subs.map((s) => s.subtype), power: p, toughness: tg, abilities: abilities ?? [],
    };
    return spec;
  },
);

/** 'A green and white Elemental creature token with "This token's power and toughness are each equal to ..."': the quoted ability says its size (CR 604.3, 111.3). */
const sizedByItself: P<TokenSpec> = map(
  seq(opt(supertype), opt(colorList), many(subtype, undefined, 1), many(tokenType, undefined, 1), tokenWord, nameAndAbilities),
  ([sup, said, subs, types, , { name, abilities }]) => {
    const sized = (abilities ?? []).some((a) => a.kind === 'static' && a.conf === 'understood' && !a.cond && a.mods.some((m) => !('rule' in m) && m.layer === '7a' && 't' in m.affected && m.affected.t === 'self' && m.modify.k === 'setPT'));
    if (!sized || !types.includes('creature')) return null;
    return { ...(name !== undefined ? { name } : {}), colors: said ?? [], supertypes: sup ? [sup] : [], types, subtypes: subs.map((s) => s.subtype), power: 0, toughness: 0, abilities: abilities ?? [] };
  },
);

const permanentType: P<CardType> = tok((tk) => (tk.k === 'word' && (tk.w === 'artifact' || tk.w === 'enchantment' || tk.w === 'land') ? (tk.w as CardType) : null));

/**
 * A token that is no creature, described without power and toughness: "a colorless Equipment
 * artifact token named Hoop with "Equipped creature gets +1/+1" and equip {2}" (CR 111.4). It
 * needs a subtype, and a predefined one (Treasure, Food) is left to its own rule (CR 111.10).
 */
const plain: P<TokenSpec> = map(
  seq(opt(supertype), opt(colorList), many(subtype), many(permanentType, undefined, 1), tokenWord, nameAndAbilities),
  ([sup, colors, subs, types, , more]) => {
    // "A colorless artifact token named Lantern with ...": what has no subtype is told by its name.
    if (subs.length === 0 && more.name === undefined) return null;
    if (types.length > 1 || subs.some((s) => PREDEFINED_TOKENS.includes(s.subtype))) return null;
    const spec: TokenSpec = { ...(more.name !== undefined ? { name: more.name } : {}), colors: colors ?? [], supertypes: sup ? [sup] : [], types, subtypes: subs.map((s) => s.subtype), abilities: more.abilities ?? [] };
    return spec;
  },
);

/** "A colorless land token named Everywhere that is every basic land type" (CR 205.3i, 305.6). */
const everyLand: P<TokenSpec> = map(seq(opt(colorList), word('land'), tokenWord, tokenName, alt(lit("that's"), lit('that (is|are)')), lit('every basic land type')),
  ([colors, , , name]) => ({ name, colors: colors ?? [], supertypes: [], types: ['land'], subtypes: ['Plains', 'Island', 'Swamp', 'Mountain', 'Forest'], abilities: [] }));

/** The names of a pool as tokens are named after them, worked out once for each pool. */
const TOKEN_NAMES = new WeakMap<readonly string[], ReadonlySet<string>>();
function namesOfTokens(pool: readonly string[]): ReadonlySet<string> {
  let known = TOKEN_NAMES.get(pool);
  if (!known) TOKEN_NAMES.set(pool, known = new Set(pool.map(tokenBaseName)));
  return known;
}

/**
 * A token named after a token card of the owner's set, or after a card: "a Lucky Coin token" (CR 111.4, 111.11,
 * section 3.5 related links). Only the card of that name says what the token is, so where the names of the pool are
 * known and it is not among them, the players make the token.
 */
const byName: P<TokenSpec> = map(seq(many(tok((tk) => (tk.k === 'word' && /^[A-Z]/.test(tk.raw) && !RULES_WORDS.has(tk.w) ? tk.raw : null)), undefined, 1), tokenWord),
  ([ws], c) => (c.names && c.names.length > 0 && !namesOfTokens(c.names).has(tokenBaseName(ws.join(' '))) ? null : { name: ws.join(' '), colors: [], supertypes: [], types: [], subtypes: [], abilities: [] }));

/** "Amass Zombies 2" (CR 701.47a): an Army of your own first if you have none, then counters on one and the creature type. */
export const amass: P<StepIR[]> = map(seq(word('amass'), subtype, count), ([, { subtype: type }, n]): StepIR[] => {
  const armies: ObjectFilter = { types: ['creature'], subtypes: ['Army'] };
  return [
    { op: 'if', cond: { c: 'not', cond: { c: 'controls', filter: { ...armies, controller: 'you' } } }, then: { steps: [{ op: 'token', spec: { colors: ['B'], supertypes: [], types: ['creature'], subtypes: [type, 'Army'], power: 0, toughness: 0, abilities: [] }, n: 1 }] } },
    { op: 'chooses', who: 'you', filter: armies, n: 1 },
    { op: 'counters', kind: '+1/+1', n, on: { t: 'it' } },
    { op: 'become', what: { t: 'it' }, mods: [{ layer: '4', modify: { k: 'addTypes', supertypes: [], types: [], subtypes: [type] } }], dur: 'permanent' },
  ];
});

/** "Empower Jace 2" (CR 701.71a): a Jace token of your own first if you control none, then the loyalty counters on one. */
export const empowerJace: P<StepIR[]> = map(seq(lit('empower jace'), count), ([, n], c): StepIR[] | null => {
  const jaces: ObjectFilter = { types: ['planeswalker'], subtypes: ['Jace'], token: true };
  const abilities = ['[−1]: Surveil 1.', '[−3]: Draw a card.'].flatMap((text) => c.compileQuoted(text));
  if (abilities.length !== 2) return null;
  return [
    { op: 'if', cond: { c: 'not', cond: { c: 'controls', filter: { ...jaces, controller: 'you' } } }, then: { steps: [{ op: 'token', spec: { colors: ['U'], supertypes: [], types: ['planeswalker'], subtypes: ['Jace'], loyalty: 0, abilities }, n: 1 }] } },
    { op: 'chooses', who: 'you', filter: jaces, n: 1 },
    { op: 'counters', kind: 'loyalty', n, on: { t: 'it' } },
  ];
});

/** "Create a Food token or a Treasure token": which one is chosen as it is made (CR 608.2d). */
export const eitherToken: P<StepIR[]> = map(seq(word('create'), word('a', 'an'), predefined, word('token'), word('or'), word('a', 'an'), predefined, word('token')), ([, , a, , , , b]): StepIR[] => {
  const make = (name: string): EffectIR => ({ steps: [{ op: 'token', spec: { colors: [], supertypes: [], types: ['artifact'], subtypes: [name], abilities: [], predefined: name }, n: 1 }] });
  return [{ op: 'may', who: 'you', either: true, body: make(a), ifYouDont: make(b) }];
});

/** "Create your choice of a Clue token, a Food token, or a Treasure token" (CR 608.2d). */
export const choiceOfToken: P<StepIR[]> = map(seq(lit('create your choice of'), many(map(seq(word('a', 'an'), predefined, word('token')), ([, n]) => n), alt(seq(punct(','), opt(word('or'))), word('or')), 2)), ([, names]): StepIR[] | null => {
  const make = (name: string): StepIR => ({ op: 'token', spec: { colors: [], supertypes: [], types: ['artifact'], subtypes: [name], abilities: [], predefined: name }, n: 1 });
  if (new Set(names).size !== names.length) return null;
  const [last, ...before] = [...names].reverse().map(make);
  return [before.reduce((rest, one): StepIR => ({ op: 'may', who: 'you', either: true, body: { steps: [one] }, ifYouDont: { steps: [rest] } }), last as StepIR)];
});

/** A predefined token: "a Treasure token", "two Food tokens", "a Clue artifact token". */
const named: P<TokenSpec> = map(seq(predefined, opt(word('artifact')), tokenWord), ([name]) => ({
  colors: [], supertypes: [], types: ['artifact'], subtypes: [name], abilities: [], predefined: name,
}));

const tappedAndAttackingWords = alt(lit("that's tapped and attacking"), lit('that are tapped and attacking'), lit('tapped and attacking'));
/** "... tapped and attacking", and whom when it is said: "attacking defending player" is that player, not a planeswalker the source attacks (CR 506.2). */
const tappedAndAttacking: P<{ tapped?: true; attacking?: true; attackingPlayer?: true; attackingWho?: 'defendingPlayer' | 'thatPlayer' }> = alt(map(
  // "creates a tapped ... token that's attacking that opponent": of a trigger that says who was attacked (compile.ts attackedWords).
  lit("that's attacking defending player"), () => ({ attacking: true as const, attackingWho: 'defendingPlayer' as const })), map(
  // "attacking that player": the one the event, or the "for each opponent" before it, is about.
  seq(tappedAndAttackingWords, opt(alt(map(alt(lit('defending player'), lit('the defending player')), () => 'defending' as const), map(seq(lit('that (player|opponent)'), not(lit('or a planeswalker'))), () => 'that' as const)))),
  ([, whom]) => ({ tapped: true as const, attacking: true as const, ...(whom === 'defending' ? { attackingPlayer: true as const } : whom === 'that' ? { attackingWho: 'thatPlayer' as const } : {}) }),
));

/** "... tokens with flying that are attacking": attacking, and untapped unless said (CR 508.4). */
const onlyAttacking: P<{ tapped?: true; attacking?: true; attackingPlayer?: true; attackingWho?: 'defendingPlayer' | 'thatPlayer' }> = map(alt(lit('that are attacking'), lit("that's attacking")), () => ({ attacking: true as const }));

/** "attached to target creature": the token enters attached (CR 303.4f, 301.5). */
const attachedTo: P<Ref> = map(seq(lit('attached to'), objectRef), ([, r]) => (r.t === 'each' ? null : r));

/**
 * A token card of the same pool by its name alone: "create Brass Lantern" (CR 111.4). The name
 * must be a card of the pool (ParseCtx.names); what the token is comes from that card (effects/tokens.ts).
 */
export const poolToken: P<TokenRead> = map(seq(cardName, opt(tokenWord), opt(attachedTo)), ([name, , to]) => ({
  spec: { name, colors: [], supertypes: [], types: [], subtypes: [], abilities: [] }, n: 1, ...(to ? { attachTo: to } : {}),
}));

/** "a Monster Role token", "a Young Hero Role token" (CR 111.10). */
const role: P<TokenSpec> = map(
  seq(alt(...['Cursed', 'Monster', 'Royal', 'Sorcerer', 'Virtuous', 'Wicked', 'Young Hero'].map((n) => map(lit(n.toLowerCase()), () => n))), word('role'), tokenWord),
  ([kind]) => ({ name: kind + ' Role', colors: [], supertypes: [], types: ['enchantment'], subtypes: ['Aura', 'Role'], abilities: [], predefined: kind + ' Role' }),
);

/** What follows "create": how many, which token, and how it enters. */
/** "a number of 1/1 black Rat creature tokens equal to ..." (CR 107.3): the amount said after the token. */
const numbered: P<TokenRead> = map(
  seq(lit('a number of'), opt(word('tapped')), alt(named, described, plain), lit('equal to'), quantityPhrase),
  ([, tapped, spec, , n]) => ({ spec, n, ...(tapped !== undefined ? { tapped: true } : {}) }),
);

/** "a Clue, Food, or Treasure token": the predefined tokens named. */
export const predefinedList: P<TokenSpec[]> = map(
  seq(word('a', 'an'), many(predefined, alt(seq(punct(','), opt(word('or'))), word('or')), 2), tokenWord),
  ([, names]) => names.map((name) => ({ colors: [], supertypes: [], types: ['artifact' as const], subtypes: [name], abilities: [], predefined: name })),
);

/** The little words of a name: "Friend to Elves", "Ember the Risen". */
const smallWord: P<string> = tok((tk) => (tk.k === 'word' && /^(?:of|to|the|and|in)$/.test(tk.raw) ? tk.raw : null));
const bigWord: P<string> = alt(nameWord, tok((tk) => (tk.k === 'word' && /^(?:The|First|Second|Last)$/.test(tk.raw) ? tk.raw : null)));
/** "Ember", "Ember, the Undying", "Ember, Friend to Elves": the words of a name up to ", a legendary" (a name with a comma of its own has it too). */
export const saidName: P<string> = map(
  seq(many(alt(bigWord, smallWord), undefined, 1), opt(map(seq(punct(','), many(alt(bigWord, smallWord), undefined, 1)), ([, ws]) => ws)), punct(','), ahead(lit('a legendary'))),
  ([ws, title]) => (/^[A-Z]/.test(ws[0] as string) ? ws.join(' ') + (title ? ', ' + title.join(' ') : '') : null),
);
/** "Create Ember, a legendary 8/8 ... token with flying": the token's name said first (CR 111.4). Its own ability may say the name for "this token" (CR 201.5). */
const nameFirst: P<TokenRead> = (t, i, c) => {
  const said = saidName(t, i, c);
  if (!said) return null;
  const short = said.v.split(',')[0] as string;
  const own = (text: string): string => [said.v, short].reduce((x, n) => x.replaceAll(n + "'s", "this token's").replaceAll(n, 'this token'), text).replace(/(^|[.:] )this token/g, '$1This token');
  // One token in the description; "for each ..." after it may still make more of them.
  const r = tokenPhrase(t.some((tk, k) => k >= said.i && tk.k === 'quote' && tk.text.includes(short)) ? t.map((tk, k) => (k >= said.i && tk.k === 'quote' ? { ...tk, text: own(tk.text) } : tk)) : t, said.i, c);
  return r && r.v.spec.name === undefined ? { v: { ...r.v, spec: { name: said.v, ...r.v.spec } }, i: r.i } : null;
};

/** "that's blocking that creature", "that's blocking target creature attacking you" (CR 509.4). */
const isBlocking: P<Ref> = map(seq(lit("that's blocking"), objectRef), ([, r]) => (r.t === 'it' || (r.t === 'target' && r.req.max === 1) ? r : null));
/** "half X Food tokens, rounded up" (CR 107.1a). */
const halfOf: P<TokenRead> = map(seq(lit('half x'), opt(word('tapped')), alt(named, described, plain), punct(','), word('rounded'), word('up', 'down')), ([, tapped, spec, , , way]) => ({ spec, n: { half: { x: true as const }, ...(way === 'up' ? { up: true as const } : {}) }, ...(tapped !== undefined ? { tapped: true as const } : {}) }));

export const tokenPhrase: P<TokenRead> = alt(halfOf, numbered, nameFirst, map(
  seq(alt(count, thatMany), opt(alt(map(lit('tapped and attacking'), () => 'attacking' as const), word('tapped'))), alt(role, named, described, sizedByItself, everyLand, plain, byName), opt(alt(tappedAndAttacking, onlyAttacking)), opt(attachedTo), opt(isBlocking), opt(forEach)),
  ([n, tapped, spec, ta, to, blocking, each]) => {
    const q = withForEach(n, each);
    if (q === null) return null;
    const out: TokenRead = { spec, n: q };
    if (tapped !== undefined || ta?.tapped) out.tapped = true;
    if (ta?.attacking || tapped === 'attacking') out.attacking = true;
    if (ta?.attackingPlayer) out.attackingPlayer = true;
    if (ta?.attackingWho) {
      if (ta.attackingWho === 'defendingPlayer' && tapped !== 'tapped') return null;
      out.attackingWho = ta.attackingWho;
    }
    if (to) out.attachTo = to;
    if (blocking) { if (out.tapped || out.attacking || to || each || spec.copyOf) return null; out.blocking = blocking; }
    return out;
  },
));

/** "Create a Clue token and a Food token", "a 1/1 ... token, a 0/3 ... token, and ...": all at once, all of them entering the same way. */
export const severalTokens: P<StepIR[]> = map(
  seq(word('create'), many(tokenPhrase, alt(seq(punct(','), word('and')), punct(','), word('and')), 2)),
  ([, lots]): StepIR[] | null => {
    const [first, ...also] = lots as [TokenRead, ...TokenRead[]];
    if (lots.some((l) => l.attacking || l.attachTo || l.blocking || l.spec.copyOf || l.tapped !== first.tapped)) return null;
    return [{ op: 'token', spec: first.spec, n: first.n, ...(first.tapped ? { tapped: true as const } : {}), also: also.map((l) => ({ spec: l.spec, n: l.n })) }];
  },
);
