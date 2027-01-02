// The viewer's own seat plate: name, life total with its − and + buttons, hand and library counts and
// player counters. Built once and updated in place, so fast clicks on − and + are all counted.
import type { PlayerSummary } from '@proxytable/shared';
import { bigNumber } from './bigNumber.js';
import { manaBank } from './castable.js';
import { h, setChildren, setText } from './dom.js';
import { manaCounts, manaWords, poolCounts, poolTitle } from './manaPool.js';
import { counterControl, counterRow, openMenu, type MenuEntry } from './menus.js';
import type { Ui } from './uiTypes.js';
import { commanderDamage, initialOf, playerCounters, viewerOf } from './viewModel.js';

const PLAYER_COUNTERS = ['poison', 'energy', 'experience'];

type Row = ReturnType<typeof counterControl>;

/** The shield by a life total: a card is keeping this player in the game at 0 or less (rules games). */
export function lifeShield(): { element: HTMLElement; show(by: string | undefined): void } {
  const element = h('span.life-shield', { hidden: true, role: 'img' }, '🛡️');
  return {
    element,
    show(by: string | undefined): void {
      element.hidden = by === undefined;
      element.title = by === undefined ? '' : `${by} keeps them from losing the game at 0 life or less.`;
      element.setAttribute('aria-label', element.title);
    },
  };
}

export class LifePanel {
  readonly element = h('div.me-panel.seat-plate.full');
  private readonly avatar = h('span.plate-avatar');
  private readonly name = h('span.plate-name');
  private readonly seat = h('span.seat-tag');
  private readonly turn = h('span.active-tag', { title: 'It is your turn' }, 'your turn');
  private readonly life: HTMLElement;
  private readonly handCount = h('span.plate-hand-val');
  private readonly libraryCount = h('span.plate-lib-val');
  private shownLife: number | null = null;
  /** The seat the plate shows. */
  private shownSeat = -1;
  private lifeTimer: ReturnType<typeof setTimeout> | undefined;
  private readonly value = h('span.life-val');
  private readonly shield = lifeShield();
  private readonly counters = h('div.p-counters');
  private readonly manaTotal = h('span.mana-bank-total');
  private readonly manaTypes = h('span.mana-bank-types');
  private readonly mana = h('div.mana-bank', { role: 'img' }, h('span.mana-bank-label', null, 'Can make'), this.manaTotal, this.manaTypes);
  private readonly poolTypes = h('span.mana-bank-types');
  private readonly pool = h('div.mana-pool', { hidden: true, role: 'img' }, h('span.mana-pool-label', null, 'Floating'), this.poolTypes);
  private drawnMana = '';
  private readonly parts: HTMLElement[];
  private readonly none = h('div.muted', null, 'You have no seat at this table.');
  /** The −, + and + Counter buttons: hidden from someone watching a rules game, who cannot use them. */
  private readonly controls: HTMLElement[];
  /** By label and counter kind: a row is kept while its counter is. */
  private readonly rows = new Map<string, Row>();

  constructor(private readonly ui: () => Ui) {
    const step = (sign: number) => (e: MouseEvent) => this.ui().send({ t: 'life', delta: sign * (e.shiftKey ? 5 : 1) });
    const more = h(
      'button.btn.small.ghost',
      {
        type: 'button',
        title: 'Poison, energy, experience, commander damage',
        onclick: (e: MouseEvent) => openMenu(e.clientX, e.clientY, counterMenu(this.ui())),
      },
      '+ Counter',
    );
    const lose = h('button.life-btn', { type: 'button', onclick: step(-1), title: 'Lose 1 life (Shift: 5)', ariaLabel: 'Lose 1 life' }, '−');
    const gain = h('button.life-btn', { type: 'button', onclick: step(1), title: 'Gain 1 life (Shift: 5)', ariaLabel: 'Gain 1 life' }, '+');
    this.controls = [lose, gain, more];
    this.name.addEventListener('click', () => this.ui().pickSeat?.(this.shownSeat));
    this.life = h('div.life', { title: 'Life. Shift-click for 5.' }, lose, this.value, this.shield.element, gain);
    this.parts = [
      h('div.me-name', null, this.avatar, this.name, h('span.plate-mat', { hidden: true, title: 'Your playmat' }), this.turn, this.seat),
      this.life,
      this.pool,
      this.mana,
      h(
        'div.plate-stats',
        null,
        h('span.stat', { title: 'Cards in your hand' }, h('span.plate-icon', null, '✋'), ' ', this.handCount),
        h('span.stat', { title: 'Cards in your library' }, h('span.plate-icon', null, '▤'), ' ', this.libraryCount),
        more,
      ),
      this.counters,
    ];
  }

