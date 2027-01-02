// The card panel: the picture (or the drawn face), the card's details and rules text, its other
// face, the cards it relates to, how the rules engine reads it, and its printings with the copies
// of each in the deck.
//
// The layout and the wording of the picture and text parts follow Cockatrice
// (https://github.com/Cockatrice/Cockatrice, licensed GPL-2.0):
//   cockatrice/src/interface/widgets/cards/card_info_frame_widget.cpp (Image / Description / Both, View transformation)
//   cockatrice/src/interface/widgets/cards/card_info_text_widget.cpp (the rows of the description)
//   cockatrice/src/interface/widgets/printing_selector/*.cpp (the printings and their per-zone counts)
// "How the game reads it" is ours.
import type { CardRef } from '@proxytable/shared';
import type { IndexCard } from '../../data/cardIndex.js';
import { evilLabel, titleOfCard } from '../../data/evil.js';
import { evilOf } from '../../data/evilList.js';
import { h, manaCostEl, setChildren } from '../dom.js';
import { flipRef, flipTarget, relatedTokenNames } from '../viewModel.js';
import { fillKeywordList } from '../keywordPanel.js';
import { onProfile } from '../../progress/profile.js';
import { cosmeticsPanel } from './cosmeticsTab.js';
import { cardBox, colorPips, type EditorCtx, plural } from './kit.js';
import { MAIN, SIDE, type ZoneRef } from './model.js';
import { READ_TITLE, readGroup } from './rulesRead.js';

const INFO_VIEWS = ['Cosmetics', 'Image', 'Description', 'Both'] as const;
const CONF_WORDS: Record<string, string> = { understood: 'read', partial: 'partly read', none: 'by hand' };

/** A list of printings and the box that narrows it. */
interface Shelf {
  find: HTMLInputElement;
  list: HTMLElement;
}

export class CardInfo {
  readonly element: HTMLElement;
  private readonly tabs = h('div.de-seg', { role: 'tablist', 'aria-label': 'What the card panel shows' });
  private readonly picture = h('div.de-info-picture');
  private readonly text = h('div.de-info-text');
  /** Shown whichever tab is open. */
  private readonly evil = h('div.de-evil-card', { hidden: true });
  /** What the card's keywords mean, as beside the enlarged card on the table. */
  private readonly keywords = h('div.de-info-keywords');
  private readonly cosmetics = h('div');
  private readonly printings = h('section.de-printings', { 'aria-label': 'Printings' });
  private readonly offs: (() => void)[] = [];
  private readonly panel: Shelf;
  private gallery: (Shelf & { box: HTMLElement }) | null = null;
  /** The card the printings shown are of. */
  private printingsOf = '';

  constructor(
    private readonly ctx: EditorCtx,
    /** Sits under the picture, to drag it bigger or smaller. */
    private readonly grip: HTMLElement | null = null,
  ) {
    this.panel = this.shelf();
    this.element = h('section.de-info', { 'aria-label': 'Card' }, h('div.de-panel-head', null, h('h2', null, 'Card Info'), this.tabs), h('div.de-info-scroll', null, this.cosmetics, this.picture, this.evil, this.text, this.keywords, this.printings));
    this.offs.push(ctx.state.onShown(() => this.draw()), ctx.state.onDeck(() => this.drawPrintings()), onProfile(() => this.draw()));
    this.draw();
  }

  private card(): IndexCard | undefined {
    const ref = this.ctx.state.shown;
    return ref ? this.ctx.state.findCard(ref) : undefined;
  }

  private drawTabs(): void {
    const view = this.ctx.state.prefs.infoView;
    setChildren(
      this.tabs,
      INFO_VIEWS.map((name) => {
        const button = h('button.de-seg-btn', { type: 'button', role: 'tab', onclick: () => (this.ctx.state.setPref('infoView', name), this.draw()) }, name);
        button.setAttribute('aria-selected', String(name === view));
        return button;
      }),
    );
    this.cosmetics.hidden = view !== 'Cosmetics';
    this.picture.hidden = view === 'Description' || view === 'Cosmetics';
    this.text.hidden = view === 'Image' || view === 'Cosmetics';
    this.keywords.hidden = view === 'Cosmetics';
  }

