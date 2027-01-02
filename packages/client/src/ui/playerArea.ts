// Player areas. Each player has a seat plate (name, life, counters, hand and library counts, the
// graveyard, exile and command zone as small piles) and a battlefield drawn in lanes: creatures in
// front, other permanents behind them, lands at the back, nearest the player. Identical cards share
// a pile. The viewer's own area is the large one at the bottom; opponents get compact plates.
import { bigNumber } from './bigNumber.js';
import { lifeShield } from './lifePanel.js';
import type { CardView, PlayerSummary, PublicZone } from '@proxytable/shared';
import { LIMITS } from '@proxytable/shared';
import { dropZone, setPile, setStack } from './cards.js';
import { h, setChildren, setText } from './dom.js';
import { groupsCards } from './grouping.js';
import { sharedPilesOf, type SharedPiles } from './sharedPiles.js';
import { LifePanel } from './lifePanel.js';
import { numberField, openMenu, type MenuEntry } from './menus.js';
import { rulesClasses, rulesLabels } from './rules/cardRules.js';
import type { Slot, Ui } from './uiTypes.js';
import {
  arrangeBattlefield, commanderDamage, initialOf, LANES, playerCounters, playerName, unitSpan, stackableCopies, viewerOf, type BattlefieldFacts, type BattlefieldUnit, type Lane,
} from './viewModel.js';

/** What a rules game knows about battlefield cards: their real types, what is attached to what, their state. */
export function factsOf(ui: Ui): BattlefieldFacts {
  const rules = ui.rules;
  // A card with something on it never hides in a pile of its kind: the chain has to reach it.
  const hosts = new Set<string>();
  for (const p of ui.view.players) {
    for (const c of p.zones.battlefield) {
      const on = rules ? rules.object(c.iid)?.rules?.attachedTo : c.attachedTo !== undefined ? { obj: c.attachedTo } : undefined;
      if (on && 'obj' in on) hosts.add(on.obj);
    }
  }
  const apart = (card: CardView): string => (hosts.has(card.iid) ? card.iid : '');
  /** Each card is asked about more than once for one drawing. */
  const signed = new Map<string, string>();
  if (!rules) return { host: (card) => card.attachedTo ?? null, signature: (card) => JSON.stringify([apart(card), card.attacking ?? null, card.attachedTo ? card.iid : null]) };
  return {
    lane: (card) => {
      const types = rules.object(card.iid)?.rules?.types;
      if (!types || card.faceDown) return undefined;
      return types.includes('creature') ? 'creatures' : types.includes('land') ? 'lands' : 'others';
    },
    host: (card) => {
      const to = rules.object(card.iid)?.rules?.attachedTo;
      return to && 'obj' in to ? to.obj : null;
    },
    // Two cards share a pile only when the game says the same about both.
    signature: (card) => {
      const known = signed.get(card.iid);
      if (known !== undefined) return known;
      // The badges name their targets; two permanents can share a name, so the ids are compared too.
      const r = rules.object(card.iid)?.rules;
      // What is picked and not yet confirmed counts as well.
      const targets = [r?.attacking ?? null, r?.blocking ?? [], r?.attachedTo ?? null, rules.draft?.attacks.get(card.iid) ?? null, rules.draft?.blocks.get(card.iid) ?? []];
      const signature = JSON.stringify([apart(card), targets, rulesClasses(rules, card), rulesLabels(rules, card, 'battlefield').map((b) => `${b.cls}:${b.text}`)]);
      signed.set(card.iid, signature);
      return signature;
    },
  };
}

/** Lanes from the far edge of an area to the near one. The viewer's lands are at the bottom, an opponent's at the top. */
const OWN_ORDER: readonly Lane[] = ['creatures', 'others', 'lands'];
const OPPONENT_ORDER: readonly Lane[] = ['lands', 'others', 'creatures'];
const LANE_TITLE: Readonly<Record<Lane, string>> = { creatures: 'Creatures', others: 'Other permanents', lands: 'Lands' };

interface Wrapper {
  el: HTMLElement;
  /** The cards the wrapper stands for right now. */
  cards: CardView[];
  control: HTMLElement;
}

