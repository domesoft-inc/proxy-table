// The analytics tab: a dashboard over the deck. The make-up of the deck, its mana curve, what its
// costs ask for against what it can make, its types and creatures, what its cards do, the odds of
// drawing them, the Commander deck check and how much of it the rules engine plays by itself.
// Any number that stands for cards can be pressed to see which.
import { MANA_LETTERS, type CardRef, type ManaLetter } from '@proxytable/shared';
import { EVILS, evilText } from '../../data/evil.js';
import { evilOfDeck } from '../../data/evilList.js';
import { h, setChildren } from '../dom.js';
import { buildCastOdds, type CastOdds } from './castOdds.js';
import { ANSWER_KINDS, answerGroups, instantSpeed, payoffsOf } from './deckThemes.js';
import { playOut, type PlayOut } from './playSim.js';
import { bars, chances, donut, empty, heatmap, percent, pip, stacked, type ChartHost, type Slice } from './charts.js';
import { COLOR_KEYS, CURVE_TOP, PT_TOP, ROLES, TURNS, TYPE_KEYS, costsOf, deckNumbers, goalsOf, keywordGroups, keywordTypes, manaShares, sizeOf, type ColorKey, type DeckNumbers, type Group, type Odds, type Report, type ReportRow, type TypeKey } from './deckReport.js';
import { MANA_NAME, cardBox, plural, unknownNote, type EditorCtx } from './kit.js';
import { commandersOf } from './model.js';
import { READ_WORDS, readGroup, type DeckReading, type ReadGroup } from './rulesRead.js';

// The game's own colours for its five kinds of mana; every use is labelled with the symbol too.
const MANA_COLOR: Record<ManaLetter, string> = { W: '#d9b84a', U: '#338ced', B: '#8d86a8', R: '#eb6263', G: '#0aac23', C: '#7f8a9c' };
const COLOR_SLICE: Record<ColorKey, { label: string; color: string; pip?: string }> = {
  W: { label: 'White', color: MANA_COLOR.W, pip: 'W' }, U: { label: 'Blue', color: MANA_COLOR.U, pip: 'U' }, B: { label: 'Black', color: MANA_COLOR.B, pip: 'B' },
  R: { label: 'Red', color: MANA_COLOR.R, pip: 'R' }, G: { label: 'Green', color: MANA_COLOR.G, pip: 'G' }, Multi: { label: 'Multicolor', color: '#c78f3f' }, Colorless: { label: 'Colorless', color: MANA_COLOR.C, pip: 'C' },
};
// A categorical order checked for colour blindness on the dark surface.
const SERIES = ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263'];
const series = (i: number): string => SERIES[i % SERIES.length] as string;
const TYPE_COLOR: Record<TypeKey, string> = { Creature: series(0), Instant: series(1), Sorcery: series(2), Artifact: series(3), Enchantment: series(4), Planeswalker: series(5), Land: series(6), Other: series(7) };
const RARITY_ORDER = ['common', 'uncommon', 'rare', 'mythic', 'special', 'unknown'];

const SECTIONS = [['overview', 'Overview'], ['curve', 'Mana curve'], ['mana', 'Colors & mana'], ['types', 'Card types'], ['creatures', 'Creatures'], ['roles', 'What it does'], ['evil', 'Evil score'], ['odds', 'Odds'], ['check', 'Deck check']] as const;
type SectionId = (typeof SECTIONS)[number][0];

const title = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);
const one = (n: number): string => n.toFixed(2);

/** The sample games of a deck, dealt once and kept beside its other numbers: dealt again only when its cards change. */
const dealt = new WeakMap<DeckNumbers, { cast: CastOdds; play: PlayOut }>();
function sampleGames(played: DeckNumbers): { cast: CastOdds; play: PlayOut } {
  const games = dealt.get(played) ?? { cast: buildCastOdds(played.rows, played.identity), play: playOut(played.rows, played.identity) };
  dealt.set(played, games);
  return games;
}

export class AnalyticsView {
  readonly element: HTMLElement;
  private readonly body = h('div.de-an-scroll');
  private readonly drawer = h('aside.de-drill', { hidden: true, 'aria-label': 'Cards behind the number' });
  private readonly tipBox = h('div.de-tip', { hidden: true, role: 'tooltip' });
  private readonly sections = new Map<SectionId, HTMLElement>();
  /** Where each section's panels stand, and the report they were drawn from: one section can be drawn again alone. */
  private readonly grids = new Map<SectionId, HTMLElement>();
  private readonly heads = new Map<SectionId, HTMLElement>();
  private report: Report | null = null;
  private readonly offs: (() => void)[] = [];
  private timer: ReturnType<typeof setTimeout> | null = null;
  private visible = false;
  private curveBy: 'color' | 'type' = 'color';
  /** The card type the keyword panel is narrowed to; null: every card. */
  private keywordType: TypeKey | null = null;
  private full = false;

