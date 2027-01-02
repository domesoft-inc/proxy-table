// A prompt being answered: what the player has picked so far, for the prompt panel and for clicks
// on the table (targets, cards to put on the bottom, attackers, blockers). Pure. It starts from the
// prompt's default answer, so the suggestion is what the player sees first and OK sends it.
import type { CardRef, RulesCard } from '@proxytable/shared';
import type { Answer, Prompt, Target } from '@proxytable/rules';
import { sameTarget } from './words.js';

const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

export interface Marks {
  objs: Set<string>;
  players: Set<number>;
}

const none = (): Marks => ({ objs: new Set(), players: new Set() });

function marksOf(targets: readonly Target[]): Marks {
  const m = none();
  for (const t of targets) {
    if ('player' in t) m.players.add(t.player);
    else m.objs.add(t.obj);
  }
  return m;
}

const STAT_WORDS = { power: 'power', toughness: 'toughness', manaValue: 'mana value' } as const;

/** What requirement i can have: what is legal for it, and a present target that may stay although it no longer is (CR 115.7d). */
export function targetsOffered(b: Extract<Prompt['body'], { k: 'targets' }>, i: number): Target[] {
  const legal = b.legal[i] ?? [];
  return [...legal, ...(b.now?.[i] ?? []).filter((t) => !legal.some((x) => sameTarget(x, t)))];
}

export class PromptDraft {
  readonly id: string;
  /** Bumped when a pick changes what the panel shows (a typed number does not). */
  version = 0;
  /** targets: one list per requirement. */
  chosen: Target[][] = [];
  /** targets: the requirement clicks on the table fill. */
  activeReq = 0;
  /** bottom, chooseObjects: picked objects in order. */
  objs: string[] = [];
  modes: number[] = [];
  /** x, chooseNumber. */
  n = 0;
  /** divide, assignDamage. */
  amounts: number[] = [];
  /** attackers: what each attacking creature attacks. */
  attacks = new Map<string, Target>();
  /** attackers: what a creature clicked on the table attacks. */
  attackTarget: Target | null = null;
  /** blockers: the attackers each blocker blocks. */
  blocks = new Map<string, string[]>();
  /** blockers: the creature clicked first, waiting for an attacker to be clicked. */
  activeBlocker: string | null = null;
  order: string[] = [];
  text = '';
  /** outside: the cards picked from the player's own card files, with the data the room needs of them. */
  brought: { ref: CardRef; cards: RulesCard[] }[] = [];

  /** power: the power of a creature on the table, for a cost paid with total power (crew, CR 702.122a); null when the caller cannot say. */
  constructor(readonly prompt: Prompt, readonly power: ((id: string) => number) | null = null) {
    this.id = prompt.id;
    const body = prompt.body as Prompt['body'] & Record<string, unknown>;
    const d = clone(prompt.default) as Answer & Record<string, unknown>;
    switch (body.k) {
      case 'targets':
        this.chosen = d.k === 'targets' ? d.chosen : body.reqs.map(() => []);
        break;
      case 'bottom':
      case 'chooseObjects':
        this.objs = d.k === 'bottom' || d.k === 'chooseObjects' ? [...d.objs] : [];
        break;
      case 'modes':
        this.modes = d.k === 'modes' ? [...d.modes] : [];
        break;
      case 'x':
        this.n = d.k === 'x' ? d.x : 0;
        break;
      case 'chooseNumber':
        this.n = d.k === 'chooseNumber' ? d.n : body.min;
        break;
      case 'divide':
        this.amounts = d.k === 'divide' ? [...d.amounts] : body.among.map(() => 0);
        break;
      case 'assignDamage':
        this.amounts = d.k === 'assignDamage' ? [...d.amounts] : body.recipients.map(() => 0);
        break;
      case 'attackers':
        if (d.k === 'attackers') for (const a of d.attacks) this.attacks.set(a.id, a.target);
        this.attackTarget = body.options.flatMap((o) => o.targets).find((t) => 'player' in t) ?? body.options[0]?.targets[0] ?? null;
        break;
      case 'blockers':
        if (d.k === 'blockers') for (const b of d.blocks) this.blocks.set(b.id, [...b.attackers]);
        break;
      case 'orderTriggers':
        this.order = d.k === 'orderTriggers' ? [...d.order] : body.items.map((i) => i.id);
        break;
      case 'chooseType':
        this.text = d.k === 'chooseType' ? d.type : '';
        break;
      default:
        break;
    }
  }

