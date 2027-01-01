// The keyword table (CR 702): one entry per KeywordId, as data.
//
// Stage 1 item D owns this file. The table and the name lookup below are complete for what the
// contract asks (KeywordsModule). Below them, KEYWORD_RULES says what each Stage 1 keyword does
// (evasion, attack rules, damage modifiers, static hooks), with the helpers that read it.
import type { KeywordInfo, KeywordsModule } from './contracts.js';
import { KEYWORD_IDS } from './ir.js';
import type { KeywordId, Stage1Keyword } from './ir.js';

const info = (id: KeywordId, name: string, cr: string, stage: 1 | 4, takes: KeywordInfo['takes'] = 'nothing'): KeywordInfo =>
  ({ id, name, cr, stage, takes });

export const KEYWORDS: KeywordsModule['KEYWORDS'] = {
  // Stage 1: enforced from data, no text reading.
  flying: info('flying', 'Flying', '702.9', 1),
  reach: info('reach', 'Reach', '702.17', 1),
  haste: info('haste', 'Haste', '702.10', 1),
  vigilance: info('vigilance', 'Vigilance', '702.20', 1),
  firstStrike: info('firstStrike', 'First strike', '702.7', 1),
  doubleStrike: info('doubleStrike', 'Double strike', '702.4', 1),
  deathtouch: info('deathtouch', 'Deathtouch', '702.2', 1),
  lifelink: info('lifelink', 'Lifelink', '702.15', 1),
  trample: info('trample', 'Trample', '702.19', 1),
  menace: info('menace', 'Menace', '702.111', 1),
  defender: info('defender', 'Defender', '702.3', 1),
  indestructible: info('indestructible', 'Indestructible', '702.12', 1),
  // Stage 4.
  hexproof: info('hexproof', 'Hexproof', '702.11', 4),
  shroud: info('shroud', 'Shroud', '702.18', 4),
  ward: info('ward', 'Ward', '702.21', 4, 'cost'),
  protection: info('protection', 'Protection', '702.16', 4, 'quality'),
  flash: info('flash', 'Flash', '702.8', 4),
  equip: info('equip', 'Equip', '702.6', 4, 'cost'),
  enchant: info('enchant', 'Enchant', '702.5', 4, 'quality'),
  partner: info('partner', 'Partner', '702.124', 4),
  partnerWith: info('partnerWith', 'Partner with', '702.124', 4, 'name'),
  prowess: info('prowess', 'Prowess', '702.108', 4),
  undying: info('undying', 'Undying', '702.93', 4),
  persist: info('persist', 'Persist', '702.79', 4),
  crew: info('crew', 'Crew', '702.122', 4, 'number'),
  cascade: info('cascade', 'Cascade', '702.85', 4),
  fear: info('fear', 'Fear', '702.36', 4),
  intimidate: info('intimidate', 'Intimidate', '702.13', 4),
  skulk: info('skulk', 'Skulk', '702.118', 4),
  shadow: info('shadow', 'Shadow', '702.28', 4),
  horsemanship: info('horsemanship', 'Horsemanship', '702.31', 4),
  infect: info('infect', 'Infect', '702.90', 4),
  wither: info('wither', 'Wither', '702.80', 4),
  toxic: info('toxic', 'Toxic', '702.164', 4, 'number'),
  cycling: info('cycling', 'Cycling', '702.29', 4, 'cost'),
  flashback: info('flashback', 'Flashback', '702.34', 4, 'cost'),
  buyback: info('buyback', 'Buyback', '702.27', 4, 'cost'),
  cleave: info('cleave', 'Cleave', '702.148', 4, 'cost'),
  awaken: info('awaken', 'Awaken', '702.113', 4, 'cost'),
  devoid: info('devoid', 'Devoid', '702.114', 4),
  exalted: info('exalted', 'Exalted', '702.83', 4),
  changeling: info('changeling', 'Changeling', '702.73', 4),
  // Carried out through keywordAbilities.ts, keywordEnters.ts and kicker.ts.
  riot: info('riot', 'Riot', '702.136', 4),
  melee: info('melee', 'Melee', '702.121', 4),
  myriad: info('myriad', 'Myriad', '702.116', 4),
  rampage: info('rampage', 'Rampage', '702.23', 4, 'number'),
  renown: info('renown', 'Renown', '702.112', 4, 'number'),
  vanishing: info('vanishing', 'Vanishing', '702.63', 4, 'number'),
  kicker: info('kicker', 'Kicker', '702.33', 4, 'cost'),
  // Alternative costs with a condition (castWays.ts).
  spectacle: info('spectacle', 'Spectacle', '702.137', 4, 'cost'),
  escape: info('escape', 'Escape', '702.138', 4, 'cost'),
  dash: info('dash', 'Dash', '702.109', 4, 'cost'),
  blitz: info('blitz', 'Blitz', '702.152', 4, 'cost'),
  bestow: info('bestow', 'Bestow', '702.103', 4, 'cost'),
  mutate: info('mutate', 'Mutate', '702.140', 4, 'cost'),
  morph: info('morph', 'Morph', '702.37', 4, 'cost'),
  megamorph: info('megamorph', 'Megamorph', '702.37', 4, 'cost'),
  disguise: info('disguise', 'Disguise', '702.168', 4, 'cost'),
  foretell: info('foretell', 'Foretell', '702.143', 4, 'cost'),
  madness: info('madness', 'Madness', '702.35', 4, 'cost'),
  aftermath: info('aftermath', 'Aftermath', '702.127', 4),
  jumpStart: info('jumpStart', 'Jump-start', '702.133', 4),
  splice: info('splice', 'Splice', '702.47', 4, 'cost'),
  casualty: info('casualty', 'Casualty', '702.153', 4, 'number'),
  conspire: info('conspire', 'Conspire', '702.78', 4),
  miracle: info('miracle', 'Miracle', '702.94', 4, 'cost'),
  entwine: info('entwine', 'Entwine', '702.42', 4, 'cost'),
  disturb: info('disturb', 'Disturb', '702.146', 4, 'cost'),
  castConverted: info('castConverted', 'More Than Meets the Eye', '702.162', 4, 'cost'),
  prowl: info('prowl', 'Prowl', '702.76', 4, 'cost'),
  surge: info('surge', 'Surge', '702.117', 4, 'cost'),
  freerunning: info('freerunning', 'Freerunning', '702.173', 4, 'cost'),
  sneak: info('sneak', 'Sneak', '702.190', 4, 'cost'),
  emerge: info('emerge', 'Emerge', '702.119', 4, 'cost'),
  levelUp: info('levelUp', 'Level up', '702.87', 4, 'cost'),
  saddle: info('saddle', 'Saddle', '702.171', 4, 'number'),
  prototype: info('prototype', 'Prototype', '702.160', 4, 'cost'),
  startEngines: info('startEngines', 'Start your engines!', '702.179', 4),
  daybound: info('daybound', 'Daybound', '702.145', 4),
  nightbound: info('nightbound', 'Nightbound', '702.145', 4),
  plot: info('plot', 'Plot', '702.170', 4, 'cost'),
  ingest: info('ingest', 'Ingest', '702.115', 4),
  provoke: info('provoke', 'Provoke', '702.39', 4),
  dethrone: info('dethrone', 'Dethrone', '702.105', 4),
  annihilator: info('annihilator', 'Annihilator', '702.86', 4, 'number'),
  afflict: info('afflict', 'Afflict', '702.130', 4, 'number'),
  bushido: info('bushido', 'Bushido', '702.45', 4, 'number'),
  battleCry: info('battleCry', 'Battle cry', '702.91', 4),
  training: info('training', 'Training', '702.149', 4),
  decayed: info('decayed', 'Decayed', '702.147', 4),
  backup: info('backup', 'Backup', '702.165', 4, 'number'),
  evoke: info('evoke', 'Evoke', '702.74', 4, 'cost'),
  overload: info('overload', 'Overload', '702.96', 4, 'cost'),
  warp: info('warp', 'Warp', '702.185', 4, 'cost'),
  // A cast trigger that copies the spell (copyKeywords.ts, effects/copies.ts).
  storm: info('storm', 'Storm', '702.40', 4),
  // The city's blessing (blessing.ts).
  ascend: info('ascend', 'Ascend', '702.131', 4),
  storied: info('storied', 'Storied', '702.195', 4),
  // A special action from the hand and two abilities that work in exile (suspend.ts).
  suspend: info('suspend', 'Suspend', '702.62', 4, 'cost'),
  readAhead: info('readAhead', 'Read ahead', '702.155', 4),
  gift: info('gift', 'Gift', '702.174', 4),
  convoke: info('convoke', 'Convoke', '702.51', 4),
  encore: info('encore', 'Encore', '702.141', 4, 'cost'),
  embalm: info('embalm', 'Embalm', '702.128', 4, 'cost'),
  eternalize: info('eternalize', 'Eternalize', '702.129', 4, 'cost'),
  gravestorm: info('gravestorm', 'Gravestorm', '702.69', 4),
  demonstrate: info('demonstrate', 'Demonstrate', '702.144', 4),
  jobSelect: info('jobSelect', 'Job select', '702.182', 4),
  echo: info('echo', 'Echo', '702.30', 4, 'cost'),
  improvise: info('improvise', 'Improvise', '702.126', 4),
  delve: info('delve', 'Delve', '702.66', 4),
  phasing: info('phasing', 'Phasing', '702.26', 4),
  multikicker: info('multikicker', 'Multikicker', '702.33', 4, 'cost'),
  squad: info('squad', 'Squad', '702.157', 4, 'cost'),
  replicate: info('replicate', 'Replicate', '702.56', 4, 'cost'),
  rebound: info('rebound', 'Rebound', '702.88', 4),
  paradigm: info('paradigm', 'Paradigm', '702.192', 4),
  beamMeUp: info('beamMeUp', 'Beam me up', '702.196', 4, 'cost'),
  harmonize: info('harmonize', 'Harmonize', '702.180', 4, 'cost'),
  impending: info('impending', 'Impending', '702.176', 4, 'cost'),
  escalate: info('escalate', 'Escalate', '702.120', 4, 'cost'),
  tribute: info('tribute', 'Tribute', '702.104', 4, 'number'),
  ripple: info('ripple', 'Ripple', '702.60', 4, 'number'),
  haunt: info('haunt', 'Haunt', '702.55', 4),
  devour: info('devour', 'Devour', '702.82', 4, 'number'),
  dredge: info('dredge', 'Dredge', '702.52', 4, 'number'),
  flanking: info('flanking', 'Flanking', '702.25', 4),
  splitSecond: info('splitSecond', 'Split second', '702.61', 4),
  retrace: info('retrace', 'Retrace', '702.81', 4),
  mayhem: info('mayhem', 'Mayhem', '702.187', 4, 'cost'),
  unearth: info('unearth', 'Unearth', '702.84', 4, 'cost'),
  station: info('station', 'Station', '702.184', 4),
  livingWeapon: info('livingWeapon', 'Living weapon', '702.92', 4),
  sunburst: info('sunburst', 'Sunburst', '702.44', 4),
  compleated: info('compleated', 'Compleated', '702.150', 4),
  mentor: info('mentor', 'Mentor', '702.134', 4),
  exploit: info('exploit', 'Exploit', '702.110', 4),
  ninjutsu: info('ninjutsu', 'Ninjutsu', '702.49', 4, 'cost'),
  soulbond: info('soulbond', 'Soulbond', '702.95', 4),
  evolve: info('evolve', 'Evolve', '702.100', 4),
  fabricate: info('fabricate', 'Fabricate', '702.123', 4, 'number'),
  forestwalk: info('forestwalk', 'Forestwalk', '702.14', 4),
  islandwalk: info('islandwalk', 'Islandwalk', '702.14', 4),
  swampwalk: info('swampwalk', 'Swampwalk', '702.14', 4),
  mountainwalk: info('mountainwalk', 'Mountainwalk', '702.14', 4),
  nonbasicLandwalk: info('nonbasicLandwalk', 'Nonbasic landwalk', '702.14', 4),
  artifactLandwalk: info('artifactLandwalk', 'Artifact landwalk', '702.14', 4),
  legendaryLandwalk: info('legendaryLandwalk', 'Legendary landwalk', '702.14', 4),
  snowLandwalk: info('snowLandwalk', 'Snow landwalk', '702.14', 4),
  landwalkOf: info('landwalkOf', 'Landwalk', '702.14', 4),   // of the lands its filter says
  plainswalk: info('plainswalk', 'Plainswalk', '702.14', 4),
  mobilize: info('mobilize', 'Mobilize', '702.181', 4, 'number'),
  firebending: info('firebending', 'Firebending', '702.189', 4, 'number'),
  hideaway: info('hideaway', 'Hideaway', '702.75', 4, 'number'),
  umbraArmor: info('umbraArmor', 'Umbra armor', '702.89', 4),
  forMirrodin: info('forMirrodin', 'For Mirrodin!', '702.163', 4),
  // The group's own: no rule of the Comprehensive Rules to cite.
  syphon: info('syphon', 'Syphon', 'custom', 4),
};