  constructor(private readonly ctx: EditorCtx) {
    const { state } = ctx;
    const include = h('input', { type: 'checkbox', checked: state.prefs.includeSideboard });
    include.addEventListener('change', () => {
      state.setPref('includeSideboard', include.checked);
      this.draw();
    });
    const wide = h('button.btn.mini.de-an-wide', { type: 'button', title: 'Give the analytics the whole window', onclick: () => {
      this.full = !this.full;
      this.element.classList.toggle('full', this.full);
      wide.textContent = this.full ? 'Exit full screen' : 'Full screen';
    } }, 'Full screen');
    const nav = h('nav.de-an-nav', { 'aria-label': 'Jump to' }, ...SECTIONS.map(([id, name]) => h('button.de-chip', { type: 'button', onclick: () => this.jump(id) }, name)));
    this.element = h(
      'section.de-analytics',
      { 'aria-label': 'Deck Analytics' },
      h('div.de-an-bar', null, nav, h('label.de-inline', { title: 'Count the sideboard too, not only the main deck and commanders. Tokens and the maybeboard are never counted.' }, include, 'Include Sideboard'), wide),
      this.body,
      this.drawer,
      this.tipBox,
    );
    this.offs.push(state.onDeck(() => this.schedule()));
  }

  /** The tab was shown or hidden: nothing is worked out while it is hidden. */
  setVisible(visible: boolean): void {
    this.visible = visible;
    this.tipBox.hidden = true;
    // A redraw still waiting is not needed: hidden works nothing out, shown draws now.
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    if (visible) this.draw();
  }

