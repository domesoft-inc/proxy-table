import { describe, expect, it } from 'vitest';
import { ADVANCED_GROUPS, VERSUS_ROWS, type AdvancedStats } from '@proxytable/shared';
import { apply, eventsFor, setupEvents, viewFor, type EventDetail, type GameEvent, type SeatView } from '@proxytable/rules';
import { BRAWLER, CALM, Dice, randomMove } from '../../../rules/src/testing/player.js';
import { combatDecks, newTable, playDecks } from '../../../rules/src/testing/table.js';
import { countEvents, countView, finalStats, newCount } from './counter.js';
import { decidedByHand, finalTally, newTally, tallyEvents, tallyView, type Tally } from './tally.js';

const NAMES = ['Ann', 'Bob', 'Cam'];

interface Perm { id: string; seat: number; name?: string; types?: string[]; subs?: string[]; pt?: [number, number]; token?: boolean; many?: number; commander?: boolean; counters?: Record<string, number>; on?: string; keywords?: string[]; owner?: number }

/** A table told of by hand: what happened, then how it looks. */
class Table {
  t: Tally;
  now = 0;
  seq = 0;
  batch = 0;
  life: number[];
  field: Perm[] = [];
  waiting = 0;
  monarch: number | null = null;
  /** Commander damage dealt to the second seat. */
  commander = 0;
  /** Poison counters on the second seat. */
  poison = 0;
  hands: number[];
  status: string[];
  turn = 0;
  constructor(readonly seats = 2) {
    this.t = newTally(seats);
    this.life = Array.from({ length: seats }, () => 40);
    this.hands = this.life.map(() => 7);
    this.status = this.life.map(() => 'playing');
    this.look();
  }
  look(extra = {}): void {
    tallyView(this.t, {
      players: this.life.map((life, seat) => ({ seat, life, handCount: this.hands[seat], libraryCount: 80, status: this.status[seat], commanderDamage: seat === 1 && this.commander ? { boss: this.commander } : {}, poison: seat === 1 ? this.poison : 0, ...(this.monarch === seat ? { monarch: true } : {}) })),
      battlefield: this.field.map((p) => ({
        id: p.id, kind: p.token ? 'token' : 'card', ...(p.many ? { many: p.many } : {}), controller: p.seat, owner: p.owner ?? p.seat, counters: p.counters ?? {},
        rules: { name: p.name ?? p.id, types: p.types ?? ['creature'], subtypes: p.subs ?? [], supertypes: [], colors: [], pt: p.pt ?? null, commander: p.commander ?? false, keywords: p.keywords ?? [], attachedTo: p.on ? { obj: p.on } : null },
      })),
      exile: [], graveyards: this.life.map(() => []), stack: [], revealed: [], waiting: [{ seat: this.waiting, what: '' }], turn: { number: this.turn, active: 0, ...extra },
    } as unknown as SeatView, this.now);
  }
  /** Things that happen, in the engine's own words. A `was` is the public note of the moment. */
  does(...bodies: (Record<string, unknown> & { was?: EventDetail; because?: string })[]): this {
    const details = new Map<number, EventDetail>();
    const events = bodies.map(({ was, because, ...e }) => {
      const seq = this.seq++;
      if (was) details.set(seq, was);
      return { seq, vis: 'public', e, ...(because ? { source: because } : {}) } as unknown as GameEvent;
    });
    tallyEvents(this.t, events, false, this.now, details);
    this.look();
    return this;
  }
  next(active: number, seconds = 10): this {
    this.now += seconds * 1000;
    this.turn += 1;
    return this.does({ k: 'step', step: 'untap', turn: this.turn, active });
  }
  step(step: string): this {
    return this.does({ k: 'step', step, turn: this.turn, active: 0 });
  }
  put(...perms: Perm[]): this {
    this.field.push(...perms);
    this.look();
    return this;
  }
  /** Permanents leave together. */
  leave(ids: string[], to: string, cause: string): this {
    const batch = ++this.batch;
    const gone = this.field.filter((p) => ids.includes(p.id));
    this.field = this.field.filter((p) => !ids.includes(p.id));
    return this.does(...gone.map((p) => ({
      k: 'zone', from: 'battlefield', to, old: p.id, new: p.token ? null : `${p.id}'`, card: p.token ? null : `card-${p.id}`, seat: p.owner ?? p.seat, cause, batch,
      lki: { kind: p.token ? 'token' : 'card', name: p.name ?? p.id, types: p.types ?? ['creature'], subtypes: p.subs ?? [], supertypes: [], controller: p.seat, owner: p.owner ?? p.seat, commander: p.commander ?? false, keywords: p.keywords ?? [], power: p.pt?.[0] ?? null, colors: [] },
    })));
  }
  cast(seat: number, name: string, over: Record<string, unknown> = {}, was: EventDetail = {}, from = 'hand'): this {
    const id = `spell${this.seq}`;
    return this.does(
      { k: 'zone', from, to: 'stack', old: `old${id}`, new: id, card: `card-${name}`, seat, cause: 'cast', batch: ++this.batch, lki: { kind: 'card', zone: from, name, types: ['instant'], subtypes: [], supertypes: [], controller: seat, owner: seat, commander: false, keywords: [], colors: ['R'], manaValue: 2, ...over } },
      { k: 'cast', obj: id, controller: seat, was },
    );
  }
  hit(src: string, to: number | string, n: number, combat = false, commander: string | null = null): Record<string, unknown> {
    return { k: 'damage', src, to: typeof to === 'number' ? { player: to } : { obj: to }, n, combat, commander };
  }
  end(winners = [0]): AdvancedStats[] {
    return finalTally(this.t, NAMES.slice(0, this.seats), winners, this.now);
  }
}