  draw(): void {
    this.drawTabs();
    this.drawEvil();
    const ref = this.ctx.state.shown;
    const card = this.card();
    const dressing = this.ctx.state.prefs.infoView === 'Cosmetics';
    setChildren(this.cosmetics, dressing && ref ? [cosmeticsPanel(this.ctx, ref, card)] : dressing ? [h('p.de-dim', null, 'Select a card to dress it.')] : []);
    fillKeywordList(this.keywords, this.ctx.state.index, card ?? null);
    if (!ref) {
      setChildren(this.picture, []);
      setChildren(this.text, [h('p.de-dim', null, 'Select a card to see it here.')]);
      this.drawPrintings();
      return;
    }
    const other = card ? flipTarget(card, this.ctx.state.index.byName) : null;
    const flip = other
      ? h('button.btn.mini.de-flip', { type: 'button', title: 'Show ' + other, onclick: () => this.ctx.state.show(flipRef(ref, this.ctx.state.index.byName.get(other), other)) }, 'View transformation')
      : null;
    setChildren(this.picture, [cardBox(this.ctx, ref, card, 'de-info-card'), ...(this.grip ? [this.grip] : []), ...(flip ? [flip] : [])]);
    setChildren(this.text, card ? this.describe(card, ref) : [h('p.de-unknown', null, 'Unknown card: ' + ref.name), h('p.de-dim', null, 'Your card database has no card of this name. It can stay in the deck; it will be played as a blank card.')]);
    this.drawPrintings();
  }

  /** How annoying the card is to play against, and why. */
  private drawEvil(): void {
    const card = this.card();
    this.evil.hidden = !card;
    if (!card) return;
    const { value, shown, reasons } = evilOf(card);
    this.evil.title = 'How annoying this card is to play against, estimated from its text';
    setChildren(this.evil, [
      h('p.de-evil-line', null, h('strong', null, evilLabel(titleOfCard(shown), value))),
      reasons.length > 0 ? h('p.de-dim', null, reasons.map((r) => r.why).join(' · ')) : h('span'),
    ]);
  }

  private describe(card: IndexCard, ref: CardRef): HTMLElement[] {
    const rows: [string, HTMLElement | string | null][] = [
      ['Name:', card.name],
      ['Set:', ref.set !== '' ? ref.set : null],
      ['Collector Number:', ref.num !== '' ? ref.num : null],
      ['Card Type:', card.typeLine],
      ['Mana Value:', String(Math.trunc(card.cmc))],
      ['Color(s):', card.colors.length > 0 ? colorPips(card.colors.join('')) : null],
      ['Loyalty:', card.loyalty ?? null],
      ['Main Card Type:', card.mainType],
      ['Mana Cost:', card.manaCost !== '' ? manaCostEl(card.manaCost) : null],
      ['P/T:', card.pt ?? null],
      ['Side:', card.side === 'back' ? 'back' : null],
      ['Layout:', card.layout !== 'normal' ? card.layout : null],
      ['Color Identity:', card.colorIdentity.length > 0 ? colorPips(card.colorIdentity.join('')) : null],
    ];
    const list = h('dl.de-props', null, ...rows.filter(([, value]) => value !== null && value !== '').flatMap(([label, value]) => [h('dt', null, label), h('dd', null, value)]));
    const related = [...new Set([...card.related.map((r) => r.name), ...relatedTokenNames(card)])];
    const relatedEl =
      related.length > 0
        ? h(
            'p.de-related',
            null,
            h('span.de-dim', null, 'Related cards: '),
            ...related.flatMap((name, i) => [i > 0 ? ', ' : '', h('button.de-link', { type: 'button', onclick: () => this.ctx.state.show({ name, set: '', num: '' }) }, name)]),
          )
        : null;
    const out: HTMLElement[] = [list, h('div.de-rules-text', null, card.text === '' ? h('span.de-dim', null, 'No rules text.') : card.text)];
    if (relatedEl) out.push(relatedEl);
    out.push(this.reading(ref));
    return out;
  }