  private bump(): true {
    this.version += 1;
    return true;
  }

  /** The candidates the table highlights. */
  candidates(): Marks {
    const b = this.prompt.body;
    switch (b.k) {
      case 'targets':
        return marksOf(b.legal[this.activeReq] ? targetsOffered(b, this.activeReq).filter((t) => !this.barred(this.activeReq, t)) : b.legal.flat());
      case 'bottom':
        return { objs: new Set(b.from), players: new Set() };
      case 'chooseObjects':
        return { objs: new Set(b.from), players: new Set() };
      case 'legend':
        return { objs: new Set(b.objs), players: new Set() };
      case 'choosePlayer':
        return { objs: new Set(), players: new Set(b.options) };
      case 'attackers': {
        const m = none();
        for (const o of b.options) m.objs.add(o.id);
        return m;
      }
      case 'blockers': {
        const m = none();
        for (const o of b.options) {
          m.objs.add(o.id);
          if (this.activeBlocker === o.id) for (const a of o.canBlock) m.objs.add(a);
        }
        return m;
      }
      default:
        return none();
    }
  }

  /** What is picked, for the table to show as chosen. */
  selected(): Marks {
    const b = this.prompt.body;
    switch (b.k) {
      case 'targets':
        return marksOf(this.chosen.flat());
      case 'bottom':
      case 'chooseObjects':
        return { objs: new Set(this.objs), players: new Set() };
      case 'attackers':
        return { objs: new Set(this.attacks.keys()), players: new Set() };
      case 'blockers': {
        const m = none();
        for (const id of this.blocks.keys()) m.objs.add(id);
        if (this.activeBlocker) m.objs.add(this.activeBlocker);
        return m;
      }
      default:
        return none();
    }
  }

  /** A click on an object on the table. True when it changed the draft. */
  clickObj(id: string): boolean {
    const b = this.prompt.body;
    switch (b.k) {
      case 'targets':
        return this.toggleTarget({ obj: id });
      case 'bottom':
        return b.from.includes(id) ? this.toggleObj(id, b.n) : false;
      case 'chooseObjects':
        return b.from.includes(id) ? this.toggleObj(id, b.max) : false;
      case 'attackers': {
        const option = b.options.find((o) => o.id === id);
        if (!option) {
          // A planeswalker (or battle) that can be attacked: later clicks on creatures attack it.
          const aim = b.options.flatMap((o) => o.targets).find((x) => 'obj' in x && x.obj === id);
          if (!aim) return false;
          this.attackTarget = aim;
          return this.bump();
        }
        if (this.attacks.has(id)) this.attacks.delete(id);
        else {
          const t = (this.attackTarget && option.targets.find((x) => sameTarget(x, this.attackTarget!))) ?? option.targets[0];
          if (!t) return false;
          this.attacks.set(id, t);
        }
        return this.bump();
      }
      case 'blockers': {
        const mine = b.options.find((o) => o.id === id);
        if (mine) {
          this.activeBlocker = this.activeBlocker === id ? null : id;
          if (this.activeBlocker === null) this.blocks.delete(id);
          return this.bump();
        }
        const blocker = b.options.find((o) => o.id === this.activeBlocker);
        if (blocker && blocker.canBlock.includes(id)) {
          const now = this.blocks.get(blocker.id) ?? [];
          const next = now.includes(id) ? now.filter((a) => a !== id) : [...now, id].slice(-Math.max(1, blocker.maxBlocks));
          if (next.length === 0) this.blocks.delete(blocker.id);
          else this.blocks.set(blocker.id, next);
          if (blocker.maxBlocks <= 1) this.activeBlocker = null;
          return this.bump();
        }
        return false;
      }
      default:
        return false;
    }
  }