describe('the list of advanced statistics', () => {
  it('has 230 figures, no key or label of a group twice', () => {
    const keys = ADVANCED_GROUPS.flatMap((g) => g.rows.map((r) => r[0]));
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys.length + VERSUS_ROWS.length).toBe(230);
    for (const g of ADVANCED_GROUPS) expect(new Set(g.rows.map((r) => r[1])).size).toBe(g.rows.length);
  });
});

describe('advanced statistics of a game told by hand', () => {
  it('counts damage by where it went and what dealt it, and not what a player does to themselves', () => {
    const g = new Table().next(0).put({ id: 'bird', seat: 0, pt: [3, 3], keywords: ['flying'] }, { id: 'imp', seat: 0, token: true, pt: [1, 1] }, { id: 'ogre', seat: 1 }, { id: 'sage', seat: 1, types: ['planeswalker'] });
    g.does(g.hit('bird', 1, 9), g.hit('imp', 1, 2), g.hit('bird', 'ogre', 3), g.hit('imp', 'sage', 1), g.hit('bird', 0, 5));
    const [ann, bob] = g.end();
    expect(ann!.values).toMatchObject({ toPlayers: 11, toCreatures: 3, toWalkers: 1, byFlyers: 12, byTokens: 3, mostDamageTurn: 15, dealt10Turn: true, dealt20Turn: false, averageHit: 3.8, biggestHitTaken: 5, hitEveryone: true, firstBlood: 'Ann', firstBloodTurn: 1, tableDamage: 20, topDamage: { name: 'bird', n: 12 }, hardestHitter: { name: 'bird', n: 9 } });
    expect(ann!.versus).toEqual([expect.objectContaining({ name: 'Bob', dealt: 11, bestHit: 9, taken: 0 })]);
    expect(bob!.values).toMatchObject({ mostTakenTurn: 11, topAbsorber: { name: 'ogre', n: 3 }, toPlayers: 0 });
    expect(bob!.versus[0]).toMatchObject({ name: 'Ann', taken: 11, worstHit: 9 });
  });

  it('settles a combat: who was blocked, who got through, who died', () => {
    const g = new Table().next(0).put({ id: 'a', seat: 0, pt: [4, 4] }, { id: 'b', seat: 0, pt: [2, 2] }, { id: 'c', seat: 0, pt: [1, 1] }, { id: 'x', seat: 1 }, { id: 'y', seat: 1 });
    g.step('declareAttackers').does(...['a', 'b', 'c'].map((obj) => ({ k: 'attack', obj, target: { player: 1 } })));
    g.step('declareBlockers').does({ k: 'block', obj: 'x', attacker: 'b' }, { k: 'block', obj: 'y', attacker: 'b' });
    g.step('combatDamage').does(g.hit('a', 1, 4, true), g.hit('c', 1, 1, true), g.hit('b', 'x', 2, true)).leave(['b', 'x'], 'graveyard', 'destroy');
    g.step('endCombat').next(1);
    const [ann, bob] = g.end();
    expect(ann!.values).toMatchObject({ attackTurns: 1, mostAttackers: 3, unblocked: 2, blocked: 1, mostBlockersOnOne: 2, attackersLost: 1, cleanCombats: 0, attackSuccess: 67, bestCombat: 7, powerSent: 7, favoriteTarget: 'Bob', strongestAttacker: { name: 'a', n: 4 }, firstAttack: 1 });
    expect(bob!.values).toMatchObject({ timesAttacked: 3, mostFaced: 3, blockersLost: 1, firstBlock: 1, noCombatDamage: false, attackTurns: 0 });
  });

  it('counts each token of a stack, as if they stood apart (rules/src/swarm.ts)', () => {
    const play = (stacked: boolean): Record<string, unknown> => {
      const ids = stacked ? ['imps'] : ['imp1', 'imp2', 'imp3', 'imp4'];
      const t = new Table().next(0);
      const many = stacked ? { many: 4 } : {};
      t.does(...ids.map((obj) => ({ k: 'created', obj, controller: 0, zone: 'battlefield', ...many })));
      t.put(...ids.map((id) => ({ id, seat: 0, name: 'Imp', pt: [1, 1] as [number, number], token: true, ...many })));
      t.step('beginCombat').does(...ids.map((obj) => ({ k: 'attack', obj, target: { player: 1 }, ...many })));
      t.step('combatDamage').does(...ids.map((src) => ({ k: 'damage', src, to: { player: 1 }, n: stacked ? 4 : 1, combat: true, commander: null, ...(stacked ? { shares: [[1, 4]] } : {}) })));
      t.does(...(stacked ? [{ k: 'life', seat: 0, delta: 4, cause: 'gain', shares: [[1, 4]] }] : ids.map(() => ({ k: 'life', seat: 0, delta: 1, cause: 'gain' }))));
      t.does(...(stacked ? [{ k: 'trigger', obj: 'a', controller: 0, many: 4 }] : ids.map((id) => ({ k: 'trigger', obj: 'a' + id, controller: 0 }))));
      t.does(...ids.map((obj) => ({ k: 'counters', on: { obj }, kind: '+1/+1', delta: 1, by: 0, ...many })));
      t.next(1);
      const s = t.t.seats[0]!;
      return { n: s.n, tokens: s.tokens, hits: s.hits, dealt: s.dealt, made: s.attacksMade, different: Object.values(s.attackers).reduce((a, b) => a + b, 0), hit: s.attacksHit, cards: s.cards, named: s.named, versus: s.versus, taken: t.t.seats[1]!.n };
    };
    expect(play(true)).toEqual(play(false));
    expect(play(true)).toMatchObject({ tokens: 4, hits: 4, dealt: 4, made: 4, different: 4, hit: 4, n: { mostTokens: 4, mostAttackers: 4, triggers: 4, timesGained: 4, biggestGain: 1, plusCounters: 4, unblocked: 4 }, taken: { biggestHitTaken: 1, timesAttacked: 4 } });
  });

  it('counts an attack turn once, each turn', () => {
    const g = new Table().next(0).put({ id: 'a', seat: 0 }, { id: 'b', seat: 0 });
    for (const active of [1, 0]) {
      g.does({ k: 'attack', obj: 'a', target: { player: 1 } }, { k: 'attack', obj: 'b', target: { player: 1 } });
      g.step('endCombat').next(active);
    }
    expect(g.end()[0]!.values).toMatchObject({ attackTurns: 2, cleanCombats: 2, differentAttackers: 2, mostAttackers: 2 });
  });

  it('reads spells: colors, cost with X, where from, whose turn', () => {
    const g = new Table().next(0);
    g.cast(0, 'Bolt').cast(0, 'Blaze', { types: ['sorcery'], manaValue: 1, manaCost: [{ kind: 'x' }, { kind: 'color' }] }, { x: 6 }).cast(0, 'Hydra', { types: ['creature'], colors: ['G', 'U'], supertypes: ['legendary'], manaValue: 5 }, {}, 'graveyard');
    g.cast(1, 'Orb', { types: ['artifact'], colors: [], commander: true });
    g.next(1).cast(0, 'Bolt');
    const [ann, bob] = g.end();
    expect(ann!.values).toMatchObject({ red: 3, green: 1, blue: 1, multicolor: 1, legendary: 1, fromGraveyard: 1, biggestX: 6, priciest: { name: 'Blaze', n: 7 }, manaValueTotal: 16, manaValueAverage: 4, mostSpellsTurn: 3, spellsOwnTurn: 3, spellsOtherTurns: 1, differentSpells: 3, mostCast: { name: 'Bolt', n: 2 }, tableSpells: 5, firstCreature: 1, firstInstant: 1 });
    expect(ann!.values.firstArtifact).toBeUndefined();
    expect(bob!.values).toMatchObject({ colorless: 1, cmdrCasts: 1, cmdrFirstCast: 1, spellsOwnTurn: 0 });
  });

  it('counts every X of a cost, and none that is not in it', () => {
    const g = new Table().next(0);
    g.cast(0, 'Twin Blaze', { manaValue: 0, manaCost: [{ kind: 'x' }, { kind: 'x' }] }, { x: 2 }).cast(0, 'Kicked', { manaValue: 3, manaCost: [] }, { x: 5 });
    expect(g.end()[0]!.values).toMatchObject({ manaValueTotal: 7, priciest: { name: 'Twin Blaze', n: 4 } });
  });

  it('tells a countered spell from a countered ability', () => {
    const g = new Table().next(0).cast(0, 'Bolt');
    const spell = Object.keys(g.t.seen).find((id) => id.startsWith('spell'))!;
    // Off the stack first, then countered, as the engine tells it.
    g.does({ k: 'activate', obj: 'ab', controller: 1, was: { name: 'Mill Stone' } }, { k: 'countered', obj: 'ab' });
    g.t.seen[spell] = { ...newSeen, name: 'Bolt' };
    g.does({ k: 'countered', obj: spell });
    const [ann, bob] = g.end();
    expect(ann!.values).toMatchObject({ countered: 1, foesCountered: 0 });
    expect(bob!.values).toMatchObject({ countered: 0, foesCountered: 1, topActivated: { name: 'Mill Stone', n: 1 }, firstAbility: 1 });
  });

  it('sees a board wipe, and tells lost from sacrificed', () => {
    const g = new Table().next(0).put({ id: 'a', seat: 0 }, { id: 'b', seat: 0 }, { id: 'x', seat: 1 }, { id: 'rock', seat: 1, types: ['artifact'] }, { id: 'gem', seat: 1, types: ['artifact'] }, { id: 'plot', seat: 1, types: ['land'] }, { id: 'boss', seat: 0, commander: true });
    g.next(1).leave(['a', 'b', 'x', 'rock'], 'graveyard', 'destroy').leave(['gem'], 'graveyard', 'sacrifice').leave(['plot'], 'exile', 'effect').leave(['boss'], 'graveyard', 'destroy');
    const [ann, bob] = g.end();
    expect(ann!.values).toMatchObject({ boardWipes: 1, tableDeaths: 4, worstLoss: 2, destroyed: 3, foesNoncreaturesLost: 1, neverLostCreature: false, cmdrDeaths: 1, firstCasualty: 'a', firstLost: 1, survivor: { name: 'a', n: 1 } });
    expect(bob!.values).toMatchObject({ noncreaturesLost: 1, sacrificed: 1, landsLost: 1, exiledPermanents: 1, destroyed: 2 });
  });

  it('gives a board wipe to whose card did it, by effect or by damage', () => {
    const g = new Table().next(0).put({ id: 'rain', seat: 1, types: ['enchantment'] }, { id: 'drake', seat: 0 }, ...['a', 'b', 'c', 'd', 'e', 'f'].map((id) => ({ id, seat: 1 })));
    const die = (ids: string[], batch: number, because?: string) => g.does(...ids.map((id) => ({
      k: 'zone', from: 'battlefield', to: 'graveyard', old: id, new: `${id}'`, card: id, seat: 1, cause: because ? 'destroy' : 'sba', batch, ...(because ? { because } : {}),
      lki: { kind: 'card', name: id, types: ['creature'], subtypes: [], controller: 1, owner: 1 },
    })));
    die(['a', 'b', 'c'], 50, 'rain');
    g.does(g.hit('drake', 'd', 3), g.hit('drake', 'e', 3), g.hit('drake', 'f', 3));
    die(['d', 'e', 'f'], 51);
    const [ann, bob] = g.end();
    expect(ann!.values).toMatchObject({ boardWipes: 2, ownWipes: 1 });
    expect(bob!.values.ownWipes).toBe(1);
  });

  it('knows a Treasure, also one made and spent at once, and the mana it gave', () => {
    const g = new Table().next(0);
    g.field.push({ id: 't1', seat: 0, token: true, types: ['artifact'], subs: ['Treasure'], name: 'Treasure' });
    g.does({ k: 'created', obj: 't1', zone: 'battlefield', controller: 0 }, { k: 'created', obj: 't2', zone: 'battlefield', controller: 0, copied: true },
      { k: 'zone', from: 'battlefield', to: 'graveyard', old: 't2', new: null, card: null, seat: 0, cause: 'sacrifice', batch: 9, lki: { kind: 'token', name: 'Treasure', types: ['artifact'], subtypes: ['Treasure'], controller: 0, owner: 0 } },
      { k: 'mana', seat: 0, source: 't2', added: ['R'] });
    expect(g.end()[0]!.values).toMatchObject({ treasures: 2, copiedTokens: 1, manaTreasures: 1, manaArtifacts: 0, sacrificed: 1, colorsMade: 1, firstToken: 1, topMana: { name: 'Treasure', n: 1 } });
  });

  it('follows the life lead, a comeback and the winning blow', () => {
    const g = new Table().next(0).put({ id: 'drake', seat: 0 }, { id: 'rat', seat: 1 });
    const lose = (seat: number, n: number, src: string): void => {
      g.life[seat]! -= n;
      g.does(g.hit(src, seat, n), { k: 'life', seat, delta: -n, cause: 'damage' });
    };
    lose(0, 39, 'rat');
    g.next(1).next(0);
    lose(1, 31, 'drake');
    g.life[0] = 21;
    g.does({ k: 'life', seat: 0, delta: 20, cause: 'gain' });
    g.status[1] = 'lost';
    g.life[1] = 0;
    g.does(g.hit('drake', 1, 9), { k: 'lost', seat: 1, why: 'life' });
    const [ann, bob] = g.end();
    expect(ann!.values).toMatchObject({ fellTo1: true, comeback: 39, leadChanges: 1, leadTurns: 1, gained20: true, endedAbove: false, lowestLife: 1, knockedOut: 1, winningBlow: { name: 'drake', n: 9 }, winningMargin: 21, firstOut: 'Bob', biggestSwing: 39 });
    expect(bob!.values).toMatchObject({ outTurn: 2, outHow: 'Out of life', leadTurns: 2, finalLife: 0 });
    expect(ann!.values.outHow).toBeUndefined();
    expect(ann!.versus[0]).toMatchObject({ lifeGap: 21 });
  });

  it('gives a knock-out to nobody when the player conceded', () => {
    const g = new Table(3).next(0).put({ id: 'drake', seat: 0 });
    g.does(g.hit('drake', 1, 9), { k: 'lost', seat: 1, why: 'conceded' }, { k: 'left', seat: 1, why: 'conceded' });
    expect(g.end([0])[0]!.values).toMatchObject({ knockedOut: 0, firstOut: 'Bob', hitEveryone: false });
    expect(g.end()[0]!.values.winningBlow).toBeUndefined();
  });

  it('times turns and thinking, and leaves out the turn the game ended in', () => {
    const g = new Table().next(0);
    g.waiting = 0;
    g.look();
    g.now += 50_000;
    g.look();
    g.waiting = 1;
    g.next(1, 10);
    g.next(0, 30).next(1, 20);
    const [ann, bob] = g.end();
    expect(ann!.values).toMatchObject({ averageTurn: 40, shortestTurn: 20, slowestDecision: 50, thinkingTime: 70, clockShare: 58, turnOrder: 1, missedDrops: 2 });
    expect(bob!.values).toMatchObject({ averageTurn: 30, thinkingTime: 50, clockShare: 42, turnOrder: 2, missedDrops: 1 });
  });

  it('counts lands, draws and hands by the turn', () => {
    const g = new Table().next(0);
    const land = (obj: string) => ({ k: 'landPlayed', obj, seat: 0 });
    g.hands[0] = 0;
    g.step('draw').does({ k: 'draw', seat: 0, n: 3 }, land('l1'), land('l2'));
    g.next(1).does({ k: 'draw', seat: 0, n: 1 }).next(0).does(land('l3')).next(1).next(0).next(1);
    expect(g.end()[0]!.values).toMatchObject({ extraDraws: 3, mostDrawnTurn: 3, landStreak: 2, extraDrops: 1, missedDrops: 1, emptyHandTurns: 3, averageHand: 0 });
  });

  it('counts the rest of the table’s goings-on', () => {
    const g = new Table().next(0).put({ id: 'sword', seat: 0, types: ['artifact'], on: 'bear' }, { id: 'bear', seat: 0, counters: { '+1/+1': 4 } }, { id: 'cow', seat: 1 });
    g.monarch = 0;
    g.does(
      { k: 'counters', on: { obj: 'bear' }, kind: '+1/+1', delta: 4, by: 0 }, { k: 'counters', on: { player: 1 }, kind: 'poison', delta: 2 }, { k: 'attach', obj: 'sword', to: { obj: 'bear' } },
      { k: 'target', obj: 's', controller: 0, targets: [{ obj: 'cow' }, { player: 1 }, { obj: 'bear' }] }, { k: 'control', obj: 'cow', from: 1, to: 0 }, { k: 'control', obj: 'cow', from: 0, to: 1 },
      { k: 'designation', as: 'monarch', seat: 0 }, { k: 'coin', seat: 0, won: true }, { k: 'roll', seat: 0, sides: 20, result: 17 }, { k: 'roll', seat: 0, sides: 20, result: 4 }, { k: 'shuffle', seat: 1 },
      { k: 'life', seat: 1, delta: -3, cause: 'loss', because: 'bear' }, { k: 'life', seat: 1, delta: -2, cause: 'payment' }, { k: 'prevented', shield: 'p', to: { obj: 'bear' }, n: 5 },
      { k: 'crew', seat: 1, obj: 'car', crew: [] }, { k: 'transform', obj: 'bear' }, { k: 'pass', seat: 1 }, { k: 'fix', seat: 1, op: {} },
    );
    g.next(1);
    const [ann, bob] = g.end();
    expect(ann!.values).toMatchObject({ plusCounters: 4, mostCountersOnOne: 4, topCounters: { name: 'bear', n: 4 }, attachments: 1, topGear: { name: 'bear', n: 1 }, targetedFoes: 2, targeted: 0, topTargeted: { name: 'bear', n: 1 }, stolen: 1, monarchTimes: 1, monarchTurns: 2, flipsWon: 1, diceRolled: 2, highestRoll: 17, averageRoll: 10.5, prevented: 5, transformed: 1 });
    expect(bob!.values).toMatchObject({ poisonTaken: 2, targeted: 2, stolenFromYou: 1, stolen: 0, lifeDrained: 3, lifePaid: 2, vehiclesCrewed: 1, passes: 1, fixes: 1, shuffles: 1 });
    expect(bob!.versus[0]).toMatchObject({ targetedYou: 2, targetedThem: 0 });
  });

  it('takes a correction by hand for no play', () => {
    const g = new Table().next(0).put({ id: 'a', seat: 0 });
    const before = g.end()[1]!.values;
    tallyEvents(g.t, [{ seq: 99, vis: 'public', e: { k: 'damage', src: 'a', to: { player: 1 }, n: 7, combat: false, commander: null } }, { seq: 100, vis: 'public', e: { k: 'life', seat: 1, delta: -7, cause: 'fix' } }] as GameEvent[], true);
    expect(g.end()[1]!.values).toEqual(before);
  });
});

