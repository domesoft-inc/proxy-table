// The abilities some keywords stand for (CR 702), written as ability IR so that the trigger
// matcher and the executors that run a card's own text run these too: melee, rampage, renown and
// vanishing. builtin.ts adds them after the layers (expandKeywords), so a keyword an effect or
// another permanent grants counts as well ("Creatures you control have melee").
//
// Riot's choice and vanishing's counters happen as the permanent enters (keywordEnters.ts);
// kicker is a cost (kicker.ts). Connive and detain are keyword actions: the reader writes them as
// instructions (text/grammar/keywordsMore.ts).
import type { CostIR, AbilityIR, AbilityOf, ConditionIR, KeywordId, ObjectFilter, Quantity } from './ir.js';
import { UNBLOCKED_BACK } from './dash.js';
import { foretellAbilities } from './foretell.js';
import { dataSpan, keywordAbility } from './ir.js';
import { ripple, CASCADE, CASUALTY, CASUALTY_X, CONSPIRE, DEMONSTRATE, GRAVESTORM, REPLICATE, SQUAD, STORM } from './copyKeywords.js';
import { crewAbilities, saddleAbilities, suspendAbilities } from './keywordCrewSuspend.js';

type Triggered = Omit<AbilityOf<'triggered'>, 'conf' | 'span'>;
const made = (text: string, body: Triggered | Omit<AbilityOf<'activated'>, 'conf' | 'span'>): AbilityIR => freeze({ ...body, conf: 'understood' as const, span: dataSpan(text) });

function freeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const key of Object.keys(value)) freeze((value as Record<string, unknown>)[key]);
  }
  return value;
}

const NONE: readonly AbilityIR[] = [];
const SELF: ObjectFilter = { nameIsSelf: true };
const ME = { t: 'self' as const };

/**
 * CR 702.121a: +1/+1 for each opponent attacked. Counted as the ability resolves from the players
 * being attacked then (CR 506.2): an attacker that has left combat by then no longer counts its
 * player, which is the one case where this is short of "attacked this combat".
 */
const MELEE: AbilityIR[] = [made('Melee (when it attacks, +1/+1 until end of turn for each opponent attacked)', {
  kind: 'triggered', when: { ev: 'attacks', filter: SELF }, optional: false,
  effect: { steps: [{ op: 'pump', what: ME, p: { players: 'attacked' }, t: { players: 'attacked' }, dur: 'untilEOT' }] },
})];

/** The creatures blocking the source (CR 509.1g). */
const BLOCKERS: ObjectFilter = { types: ['creature'], blocking: true, inCombatWith: ME };

/**
 * CR 702.23a-b: +N/+N for each blocker beyond the first, worked out once as the ability resolves.
 * With one blocker or none (an effect made it blocked, CR 509.1h) there is nothing to add.
 */
function rampage(n: number): AbilityIR[] {
  const bonus = { times: n, of: { minus: [{ count: BLOCKERS }, 1] as [{ count: ObjectFilter }, number] } };
  return [made('Rampage ' + n + ' (when it becomes blocked, +' + n + '/+' + n + ' until end of turn for each blocker beyond the first)', {
    kind: 'triggered', when: { ev: 'becomesBlocked', filter: SELF }, optional: false,
    effect: { steps: [{ op: 'if', cond: { c: 'compare', a: { count: BLOCKERS }, cmp: '>=', b: 2 }, then: { steps: [{ op: 'pump', what: ME, p: bonus, t: bonus, dur: 'untilEOT' }] } }] },
  })];
}

/** CR 702.112a: the intervening "if it isn't renowned" is checked as it triggers and as it resolves (CR 603.4, 702.112c). */
function renown(n: number): AbilityIR[] {
  return [made('Renown ' + n + ' (when it deals combat damage to a player, if it is not renowned: ' + n + ' +1/+1 counter' + (n === 1 ? '' : 's') + ', and it becomes renowned)', {
    kind: 'triggered', when: { ev: 'dealsDamage', filter: SELF, whose: 'each', combat: true }, optional: false,
    ifCond: { c: 'not', cond: { c: 'is', what: ME, filter: { designation: 'renowned' } } },
    effect: { steps: [{ op: 'counters', kind: '+1/+1', n, on: ME }, { op: 'designate', what: ME, as: 'renowned' }] },
  })];
}

