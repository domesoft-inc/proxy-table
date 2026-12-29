// The card workshop: a set's cards on the left, the chosen card drawn in the middle, its fields and
// XML on the right. Every change goes into the workshop's own copy (workshop/store.ts); the synced
// cards are only read.
import { customImageCandidates } from '@proxytable/shared';
import type { Disk } from '../../desktop/disk.js';
import { applyChange } from '../../workshop/change.js';
import { clashes, summarize, type Clash, type Summary } from '../../workshop/clashes.js';
import { cardList, changed, deleteCard, editCard, undoCard, type Entry, type SetDoc } from '../../workshop/doc.js';
import { readFields, type CardFields } from '../../workshop/fields.js';
import { relinkSets, relinkXml } from '../../workshop/links.js';
import { cardBlocks, checkBlock, setCode } from '../../workshop/setFile.js';
import type { Incoming, Workshop } from '../../workshop/store.js';
import { askConfirm, closeConfirm } from '../confirm.js';
import { h, setText } from '../dom.js';
import { filterEntries } from './model.js';
import { costPips, frameOf, livePreview, manaBox, pip } from './parts.js';
import './workshop.css';

/** How long after the last key a field is saved without waiting to be left. */
const TYPING_PAUSE = 500;
const RARITIES = ['common', 'uncommon', 'rare', 'mythic'];
const INSERTS = ['T', 'W', 'U', 'B', 'R', 'G', 'C', '1', '2', 'X'];
const MARKS: Record<Entry['state'], string> = { same: '', changed: 'edited', new: 'new', deleted: 'deleted' };
type Filter = 'all' | 'changed' | 'warnings';
type Key = Exclude<keyof CardFields, 'token'>;

export interface WorkshopDeps {
  workshop: Workshop;
  library: Disk;
  /** Shows the player the files to upload; resolves with words to show beside that, or ''. */
  showUploads(): Promise<string>;
}

const describe = (error: unknown): string => (error instanceof Error ? error.message : String(error));
const stem = (file: string): string => file.replace(/\.xml$/i, '');
const NO_CLASH: Clash = { number: [], name: [] };