const squash = (text: string): string => text.toLowerCase().replace(/[^a-z]/g, '');

export const keywordByName: KeywordsModule['keywordByName'] = (name) => {
  const want = squash(name);
  return KEYWORD_IDS.find((id) => squash(KEYWORDS[id].name) === want) ?? null;
};


// ---------------------------------------------------------------------------------------------
// What the Stage 1 keywords do, as data (docs section 3.4)
// ---------------------------------------------------------------------------------------------
//
// combat.ts (and sba.ts, casting.ts, mana.ts for haste and indestructible) read keyword
// behaviour from this table through the helpers below, never from a list of ifs of their own,
// so a later keyword or a granted ability changes behaviour by adding a row.

/** How one keyword changes the rules. Every field is optional: absent means "no change". */
export interface KeywordRules {
  /**
   * Evasion (CR 509.1b): the creature can't be blocked except by creatures that have at least
   * one of these keywords. Different evasion abilities are cumulative.
   */
  blockableOnlyBy?: readonly KeywordId[];
  /** Evasion: the creature can't be blocked except by this many creatures or more. */
  minBlockers?: number;
  /** The creature can't attack (CR 702.3b). */
  cantAttack?: true;
  /** The creature may attack, and use {T} and {Q} abilities, while summoning sick (CR 302.6, 702.10b-c). */
  ignoresSummoningSickness?: true;
  /** Attacking doesn't tap the creature (CR 508.1f, 702.20b). */
  attacksWithoutTapping?: true;
  /**
   * The combat damage steps the creature assigns damage in (CR 510.4): 'first' only the
   * first-strike step (CR 702.7b), 'both' both of them (CR 702.4b). Absent: the regular step.
   */
  damageSteps?: 'first' | 'both';
  /** Any nonzero damage it deals to a creature counts as lethal (CR 702.2c) and destroys it (CR 702.2b, 704.5h). */
  deathtouch?: true;
  /** Damage it deals also makes its controller gain that much life (CR 702.15b, 120.3f). */
  lifelink?: true;
  /** As an attacker, damage beyond lethal to its blockers may go to what it attacks (CR 702.19b-d). */
  trample?: true;
  /** It can't be destroyed: lethal damage and deathtouch don't destroy it (CR 702.12b, 704.5g-h). */
  indestructible?: true;
}