/** CR 702.63a-b: the two triggered abilities; the time counters it enters with are keywordEnters.ts. */
const VANISHING: AbilityIR[] = [
  made('Vanishing (at the beginning of your upkeep, remove a time counter from it)', {
    kind: 'triggered', when: { ev: 'step', step: 'upkeep', whose: 'your' }, optional: false,
    ifCond: { c: 'compare', a: { countersOn: ME, kind: 'time' }, cmp: '>=', b: 1 },
    effect: { steps: [{ op: 'counters', kind: 'time', n: 1, on: ME, remove: true }] },
  }),
  made('Vanishing (when its last time counter is removed, sacrifice it)', {
    kind: 'triggered', when: { ev: 'counterRemoved', counter: 'time', filter: SELF, last: true }, optional: false,
    effect: { steps: [{ op: 'sacrifice', what: ME }] },
  }),
];

/**
 * Syphon, the group's own keyword: whenever this creature deals combat damage, a +1/+1 counter on
 * it, and a -1/-1 counter on each creature it dealt that damage to (triggers.ts adds those). One
 * trigger for each combat damage step, however many it hit.
 */
const SYPHON: AbilityIR[] = [made('Syphon (when it deals combat damage, a +1/+1 counter on it and a -1/-1 counter on each creature it dealt that damage to)', {
  kind: 'triggered', when: { ev: 'dealsDamage', filter: SELF, combat: true, oneOrMore: true, eachVictim: { counter: '-1/-1' } }, optional: false,
  effect: { steps: [{ op: 'counters', kind: '+1/+1', n: 1, on: ME }] },
})];

/** CR 702.116a: the tokens, what each attacks and their exile at end of combat are effects/myriad.ts. */
const MYRIAD: AbilityIR[] = [made('Myriad (when it attacks, for each opponent other than defending player, you may create a token copy of it tapped and attacking that player or a planeswalker they control; exile the tokens at end of combat)', {
  kind: 'triggered', when: { ev: 'attacks', filter: SELF }, optional: false,
  effect: { steps: [{ op: 'myriad' }] },
})];

/**
 * CR 702.181a: n Warrior tokens, tapped and attacking, that are sacrificed at the beginning of the
 * next end step. They never were declared as attackers, so nothing that triggers on that sees them (CR 508.4).
 */
/** The number in the words of an ability: one worked out as it resolves is X. */
const num = (n: Quantity): string => (typeof n === 'number' ? String(n) : 'X');
function mobilize(n: Quantity): AbilityIR[] {
  const spec = { colors: ['R' as const], supertypes: [], types: ['creature' as const], subtypes: ['Warrior'], power: 1, toughness: 1, abilities: [] };
  return [made('Mobilize ' + num(n) + ' (when it attacks, create ' + num(n) + ' tapped and attacking 1/1 red Warrior creature token' + (n === 1 ? '' : 's') + '; sacrifice ' + (n === 1 ? 'it' : 'them') + ' at the beginning of the next end step)', {
    kind: 'triggered', when: { ev: 'attacks', filter: SELF }, optional: false,
    effect: { steps: [
      { op: 'token', spec, n, tapped: true, attacking: true },
      { op: 'delayed', when: { ev: 'step', step: 'end', whose: 'each' }, body: { steps: [{ op: 'sacrifice', what: { t: 'it' } }] } },
    ] },
  })];
}

/** CR 702.189a: red mana when it attacks, which stays until the end of combat. */
function firebending(a: AbilityOf<'keyword'>): readonly AbilityIR[] {
  const n = a.x ?? a.n;
  if (n === undefined) return NONE;
  return [made('Firebending ' + (a.n ?? 'X') + ' (when it attacks, add that much {R}; it lasts until end of combat)', {
    kind: 'triggered', when: { ev: 'attacks', filter: SELF }, optional: false,
    effect: { steps: [{ op: 'addMana', choices: [['R']], n, keep: 'untilEndOfCombat', firebend: true }] },
  })];
}

/** CR 702.75a: effects/hideaway.ts. */
function hideaway(n: number): AbilityIR[] {
  return [made('Hideaway ' + n + ' (when it enters, look at the top ' + n + ' cards of your library, exile one face down, and put the rest on the bottom in a random order)', {
    kind: 'triggered', when: { ev: 'enters', filter: SELF }, optional: false,
    effect: { steps: [{ op: 'hideaway', n }] },
  })];
}
/** CR 702.134a: a counter on an attacking creature with less power. */
const MENTOR: AbilityIR[] = [made('Mentor (when it attacks, a +1/+1 counter on target attacking creature with lesser power)', {
  kind: 'triggered', when: { ev: 'attacks', filter: SELF }, optional: false,
  effect: { steps: [{ op: 'counters', kind: '+1/+1', n: 1, on: { t: 'target', i: 0, req: { what: 'object', filter: { types: ['creature'], attacking: true, powerVs: { cmp: '<', of: ME } }, min: 1, max: 1, text: 'target attacking creature with lesser power' } } }, { op: 'acted', what: ME, act: 'mentors', given: { t: 'it' } }] },
})];