/** One player's battlefield in lanes, with piles of identical cards. */
export class Battlefield {
  readonly element: HTMLElement;
  private readonly lanes: Record<Lane, HTMLElement>;
  /** The cards (iids) of the piles the player split up: they stay loose when one of them is tapped. */
  private readonly fanned = new Set<string>();
  /** The cards the player stacked by hand. */
  private readonly stacked = new Set<string>();
  /** Whose battlefield this is, and the arrangement of theirs that was last taken over. */
  private seat = -1;
  private taken: SharedPiles | undefined;
  /** Pile, fan and attachment wrappers by unit key: kept across renders so a click on them is never lost. */
  private readonly wrappers = new Map<string, Wrapper>();

  constructor(
    private readonly ui: () => Ui,
    private readonly mine: boolean,
  ) {
    this.lanes = {
      creatures: h('div.bf-row.creatures', { dataset: { lane: 'creatures' } }),
      others: h('div.bf-row.others', { dataset: { lane: 'others' } }),
      lands: h('div.bf-row.lands', { dataset: { lane: 'lands' } }),
    };
    for (const lane of LANES) this.lanes[lane].setAttribute('aria-label', LANE_TITLE[lane]);
    this.element = h(mine ? 'div.bf' : 'div.bf.small', { dataset: { aim: 'battlefield' } }, ...(mine ? OWN_ORDER : OPPONENT_ORDER).map((lane) => this.lanes[lane]));
  }

  /** The cards that could be stacked with one, as of the last render. */
  private copies: (card: CardView) => string[] = () => [];

  /** Offers, on a card's menu, to stack it with the copies that are not in its pile yet. */
  private offerStack(el: HTMLElement, card: CardView, have: number): void {
    const iids = this.copies(card);
    setStack(el, iids.length <= have ? null : { count: iids.length, stack: () => this.stack(iids) });
  }

  private stack(iids: readonly string[]): void {
    for (const iid of iids) {
      this.stacked.add(iid);
      this.fanned.delete(iid);
    }
    this.arranged();
  }

  /** The player arranged their piles: everyone else is shown the same. Another's board stays one's own look. */
  private arranged(): void {
    const ui = this.ui();
    ui.rerender();
    const watching = ui.spectating === true || ui.rules?.spectator === true || ui.pov !== undefined;
    if (this.mine && !watching) void ui.send({ t: 'piles', fanned: [...this.fanned], stacked: [...this.stacked] });
  }

  render(cards: readonly CardView[], seat: number): void {
    const ui = this.ui();
    const shared = sharedPilesOf(seat);
    // Theirs replaces what is here when they change it, or when this board becomes another player's.
    if (shared !== this.taken || seat !== this.seat) {
      this.seat = seat;
      this.taken = shared;
      if (shared) {
        this.fanned.clear();
        this.stacked.clear();
        for (const iid of shared.fanned) this.fanned.add(iid);
        for (const iid of shared.stacked) this.stacked.add(iid);
      }
    }
    const slot: Slot = this.mine ? 'main' : 'opp';
    const facts = factsOf(ui);
    const lanes = arrangeBattlefield(cards, ui.index, facts, this.fanned, groupsCards(), this.stacked);
    let copies: Map<string, string[]> | undefined;
    this.copies = (card) => (copies ??= stackableCopies(cards, facts, ui.index)).get(card.iid) ?? [];
    const live = new Set<string>();
    for (const lane of LANES) {
      const units = lanes[lane];
      setChildren(this.lanes[lane], units.map((unit) => this.unit(ui, slot, unit, live)));
      // For the layout: how much room the lane needs, in card widths.
      this.lanes[lane].dataset.units = String(units.length);
      this.lanes[lane].dataset.span = units.reduce((sum, u) => sum + unitSpan(u), 0).toFixed(2);
    }
    for (const key of this.wrappers.keys()) if (!live.has(key)) this.wrappers.delete(key);
    const here = new Set(cards.map((c) => c.iid));
    for (const set of [this.fanned, this.stacked]) for (const iid of set) if (!here.has(iid)) set.delete(iid);
    this.element.classList.toggle('empty', cards.length === 0);
    this.element.dataset.cards = String(cards.length);
  }