/** The rules of each Stage 1 keyword. Stage 4 keywords are enforced elsewhere and have no row. */
export const KEYWORD_RULES: Readonly<Record<Stage1Keyword, KeywordRules>> = {
  flying: { blockableOnlyBy: ['flying', 'reach'] },   // CR 702.9b
  reach: {},                                           // CR 702.17b: named by flying's evasion
  haste: { ignoresSummoningSickness: true },           // CR 702.10b-c
  vigilance: { attacksWithoutTapping: true },          // CR 702.20b
  firstStrike: { damageSteps: 'first' },               // CR 702.7b
  doubleStrike: { damageSteps: 'both' },               // CR 702.4b
  deathtouch: { deathtouch: true },                    // CR 702.2b-c
  lifelink: { lifelink: true },                        // CR 702.15b
  trample: { trample: true },                          // CR 702.19b
  menace: { minBlockers: 2 },                          // CR 702.111b
  defender: { cantAttack: true },                      // CR 702.3b
  indestructible: { indestructible: true },            // CR 702.12b
};

const isStage1 = (id: KeywordId): id is Stage1Keyword => Object.hasOwn(KEYWORD_RULES, id);

/** The rules of every Stage 1 keyword in a list; multiple instances are redundant (CR 702.2f and the like). */
export function rulesOf(keywords: readonly KeywordId[]): KeywordRules[] {
  return [...new Set(keywords)].filter(isStage1).map((id) => KEYWORD_RULES[id]);
}