  private schedule(): void {
    if (!this.visible) return;
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      this.draw();
    }, 120);
  }

  // ---- folding ----

  /** Opens or folds a section where it stands, without working the numbers out again. */
  private fold(id: SectionId, folded: boolean): void {
    const { state } = this.ctx;
    const others = state.prefs.foldedSections.filter((x) => x !== id);
    state.setPref('foldedSections', folded ? [...others, id] : others);
    const grid = this.grids.get(id);
    if (grid) grid.hidden = folded;
    this.heads.get(id)?.setAttribute('aria-expanded', String(!folded));
  }

  private jump(id: SectionId): void {
    if (this.ctx.state.prefs.foldedSections.includes(id)) this.fold(id, false);
    this.sections.get(id)?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
  }

  // ---- the tooltip and the card list ----

  private readonly host: ChartHost = {
    tip: (el, text) => {
      const move = (event: Event): void => {
        const { clientX, clientY } = event as MouseEvent;
        this.tipBox.textContent = text;
        this.tipBox.hidden = false;
        this.tipBox.style.left = Math.min(clientX + 14, (window.innerWidth || 1200) - 260) + 'px';
        // Under the pointer, or over it where the window ends.
        const { height } = this.tipBox.getBoundingClientRect();
        const below = clientY + 16;
        this.tipBox.style.top = (below + height > (window.innerHeight || 800) ? Math.max(0, clientY - 8 - height) : below) + 'px';
      };
      el.addEventListener('mousemove', move);
      el.addEventListener('mouseleave', () => (this.tipBox.hidden = true));
    },
    drill: (heading, group) => this.drill(heading, group),
  };

  private drill(heading: string, group: Group): void {
    const { state } = this.ctx;
    const preview = h('div.de-drill-preview');
    const show = (name: string): void => {
      const entry = state.deck.entries.find((e) => e.name === name);
      const ref: CardRef = { name, set: entry?.set ?? '', num: entry?.num ?? '' };
      setChildren(preview, [cardBox(this.ctx, ref, state.index.findCard(ref), 'de-drill-card')]);
      state.show(ref);
    };
    const names = [...group].sort((a, b) => a[0].localeCompare(b[0], 'en'));
    setChildren(this.drawer, [
      h('header', null, h('h3', null, heading), h('button.btn.mini', { type: 'button', 'aria-label': 'Close the list', onclick: () => (this.drawer.hidden = true) }, '×')),
      h(
        'div.de-drill-body',
        null,
        h('ul', null, ...names.map(([name, n]) => h('li', null, h('button.de-link', { type: 'button', onclick: () => show(name), onmouseenter: () => show(name), onfocus: () => show(name) }, (n > 1 ? n + '× ' : '') + name)))),
        preview,
      ),
    ]);
    this.drawer.hidden = false;
    const first = names[0];
    if (first) show(first[0]);
  }

  // ---- what is counted ----

  draw(): void {
    const { state } = this.ctx;
    // Worked out once for a deck, here or in whichever view asked first.
    const numbers = deckNumbers(state.deck.entries, state.cardOf, state.prefs.includeSideboard ? 'withSideboard' : 'played');
    const report = numbers.report;
    const odds = numbers.odds();
    // What can be drawn: the cards that are played, whether or not the sideboard is counted.
    const games = odds.librarySize >= 7 ? sampleGames(deckNumbers(state.deck.entries, state.cardOf)) : null;
    this.report = report;
    this.drawer.hidden = true;
    this.tipBox.hidden = true;

    let check: HTMLElement;
    let coverage: HTMLElement;
    try {
      const reading = this.reading();
      check = this.deckCheck(reading);
      coverage = this.coverage(reading);
    } catch (error) {
      check = h('p.de-dim', null, 'The deck check could not run: ' + (error instanceof Error ? error.message : String(error)));
      coverage = h('span');
    }

    const make: Record<SectionId, HTMLElement[]> = {
      overview: this.overview(report, odds),
      curve: this.curve(report),
      mana: this.mana(report),
      types: this.types(report),
      creatures: this.creatures(report),
      roles: [...this.roles(report, numbers.rows), ...this.themes(numbers.rows)],
      // Of the cards that are played, whatever is counted here, so that it is the score the waiting room shows.
      evil: this.evil(deckNumbers(state.deck.entries, state.cardOf).rows),
      odds: [...this.odds(odds), ...(games ? [...this.castOdds(games.cast, numbers.rows), ...this.played(games.play)] : [])],
      check: [check, coverage],
    };
    this.sections.clear();
    this.grids.clear();
    this.heads.clear();
    setChildren(
      this.body,
      SECTIONS.map(([id, name]) => {
        const folded = state.prefs.foldedSections.includes(id);
        const head = h('button.de-an-fold', { type: 'button', title: 'Show or hide ' + name, onclick: () => this.fold(id, !state.prefs.foldedSections.includes(id)) }, name);
        head.setAttribute('aria-expanded', String(!folded));
        const grid = h('div.de-an-grid', null, ...make[id]);
        grid.hidden = folded;
        const section = h('section.de-an-section', { dataset: { section: id } }, h('h2', null, head), grid);
        this.sections.set(id, section);
        this.grids.set(id, grid);
        this.heads.set(id, head);
        return section;
      }),
    );
  }

  private panel(name: string, note: string, ...children: (HTMLElement | null)[]): HTMLElement {
    return h('section.de-an-panel', null, h('header', null, h('h3', null, name), note ? h('span.de-an-note', null, note) : null), ...children);
  }

  // ---- overview ----

  private overview(r: Report, odds: Odds): HTMLElement[] {
    const tile = (label: string, value: string, note = ''): HTMLElement => h('div.de-stat', null, h('span.de-stat-value', null, value), h('span.de-stat-label', null, label), note ? h('span.de-stat-note', null, note) : null);
    const tiles = h(
      'div.de-stats.wide',
      null,
      tile('cards', String(r.cards)),
      tile('lands', String(r.lands), r.cards > 0 ? percent(r.lands, r.cards) : ''),
      tile('average mana value', one(r.avgManaValueNonland), 'without lands'),
      tile('average mana value', one(r.avgManaValue), 'with lands'),
      tile('median mana value', String(r.medianManaValue), 'without lands'),
      tile('total mana value', String(Math.round(r.totalManaValue))),
      tile('different cards', String(r.unique)),
      tile('creatures', String(r.creatures.count), r.cards > 0 ? percent(r.creatures.count, r.cards) : ''),
      tile('legendary', String(r.legendary)),
      tile('keepable opening hand', odds.librarySize >= 7 ? Math.round(odds.keepable * 100) + '%' : '–', '2 to 4 lands'),
    );
    if (r.cards === 0) return [tiles, h('p.de-dim.wide', null, 'Add cards and the dashboard fills in.')];
    const unknown = r.unknown.size === 0 ? [] : [h('p.de-unknown.wide', null, unknownNote(sizeOf(r.unknown)) + ' ', h('button.de-link', { type: 'button', onclick: () => this.drill('Not in your card database', r.unknown) }, 'Show them'))];
    const goals = goalsOf(r);
    const words = { low: 'below', good: 'on target', high: 'above' };
    const icon = { low: '▼', good: '✓', high: '▲' };
    const meters = this.panel(
      'Deck health',
      'Common rules of thumb, scaled to your deck. Advice only.',
      h(
        'div.de-goals',
        null,
        ...goals.map((g) => {
          const top = Math.max(g.high * 1.4, g.value, 1);
          const at = (n: number): string => (n / top) * 100 + '%';
          return h(
            'div.de-goal',
            { dataset: { state: g.state } },
            h('span.de-goal-name', null, g.label),
            h('span.de-goal-track', { role: 'img', 'aria-label': g.label + ': ' + g.value + ', aim for ' + g.low + ' to ' + g.high }, h('span.de-goal-band', { style: { left: at(g.low), width: at(g.high - g.low) } }), h('span.de-goal-fill', { style: { width: at(g.value) } })),
            h('span.de-goal-n', null, g.value + ' / ' + g.low + '–' + g.high),
            h('span.de-goal-state', null, icon[g.state] + ' ' + words[g.state]),
          );
        }),
      ),
    );
    return [tiles, ...unknown, meters, this.panel('At a glance', '', h('ul.de-insights', null, ...this.insights(r, odds).map((line) => h('li', null, line))))];
  }

  private insights(r: Report, odds: Odds): string[] {
    const out: string[] = [];
    const avg = r.avgManaValueNonland;
    if (r.nonlands > 0) out.push('Speed: your spells average ' + one(avg) + ' mana, which is ' + (avg < 2.5 ? 'quick and aggressive.' : avg < 3.5 ? 'a middle pace.' : 'slow and heavy.'));
    const peak = r.curve.reduce((best, c, i) => (c.total > (r.curve[best]?.total ?? 0) ? i : best), 0);
    if ((r.curve[peak]?.total ?? 0) > 0) out.push('Your curve peaks at mana value ' + peak + (peak === CURVE_TOP ? ' and up' : '') + '.');
    // The same shares as the "Asked for against made" panel shows.
    for (const { letter, asked, made } of manaShares(r)) {
      if (letter === 'C' || r.pips[letter] === 0) continue;
      if (asked - made > 0.1) out.push(MANA_NAME[letter] + ' looks short: ' + Math.round(asked * 100) + '% of your mana symbols but ' + Math.round(made * 100) + '% of your sources.');
    }
    if (odds.librarySize >= 7) out.push('About ' + Math.round((1 - odds.keepable) * 100) + '% of opening hands have fewer than 2 or more than 4 lands.');
    const top = [...r.creatureTypes].sort((a, b) => sizeOf(b[1]) - sizeOf(a[1]))[0];
    if (top && sizeOf(top[1]) >= 5) out.push('Your biggest tribe is ' + top[0] + ' with ' + sizeOf(top[1]) + ' creatures.');
    if (r.unreadLands.size > 0) out.push('The mana of ' + plural(sizeOf(r.unreadLands), 'land') + ' could not be read from the card text.');
    return out;
  }

  // ---- the curve ----

  /** The curve alone, from the report in hand: its switch changes nothing else on the page. */
  private drawCurve(): void {
    const grid = this.grids.get('curve');
    if (!grid || !this.report) return this.draw();
    this.tipBox.hidden = true;
    setChildren(grid, this.curve(this.report));
  }

  private curve(r: Report): HTMLElement[] {
    const labels = r.curve.map((_, i) => (i === CURVE_TOP ? i + '+' : String(i)));
    const byColor = this.curveBy === 'color';
    const columns = r.curve.map((column, i) => ({
      label: labels[i] as string,
      segments: byColor
        ? COLOR_KEYS.map((k) => ({ ...COLOR_SLICE[k], group: column.byColor.get(k) ?? new Map() }))
        : TYPE_KEYS.map((k) => ({ label: k, color: TYPE_COLOR[k], group: column.byType.get(k) ?? new Map() })),
    }));
    const present = byColor ? COLOR_KEYS.filter((k) => r.colors.has(k)).map((k) => COLOR_SLICE[k]) : TYPE_KEYS.filter((k) => k !== 'Land' && r.types.has(k)).map((k) => ({ label: k as string, color: TYPE_COLOR[k] }));
    const toggle = h(
      'div.de-seg',
      { role: 'group', 'aria-label': 'Split the curve by' },
      ...(['color', 'type'] as const).map((by) => {
        const button = h('button.de-seg-btn', { type: 'button', onclick: () => ((this.curveBy = by), this.drawCurve()) }, title(by));
        button.setAttribute('aria-pressed', String(this.curveBy === by));
        return button;
      }),
    );
    let running = 0;
    const table = h(
      'table.de-table',
      null,
      h('thead', null, h('tr', null, h('th', null, 'Mana value'), ...labels.map((l) => h('th', null, l)))),
      h(
        'tbody',
        null,
        h('tr', null, h('th', { scope: 'row' }, 'Spells'), ...r.curve.map((c) => h('td', null, String(c.total)))),
        h('tr', null, h('th', { scope: 'row' }, 'Share'), ...r.curve.map((c) => h('td', null, percent(c.total, r.nonlands)))),
        h('tr', null, h('th', { scope: 'row' }, 'This or less'), ...r.curve.map((c) => h('td', null, percent((running += c.total), r.nonlands)))),
      ),
    );
    const panel = this.panel(
      'Mana curve',
      'Spells only, lands left out. Press a block to see the cards.',
      toggle,
      r.nonlands === 0 ? empty('No spells yet.') : stacked(this.host, columns, 'Mana curve'),
      h('ul.de-legend', null, ...present.map((p) => h('li', null, h('span.de-swatch', { style: { background: p.color } }), p.label))),
      h('div.de-heat-scroll', null, table),
    );
    panel.classList.add('wide');
    return [panel];
  }

  // ---- colors and mana ----

  private mana(r: Report): HTMLElement[] {
    const shares = manaShares(r);
    const letters = shares.map((s) => s.letter);
    const pipTotal = letters.reduce((sum, c) => sum + r.pips[c], 0);
    const share = (label: string, part: number, color: string): HTMLElement =>
      h('div.de-versus-line', null, h('span.de-versus-label', null, label), h('span.de-hbars-track', null, h('span.de-hbars-fill', { style: { width: percent(part, 1), background: color } })), h('span.de-hbars-n', null, percent(part, 1)));
    const versus = h(
      'div.de-versus',
      null,
      ...shares.map(({ letter: c, asked, made }) => h('div.de-versus-row', null, pip(c), h('div', null, share('asked', asked, MANA_COLOR[c]), share('made', made, 'color-mix(in srgb, ' + MANA_COLOR[c] + ' 55%, transparent)')))),
    );
    // Each column is shaded against its own largest number: they count different things.
    const count = (of: Record<ManaLetter, Group>, c: ManaLetter, what: string): { text: string; strength: number; title: string; open?: () => void } => {
      const group = of[c];
      const heading = what + ' ' + MANA_NAME[c];
      return {
        text: String(sizeOf(group)),
        strength: sizeOf(group) / Math.max(1, ...letters.map((l) => sizeOf(of[l]))),
        title: heading + ': ' + plural(sizeOf(group), 'card'),
        ...(group.size > 0 ? { open: () => this.drill(heading, group) } : {}),
      };
    };
    const table = heatmap(
      'Color',
      ['Symbols in costs', 'Cards asking', 'Lands making it', 'Other sources'],
      letters.map((c) => ({
        head: [pip(c), ' ' + MANA_NAME[c]],
        cells: [
          { text: String(r.pips[c]), strength: pipTotal > 0 ? r.pips[c] / pipTotal : 0, title: r.pips[c] + ' ' + MANA_NAME[c] + ' symbols in mana costs' },
          count(r.pipCards, c, 'Cards asking for'),
          count(r.landSources, c, 'Lands making'),
          count(r.otherSources, c, 'Other sources of'),
        ],
      })),
      this.host,
    );
    const pipSlices: Slice[] = MANA_LETTERS.filter((c) => r.pips[c] > 0).map((c) => ({ label: MANA_NAME[c], color: MANA_COLOR[c], pip: c, group: new Map([...r.pipCards[c]]) }));
    return [
      this.panel('Card colors', 'Spells by their color.', donut(this.host, COLOR_KEYS.map((k) => ({ ...COLOR_SLICE[k], group: r.colors.get(k) ?? new Map() })), 'spells')),
      this.panel('Asked for against made', 'Share of the symbols in your costs beside share of your sources.', letters.length === 0 ? empty() : versus),
      this.panel('Mana table', 'Press a number to see the cards.', letters.length === 0 ? empty() : table),
      this.panel('Who needs what', 'Cards asking for each color.', bars(this.host, pipSlices)),
    ];
  }

  // ---- types ----

  private types(r: Report): HTMLElement[] {
    const slice = (map: Map<string, Group>, color: (key: string, i: number) => string): Slice[] => [...map].map(([key, group], i) => ({ label: title(key), color: color(key, i), group }));
    const rarity = RARITY_ORDER.flatMap((key, i) => (r.rarities.has(key) ? [{ label: title(key), color: ['#8b95a7', '#338ced', '#d28e05', '#e76624', '#9887ef', '#5b6478'][i] as string, group: r.rarities.get(key) as Group }] : []));
    return [
      this.panel('Card types', '', donut(this.host, TYPE_KEYS.map((k) => ({ label: k, color: TYPE_COLOR[k], group: r.types.get(k) ?? new Map() })), 'cards')),
      this.panel('Creature types', 'Your tribes, the biggest 12.', bars(this.host, slice(r.creatureTypes, () => series(2)), { limit: 12 })),
      this.panel('Rarity', '', donut(this.host, rarity, 'cards')),
      this.panel('Sets', 'Where the cards come from.', bars(this.host, slice(r.sets, () => series(6)), { limit: 10 })),
    ];
  }

  // ---- creatures ----

  private creatures(r: Report): HTMLElement[] {
    const c = r.creatures;
    if (c.count === 0) return [this.panel('Creatures', '', empty('No creatures in this deck yet.'))];
    const tile = (label: string, value: string): HTMLElement => h('div.de-mini', null, h('strong', null, value), h('span', null, label));
    const heads = Array.from({ length: PT_TOP + 1 }, (_, i) => (i === PT_TOP ? i + '+' : String(i)));
    const most = Math.max(1, ...[...c.grid.values()].map(sizeOf));
    const grid = heatmap(
      'Power ↓ Toughness →',
      heads,
      heads.map((power, p) => ({
        head: [power],
        cells: heads.map((toughness, t) => {
          const group = c.grid.get(p + '/' + t) ?? new Map<string, number>();
          const n = sizeOf(group);
          const heading = 'Creatures with power ' + power + ' and toughness ' + toughness;
          return { text: n > 0 ? String(n) : '', strength: n / most, title: heading + ': ' + n, ...(n > 0 ? { open: () => this.drill(heading, group) } : {}) };
        }),
      })),
      this.host,
    );
    const panel = this.panel('Power and toughness', 'Darker means more creatures of that size.', h('div.de-minis', null, tile('creatures', String(c.count)), tile('average power', one(c.avgPower)), tile('average toughness', one(c.avgToughness)), tile('total power', String(c.totalPower))), grid);
    panel.classList.add('wide');
    return [panel];
  }

  // ---- what the deck does ----

  private roles(r: Report, rows: readonly ReportRow[]): HTMLElement[] {
    const roles: Slice[] = ROLES.map((role, i) => ({ label: role, color: series(i), group: r.roles.get(role) ?? new Map() }));
    const costliest = h(
      'ol.de-costly',
      null,
      ...r.costliest.map((c) => h('li', null, h('button.de-link', { type: 'button', onclick: () => this.drill(c.name, new Map([[c.name, c.count]])) }, c.name), h('span', null, String(c.cmc)))),
    );
    return [
      this.panel('Jobs your cards do', 'Estimated from the card text. A card can do more than one.', bars(this.host, roles)),
      this.keywords(rows),
      this.panel('Most expensive spells', 'By mana value.', r.costliest.length === 0 ? empty() : costliest),
    ];
  }

  /** How annoying the deck is to play against, and which cards make it so. */
  private evil(rows: readonly ReportRow[]): HTMLElement[] {
    const { score, title: name, worst } = evilOfDeck(rows);
    // Two printings of one card are two rows.
    const copies = (cards: typeof worst): Map<string, number> => {
      const out = new Map<string, number>();
      for (const w of cards) out.set(w.name, (out.get(w.name) ?? 0) + w.count);
      return out;
    };
    const kinds: Slice[] = EVILS.map((kind, i) => ({ label: kind, color: series(i), group: copies(worst.filter((w) => w.evil.reasons.some((r) => r.kind === kind))) }));
    const list = h(
      'ol.de-costly.de-evil-worst',
      null,
      ...worst.slice(0, 10).map((w) =>
        h('li', null, h('span', null, h('button.de-link', { type: 'button', onclick: () => this.drill(w.name, new Map([[w.name, w.count]])) }, (w.count > 1 ? w.count + '× ' : '') + w.name), h('span.de-dim', null, ' ' + (w.commander ? 'Your commander, always at hand · ' : '') + w.evil.reasons.map((r) => r.why).join(' · '))), h('span', null, evilText(w.evil.value))),
      ),
    );
    return [
      this.panel(
        'Evil score',
        'How annoying the deck is to play against, 0 to 100. Estimated, and only for fun.',
        h('p.de-evil-score', null, h('strong', null, evilText(score)), h('span', null, 'Evil Score · ' + name)),
        h('div.de-evil-track', { role: 'img', 'aria-label': 'Evil score ' + evilText(score) + ' of 100' }, h('span', { style: { width: score + '%' } })),
      ),
      this.panel('What makes it evil', 'A card can be evil in more than one way.', bars(this.host, kinds)),
      this.panel('Worst offenders', 'Each card from 0 to 10. A commander counts more, and so does everything else for each card that searches for any card.', worst.length === 0 ? empty('Nothing evil in here.') : list),
    ];
  }

  /** What it can answer, what it does on other turns, and what rewards it. */
  private themes(rows: readonly ReportRow[]): HTMLElement[] {
    const groups = answerGroups(rows);
    const none = ANSWER_KINDS.filter((k) => groups.get(k)!.size === 0);
    const answers = this.panel(
      'What you can answer',
      'Removal, board wipes and counterspells that can deal with each kind. Estimated from the card text.',
      bars(this.host, ANSWER_KINDS.map((k) => ({ label: k, color: series(3), group: groups.get(k)! }))),
      none.length > 0 ? h('p.de-dim', null, 'Nothing found for: ' + none.join(', ').toLowerCase() + '.') : null,
    );
    const columns = instantSpeed(rows);
    const instant = this.panel(
      'At instant speed',
      'Instants and cards with flash, by mana value: what you can do on other players’ turns.',
      columns.every((c) => c.size === 0) ? empty('No instants or flash cards.') : bars(this.host, columns.map((group, i) => ({ label: 'Mana value ' + i + (i === CURVE_TOP ? '+' : ''), color: series(1), group }))),
    );
    const themes = payoffsOf(rows);
    const number = (group: Group, heading: string): { text: string; strength: number; title: string; open?: () => void } => ({
      text: String(sizeOf(group)),
      strength: Math.min(1, sizeOf(group) / 20),
      title: heading + ': ' + plural(sizeOf(group), 'card'),
      ...(group.size > 0 ? { open: () => this.drill(heading, group) } : {}),
    });
    const payoffs = this.panel(
      'Payoffs and support',
      'Cards that reward something, beside the cards that supply it. Estimated from the card text.',
      themes.length === 0
        ? empty('No card was found that rewards a creature type, counters, tokens, life, artifacts or enchantments.')
        : heatmap('Theme', ['Payoffs', 'Support'], themes.map((t) => ({ head: [t.name], cells: [number(t.payoffs, 'Rewards ' + t.name), number(t.support, 'Supplies ' + t.name)] })), this.host),
    );
    return [answers, instant, payoffs];
  }

  private keywords(rows: readonly ReportRow[]): HTMLElement {
    const types = keywordTypes(rows);
    // The last card of the chosen type left the deck: back to all of them.
    if (this.keywordType !== null && !types.includes(this.keywordType)) this.keywordType = null;
    const list = h('div');
    const fill = (): void => {
      const slices: Slice[] = [...keywordGroups(rows, this.keywordType)].map(([label, group]) => ({ label, color: series(0), group }));
      setChildren(list, [bars(this.host, slices, { limit: 14 })]);
    };
    const filter = h(
      'select.de-select',
      { 'aria-label': 'Card type' },
      h('option', { value: '' }, 'All card types'),
      ...types.map((type) => h('option', { value: type, selected: type === this.keywordType }, type)),
    );
    filter.addEventListener('change', () => {
      this.keywordType = (filter.value || null) as TypeKey | null;
      fill();
    });
    fill();
    return this.panel('Keywords', 'Abilities your cards have themselves.', filter, list);
  }

  // ---- odds ----

  private odds(o: Odds): HTMLElement[] {
    if (o.librarySize < 7) return [this.panel('Odds', '', empty('Put at least 7 cards in the main deck to see the odds.'))];
    const turns = Array.from({ length: TURNS }, (_, i) => i + 1);
    const table = (rows: { head: (Node | string)[]; name: string; chances: number[] }[]): HTMLElement =>
      heatmap('By turn', turns.map(String), rows.map((row) => ({ head: row.head, cells: row.chances.map((v, i) => ({ text: Math.round(v * 100) + '%', strength: v, title: row.name + ' by turn ' + (i + 1) + ': ' + (v * 100).toFixed(1) + '%' })) })), this.host);
    const opening = this.panel(
      'Lands in your opening hand',
      'Seven cards. Bright columns are the hands usually worth keeping.',
      chances(this.host, o.openingLands.map((v, n) => ({ label: String(n), value: v, strong: n >= 2 && n <= 4, tip: n + ' lands in the opening hand: ' + (v * 100).toFixed(1) + '%' })), series(0)),
    );
    const drops = this.panel('Making every land drop', 'Chance of a land for every turn so far, going first.', chances(this.host, o.landDrops.map((v, i) => ({ label: 'T' + (i + 1), value: v, tip: 'Land drops through turn ' + (i + 1) + ': ' + (v * 100).toFixed(1) + '%' })), series(2)));
    const colors = this.panel('Having each color', 'At least one source by that turn, going first.', o.colorByTurn.length === 0 ? empty() : table(o.colorByTurn.map((c) => ({ head: [pip(c.letter), ' ' + MANA_NAME[c.letter]], name: MANA_NAME[c.letter], chances: c.chances }))));
    const roles = this.panel('Having each job', 'At least one such card seen by that turn.', o.roleByTurn.length === 0 ? empty() : table(o.roleByTurn.map((c) => ({ head: [c.role + ' (' + c.copies + ')'], name: c.role, chances: c.chances }))));
    colors.classList.add('wide');
    roles.classList.add('wide');
    return [opening, drops, colors, roles];
  }

  /** Both at once: enough lands, and the right colors, in time. */
  private castOdds(o: CastOdds, rows: readonly ReportRow[]): HTMLElement[] {
    const note = 'Enough lands and the right colors, going first. Lands only: mana rocks and creatures are not counted.';
    const commanders = o.commanders.map((c) =>
      this.panel('Casting ' + c.name, note, chances(this.host, c.chances.map((v, i) => ({ label: 'T' + (i + 1), value: v, tip: c.name + ' castable by turn ' + (i + 1) + ': ' + (v * 100).toFixed(1) + '%' })), series(3))),
    );
    const list = h(
      'ol.de-costly',
      null,
      ...o.hardest.slice(0, 8).map((c) =>
        h('li', null, h('button.de-link', { type: 'button', onclick: () => this.drill(c.name, new Map([[c.name, c.copies]])) }, c.name), h('span', null, Math.round(c.chance * 100) + '% on turn ' + c.turn)),
      ),
    );
    const hardest = this.panel('Hardest to cast on time', 'Chance of casting each on the turn that matches its cost, once it is in your hand. Lands only.', o.hardest.length === 0 ? empty() : list);
    // Either half can be cast, so the easier question is asked here; the color demand is for casting both.
    if (rows.some((r) => r.card !== undefined && costsOf(r.card).length > 1)) hardest.append(h('p.de-dim', null, 'A split card or adventure is judged here by its first half only. The colors your costs ask for count both halves.'));
    return [...commanders, hardest];
  }

  /** Tapped lands, and the mana and power the deck puts down turn by turn. */
  private played(p: PlayOut): HTMLElement[] {
    const turns = Array.from({ length: TURNS }, (_, i) => String(i + 1));
    const list = (heading: string, group: Group): HTMLElement =>
      h('p', null, h('button.de-link', { type: 'button', disabled: group.size === 0, onclick: () => this.drill(heading, group) }, heading + ': ' + sizeOf(group)));
    const tapped = this.panel(
      'Lands that enter tapped',
      'The chart: the chance the land you play that turn is tapped, with no untapped one to play instead. Lands that are only sometimes tapped count as untapped.',
      list('Always tapped', p.tapped.always),
      list('Sometimes tapped', p.tapped.sometimes),
      chances(this.host, p.slowed.map((v, i) => ({ label: 'T' + (i + 1), value: v, tip: 'Turn ' + (i + 1) + ': ' + (v * 100).toFixed(1) + '%' })), series(1)),
    );
    const row = (name: string, values: number[], top: number): { head: string[]; cells: { text: string; strength: number; title: string }[] } => ({
      head: [name],
      cells: values.map((v, i) => ({ text: v.toFixed(1), strength: v / top, title: name + ' on turn ' + (i + 1) + ': ' + v.toFixed(2) })),
    });
    const most = Math.max(1, ...p.mana);
    const mana = this.panel(
      'Mana by turn',
      'Average mana over thousands of sample games, going first. Colors are not checked, and ramp that fetches lands is not played.',
      heatmap('Turn', turns, [row('Lands only', p.landMana, most), row('With rocks and creatures', p.mana, most)], this.host),
    );
    const power = this.panel(
      'Power on board by turn',
      'Average creature power in the same sample games, casting the biggest creatures you can. Nothing dies; tokens and power boosts are not counted.',
      heatmap('Turn', turns, [row('Power', p.power, Math.max(1, ...p.power))], this.host),
    );
    mana.classList.add('wide');
    power.classList.add('wide');
    return [tapped, mana, power];
  }

  // ---- totals, deck check, rules coverage ----

  private reading(): DeckReading {
    const { state } = this.ctx;
    const ref = (e: { name: string; set: string; num: string }): CardRef => ({ name: e.name, set: e.set, num: e.num });
    const commanders = commandersOf(state.deck).map(ref);
    const cards = state.deck.entries.filter((e) => e.zone === 'main').flatMap((e) => Array.from({ length: Math.min(e.count, 250) }, () => ref(e)));
    return this.ctx.reader.deck({ commanders, cards });
  }

  /** The Commander deck check: advice in plain words, never in the way of saving or playing. */
  private deckCheck(reading: DeckReading): HTMLElement {
    const { state } = this.ctx;
    const lines = [...reading.warnings];
    if (reading.missing.length > 0) lines.push(plural(reading.missing.length, 'card is', 'cards are') + ' not in your card database: ' + reading.missing.join(', ') + '.');
    const heading = h('h3', null, 'Commander deck check');
    if (state.deck.entries.length === 0) return h('section.de-check', null, heading, h('p.de-dim', null, 'Add cards and the check appears here.'));
    const note = this.outsideNote(reading.outside);
    if (lines.length === 0) return h('section.de-check.ok', null, heading, h('p', null, 'No problems found for Commander.'), note);
    return h('section.de-check.warn', null, heading, h('p.de-dim', null, plural(lines.length, 'thing') + ' to look at. This is only advice: the deck is saved and can be played as it is.'), h('ul', null, ...lines.map((line) => h('li', null, line))), note);
  }

  /** The group's house rule (issue #213), told where a deck has a card it is about. Not a problem, so it is not counted as one. */
  private outsideNote(names: readonly string[]): HTMLElement | null {
    if (names.length === 0) return null;
    return h(
      'p.de-dim.de-outside',
      null,
      names.join(', ') + ': ' + (names.length === 1 ? 'this card lets' : 'these cards let') + ' you bring in a card from outside the game. By our house rule that can be any card in your card files during a rules game, even one outside your commander’s colors or one already in this deck. The card you bring in must be in the card files on this computer.',
    );
  }

  private coverage(reading: DeckReading): HTMLElement {
    const groups: ReadGroup[] = ['auto', 'part', 'hand'];
    const total = groups.reduce((sum, g) => sum + reading.counts[g], 0);
    const heading = h('h3', null, 'In a rules game');
    if (total === 0) return h('section.de-coverage', null, heading, h('p.de-dim', null, 'Add cards to see how many the game plays by itself.'));
    const line = groups.map((g) => reading.counts[g] + ' ' + READ_WORDS[g]).join(', ');
    const bar = h('div.de-meter', { role: 'img', 'aria-label': line }, ...groups.filter((g) => reading.counts[g] > 0).map((g) => h('span', { dataset: { group: g }, style: { flexGrow: String(reading.counts[g]) } })));
    const lists = groups.filter((g) => reading.counts[g] > 0).map((g) => {
      const cards = reading.cards.filter((c) => readGroup(c) === g);
      return h(
        'details.de-coverage-part',
        { open: g === 'hand' },
        h('summary', null, h('span.de-dot', { dataset: { group: g }, 'aria-hidden': 'true' }), plural(cards.length, 'card') + ' ' + READ_WORDS[g]),
        h('ul', null, ...cards.map((c) => h('li', null, h('button.de-link', { type: 'button', title: 'Show how the game reads ' + c.name, onclick: () => this.ctx.state.show({ name: c.name, set: '', num: '' }) }, c.name)))),
      );
    });
    return h('section.de-coverage', null, heading, h('p', null, line + '.'), bar, ...lists);
  }

  dispose(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    for (const off of this.offs) off();
  }
}