  /** Ours: how the rules engine reads the card. */
  private reading(ref: CardRef): HTMLElement {
    const report = this.ctx.reader.card(ref);
    if (!report) return h('section.de-reading', null, h('h3', null, 'In a rules game'), h('p.de-dim', null, 'The game cannot read this card.'));
    const group = readGroup(report);
    const lines = new Map<string, { conf: string; reads: string[] }>();
    for (const ability of report.abilities) {
      const line = lines.get(ability.text) ?? { conf: ability.conf, reads: [] };
      if (ability.conf === 'none' || (ability.conf === 'partial' && line.conf === 'understood')) line.conf = ability.conf;
      if (ability.reads) line.reads.push(ability.reads);
      lines.set(ability.text, line);
    }
    return h(
      'section.de-reading',
      { dataset: { group } },
      h('h3', null, 'In a rules game'),
      h('p.de-verdict', null, h('span.de-dot', { dataset: { group }, 'aria-hidden': 'true' }), READ_TITLE[group] + '.'),
      report.abilities.length === 0 ? h('p.de-dim', null, 'It has no rules text to read.') : null,
      h(
        'ul.de-abilities',
        null,
        ...[...lines].map(([text, line]) =>
          h('li', { dataset: { conf: line.conf } }, h('span.de-conf', null, CONF_WORDS[line.conf] ?? line.conf), ' ', h('span', null, text), line.reads.length > 0 ? h('div.de-reads', null, 'The game reads: ' + line.reads.join('; ')) : null),
        ),
        ...report.notes.map((note) => h('li.de-dim', null, 'Note: ' + note)),
        ...report.warnings.map((warning) => h('li.de-warn', null, 'Warning: ' + warning)),
      ),
    );
  }

  // ---- printings ----

  private drawPrintings(): void {
    const card = this.card();
    // The list is made again on every change; where it was scrolled to is not.
    const scrolled = [this.panel.list.scrollTop, this.gallery?.list.scrollTop ?? 0];
    const head = h('h3', null, card && card.printings.length > 1 ? 'Printings (' + card.printings.length + ')' : 'Printings');
    if (!this.ctx.state.shown || !card) {
      this.closeGallery();
      return setChildren(this.printings, [head, h('p.de-dim', null, 'Select a card to view its available printings')]);
    }
    if (card.name !== this.printingsOf) {
      this.printingsOf = card.name;
      this.panel.find.value = '';
      this.closeGallery();
      scrolled[0] = 0;
    }
    const many = card.printings.length > 1;
    const open = h('button.btn.mini', { type: 'button', title: 'See every printing large, to pick one', onclick: () => this.openGallery() }, 'Choose art…');
    this.panel.find.hidden = card.printings.length < 2;
    this.fill(card, this.panel);
    if (this.gallery) this.fill(card, this.gallery);
    setChildren(this.printings, [
      h('div.de-printing-head', null, head, many ? open : null),
      ...(many ? [h('p.de-dim.de-printing-hint', null, 'Press a picture to use it in this deck and in your games.')] : []),
      this.panel.find,
      this.panel.list,
    ]);
    this.panel.list.scrollTop = scrolled[0] ?? 0;
    if (this.gallery) this.gallery.list.scrollTop = scrolled[1] ?? 0;
  }

  private shelf(): Shelf {
    const find = h('input.de-printing-find', { type: 'search', placeholder: 'Find a set, number or rarity', autocomplete: 'off', spellcheck: false, 'aria-label': 'Find a printing' });
    const list = h('ul.de-printing-list');
    find.addEventListener('input', () => {
      const card = this.card();
      if (card) this.fill(card, { find, list });
    });
    return { find, list };
  }

