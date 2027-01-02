// Counts the advanced statistics (shared progress/advanced.ts) of a whole rules game: every seat at
// once, from the events and the view a spectator is sent. So nothing here can tell of a hidden card.
import type { AdvancedKey, AdvancedStats, AdvancedValue, Named, Versus, VersusKey } from '@proxytable/shared';
import type { EventDetail, GameEvent, ObjectView, SeatView } from '@proxytable/rules';

/** An object as last seen. */
interface Seen {
  name: string;
  /** Who controls it. */
  seat: number;
  owner: number;
  types: string[];
  subs: string[];
  supers: string[];
  token: boolean;
  commander: boolean;
  flying: boolean;
  power: number;
  /** On the battlefield, on the stack, or gone this turn: damage it dealt may still be on the way. */
  at: 'field' | 'stack' | 'gone';
  /** The turn it came. */
  since: number;
  colors: string[];
  value: number;
  /** How many {X} are in its mana cost: each is the number announced, on the stack (CR 202.3e). */
  xs?: number;
  from: string;
  /** Who last dealt it damage, and in which turn: a board wipe by damage is theirs. */
  hurt?: { by: number; turn: number };
  /** A token made since the last view, which has not said yet what it is. */
  made?: true;
}

type Counts = Partial<Record<AdvancedKey, number>>;
type Award = 'topDamage' | 'topAttacker' | 'topBlocker' | 'topAbsorber' | 'topActivated' | 'topTriggered' | 'topMana' | 'topTargeted' | 'topReturned' | 'topDied' | 'mostCast';
const AWARDS: readonly Award[] = ['topDamage', 'topAttacker', 'topBlocker', 'topAbsorber', 'topActivated', 'topTriggered', 'topMana', 'topTargeted', 'topReturned', 'topDied', 'mostCast'];

interface Turn {
  damage: number;
  taken: number;
  spells: number;
  triggers: number;
  draws: number;
  mana: number;
  lands: number;
  life: number;
  /** Who this seat dealt damage to. */
  hit: number[];
}
const newTurn = (): Turn => ({ damage: 0, taken: 0, spells: 0, triggers: 0, draws: 0, mana: 0, lands: 0, life: 0, hit: [] });

interface Seat {
  /** Sums, mosts and firsts that are shown as they are. */
  n: Counts;
  named: Partial<Record<AdvancedKey, Named>>;
  /** What each card did, by name. */
  cards: Record<string, Partial<Record<Award, number>>>;
  turn: Turn;
  versus: Record<VersusKey, number>[];
  /** Figures others are worked out from. */
  spells: number;
  hits: number;
  dealt: number;
  draws: number;
  mana: number;
  gained: number;
  tokens: number;
  creaturesLost: number;
  combatTaken: number;
  ownTurns: number;
  landRun: number;
  attacksMade: number;
  attacksHit: number;
  /** The last turn it attacked in. */
  attackedOn: number;
  rolls: number;
  rolled: number;
  hands: number;
  turnTime: number;
  turnsTimed: number;
  /** The furthest behind in life since last level with the leader. */
  behind: number;
  types: string[];
  manaColors: string[];
  /** Those that attacked, and how many each stood for. */
  attackers: Record<string, number>;
  /** Combat damage by each commander to each player: "card>seat". */
  commanders: Record<string, number>;
  firstLost: string;
}

const noVersus = (): Record<VersusKey, number> => ({ dealt: 0, taken: 0, attacksOn: 0, attacksFrom: 0, bestHit: 0, worstHit: 0, targetedThem: 0, targetedYou: 0, turnsAhead: 0, lifeGap: 0 });
const newSeat = (seats: number): Seat => ({
  n: {}, named: {}, cards: {}, turn: newTurn(), versus: Array.from({ length: seats }, noVersus),
  spells: 0, hits: 0, dealt: 0, draws: 0, mana: 0, gained: 0, tokens: 0, creaturesLost: 0, combatTaken: 0, ownTurns: 0, landRun: 0,
  attacksMade: 0, attacksHit: 0, attackedOn: 0, rolls: 0, rolled: 0, hands: 0, turnTime: 0, turnsTimed: 0, behind: 0,
  types: [], manaColors: [], attackers: {}, commanders: {}, firstLost: '',
});

interface Combat {
  attackers: Record<string, { seat: number; target: number; blockers: number; hit: boolean; many?: number }>;
  blockers: string[];
  /** Attackers each seat lost. */
  lost: number[];
  damage: number[];
  /** Damage has begun: who was unblocked is settled. */
  fought: boolean;
}

/** Plain data, so that an undo can put it back. */
export interface Tally {
  seats: Seat[];
  /** The same for everyone at the table. */
  table: Counts;
  seen: Record<string, Seen>;
  combat: Combat | null;
  started: boolean;
  turn: number;
  /** Rounds of the table: the most turns anybody has begun. */
  round: number;
  active: number;
  first: number;
  step: string;
  /** When the turn began, and when the game was last heard of. */
  turnAt: number;
  heardAt: number | null;
  waiting: number[];
  thinking: number[];
  extraSeen: number;
  /** Spells and abilities, and whether anybody was dealt damage, this turn. */
  acts: number;
  hurt: boolean;
  quiet: number;
  stack: number;
  /** Who is ahead of everyone in life now, and who was last. */
  leads: number | null;
  leader: number | null;
  monarch: number | null;
  /** Zone changes that happen together share a batch. */
  batch: { id: number; lost: number[]; creatures: number; by: number[] } | null;
  /** Cards shown to everyone whose owner is not known yet. */
  shown: string[];
  out: { seat: number; why: string; turn: number }[];
  firstBlood: number | null;
  /** The last thing that cost each seat life. */
  lastHit: ({ seat: number; name: string; n: number; turn: number } | null)[];
  blow: Named | null;
  startingLife: number | null;
  /** What fixes did: by the seat that made them, how much of each seat's whole life they took (or gave back). */
  hands: number[][];
  /** Commander damage by seat and commander: as it stands, and how much of it each seat's fixes put there. */
  commanders: { dealt: Record<string, number>; byHand: Record<string, number>[] }[];
  /** The poison counters each seat has. */
  poison: number[];
  /** Someone ended the game with a fix. */
  endedByHand: boolean;
}

export const newTally = (seats: number): Tally => ({
  seats: Array.from({ length: seats }, () => newSeat(seats)), table: {}, seen: {}, combat: null, started: false,
  turn: 0, round: 0, active: -1, first: -1, step: '', turnAt: 0, heardAt: null, waiting: [], thinking: Array.from({ length: seats }, () => 0), extraSeen: 0,
  acts: 0, hurt: false, quiet: 0, stack: 0, leads: null, leader: null, monarch: null, batch: null, shown: [], out: [], firstBlood: null,
  lastHit: Array.from({ length: seats }, () => null), blow: null, startingLife: null,
  hands: Array.from({ length: seats }, () => Array.from({ length: seats }, () => 0)),
  commanders: Array.from({ length: seats }, () => ({ dealt: {}, byHand: Array.from({ length: seats }, () => ({})) })), poison: Array.from({ length: seats }, () => 0), endedByHand: false,
});