  private unit(ui: Ui, slot: Slot, unit: BattlefieldUnit, live: Set<string>): HTMLElement {
    const small = { small: !this.mine };
    const first = unit.cards[0]!;
    /** A card on its own: not the face of a pile. */
    const card = (c: CardView): HTMLElement => {
      const el = ui.card(slot, c, 'battlefield', small);
      setPile(el, null);
      delete el.dataset.pile;
      this.offerStack(el, c, 1);
      return el;
    };
    if (unit.attachments.length > 0) {
      const w = this.wrapper(`unit:${first.iid}`, 'div.bf-unit', live, () => h('span.unit-note'));
      const host = card(first);
      w.el.dataset.attached = String(Math.min(unit.attachments.length, 6));
      setText(w.control, '');
      setChildren(w.el, [...unit.attachments.map(card), host]);
      return w.el;
    }
    if (unit.cards.length === 1) return card(first);
    const count = unit.cards.length;
    if (unit.fanned) {
      const w = this.wrapper(`fan:${unit.key}`, 'div.bf-fan', live, () =>
        h('button.pile-restack', { type: 'button', ariaLabel: 'Stack into one pile', onclick: () => this.fan(this.wrappers.get(`fan:${unit.key}`)?.cards ?? [], false) }, '⧉'),
      );
      w.cards = unit.cards;
      w.control.title = `Stack these ${count} cards into one pile again`;
      setChildren(w.el, [...unit.cards.map(card), w.control]);
      return w.el;
    }
    const w = this.wrapper(`pile:${unit.key}`, 'div.bf-pile', live, () => h('button.pile-badge', { type: 'button', onclick: () => this.fan(this.wrappers.get(`pile:${unit.key}`)?.cards ?? [], true) }));
    w.cards = unit.cards;
    const top = card(first);
    // For whatever looks for a card that is not drawn of its own: a ping.
    top.dataset.pile = unit.cards.map((c) => c.iid).join(' ');
    setPile(top, { cards: unit.cards, fanOut: () => this.fan(unit.cards, true) });
    this.offerStack(top, first, count);
    w.el.dataset.count = String(count);
    w.el.classList.toggle('tapped-pile', first.tapped);
    setText(w.control, `×${count}`);
    w.control.title = `${count} of ${first.ref?.name ?? 'these'}: click the number to fan them out${this.mine ? pileShiftHint(Boolean(ui.rules)) : ''}`;
    setChildren(w.el, [top, w.control]);
    return w.el;
  }

  private wrapper(key: string, tag: 'div.bf-unit' | 'div.bf-fan' | 'div.bf-pile', live: Set<string>, control: () => HTMLElement): Wrapper {
    live.add(key);
    let w = this.wrappers.get(key);
    if (!w) {
      const made: Wrapper = { el: h(tag), cards: [], control: control() };
      w = made;
      this.wrappers.set(key, made);
      if (tag === 'div.bf-pile') {
        // Before the card's own click: Shift-click acts on the whole pile.
        made.el.addEventListener(
          'click',
          (e: MouseEvent) => {
            const target = e.target as Element | null;
            if (!e.shiftKey || (typeof target?.closest === 'function' && target.closest('.pile-badge'))) return;
            if (!this.tapAll(made.cards)) return;
            e.stopPropagation();
            e.preventDefault();
          },
          true,
        );
      }
    }
    return w;
  }

  private fan(cards: readonly CardView[], out: boolean): void {
    for (const { iid } of cards) {
      if (out) this.fanned.add(iid);
      else this.fanned.delete(iid);
    }
    this.arranged();
  }

  /**
   * Taps or untaps every card of a pile, with the message a click on each one sends. Only on the
   * manual table, and only the viewer's own cards: in a rules game a click is the game's to read.
   */
  private tapAll(cards: readonly CardView[]): boolean {
    const ui = this.ui();
    const first = cards[0];
    if (!first || ui.rules || !this.mine || first.owner !== ui.view.seat) return false;
    for (const card of cards) ui.send({ t: 'tap', iid: card.iid, tapped: !first.tapped });
    return true;
  }
}

/** What Shift-click on one of the viewer's own piles does, as the end of the count badge's tooltip. */
export function pileShiftHint(rules: boolean): string {
  return rules ? '. Shift-click the pile to tap all of them for mana (cards that make mana).' : '. Shift-click the pile to tap or untap all of them.';
}

