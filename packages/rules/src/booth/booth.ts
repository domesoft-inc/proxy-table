// The commentary booth: two voices who follow a game and talk about it. J.A.R.V.I.S. calls the play and
// Veronica has opinions. Pure, and the same dice give the same words.
//
// It is given exactly what somebody watching without a seat is given (view.eventsFor and view.viewFor for
// nobody), so it cannot give away a hand. feed() turns what just happened into moments, each with a heat
// from 0 (nobody would mention it) to 10. Director decides which of them are worth the time it takes to
// say them: play never waits for the booth.
import type { SeatView } from '../contracts.js';
import type { GameEvent } from '../events.js';
import { howMany, type CardKey, type ObjId, type Seat } from '../state.js';
import { CALLS, ROASTS, type Voice } from './lines.js';
import { Story, type Then } from './story.js';

export type Kind =
  | 'start' | 'commander' | 'commanderAgain' | 'ring' | 'bomb' | 'spell' | 'aimed' | 'killed' | 'killedCommander' | 'wipe' | 'hit' | 'bigHit' | 'blocked' | 'drain'
  | 'draw' | 'tokens' | 'countered' | 'danger' | 'grudge' | 'pest' | 'bully' | 'quiet' | 'lead' | 'out' | 'outAlone' | 'headsUp' | 'win';

export interface Moment {
  kind: Kind;
  heat: number;
  turn: number;
  /** Takes the place of a waiting moment with the same key: no "aimed at" once it has hit. */
  key?: string;
  a?: Seat; b?: Seat; v?: Seat; c?: string; k?: string; n?: number; life?: number;
  /** What is so about it, given the game so far, and the card of a's that v took earlier. */
  then?: ReadonlySet<Then>; owed?: string;
}
export interface Line { voice: Voice; text: string; moment: Moment }
/** Which lines of each kind have been said. Kept from one game to the next, so that the next one sounds different. */
export type Said = Map<string, Set<number>>;
export interface BoothOptions { dice(): number; names: readonly string[]; clean?: boolean; said?: Said }