const add = (c: Counts, key: AdvancedKey, n = 1): void => void (c[key] = (c[key] ?? 0) + n);
const most = (c: Counts, key: AdvancedKey, n: number): void => void (c[key] = Math.max(c[key] ?? 0, n));
const least = (c: Counts, key: AdvancedKey, n: number): void => void (c[key] = Math.min(c[key] ?? n, n));
const note = <T>(list: T[], what: T): void => void (list.includes(what) || list.push(what));
/** The card with the most of something; the first to get there keeps it. */
function named(s: Seat, key: AdvancedKey, name: string, n: number): void {
  if (name && n > (s.named[key]?.n ?? 0)) s.named[key] = { name, n };
}
function award(s: Seat | undefined, key: Award, name: string, n = 1): void {
  if (!s || !name) return;
  // A card may be called "constructor".
  const card = Object.hasOwn(s.cards, name) ? s.cards[name]! : (s.cards[name] = {});
  card[key] = (card[key] ?? 0) + n;
}

/** A stack of tokens is as many as it stands for (rules/src/swarm.ts). */
const manyOf = (o: { many?: number | undefined }): number => o.many ?? 1;
const sumMany = (list: readonly { many?: number | undefined }[]): number => list.reduce((n, o) => n + manyOf(o), 0);
/** What one of a stack of tokens did at most, and how many of them did something: each is a hit, or a gain, of its own. */
const apart = (e: { shares?: [n: number, tokens: number][] | undefined }, n: number): { best: number; times: number } =>
  e.shares ? { best: Math.max(0, ...e.shares.map(([x]) => x)), times: e.shares.reduce((sum, [x, k]) => sum + (x > 0 ? k : 0), 0) } : { best: n, times: 1 };

type Lki = Extract<GameEvent['e'], { k: 'zone' }>['lki'];
const fromLki = (l: Lki, at: Seen['at'], seat: number, since: number): Seen => ({
  name: l.name ?? '', seat, owner: l.owner ?? seat, types: l.types ?? [], subs: l.subtypes ?? [], supers: l.supertypes ?? [], token: l.kind === 'token',
  commander: l.commander ?? false, flying: l.keywords?.includes('flying') ?? false, power: l.power ?? 0, at, since, colors: l.colors ?? [],
  value: l.manaValue ?? 0, xs: l.manaCost?.filter((s) => s.kind === 'x').length ?? 0, from: l.zone ?? '',
});

const isTreasure = (o: Seen): boolean => o.subs.some((s) => s.toLowerCase() === 'treasure');
const isOut = (t: Tally, seat: number): boolean => t.out.some((o) => o.seat === seat);

function closeCombat(t: Tally): void {
  const { combat } = t;
  if (!combat) return;
  t.seats.forEach((s, seat) => {
    const mine = Object.values(combat.attackers).filter((a) => a.seat === seat);
    most(s.n, 'bestCombat', combat.damage[seat]!);
    most(s.n, 'mostFaced', sumMany(Object.values(combat.attackers).filter((a) => a.target === seat)));
    if (!mine.length) return;
    most(s.n, 'mostAttackers', sumMany(mine));
    if (!combat.lost[seat]) add(s.n, 'cleanCombats');
    s.attacksHit += sumMany(mine.filter((a) => a.hit));
  });
  t.combat = null;
}

/** Everything that is counted by the turn. `cut`: the game ended in it, so it has no time and no missed land. */
function closeTurn(t: Tally, now: number, cut = false): void {
  closeCombat(t);
  if (!t.turn) return;
  t.quiet = t.hurt ? 0 : t.quiet + 1;
  most(t.table, 'quietStretch', t.quiet);
  most(t.table, 'busiestTurn', t.acts);
  const lives = t.seats.map((s) => s.n.finalLife ?? 0);
  t.seats.forEach((s, seat) => {
    const { turn } = s;
    most(s.n, 'mostDamageTurn', turn.damage);
    most(s.n, 'mostTakenTurn', turn.taken);
    most(s.n, 'mostSpellsTurn', turn.spells);
    most(s.n, 'mostTriggersTurn', turn.triggers);
    most(s.n, 'mostDrawnTurn', turn.draws);
    most(s.n, 'mostManaTurn', turn.mana);
    most(s.n, 'biggestSwing', Math.abs(turn.life));
    // Whoever was out before this turn need not be hit in it.
    const foes = t.seats.map((_, i) => i).filter((i) => i !== seat && !t.out.some((o) => o.seat === i && o.turn < t.turn));
    if (foes.length && foes.every((i) => turn.hit.includes(i))) add(s.n, 'hitEveryone');
    if (!isOut(t, seat)) {
      if (!turn.taken) add(s.n, 'untouchedTurns');
      if (t.leads === seat) add(s.n, 'leadTurns');
      if (t.monarch === seat) add(s.n, 'monarchTurns');
      if (Object.values(t.seen).some((o) => o.at === 'field' && o.commander && o.owner === seat)) add(s.n, 'cmdrTurns');
      for (const [foe, v] of s.versus.entries()) if (foe !== seat && !isOut(t, foe) && lives[seat]! > lives[foe]!) v.turnsAhead += 1;
    }
    if (t.active === seat) {
      if (turn.lands) {
        s.landRun += 1;
        most(s.n, 'landStreak', s.landRun);
        add(s.n, 'extraDrops', turn.lands - 1);
      } else if (!cut) {
        s.landRun = 0;
        add(s.n, 'missedDrops');
      }
    }
    if (t.active === seat && !cut) {
      const hand = s.n.finalHand ?? 0;
      s.hands += hand;
      if (!hand) add(s.n, 'emptyHandTurns');
      const seconds = (now - t.turnAt) / 1000;
      // A turn the game skipped through by itself was not played.
      if (seconds >= 1) {
        s.turnTime += seconds;
        s.turnsTimed += 1;
        least(s.n, 'shortestTurn', Math.round(seconds));
      }
    }
    s.turn = newTurn();
  });
  t.acts = 0;
  t.hurt = false;
  for (const [id, o] of Object.entries(t.seen)) if (o.at === 'gone') delete t.seen[id];
}