  render(me: PlayerSummary | undefined): void {
    if (!me) return setChildren(this.element, [this.none]);
    setText(this.avatar, initialOf(me.name));
    this.avatar.dataset.seat = String(me.seat % 6);
    this.life.dataset.lifeSeat = String(me.seat);
    setText(this.name, me.name);
    this.shownSeat = me.seat;
    this.name.classList.toggle('pick-seat', this.ui().pickSeat !== undefined);
    setText(this.seat, `Seat ${me.seat + 1}`);
    // Someone watching a rules game sees a player's seat from below: it is that player's turn, not theirs.
    const watching = this.ui().rules?.spectator === true || this.ui().pov !== undefined;
    setText(this.turn, watching ? 'active' : 'your turn');
    this.turn.title = watching ? 'It is their turn' : 'It is your turn';
    for (const control of this.controls) control.hidden = watching;
    this.life.classList.toggle('watching', watching);
    this.turn.hidden = this.ui().view.turn?.activeSeat !== me.seat;
    // The plate is narrow: while it is the viewer's turn the turn tag takes the seat number's place.
    this.seat.hidden = !this.turn.hidden;
    setText(this.value, bigNumber(me.life));
    this.value.title = me.life.toLocaleString('en-US');
    this.shield.show(this.ui().rules?.view?.players[me.seat]?.keptAliveBy);
    this.flash(me.life);
    setText(this.handCount, String(me.handCount));
    setText(this.libraryCount, String(me.libraryCount));
    this.renderCounters(me);
    this.renderMana(me);
    this.counters.classList.toggle('watching', watching);
    setChildren(this.element, this.parts);
  }

  /** A short pulse on the life total when it moves. */
  private flash(life: number): void {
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

  /** What is in the mana pool (rules games only: the free table has none). The row stays when it is empty, so that nothing on the plate moves as mana comes and goes. */
  private renderPool(me: PlayerSummary): void {
    const pool = this.ui().rules?.view?.players[me.seat]?.pool;
    this.pool.hidden = pool === undefined;
    if (!pool) return;
    const title = poolTitle(pool);
    if (title === this.pool.title) return;
    this.pool.title = title;
    this.pool.setAttribute('aria-label', title);
    this.pool.classList.toggle('empty', pool.length === 0);
    setChildren(this.poolTypes, pool.length === 0 ? [h('span.mana-pool-none', null, 'none')] : manaCounts(poolCounts(pool)));
  }

  /** What untapped permanents could still make: never the mana that already floats. */
  private renderMana(me: PlayerSummary): void {
    const ui = this.ui();
    this.renderPool(me);
    const { total, colors, unknown } = manaBank(ui.view, ui.index, ui.overrides, (iid) => ui.rules?.object(iid)?.rules?.sick === true, (iid) => ui.rules?.object(iid)?.many ?? 1);
    const key = JSON.stringify([total, colors, unknown, ui.rules !== undefined]);
    if (key === this.drawnMana) return;
    this.drawnMana = key;
    setText(this.manaTotal, bigNumber(total) + (unknown > 0 ? '+' : ''));
    setChildren(this.manaTypes, manaCounts(colors));
    this.mana.classList.toggle('empty', total === 0 && unknown === 0);
    this.mana.title = [
      `Can make: up to ${total.toLocaleString('en-US')} more mana from untapped cards` + (total > 0 ? ` (${manaWords(colors)}).` : '.') + (ui.rules ? ' Floating mana is not counted here.' : ''),
      'A card that makes either of two colors is counted under both, so the colors can add up to more than the total.',
      ...(unknown > 0 ? ['+ : some cards may make more than is counted' + (ui.rules ? '.' : ' (see the Mana tab).')] : []),
    ].join('\n');
    this.mana.setAttribute('aria-label', this.mana.title);
  }

  private renderCounters(me: PlayerSummary): void {
    const taken = new Map(commanderDamage(me));
    const opponents = this.ui().view.players.filter((p) => p.seat !== me.seat);
    const wanted: { kind: string; label: string; value: number }[] = [
      ...playerCounters(me).map(([kind, value]) => ({ kind, label: kind, value })),
      ...opponents.map((p) => ({ kind: `cmdr:${p.seat}`, label: `cmdr ${p.name}`, value: taken.get(p.seat) ?? 0 })).filter((c) => c.value !== 0),
    ];
    const kept = new Set<string>();
    const elements = wanted.map(({ kind, label, value }) => {
      const key = `${kind} ${label}`;
      kept.add(key);
      let row = this.rows.get(key);
      if (!row) {
        row = counterControl(label, (delta) => this.ui().send({ t: 'counter', iid: null, kind, delta }));
        this.rows.set(key, row);
      }
      row.set(value);
      return row.element;
    });
    for (const key of this.rows.keys()) if (!kept.has(key)) this.rows.delete(key);
    setChildren(this.counters, elements);
  }
}

/** The "+ Counter" menu, with the numbers as they are when it is opened. */
function counterMenu(ui: Ui): MenuEntry[] {
  const me = viewerOf(ui.view);
  if (!me) return [];
  const entries: MenuEntry[] = [{ header: 'Your counters' }];
  const change = (kind: string) => (delta: number) => ui.send({ t: 'counter', iid: null, kind, delta });
  for (const kind of PLAYER_COUNTERS) entries.push({ element: counterRow(kind, me.counters[kind] ?? 0, change(kind)) });
  const opponents = ui.view.players.filter((p) => p.seat !== me.seat);
  if (opponents.length > 0) entries.push({ header: 'Commander damage taken from' });
  for (const opp of opponents) entries.push({ element: counterRow(opp.name, me.counters[`cmdr:${opp.seat}`] ?? 0, change(`cmdr:${opp.seat}`)) });
  return entries;
}
