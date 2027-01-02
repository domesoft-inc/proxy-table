// The rules game's parts of the table, as a table feature (nothing at a manual table): the stack in
// the rail above the dock, arrows for combat and targets, the refusal pill above the hand with "Do it
// anyway", who has priority and whom the game waits for on each seat, aiming attackers by clicking
// a seat, clicks and right-clicks on players, and the keyboard.
import './rules.css';
import type { StackItemView } from '@proxytable/rules';
import { cardInfo, pileOf } from '../cards.js';
import { liveEffects } from '../fx/live.js';
import { cardSize } from '../cardSize.js';
import { eachBelow, h } from '../dom.js';
import { escapeLayerOpen } from '../escape.js';
import { buildPreview, placePreview, previewSize } from '../hoverZoom.js';
import { KEYWORD_PANEL_PREF, KeywordPanel } from '../keywordPanel.js';
import { onPref } from '../../prefs.js';
import { isConfirmOpen } from '../confirm.js';
import { manaCounts, poolCounts, poolTitle } from '../manaPool.js';
import { isMenuOpen, openMenu } from '../menus.js';
import { isSettingsOpen } from '../settingsDialog.js';
import { registerTableFeature, type TableParts } from '../tableFeatures.js';
import type { Ui } from '../uiTypes.js';
import { flipRef, flipTarget, lookup } from '../viewModel.js';
import { audio } from '../../audio/engine.js';
import type { SlotId } from '../../audio/slots.js';
import { createStriker } from '../cardEffects.js';
import { ArrowLayer, arrowsFor, type ArrowEnd, type Box } from './arrows.js';
import { emblemUses, playerMenu } from './cardRules.js';
import { NAG_MS, type RulesController } from './controller.js';
import { closeFixPanel, isFixPanelOpen, openFixPanel } from './fixPanel.js';
import { closeShortcutSheet, isShortcutSheetOpen, openShortcutSheet, shortcutFor } from './keys.js';
import { closeReportDialog, isReportDialogOpen } from './reportDialog.js';
import { StackPanel } from './stackPanel.js';
import { setStopsTarget } from './stops.js';
import { designationTags } from './words.js';

const NOTICE_MS = 6000;
/** Cards settle into place (tapping, entering) for about this long: the arrows are measured again after it. */
const SETTLE_MS = 240;

function findEl(root: Element, matches: (el: HTMLElement) => boolean): HTMLElement | null {
  let found: HTMLElement | null = null;
  eachBelow(root, (el) => {
    if (matches(el)) found = el;
    return found !== null;
  });
  return found;
}

/** Whether a control can be pressed now: it and everything it sits in is shown, and it is not greyed out. */
function pressable(el: HTMLElement, within: Element): boolean {
  if ((el as HTMLButtonElement).disabled) return false;
  for (let at: HTMLElement | null = el; at && at !== within; at = at.parentNode as HTMLElement | null) if (at.hidden) return false;
  return true;
}