function damage(t: Tally, e: Extract<GameEvent['e'], { k: 'damage' }>): void {
  const src = t.seen[e.src];
  const by = src?.seat ?? -1;
  const dealer = t.seats[by];
  const thing = 'obj' in e.to ? t.seen[e.to.obj] : undefined;
  const to = 'player' in e.to ? e.to.player : (thing?.seat ?? -1);
  const hurt = t.seats[to];
  const { round } = t;
  // Each of a stack of tokens is dealt it, and each that deals some hits by itself.
  const many = manyOf(e);
  const n = e.n * many;
  const { best, times } = apart(e, e.n);
  t.hurt = true;
  add(t.table, 'tableDamage', n);
  if ('player' in e.to && hurt) {
    most(hurt.n, 'biggestHitTaken', best);
    hurt.turn.taken += e.n;
    hurt.n.firstTaken ??= round;
    if (e.combat) hurt.combatTaken += e.n;
    if (e.commander) add(hurt.n, 'cmdrDamageTaken', e.n);
    t.lastHit[to] = src ? { seat: by, name: src.name, n: e.n, turn: t.turn } : null;
  } else if (thing) award(hurt, 'topAbsorber', thing.name, n);
  // What a player does to themselves is no feat.
  if (src && dealer && thing) thing.hurt = { by, turn: t.turn };
  if (!src || !dealer || by === to) return;
  dealer.hits += times * many;
  dealer.dealt += n;
  dealer.turn.damage += n;
  dealer.n.firstDealt ??= round;
  if (src.flying) add(dealer.n, 'byFlyers', n);
  if (src.token) add(dealer.n, 'byTokens', n);
  if (src.types.includes('instant') || src.types.includes('sorcery')) add(dealer.n, 'bySpells', n);
  award(dealer, 'topDamage', src.name, n);
  named(dealer, 'hardestHitter', src.name, best);
  if (e.combat && t.combat) {
    t.combat.damage[by]! += n;
    const attacker = t.combat.attackers[e.src];
    if (attacker && ('player' in e.to || !thing?.types.includes('creature'))) attacker.hit = true;
  }
  if (!('player' in e.to)) return add(dealer.n, thing?.types.includes('creature') ? 'toCreatures' : 'toWalkers', n);
  if (!hurt) return;
  add(dealer.n, 'toPlayers', e.n);
  note(dealer.turn.hit, to);
  if (e.commander) {
    add(dealer.n, 'cmdrDamage', e.n);
    const key = `${e.commander}>${to}`;
    most(dealer.n, 'cmdrDamageBest', (dealer.commanders[key] = (dealer.commanders[key] ?? 0) + e.n));
  }
  if (t.firstBlood === null) {
    t.firstBlood = by;
    t.table.firstBloodTurn = round;
  }
  const ours = dealer.versus[to]!;
  const theirs = hurt.versus[by]!;
  ours.dealt += e.n;
  theirs.taken += e.n;
  ours.bestHit = Math.max(ours.bestHit, best);
  theirs.worstHit = Math.max(theirs.worstHit, best);
}

function moved(t: Tally, e: Extract<GameEvent['e'], { k: 'zone' }>, counts: boolean, source?: string): void {
  const { lki } = e;
  if (lki.kind === 'ability') return;
  const before = t.seen[e.old];
  const was = { ...fromLki(lki, 'gone', lki.controller ?? before?.seat ?? e.seat, before?.since ?? t.turn), ...(before?.made ? { made: true as const } : {}), ...(before?.hurt ? { hurt: before.hurt } : {}) };
  // An id nobody may know comes as ''.
  if (e.old) t.seen[e.old] = was;
  if (e.new && (e.to === 'battlefield' || e.to === 'stack')) {
    const seat = e.to === 'battlefield' && e.from === 'stack' ? was.seat : e.seat;
    t.seen[e.new] = { ...was, seat, at: e.to === 'stack' ? 'stack' : 'field', since: t.turn, from: e.from };
  }
  const shown = e.old ? t.shown.indexOf(e.old) : -1;
  if (shown >= 0) {
    t.shown.splice(shown, 1);
    add(t.seats[e.seat]!.n, 'revealed');
  }
  if (!counts || e.cause === 'left' || e.cause === 'mulligan' || e.cause === 'fix') return;

  const owner = t.seats[e.seat]!;
  const real = e.card !== null;
  const back = e.from === 'graveyard' && (e.to === 'hand' || e.to === 'battlefield' || e.to === 'stack');
  if (back && real) award(owner, 'topReturned', was.name);
  if (back && real && e.to === 'battlefield') add(owner.n, 'reanimated');
  if (back && real && e.to === 'hand') add(owner.n, 'returnedToHand');
  if (e.from === 'library' && e.cause === 'mill') add(owner.n, 'milled');
  if (e.from === 'hand' && e.cause === 'cycle') add(owner.n, 'cycled');
  if (e.from === 'hand' && (e.cause === 'discard' || e.cause === 'cleanup')) add(owner.n, 'discarded');
  const land = was.types.includes('land');
  if (e.to === 'battlefield' && real && land && e.from !== 'stack' && e.cause !== 'play') add(owner.n, 'landsPutIn');
  if (e.from !== 'battlefield') return;

  const s = t.seats[was.seat];
  if (!s) return;
  const many = manyOf(lki);
  if (t.batch?.id !== e.batch) t.batch = { id: e.batch, lost: t.seats.map(() => 0), creatures: 0, by: t.seats.map(() => 0) };
  most(s.n, 'worstLoss', (t.batch.lost[was.seat]! += many));
  const gone = e.cause !== 'sacrifice';
  if (e.cause === 'destroy') add(s.n, 'destroyed', many);
  if (!gone) add(s.n, 'sacrificed', many);
  if (e.to === 'exile') add(s.n, 'exiledPermanents', many);
  if (e.to === 'hand') add(s.n, 'bounced', many);
  if (was.made && isTreasure(was)) add(s.n, 'treasures', many);
  if (!land) named(s, 'survivor', was.name, t.turn - was.since);
  const creature = was.types.includes('creature');
  if (land && gone) add(s.n, 'landsLost', many);
  if (!land && !creature && gone) {
    add(s.n, 'noncreaturesLost', many);
    for (const other of t.seats) if (other !== s) add(other.n, 'foesNoncreaturesLost', many);
  }
  if (e.to !== 'graveyard') return;
  if (was.commander) add(owner.n, 'cmdrDeaths');
  if (!creature) return;
  s.creaturesLost += many;
  s.n.firstLost ??= t.round;
  s.firstLost ||= was.name;
  award(s, 'topDied', was.name, many);
  add(t.table, 'tableDeaths', many);
  t.table.firstDeathTurn ??= t.round;
  // Whoever's card did it, or dealt them the damage they died of.
  const by = (source === undefined ? undefined : t.seen[source]?.seat) ?? (was.hurt?.turn === t.turn ? was.hurt.by : undefined);
  if (by !== undefined && t.batch.by[by] !== undefined) t.batch.by[by]! += many;
  const before3 = t.batch.creatures < 3;
  if ((t.batch.creatures += many) >= 3 && before3) {
    add(t.table, 'boardWipes');
    const wiper = t.batch.by.indexOf(Math.max(1, ...t.batch.by));
    if (wiper >= 0) add(t.seats[wiper]!.n, 'ownWipes');
  }
  if (t.combat?.attackers[e.old]) {
    add(s.n, 'attackersLost', many);
    t.combat.lost[was.seat]! += many;
  } else if (t.combat?.blockers.includes(e.old)) add(s.n, 'blockersLost', many);
}