const IT = { t: 'it' as const };

/** CR 702.25a: once for each creature without flanking that blocks it; each instance triggers by itself (CR 702.25b). */
const FLANKING: AbilityIR[] = [made('Flanking (when a creature without flanking blocks it, that creature gets -1/-1 until end of turn)', {
  kind: 'triggered', when: { ev: 'becomesBlocked', filter: SELF, opposing: { types: ['creature'], not: { keyword: 'flanking' } } }, optional: false,
  effect: { steps: [{ op: 'pump', what: IT, p: -1, t: -1, dur: 'untilEOT' }] },
})];

/** The way a spell cast for its impending cost is marked (StackData.way). */
export const IMPENDING_TAG = 'impending';

/** CR 702.176a: while its impending cost was paid and it has a time counter; that it is no creature meanwhile is a static ability the reader writes with the keyword (compile.ts), so that the layers see it. */
const IMPENDING: AbilityIR[] = [made('Impending (at the beginning of your end step, if its impending cost was paid and it has a time counter on it, remove one)', {
  kind: 'triggered', when: { ev: 'step', step: 'end', whose: 'your' }, optional: false,
  ifCond: { c: 'all', conds: [{ c: 'is', what: ME, filter: { designation: 'impended' } }, { c: 'compare', a: { countersOn: ME, kind: 'time' }, cmp: '>=', b: 1 }] },
  effect: { steps: [{ op: 'counters', kind: 'time', n: 1, on: ME, remove: true }] },
})];
/** CR 702.95a: when it, or another creature of yours, enters, the two may be paired. */
const SOULBOND: AbilityIR[] = [
  made('Soulbond (you may pair it with another unpaired creature as it enters)', {
    kind: 'triggered', when: { ev: 'enters', filter: SELF }, optional: false, effect: { steps: [{ op: 'pair' }] },
    ifCond: { c: 'all', conds: [{ c: 'is', what: ME, filter: { unpaired: true } }, { c: 'controls', filter: { types: ['creature'], controller: 'you', other: true, unpaired: true } }] },
  }),
  made('Soulbond (you may pair it with a creature of yours that enters)', { kind: 'triggered', when: { ev: 'enters', filter: { types: ['creature'], controller: 'you', other: true } }, ifCond: { c: 'is', what: ME, filter: { unpaired: true } }, optional: false, effect: { steps: [{ op: 'pair', withIt: true }] } }),
];
const bigger = (stat: 'power' | 'toughness'): ConditionIR => ({ c: 'compare', a: { stat, of: IT }, cmp: '>', b: { stat, of: ME } });

/** The way a spell cast for its evoke cost is marked (StackData.way). */
export const EVOKE_TAG = 'evoke';

/** CR 702.74a: the condition is looked at as it triggers and again as it resolves (CR 603.4). */
const EVOKE: AbilityIR[] = [made('Evoke (when it enters, if its evoke cost was paid, its controller sacrifices it)', {
  kind: 'triggered', when: { ev: 'enters', filter: SELF }, optional: false,
  ifCond: { c: 'is', what: ME, filter: { designation: 'evoked' } },
  effect: { steps: [{ op: 'sacrifice', what: ME, byController: true }] },
})];

/** CR 702.100a: the comparison is an intervening "if", looked at again as it resolves. */
const EVOLVE: AbilityIR[] = [made('Evolve (when a creature you control with greater power or toughness enters, a +1/+1 counter on it)', {
  kind: 'triggered', when: { ev: 'enters', filter: { types: ['creature'], controller: 'you', other: true } }, optional: false,
  ifCond: { c: 'any', conds: [bigger('power'), bigger('toughness')] },
  effect: { steps: [{ op: 'counters', kind: '+1/+1', n: 1, on: ME }, { op: 'acted', what: ME, act: 'evolves' }] },
})];