const newSeen = { name: '', seat: 0, owner: 0, types: ['instant'], subs: [], supers: [], token: false, commander: false, flying: false, power: 0, at: 'gone' as const, since: 1, colors: [], value: 0, from: 'hand' };

// The same games counted by the plain statistics (counter.ts) and from the raw events must agree.
describe('whole random games', () => {
  it.each([1, 2, 3, 4])('agree with the plain count, game %i', (seed) => {
    const players = 2 + (seed % 3);
    const table = newTable(seed % 2 ? playDecks(players) : combatDecks(players), seed);
    const dice = new Dice(seed, 104729);
    let now = 0;
    let all = { tally: newTally(players), counts: Array.from({ length: players }, newCount), damage: 0, passes: 0, attacks: 0 };
    let beforeCast: typeof all | null = null;
    const feed = (events: readonly GameEvent[]): void => {
      const shown = eventsFor(table.state, table.lib, null, events, 'kept');
      const view = viewFor(table.state, table.lib, null);
      all.counts.forEach((count, seat) => {
        countEvents(count, seat, shown, false, now);
        countView(count, view, seat);
      });
      tallyEvents(all.tally, shown, false, now, new Map(events.flatMap((ev) => (ev.was ? [[ev.seq, ev.was] as const] : []))));
      tallyView(all.tally, view, now);
      for (const { e } of events) {
        if (e.k === 'damage') all.damage += e.n;
        if (e.k === 'pass') all.passes += 1;
        if (e.k === 'attack') all.attacks += 1;
      }
    };
    feed(setupEvents(table.state));
    // Not stopped halfway a cast: the plain count has it once it is on the stack, this one once it is paid for.
    for (let i = 0; i < 350 || table.state.casting; i++) {
      const move = randomMove(table, dice, seed % 2 ? CALM : BRAWLER);
      if (!move) break;
      const r = apply(table.state, table.lib, move.seat, move.action, table.state.v);
      if (!r.ok) continue;
      // As the host does: a cast that is cancelled never happened.
      if (!table.state.casting && r.state.casting) beforeCast = structuredClone(all);
      table.state = r.state;
      now += 2000;
      feed(r.events);
      if (beforeCast && r.events.some((ev) => ev.e.k === 'cancelled')) all = structuredClone(beforeCast);
      if (!r.state.casting) beforeCast = null;
    }
    const final = finalTally(all.tally, ['A', 'B', 'C', 'D'], table.state.result?.winners ?? [], now);
    const sum = (key: 'passes' | 'blocked' | 'unblocked' | 'spellsOwnTurn' | 'spellsOtherTurns'): number => final.reduce((n, f) => n + Number(f.values[key]), 0);
    expect(table.state.turn.number).toBeGreaterThan(3);
    expect(final[0]!.values.tableDamage).toBe(all.damage);
    expect(sum('passes')).toBe(all.passes);
    expect(sum('blocked') + sum('unblocked')).toBeLessThanOrEqual(all.attacks);
    expect(sum('spellsOwnTurn') + sum('spellsOtherTurns')).toBe(final[0]!.values.tableSpells);
    final.forEach((f, seat) => {
      const plain = finalStats(all.counts[seat]!, seat, table.state.turn.number, now);
      const mine = all.tally.seats[seat]!;
      expect({ spells: mine.spells, draws: mine.draws, turns: mine.ownTurns, gained: mine.gained, lost: mine.creaturesLost, tokens: mine.tokens, attacks: mine.attacksMade, mana: mine.mana, life: f.values.finalLife })
        .toEqual({ spells: plain.spells, draws: plain.draws, turns: plain.ownTurns, gained: plain.lifeGained, lost: plain.creaturesLost, tokens: plain.tokens, attacks: plain.attacks, mana: Object.values(plain.mana).reduce((a, b) => a + b, 0), life: table.state.players[seat]!.life });
      expect(f.versus.reduce((n, v) => n + v.taken, 0)).toBeLessThanOrEqual(plain.damageTaken);
      expect(JSON.stringify(f)).not.toMatch(/NaN|null|Infinity/);
    });
  });
});