const COLORS = { W: 'white', U: 'blue', B: 'black', R: 'red', G: 'green' } as const;

function cast(t: Tally, id: string, seat: number, detail: EventDetail | undefined): void {
  const s = t.seats[seat];
  const spell = t.seen[id];
  if (!s) return;
  const { round } = t;
  s.spells += 1;
  s.turn.spells += 1;
  add(t.table, 'tableSpells');
  s.n.firstSpell ??= round;
  add(s.n, t.active === seat ? 'spellsOwnTurn' : 'spellsOtherTurns');
  const x = detail?.x ?? 0;
  most(s.n, 'biggestX', x);
  if (!spell) return;
  spell.seat = seat;
  const value = spell.value + x * (spell.xs ?? 0);
  add(s.n, 'manaValueTotal', value);
  named(s, 'priciest', spell.name, value);
  award(s, 'mostCast', spell.name);
  if (spell.from === 'graveyard') add(s.n, 'fromGraveyard');
  if (spell.from === 'exile') add(s.n, 'fromExile');
  for (const c of spell.colors) if (c in COLORS) add(s.n, COLORS[c as keyof typeof COLORS]);
  if (!spell.colors.length) add(s.n, 'colorless');
  if (spell.colors.length > 1) add(s.n, 'multicolor');
  if (spell.supers.includes('legendary')) add(s.n, 'legendary');
  for (const type of spell.types) note(s.types, type);
  const is = (...types: string[]): boolean => types.some((type) => spell.types.includes(type));
  if (is('creature')) s.n.firstCreature ??= round;
  if (is('instant', 'sorcery')) s.n.firstInstant ??= round;
  if (is('artifact')) s.n.firstArtifact ??= round;
  if (is('enchantment')) s.n.firstEnchantment ??= round;
  if (is('planeswalker')) s.n.firstWalker ??= round;
  if (spell.commander) {
    add(s.n, 'cmdrCasts');
    s.n.cmdrFirstCast ??= round;
  }
}

/** Something new on the stack. */
function stacked(t: Tally): void {
  t.stack += 1;
  most(t.table, 'tallestStack', t.stack);
}

/** Notes what a fix did to how the game ends. */
function fixed(t: Tally, by: number, op: Extract<GameEvent['e'], { k: 'fix' }>['op']): void {
  const took = (seat: number, share: number): void => {
    const hand = t.hands[by];
    if (hand?.[seat] !== undefined) hand[seat] += share;
  };
  if (op.op === 'endGame') t.endedByHand = true;
  else if (op.op === 'life') took(op.seat, ((t.seats[op.seat]?.n.finalLife ?? op.set) - op.set) / (t.startingLife || 20));
  else if (op.op === 'counters' && 'player' in op.on && op.kind === 'poison') {
    // No fewer than none: what was not there is not taken away either.
    const had = t.poison[op.on.player] ?? 0;
    const has = Math.max(0, had + op.delta);
    t.poison[op.on.player] = has;
    took(op.on.player, (has - had) / 10);
  }
  else if (op.op === 'commanderDamage') {
    const at = t.commanders[op.seat];
    const byHand = at?.byHand[by];
    if (!at || !byHand) return;
    const before = byHand[op.card] ?? 0;
    const after = before + op.set - (at.dealt[op.card] ?? 0);
    at.dealt[op.card] = op.set;
    byHand[op.card] = after;
    // A few points put right along with the life they cost are not to count twice.
    const share = (n: number): number => (n > 10 ? n / 21 : 0);
    took(op.seat, share(after) - share(before));
  }
}

/**
 * Whether a fix, and not play, decided the game for a seat: somebody ended it by hand, or this seat took
 * half a life or more by hand from itself and lost, or from a computer player and won. People see
 * what is done to them and can put it right; a computer player cannot.
 */
export function decidedByHand(t: Tally, seat: number, winners: readonly number[], computers: readonly number[]): boolean {
  const took = (from: number): boolean => (t.hands[seat]?.[from] ?? 0) >= 0.5;
  return t.endedByHand || (winners.includes(seat) ? computers.some((c) => c !== seat && took(c)) : took(seat));
}

/**
 * `events` as a spectator is sent them; `details` gives the public note of a moment by its seq,
 * which is taken off what is sent. `byHand`: a correction with the fix tool, which is not play.
 */