/** CR 702.123a: the counters if chosen; otherwise, or if it has gone, the Servos. */
function fabricate(n: number): AbilityIR[] {
  const spec = { colors: [], supertypes: [], types: ['artifact' as const, 'creature' as const], subtypes: ['Servo'], power: 1, toughness: 1, abilities: [] };
  const servos = { steps: [{ op: 'token' as const, spec, n }] };
  return [made('Fabricate ' + n + ' (when it enters, ' + n + ' +1/+1 counter' + (n === 1 ? '' : 's') + ' on it or ' + n + ' 1/1 Servo artifact creature token' + (n === 1 ? '' : 's') + ')', {
    kind: 'triggered', when: { ev: 'enters', filter: SELF }, optional: false,
    effect: { steps: [{ op: 'may', who: 'you', body: { steps: [{ op: 'counters', kind: '+1/+1', n, on: ME }] }, ifYouDont: servos }] },
  })];
}

const OF_CARD = { colors: [], supertypes: [], types: [], subtypes: [], abilities: [], copyOf: ME };
type Activated = Omit<AbilityOf<'activated'>, 'conf' | 'span'>;
/** "[cost], Exile this card from your graveyard: ... Activate only as a sorcery." */
const fromYard = (a: AbilityOf<'keyword'>, effect: AbilityOf<'activated'>['effect']): readonly AbilityIR[] => (a.cost === undefined ? NONE : [{
  kind: 'activated', conf: 'understood', span: dataSpan(a.span.text),
  cost: { ...a.cost, parts: [...a.cost.parts, { k: 'exile', what: ME, n: 1, from: 'graveyard' }] }, mana: false, timing: 'sorcery', zone: 'graveyard', effect, ...(a.kw === 'embalm' || a.kw === 'eternalize' ? { called: 'embalm' as const } : {}),
} satisfies Activated & Pick<AbilityOf<'activated'>, 'conf' | 'span'>]);

/** CR 702.128a, 702.129a: a copy of the card with no mana cost, a Zombie besides, white; or black and 4/4. */
const embalmed = (a: AbilityOf<'keyword'>): readonly AbilityIR[] => fromYard(a, { steps: [{ op: 'token', n: 1, spec: { ...OF_CARD, except: { noManaCost: true, ...(a.kw === 'embalm' ? { embalmed: true as const } : {}), mods: [
  { k: 'setColors', colors: [a.kw === 'embalm' ? 'W' : 'B'] },
  ...(a.kw === 'embalm' ? [] : [{ k: 'setPT' as const, power: 4, toughness: 4 }]),
  { k: 'addTypes', supertypes: [], types: [], subtypes: ['Zombie'] },
] } } }] });

/** CR 702.182a: the token, then this Equipment attached to it. */
const JOB_SELECT: AbilityIR[] = [made('Job select (when it enters, create a 1/1 colorless Hero creature token, then attach it to that token)', {
  kind: 'triggered', when: { ev: 'enters', filter: SELF }, optional: false,
  effect: { steps: [
    { op: 'token', n: 1, spec: { colors: [], supertypes: [], types: ['creature'], subtypes: ['Hero'], power: 1, toughness: 1, abilities: [] } },
    { op: 'attach', what: ME, to: { t: 'it' } },
  ] },
})];

/** CR 702.30a: the condition is looked at as it triggers and again as it resolves (CR 603.4). */
const echo = (a: AbilityOf<'keyword'>): readonly AbilityIR[] => (a.cost === undefined ? NONE : [{
  kind: 'triggered', conf: 'understood', span: dataSpan(a.span.text), when: { ev: 'step', step: 'upkeep', whose: 'your' }, optional: false,
  ifCond: { c: 'sinceLastUpkeep' },
  effect: { steps: [{ op: 'pay', who: 'you', cost: a.cost, echo: true, otherwise: { steps: [{ op: 'sacrifice', what: ME }] } }] },
}]);

/** CR 702.110a-b: it exploits a creature as its controller sacrifices one, also when that is itself. */
const EXPLOIT: AbilityIR[] = [made('Exploit (when it enters, you may sacrifice a creature)', {
  kind: 'triggered', when: { ev: 'enters', filter: SELF }, optional: false,
  effect: { steps: [{ op: 'may', who: 'you', body: { steps: [{ op: 'playerSacrifices', who: 'you', filter: { types: ['creature'] }, n: 1, exploits: true }] } }] },
})];