/** One of the viewer's piles: a label, a count, and any cards shown on top of it. */
class Pile {
  readonly label: HTMLElement;
  private readonly count = h('span.pile-count');
  /** The label and count share a line above the cards. */
  private readonly head: HTMLElement;

  constructor(
    private readonly element: HTMLElement,
    name: string,
    private readonly back: HTMLElement[] = [],
  ) {
    this.label = h('span.pile-label', null, name);
    this.head = h('div.pile-head', null, this.label, this.count);
  }

  show(size: number, cards: readonly HTMLElement[]): void {
    setText(this.count, String(size));
    this.element.classList.toggle('none', size === 0);
    setChildren(this.element, [this.head, ...this.back, ...cards]);
  }
}

export class OwnArea {
  readonly element: HTMLElement;
  private readonly field: Battlefield;
  private readonly bf: HTMLElement;
  private readonly panel: LifePanel;
  private readonly library = h('div.pile.library', { title: 'Library: click for draw, shuffle, scry, search, mill' });
  private readonly graveyard = h('div.pile', { title: 'Graveyard: click to look through it' });
  private readonly exile = h('div.pile', { title: 'Exile: click to look through it' });
  private readonly command = h('div.pile.command', { title: 'Command zone' });
  readonly handCards = h('div.hand-cards');
  readonly handBar = h('div.hand-bar');
  private readonly piles: Record<'library' | 'graveyard' | 'exile' | 'command', Pile>;

  constructor(private readonly ui: () => Ui) {
    this.panel = new LifePanel(ui);
    this.field = new Battlefield(ui, true);
    this.bf = this.field.element;
    dropZone(this.bf, 'battlefield', ui);
    dropZone(this.handCards, 'hand', ui);
    dropZone(this.library, 'library', ui);
    dropZone(this.graveyard, 'graveyard', ui);
    dropZone(this.exile, 'exile', ui);
    dropZone(this.command, 'command', ui);
    // The piles are reached by keyboard too: Enter or Space does what a click does.
    for (const [pile, label] of [[this.library, 'Library: draw, shuffle, scry, search, mill'], [this.graveyard, 'Graveyard: look through it'], [this.exile, 'Exile: look through it']] as const) {
      pile.tabIndex = 0;
      pile.setAttribute('role', 'button');
      pile.setAttribute('aria-label', label);
      pile.addEventListener('keydown', (e: KeyboardEvent) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        e.preventDefault();
        const box = typeof pile.getBoundingClientRect === 'function' ? pile.getBoundingClientRect() : { left: 0, top: 0 };
        if (pile !== this.library) pile.click();
        else if (!this.ui().spectating) openMenu(box.left + 8, box.top + 8, libraryMenu(this.ui()));
      });
    }
    const openLibrary = (e: MouseEvent): void => {
      e.preventDefault();
      if (!this.ui().spectating) openMenu(e.clientX, e.clientY, libraryMenu(this.ui()));
    };
    this.library.addEventListener('click', openLibrary);
    this.library.addEventListener('contextmenu', openLibrary);
    this.graveyard.addEventListener('click', () => this.ui().openPile(this.ui().view.seat, 'graveyard'));
    this.exile.addEventListener('click', () => this.ui().openPile(this.ui().view.seat, 'exile'));
    const piles = h('div.piles', null, this.library, this.graveyard, this.exile, this.command);
    this.piles = {
      library: new Pile(this.library, 'Library', [h('div.card-back.pile-back', null, h('span', null, 'PT'))]),
      graveyard: new Pile(this.graveyard, 'Graveyard'),
      exile: new Pile(this.exile, 'Exile'),
      command: new Pile(this.command, 'Command'),
    };
    // The command pile shows its cards on the table; its label opens the viewer.
    this.piles.command.label.classList.add('link');
    this.piles.command.label.addEventListener('click', () => this.ui().openPile(this.ui().view.seat, 'command'));
    for (const [el, zone] of [[this.handCards, 'hand'], [this.library, 'library'], [this.graveyard, 'graveyard'], [this.exile, 'exile'], [this.command, 'command'], [this.panel.element, 'plate']] as const) el.dataset.aim = zone;
    this.element = h(
      'section.me.seat-area',
      null,
      this.bf,
      h('div.me-bottom', null, this.panel.element, h('div.hand', null, this.handBar, this.handCards), piles),
    );
  }

  render(): void {
    const ui = this.ui();
    const me = viewerOf(ui.view);
    if (me) this.element.dataset.seat = String(me.seat);
    this.element.classList.toggle('active', me !== undefined && ui.view.turn?.activeSeat === me.seat);
    if (!me) return this.panel.render(me);
    this.field.render(me.zones.battlefield, me.seat);

    this.piles.library.show(me.libraryCount, []);
    for (const zone of ['graveyard', 'exile'] as const) {
      const cards = me.zones[zone];
      this.piles[zone].show(cards.length, cards.slice(-1).map((c) => ui.card('pile', c, zone, { small: true })));
    }
    this.piles.command.show(me.zones.command.length, me.zones.command.map((c) => ui.card('main', c, 'command', { small: true })));

    this.panel.render(me);
  }
}