const any = (keywords: readonly KeywordId[], test: (r: KeywordRules) => boolean): boolean => rulesOf(keywords).some(test);

/**
 * Whether a creature with blockerKeywords may block one with attackerKeywords, as far as
 * evasion by keyword goes (CR 509.1b, 702.9b, 702.17b). Menace, which counts blockers, is
 * minBlockers and is checked over the whole declaration.
 */
export function evasionAllows(attackerKeywords: readonly KeywordId[], blockerKeywords: readonly KeywordId[]): boolean {
  return rulesOf(attackerKeywords).every((r) => !r.blockableOnlyBy || r.blockableOnlyBy.some((k) => blockerKeywords.includes(k)));
}

/** The fewest creatures that may block it (CR 702.111b): 1 without menace. */
export function minBlockers(keywords: readonly KeywordId[]): number {
  return Math.max(1, ...rulesOf(keywords).map((r) => r.minBlockers ?? 1));
}

/** CR 702.3b. */
export function cantAttack(keywords: readonly KeywordId[]): boolean {
  return any(keywords, (r) => r.cantAttack === true);
}

/** CR 702.10b-c: haste, for combat.ts, casting.ts and mana.ts alike. */
export function ignoresSummoningSickness(keywords: readonly KeywordId[]): boolean {
  return any(keywords, (r) => r.ignoresSummoningSickness === true);
}