/** CR 702.49a-c: activated from the hand while an attacker of yours is unblocked; the card enters attacking what that one attacked. */
const ninjutsu = (a: AbilityOf<'keyword'>): readonly AbilityIR[] => (a.cost === undefined ? NONE : a.arg === 'commander' ? [ninjutsuFrom(a, a.cost, 'hand'), ninjutsuFrom(a, a.cost, 'command')] : [ninjutsuFrom(a, a.cost, 'hand')]);
/** CR 702.49d: commander ninjutsu works from the command zone too, where the card lies open already. */
const ninjutsuFrom = (a: AbilityOf<'keyword'>, cost: CostIR, zone: 'hand' | 'command'): AbilityIR => ({
  kind: 'activated', conf: 'understood', span: dataSpan(a.span.text),
  cost: { ...cost, parts: [...cost.parts, UNBLOCKED_BACK] },
  mana: false, timing: 'instant', zone, ...(zone === 'hand' ? { shown: true as const } : {}), effect: { steps: [{ op: 'move', what: ME, to: 'battlefield', from: zone, under: 'you', tapped: true, attacking: true, asReturned: true }] },
} satisfies Activated & Pick<AbilityOf<'activated'>, 'conf' | 'span'>);

/** CR 702.92a. */
const LIVING_WEAPON: AbilityIR[] = [made('Living weapon (when it enters, create a 0/0 black Phyrexian Germ creature token, then attach this to it)', {
  kind: 'triggered', when: { ev: 'enters', filter: SELF }, optional: false,
  effect: { steps: [
    { op: 'token', spec: { colors: ['B'], supertypes: [], types: ['creature'], subtypes: ['Phyrexian', 'Germ'], power: 0, toughness: 0, abilities: [] }, n: 1 },
    { op: 'attach', what: ME, to: IT },
  ] },
})];

/** CR 702.163a. */
const FOR_MIRRODIN: AbilityIR[] = [made('For Mirrodin! (when it enters, create a 2/2 red Rebel creature token, then attach this to it)', {
  kind: 'triggered', when: { ev: 'enters', filter: SELF }, optional: false,
  effect: { steps: [
    { op: 'token', spec: { colors: ['R'], supertypes: [], types: ['creature'], subtypes: ['Rebel'], power: 2, toughness: 2, abilities: [] }, n: 1 },
    { op: 'attach', what: ME, to: IT },
  ] },
})];

/**
 * CR 702.184a: another untapped creature you control is tapped (not the {T} of that creature, so one that came this
 * turn will do, CR 302.6), and its power is counted as the ability resolves, or as it last was.
 */
const STATION: AbilityIR[] = [made('Station (tap another untapped creature you control: put charge counters equal to its power on this permanent; only as a sorcery)', {
  kind: 'activated', cost: { parts: [{ k: 'tapOther', what: { t: 'choose', filter: { types: ['creature'], tapped: false, other: true } }, n: 1 }] }, mana: false, timing: 'sorcery',
  effect: { steps: [{ op: 'counters', kind: 'charge', n: { stat: 'power', of: { t: 'bound', name: 'tappedForCost' } }, on: ME }] },
})];

/** CR 702.84a: back from the graveyard with haste, for this turn; whatever would take it from the battlefield exiles it. */
function unearth(a: AbilityOf<'keyword'>): readonly AbilityIR[] {
  if (!a.cost) return NONE;
  return [{
    kind: 'activated', conf: 'understood', span: dataSpan(a.span.text), cost: a.cost, mana: false, timing: 'sorcery', zone: 'graveyard',
    effect: { steps: [
      { op: 'move', what: ME, to: 'battlefield', from: 'graveyard' },
      { op: 'grant', what: IT, abilities: [keywordAbility('haste')], dur: 'permanent' },
      { op: 'replace', rep: { event: 'zoneChange', match: {}, apply: { k: 'moveInstead', to: 'exile' } }, dur: 'permanent', what: IT },
      { op: 'delayed', when: { ev: 'step', step: 'end', whose: 'each' }, body: { steps: [{ op: 'exile', what: IT }] } },
    ] },
  }];
}

/** CR 702.105a: it triggers for a player only, not for a planeswalker they control, and nothing is asked again as it resolves. */
const DETHRONE: AbilityIR[] = [made('Dethrone (when it attacks the player with the most life or tied for most life, a +1/+1 counter on it)', {
  kind: 'triggered', when: { ev: 'attacks', filter: SELF, defender: 'player', defenderIs: 'mostLife' }, optional: false,
  effect: { steps: [{ op: 'counters', kind: '+1/+1', n: 1, on: ME }] },
})];