function libraryMenu(ui: Ui): MenuEntry[] {
  const me = viewerOf(ui.view);
  const size = me?.libraryCount ?? 0;
  const n = numberField('N =', 1, 1, Math.max(1, Math.min(size, 99)));
  const empty = size === 0;
  return [
    { header: `Library · ${size}` },
    { label: 'Draw a card', disabled: empty, action: () => ui.send({ t: 'draw', n: 1 }) },
    { element: n.element },
    { label: 'Draw N', disabled: empty, action: () => ui.send({ t: 'draw', n: Math.min(n.value(), LIMITS.maxDraw) }) },
    { label: 'Look at the top N (scry)', disabled: empty, action: () => ui.send({ t: 'look', n: n.value() }) },
    { label: 'Mill N to graveyard', disabled: empty, action: () => ui.send({ t: 'mill', n: n.value(), to: 'graveyard' }) },
    { label: 'Mill N to exile', disabled: empty, action: () => ui.send({ t: 'mill', n: n.value(), to: 'exile' }) },
    { separator: true },
    { label: 'Search the library', disabled: empty, action: () => ui.send({ t: 'look', n: 'all' }) },
    { label: 'Shuffle', disabled: empty, action: () => ui.send({ t: 'shuffle' }) },
  ];
}

/** A small labelled pile on an opponent's plate: opens that zone's viewer. */
interface ZoneButton {
  zone: PublicZone;
  label: string;
  button: HTMLButtonElement;
  count: HTMLElement;
}