export function createRulesFeature(parts: TableParts, ui: Ui) {
  const rules: RulesController | undefined = ui.rules;
  if (!rules) return {};
  setStopsTarget(rules);

  // ---- the stack, in the rail above the dock ----
  let hoverId: string | null = null;
  const stack = new StackPanel(ui, rules, {
    hover: (id) => {
      if (id === hoverId) return;
      hoverId = id;
      highlight();
      drawArrows();
    },
    show: (item) => showStackCard(item),
  });
  parts.side.insertBefore(stack.element, parts.dock);

  // ---- the refusal pill, above the hand ----
  const pill = h('div.r-refusal', { role: 'alert' });
  pill.hidden = true;
  (findEl(parts.own, (el) => el.classList.contains('hand')) ?? parts.own).append(pill);

  // ---- arrows ----
  const layer = new ArrowLayer();
  if (layer.element) parts.root.append(layer.element);

  let shownRefusal: unknown = null;
  let noticeTimer: ReturnType<typeof setTimeout> | undefined;
  let nagTimer: ReturnType<typeof setTimeout> | undefined;
  let settleTimer: ReturnType<typeof setTimeout> | undefined;
  const wired = new WeakSet<object>();
  let lit: HTMLElement[] = [];

  const offChange = rules.onChange(() => ui.rerender());
  rules.onSound = (slots) => audio().play(slots as SlotId[]);
  rules.onEvents = liveEffects(rules);

  // ---- where things are on the table ----
  /** The element that stands for each object on the table: its own card, or the face of the pile it is in. */
  const cardEls = (): Map<string, HTMLElement> => {
    const map = new Map<string, HTMLElement>();
    const piled = new Map<string, HTMLElement>();
    eachBelow(parts.main, (el) => {
      const id = el.dataset?.iid;
      if (!id || !el.classList.contains('card')) return;
      const onField = cardInfo(el)?.zone === 'battlefield';
      if (onField || !map.has(id)) map.set(id, el);
      for (const member of pileOf(el)?.cards ?? []) if (!piled.has(member.iid)) piled.set(member.iid, el);
    });
    for (const [id, el] of piled) if (!map.has(id)) map.set(id, el);
    return map;
  };
  const seatArea = (seat: number): HTMLElement | null => (seat === ui.view.seat ? parts.own : (parts.opponentArea(seat) ?? null));
  const seatPlate = (seat: number): HTMLElement | null => {
    const area = seatArea(seat);
    if (!area) return null;
    return seat === ui.view.seat ? findEl(area, (el) => el.classList.contains('me-panel')) : ((area.childNodes[0] as HTMLElement | undefined) ?? null);
  };

  // ---- the stack item under the pointer: its source and targets light up ----
  const highlight = (): void => {
    for (const el of lit) el.classList.remove('r-hl');
    lit = [];
    const view = rules.view;
    const item = hoverId === null ? undefined : view?.stack.find((s) => s.id === hoverId);
    if (!view || !item) return;
    const els = cardEls();
    const mark = (el: HTMLElement | null | undefined): void => {
      if (!el) return;
      el.classList.add('r-hl');
      lit.push(el);
    };
    for (const t of item.targets.flat()) mark('player' in t ? seatArea(t.player) : els.get(t.obj));
    // An ability's source: the permanent of that name its controller has (CR 113.7a: as it was).
    if (item.kind !== 'spell' && item.source) {
      for (const o of view.battlefield) if (o.controller === item.controller && o.def?.key === item.source.key) mark(els.get(o.id));
    }
  };

  const playAttacks = createStriker();
  const drawArrows = (): void => {
    const view = rules.view;
    if (!layer.element || !view) return;
    // Looked for only when an arrow needs one: most of the time there is none.
    let all: Map<string, HTMLElement> | undefined;
    const els = { get: (id: string): HTMLElement | undefined => (all ??= cardEls()).get(id) };
    const origin = parts.root.getBoundingClientRect();
    const box = (end: ArrowEnd): Box | null => {
      const el = 'obj' in end ? (els.get(end.obj) ?? stack.item(end.obj)) : 'player' in end ? seatPlate(end.player) : stack.item(end.stack);
      if (!el || !el.isConnected) return null;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 ? { left: r.left, top: r.top, width: r.width, height: r.height } : null;
    };
    const arrows = arrowsFor(view, rules.draft, hoverId);
    layer.draw(arrows, box, origin);
    playAttacks(arrows, (id) => els.get(id), seatPlate);
  };
  /** Draws now, and again once the cards have settled (a tapped card turns over a moment). */
  const drawSoon = (): void => {
    drawArrows();
    if (!layer.element) return;
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(drawArrows);
    clearTimeout(settleTimer);
    settleTimer = setTimeout(drawArrows, SETTLE_MS);
  };
  const onLayout = (): void => drawSoon();
  window.addEventListener?.('resize', onLayout);
  parts.root.addEventListener('scroll', onLayout, true);
  const observer = layer.element && typeof ResizeObserver === 'function' ? new ResizeObserver(onLayout) : null;
  observer?.observe(parts.main);
  observer?.observe(parts.side);
  observer?.observe(stack.element);

  const showStackCard = (item: StackItemView): void => {
    if (!item.source) return;
    ui.showDetails({ iid: item.id, ref: { name: item.source.name, ...rules.printOf(item.id, item.source.name) }, owner: item.controller, tapped: false, faceDown: false, counters: {}, token: false, commander: false }, 'hand');
    findEl(parts.side, (el) => el.classList.contains('rail-tab') && el.dataset.tab === 'card')?.click();
  };

  // ---- F: the other face of the card under the pointer, on this screen only ----
  let hovered: HTMLElement | null = null;
  let flipped: { el: HTMLElement; of: HTMLElement } | null = null;
  const flippedWords = new KeywordPanel('of-flip');
  const offWords = onPref(KEYWORD_PANEL_PREF, () => flippedWords.hide());
  const unflip = (): void => {
    flipped?.el.remove();
    flipped = null;
    flippedWords.hide();
  };
  const onOver = (e: Event): void => {
    const target = e.target as Element | null;
    const card = typeof target?.closest === 'function' ? target.closest<HTMLElement>('.card') : null;
    if (card === hovered) return;
    hovered = card;
    unflip();
  };
  parts.root.addEventListener('pointerover', onOver);
  parts.root.addEventListener('pointerdown', unflip, true);
  const flip = (): boolean => {
    // The Card tab's own Flip button (never its Transform button: that one changes the table).
    const info = findEl(parts.side, (el) => el.classList.contains('zoom-info'));
    const button = info ? findEl(info, (el) => el.tagName.toLowerCase() === 'button' && !el.classList.contains('transform')) : null;
    const pressed = button !== null && pressable(button, parts.side);
    if (pressed) button.click();
    if (flipped) {
      unflip();
      return true;
    }
    const of = hovered;
    const shown = of && of.isConnected ? cardInfo(of) : undefined;
    if (!of || !shown?.card.ref || (shown.card.faceDown && !shown.mine)) return pressed;
    const base = lookup(ui.index, shown.card);
    const other = base ? flipTarget(base, ui.index.byName) : null;
    if (!other) return pressed;
    const viewport = { width: document.documentElement.clientWidth, height: document.documentElement.clientHeight };
    const size = previewSize(cardSize(viewport.height), viewport);
    const face = { ...shown.card, ref: flipRef(shown.card.ref, ui.index.byName.get(other), other), tapped: false, faceDown: false, counters: {}, token: false };
    const el = buildPreview(ui, face, size);
    el.classList.add('r-flip-preview');
    el.classList.add('still');
    const rect = of.getBoundingClientRect();
    const at = placePreview({ left: rect.left, top: rect.top, width: rect.width, height: rect.height }, size, viewport, shown.zone === 'hand' ? 'above' : 'side');
    Object.assign(el.style, { left: at.left + 'px', top: at.top + 'px' });
    document.body.append(el);
    // By no id of the table's: what the permanent was given is said of the face that is up.
    flippedWords.show(ui, { ...face, iid: '' }, { ...at, ...size }, rect, viewport);
    flipped = { el, of };
    return true;
  };

  // ---- the keyboard: a key presses a control that is on the screen ----
  /** Presses the first control in the dock that carries this key (or this number) and can be pressed. */
  const press = (attr: 'key' | 'n', value: string): boolean => {
    const control = findEl(parts.turnBar, (el) => el.dataset?.[attr] === value && pressable(el, parts.turnBar));
    if (!control) return false;
    control.click();
    return true;
  };
  const overlayOpen = (): boolean =>
    findEl(parts.root, (el) => !el.hidden && (el.classList.contains('pile-viewer') || el.classList.contains('token-picker') || el.classList.contains('look-panel'))) !== null;
  const onKey = (e: KeyboardEvent): void => {
    const s = shortcutFor(e);
    if (!s) return;
    // A menu, the fix window, the report dialog, Settings and a yes/no question take their own keys (Escape closes them).
    if (isMenuOpen() || isFixPanelOpen() || isReportDialogOpen() || isSettingsOpen() || isConfirmOpen()) return;
    if (isShortcutSheetOpen()) {
      if (s.do === 'back' || s.do === 'help') {
        closeShortcutSheet();
        e.preventDefault();
      }
      return;
    }
    let done = false;
    switch (s.do) {
      case 'help':
        openShortcutSheet();
        done = true;
        break;
      case 'back': {
        // One key press backs out of one thing; a pile or library window closes itself, and so does
        // anything else in the table's order of open things (the emote wheel), before the game's own.
        if (overlayOpen() || escapeLayerOpen()) return;
        const draft = rules.draft;
        if (flipped) unflip();
        else if (rules.refusal) rules.dismissRefusal();
        else if (draft?.activeBlocker) {
          draft.activeBlocker = null;
          draft.version += 1;
          ui.rerender();
        } else if (!press('key', 'Esc')) return;
        done = true;
        break;
      }
      case 'primary':
        done = press('key', 'Space');
        break;
      case 'endTurn':
        done = press('key', 'E');
        break;
      case 'untilChange':
        done = press('key', 'N');
        break;
      case 'attackAll':
        done = press('key', 'B');
        break;
      case 'undo':
        done = press('key', 'Z');
        break;
      case 'option':
        done = press('n', String(s.n));
        break;
      case 'flip':
        done = flip();
        break;
    }
    if (done) e.preventDefault();
  };
  // Before the other windows' own key handlers, so Escape can tell what was open when it was pressed.
  document.addEventListener('keydown', onKey, true);

  // ---- refusals ----
  const renderRefusal = (): void => {
    const r = rules.refusal;
    if (r === shownRefusal) return;
    shownRefusal = r;
    if (!r) {
      pill.hidden = true;
      return;
    }
    const fixOp = r.fix && r.fix.t === 'fix' ? r.fix.op : null;
    pill.classList.toggle('stale', r.stale);
    pill.replaceChildren(
      h('span.r-refusal-mark', { ariaHidden: 'true' }, r.stale ? '↻' : '✋'),
      h('span.r-refusal-text', null, r.stale ? 'The table changed before that arrived. This is how it is now.' : r.reason),
      h(
        'span.r-refusal-actions',
        null,
        r.fix ? h('button.mini.accent', { type: 'button', title: 'Do it all the same: everyone sees it in the log', onclick: () => void rules.doItAnyway() }, 'Do it anyway') : null,
        !r.stale && !rules.spectator
          ? h(
              'button.mini',
              {
                type: 'button',
                title: 'Open the fix window',
                onclick: () => {
                  rules.dismissRefusal();
                  openFixPanel(rules, fixOp ? { kind: fixOp.op, values: { ...fixOp } } : undefined);
                },
              },
              'Fix by hand…',
            )
          : null,
        h('button.mini.r-refusal-close', { type: 'button', title: 'Close (Esc)', ariaLabel: 'Close', onclick: () => rules.dismissRefusal() }, r.stale ? 'OK' : '✕'),
      ),
    );
    pill.hidden = false;
  };

  // ---- seats: priority, waiting, candidates, aiming ----
  const decoratePlayers = (): void => {
    const view = rules.view;
    if (!view) return;
    const draft = rules.draft;
    const cand = draft?.candidates().players ?? new Set<number>();
    const sel = draft?.selected().players ?? new Set<number>();
    // Declaring attackers with more than one thing to attack: a click on a seat aims the next attackers at it.
    const defenders = draft?.prompt.body.k === 'attackers' ? draft.defenders() : [];
    const aiming = defenders.length > 1;
    const aim = draft?.attackTarget ?? null;
    for (const p of ui.view.players) {
      const el = seatArea(p.seat);
      if (!el) continue;
      const rp = view.players[p.seat];
      const aimable = aiming && defenders.some((t) => 'player' in t && t.player === p.seat);
      const aimed = aimable && aim !== null && 'player' in aim && aim.player === p.seat;
      el.classList.toggle('r-priority', view.turn.priority === p.seat);
      el.classList.toggle('r-waiting', view.waiting.some((w) => w.seat === p.seat));
      el.classList.toggle('r-flash', rules.seatFlashing(p.seat));
      el.classList.toggle('r-candidate', cand.has(p.seat));
      el.classList.toggle('r-selected', sel.has(p.seat));
      el.classList.toggle('r-aimable', aimable);
      el.classList.toggle('r-aimed', aimed);
      el.classList.toggle('r-out', rp !== undefined && rp.status !== 'playing');
      if (!wired.has(el)) {
        wired.add(el);
        const seat = p.seat;
        el.addEventListener('click', (e: MouseEvent) => {
          const t = e.target as Element | null;
          if (t && typeof t.closest === 'function' && t.closest('.card, button, input, select')) return;
          if (rules.pickPlayer(seat)) ui.rerender();
        });
        el.addEventListener('contextmenu', (e: MouseEvent) => {
          if (e.defaultPrevented) return;
          e.preventDefault();
          openMenu(e.clientX, e.clientY, playerMenu(ui, seat));
        });
      }
      // Floating mana, how the player stands and where attackers are aimed, on the seat plate.
      const bits: HTMLElement[] = [];
      if (aimable) bits.push(h('span.r-aim-tag', { class: aimed ? 'on' : '', title: aimed ? 'The creatures you click next attack this player' : 'Click this seat to aim your next attackers here' }, aimed ? '⚔ attacking here' : '⚔ click to aim'));
      // The viewer's own plate has a row of its own for floating mana (lifePanel.ts).
      if (rp && rp.pool.length > 0 && p.seat !== ui.view.seat) {
        const title = poolTitle(rp.pool);
        bits.push(h('span.r-pstat.r-pool', { title, role: 'img', ariaLabel: title }, h('span.mana-pool-label', null, 'Floating'), ...manaCounts(poolCounts(rp.pool))));
      }
      const words: string[] = [];
      if (rp && rp.status !== 'playing') words.push(rp.status === 'left' ? 'left the game' : 'lost');
      if (view.turn.priority === p.seat) words.push('priority');
      if (words.length > 0) bits.push(h('span.r-pstat', { class: rp && rp.status !== 'playing' ? 'out' : '' }, words.join(' · ')));
      // The monarch, the city's blessing and emblems (public), each with its words on hover.
      for (const tag of designationTags(rp)) {
        // An emblem with an ability to activate is no card on the table: its tag is the button for it (CR 114.4).
        const uses = tag.kind === 'emblem' ? emblemUses(rules, rp) : [];
        const el = uses.length > 0
          ? h('button.r-pstat.r-desig.r-usable', { type: 'button', title: tag.title + '\nClick to activate.', dataset: { kind: tag.kind } }, tag.text)
          : h('span.r-pstat.r-desig', { title: tag.title, dataset: { kind: tag.kind } }, tag.text);
        if (uses.length > 0) {
          el.addEventListener('click', (e: MouseEvent) => {
            e.stopPropagation();
            if (uses.length === 1) return void rules.act(uses[0]!.action);
            // Pressed with a key there is no pointer: the menu opens under the tag.
            const box = e.detail === 0 ? el.getBoundingClientRect() : null;
            openMenu(box?.left ?? e.clientX, box?.bottom ?? e.clientY, [{ header: 'Emblems' }, ...uses.map((u) => ({ label: u.label, action: () => void rules.act(u.action) }))]);
          });
        }
        bits.push(el);
      }
      const head = seatPlate(p.seat);
      if (head) {
        for (const old of Array.from(head.childNodes) as HTMLElement[]) if (old.classList?.contains('r-pstat') || old.classList?.contains('r-aim-tag')) old.remove();
        head.append(...bits);
      }
    }
    const picks = draft?.candidates();
    parts.main.classList.toggle('r-picking', (picks?.objs.size ?? 0) > 0 || (picks?.players.size ?? 0) > 0);
    parts.main.dataset.asking = draft?.prompt.body.k ?? '';
  };

  return {
    update(): void {
      const view = rules.view;
      if (!view) return;
      stack.render();
      if (hoverId !== null && !view.stack.some((s) => s.id === hoverId)) hoverId = null;
      if (rules.notice) {
        clearTimeout(noticeTimer);
        const text = rules.notice;
        noticeTimer = setTimeout(() => {
          if (rules.notice !== text) return;
          rules.notice = null;
          ui.rerender();
        }, NOTICE_MS);
      }
      // After half a minute of the game waiting on this player the dock says so: draw again then.
      clearTimeout(nagTimer);
      const waited = rules.waitingOnMeFor();
      if (waited !== null && waited < NAG_MS) {
        nagTimer = setTimeout(() => ui.rerender(), NAG_MS - waited + 20);
        (nagTimer as { unref?: () => void }).unref?.();
      }
      renderRefusal();
      decoratePlayers();
      highlight();
      if (flipped && !flipped.of.isConnected) unflip();
      drawSoon();
    },
    destroy(): void {
      offWords();
      offChange();
      rules.onSound = null;
      rules.onEvents = null;
      setStopsTarget(null);
      clearTimeout(noticeTimer);
      clearTimeout(nagTimer);
      clearTimeout(settleTimer);
      observer?.disconnect();
      window.removeEventListener?.('resize', onLayout);
      document.removeEventListener('keydown', onKey, true);
      unflip();
      pill.remove();
      stack.element.remove();
      layer.destroy();
      closeFixPanel();
      closeReportDialog();
      closeShortcutSheet();
    },
  };
}

registerTableFeature(createRulesFeature);