  private fill(card: IndexCard, shelf: Shelf): void {
    const { state } = this.ctx;
    const shown = state.shown;
    const first = card.printings.find((p) => p.set.trim() !== '');
    const uses = state.printingOf(card);
    const copies = (zone: ZoneRef, set: string, num: string): number =>
      state.deck.entries.reduce((sum, e) => {
        if (e.name !== card.name) return sum;
        const inZone = zone.zone === 'main' ? e.zone === 'main' || e.zone === 'commander' : e.zone === zone.zone;
        const same = (e.set === set && e.num === num) || (e.set === '' && first !== undefined && first.set === set && first.num === num);
        return inZone && same ? sum + e.count : sum;
      }, 0);
    const zones: [string, ZoneRef][] = card.isToken ? [['Tokens', { zone: 'tokens' }]] : [['Mainboard', MAIN], ['Sideboard', SIDE]];
    const printings = card.printings.length > 0 ? card.printings : [{ set: '', num: '' }];
    const typed = shelf.find.value.trim().toLowerCase();
    const rows = printings.flatMap((p) => {
      const label = (p.set !== '' ? p.set : 'No set') + (p.num !== '' ? ' · ' + p.num : '') + (p.rarity ? ' · ' + p.rarity : '');
      if (typed !== '' && !label.toLowerCase().includes(typed)) return [];
      const pRef: CardRef = { name: card.name, set: p.set, num: p.num };
      const short = (p.set !== '' ? p.set : 'No set') + (p.num !== '' ? ' · ' + p.num : '');
      const chosen = uses.set === p.set && uses.num === p.num;
      const art = h(
        'button.de-printing-art',
        { type: 'button', title: 'Use this art', 'aria-label': 'Use ' + short, onclick: () => state.choosePrinting(card, pRef) },
        cardBox(this.ctx, pRef, card, 'de-printing-card'),
        chosen ? h('span.de-printing-chosen', null, '✓ Yours') : null,
      );
      art.setAttribute('aria-pressed', String(chosen));
      const item = h(
        'li.de-printing',
        null,
        art,
        h('button.de-link.de-printing-name', { type: 'button', title: 'Show this printing', onclick: () => state.show(pRef) }, label),
        ...zones.map(([name, zone]) => {
          const n = copies(zone, p.set, p.num);
          return h(
            'span.de-printing-zone',
            null,
            h('span.de-dim', null, name),
            h('button.btn.mini', { type: 'button', disabled: n === 0, 'aria-label': 'One fewer in the ' + name.toLowerCase(), onclick: () => state.decrement(card, zone, pRef) }, '−'),
            h('span.de-printing-count', null, String(n)),
            h('button.btn.mini', { type: 'button', 'aria-label': 'One more in the ' + name.toLowerCase(), onclick: () => state.add(card, zone, pRef) }, '+'),
          );
        }),
      );
      if (shown?.set === p.set && shown.num === p.num) item.classList.add('current');
      if (chosen) item.classList.add('chosen');
      return [item];
    });
    setChildren(shelf.list, rows.length > 0 ? rows : [h('li.de-dim', null, 'No printing matches.')]);
  }

  private openGallery(): void {
    const card = this.card();
    if (!card || this.gallery) return;
    const shelf = this.shelf();
    const close = h('button.btn.mini', { type: 'button', 'aria-label': 'Close the gallery', onclick: () => this.closeGallery() }, 'Done');
    const box = h(
      'div.de-gallery',
      { role: 'dialog', 'aria-label': 'Choose art for ' + card.name },
      h('div.de-gallery-box', null, h('div.de-gallery-head', null, h('h3', null, card.name), h('span.de-dim', null, plural(card.printings.length, 'printing') + '. Press one to use it.'), shelf.find, close), shelf.list),
    );
    box.addEventListener('keydown', (event: Event) => {
      if ((event as KeyboardEvent).key !== 'Escape') return;
      event.stopPropagation();
      this.closeGallery();
    });
    // A press outside the box closes it.
    box.addEventListener('click', (event: Event) => {
      if (event.target === box) this.closeGallery();
    });
    this.gallery = { ...shelf, box };
    this.fill(card, this.gallery);
    this.ctx.layer.append(box);
    shelf.find.focus();
  }

  private closeGallery(): void {
    this.gallery?.box.remove();
    this.gallery = null;
  }

  dispose(): void {
    this.closeGallery();
    fillKeywordList(this.keywords, this.ctx.state.index, null);
    for (const off of this.offs) off();
  }
}