describe('a game decided by a fix', () => {
  const life = (seat: number, by: number, set: number) => ({ k: 'fix', seat: by, op: { op: 'life', seat, set } });
  it('is told from play by half a life taken by hand', () => {
    const g = new Table(3).next(0).does(life(0, 0, 0));
    expect([0, 1, 2].map((s) => decidedByHand(g.t, s, [1], []))).toEqual([true, false, false]);
    expect(decidedByHand(new Table(3).next(0).does(life(0, 0, 30)).t, 0, [1], [])).toBe(false);
  });
  it('gives no one the knock-out, whoever hit them last', () => {
    const out = (byHand: boolean): unknown[] => {
      const g = new Table().next(0).put({ id: 'drake', seat: 0 }).does(new Table().hit('drake', 1, 1));
      tallyEvents(g.t, [{ seq: 99, vis: 'public', e: { k: 'lost', seat: 1, why: 'life' } } as unknown as GameEvent], byHand, 0);
      const { knockedOut, winningBlow, firstOut } = g.end()[0]!.values;
      return [knockedOut, winningBlow, firstOut];
    };
    expect(out(false)).toEqual([1, { name: 'drake', n: 1 }, 'Bob']);
    expect(out(true)).toEqual([0, undefined, 'Bob']);
  });
  it('forgives a slip that was put right', () => {
    const g = new Table().next(0).does(life(0, 0, 4));
    g.life[0] = 4;
    g.look();
    g.does(life(0, 0, 40));
    expect(decidedByHand(g.t, 0, [1], [])).toBe(false);
  });
  it('knows commander damage put there by hand from what was dealt, and forgives it once it is put right', () => {
    const damage = (set: number) => ({ k: 'fix', seat: 0, op: { op: 'commanderDamage', seat: 1, card: 'boss', set } });
    const won = (...sets: number[]): boolean => {
      const g = new Table().next(0);
      for (const set of sets) {
        g.does(damage(set));
        g.commander = set;
        g.look();
      }
      return decidedByHand(g.t, 0, [0], [1]);
    };
    expect([won(11), won(21), won(6, 12), won(11, 0), won(11, 5), won(7)]).toEqual([true, true, true, false, false, false]);
    const g = new Table();
    g.commander = 10;
    expect(decidedByHand(g.next(0).does(damage(12)).t, 0, [0], [1])).toBe(false);
  });
  it('counts the poison counters a fix really gave or took', () => {
    const won = (...deltas: number[]): boolean => {
      const g = new Table().next(0);
      for (const delta of deltas) {
        g.does({ k: 'fix', seat: 0, op: { op: 'counters', on: { player: 1 }, kind: 'poison', delta } });
        g.poison = Math.max(0, g.poison + delta);
        g.look();
      }
      return decidedByHand(g.t, 0, [0], [1]);
    };
    expect([won(10), won(-10, 10), won(10, -10), won(4)]).toEqual([true, true, false, false]);
  });
  it('takes the win from whoever did it to a computer player, not from who did it to a person', () => {
    const g = new Table(3).next(0).does(life(2, 0, 0));
    expect([decidedByHand(g.t, 0, [0], [2]), decidedByHand(g.t, 0, [0], [1]), decidedByHand(g.t, 1, [1], [2])]).toEqual([true, false, false]);
  });
  it('counts for everyone when somebody ends it by hand', () => {
    const g = new Table().next(0).does({ k: 'fix', seat: 1, op: { op: 'endGame', winners: [1] } });
    expect([0, 1].map((s) => decidedByHand(g.t, s, [1], []))).toEqual([true, true]);
  });
});