/** CR 508.1f, 702.20b. */
export function tapsToAttack(keywords: readonly KeywordId[]): boolean {
  return !any(keywords, (r) => r.attacksWithoutTapping === true);
}

/** Which combat damage steps a creature assigns damage in, by its keywords now (CR 510.4, 702.4b, 702.7b). */
export function damageSteps(keywords: readonly KeywordId[]): { first: boolean; regular: boolean } {
  const steps = rulesOf(keywords).map((r) => r.damageSteps).filter((s) => s !== undefined);
  if (steps.includes('both')) return { first: true, regular: true };
  if (steps.includes('first')) return { first: true, regular: false };
  return { first: false, regular: true };
}

/** CR 702.2. */
export function hasDeathtouch(keywords: readonly KeywordId[]): boolean {
  return any(keywords, (r) => r.deathtouch === true);
}

/** CR 702.15. */
export function hasLifelink(keywords: readonly KeywordId[]): boolean {
  return any(keywords, (r) => r.lifelink === true);
}

/** CR 702.19. */
export function hasTrample(keywords: readonly KeywordId[]): boolean {
  return any(keywords, (r) => r.trample === true);
}

/** CR 702.12b: for sba.ts, which skips CR 704.5g-h for it. */
export function isIndestructible(keywords: readonly KeywordId[]): boolean {
  return any(keywords, (r) => r.indestructible === true);
}