interface Thing { name: string; controller: Seat; types: readonly string[]; mv: number; commander: boolean; token: boolean; card?: CardKey | null }
/** Something that left the table. `fought`: in combat, so nobody's doing in particular. */
interface Gone { thing: Thing; by: Thing | null; fought: boolean; /** How many: a stack of tokens is as many as it stands for (swarm.ts). */ many: number }
const HOW_MANY = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight'];
const ORDINAL = ['', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth'];

/** How a commentator says a name: the front of a card with two, and a legend by its own name. */
export function spoken(name: string, legend: boolean): string {
  const front = name.split(' // ')[0]!.replace(/^A-/, '');
  return legend ? front.split(',')[0]!.replace(/ of (?:the )?[A-Z].*$/, '') : front;
}

export class Booth {
  private readonly things = new Map<ObjId, Thing>();
  private readonly casts = new Map<string, number>();
  private readonly hits = new Map<string, number>();
  private readonly pecks = new Map<string, number>();
  private readonly attackedBy = new Map<Seat, Set<Seat>>();
  private readonly lastHurt = new Map<Seat, number>();
  private readonly told = new Map<string, number>();
  private combat = new Map<string, { a: Seat; v: Seat; n: number }>();
  private blocks: Moment[] = [];
  private leader: Seat | null = null;
  private turn = 0;
  private lastKiller = new Map<Seat, Seat>();
  private lastPoisoner = new Map<Seat, Seat>();
  private alive = 0;

  private readonly story: Story;

  constructor(private readonly players: number) {
    this.story = new Story(players);
  }

  /** Once: a story does not get better for being told every turn. */
  private once(what: string, gap = Infinity): boolean {
    const last = this.told.get(what);
    if (last !== undefined && this.turn - last < gap) return false;
    this.told.set(what, this.turn);
    return true;
  }

  /** An action was taken back: this is the turn the game stands in now. */
  takeBack(turn: number): void {
    // Looked up again at the next turn.
    if (this.story.takeBack(turn)) this.leader = null;
  }

  private look(view: SeatView): void {
    for (const o of view.battlefield) {
      const had = this.things.get(o.id);
      if (had) { had.controller = o.controller; continue; }
      const r = o.rules;
      if (o.def) this.things.set(o.id, { name: o.def.name, controller: o.controller, types: r?.types ?? [], mv: 0, commander: r?.commander ?? false, token: r?.token ?? o.kind === 'token' });
    }
  }

  /** What just happened, as somebody without a seat was told of it, and how the table looks now. */
  feed(events: readonly GameEvent[], view: SeatView): Moment[] {
    const out: Moment[] = [];
    const say = (m: Omit<Moment, 'turn'>): void => void out.push({ ...m, turn: this.turn });
    const life = (s: Seat): number => view.players[s]?.life ?? 0;
    this.look(view);
    // Counted from the table every time, so that an action taken back does not leave it wrong.
    this.alive = view.players.filter((p) => p.status === 'playing').length + events.filter((ev) => ev.e.k === 'lost' || ev.e.k === 'left').length;
    const gone: Gone[] = [];
    const hurt = new Map<ObjId, { by: Thing | null; combat: boolean }>();
    const made = new Map<Seat, number>();
    const drained = new Map<ObjId, Set<Seat>>();
    for (const ev of events) {
      const e = ev.e;
      switch (e.k) {
        case 'zone': {
          const l = e.lki;
          const thing: Thing = { name: l.faceDown ? '' : l.name, controller: l.controller, types: l.types, mv: l.manaValue, commander: l.commander, token: l.kind === 'token', card: e.card };
          if (e.new !== null && !l.faceDown && l.name !== '' && l.kind !== 'ability') this.things.set(e.new, { ...thing, controller: e.from === 'battlefield' ? e.seat : thing.controller });
          if (e.from === 'battlefield' && e.to !== 'battlefield' && e.cause !== 'sacrifice' && e.cause !== 'fix' && view.players[l.controller]?.status === 'playing') {
            // What dies of damage dies by the rules, with no source of its own: the damage has one.
            const wound = ev.source === undefined ? hurt.get(e.old) : undefined;
            gone.push({ thing, by: ev.source ? this.things.get(ev.source) ?? null : wound && !wound.combat ? wound.by : null, fought: wound?.combat === true, many: howMany(l) });
          }
          break;
        }
        case 'step':
          if (e.turn !== this.turn) { this.turn = e.turn; this.stories(view, say); }
          if (e.step === 'endCombat' || e.step === 'main2' || e.step === 'end') this.settle(view, say);
          break;
        case 'cast': {
          const t = this.things.get(e.obj);
          const name = ev.was?.name ?? t?.name;
          if (!name) break;
          const c = spoken(name, t?.commander ?? false);
          if (t?.commander) {
            // The commander tax knows better than any count of ours: it goes back down when a cast is taken back.
            const key = e.controller + name, tax = t.card ? view.players.map((p) => p.commanderTax?.[t.card!]).find((x) => x !== undefined) : undefined;
            const n = tax !== undefined ? Math.max(1, tax / 2) : (this.casts.get(key) ?? 0) + 1;
            this.casts.set(key, n);
            say(n === 1 ? { kind: 'commander', heat: 6, a: e.controller, c, key: e.obj } : { kind: 'commanderAgain', heat: n > 2 ? 6 : 4, a: e.controller, c, n, key: e.obj });
          } else if (name === 'Sol Ring') {
            if (this.turn <= this.players * 3) say({ kind: 'ring', heat: this.once('ring') ? 6 : 3, a: e.controller, c, key: e.obj });
          } else if ((t?.mv ?? 0) >= 6) say({ kind: 'bomb', heat: Math.min(8, t!.mv - 1), a: e.controller, c, n: t!.mv, key: e.obj });
          else say({ kind: 'spell', heat: (t?.mv ?? 0) >= 4 ? 2 : 1, a: e.controller, c, key: e.obj });
          break;
        }
        case 'target': {
          const at = e.targets.find((x) => 'obj' in x), t = this.things.get(e.obj), on = at && 'obj' in at ? this.things.get(at.obj) : undefined;
          if (t && on && on.controller !== e.controller && on.name) say({ kind: 'aimed', heat: 2, a: e.controller, c: spoken(t.name, t.commander), v: on.controller, key: e.obj });
          break;
        }
        case 'countered': {
          const t = this.things.get(e.obj);
          if (t?.name) say({ kind: 'countered', heat: 6 + Math.min(2, t.mv / 4), v: t.controller, c: spoken(t.name, t.commander), key: e.obj });
          break;
        }
        case 'created': made.set(e.controller, (made.get(e.controller) ?? 0) + howMany(e)); break;
        case 'draw': if (e.n >= 3 && this.turn > 0) say({ kind: 'draw', heat: Math.min(6, e.n), a: e.seat, n: e.n }); break;
        case 'life':
          if (e.delta < 0 && e.cause !== 'damage') this.blame(this.lastKiller, e.seat, e.cause === 'loss' && ev.source ? this.things.get(ev.source)?.controller : undefined);
          if (e.cause === 'loss' && e.delta < 0 && ev.source) (drained.get(ev.source) ?? drained.set(ev.source, new Set()).get(ev.source)!).add(e.seat);
          break;
        case 'counters':
          if ('player' in e.on && e.kind === 'poison' && e.delta > 0) this.blame(this.lastPoisoner, e.on.player, ev.source ? this.things.get(ev.source)?.controller : undefined);
          break;
        case 'block': {
          const b = this.things.get(e.obj), a = this.things.get(e.attacker);
          const small = view.battlefield.find((o) => o.id === e.obj)?.rules?.pt, big = view.battlefield.find((o) => o.id === e.attacker)?.rules?.pt;
          if (a?.name && b?.name && small && big && big[0] >= 6 && small[0] * 2 < big[0]) this.blocks.push({ kind: 'blocked', heat: 5, turn: this.turn, a: a.controller, v: b.controller, c: spoken(a.name, a.commander), k: spoken(b.name, b.commander) });
          break;
        }
        case 'damage': {
          if ('obj' in e.to) { hurt.set(e.to.obj, { by: this.things.get(e.src) ?? null, combat: e.combat }); break; }
          if (!('player' in e.to)) break;
          this.blame(this.lastKiller, e.to.player, this.things.get(e.src)?.controller);
          if (!e.combat) break;
          const a = this.things.get(e.src)?.controller, v = e.to.player;
          if (a === undefined) break;
          const key = a + '>' + v, c = this.combat.get(key) ?? { a, v, n: 0 };
          c.n += e.n;
          const by = this.things.get(e.src)!, peck = a + by.name, pecks = (this.pecks.get(peck) ?? 0) + 1;
          if (e.n === 1 && !by.token) this.pecks.set(peck, pecks);                       // the same small thing, one damage at a time
          if (e.n === 1 && !by.token && pecks >= 4 && this.once('pest' + peck)) say({ kind: 'pest', heat: 6, a, v, c: spoken(by.name, by.commander), n: pecks });
          this.combat.set(key, c);
          this.lastHurt.set(v, this.turn);
          break;
        }
        case 'lost':
        case 'left': {
          if (this.combat.size > 0) this.story.bled(this.turn);
          this.combat.clear();
          this.alive -= 1;
          const a = e.why === 'poison' ? this.lastPoisoner.get(e.seat) : e.why === 'life' || e.why === 'commanderDamage' ? this.lastKiller.get(e.seat) : undefined;
          if (this.alive > 1) say({ kind: a === undefined ? 'outAlone' : 'out', heat: 10, v: e.seat, n: this.alive, ...(a === undefined ? {} : { a }) });
          if (this.alive === 2) {
            const [x, y] = view.players.filter((p) => p.status === 'playing');
            if (x && y) say({ kind: 'headsUp', heat: 9, a: x.seat, life: x.life, b: y.seat, n: y.life });
          }
          break;
        }
        case 'gameOver': if (!e.draw && e.winners[0] !== undefined) say({ kind: 'win', heat: 10, a: e.winners[0], life: life(e.winners[0]) }); break;
        default:
      }
    }
    this.graves(gone, say);
    for (const [a, n] of made) if (n >= 3) say({ kind: 'tokens', heat: Math.min(7, 2 + n / 2), a, n });
    for (const [src, seats] of drained) {
      const t = this.things.get(src);
      if (t && seats.size >= 2 && seats.size >= this.alive - 1) say({ kind: 'drain', heat: 3, a: t.controller, c: spoken(t.name, t.commander) });
    }
    return out.map((m) => {
      // As it was just before it happened: a line may be said some time later.
      const owed = this.story.debt(m), told: Moment = { ...m, then: this.story.about(m), ...(owed === undefined ? {} : { owed }) };
      this.story.happened(m);
      return told;
    });
  }

  /** Who hurt (or poisoned) a player last; nobody, when it was the player's own doing or cannot be told. */
  private blame(last: Map<Seat, Seat>, victim: Seat, by: Seat | undefined): void {
    if (by === undefined || by === victim) last.delete(victim);
    else last.set(victim, by);
  }

  private graves(gone: Gone[], say: (m: Omit<Moment, 'turn'>) => void): void {
    const real = gone.filter((g) => g.thing.name && !g.thing.token);
    const by = gone.find((g) => g.by)?.by ?? null;
    const many = gone.reduce((n, g) => n + g.many, 0);
    if (many >= 4 && new Set(gone.map((g) => g.thing.controller)).size >= 2) {
      // A big fight is no board wipe.
      if (by || !gone.some((g) => g.fought)) {
        say({ kind: 'wipe', heat: 10, n: many, ...(by?.name ? { a: by.controller, k: spoken(by.name, by.commander) } : {}) });
        return;
      }
    }
    for (const g of real) {
      if (!g.by || g.by.controller === g.thing.controller) continue;
      say({ kind: g.thing.commander ? 'killedCommander' : 'killed', heat: g.thing.commander ? 8 : g.thing.mv >= 5 ? 6 : 4, a: g.by.controller, k: spoken(g.by.name, g.by.commander), v: g.thing.controller, c: spoken(g.thing.name, g.thing.commander) });
    }
  }

  /** Combat is over: what it came to. */
  private settle(view: SeatView, say: (m: Omit<Moment, 'turn'>) => void): void {
    const brave = this.blocks[0];
    if (brave && this.once('blocked', this.players * 2)) say(brave);
    this.blocks = [];
    for (const { a, v, n } of this.combat.values()) {
      const left = view.players[v];
      if (!left || left.status !== 'playing') continue;
      const from = this.attackedBy.get(v) ?? new Set<Seat>();
      this.attackedBy.set(v, from.add(a));
      const key = a + '>' + v, times = (this.hits.get(key) ?? 0) + 1;
      this.hits.set(key, times);
      const big = n >= 10;
      if (!big && times >= 4 && this.once('grudge' + key, 4 * this.players)) say({ kind: 'grudge', heat: 6, a, v, n: times });
      else say({ kind: big ? 'bigHit' : 'hit', heat: big ? 8 : n >= 7 ? 5 : n / 2, a, v, n, life: left.life });
      if (from.size === this.players - 1 && this.players > 2 && this.once('bully' + v)) say({ kind: 'bully', heat: 7, v, n: from.size });
      if (left.life <= 10 && !big && this.once('danger' + v, 3 * this.players)) say({ kind: 'danger', heat: 6, v, life: left.life });
    }
    this.combat.clear();
  }

  /** At the start of a turn: what has been going on all along. */
  private stories(view: SeatView, say: (m: Omit<Moment, 'turn'>) => void): void {
    if (this.turn === 1) { say({ kind: 'start', heat: 10, n: this.players }); return; }
    const on = view.players.filter((p) => p.status === 'playing').sort((x, y) => y.life - x.life);
    if (on.length < 2 || this.turn < this.players * 2) return;
    if (on[0]!.life > on[1]!.life + 4 && on[0]!.seat !== this.leader) {
      if (this.leader !== null && this.once('lead', this.players)) say({ kind: 'lead', heat: 5, a: on[0]!.seat, life: on[0]!.life });
      this.leader = on[0]!.seat;
      this.story.leads(this.leader, this.turn);
    }
    const calm = on.find((p) => p.life >= 30 && this.turn - (this.lastHurt.get(p.seat) ?? 0) >= this.players * 3);
    if (calm && on.length > 2 && this.once('quiet' + calm.seat, this.players * 5)) say({ kind: 'quiet', heat: 6, a: calm.seat, life: calm.life });
  }
}

/** What stands in front of a line (lines.ts), and the line. */
const LINE = /^(!)?(?:\?(\w+) )?(.*)$/;
/** How often a line about this very game goes before one that would fit any. */
const ABOUT_THIS_GAME = 0.7;

/** Puts moments into words, never the same line twice while there are others. */
export class Talker {
  private readonly used: Said;
  /** Lines since she last said it: her best word wears out if it is used every time. */
  private sinceBest = 99;
  constructor(private readonly o: BoothOptions) {
    this.used = o.said ?? new Map();
  }

  private one<T>(from: readonly T[]): T {
    return from[Math.min(from.length - 1, Math.floor(this.o.dice() * from.length))]!;
  }

  private pick(from: readonly string[], key: string, m: Moment): string | null {
    const all = from.flatMap((line, i) => {
      const [, swears, then, text] = LINE.exec(line)!;
      if (this.o.clean && swears) return [];
      if (then !== undefined && !m.then?.has(then as Then)) return [];
      // Nor a line about who did it, or with what, when that cannot be told.
      if ((m.a === undefined && text!.includes('{a}')) || (m.k === undefined && text!.includes('{k}')) || (m.owed === undefined && text!.includes('{owed}'))) return [];
      return [{ i, text: text!, then }];
    });
    const fresh = all.filter(({ text }) => this.sinceBest > 9 || !text.includes('fucked'));
    const ok = fresh.length > 0 ? fresh : all;
    if (ok.length === 0) return null;
    let used = this.used.get(key);
    if (!used) this.used.set(key, used = new Set());
    let open = ok.filter(({ i }) => !used.has(i));
    if (open.length === 0) {
      // All of these have been said: from the top, but not with the one said last.
      const last = [...used].at(-1);
      for (const { i } of ok) used.delete(i);
      open = ok.length > 1 ? ok.filter(({ i }) => i !== last) : ok;
    }
    const ours = open.filter(({ then }) => then !== undefined);
    const { i, text } = this.one(ours.length > 0 && this.o.dice() < ABOUT_THIS_GAME ? ours : open);
    used.add(i);
    this.sinceBest = text.includes('fucked') ? 0 : this.sinceBest + 1;
    return text.replace(/\[([^\]]*)\]/g, (_, some: string) => this.one(some.split('|')));
  }

  private fill(text: string, m: Moment): string {
    const who = (s: Seat | undefined): string => (s === undefined ? 'somebody' : this.o.names[s] ?? 'Seat ' + (s + 1));
    const n = m.kind === 'start' ? HOW_MANY[m.n ?? 0] ?? String(m.n) : m.kind === 'commanderAgain' && text.includes('{n} time') ? ORDINAL[m.n ?? 0] ?? String(m.n) : String(m.n ?? '');
    const blanks: Record<string, string> = { a: who(m.a), b: who(m.b), v: who(m.v), c: m.c ?? 'a card', k: m.k ?? 'a card', owed: m.owed ?? 'a card', n, life: String(m.life ?? '') };
    return text.replace(/\{(\w+)\}/g, (_, blank: string) => blanks[blank] ?? '');
  }

  /** The call, and Veronica's answer when she has one: always to the big ones, now and then to the rest. */
  lines(m: Moment): Line[] {
    const call = this.pick(CALLS[m.kind], 'j' + m.kind, m);
    const out: Line[] = call === null ? [] : [{ voice: 'jarvis', text: this.fill(call, m), moment: m }];
    const back = ROASTS[m.kind];
    if (back && this.o.dice() < (m.heat >= 8 ? 1 : m.heat >= 5 ? 0.7 : 0.25)) {
      const text = this.pick(back, 'v' + m.kind, m);
      if (text !== null) out.push({ voice: 'veronica', text: this.fill(text, m), moment: m });
    }
    return out;
  }
}

