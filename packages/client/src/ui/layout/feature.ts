// The table's measurements: the rail's width and the opponents' height (drag handles on those two
// borders, stored in prefs), the bottom strip's height (from the card size setting), and for every
// battlefield the card width at which its lanes fit. All of it goes to the page as CSS variables.
// The handles lie over the borders, outside the elements the table redraws.
import './layout.css';
import { onPref, setPref } from '../../prefs.js';
import { h } from '../dom.js';
import { registerSettingsSection } from '../settingsDialog.js';
import { registerTableFeature, type TableFeature, type TableParts } from '../tableFeatures.js';
import { cardSize, CARD_SIZE_PREF } from '../cardSize.js';
import { RAIL_PREF, railPrefs } from '../rail.js';
import { computeLayout, fitBattlefield, fitColumns, LAYOUT_PREF, loadPrefs, moveBoundary, savePrefs, type LaneNeed, type Layout, type LayoutPrefs, type SizeKey } from './sizes.js';

/** The gap between opponent columns and the padding around them, as in styles.css. */
const OPP_GAP = 8;
/** The gap between cards in a lane and the padding around the lanes, as in styles.css. */
const CARD_GAP = 6;
const BF_PAD = 8;
const MIN_OWN_CARD = 46;
const MIN_OPP_CARD = 30;

interface HandleSpec {
  name: string;
  /** 'x' is a vertical line dragged sideways. */
  axis: 'x' | 'y';
  /** Which way the size grows as the pointer moves right or down. */
  sign: 1 | -1;
  value: () => number;
  range: () => { min: number; max: number };
  /** Set the size, not yet stored. */
  set: (value: number) => void;
  reset: () => void;
}

function createHandle(spec: HandleSpec, commit: () => void): { el: HTMLElement; sync: () => void } {
  const el = h(`div.resize-handle.resize-${spec.axis}`, { title: `${spec.name}: drag to resize, double-click to reset` });
  el.setAttribute('role', 'separator');
  el.setAttribute('aria-orientation', spec.axis === 'x' ? 'vertical' : 'horizontal');
  el.setAttribute('aria-label', spec.name);
  el.tabIndex = 0;

  const sync = (): void => {
    const { min, max } = spec.range();
    el.setAttribute('aria-valuemin', String(Math.round(min)));
    el.setAttribute('aria-valuemax', String(Math.round(max)));
    el.setAttribute('aria-valuenow', String(Math.round(spec.value())));
  };
  const set = (value: number): void => {
    const { min, max } = spec.range();
    spec.set(Math.round(Math.min(Math.max(value, min), max)));
  };

  let drag: { id: number; at: number; from: number; moved: boolean } | null = null;
  const position = (e: PointerEvent): number => (spec.axis === 'x' ? e.clientX : e.clientY);
  el.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    el.setPointerCapture(e.pointerId);
    drag = { id: e.pointerId, at: position(e), from: spec.value(), moved: false };
    el.classList.add('active');
  });
  el.addEventListener('pointermove', (e) => {
    if (drag?.id !== e.pointerId) return;
    const delta = position(e) - drag.at;
    if (delta === 0 && !drag.moved) return;
    drag.moved = true;
    set(drag.from + spec.sign * delta);
  });
  const end = (e: PointerEvent): void => {
    if (drag?.id !== e.pointerId) return;
    const { moved } = drag;
    drag = null;
    el.classList.remove('active');
    if (moved) commit();
  };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
  el.addEventListener('dblclick', () => spec.reset());
  el.addEventListener('keydown', (e) => {
    const step = e.shiftKey ? 50 : 10;
    const [back, forward] = spec.axis === 'x' ? ['ArrowLeft', 'ArrowRight'] : ['ArrowUp', 'ArrowDown'];
    const { min, max } = spec.range();
    if (e.key === back) set(spec.value() - spec.sign * step);
    else if (e.key === forward) set(spec.value() + spec.sign * step);
    else if (e.key === 'Home') set(min);
    else if (e.key === 'End') set(max);
    else if (e.key === 'Enter') return spec.reset();
    else return;
    e.preventDefault();
    commit();
  });
  return { el, sync };
}