/** CR 702.115a. */
const INGEST: AbilityIR[] = [made('Ingest (when it deals combat damage to a player, that player exiles the top card of their library)', {
  kind: 'triggered', when: { ev: 'dealsDamage', filter: SELF, whose: 'each', combat: true }, optional: false,
  effect: { steps: [{ op: 'impulse', who: 'you', n: 1, of: { t: 'player', p: 'thatPlayer' }, dur: 'untilEOT', now: true }] },
})];

/** CR 702.39a: the choice is made as it resolves, and the creature untaps only when it is made to block. */
const PROVOKE: AbilityIR[] = [made('Provoke (when it attacks, you may have target creature defending player controls untap and block it if able)', {
  kind: 'triggered', when: { ev: 'attacks', filter: SELF }, optional: false,
  effect: { steps: [{ op: 'may', who: 'you', body: { steps: [
    { op: 'untap', what: { t: 'target', i: 0, req: { what: 'object', filter: { types: ['creature'], controller: 'defendingPlayer' }, min: 1, max: 1, text: 'target creature defending player controls' } } },
    { op: 'combatRule', what: { t: 'it' }, rule: { k: 'mustBlock', whom: ME }, dur: 'untilEOT', thisCombat: true },
  ] } }] },
})];

/** CR 702.165a: the counters, and to another creature than itself the abilities printed below (text/settleBackup.ts puts them with the keyword). */
function backup(a: AbilityOf<'keyword'>): readonly AbilityIR[] {
  if (!a.n || !a.gives) return NONE;
  return [{
    kind: 'triggered', conf: 'understood', span: dataSpan(a.span.text), when: { ev: 'enters', filter: SELF }, optional: false,
    effect: { steps: [
      { op: 'counters', kind: '+1/+1', n: a.n, on: { t: 'target', i: 0, req: { what: 'object', filter: { types: ['creature'] }, min: 1, max: 1, text: 'target creature' } } },
      { op: 'if', cond: { c: 'is', what: IT, filter: { other: true } }, then: { steps: [{ op: 'grant', what: IT, abilities: a.gives, dur: 'untilEOT' }] } },
    ] },
  }];
}

const ATTACKS = { ev: 'attacks' as const, filter: SELF };
/** CR 702.86a. */
const annihilator = (n: Quantity): AbilityIR[] => [made('Annihilator ' + num(n) + ' (when it attacks, defending player sacrifices ' + num(n) + ' permanent' + (n === 1 ? '' : 's') + ')', {
  kind: 'triggered', when: ATTACKS, optional: false, effect: { steps: [{ op: 'playerSacrifices', who: 'defendingPlayer', filter: { zone: 'battlefield' }, n }] },
})];
/** CR 702.130a. */
const afflict = (n: Quantity): AbilityIR[] => [made('Afflict ' + num(n) + ' (when it becomes blocked, defending player loses ' + num(n) + ' life)', {
  kind: 'triggered', when: { ev: 'becomesBlocked', filter: SELF }, optional: false, effect: { steps: [{ op: 'loseLife', who: 'defendingPlayer', n }] },
})];
/** CR 702.45a: blocking and becoming blocked never happen to one creature at once. */
const bushido = (n: Quantity): AbilityIR[] => (['blocks', 'becomesBlocked'] as const).map((ev) => made('Bushido ' + num(n) + ' (when it blocks or becomes blocked, +' + num(n) + '/+' + num(n) + ' until end of turn)', {
  kind: 'triggered', when: { ev, filter: SELF }, optional: false, effect: { steps: [{ op: 'pump', what: ME, p: n, t: n, dur: 'untilEOT' }] },
}));
/** CR 702.91a. */
const BATTLE_CRY: AbilityIR[] = [made('Battle cry (when it attacks, each other attacking creature gets +1/+0 until end of turn)', {
  kind: 'triggered', when: ATTACKS, optional: false,
  effect: { steps: [{ op: 'pump', what: { t: 'each', filter: { types: ['creature'], other: true, attacking: true } }, p: 1, t: 0, dur: 'untilEOT' }] },
})];
/** CR 702.149a: which creatures attack, and their power, is part of the event and not asked again as it resolves. */
const TRAINING: AbilityIR[] = [made('Training (when it attacks with another creature with greater power, a +1/+1 counter on it)', {
  kind: 'triggered', when: { ...ATTACKS, withBigger: true }, optional: false, effect: { steps: [{ op: 'counters', kind: '+1/+1', n: 1, on: ME }, { op: 'acted', what: ME, act: 'trains' }] },
})];
/** CR 702.147a: a static ability and a triggered one. */
const DECAYED: AbilityIR[] = [
  freeze({ kind: 'static' as const, mods: [{ rule: { k: 'cantBlock' as const, affected: ME } }], conf: 'understood' as const, span: dataSpan("Decayed (it can't block)") }),
  made('Decayed (when it attacks, sacrifice it at end of combat)', {
    kind: 'triggered', when: ATTACKS, optional: false, effect: { steps: [{ op: 'delayed', when: { ev: 'step', step: 'endCombat', whose: 'each' }, body: { steps: [{ op: 'sacrifice', what: ME }] } }] },
  }),
];