  /** A click on a player (their area or a chip). */
  clickPlayer(seat: number): boolean {
    const b = this.prompt.body;
    if (b.k === 'targets') return this.toggleTarget({ player: seat });
    if (b.k === 'attackers') {
      const t = b.options.flatMap((o) => o.targets).find((x) => 'player' in x && x.player === seat);
      if (!t) return false;
      this.attackTarget = t;
      return this.bump();
    }
    return false;
  }

  /** A card from outside the game: picked or put back; past the limit it takes the place of the last one. */
  toggleBrought(card: PromptDraft['brought'][number], max: number): boolean {
    const had = this.brought.some((b) => b.ref.name === card.ref.name);
    this.brought = had ? this.brought.filter((b) => b.ref.name !== card.ref.name) : [...this.brought.slice(0, max - 1), card];
    if (this.brought.length + this.objs.length > max) this.objs = [];
    return this.bump();
  }

  /** The other half of such a question: a card in exile, in the place of one from outside. */
  toggleExiled(id: string): boolean {
    this.objs = this.objs.includes(id) ? [] : [id];
    this.brought = [];
    return this.bump();
  }

  toggleObj(id: string, max: number): boolean {
    if (this.objs.includes(id)) this.objs = this.objs.filter((x) => x !== id);
    else {
      this.objs.push(id);
      if (this.objs.length > max) this.objs.shift();
    }
    return this.bump();
  }

  /** targets: whether requirement i says "another target" and t is chosen for one before it (CR 601.2c, 115.3). */
  barred(i: number, t: Target): boolean {
    const b = this.prompt.body;
    return b.k === 'targets' && b.reqs[i]?.apart === true && this.chosen.slice(0, i).some((list) => list.some((x) => sameTarget(x, t)));
  }

  /** targets: takes t for requirement i, or gives it back; one target may be chosen for two of them unless the later says "another". */
  toggleFor(i: number, t: Target): boolean {
    const b = this.prompt.body;
    if (b.k !== 'targets' || this.barred(i, t) || !targetsOffered(b, i).some((x) => sameTarget(x, t))) return false;
    const without = (list: readonly Target[]): Target[] => list.filter((x) => !sameTarget(x, t));
    const now = this.chosen[i] ?? [];
    this.activeReq = i;
    if (without(now).length < now.length) this.chosen[i] = without(now);
    else {
      this.chosen[i] = [...now, t].slice(-Math.max(1, b.reqs[i]?.max ?? 1));
      // Chosen here, it cannot be the "another target" of a later one.
      this.chosen = this.chosen.map((list, j) => (j > i && b.reqs[j]?.apart ? without(list) : list));
    }
    return this.bump();
  }

  /** A click on the table: toggles a target in the active requirement, or the first one that offers it. */
  toggleTarget(t: Target): boolean {
    const b = this.prompt.body;
    if (b.k !== 'targets') return false;
    const has = (i: number): boolean => (this.chosen[i] ?? []).some((x) => sameTarget(x, t));
    const offers = (i: number): boolean => targetsOffered(b, i).some((x) => sameTarget(x, t));
    const order = [this.activeReq, ...b.reqs.map((_, i) => i).filter((i) => i !== this.activeReq)];
    const already = order.find((i) => has(i));
    if (already !== undefined) {
      this.chosen[already] = (this.chosen[already] ?? []).filter((x) => !sameTarget(x, t));
      return this.bump();
    }
    const i = order.find((k) => offers(k) && (this.chosen[k]?.length ?? 0) < (b.reqs[k]?.max ?? 1)) ?? order.find((k) => offers(k));
    if (i === undefined) return false;
    const active = this.activeReq;
    const took = this.toggleFor(i, t);
    this.activeReq = active;
    return took;
  }

  setAttack(id: string, target: Target | null): void {
    if (target) this.attacks.set(id, target);
    else this.attacks.delete(id);
    this.bump();
  }

  /** attackers: what can be aimed at (players and planeswalkers), each once. */
  defenders(): Target[] {
    const b = this.prompt.body;
    const out: Target[] = [];
    if (b.k !== 'attackers') return out;
    for (const t of b.options.flatMap((o) => o.targets)) if (!out.some((d) => sameTarget(d, t))) out.push(t);
    return out;
  }