export function tallyEvents(t: Tally, events: readonly GameEvent[], byHand = false, now = 0, details?: ReadonlyMap<number, EventDetail>): void {
  for (const ev of events) {
    const { e } = ev;
    const detail = details?.get(ev.seq);
    if (e.k === 'step') {
      t.started = true;
      if (e.turn !== t.turn) {
        closeTurn(t, now);
        t.turn = e.turn;
        t.active = e.active;
        t.turnAt = now;
        if (t.first < 0) t.first = e.active;
        const s = t.seats[e.active];
        if (s) t.round = Math.max(t.round, (s.ownTurns += 1));
      }
      t.step = e.step;
      if (t.combat && !t.combat.fought && (e.step === 'firstStrikeDamage' || e.step === 'combatDamage')) {
        t.combat.fought = true;
        for (const [id, a] of Object.entries(t.combat.attackers)) if (!a.blockers && t.seen[id]?.at === 'field') add(t.seats[a.seat]!.n, 'unblocked', manyOf(a));
      }
      if (e.step === 'beginCombat' || e.step === 'endCombat' || e.step === 'main2') closeCombat(t);
      continue;
    }
    if (e.k === 'zone') {
      moved(t, e, !byHand && t.started, ev.source);
      continue;
    }
    if (e.k === 'control') {
      const o = t.seen[e.obj];
      if (o) o.seat = e.to;
      // One that goes home was not taken.
      if (byHand || o?.owner === e.to) continue;
      add(t.seats[e.to]!.n, 'stolen');
      add(t.seats[e.from]!.n, 'stolenFromYou');
      continue;
    }
    if (e.k === 'lost' || e.k === 'left') {
      if (isOut(t, e.seat)) continue;
      t.out.push({ seat: e.seat, why: e.why, turn: t.turn });
      t.seats[e.seat]!.n.outTurn = t.round;
      const hit = t.lastHit[e.seat];
      // Life taken by a fix was taken by nobody, whoever hit them last.
      const beaten = !byHand && (e.why === 'life' || e.why === 'poison' || e.why === 'commanderDamage') && hit && hit.turn === t.turn && hit.seat !== e.seat ? hit : null;
      if (beaten) add(t.seats[beaten.seat]!.n, 'knockedOut');
      t.blow = beaten && beaten.name ? { name: beaten.name, n: beaten.n } : null;
      continue;
    }
    if (e.k === 'fix') {
      add(t.seats[e.seat]!.n, 'fixes');
      fixed(t, e.seat, e.op);
      continue;
    }
    if (e.k === 'mulligan') {
      const s = t.seats[e.seat]!;
      if (e.keep) s.n.openingHand = e.handSize;
      else add(s.n, 'mulligans');
      continue;
    }
    // The opening hands and shuffles are nobody's doing.
    if (byHand || !t.started) continue;
    const { round } = t;
    switch (e.k) {
      case 'damage':
        damage(t, e);
        break;
      case 'life': {
        const s = t.seats[e.seat]!;
        s.turn.life += e.delta;
        if (e.cause === 'gain' && e.delta > 0) {
          s.gained += e.delta;
          const { best, times } = apart(e, e.delta);
          add(s.n, 'timesGained', times);
          most(s.n, 'biggestGain', best);
          s.n.firstGain ??= round;
        } else if (e.cause === 'payment') add(s.n, 'lifePaid', -e.delta);
        else if (e.cause === 'loss') {
          add(s.n, 'lifeDrained', -e.delta);
          const src = ev.source === undefined ? undefined : t.seen[ev.source];
          if (src) t.lastHit[e.seat] = { seat: src.seat, name: src.name, n: -e.delta, turn: t.turn };
        }
        break;
      }
      case 'draw': {
        const s = t.seats[e.seat]!;
        // The one card of a player's own draw step is no extra.
        const due = t.step === 'draw' && t.active === e.seat && s.turn.draws === 0 ? 1 : 0;
        s.draws += e.n;
        s.turn.draws += e.n;
        add(s.n, 'extraDraws', Math.max(0, e.n - due));
        break;
      }
      case 'cast':
        stacked(t);
        t.acts += 1;
        cast(t, e.obj, e.controller, detail);
        break;
      case 'activate':
      case 'trigger': {
        const s = t.seats[e.controller]!;
        stacked(t);
        t.acts += 1;
        const name = detail?.name ?? '';
        t.seen[e.obj] = { name, seat: e.controller, owner: e.controller, types: ['ability'], subs: [], supers: [], token: false, commander: false, flying: false, power: 0, at: 'stack', since: t.turn, colors: [], value: 0, from: '' };
        if (e.k === 'activate') {
          s.n.firstAbility ??= round;
          award(s, 'topActivated', name);
        } else {
          const many = manyOf(e);
          add(s.n, 'triggers', many);
          s.turn.triggers += many;
          award(s, 'topTriggered', name, many);
        }
        break;
      }
      case 'resolve':
        t.stack = Math.max(0, t.stack - 1);
        break;
      case 'countered':
      case 'fizzled': {
        t.stack = Math.max(0, t.stack - 1);
        const o = t.seen[e.obj];
        if (!o) break;
        if (e.k === 'fizzled') add(t.seats[o.seat]!.n, 'fizzled');
        else if (!o.types.includes('ability')) t.seats.forEach((s, seat) => add(s.n, seat === o.seat ? 'countered' : 'foesCountered'));
        break;
      }
      case 'created': {
        const s = t.seats[e.controller]!;
        if (e.zone === 'stack') {
          stacked(t);
          add(s.n, 'copies');
        } else if (e.zone === 'battlefield') {
          s.tokens += manyOf(e);
          s.n.firstToken ??= round;
          if (e.copied) add(s.n, 'copiedTokens', manyOf(e));
          t.seen[e.obj] ??= { name: '', seat: e.controller, owner: e.controller, types: [], subs: [], supers: [], token: true, commander: false, flying: false, power: 0, at: 'field', since: t.turn, colors: [], value: 0, from: '', made: true };
        }
        break;
      }
      case 'mana': {
        const s = t.seats[e.seat]!;
        const n = e.added.length;
        s.mana += n;
        s.turn.mana += n;
        for (const c of e.added) if (c in COLORS) note(s.manaColors, c);
        const o = e.source === null ? undefined : t.seen[e.source];
        if (!o) break;
        award(s, 'topMana', o.name, n);
        const from = isTreasure(o) ? 'manaTreasures' : o.types.includes('land') ? 'manaLands' : o.types.includes('creature') ? 'manaCreatures' : o.types.includes('artifact') ? 'manaArtifacts' : null;
        if (from) add(s.n, from, n);
        break;
      }
      case 'counters':
        if (e.delta <= 0) break;
        if ('player' in e.on) {
          if (e.kind === 'poison') add(t.seats[e.on.player]!.n, 'poisonTaken', e.delta);
        } else if (e.by !== undefined) add(t.seats[e.by]!.n, e.kind === '+1/+1' ? 'plusCounters' : e.kind === 'loyalty' ? 'loyaltyCounters' : 'otherCounters', e.delta * manyOf(e));
        break;
      case 'attach': {
        const o = t.seen[e.obj];
        if (e.to !== null && o) add(t.seats[o.seat]!.n, 'attachments');
        break;
      }
      case 'attack': {
        const o = t.seen[e.obj];
        const s = o && t.seats[o.seat];
        if (!o || !s) break;
        t.combat ??= { attackers: {}, blockers: [], lost: t.seats.map(() => 0), damage: t.seats.map(() => 0), fought: false };
        const player = 'player' in e.target;
        const target = 'player' in e.target ? e.target.player : (t.seen[e.target.obj]?.seat ?? -1);
        if (s.attackedOn !== t.turn) add(s.n, 'attackTurns');
        s.attackedOn = t.turn;
        t.combat.attackers[e.obj] = { seat: o.seat, target, blockers: 0, hit: false, ...(e.many === undefined ? {} : { many: e.many }) };
        const many = manyOf(e);
        s.attacksMade += many;
        s.attackers[e.obj] = Math.max(s.attackers[e.obj] ?? 0, many);
        s.n.firstAttack ??= round;
        add(s.n, 'powerSent', Math.max(0, o.power) * many);
        named(s, 'strongestAttacker', o.name, o.power);
        award(s, 'topAttacker', o.name, many);
        if (o.commander) add(t.seats[o.owner]!.n, 'cmdrAttacks');
        if (player) add(t.seats[target]!.n, 'timesAttacked', many);
        else add(s.n, 'walkerAttacks', many);
        if (target >= 0 && target !== o.seat) {
          s.versus[target]!.attacksOn += many;
          t.seats[target]!.versus[o.seat]!.attacksFrom += many;
        }
        break;
      }
      case 'block':
      case 'becameBlocked': {
        const a = t.combat?.attackers[e.k === 'block' ? e.attacker : e.obj];
        if (a) {
          a.blockers += 1;
          if (a.blockers === 1) add(t.seats[a.seat]!.n, 'blocked');
          if (e.k === 'block') most(t.seats[a.seat]!.n, 'mostBlockersOnOne', a.blockers);
        }
        const o = e.k === 'block' ? t.seen[e.obj] : undefined;
        if (!o) break;
        const s = t.seats[o.seat]!;
        s.n.firstBlock ??= round;
        // One that blocks two attackers blocked once.
        if (t.combat?.blockers.includes(e.obj)) break;
        t.combat?.blockers.push(e.obj);
        award(s, 'topBlocker', o.name);
        break;
      }
      case 'prevented': {
        const to = 'player' in e.to ? e.to.player : t.seen[e.to.obj]?.seat;
        if (to !== undefined) add(t.seats[to]!.n, 'prevented', e.n);
        break;
      }
      case 'transform': {
        const o = t.seen[e.obj];
        if (o) add(t.seats[o.seat]!.n, 'transformed');
        break;
      }
      case 'crew':
        add(t.seats[e.seat]!.n, 'vehiclesCrewed');
        break;
      case 'target':
        for (const target of e.targets) {
          const o = 'obj' in target ? t.seen[target.obj] : undefined;
          const to = 'player' in target ? target.player : o?.seat;
          if (to === undefined) continue;
          if (o) award(t.seats[to], 'topTargeted', o.name);
          if (to === e.controller) continue;
          add(t.seats[e.controller]!.n, 'targetedFoes');
          add(t.seats[to]!.n, 'targeted');
          t.seats[e.controller]!.versus[to]!.targetedThem += 1;
          t.seats[to]!.versus[e.controller]!.targetedYou += 1;
        }
        break;
      case 'landPlayed': {
        const s = t.seats[e.seat]!;
        s.turn.lands += 1;
        note(s.types, 'land');
        const o = t.seen[e.obj];
        if (o && !o.supers.includes('basic')) add(s.n, 'nonbasics');
        break;
      }
      case 'pass':
        add(t.seats[e.seat]!.n, 'passes');
        break;
      case 'designation':
        if (e.as === 'monarch' && e.seat !== null) add(t.seats[e.seat]!.n, 'monarchTimes');
        break;
      case 'coin':
        add(t.seats[e.seat]!.n, e.won ? 'flipsWon' : 'flipsLost');
        break;
      case 'roll': {
        const s = t.seats[e.seat]!;
        s.rolls += 1;
        s.rolled += e.result;
        most(s.n, 'highestRoll', e.result);
        break;
      }
      case 'shuffle':
        add(t.seats[e.seat]!.n, 'shuffles');
        break;
      case 'reveal':
        if (e.to === 'all') t.shown.push(...e.objs.filter((id) => id && !t.shown.includes(id)));
        break;
      default:
        break;
    }
  }
}