/** How long a moment stays worth mentioning, in ms; the big ones are worth being late for. */
const stale = (heat: number): number => (heat >= 9 ? 30_000 : heat >= 7 ? 14_000 : 7_000);

/**
 * What to say next, now that the last line is over. Play never waits: while the booth is talking,
 * moments gather here, and when it is free it takes the one that matters most and lets go of what is
 * old or small. `least` is the heat a moment needs at all; the more is waiting, the more it needs.
 */
export class Director {
  private waiting: { m: Moment; at: number }[] = [];
  constructor(private readonly least = 5) {}

  add(moments: readonly Moment[], now: number): void {
    for (const m of moments) {
      // A card that was countered was not worth announcing after all.
      if (m.key !== undefined) this.waiting = this.waiting.filter((w) => w.m.key !== m.key || w.m.heat > m.heat);
      if (m.heat >= this.least) this.waiting.push({ m, at: now });
    }
  }

  next(now: number): Moment | null {
    this.waiting = this.waiting.filter((w) => now - w.at <= stale(w.m.heat));
    // What ends a game or a player is told in the order it happened; otherwise the hottest first.
    const big = this.waiting.find((w) => w.m.heat >= 9);
    const best = big ?? this.waiting.reduce<{ m: Moment; at: number } | null>((a, w) => (a === null || w.m.heat > a.m.heat ? w : a), null);
    if (!best) return null;
    this.waiting = this.waiting.filter((w) => w !== best && (w.m.heat >= 6 || w.at > best.at));
    return best.m;
  }

  /** The game started over or an action was taken back: nothing waiting is true any more. */
  clear(): void { this.waiting = []; }
}