const NUMBERED = { annihilator, afflict, bushido, rampage, renown, mobilize, hideaway, fabricate } as const;

const BY_N = new Map<string, AbilityIR[]>();

/** The special action of plot, written as an activated ability that never uses the stack (CR 702.170a; plot.ts). */
function plotAbilities(a: AbilityOf<'keyword'>): readonly AbilityIR[] {
  if (!a.cost) return [];
  return [{
    kind: 'activated', conf: 'understood', span: dataSpan(a.span.text), cost: JSON.parse(JSON.stringify(a.cost)) as typeof a.cost,
    effect: { steps: [] }, mana: false, timing: 'sorcery', zone: 'hand', special: { k: 'plot' },
  }];
}

/**
 * The second ability of madness (CR 702.35a): when the card is exiled by the first (zones.ts, a 'madness' event),
 * its owner may cast it for its madness cost, else it goes to their graveyard.
 */
function madnessAbilities(a: AbilityOf<'keyword'>): readonly AbilityIR[] {
  if (!a.cost) return [];
  return [{
    kind: 'triggered', conf: 'understood', span: dataSpan(a.span.text), zone: 'exile', when: { ev: 'madness', filter: { nameIsSelf: true } }, optional: false,
    effect: { steps: [
      { op: 'castNow', what: { t: 'self' }, optional: true, as: 'madness', instead: JSON.parse(JSON.stringify(a.cost)) as typeof a.cost },
      { op: 'if', cond: { c: 'couldNot' }, then: { steps: [{ op: 'move', what: { t: 'self' }, to: 'graveyard' }] } },
    ] },
  }];
}

/** The second ability of miracle (CR 702.94a): when the card was revealed as it was drawn (miracle.ts), it may be cast for that cost. */
function miracleAbilities(a: AbilityOf<'keyword'>): readonly AbilityIR[] {
  if (!a.cost) return [];
  return [{
    kind: 'triggered', conf: 'understood', span: dataSpan(a.span.text), zone: 'hand', when: { ev: 'miracle', filter: { nameIsSelf: true } }, optional: false,
    effect: { steps: [{ op: 'castNow', what: { t: 'self' }, optional: true, instead: JSON.parse(JSON.stringify(a.cost)) as typeof a.cost }] },
  }];
}

/** "Level up [cost]" (CR 702.87a). What the counters give is read beside the level symbols (text/compile.ts). */
function levelUpAbilities(a: AbilityOf<'keyword'>): readonly AbilityIR[] {
  if (!a.cost) return [];
  return [{
    kind: 'activated', conf: 'understood', span: dataSpan(a.span.text), cost: JSON.parse(JSON.stringify(a.cost)) as typeof a.cost,
    effect: { steps: [{ op: 'counters', on: { t: 'self' }, kind: 'level', n: 1 }] }, mana: false, timing: 'sorcery',
  }];
}

/** CR 702.55a: on a permanent, as it dies; on an instant or sorcery, as it goes to the graveyard resolving (stack.ts says so with an event of its own). */
const HAUNTS: AbilityOf<'triggered'>['effect'] = { steps: [{ op: 'haunt', what: { t: 'it' }, on: { t: 'target', i: 0, req: { what: 'object', filter: { types: ['creature'] }, min: 1, max: 1, text: 'target creature' } } }] };
const HAUNT: readonly AbilityIR[] = freeze<AbilityIR[]>([
  { kind: 'triggered', conf: 'understood', span: dataSpan('Haunt (when it dies, exile it haunting target creature)'), when: { ev: 'dies', filter: { nameIsSelf: true } }, optional: false, effect: HAUNTS },
  { kind: 'triggered', conf: 'understood', span: dataSpan('Haunt (after it resolves, exile it haunting target creature)'), zone: 'graveyard', when: { ev: 'spellBuried', filter: { nameIsSelf: true } }, optional: false, effect: HAUNTS },
]);

