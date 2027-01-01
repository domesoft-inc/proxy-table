// What the rules themselves define: the predefined tokens (CR 111.10) and the abilities that
// keywords stand for (CR 702). Both are written as ability IR, so the same executor, trigger
// matcher and activation code that run a card's own text run these.
import { SIEGE_DEFEAT } from './battles.js';
import type { AbilityIR, AbilityOf, CostIR, KeywordId, ObjectFilter, TargetReq } from './ir.js';
import { dataSpan, keywordAbility } from './ir.js';
import type { CopiableValues, Derived, DerivedAbility } from './state.js';
import { MORE_ABILITY_KEYWORDS, moreKeywordAbilities } from './keywordAbilities.js';
import { filterText } from './text/explain.js';

const understood = <T extends object>(text: string, body: T): T & { conf: 'understood'; span: ReturnType<typeof dataSpan> } =>
  ({ ...body, conf: 'understood' as const, span: dataSpan(text) });

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const key of Object.keys(value)) deepFreeze((value as Record<string, unknown>)[key]);
  }
  return value;
}

// ---------------------------------------------------------------------------------------------
// Predefined tokens (CR 111.10)
// ---------------------------------------------------------------------------------------------

type Triggered = Omit<AbilityOf<'triggered'>, 'conf' | 'span'>;

const SAC_SELF = { k: 'sacrifice' as const, what: { t: 'self' as const }, n: 1 };
const generic = (n: number): CostIR['mana'] => [{ kind: 'generic', n }];

const artifactToken = (name: string, abilities: AbilityIR[]): CopiableValues => ({
  name, manaCost: [], colors: [], supertypes: [], types: ['artifact'], subtypes: [name], power: null, toughness: null, loyalty: null, abilities,
});

// Role tokens (CR 111.10): colorless Aura Role enchantment tokens that enchant a creature.

const ENCHANTED = { t: 'enchanted' as const };
const lasting = (text: string, mods: AbilityOf<'static'>['mods']): AbilityIR =>
  understood<Omit<AbilityOf<'static'>, 'conf' | 'span'>>(text, { kind: 'static', mods });
const plusOne = { layer: '7c' as const, affected: ENCHANTED, modify: { k: 'addPT' as const, power: 1, toughness: 1 } };
const has = (abilities: AbilityIR[]) => ({ layer: '6' as const, affected: ENCHANTED, modify: { k: 'addAbilities' as const, abilities } });
const MY_ENCHANTMENTS = { count: { types: ['enchantment' as const], controller: 'you' as const } };

const roleToken = (name: string, abilities: AbilityIR[]): CopiableValues => ({
  name, manaCost: [], colors: [], supertypes: [], types: ['enchantment'], subtypes: ['Aura', 'Role'], power: null, toughness: null, loyalty: null,
  abilities: [understood<Omit<AbilityOf<'keyword'>, 'conf' | 'span'>>('Enchant creature', { kind: 'keyword', kw: 'enchant', filter: { types: ['creature'] } }), ...abilities],
});