function seenOn(t: Tally, o: ObjectView): Seen {
  const before = t.seen[o.id];
  const r = o.rules;
  return {
    name: r?.name ?? o.def?.name ?? '', seat: o.controller, owner: o.owner ?? o.controller, types: r?.types ?? [], subs: r?.subtypes ?? [], supers: r?.supertypes ?? [],
    token: o.kind === 'token', commander: r?.commander ?? false, flying: r?.keywords.includes('flying') ?? false, power: r?.pt?.[0] ?? 0, at: 'field', since: before?.since ?? t.turn,
    colors: r?.colors ?? [], value: before?.value ?? 0, from: before?.from ?? '', ...(before?.hurt ? { hurt: before.hurt } : {}),
  };
}

/** The table after an action, as a spectator sees it. */
export function tallyView(t: Tally, view: SeatView, now = 0): void {
  // The time since the last action was spent by whoever the game waited for.
  const seconds = t.heardAt === null ? 0 : Math.max(0, (now - t.heardAt) / 1000);
  for (const seat of t.waiting) {
    t.thinking[seat]! += seconds;
    most(t.seats[seat]!.n, 'slowestDecision', Math.round(seconds));
  }
  t.heardAt = now;
  t.waiting = view.waiting.map((w) => w.seat);
  t.startingLife ??= view.players[0]?.life ?? null;
  t.stack = view.stack.length;
  if (view.turn.extra?.turn && t.extraSeen !== view.turn.number) {
    t.extraSeen = view.turn.number;
    add(t.seats[view.turn.active]!.n, 'extraTurns');
  }

  const seen: Record<string, Seen> = {};
  for (const [id, o] of Object.entries(t.seen)) if (o.at === 'gone') seen[id] = o;
  for (const item of view.stack) {
    const o = t.seen[item.id] ?? { name: item.source?.name ?? '', seat: item.controller, owner: item.controller, types: item.kind === 'spell' ? [] : ['ability'], subs: [], supers: [], token: false, commander: false, flying: false, power: 0, at: 'stack' as const, since: t.turn, colors: [], value: 0, from: '' };
    seen[item.id] = { ...o, seat: item.controller };
  }
  const field = view.battlefield.map((o) => {
    const now = seenOn(t, o);
    if (t.seen[o.id]?.made && isTreasure(now)) add(t.seats[now.seat]!.n, 'treasures', manyOf(o));
    seen[o.id] = now;
    return { view: o, now, many: manyOf(o) };
  });
  t.seen = seen;
  for (const o of view.revealed) {
    const at = t.shown.indexOf(o.id);
    if (at < 0) continue;
    t.shown.splice(at, 1);
    add(t.seats[o.owner]!.n, 'revealed');
  }

  const playing = view.players.filter((p) => p.status === 'playing');
  t.monarch = view.players.find((p) => p.monarch)?.seat ?? null;
  const top = Math.max(...playing.map((p) => p.life));
  const ahead = playing.filter((p) => p.life === top);
  // Level at the top, nobody leads. The last one standing leads only with more life than the others ended on.
  const leads = ahead.length === 1 && (playing.length > 1 || view.players.every((p) => p.seat === ahead[0]!.seat || p.life < top)) ? ahead[0]!.seat : null;
  t.leads = leads;
  if (t.started && leads !== null) {
    if (t.leader !== null && t.leader !== leads) add(t.table, 'leadChanges');
    t.leader = leads;
  }

  for (const p of view.players) {
    const s = t.seats[p.seat];
    if (!s) continue;
    t.commanders[p.seat]!.dealt = { ...p.commanderDamage };
    t.poison[p.seat] = p.poison ?? 0;
    // Somebody who left took their cards along: what they ended with stays as it was.
    if (p.status !== 'playing') {
      s.n.finalLife = p.life;
      least(s.n, 'lowestLife', p.life);
      continue;
    }
    s.n.finalLife = p.life;
    s.n.highestLife = Math.max(s.n.highestLife ?? p.life, p.life);
    least(s.n, 'lowestLife', p.life);
    if (p.life === 1) s.n.fellTo1 = 1;
    const gap = Math.max(...playing.filter((o) => o.seat !== p.seat).map((o) => o.life)) - p.life;
    if (gap > 0) s.behind = Math.max(s.behind, gap);
    else {
      most(s.n, 'comeback', s.behind);
      s.behind = 0;
    }
    s.n.finalHand = p.handCount;
    most(s.n, 'largestHand', p.handCount);
    s.n.libraryLeft = p.libraryCount;
    most(s.n, 'largestGraveyard', view.graveyards[p.seat]?.length ?? 0);
    most(s.n, 'largestExile', view.exile.filter((o) => o.owner === p.seat).length);
    const taxes = Object.values(p.commanderTax ?? {});
    if (taxes.length) s.n.cmdrTax = Math.max(...taxes);

    const mine = field.filter((o) => o.now.seat === p.seat);
    const creatures = mine.filter((o) => o.now.types.includes('creature'));
    const lands = sumMany(mine.filter((o) => o.now.types.includes('land')));
    const power = creatures.reduce((sum, o) => sum + Math.max(0, o.now.power) * o.many, 0);
    s.n.finalBoard = sumMany(mine);
    most(s.n, 'biggestBoard', sumMany(mine));
    most(s.n, 'mostCreatures', sumMany(creatures));
    most(s.n, 'mostTokens', sumMany(mine.filter((o) => o.now.token)));
    s.n.finalLands = lands;
    most(s.n, 'mostLands', lands);
    s.n.finalTotalPower = power;
    most(s.n, 'mostTotalPower', power);
    for (const o of creatures) {
      most(s.n, 'highestPower', o.now.power);
      most(s.n, 'highestToughness', o.view.rules?.pt?.[1] ?? 0);
      named(s, 'biggestCreature', o.now.name, o.now.power);
    }
    for (const o of mine) {
      const counters = Object.values(o.view.counters).reduce((a, b) => a + b, 0);
      most(s.n, 'mostCountersOnOne', counters);
      named(s, 'topCounters', o.now.name, counters);
      const id = o.view.id;
      named(s, 'topGear', o.now.name, field.filter((g) => {
        const on = g.view.rules?.attachedTo;
        return on && 'obj' in on && on.obj === id;
      }).length);
    }
  }
}