function createLayout(parts: TableParts): TableFeature {
  const { root, main, opponents, own } = parts;
  // The tests' stand-in DOM has no CSS to drive.
  if (typeof root.style.setProperty !== 'function') return {};

  let prefs: LayoutPrefs = loadPrefs();
  let layout: Layout;
  /** Pixel widths of the opponent columns. */
  let columns: number[] = [];
  const handles: { sync: () => void }[] = [];
  const columnHandles: { el: HTMLElement; sync: () => void }[] = [];
  const commit = (): void => savePrefs(prefs);

  const areas = (): HTMLElement[] => Array.from(opponents.children).filter((el): el is HTMLElement => el.classList.contains('opp'));
  const rows = (): number => Number(opponents.dataset.rows ?? '1') || 1;

  const applyColumns = (): void => {
    const list = areas();
    // Two rows of opponents share the width evenly: only a single row has columns to drag.
    const n = rows() === 1 ? list.length : 0;
    const space = Math.max(0, opponents.clientWidth - OPP_GAP * 2 - OPP_GAP * Math.max(0, n - 1));
    const stored = prefs.cols?.[String(n)];
    columns = n > 0 ? fitColumns(stored ?? list.map(() => 1), space) : [];
    // Not while a knocked-out player's column is closing: the table sets the widths then.
    if (opponents.dataset.falling === undefined) opponents.style.gridTemplateColumns = stored && n > 1 ? columns.map((w) => `minmax(0, ${w}fr)`).join(' ') : '';

    while (columnHandles.length < n - 1) columnHandles.push(columnHandle(columnHandles.length));
    while (columnHandles.length > Math.max(0, n - 1)) columnHandles.pop()!.el.remove();
    let x = OPP_GAP;
    columnHandles.forEach((handle, i) => {
      x += columns[i]!;
      handle.el.style.left = `${x + OPP_GAP / 2}px`;
      x += OPP_GAP;
      handle.sync();
    });
  };

  /** Each battlefield draws its cards as large as its lanes allow, up to the card size setting. */
  const fitCards = (): void => {
    // Every size is read before anything is written: a write between two reads makes the browser lay
    // the whole table out again for the second. One battlefield's cards never change another's size.
    const fits = Array.from(root.querySelectorAll<HTMLElement>('.bf'), (bf) => {
      const small = bf.classList.contains('small');
      const need = (lane: string): LaneNeed => {
        const el = Array.from(bf.children).find((child): child is HTMLElement => (child as HTMLElement).dataset?.lane === lane);
        return { span: Number(el?.dataset.span ?? '0') || 0, units: Number(el?.dataset.units ?? '0') || 0 };
      };
      const box = { width: bf.clientWidth - BF_PAD * 2, height: bf.clientHeight - BF_PAD * 2 };
      const lanes = { creatures: need('creatures'), others: need('others'), lands: need('lands') };
      return { bf, fit: fitBattlefield(lanes, box, small ? layout.oppCard : layout.ownCard, small ? MIN_OPP_CARD : MIN_OWN_CARD, CARD_GAP) };
    });
    for (const { bf, fit: { width, arrangement, face } } of fits) {
      if (bf.dataset.arrangement !== arrangement) bf.dataset.arrangement = arrangement;
      if (bf.dataset.face !== face) bf.dataset.face = face;
      const value = `${width}px`;
      if (bf.style.getPropertyValue('--bf-card-w') !== value) bf.style.setProperty('--bf-card-w', value);
    }
  };

  const apply = (): void => {
    const room = () => ({
      width: root.clientWidth || window.innerWidth,
      height: main.clientHeight || root.clientHeight || window.innerHeight,
      cardW: cardSize(window.innerHeight),
      rows: rows(),
    });
    layout = computeLayout(prefs, room());
    const vars: Record<string, number> = { '--rail-w': layout.side, '--opp-h': layout.opp, '--strip-h': layout.strip };
    for (const [name, px] of Object.entries(vars)) {
      const value = `${px}px`;
      if (root.style.getPropertyValue(name) !== value) root.style.setProperty(name, value);
    }
    for (const handle of handles) handle.sync();
    applyColumns();
    fitCards();
  };

  const sizeHandle = (key: SizeKey, name: string, axis: 'x' | 'y', sign: 1 | -1): HTMLElement => {
    const handle = createHandle(
      {
        name,
        axis,
        sign,
        value: () => layout[key],
        range: () => layout.ranges[key],
        set: (value) => {
          prefs = { ...prefs, [key]: value };
          apply();
        },
        reset: () => {
          delete prefs[key];
          commit();
          apply();
        },
      },
      commit,
    );
    handle.el.classList.add(`resize-${key}`);
    handles.push(handle);
    return handle.el;
  };

  function columnHandle(at: number): { el: HTMLElement; sync: () => void } {
    const widthLeft = (): number => columns.slice(0, at + 1).reduce((sum, w) => sum + w, 0);
    const handle = createHandle(
      {
        name: `Opponent column ${at + 1} width`,
        axis: 'x',
        sign: 1,
        // The position of the boundary, measured from the first column's left edge.
        value: widthLeft,
        range: () => {
          const before = widthLeft() - (columns[at] ?? 0);
          const low = moveBoundary(columns, at, -Infinity)[at] ?? 0;
          const high = moveBoundary(columns, at, Infinity)[at] ?? 0;
          return { min: before + low, max: before + high };
        },
        set: (value) => {
          const next = moveBoundary(columns, at, value - widthLeft());
          prefs = { ...prefs, cols: { ...prefs.cols, [String(next.length)]: next } };
          applyColumns();
          fitCards();
        },
        reset: () => {
          delete prefs.cols?.[String(columns.length)];
          if (prefs.cols && Object.keys(prefs.cols).length === 0) delete prefs.cols;
          commit();
          apply();
        },
      },
      commit,
    );
    handle.el.classList.add('resize-column');
    main.append(handle.el);
    return handle;
  }

  root.classList.add('pt-layout');
  root.append(sizeHandle('side', 'Side panel width', 'x', -1));
  main.append(sizeHandle('opp', 'Opponents height', 'y', 1));

  const unsubscribe = [
    onPref(LAYOUT_PREF, () => {
      prefs = loadPrefs();
      apply();
    }),
    onPref(CARD_SIZE_PREF, () => apply()),
    // Folding the rail changes every width; the browser lays out again before the next frame.
    onPref(RAIL_PREF, () => requestAnimationFrame(() => apply())),
  ];
  // Fires for window resizes and for the rail folding away.
  const observer = new ResizeObserver(() => apply());
  observer.observe(root);
  observer.observe(main);
  observer.observe(own);
  apply();

  return {
    update: () => apply(),
    destroy: () => {
      observer.disconnect();
      for (const stop of unsubscribe) stop();
    },
  };
}

registerTableFeature(createLayout);

registerSettingsSection({
  id: 'layout',
  title: 'Layout',
  group: 'board',
  order: 30,
  render(body) {
    const folded = h('input', { type: 'checkbox', checked: railPrefs().collapsed });
    folded.addEventListener('change', () => setPref(RAIL_PREF, { ...railPrefs(), collapsed: folded.checked }));
    body.append(
      h('label.check', null, folded, 'Fold the side panel away (the turn bar floats in the bottom right corner)'),
      h('p.muted', null, 'Drag the border of the right panel, the border under the opponents, or the borders between opponents to resize them, or focus a border and use the arrow keys. Double-click a border to reset it.'),
      h('div', null, h('button.btn.small', { type: 'button', onclick: () => savePrefs({}) }, 'Reset layout')),
    );
  },
});