const ROLE_TOKENS: Readonly<Record<string, CopiableValues>> = {
  'Cursed Role': roleToken('Cursed Role', [lasting('Enchanted creature has base power and toughness 1/1.', [{ layer: '7b', affected: ENCHANTED, modify: { k: 'setPT', power: 1, toughness: 1 } }])]),
  'Monster Role': roleToken('Monster Role', [lasting('Enchanted creature gets +1/+1 and has trample.', [plusOne, has([keywordAbility('trample')])])]),
  'Royal Role': roleToken('Royal Role', [lasting('Enchanted creature gets +1/+1 and has ward {1}.', [plusOne, has([keywordAbility('ward', { cost: { mana: generic(1), parts: [] } })])])]),
  'Sorcerer Role': roleToken('Sorcerer Role', [lasting('Enchanted creature gets +1/+1 and has "Whenever this creature attacks, scry 1."', [plusOne, has([
    understood<Triggered>('Whenever ~ attacks, scry 1.', { kind: 'triggered', when: { ev: 'attacks', filter: { nameIsSelf: true } }, optional: false, effect: { steps: [{ op: 'scry', who: 'you', n: 1 }] } }),
  ])])]),
  'Virtuous Role': roleToken('Virtuous Role', [lasting('Enchanted creature gets +1/+1 for each enchantment you control.',
    [{ layer: '7c', affected: ENCHANTED, modify: { k: 'addPT', power: MY_ENCHANTMENTS, toughness: MY_ENCHANTMENTS } }])]),
  'Wicked Role': roleToken('Wicked Role', [lasting('Enchanted creature gets +1/+1.', [plusOne]),
    understood<Triggered>('When this Aura is put into a graveyard from the battlefield, each opponent loses 1 life.', {
      kind: 'triggered', when: { ev: 'dies', filter: { nameIsSelf: true } }, optional: false, effect: { steps: [{ op: 'loseLife', who: 'eachOpponent', n: 1 }] },
    })]),
  'Young Hero Role': roleToken('Young Hero Role', [lasting('Enchanted creature has "Whenever this creature attacks, if its toughness is 3 or less, put a +1/+1 counter on it."', [has([
    understood<Triggered>('Whenever ~ attacks, if its toughness is 3 or less, put a +1/+1 counter on it.', {
      kind: 'triggered', when: { ev: 'attacks', filter: { nameIsSelf: true } }, optional: false,
      ifCond: { c: 'compare', a: { stat: 'toughness', of: { t: 'self' } }, cmp: '<=', b: 3 },
      effect: { steps: [{ op: 'counters', on: { t: 'self' }, kind: '+1/+1', n: 1 }] },
    }),
  ])])]),
};