export class OpponentArea {
  readonly element: HTMLElement;
  /** The compact seat plate. Kept as the area's first child: add-ons hang their own controls on it. */
  private readonly head = h('div.opp-head.seat-plate.compact');
  private readonly avatar = h('span.plate-avatar');
  private readonly name = h('span.opp-name');
  private readonly tags = h('span.plate-tags');
  private readonly life = h('span.stat.life-small', { title: 'Life' });
  private readonly lifeValue = h('span.plate-life-val');
  private readonly shield = lifeShield();
  /** Where the hand of card backs is drawn (opponentHand.ts). */
  private readonly hand = h('span.plate-hand');
  private readonly libraryCount = h('span.plate-lib-val');
  private readonly counters = h('span.plate-counters');
  private readonly commanders = h('span.plate-commanders');
  private readonly field: Battlefield;
  private readonly revealed = h('div.opp-revealed');
  private readonly revealLabel = h('span.reveal-label', null, 'Revealed');
  private readonly pileButtons: ZoneButton[];
  /** The seat shown, for the buttons built before the first render. */
  private seat = -1;
  private shownLife: number | null = null;
  private lifeTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly ui: () => Ui) {
    const button = (zone: PublicZone, label: string, short: string): ZoneButton => {
      const count = h('span.zone-count');
      return {
        zone,
        label,
        count,
        button: h('button.opp-pile.zone-pile', { type: 'button', dataset: { zone, aim: zone }, onclick: () => this.ui().openPile(this.seat, zone) }, h('span.zone-label', { dataset: { short } }, label), ' ', count),
      };
    };
    this.pileButtons = [button('graveyard', 'Graveyard', 'Gy'), button('exile', 'Exile', 'Ex'), button('command', 'Command', 'Cmd')];
    this.field = new Battlefield(ui, false);
    this.life.append(h('span.plate-icon', null, '♥'), ' ', this.lifeValue, this.shield.element);
    this.head.append(
      h('span.plate-id', null, this.avatar, this.name, h('span.plate-mat', { hidden: true, title: 'Their playmat' }), this.tags),
      this.life,
      this.hand,
      h('span.stat.plate-lib', { title: 'Cards in library', dataset: { aim: 'library' } }, h('span.plate-icon', null, '▤'), ' ', this.libraryCount),
      h('span.plate-zones', null, ...this.pileButtons.map((b) => b.button)),
      this.commanders,
      this.counters,
    );
    this.head.dataset.aim = 'plate';
    this.hand.dataset.aim = 'hand';
    this.commanders.dataset.aim = 'command';
    for (const el of [this.avatar, this.name]) el.addEventListener('click', () => this.ui().pickSeat?.(this.seat));
    this.element = h('section.opp.seat-area', null, this.head, h('div.opp-body', null, this.field.element, this.revealed));
  }

  render(p: PlayerSummary): void {
    const ui = this.ui();
    const active = ui.view.turn?.activeSeat === p.seat;
    this.element.classList.toggle('active', active);
    this.element.classList.toggle('offline', !p.connected);
    this.element.dataset.seat = String(p.seat);
    this.life.dataset.lifeSeat = String(p.seat);

    setText(this.avatar, initialOf(p.name));
    this.avatar.dataset.seat = String(p.seat % 6);
    setText(this.name, p.name);
    const pick = ui.pickSeat !== undefined;
    this.name.classList.toggle('pick-seat', pick);
    this.avatar.classList.toggle('pick-seat', pick);
    this.name.title = pick ? `Watch from ${p.name}'s side` : p.name;
    const tags: HTMLElement[] = [];
    if (!p.connected) tags.push(h('span.offline-tag', { title: 'This player lost their connection. Their seat and cards are kept.' }, 'disconnected'));
    if (active) tags.push(h('span.active-tag', { title: 'It is their turn' }, 'active'));
    if (!ui.view.started) tags.push(h('span.stat.deck-tag', null, p.hasDeck ? 'deck ready' : 'no deck yet'));
    this.tags.replaceChildren(...tags);

    this.showLife(p.life);
    this.shield.show(ui.rules?.view?.players[p.seat]?.keptAliveBy);
    setText(this.libraryCount, String(p.libraryCount));
    const stats: HTMLElement[] = [];
    for (const [kind, n] of playerCounters(p)) stats.push(h('span.stat.plate-counter', { title: kind, dataset: { kind } }, `${kind} ${n}`));
    for (const [from, n] of commanderDamage(p)) {
      stats.push(h('span.stat.cmdr.plate-counter', { title: `Commander damage taken from ${playerName(ui.view, from)}` }, `⚔ ${playerName(ui.view, from)} ${n}`));
    }
    this.counters.replaceChildren(...stats);

    this.field.render(p.zones.battlefield, p.seat);

    this.seat = p.seat;
    for (const { zone, label, button, count } of this.pileButtons) {
      // The full name stays in the tooltip when a crowded table shortens the label (GY, EX, CMD).
      button.title = `Look at ${p.name}'s ${label.toLowerCase()}`;
      setText(count, String(p.zones[zone].length));
      button.classList.toggle('none', p.zones[zone].length === 0);
    }
    setChildren(this.commanders, p.zones.command.map((c) => ui.card('opp', c, 'command', { small: true })));

    const shown = ui.view.revealed.filter((r) => r.owner === p.seat);
    this.revealed.hidden = shown.length === 0;
    setChildren(this.revealed, shown.length === 0 ? [] : [this.revealLabel, ...shown.map((r) => ui.card('reveal', r.card, 'hand', { small: true }))]);
  }

  /** The life total, with a short flash when it moves. */
  private showLife(life: number): void {
    setText(this.lifeValue, bigNumber(life));
    this.lifeValue.title = life.toLocaleString('en-US');
    if (this.shownLife !== null && life !== this.shownLife) {
      this.life.classList.toggle('life-up', life > this.shownLife);
      this.life.classList.toggle('life-down', life < this.shownLife);
      clearTimeout(this.lifeTimer);
      this.lifeTimer = setTimeout(() => {
        this.life.classList.remove('life-up');
        this.life.classList.remove('life-down');
      }, 700);
    }
    this.shownLife = life;
  }
}