const HOW: Record<string, string> = {
  life: 'Out of life', poison: 'Poison', commanderDamage: 'Commander damage', drewFromEmpty: 'Empty library', conceded: 'Conceded', left: 'Left the game', effect: 'A card’s effect',
};
const MAIN_TYPES = ['creature', 'instant', 'sorcery', 'artifact', 'enchantment', 'planeswalker', 'land'];

/** Each seat's figures, once the game is over. Changes nothing: a result may be taken back and counted again. */
export function finalTally(tally: Tally, names: readonly string[], winners: readonly number[], now = 0): AdvancedStats[] {
  const t = structuredClone(tally);
  closeTurn(t, now, true);
  const life = t.seats.map((s) => s.n.finalLife ?? 0);
  const thought = t.thinking.reduce((a, b) => a + b, 0);
  const winner = winners.length === 1 ? winners[0]! : null;
  const per = (a: number, b: number): number | null => (b > 0 ? Math.round((a / b) * 10) / 10 : null);
  const share = (a: number, b: number): number | null => (b > 0 ? Math.round((a / b) * 100) : null);
  const name = (seat: number | null | undefined): string | null => (seat === null || seat === undefined || seat < 0 ? null : (names[seat] ?? null));

  return t.seats.map((s, seat): AdvancedStats => {
    for (const o of Object.values(t.seen)) if (o.at === 'field' && o.seat === seat && !o.types.includes('land')) named(s, 'survivor', o.name, t.turn - o.since);
    for (const key of AWARDS) for (const [card, did] of Object.entries(s.cards)) named(s, key, card, did[key] ?? 0);
    const { n } = s;
    const c = (key: AdvancedKey): number => n[key] ?? 0;
    const everyone = (key: AdvancedKey): number => t.table[key] ?? 0;
    const first = (key: AdvancedKey): number | null => n[key] ?? null;
    const top = (key: AdvancedKey): Named | null => s.named[key] ?? null;
    const out = t.out.find((o) => o.seat === seat);
    const favorite = s.versus.reduce<number | null>((best, v, i) => (v.attacksOn > (best === null ? 0 : s.versus[best]!.attacksOn) ? i : best), null);
    const finished = s.ownTurns - (t.active === seat ? 1 : 0);

    // Every key, so that one added to the list and not counted here does not compile.
    const all: Record<AdvancedKey, AdvancedValue | null> = {
      dealt10Turn: c('mostDamageTurn') >= 10, dealt20Turn: c('mostDamageTurn') >= 20, dealt50: s.dealt >= 50, hitEveryone: c('hitEveryone') > 0,
      fellTo1: c('fellTo1') > 0, gained20: s.gained >= 20, endedAbove: t.startingLife !== null && life[seat]! > t.startingLife,
      neverLostCreature: s.creaturesLost === 0, noCombatDamage: s.combatTaken === 0, fiveColors: Object.values(COLORS).every((key) => c(key) > 0),
      everyType: MAIN_TYPES.every((type) => s.types.includes(type)), fiveSpells: c('mostSpellsTurn') >= 5, tenCreatures: c('mostCreatures') >= 10,
      twentyTokens: s.tokens >= 20, tenLands: c('mostLands') >= 10, drew20: s.draws >= 20,

      firstBlood: name(t.firstBlood), ownFirstBlood: t.firstBlood === seat, firstBloodTurn: t.table.firstBloodTurn ?? null, firstDeathTurn: t.table.firstDeathTurn ?? null, firstOut: name(t.out[0]?.seat),
      leadChanges: everyone('leadChanges'), leadTurns: c('leadTurns'), comeback: c('comeback'), busiestTurn: everyone('busiestTurn'), tableDamage: everyone('tableDamage'),
      tableDeaths: everyone('tableDeaths'), tableSpells: everyone('tableSpells'), boardWipes: everyone('boardWipes'), ownWipes: c('ownWipes'),
      winningMargin: winner === null ? null : life[winner]! - Math.max(0, ...life.filter((_, i) => i !== winner)),
      quietStretch: everyone('quietStretch'), winningBlow: winner === null ? null : t.blow,

      topDamage: top('topDamage'), topAttacker: top('topAttacker'), topBlocker: top('topBlocker'), topAbsorber: top('topAbsorber'), topActivated: top('topActivated'),
      topTriggered: top('topTriggered'), topMana: top('topMana'), topCounters: top('topCounters'), topTargeted: top('topTargeted'), topGear: top('topGear'),
      topReturned: top('topReturned'), topDied: top('topDied'), biggestCreature: top('biggestCreature'), hardestHitter: top('hardestHitter'), firstCasualty: s.firstLost || null,

      firstCreature: first('firstCreature'), firstInstant: first('firstInstant'), firstArtifact: first('firstArtifact'), firstEnchantment: first('firstEnchantment'),
      firstWalker: first('firstWalker'), firstToken: first('firstToken'), firstBlock: first('firstBlock'), firstAbility: first('firstAbility'), firstGain: first('firstGain'),
      firstDealt: first('firstDealt'), firstTaken: first('firstTaken'), firstLost: first('firstLost'),

      toPlayers: c('toPlayers'), toCreatures: c('toCreatures'), toWalkers: c('toWalkers'), byFlyers: c('byFlyers'), byTokens: c('byTokens'), bySpells: c('bySpells'),
      mostDamageTurn: c('mostDamageTurn'), mostToOne: Math.max(0, ...s.versus.map((v) => v.dealt)), bestCombat: c('bestCombat'), averageHit: per(s.dealt, s.hits),
      damagePerTurn: per(s.dealt, s.ownTurns), opponentsHit: s.versus.filter((v) => v.dealt > 0).length, biggestHitTaken: c('biggestHitTaken'), mostTakenTurn: c('mostTakenTurn'),
      prevented: c('prevented'), untouchedTurns: c('untouchedTurns'), biggestGain: c('biggestGain'), timesGained: c('timesGained'), lifePaid: c('lifePaid'), lifeDrained: c('lifeDrained'),
      highestLife: first('highestLife'), lowestLife: first('lowestLife'), finalLife: life[seat]!, biggestSwing: c('biggestSwing'), poisonTaken: c('poisonTaken'),

      attackTurns: c('attackTurns'), mostAttackers: c('mostAttackers'), differentAttackers: Object.values(s.attackers).reduce((a, b) => a + b, 0), unblocked: c('unblocked'), blocked: c('blocked'),
      attackersLost: c('attackersLost'), blockersLost: c('blockersLost'), mostBlockersOnOne: c('mostBlockersOnOne'), timesAttacked: c('timesAttacked'), mostFaced: c('mostFaced'),
      walkerAttacks: c('walkerAttacks'), favoriteTarget: name(favorite), strongestAttacker: top('strongestAttacker'), powerSent: c('powerSent'), firstAttack: first('firstAttack'),
      cleanCombats: c('cleanCombats'), attackSuccess: share(s.attacksHit, s.attacksMade), vehiclesCrewed: c('vehiclesCrewed'),

      mostSpellsTurn: c('mostSpellsTurn'), firstSpell: first('firstSpell'), manaValueTotal: c('manaValueTotal'), manaValueAverage: per(c('manaValueTotal'), s.spells), priciest: top('priciest'),
      spellsOwnTurn: c('spellsOwnTurn'), spellsOtherTurns: c('spellsOtherTurns'), fromGraveyard: c('fromGraveyard'), fromExile: c('fromExile'), white: c('white'), blue: c('blue'),
      black: c('black'), red: c('red'), green: c('green'), colorless: c('colorless'), multicolor: c('multicolor'), legendary: c('legendary'), countered: c('countered'),
      foesCountered: c('foesCountered'), fizzled: c('fizzled'), triggers: c('triggers'), mostTriggersTurn: c('mostTriggersTurn'), copies: c('copies'), biggestX: c('biggestX'),
      differentSpells: Object.values(s.cards).filter((did) => did.mostCast).length, mostCast: top('mostCast'), tallestStack: everyone('tallestStack'),

      drawsPerTurn: per(s.draws, s.ownTurns), mostDrawnTurn: c('mostDrawnTurn'), extraDraws: c('extraDraws'), discarded: c('discarded'), milled: c('milled'), cycled: c('cycled'),
      sacrificed: c('sacrificed'), reanimated: c('reanimated'), returnedToHand: c('returnedToHand'), largestHand: c('largestHand'), averageHand: per(s.hands, finished), finalHand: c('finalHand'),
      emptyHandTurns: c('emptyHandTurns'), libraryLeft: c('libraryLeft'), largestGraveyard: c('largestGraveyard'), largestExile: c('largestExile'), shuffles: c('shuffles'),
      mulligans: c('mulligans'), openingHand: first('openingHand'), revealed: c('revealed'),

      mostManaTurn: c('mostManaTurn'), manaPerTurn: per(s.mana, s.ownTurns), manaLands: c('manaLands'), manaCreatures: c('manaCreatures'), manaArtifacts: c('manaArtifacts'),
      manaTreasures: c('manaTreasures'), colorsMade: s.manaColors.length, missedDrops: c('missedDrops'), landStreak: c('landStreak'), extraDrops: c('extraDrops'), finalLands: c('finalLands'),
      mostLands: c('mostLands'), landsLost: c('landsLost'), nonbasics: c('nonbasics'), landsPutIn: c('landsPutIn'),

      biggestBoard: c('biggestBoard'), finalBoard: c('finalBoard'), mostCreatures: c('mostCreatures'), mostTokens: c('mostTokens'), highestPower: c('highestPower'),
      highestToughness: c('highestToughness'), mostTotalPower: c('mostTotalPower'), finalTotalPower: c('finalTotalPower'), plusCounters: c('plusCounters'), loyaltyCounters: c('loyaltyCounters'),
      otherCounters: c('otherCounters'), mostCountersOnOne: c('mostCountersOnOne'), copiedTokens: c('copiedTokens'), treasures: c('treasures'), attachments: c('attachments'),
      survivor: top('survivor'), noncreaturesLost: c('noncreaturesLost'), foesNoncreaturesLost: c('foesNoncreaturesLost'), destroyed: c('destroyed'), exiledPermanents: c('exiledPermanents'),
      bounced: c('bounced'), worstLoss: c('worstLoss'), stolen: c('stolen'), stolenFromYou: c('stolenFromYou'), transformed: c('transformed'), targeted: c('targeted'), targetedFoes: c('targetedFoes'),

      cmdrCasts: c('cmdrCasts'), cmdrFirstCast: first('cmdrFirstCast'), cmdrDeaths: c('cmdrDeaths'), cmdrTax: first('cmdrTax'), cmdrDamage: c('cmdrDamage'), cmdrDamageBest: c('cmdrDamageBest'),
      cmdrDamageTaken: c('cmdrDamageTaken'), cmdrTurns: c('cmdrTurns'), cmdrAttacks: c('cmdrAttacks'),

      thinkingTime: Math.round(t.thinking[seat]!), averageTurn: s.turnsTimed ? Math.round(s.turnTime / s.turnsTimed) : null, shortestTurn: first('shortestTurn'), slowestDecision: c('slowestDecision'),
      clockShare: share(t.thinking[seat]!, thought), passes: c('passes'), extraTurns: c('extraTurns'), knockedOut: c('knockedOut'), outTurn: first('outTurn'), outHow: out ? (HOW[out.why] ?? null) : null,
      turnOrder: t.first < 0 ? null : ((seat - t.first + t.seats.length) % t.seats.length) + 1, monarchTimes: c('monarchTimes'), monarchTurns: c('monarchTurns'), flipsWon: c('flipsWon'),
      flipsLost: c('flipsLost'), diceRolled: s.rolls, highestRoll: first('highestRoll'), averageRoll: per(s.rolled, s.rolls), fixes: c('fixes'),
    };
    return {
      values: Object.fromEntries(Object.entries(all).filter(([, value]) => value !== null)) as AdvancedStats['values'],
      versus: s.versus.flatMap((v, foe): Versus[] => (foe === seat ? [] : [{ name: names[foe] ?? '', ...v, lifeGap: life[seat]! - life[foe]! }])),
    };
  });
}