/** The predefined tokens the engine can make by name, with their abilities (CR 111.10). */
export const PREDEFINED_TOKENS: Readonly<Record<string, CopiableValues>> = deepFreeze({
  ...ROLE_TOKENS,
  // CR 111.10a.
  Treasure: artifactToken('Treasure', [understood<Omit<AbilityOf<'activated'>, 'conf' | 'span'>>('{T}, Sacrifice this artifact: Add one mana of any color.', {
    kind: 'activated', cost: { tap: true, parts: [SAC_SELF] }, effect: { steps: [{ op: 'addMana', choices: 'anyColor', n: 1 }] }, mana: true, timing: 'instant',
  })]),
  // CR 111.10b.
  Food: artifactToken('Food', [understood<Omit<AbilityOf<'activated'>, 'conf' | 'span'>>('{2}, {T}, Sacrifice this artifact: You gain 3 life.', {
    kind: 'activated', cost: { mana: generic(2), tap: true, parts: [SAC_SELF] }, effect: { steps: [{ op: 'gainLife', who: 'you', n: 3 }] }, mana: false, timing: 'instant',
  })]),
  // CR 111.10f.
  Clue: artifactToken('Clue', [understood<Omit<AbilityOf<'activated'>, 'conf' | 'span'>>('{2}, Sacrifice this artifact: Draw a card.', {
    kind: 'activated', cost: { mana: generic(2), parts: [SAC_SELF] }, effect: { steps: [{ op: 'draw', who: 'you', n: 1 }] }, mana: false, timing: 'instant',
  })]),
  // CR 111.10g.
  Blood: artifactToken('Blood', [understood<Omit<AbilityOf<'activated'>, 'conf' | 'span'>>('{1}, {T}, Discard a card, Sacrifice this artifact: Draw a card.', {
    kind: 'activated', cost: { mana: generic(1), tap: true, parts: [{ k: 'discard', what: { t: 'choose', filter: { zone: 'hand' } }, n: 1 }, SAC_SELF] },
    effect: { steps: [{ op: 'draw', who: 'you', n: 1 }] }, mana: false, timing: 'instant',
  })]),
  // CR 111.10c.
  Gold: artifactToken('Gold', [understood<Omit<AbilityOf<'activated'>, 'conf' | 'span'>>('Sacrifice this artifact: Add one mana of any color.', {
    kind: 'activated', cost: { parts: [SAC_SELF] }, effect: { steps: [{ op: 'addMana', choices: 'anyColor', n: 1 }] }, mana: true, timing: 'instant',
  })]),
  // CR 111.10i: a double-faced token; TOKEN_BACKS has its other face.
  Incubator: artifactToken('Incubator', [understood<Omit<AbilityOf<'activated'>, 'conf' | 'span'>>('{2}: Transform this token.', {
    kind: 'activated', cost: { mana: generic(2), parts: [] }, effect: { steps: [{ op: 'transform', what: { t: 'self' } }] }, mana: false, timing: 'instant',
  })]),
  // CR 111.10.
  Mutagen: artifactToken('Mutagen', [understood<Omit<AbilityOf<'activated'>, 'conf' | 'span'>>('{1}, {T}, Sacrifice this token: Put a +1/+1 counter on target creature. Activate only as a sorcery.', {
    kind: 'activated', cost: { mana: generic(1), tap: true, parts: [SAC_SELF] },
    effect: { steps: [{ op: 'counters', on: { t: 'target', i: 0, req: { what: 'object', filter: { types: ['creature'] }, min: 1, max: 1, text: 'target creature' } }, kind: '+1/+1', n: 1 }] }, mana: false, timing: 'sorcery',
  })]),
  // CR 111.10e: an enchantment.
  Shard: { ...artifactToken('Shard', [understood<Omit<AbilityOf<'activated'>, 'conf' | 'span'>>('{2}, Sacrifice this token: Scry 1, then draw a card.', {
    kind: 'activated', cost: { mana: generic(2), parts: [SAC_SELF] }, effect: { steps: [{ op: 'scry', who: 'you', n: 1 }, { op: 'draw', who: 'you', n: 1 }] }, mana: false, timing: 'instant',
  })]), types: ['enchantment'] },
  // CR 111.10h.
  Powerstone: artifactToken('Powerstone', [understood<Omit<AbilityOf<'activated'>, 'conf' | 'span'>>('{T}: Add {C}. This mana can\'t be spent to cast a nonartifact spell.', {
    kind: 'activated', cost: { tap: true, parts: [] }, mana: true, timing: 'instant',
    effect: { steps: [{ op: 'addMana', choices: [['C']], n: 1, restriction: { k: 'spellsOrAbilities', filter: { types: ['artifact'] }, anyAbility: true, anyCost: true } }] },
  })]),
  // CR 111.10w.
  Vibranium: artifactToken('Vibranium', [keywordAbility('indestructible'), understood<Omit<AbilityOf<'activated'>, 'conf' | 'span'>>('{T}: Add {C}. This mana can\'t be spent to cast a nonartifact spell.', {
    kind: 'activated', cost: { tap: true, parts: [] }, mana: true, timing: 'instant',
    effect: { steps: [{ op: 'addMana', choices: [['C']], n: 1, restriction: { k: 'spellsOrAbilities', filter: { types: ['artifact'] }, anyAbility: true, anyCost: true } }] },
  })]),
  // CR 111.10x.
  Heartwood: { ...artifactToken('Heartwood', [understood<Omit<AbilityOf<'activated'>, 'conf' | 'span'>>('{T}: Add {R} or {G}.', {
    kind: 'activated', cost: { tap: true, parts: [] }, effect: { steps: [{ op: 'addMana', choices: [['R'], ['G']], n: 1 }] }, mana: true, timing: 'instant',
  })]), colors: ['R', 'G'] },
  // CR 111.10d: a creature.
  Walker: { ...artifactToken('Walker', []), colors: ['B'], types: ['creature'], subtypes: ['Zombie'], power: { n: 2, star: false }, toughness: { n: 2, star: false } },
  // CR 111.10t.
  Junk: artifactToken('Junk', [understood<Omit<AbilityOf<'activated'>, 'conf' | 'span'>>('{T}, Sacrifice this token: Exile the top card of your library. You may play that card this turn. Activate only as a sorcery.', {
    kind: 'activated', cost: { tap: true, parts: [SAC_SELF] }, effect: { steps: [{ op: 'impulse', who: 'you', n: 1, dur: 'untilEOT' }] }, mana: false, timing: 'sorcery',
  })]),
  // CR 111.10u.
  Lander: artifactToken('Lander', [understood<Omit<AbilityOf<'activated'>, 'conf' | 'span'>>('{2}, {T}, Sacrifice this token: Search your library for a basic land card, put it onto the battlefield tapped, then shuffle.', {
    kind: 'activated', cost: { mana: generic(2), tap: true, parts: [SAC_SELF] },
    effect: { steps: [{ op: 'search', who: 'you', filter: { types: ['land'], supertypes: ['basic'] }, to: 'battlefield', n: 1, tapped: true }, { op: 'shuffle', who: 'you' }] }, mana: false, timing: 'instant',
  })]),
  // CR 111.10s, 701.44.
  Map: artifactToken('Map', [understood<Omit<AbilityOf<'activated'>, 'conf' | 'span'>>('{1}, {T}, Sacrifice this artifact: Target creature you control explores. Activate only as a sorcery.', {
    kind: 'activated', cost: { mana: generic(1), tap: true, parts: [SAC_SELF] },
    effect: { steps: [{ op: 'explore', what: { t: 'target', i: 0, req: { what: 'object', filter: { types: ['creature'], controller: 'you' }, min: 1, max: 1, text: 'target creature you control' } } }] }, mana: false, timing: 'sorcery',
  })]),
});