  /** attackers: every creature that can attack does: what is aimed at when it may, else its first choice. */
  attackAll(): boolean {
    const b = this.prompt.body;
    if (b.k !== 'attackers' || b.options.length === 0) return false;
    for (const o of b.options) {
      const t = (this.attackTarget && o.targets.find((x) => sameTarget(x, this.attackTarget!))) ?? o.targets[0];
      if (t) this.attacks.set(o.id, t);
    }
    return this.bump();
  }

  /** attackers: nothing attacks. */
  clearAttacks(): void {
    this.attacks.clear();
    this.bump();
  }

  setBlock(id: string, attackers: string[]): void {
    if (attackers.length > 0) this.blocks.set(id, attackers);
    else this.blocks.delete(id);
    this.bump();
  }

  moveTrigger(i: number, by: -1 | 1): void {
    const j = i + by;
    if (j < 0 || j >= this.order.length) return;
    [this.order[i], this.order[j]] = [this.order[j]!, this.order[i]!];
    this.bump();
  }

  toggleMode(i: number): void {
    const b = this.prompt.body;
    const max = b.k === 'modes' ? b.max : 1;
    if (this.modes.includes(i)) this.modes = this.modes.filter((m) => m !== i);
    else {
      this.modes.push(i);
      if (this.modes.length > max) this.modes.shift();
      // Modes that are worth something (CR 700.2i): the first picked make room for the new one.
      while (this.modes.length > 1 && this.worth() > max) this.modes.shift();
    }
    this.modes.sort((a, c) => a - c);
    this.bump();
  }

  /** What the picked modes are worth together; 0 when modes have no worth. */
  worth(): number {
    const b = this.prompt.body;
    return b.k === 'modes' && b.worth ? this.modes.reduce((n, m) => n + (b.worth?.[m] ?? 0), 0) : 0;
  }

  /** The total power of the picked creatures, or null when it is not known here. */
  totalPower(): number | null {
    const power = this.power;
    return power === null ? null : this.objs.reduce((sum, id) => sum + power(id), 0);
  }

  /** What the picked cards have between them, for a choice with a limit on the total ("with total mana value 4 or less", CR 608.2d). */
  picked(limit: { values: Record<string, number> }): number {
    return this.objs.reduce((sum, id) => sum + (limit.values[id] ?? 0), 0);
  }

  /** Why the targets of one requirement cannot be sent together: their total, or that they differ (TargetReq atMost, equal). */
  private together(i: number): string | null {
    const b = this.prompt.body;
    const req = b.k === 'targets' ? b.reqs[i] : undefined;
    const ids = (this.chosen[i] ?? []).flatMap((t) => ('obj' in t ? [t.obj] : []));
    const most = req?.atMost;
    if (most?.values) {
      const total = ids.reduce((sum, id) => sum + (most.values?.[id] ?? 0), 0);
      if (total > most.n) return 'Total ' + STAT_WORDS[most.stat] + ' ' + total + ': no more than ' + most.n + ' for "' + req!.text + '".';
    }
    const values = req?.equal?.values;
    if (!req?.equal || !values || new Set(ids.map((id) => values[id])).size < 2) return null;
    if (req.equal.stat === 'controller') return 'Those are not all controlled by one player.';
    return req.equal.stat === 'graveyard' ? 'Those are not all in one graveyard.' : 'Those do not have equal ' + STAT_WORDS[req.equal.stat] + '.';
  }