export function openWorkshop({ workshop, library, showUploads }: WorkshopDeps): void {
  let doc: SetDoc | null = null;
  let entries: Entry[] = [];
  /** The cards of the file now and as it was, for the list. */
  let now: Summary[] = [];
  let was: Summary[] = [];
  let found: Clash[] = [];
  /** The chosen card's place in `entries`. */
  let chosen = -1;
  let filter: Filter = 'all';
  let file = '';
  let sets: { file: string; changed: boolean; editable: boolean }[] = [];
  /** The cards of the sets not on screen, for names that clash across sets. */
  const elsewhere = new Map<string, Summary[]>();
  let pictureUrl = '';
  let pictureShown = false;
  /** The XML box as it was last filled, to know whether the player typed in it. */
  let shownXml = '';
  /** Fields typed in and not yet saved. */
  let timers: number[] = [];
  let unsaved = false;
  /** Links being rewritten in other sets; opening a set waits for it. */
  let linking: Promise<unknown> = Promise.resolve();

  // --- the frame of the screen ---
  const toast = h('p.ws-toast', { role: 'status', hidden: true });
  let toastTimer = 0;
  const say = (text: string): void => {
    clearTimeout(toastTimer);
    setText(toast, text);
    toast.hidden = text === '';
    // Long enough to read a sentence or two; a click puts it away sooner.
    if (text !== '') toastTimer = window.setTimeout(() => (toast.hidden = true), 9000);
  };
  toast.addEventListener('click', () => say(''));
  const failed = (what: string) => (error: unknown): void => say(`${what} ${describe(error)}`);

  const tabs = h('nav.ws-tabs', { 'aria-label': 'Sets' });
  const saved = h('span.ws-saved');
  const badge = h('span.ws-badge', { hidden: true });
  const upload = h('button.ws-btn.primary', { type: 'button' }, 'Files to upload', badge);
  const close = h('button.ws-btn.ghost', { type: 'button' }, 'Close');
  const search = h('input.ws-input', { type: 'search', placeholder: 'Search cards   ( / )', 'aria-label': 'Search cards' });
  const chips = h('div.ws-chips', { role: 'group', 'aria-label': 'Which cards' });
  const list = h('div.ws-list');
  const count = h('p.ws-hint.ws-count');
  const keepMine = h('button.ws-btn', { type: 'button' }, 'Keep mine');
  const takeNew = h('button.ws-btn', { type: 'button' }, 'Take the new one');
  const conflict = h('div.ws-conflict', { hidden: true }, h('span', null, 'The shared copy of this set changed since you started editing.'), keepMine, takeNew);
  const stage = h('section.ws-stage', { 'aria-label': 'The card' });
  const editor = h('section.ws-editor', { 'aria-label': 'Edit the card' });
  const layer = h(
    'div.ws',
    null,
    h('header.ws-head', null, h('div.ws-title', null, h('span.ws-logo', { 'aria-hidden': 'true' }), h('h2', null, 'Card workshop')), tabs, h('span.ws-grow'), saved, upload, close),
    conflict,
    h('div.ws-body', null, h('aside.ws-side', null, search, chips, list, count), stage, editor),
    toast,
  );
  document.body.append(layer);

  // --- what is known about the set ---
  const code = (): string => (doc ? setCode(doc.xml) ?? stem(doc.file) : '');
  const blockOf = (entry: Entry): string =>
    !doc ? '' : entry.index !== null ? cardBlocks(doc.xml)[entry.index]!.xml : cardBlocks(doc.base)[entry.origin!]!.xml;
  const summaryOf = (entry: Entry): Summary => (entry.index !== null ? now[entry.index]! : was[entry.origin!]!);
  const clashOf = (entry: Entry): Clash => (entry.index === null ? NO_CLASH : found[entry.index] ?? NO_CLASH);
  const warned = (entry: Entry): boolean => clashOf(entry).name.length > 0 || clashOf(entry).number.length > 0;
  const others = (): { set: string; cards: Summary[] }[] => [...elsewhere].filter(([f]) => f !== file).map(([f, cards]) => ({ set: stem(f), cards }));

  const measure = (): void => {
    if (!doc) {
      entries = [];
      now = was = [];
      found = [];
      return;
    }
    entries = cardList(doc);
    now = summarize(doc.xml);
    was = summarize(doc.base);
    found = clashes(now, others(), stem(file));
    elsewhere.set(file, now);
  };

  // --- header and list ---
  const drawHead = (): void => {
    const changedSets = new Set(sets.filter((s) => s.changed && s.file !== file).map((s) => s.file));
    if (doc && changed(doc)) changedSets.add(file);
    tabs.replaceChildren(
      ...sets.map((s) => {
        const tab = h(`button.ws-tab${s.file === file ? '.current' : ''}${changedSets.has(s.file) ? '.changed' : ''}`, { type: 'button', disabled: !s.editable, title: !s.editable ? 'This file cannot be edited' : changedSets.has(s.file) ? 'Has changes to upload' : '' }, stem(s.file));
        tab.addEventListener('click', () => pickSet(s.file));
        return tab;
      }),
    );
    badge.hidden = changedSets.size === 0;
    setText(badge, String(changedSets.size));
  };

  const drawChips = (): void => {
    const totals: Record<Filter, number> = { all: entries.length, changed: entries.filter((e) => e.state !== 'same').length, warnings: entries.filter(warned).length };
    const names: Record<Filter, string> = { all: 'All', changed: 'Changed', warnings: 'Warnings' };
    chips.replaceChildren(
      ...(Object.keys(names) as Filter[]).map((f) => {
        const chip = h(`button.ws-chip${f === filter ? '.current' : ''}${f === 'warnings' && totals[f] > 0 ? '.warn' : ''}`, { type: 'button', ariaPressed: String(f === filter) }, `${names[f]} ${totals[f]}`);
        chip.addEventListener('click', () => {
          filter = f;
          drawChips();
          drawList();
        });
        return chip;
      }),
    );
  };

  const shownEntries = (): Entry[] => {
    const matching = filterEntries(entries, search.value, filter === 'changed');
    return filter === 'warnings' ? matching.filter(warned) : matching;
  };

  /** Rows are reused, so that a click which also ends an edit is not lost when the list redraws. */
  const drawList = (): void => {
    const shown = shownEntries();
    while (list.children.length > shown.length) list.lastElementChild!.remove();
    shown.forEach((entry, i) => {
      let row = list.children[i] as HTMLButtonElement | undefined;
      if (!row) {
        row = h('button.ws-row', { type: 'button' });
        row.addEventListener('click', (event) => choose(Number((event.currentTarget as HTMLElement).dataset.at)));
        list.append(row);
      }
      const at = entries.indexOf(entry);
      const summary = summaryOf(entry);
      const clash = clashOf(entry);
      row.dataset.at = String(at);
      row.className = `ws-row ${entry.state} frame-${frameOf(summary.colors, summary.typeLine)}${at === chosen ? ' chosen' : ''}`;
      // Only what differs is rebuilt: a whole set is a few hundred rows.
      const drawn = JSON.stringify([summary, entry.state, clash]);
      if (row.dataset.drawn === drawn) return;
      row.dataset.drawn = drawn;
      const name = h('span.ws-row-name');
      name.append(document.createTextNode(entry.name || 'Unnamed'));
      const type = h('span.ws-row-type');
      type.append(document.createTextNode(summary.typeLine));
      row.replaceChildren(
        h('span.ws-row-main', null, name, type),
        h(
          'span.ws-row-side',
          null,
          h('span.ws-row-cost', null, ...costPips(summary.manaCost)),
          h(
            'span.ws-row-marks',
            null,
            clash.name.length > 0 ? h('span.ws-tag.warn', { title: 'Another card has this name' }, 'name') : null,
            clash.number.length > 0 ? h('span.ws-tag.warn', { title: 'Another card has this number' }, 'number') : null,
            entry.state === 'same' ? null : h(`span.ws-tag.${entry.state}`, null, MARKS[entry.state]),
          ),
        ),
      );
    });
    setText(count, entries.length === 0 ? '' : shown.length === 0 ? 'No cards match.' : `${shown.length} of ${entries.length} cards`);
  };

  const redrawAll = (): void => {
    drawHead();
    drawChips();
    drawList();
  };

  // --- saving ---
  const save = (next: SetDoc): void => {
    doc = next;
    measure();
    redrawAll();
    saved.className = 'ws-saved busy';
    setText(saved, 'Saving…');
    workshop.save(next).then(
      () => {
        unsaved = false;
        saved.className = 'ws-saved ok';
        setText(saved, 'All changes saved');
      },
      (error: unknown) => {
        unsaved = true;
        saved.className = 'ws-saved bad';
        setText(saved, 'Not saved');
        failed('Not saved.')(error);
      },
    );
  };

  /** Goes on once the last change is on disk, or the player says to go on without it. */
  const settled = (go: () => void): void => {
    if (!unsaved || !doc) return go();
    workshop.save(doc).then(
      () => {
        unsaved = false;
        go();
      },
      () => askConfirm('Your last change could not be saved. Go on and lose it?', 'Go on', () => {
        unsaved = false;
        go();
      }),
    );
  };

  /**
   * After a card's name changed: the cards that link to it follow. Not when another card has the old
   * name (the links may mean that one) or the new one (they could never be told apart again).
   */
  const followRename = (at: number, from: string): void => {
    const to = now[at]?.name;
    if (!doc || to === undefined || to === from) return;
    const all = [...now.filter((_, i) => i !== at), ...others().flatMap((o) => o.cards)];
    const taken = (name: string): boolean => all.some((c) => c.name.trim().toLowerCase() === name.trim().toLowerCase());
    if (taken(from) || taken(to)) return;
    const here = relinkXml(doc.xml, from, to);
    if (here.cards.length > 0) save({ ...doc, xml: here.xml });
    const files = sets.filter((s) => s.editable && s.file !== file).map((s) => s.file);
    const announce = (cards: string[]): void => {
      if (cards.length > 0) say(`Links updated to "${to}" on ${cards.join(', ')}.`);
    };
    announce(here.cards);
    linking = linking.then(async () => {
      const there = await relinkSets(workshop, files, from, to);
      if (there.length === 0) return;
      announce([...here.cards, ...there]);
      sets = await workshop.sets();
      await readElsewhere();
      measure();
      redrawAll();
    }).catch(failed('Links in other sets could not be updated.'));
  };

  const readElsewhere = async (): Promise<void> => {
    for (const s of sets) {
      if (!s.editable || s.file === file) continue;
      try {
        elsewhere.set(s.file, summarize((await workshop.open(s.file)).doc.xml));
      } catch {
        elsewhere.delete(s.file);
      }
    }
  };

  // --- the chosen card ---
  const drawPicture = async (name: string): Promise<boolean> => {
    for (const candidate of customImageCandidates(name, stem(file))) {
      const path = `pics/CUSTOM/${candidate}`;
      const at = path.lastIndexOf('/');
      if (!(await library.list(path.slice(0, at))).some((e) => e.name === path.slice(at + 1))) continue;
      const { bytes } = await library.read(path);
      URL.revokeObjectURL(pictureUrl);
      pictureUrl = URL.createObjectURL(new Blob([bytes as BlobPart]));
      return true;
    }
    return false;
  };

  const section = (title: string, ...children: (HTMLElement | null)[]): HTMLElement => h('div.ws-panel', null, h('h3', null, title), ...children);
  const labelled = (label: string, control: HTMLElement, className = ''): HTMLElement => h(`label.ws-field${className}`, null, h('span.ws-label', null, label), control);

  const drawDetail = (): void => {
    timers.forEach(clearTimeout);
    timers = [];
    const entry = entries[chosen];
    if (!doc || !entry) {
      stage.replaceChildren(h('div.ws-empty', null, h('div.ws-empty-card', { 'aria-hidden': 'true' }), h('p', null, entries.length === 0 ? 'No cards here yet.' : 'Choose a card to start.'), h('p.ws-hint', null, '↑ ↓ move through the list · / searches')));
      editor.replaceChildren();
      return;
    }
    const block = blockOf(entry);
    const gone = entry.index === null;
    const fields = readFields(block, code());

    // The card itself, drawn from the fields, or its picture.
    const face = h('div.ws-face-holder');
    const swap = h('div.ws-swap', { hidden: true });
    const drawFace = (): void => {
      const current = entries[chosen]!;
      if (pictureShown && pictureUrl !== '' && !swap.hidden) face.replaceChildren(h('img.ws-photo', { src: pictureUrl, alt: current.name }));
      else face.replaceChildren(livePreview(readFields(blockOf(current), code()), summaryOf(current).colors));
      swap.replaceChildren(
        ...(['Live card', 'Picture'] as const).map((label) => {
          const on = (label === 'Picture') === pictureShown;
          const b = h(`button.ws-chip${on ? '.current' : ''}`, { type: 'button', ariaPressed: String(on) }, label);
          b.addEventListener('click', () => {
            pictureShown = label === 'Picture';
            drawFace();
          });
          return b;
        }),
      );
    };

    const warning = h('div.ws-warning', { role: 'alert', hidden: true });
    const drawWarning = (): void => {
      const clash = clashOf(entries[chosen]!);
      const lines = [
        ...(clash.name.length > 0 ? [`Another card has this name, in ${clash.name.join(', ')}. The game treats one name as one card.`] : []),
        ...(clash.number.length > 0 ? [`This number is also used by ${clash.number.join(', ')}.`] : []),
      ];
      warning.hidden = lines.length === 0;
      warning.replaceChildren(...lines.map((line) => {
        const p = h('p');
        p.append(document.createTextNode(line));
        return p;
      }));
    };

    const problem = h('p.ws-problem', { hidden: true });
    const complain = (reason: string | null): void => {
      problem.hidden = reason === null;
      setText(problem, reason ?? '');
    };
    const redraw = (): void => {
      if (chosen >= entries.length) chosen = entries.length - 1;
      drawList();
      drawDetail();
    };
    // Both buttons keep their places, so that a second click never lands on the other one.
    const undo = h('button.ws-btn', { type: 'button', disabled: entry.state === 'same' }, 'Undo my changes');
    undo.addEventListener('click', () => {
      const current = entries[chosen]!;
      const run = (): void => {
        save(undoCard(doc!, current));
        if (current.index !== null && current.origin !== null) followRename(current.index, current.name);
        redraw();
      };
      if (current.state === 'deleted') run();
      else askConfirm(`Undo your changes to ${current.name}?`, 'Undo', run);
    });
    const remove = h('button.ws-btn.danger', { type: 'button', disabled: gone }, 'Delete card');
    remove.addEventListener('click', () => {
      save(deleteCard(doc!, entries[chosen]!.index!));
      redraw();
    });

    const xml = h('textarea.ws-input.ws-xml', { spellcheck: false, readOnly: gone, 'aria-label': 'Card XML' });
    xml.value = block.replaceAll('\r\n', '\n');
    shownXml = xml.value;

    const refresh = (): void => {
      xml.value = blockOf(entries[chosen]!).replaceAll('\r\n', '\n');
      shownXml = xml.value;
      undo.disabled = entries[chosen]!.state === 'same';
      drawFace();
      drawWarning();
    };
    /** Writes one change into the block; the other inputs are left alone, so tabbing between them works. */
    const change = <K extends keyof CardFields>(key: K, value: CardFields[K]): string | null => {
      const current = entries[chosen]!;
      const result = applyChange(doc!, current.index!, key, value, code());
      if (result.problem !== null || result.doc === doc) return result.problem;
      say('');
      save(result.doc);
      if (key === 'name') followRename(current.index!, current.name);
      refresh();
      return null;
    };

    const controls: (HTMLInputElement | HTMLTextAreaElement | HTMLButtonElement | HTMLSelectElement)[] = [remove];
    const text = (key: Key, label: string, area = false, className = ''): { row: HTMLElement; input: HTMLInputElement | HTMLTextAreaElement } => {
      const input = area ? h('textarea.ws-input', { rows: key === 'text' ? 6 : 3, readOnly: gone }) : h('input.ws-input', { type: 'text', readOnly: gone });
      input.value = fields[key];
      let timer = 0;
      input.addEventListener('input', () => {
        clearTimeout(timer);
        // A name is saved only when finished: links follow it, and half a name may be another card's.
        if (key === 'name') return;
        // Saved while still typing too, in case the app is closed.
        timer = window.setTimeout(() => change(key, input.value), TYPING_PAUSE);
        timers.push(timer);
      });
      input.addEventListener('change', () => {
        clearTimeout(timer);
        const reason = change(key, input.value);
        complain(reason);
        if (reason !== null) input.value = readFields(blockOf(entries[chosen]!), code())[key];
      });
      controls.push(input);
      return { row: labelled(label, input, `.ws-${key}${className}`), input };
    };

    const mana = manaBox(fields.manaCost, gone, (cost) => complain(change('manaCost', cost)));
    controls.push(...mana.controls);

    const rules = text('text', 'Rules text', true);
    const inserts = h(
      'div.ws-inserts',
      null,
      h('span.ws-hint', null, 'Insert'),
      ...INSERTS.map((symbol) => {
        const b = h('button.ws-mana-key', { type: 'button', disabled: gone, title: `Insert {${symbol}}`, 'aria-label': `Insert {${symbol}}` }, pip(symbol));
        // Keeps the cursor in the text box.
        b.addEventListener('mousedown', (e) => e.preventDefault());
        b.addEventListener('click', () => {
          const box = rules.input;
          box.setRangeText(`{${symbol}}`, box.selectionStart ?? box.value.length, box.selectionEnd ?? box.value.length, 'end');
          box.focus();
          complain(change('text', box.value));
        });
        controls.push(b);
        return b;
      }),
    );

    let rarityNow = fields.rarity;
    const rarity = h('div.ws-segments', { role: 'group', 'aria-label': 'Rarity' });
    const drawRarity = (): void => {
      const choices = rarityNow === '' || RARITIES.includes(rarityNow) ? RARITIES : [...RARITIES, rarityNow];
      rarity.replaceChildren(
        ...choices.map((value) => {
          const b = h(`button.ws-segment${value === rarityNow ? '.current' : ''}`, { type: 'button', disabled: gone, ariaPressed: String(value === rarityNow) }, h(`span.ws-gem.${value}`), value);
          b.addEventListener('click', () => {
            const reason = change('rarity', value);
            complain(reason);
            if (reason === null) rarityNow = value;
            drawRarity();
          });
          controls.push(b);
          return b;
        }),
      );
    };
    drawRarity();

    const token = h('input', { type: 'checkbox', checked: fields.token, disabled: gone });
    token.addEventListener('change', () => complain(change('token', token.checked)));
    if (!gone) controls.push(token);

    const apply = h('button.ws-btn.primary', { type: 'button', hidden: gone }, 'Apply');
    const discard = h('button.ws-btn', { type: 'button' }, 'Discard what I typed');
    const pending = h('div.ws-pending', { hidden: true }, h('span.ws-hint', null, 'Apply or discard the XML you typed before changing anything else.'), discard);
    /** While XML is typed and not applied, nothing else may rewrite the box. */
    const lock = (): void => {
      const locked = xml.value !== shownXml;
      pending.hidden = !locked;
      editor.classList.toggle('locked', locked);
      // Buttons drawn again since the list was made are found where they are.
      [...controls, ...editor.querySelectorAll<HTMLButtonElement>('.ws-mana-picked, .ws-segment')].forEach((c) => (c.disabled = locked || (gone && c === remove)));
      undo.disabled = locked || entries[chosen]!.state === 'same';
    };
    xml.addEventListener('input', lock);
    discard.addEventListener('click', () => {
      xml.value = shownXml;
      complain(null);
      lock();
    });
    const raw = h('details.ws-panel.ws-raw', { open: rawOpen }, h('summary', null, 'Card XML'), xml, pending, h('div.ws-actions', null, apply));
    raw.addEventListener('toggle', () => (rawOpen = raw.open));
    apply.addEventListener('click', () => {
      const reason = checkBlock(xml.value);
      complain(reason);
      if (reason !== null) return;
      const eol = doc!.xml.includes('\r\n') ? '\r\n' : '\n';
      const current = entries[chosen]!;
      try {
        save(editCard(doc!, current.index!, xml.value.trim().replace(/\r?\n/g, eol)));
      } catch (error) {
        return complain(describe(error));
      }
      followRename(current.index!, current.name);
      drawDetail();
    });

    stage.replaceChildren(swap, face, h('div.ws-actions', null, undo, remove));
    editor.classList.remove('locked');
    editor.replaceChildren(
      gone ? h('div.ws-warning', null, h('p', null, 'You deleted this card. Undo brings it back.')) : warning,
      problem,
      section('Name and cost', text('name', 'Name').row, mana.element),
      section('Type and text', text('typeLine', 'Type').row, rules.row, inserts, text('flavorText', 'Flavor text', true).row),
      section('Stats', h('div.ws-grid', null, text('power', 'Power').row, text('toughness', 'Toughness').row, text('loyalty', 'Loyalty').row)),
      section('Printing', rarity, h('div.ws-grid', null, text('number', 'Number').row, h('label.ws-switch', null, token, h('span', null, 'This is a token')))),
      raw,
    );
    drawFace();
    drawWarning();
    void drawPicture(entry.name).then(
      (has) => {
        if (!face.isConnected) return;
        swap.hidden = !has;
        drawFace();
      },
      () => undefined,
    );
  };
  let rawOpen = false;

  // --- moving about ---
  /** Goes on with `go`, asking first when XML was typed and not applied. */
  const leaving = (go: () => void): void => {
    const xml = editor.querySelector<HTMLTextAreaElement>('.ws-xml');
    if (!xml || xml.value === shownXml) return go();
    askConfirm('Discard the XML you typed and did not apply?', 'Discard', go);
  };
  const choose = (at: number): void => {
    if (at === chosen) return;
    leaving(() => {
      chosen = at;
      say('');
      drawList();
      drawDetail();
      editor.scrollTop = 0;
      list.querySelector('.ws-row.chosen')?.scrollIntoView({ block: 'nearest' });
    });
  };

  const show = (next: SetDoc, incoming: Incoming): void => {
    doc = next;
    measure();
    const first = shownEntries()[0];
    chosen = first ? entries.indexOf(first) : -1;
    conflict.hidden = incoming !== 'conflict';
    say(incoming === 'arrived' ? 'Your upload of this set has arrived.' : '');
    setText(saved, '');
    redrawAll();
    drawDetail();
    list.scrollTop = 0;
  };
  const openSet = (wanted: string): void => {
    file = wanted;
    doc = null;
    chosen = -1;
    conflict.hidden = true;
    measure();
    redrawAll();
    drawDetail();
    linking.then(() => workshop.open(wanted)).then(
      ({ doc: next, incoming }) => {
        if (file === wanted) show(next, incoming);
      },
      failed('This set could not be opened.'),
    );
  };
  const pickSet = (wanted: string): void => {
    if (wanted === file) return;
    leaving(() => settled(() => openSet(wanted)));
  };

  search.addEventListener('input', drawList);
  keepMine.addEventListener('click', () => leaving(() => void workshop.keep(doc!).then((next) => show(next, 'none'), failed('Not saved.'))));
  takeNew.addEventListener('click', () => {
    // This question covers typed XML too.
    askConfirm('Your changes to this set that are not uploaded will be lost. Take the new one?', 'Take the new one', () => {
      workshop.discard(doc!.file).then((next) => show(next, 'none'), failed('The new one could not be taken.'));
    });
  });
  upload.addEventListener('click', () => void linking.then(showUploads).then(say, (error: unknown) => say(describe(error))));
  const onKey = (e: KeyboardEvent): void => {
    if (!layer.isConnected) return void document.removeEventListener('keydown', onKey);
    const typing = e.target instanceof HTMLElement && (e.target.matches('textarea, select') || (e.target.matches('input') && e.target !== search));
    if (typing) return;
    if (e.key === '/' && e.target !== search) {
      e.preventDefault();
      search.focus();
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const shown = shownEntries();
      if (shown.length === 0) return;
      e.preventDefault();
      const here = shown.indexOf(entries[chosen]!);
      const next = shown[Math.max(0, Math.min(shown.length - 1, here + (e.key === 'ArrowDown' ? 1 : -1)))]!;
      choose(entries.indexOf(next));
    }
  };
  document.addEventListener('keydown', onKey);
  close.addEventListener('click', () => {
    // A field being typed in saves as it loses the focus.
    (document.activeElement as HTMLElement | null)?.blur();
    leaving(() => settled(() => {
      closeConfirm();
      timers.forEach(clearTimeout);
      URL.revokeObjectURL(pictureUrl);
      document.removeEventListener('keydown', onKey);
      layer.remove();
    }));
  });

  drawDetail();
  workshop.sets().then(
    async (all) => {
      sets = all;
      const first = sets.find((s) => s.editable)?.file;
      drawHead();
      if (first === undefined) return say('There are no set files that can be edited.');
      file = first;
      await readElsewhere();
      openSet(first);
    },
    failed('The sets could not be listed.'),
  );
}