/** The back face of the predefined tokens that have one (CR 111.10i). */
export const TOKEN_BACKS: Readonly<Record<string, CopiableValues>> = deepFreeze({
  Incubator: { name: 'Phyrexian Token', manaCost: [], colors: [], supertypes: [], types: ['artifact', 'creature'], subtypes: ['Phyrexian'], power: { n: 0, star: false }, toughness: { n: 0, star: false }, loyalty: null, abilities: [] },
});

// ---------------------------------------------------------------------------------------------
// Keywords as abilities (CR 702)
// ---------------------------------------------------------------------------------------------

const SELF = { nameIsSelf: true as const };


/** CR 702.108a. */
const PROWESS: AbilityIR = deepFreeze(understood<Triggered>('Prowess', {
  kind: 'triggered', when: { ev: 'cast', whose: 'your', filter: { not: { types: ['creature'] } } }, optional: false,
  effect: { steps: [{ op: 'pump', what: { t: 'self' }, p: 1, t: 1, dur: 'untilEOT' }] },
}));
/** CR 702.83a. */
const EXALTED: AbilityIR = deepFreeze(understood<Triggered>('Exalted', {
  kind: 'triggered', when: { ev: 'attacks', alone: true, filter: { controller: 'you' } }, optional: false,
  effect: { steps: [{ op: 'pump', what: { t: 'it' }, p: 1, t: 1, dur: 'untilEOT' }] },
}));
const returning = (name: string, kind: string): AbilityIR => deepFreeze(understood<Triggered>(name, {
  kind: 'triggered', when: { ev: 'dies', filter: SELF }, optional: false,
  // CR 702.93a, 702.79a: "if it had no <kind> counters on it", read from the creature as it last was.
  ifCond: { c: 'compare', a: { countersOn: { t: 'self' }, kind }, cmp: '=', b: 0 },
  effect: { steps: [{ op: 'move', what: { t: 'it' }, to: 'battlefield', under: 'owner', counters: { kind, n: 1 } }] },
}));
const UNDYING = returning('Undying', '+1/+1');
const PERSIST = returning('Persist', '-1/-1');

const EQUIP_TARGET: TargetReq = { what: 'object', filter: { types: ['creature'], controller: 'you' }, min: 1, max: 1, text: 'target creature you control' };

const cycledFor = (kind: string): ObjectFilter => (kind === 'basic land' ? { types: ['land'], supertypes: ['basic'] }
  : kind === 'land' ? { types: ['land'] } : { subtypes: [kind.charAt(0).toUpperCase() + kind.slice(1)] });
const ANY_PLAYER: TargetReq = { what: 'player', players: 'any', min: 1, max: 1, text: 'target player' };