  /** Why the draft cannot be sent yet, or null when it can. The engine still has the last word. */
  problem(): string | null {
    const b = this.prompt.body;
    switch (b.k) {
      case 'targets': {
        const bad = b.reqs.findIndex((r, i) => (this.chosen[i]?.length ?? 0) < r.min || (this.chosen[i]?.length ?? 0) > r.max);
        if (bad >= 0) return 'Choose ' + rangeText(b.reqs[bad]!.min, b.reqs[bad]!.max) + ' for "' + b.reqs[bad]!.text + '".';
        return b.reqs.map((_, i) => this.together(i)).find((p) => p !== null) ?? null;
      }
      case 'bottom':
        return this.objs.length === b.n ? null : 'Choose ' + b.n + ' card' + (b.n === 1 ? '' : 's') + '.';
      case 'chooseObjects': {
        if (this.objs.length < b.min || this.objs.length > b.max) return 'Choose ' + rangeText(b.min, b.max) + '.';
        if (b.allOrNone && this.objs.length > 0 && this.objs.length < b.max) return 'Choose ' + b.max + ', or none.';
        if (b.atMost && this.picked(b.atMost) > b.atMost.n) return 'Total ' + STAT_WORDS[b.atMost.stat] + ' ' + this.picked(b.atMost) + ': no more than ' + b.atMost.n + '.';
        if (b.atLeast && this.picked(b.atLeast) < b.atLeast.n) return 'Total ' + STAT_WORDS[b.atLeast.stat] + ' ' + this.picked(b.atLeast) + ': ' + b.atLeast.n + ' or more is needed.';
        const total = this.totalPower();
        return b.totalPower === undefined || total === null || total >= b.totalPower ? null : 'Total power ' + total + ': ' + b.totalPower + ' or more is needed.';
      }
      case 'modes':
        if (b.orNone && this.modes.length === 0) return null;
        return this.modes.length >= b.min && this.modes.length <= b.max ? null : 'Choose ' + rangeText(b.min, b.max) + ' modes' + (b.orNone ? ', or none.' : '.');
      case 'x':
        return this.n >= (b.min ?? 0) && (b.max === null || this.n <= b.max) ? null : 'X must be ' + (b.min ?? 0) + ' to ' + (b.max ?? 'any') + '.';
      case 'chooseNumber':
        return this.n >= b.min && this.n <= b.max ? null : 'Choose a number from ' + b.min + ' to ' + b.max + '.';
      case 'divide': {
        const sum = this.amounts.reduce((a, c) => a + c, 0);
        if (b.upTo ? sum > b.total : sum !== b.total) return b.upTo ? 'Divide ' + b.total + ' at most (now ' + sum + ').' : 'Divide exactly ' + b.total + ' (now ' + sum + ').';
        if (this.amounts.some((a, i) => a > (b.most?.[i] ?? a))) return 'One of them does not have that many.';
        return this.amounts.some((a) => a < b.min) ? 'Each gets at least ' + b.min + '.' : null;
      }
      case 'assignDamage': {
        const sum = this.amounts.reduce((a, c) => a + c, 0);
        return sum === b.total ? null : 'Assign exactly ' + b.total + ' damage (now ' + sum + ').';
      }
      case 'chooseType':
        return this.text.trim() !== '' ? null : 'Choose one.';
      default:
        return null;
    }
  }

  /** The answer the draft makes, for the kinds the panel edits; null for the others. */
  answer(): Answer | null {
    const b = this.prompt.body;
    switch (b.k) {
      case 'targets':
        return { k: 'targets', chosen: b.reqs.map((_, i) => clone(this.chosen[i] ?? [])) };
      case 'bottom':
        return { k: 'bottom', objs: [...this.objs] };
      case 'chooseObjects':
        return { k: 'chooseObjects', objs: [...this.objs] };
      case 'outside':
        // By name only: the controller sends the cards themselves (rulesOutside).
        return { k: 'outside', defs: this.brought.map((b) => b.ref.name), objs: [...this.objs] };
      case 'modes':
        return { k: 'modes', modes: [...this.modes] };
      case 'x':
        return { k: 'x', x: this.n };
      case 'chooseNumber':
        return { k: 'chooseNumber', n: this.n };
      case 'divide':
        return { k: 'divide', amounts: [...this.amounts] };
      case 'assignDamage':
        return { k: 'assignDamage', amounts: [...this.amounts] };
      case 'attackers':
        return { k: 'attackers', attacks: [...this.attacks].map(([id, target]) => ({ id, target: clone(target) })) };
      case 'blockers':
        return { k: 'blockers', blocks: [...this.blocks].map(([id, attackers]) => ({ id, attackers: [...attackers] })) };
      case 'orderTriggers':
        return { k: 'orderTriggers', order: [...this.order] };
      case 'chooseType':
        return { k: 'chooseType', type: this.text.trim() };
      default:
        return null;
    }
  }
}

export function rangeText(min: number, max: number): string {
  return min === max ? String(min) : max >= 99 ? min + ' or more' : min + ' to ' + max;
}