/** Keywords moreKeywordAbilities makes abilities for. */
export const MORE_ABILITY_KEYWORDS: readonly KeywordId[] = ['melee', 'rampage', 'renown', 'vanishing', 'storm', 'cascade', 'crew', 'saddle', 'suspend', 'syphon', 'myriad', 'mobilize', 'hideaway', 'mentor', 'evolve', 'fabricate', 'squad', 'replicate', 'firebending', 'soulbond', 'evoke',
  'ripple', 'haunt', 'encore', 'embalm', 'eternalize', 'gravestorm', 'demonstrate', 'jobSelect', 'echo', 'livingWeapon', 'forMirrodin', 'unearth', 'flanking', 'impending', 'station', 'foretell', 'plot', 'madness', 'miracle', 'casualty', 'conspire', 'levelUp', 'dethrone', 'backup', 'annihilator', 'afflict', 'bushido', 'battleCry', 'training', 'decayed', 'ingest', 'provoke', 'exploit', 'ninjutsu'];

/** The abilities one instance of a keyword stands for; none for a keyword that works some other way. */
export function moreKeywordAbilities(a: AbilityOf<'keyword'>): readonly AbilityIR[] {
  switch (a.kw) {
    case 'melee': return MELEE;
    case 'mentor': return MENTOR;
    case 'soulbond': return SOULBOND;
    case 'evolve': return EVOLVE;
    case 'exploit': return EXPLOIT;
    case 'ninjutsu': return ninjutsu(a);
    case 'evoke': return EVOKE;
    case 'flanking': return FLANKING;
    case 'impending': return IMPENDING;
    case 'foretell': return foretellAbilities(a);
    case 'plot': return plotAbilities(a);
    case 'levelUp': return levelUpAbilities(a);
    case 'haunt': return HAUNT;
    case 'miracle': return miracleAbilities(a);
    case 'madness': return madnessAbilities(a);
    case 'dethrone': return DETHRONE;
    case 'ingest': return INGEST;
    case 'provoke': return PROVOKE;
    case 'battleCry': return BATTLE_CRY;
    case 'training': return TRAINING;
    case 'decayed': return DECAYED;
    case 'backup': return backup(a);
    case 'encore': return fromYard(a, { steps: [{ op: 'encore' }] });   // CR 702.141a, effects/encore.ts
    case 'embalm': case 'eternalize': return embalmed(a);
    case 'jobSelect': return JOB_SELECT;
    case 'echo': return echo(a);
    case 'gravestorm': return GRAVESTORM;   // copyKeywords.ts
    case 'demonstrate': return DEMONSTRATE;
    case 'myriad': return MYRIAD;
    case 'syphon': return SYPHON;
    case 'storm': return STORM;       // copyKeywords.ts
    case 'cascade': return CASCADE;
    case 'squad': return SQUAD;
    case 'replicate': return REPLICATE;
    case 'casualty': return a.arg === 'x' ? CASUALTY_X : CASUALTY;
    case 'ripple': return a.n === undefined ? [] : ripple(a.n);
    case 'conspire': return CONSPIRE;
    case 'firebending': return firebending(a);
    case 'vanishing': return VANISHING;
    case 'livingWeapon': return LIVING_WEAPON;
    case 'forMirrodin': return FOR_MIRRODIN;
    case 'unearth': return unearth(a);
    case 'station': return STATION;
    case 'crew': return crewAbilities(a);
    case 'saddle': return saddleAbilities(a);
    case 'suspend': return suspendAbilities(a);
    case 'annihilator': case 'afflict': case 'bushido': case 'rampage': case 'renown': case 'mobilize': case 'hideaway': case 'fabricate': {
      if (a.x !== undefined) return a.kw === 'annihilator' || a.kw === 'afflict' || a.kw === 'bushido' || a.kw === 'mobilize' ? NUMBERED[a.kw](a.x) : NONE;
      // A number that was not read (data only: the reader always gives one) makes nothing rather than a guess.
      if (a.n === undefined || !Number.isInteger(a.n) || a.n < 1) return NONE;
      const key = a.kw + a.n;
      let known = BY_N.get(key);
      if (!known) { known = NUMBERED[a.kw](a.n); BY_N.set(key, known); }
      return known;
    }
    default: return NONE;
  }
}