/** The ability a keyword stands for, or null when the keyword works some other way (evasion, damage, casting). */
function keywordAbilityOf(a: AbilityOf<'keyword'>): AbilityIR | null {
  switch (a.kw) {
    case 'prowess': return PROWESS;
    case 'exalted': return EXALTED;
    case 'undying': return UNDYING;
    case 'persist': return PERSIST;
    case 'ward':
      // CR 702.21a: counter it unless that player pays the ward cost.
      if (!a.cost) return null;
      return understood<Triggered>(a.span.text, {
        kind: 'triggered', when: { ev: 'becomesTarget', filter: SELF, whose: 'opponent' }, optional: false,
        effect: { steps: [{ op: 'counter', what: { t: 'bound', name: 'targeter' }, unless: a.cost, ...(a.x !== undefined ? { x: a.x } : {}) }] },
      });
    case 'equip':
      // CR 702.6a: attach to target creature you control, as a sorcery.
      if (!a.cost) return null;
      return understood<Omit<AbilityOf<'activated'>, 'conf' | 'span'>>(a.span.text, {
        kind: 'activated', cost: a.cost, mana: false, timing: 'sorcery', ...(a.less ? { less: a.less } : {}), ...(a.limit ? { limit: a.limit } : {}),
        effect: { steps: [{ op: 'attach', what: { t: 'self' }, ...(a.filter?.types?.join() === 'planeswalker' ? { asCreature: true as const } : {}), to: { t: 'target', i: 0, req: a.filter?.types?.join() === 'planeswalker' ? { ...EQUIP_TARGET, filter: { types: ['planeswalker'], controller: 'you' }, text: 'target planeswalker you control' } : a.filter ? { ...EQUIP_TARGET, filter: { ...a.filter, types: ['creature'], controller: 'you' }, text: 'target ' + filterText({ ...a.filter, types: ['creature'], controller: 'you' }) } : EQUIP_TARGET } }] },
      });
    case 'partnerWith':
      // CR 702.124j: as it enters, a target player may search for the named card.
      if (!a.arg) return null;
      return understood<Triggered>(a.span.text, {
        kind: 'triggered', when: { ev: 'enters', filter: SELF }, optional: false,
        effect: { steps: [{ op: 'may', who: 'targetPlayer', whoRef: { t: 'target', i: 0, req: ANY_PLAYER }, body: { steps: [{ op: 'search', who: 'targetPlayer', filter: { name: a.arg }, to: 'hand', n: 1, reveal: true }] } }] },
      });
    case 'cycling':
      // CR 702.29a: "<cost>, Discard this card: Draw a card", from hand.
      if (!a.cost) return null;
      return understood<Omit<AbilityOf<'activated'>, 'conf' | 'span'>>(a.span.text, {
        kind: 'activated', cost: { ...a.cost, parts: [...a.cost.parts, { k: 'discard', what: { t: 'self' }, n: 1, cycling: true }] }, mana: false, timing: 'instant', zone: 'hand',
        // CR 702.29e: typecycling searches for that kind of card instead of drawing.
        effect: { steps: [a.arg ? { op: 'search', who: 'you', filter: cycledFor(a.arg), to: 'hand', n: 1, reveal: true } : { op: 'draw', who: 'you', n: 1 }] },
      });
    default: return null;
  }
}

/** Keywords whose ability keywordAbilityOf makes. */
export const ABILITY_KEYWORDS: readonly KeywordId[] = ['prowess', 'exalted', 'undying', 'persist', 'ward', 'equip', 'cycling', 'partnerWith', ...MORE_ABILITY_KEYWORDS];

/** The abilities one instance of a keyword stands for; none for a keyword that works some other way. Vanishing stands for two. */
export function abilitiesOfKeyword(a: AbilityOf<'keyword'>): AbilityIR[] {
  const made = keywordAbilityOf(a);
  return [...(made ? [made] : []), ...moreKeywordAbilities(a)];
}

/**
 * Adds, after the abilities an object has, the ability each of its keywords stands for (origin
 * 'rule'). Called once the layers have run, so a granted keyword counts; the added abilities
 * come last, so the indexes of the others do not move. Multiple instances each make one (CR 702.108b).
 */
export function expandKeywords(d: Derived): void {
  // CR 310.12b: every Siege has its defeat ability; like the keywords' it comes last.
  if (d.types.includes('battle') && d.subtypes.includes('Siege')) d.abilities = [...d.abilities, { ir: SIEGE_DEFEAT, origin: { k: 'rule', rule: 'siege' } }];
  if (!d.keywords.some((k) => ABILITY_KEYWORDS.includes(k))) return;
  const extra: DerivedAbility[] = [];
  for (const entry of d.abilities) {
    if (entry.ir.kind !== 'keyword') continue;
    for (const made of abilitiesOfKeyword(entry.ir)) extra.push({ ir: made, origin: { k: 'rule', rule: entry.ir.kw } });
  }
  if (extra.length > 0) d.abilities = [...d.abilities, ...extra];
}
