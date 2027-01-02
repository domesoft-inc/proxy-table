// The card workshop: a set's cards on the left, the chosen card drawn in the middle, its fields and
// XML on the right. Every change goes into the workshop's own copy (workshop/store.ts); the synced
// cards are only read.
import type { Disk } from '../../desktop/disk.js';
import { READ_WORDS } from '../deckEditor/rulesRead.js';
import { addFromAnvil, matchHeld, readAnvil, readPasted, type AnvilCard, type AnvilExport } from '../../workshop/anvil.js';
import { engineReader, type Reading } from '../../workshop/reading.js';
import { zipText } from '../../workshop/zip.js';
import { anvilDialog } from './anvilDialog.js';
import { groupOf, importGroups, putInGroup, moveCards, noGroups, removeGroup, renameCard, renameGroup, addGroup, isAnvil, markAnvil, type Groups } from '../../workshop/groups.js';
import { dropTarget, groupHead } from './groupList.js';
import { bareName, spaceCount, withSpaces } from '../../workshop/spaces.js';
import { applyChange } from '../../workshop/change.js';
import { clashes, summarize, type Clash, type Summary } from '../../workshop/clashes.js';
import { cardList, changed, deleteCard, editCard, undoCard, type Entry, type SetDoc } from '../../workshop/doc.js';
import { linkFaces, otherFaces, unlinkFaces, withFaces } from '../../workshop/faces.js';
import { readFields, type CardFields } from '../../workshop/fields.js';
import { joinHalves, splitHalves, type Half } from '../../workshop/halves.js';
import { finishRenames, relinkSets, relinkXml } from '../../workshop/links.js';
import { renameOwnText } from '../../workshop/mentions.js';
import { cardBlocks, checkBlock, misread, replaceBlock, setCode } from '../../workshop/setFile.js';
import type { Opened, Workshop } from '../../workshop/store.js';
import { askConfirm, closeConfirm } from '../confirm.js';
import { settled as settle } from './settle.js';
import { h, setText } from '../dom.js';
import { filterEntries } from './model.js';
import { pictureFinder } from './pictures.js';
import { costPips, frameOf, livePreview, manaBox, pip } from './parts.js';
import './workshop.css';

/** How long after the last key a field is saved without waiting to be left. */
const TYPING_PAUSE = 500;
const RARITIES = ['common', 'uncommon', 'rare', 'mythic'];
const INSERTS = ['T', 'W', 'U', 'B', 'R', 'G', 'C', '1', '2', 'X'];
const MARKS: Record<Entry['state'], string> = { same: '', changed: 'edited', new: 'new', deleted: 'deleted' };
type Filter = 'all' | 'changed' | 'warnings' | 'byhand';
type Key = Exclude<keyof CardFields, 'token' | 'side'>;
/** The layouts Cockatrice writes; a file's own stays in the list too. */
const LAYOUTS: Record<string, string> = {
  normal: 'Normal', split: 'Split (two halves)', adventure: 'Adventure or omen', aftermath: 'Aftermath', flip: 'Flip',
  transform: 'Transform (two faces)', modal_dfc: 'Modal double-faced', meld: 'Meld', leveler: 'Leveler', saga: 'Saga',
  class: 'Class', case: 'Case', mutate: 'Mutate', prototype: 'Prototype',
};
const TWO_HALVES = ['split', 'adventure', 'aftermath', 'flip'];
const COLORS = ['W', 'U', 'B', 'R', 'G'];

export interface WorkshopDeps {
  workshop: Workshop;
  library: Disk;
  /** Shows the player the files to upload; resolves with words to show beside that, or ''. */
  showUploads(): Promise<string>;
  /** Copies the set files as they are now; resolves with words saying where. */
  copyCurrent(): Promise<string | null>;
}

const describe = (error: unknown): string => (error instanceof Error ? error.message : String(error));
const stem = (file: string): string => file.replace(/\.xml$/i, '');
const NO_CLASH: Clash = { number: [], name: [] };

/** Returns a way to close it, its last change saved first; false if the player chose to stay. */
export function openWorkshop({ workshop, library, showUploads, copyCurrent }: WorkshopDeps): () => Promise<boolean> {
  let doc: SetDoc | null = null;
  let entries: Entry[] = [];
  /** Whether cards that did not come from Card Anvil are listed too: once they have been copied out. */
  let showAll = false;
  /** The cards of the file now and as it was, for the list. */
  let now: Summary[] = [];
  let was: Summary[] = [];
  let found: Clash[] = [];
  /** The set's groups, which are folded, the cards picked to be moved together, and those in hand. */
  let groups: Groups = noGroups();
  const folded = new Set<string>();
  const selected = new Set<number>();
  let dragged: string[] = [];
  /** How the engine reads each card of the file; undefined until it has been worked out. */
  let readings: (Reading | null | undefined)[] = [];
  let readOne: (block: string) => Reading | null = () => null;
  let readRound = 0;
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
  /** Whether the card in the middle is showing its other face. */
  let flipped = false;
  /** Fields typed in and not yet saved. */
  let timers: number[] = [];
  let unsaved = false;
  let lastSave: Promise<void> = Promise.resolve();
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
  const words = h('button.ws-btn.ghost', { type: 'button', title: 'Look up what a keyword means, your own keywords too' }, 'Keywords');
  const close = h('button.ws-btn.ghost', { type: 'button' }, 'Close');
  const search = h('input.ws-input', { type: 'search', placeholder: 'Search cards   ( / )', 'aria-label': 'Search cards' });
  const chips = h('div.ws-chips', { role: 'group', 'aria-label': 'Which cards' });
  const list = h('div.ws-list');
  const count = h('p.ws-hint.ws-count');
  const keepMine = h('button.ws-btn', { type: 'button' }, 'Keep mine');
  const takeNew = h('button.ws-btn', { type: 'button' }, 'Take the new one');
  const newGroup = h('button.ws-chip', { type: 'button' }, '+ New group');
  const foldAll = h('button.ws-chip', { type: 'button', hidden: true });
  const newName = h('input.ws-input', { type: 'text', placeholder: 'Name the group, then press Enter', 'aria-label': 'New group name', hidden: true });
  const bulkSaid = h('span.ws-hint');
  const bulkPick = h('select.ws-input', { 'aria-label': 'Move the selected cards' });
  const bulk = h('div.ws-bulk', { hidden: true }, bulkSaid, bulkPick);
  const conflict = h('div.ws-conflict', { hidden: true }, h('span', null, 'The shared copy of this set changed since you started editing.'), keepMine, takeNew);
  /** What is wrong with the files of the set on screen. */
  const trouble = h('div.ws-conflict', { role: 'alert', hidden: true });
  const stage = h('section.ws-stage', { 'aria-label': 'The card' });
  const editor = h('section.ws-editor', { 'aria-label': 'Edit the card' });
  const layer = h(
    'div.ws',
    null,
    h('header.ws-head', null, h('div.ws-title', null, h('span.ws-logo', { 'aria-hidden': 'true' }), h('h2', null, 'Card workshop')), tabs, h('span.ws-grow'), saved, words, upload, close),
    conflict,
    trouble,
    h('div.ws-body', null, h('aside.ws-side', null, search, chips, h('div.ws-chips', null, newGroup, foldAll), newName, bulk, list, count), stage, editor),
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

  /** The cards from Card Anvil with their other faces, and whichever card is being worked on. */
  const listed = (kept: Entry | undefined): Entry[] => {
    const all = cardList(doc!);
    if (showAll) return all;
    const anvil = (name: string): boolean => isAnvil(groups, name);
    const here = withFaces(doc!.xml, anvil);
    // A deleted card is only in the old file.
    const there = withFaces(doc!.base, anvil);
    return all.filter((e) => (e.index === null ? there.has(e.origin!) : here.has(e.index)) || (kept !== undefined && sameCard(e, kept)));
  };
  /** A new card has only its place to go by. */
  const sameCard = (a: Entry, b: Entry): boolean => a.origin === b.origin && (a.origin !== null || a.index === b.index);

  /** Lists the cards anew. The chosen and picked cards stay so, wherever they are listed now. */
  const measure = (): void => {
    if (!doc) {
      entries = [];
      now = was = [];
      found = [];
      return;
    }
    const kept = entries[chosen];
    // Adding or removing a card moves the new ones after it, so their picks cannot be followed.
    const moved = now.length !== cardBlocks(doc.xml).length;
    const picked = [...selected].flatMap((i) => entries[i] ?? []).filter((e) => e.origin !== null || !moved);
    entries = listed(kept);
    if (kept) {
      const at = entries.findIndex((e) => sameCard(e, kept));
      chosen = at >= 0 ? at : Math.min(chosen, entries.length - 1);
    }
    selected.clear();
    entries.forEach((e, i) => {
      if (picked.some((p) => sameCard(e, p))) selected.add(i);
    });
    // The tabs and the upload count go by this once the set is off the screen.
    const set = sets.find((s) => s.file === doc!.file);
    if (set) set.changed = changed(doc);
    now = summarize(doc.xml);
    was = summarize(doc.base);
    found = clashes(now, others(), stem(file));
    elsewhere.set(file, now);
    readSoon();
  };

  /** Reads the cards a few at a time, so that a large set does not hold up the screen. */
  const readSoon = (): void => {
    const round = ++readRound;
    readOne = engineReader(doc!.xml);
    const blocks = cardBlocks(doc!.xml);
    readings = blocks.map(() => undefined);
    const step = (from: number): void => {
      if (round !== readRound || !layer.isConnected) return;
      const until = Math.min(blocks.length, from + 25);
      for (let i = from; i < until; i++) readings[i] = readOne(blocks[i]!.xml);
      drawChips();
      drawList();
      if (until < blocks.length) window.setTimeout(() => step(until), 0);
    };
    window.setTimeout(() => step(0), 0);
  };
  const byHand = (entry: Entry): boolean => {
    const reading = entry.index === null ? null : readings[entry.index];
    return !!reading && reading.group !== 'auto';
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
    const totals: Record<Filter, number> = { all: entries.length, changed: entries.filter((e) => e.state !== 'same').length, warnings: entries.filter(warned).length, byhand: entries.filter(byHand).length };
    const names: Record<Filter, string> = { all: 'All', changed: 'Changed', warnings: 'Warnings', byhand: 'Needs your hands' };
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

  // --- groups ---
  const saveGroups = (next: Groups): void => {
    if (next === groups) return;
    groups = next;
    workshop.saveGroups(file, next).catch(failed('The groups could not be saved.'));
  };
  /** Cards into a group, or out of any with ''. */
  const move = (names: readonly string[], group: string): void => {
    saveGroups(moveCards(groups, names, group));
    selected.clear();
    drawList();
    drawGroupPick();
  };

  const matchingEntries = (): Entry[] => {
    const matching = filterEntries(entries, search.value, filter === 'changed');
    return filter === 'warnings' ? matching.filter(warned) : filter === 'byhand' ? matching.filter(byHand) : matching;
  };
  /** The matching cards under their headings; one heading of null while there are no groups. */
  const sections = (): { name: string | null; cards: Entry[] }[] => {
    const matching = matchingEntries();
    if (groups.names.length === 0) return [{ name: null, cards: matching }];
    const all = [...groups.names, ''].map((name) => ({ name, cards: matching.filter((e) => groupOf(groups, e.name) === name) }));
    // An empty group stays in view to be dragged into, but not while looking for something.
    const looking = search.value !== '' || filter !== 'all';
    return all.filter((s) => s.cards.length > 0 || (!looking && s.name !== ''));
  };
  /** In the order they are on screen, folded ones left out. */
  const shownEntries = (): Entry[] => sections().flatMap((s) => (s.name !== null && folded.has(s.name) ? [] : s.cards));

  const rows: HTMLButtonElement[] = [];
  const clickRow = (at: number, event: MouseEvent): void => {
    if (event.ctrlKey || event.metaKey) {
      if (!selected.delete(at)) selected.add(at);
      return drawList();
    }
    if (event.shiftKey) {
      const shown = shownEntries().map((e) => entries.indexOf(e));
      const [from, to] = [shown.indexOf(chosen), shown.indexOf(at)].sort((x, y) => x - y);
      if (from! >= 0) for (const i of shown.slice(from!, to! + 1)) selected.add(i);
      return drawList();
    }
    if (selected.size > 0) {
      selected.clear();
      drawList();
    }
    choose(at);
  };
  /** Rows are reused, so that a click which also ends an edit is not lost when the list redraws. */
  const rowFor = (entry: Entry): HTMLButtonElement => {
    const at = entries.indexOf(entry);
    let row = rows[at];
    if (!row) {
      const made = h('button.ws-row', { type: 'button', draggable: true });
      made.addEventListener('click', (event) => clickRow(at, event));
      made.addEventListener('dragstart', (event) => {
        const picked = selected.has(at) ? [...selected] : [at];
        dragged = picked.flatMap((i) => (entries[i] ? [entries[i]!.name] : []));
        event.dataTransfer?.setData('text/plain', dragged.join('\n'));
      });
      made.addEventListener('dragend', () => (dragged = []));
      // Dropping on a card is dropping into its group.
      dropTarget(made, () => {
        if (dragged.length > 0 && groups.names.length > 0 && entries[at]) move(dragged, groupOf(groups, entries[at]!.name));
      });
      rows[at] = row = made;
    }
    const summary = summaryOf(entry);
      const clash = clashOf(entry);
            row.className = `ws-row ${entry.state} frame-${frameOf(summary.colors, summary.typeLine)}${at === chosen ? ' chosen' : ''}${selected.has(at) ? ' picked' : ''}`;
      // Only what differs is rebuilt: a whole set is a few hundred rows.
      const reading = entry.index === null ? null : readings[entry.index]?.group ?? null;
      const drawn = JSON.stringify([summary, entry.state, clash, reading]);
      if (row.dataset.drawn === drawn) return row;
      row.dataset.drawn = drawn;
      const name = h('span.ws-row-name');
      name.append(document.createTextNode(entry.name || 'Unnamed'));
      const type = h('span.ws-row-type');
      // Size and colour are what tell tokens of one kind apart, and they have no cost to show colour.
      type.append(document.createTextNode([summary.stats, summary.typeLine].filter(Boolean).join(' · ')));
      row.replaceChildren(
        h('span.ws-row-main', null, name, type),
        h(
          'span.ws-row-side',
          null,
          h('span.ws-row-cost', { title: summary.manaCost === '' && summary.colors !== '' ? 'Color' : '' }, ...(summary.manaCost === '' ? [...summary.colors].map(pip) : costPips(summary.manaCost))),
          h(
            'span.ws-row-marks',
            null,
            clash.name.length > 0 ? h('span.ws-tag.warn', { title: 'Another card has this name' }, 'name') : null,
            clash.number.length > 0 ? h('span.ws-tag.warn', { title: 'Another card has this number' }, 'number') : null,
            reading && reading !== 'auto' ? h(`span.ws-tag.${reading}`, { title: `The game: ${READ_WORDS[reading]}` }, reading === 'hand' ? 'by hand' : 'partly') : null,
            entry.state === 'same' ? null : h(`span.ws-tag.${entry.state}`, null, MARKS[entry.state]),
          ),
        ),
      );
    return row;
  };

  /** Headings are kept while they say the same, for the reason rows are. */
  const heads = new Map<string, { says: string; element: HTMLElement }>();
  const drawList = (): void => {
    const nodes: HTMLElement[] = [];
    for (const section of sections()) {
      const name = section.name;
      if (name !== null) {
        const real = name !== '';
        const says = `${section.cards.length} ${folded.has(name)}`;
        let head = heads.get(name);
        if (head?.says !== says) heads.set(name, (head = { says, element: groupHead(real ? name : 'Ungrouped', section.cards.length, folded.has(name), {
          toggle: () => {
            if (!folded.delete(name)) folded.add(name);
            drawList();
          },
          drop: () => {
            if (dragged.length > 0) move(dragged, name);
          },
          ...(real ? {
            rename: (to: string) => {
              saveGroups(renameGroup(groups, name, to));
              drawList();
              drawGroupPick();
            },
            remove: () => askConfirm(`Remove the group ${name}? Its cards stay in the set.`, 'Remove', () => {
              saveGroups(removeGroup(groups, name));
              drawList();
              drawGroupPick();
            }),
          } : {}),
        }) }));
        nodes.push(head.element);
      }
      if (name === null || !folded.has(name)) nodes.push(...section.cards.map(rowFor));
    }
    // Only what moved is moved, so that what the pointer is on stays put.
    nodes.forEach((node, i) => {
      if (list.children[i] !== node) list.insertBefore(node, list.children[i] ?? null);
    });
    while (list.children.length > nodes.length) list.lastElementChild!.remove();

    const headed = sections().flatMap((s) => (s.name === null ? [] : [s.name]));
    foldAll.hidden = headed.length === 0;
    setText(foldAll, headed.every((n) => folded.has(n)) ? 'Expand all' : 'Collapse all');

    bulk.hidden = selected.size === 0;
    setText(bulkSaid, `${selected.size} selected`);
    fillGroups(bulkPick, null);
    const matching = matchingEntries().length;
    setText(count, entries.length === 0 ? '' : matching === 0 ? 'No cards match.' : `${matching} of ${entries.length} cards`);
  };

  /** The choices of a group menu; `now` null for one that only moves. */
  const fillGroups = (select: HTMLSelectElement, now: string | null): void => {
    const option = (value: string, words: string): HTMLOptionElement => {
      const o = document.createElement('option');
      o.value = value;
      o.textContent = words;
      return o;
    };
    select.replaceChildren(
      ...(now === null ? [option('\x01', 'Move to…')] : []),
      option('', 'Ungrouped'),
      ...groups.names.map((n) => option(n, n)),
    );
    select.value = now ?? '\x01';
  };
  /** The group menu under the chosen card. */
  const drawGroupPick = (): void => {
    const entry = entries[chosen];
    const select = stage.querySelector<HTMLSelectElement>('.ws-group-pick');
    if (entry && select) fillGroups(select, groupOf(groups, entry.name));
  };

  const redrawAll = (): void => {
    drawHead();
    drawChips();
    drawList();
  };

  // --- saving ---
  const save = (next: SetDoc): void => {
    // A Card Anvil card that is renamed stays one.
    const before = doc ? cardBlocks(doc.xml) : [];
    const after = cardBlocks(next.xml);
    if (before.length === after.length) saveGroups(markAnvil(groups, after.flatMap((c, i) => (c.name !== before[i]!.name && isAnvil(groups, before[i]!.name) ? [c.name] : []))));
    doc = next;
    measure();
    redrawAll();
    saved.className = 'ws-saved busy';
    setText(saved, 'Saving…');
    unsaved = true;
    const mine = (lastSave = workshop.save(next));
    mine.then(
      () => {
        // A newer save has its own say.
        if (mine !== lastSave) return;
        unsaved = false;
        saved.className = 'ws-saved ok';
        setText(saved, 'All changes saved');
      },
      (error: unknown) => {
        if (mine !== lastSave) return;
        saved.className = 'ws-saved bad';
        setText(saved, 'Not saved');
        failed('Not saved.')(error);
      },
    );
  };

  const settled = (go: () => void): void => settle({
    unsaved: () => unsaved && !!doc,
    last: () => lastSave,
    retry: () => (lastSave = workshop.save(doc!)),
    saved: () => void (unsaved = false),
    ask: (goOn) => askConfirm('Your last change could not be saved. Go on and lose it?', 'Go on', goOn),
  }, go);

  /**
   * After a card's name changed: its own text says the new one, and the cards that link to it or
   * name it follow. The others are left alone when another card has the old name (they may mean
   * that one) or the new one (the two could never be told apart again).
   */
  const followRename = (at: number, from: string): void => {
    const to = now[at]?.name;
    if (!doc || to === undefined || to === from) return;
    saveGroups(renameCard(groups, from, to, now.some((c, i) => i !== at && c.name.toLowerCase() === from.toLowerCase())));
    drawList();
    const mine = cardBlocks(doc.xml)[at]!.xml;
    const renamed = renameOwnText(mine, from, to);
    let xml = renamed === mine ? doc.xml : replaceBlock(doc.xml, at, renamed);
    const all = [...now.filter((_, i) => i !== at), ...others().flatMap((o) => o.cards)];
    const taken = (name: string): boolean => all.some((c) => c.name.trim().toLowerCase() === name.trim().toLowerCase());
    const alone = !taken(from) && !taken(to);
    const here = alone ? relinkXml(xml, from, to, all.map((c) => c.name)) : { xml, cards: [] };
    xml = here.xml;
    const announce = (cards: string[]): void => {
      const said = [...(renamed === mine ? [] : ['its own rules text']), ...(cards.length > 0 ? [`links and mentions on ${cards.join(', ')}`] : [])];
      if (said.length > 0) say(`Renamed to "${to}": updated ${said.join(' and ')}.`);
    };
    if (xml !== doc.xml) save({ ...doc, xml });
    announce(here.cards);
    if (!alone) return;
    const files = sets.filter((s) => s.editable && s.file !== file).map((s) => s.file);
    linking = linking.then(async () => {
      const there = await relinkSets(workshop, files, from, to, file);
      if (there.length === 0) return;
      announce([...here.cards, ...there]);
      sets = await workshop.sets();
      await readElsewhere();
      measure();
      redrawAll();
    }).catch(failed('Other sets could not be updated.'));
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
  const pictures = pictureFinder(library);

  const section = (title: string, ...children: (HTMLElement | null)[]): HTMLElement => h('div.ws-panel', null, h('h3', null, title), ...children);
  const labelled = (label: string, control: HTMLElement, className = ''): HTMLElement => h(`label.ws-field${className}`, null, h('span.ws-label', null, label), control);

  const drawDetail = (): void => {
    timers.forEach(clearTimeout);
    timers = [];
    const entry = entries[chosen];
    if (!doc || !entry) {
      stage.replaceChildren(h('div.ws-empty', null, h('div.ws-empty-card', { 'aria-hidden': 'true' }), h('p', null, entries.length > 0 ? 'Choose a card to start.' : showAll ? 'No cards here yet.' : 'No Card Anvil cards here yet.'), h('p.ws-hint', null, entries.length > 0 || showAll ? '↑ ↓ move through the list · / searches' : 'Import from Card Anvil to add some. Copy current XMLs shows the others too.')));
      editor.replaceChildren();
      return;
    }
    const block = blockOf(entry);
    const gone = entry.index === null;
    const fields = readFields(block, code());

    // The card itself, drawn from the fields, or its picture.
    const face = h('div.ws-face-holder');
    const swap = h('div.ws-swap', { hidden: true });
    const two = TWO_HALVES.includes(fields.layout) || fields.name.includes(' // ');
    /** Where the card's picture is; null when it has none. Read once it is asked for. */
    let picture: string | null = null;
    let pictureRead: 'no' | 'asked' | 'yes' = 'no';
    const readPicture = (path: string): void => {
      pictureRead = 'asked';
      library.read(path).then(
        ({ bytes }) => {
          if (!face.isConnected) return;
          URL.revokeObjectURL(pictureUrl);
          pictureUrl = URL.createObjectURL(new Blob([bytes as BlobPart]));
          pictureRead = 'yes';
          drawFace();
        },
        () => {
          if (!face.isConnected) return;
          picture = null;
          drawFace();
        },
      );
    };
    const otherNames = entry.index === null ? [] : otherFaces(doc.xml, entry.index);
    const otherAt = now.findIndex((c, i) => i !== entry.index && otherNames.some((n) => n.trim() === c.name.trim()));
    const drawFace = (): void => {
      const current = entries[chosen]!;
      swap.hidden = picture === null && otherAt < 0;
      const back = flipped && otherAt >= 0;
      if (!back && pictureShown && picture !== null && pictureRead === 'no') readPicture(picture);
      if (!back && pictureShown && picture !== null && pictureRead === 'yes') face.replaceChildren(h('img.ws-photo', { src: pictureUrl, alt: current.name }));
      else if (back) face.replaceChildren(livePreview(readFields(cardBlocks(doc!.xml)[otherAt]!.xml, code()), now[otherAt]!.colors));
      else face.replaceChildren(livePreview(readFields(blockOf(current), code()), summaryOf(current).colors));
      const turn = h(`button.ws-chip${back ? '.current' : ''}`, { type: 'button', ariaPressed: String(back) }, 'Other face');
      turn.addEventListener('click', () => {
        flipped = !flipped;
        drawFace();
      });
      swap.replaceChildren(
        ...(otherAt < 0 ? [] : [turn]),
        ...(picture !== null ? (['Live card', 'Picture'] as const) : []).map((label) => {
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

    const reads = h('div.ws-reads');
    const drawReads = (): void => {
      const reading = readOne(blockOf(entries[chosen]!));
      if (!reading) return void reads.replaceChildren(h('p.ws-hint', null, 'The game cannot read this card.'));
      const line = (words: string, tag: 'p' | `p.${string}`): HTMLElement => {
        const el = h(tag);
        el.append(document.createTextNode(words));
        return el;
      };
      reads.replaceChildren(
        h(`span.ws-verdict.${reading.group}`, null, READ_WORDS[reading.group]),
        ...reading.report.abilities.map((a) => h(`div.ws-read.${a.conf}`, null, line(a.text, 'p.ws-read-text'), line(a.reads ?? 'Left to the players.', 'p.ws-hint'))),
        ...(reading.report.abilities.length === 0 ? [h('p.ws-hint', null, 'No rules text to read.')] : []),
        ...[...reading.report.notes, ...reading.report.warnings].map((n) => line(n, 'p.ws-hint')),
      );
    };
    const refresh = (): void => {
      drawReads();
      xml.value = blockOf(entries[chosen]!).replaceAll('\r\n', '\n');
      shownXml = xml.value;
      undo.disabled = entries[chosen]!.state === 'same';
      const latest = readFields(blockOf(entries[chosen]!), code());
      drawColors(latest);
      setText(loyaltyLabel, /\bbattle\b/i.test(latest.typeLine) ? 'Defense' : 'Loyalty');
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
      if (key === 'name') {
        followRename(current.index!, current.name);
        showText();
      }
      refresh();
      return null;
    };

    /** The rules text boxes, which a rename may have rewritten. */
    const textBoxes: { input: HTMLInputElement | HTMLTextAreaElement; half: 0 | 1 | undefined }[] = [];
    const showText = (): void => {
      const latest = readFields(blockOf(entries[chosen]!), code());
      for (const { input, half } of textBoxes) if (input !== document.activeElement) input.value = valueOf(latest, 'text', half);
    };
    const controls: (HTMLInputElement | HTMLTextAreaElement | HTMLButtonElement | HTMLSelectElement)[] = [remove];
    /** A field's value, or that of one half of it. */
    const valueOf = (from: CardFields, key: Key, half?: 0 | 1): string => (half === undefined ? from[key] : splitHalves(from)[half][key as keyof Half]);
    const commit = (key: Key, value: string, half?: 0 | 1): string | null => {
      if (half === undefined) return change(key, value);
      if (key === 'name' && half === 0 && value.trim() === '') return 'A card needs a name.';
      const halves = splitHalves(readFields(blockOf(entries[chosen]!), code()));
      const part = key as keyof Half;
      halves[half][part] = value;
      return change(part, joinHalves(part, halves[0][part], halves[1][part]));
    };
    const text = (key: Key, label: string, area = false, className = '', half?: 0 | 1): { row: HTMLElement; input: HTMLInputElement | HTMLTextAreaElement } => {
      const input = area ? h('textarea.ws-input', { rows: key === 'text' ? 6 : 3, readOnly: gone }) : h('input.ws-input', { type: 'text', readOnly: gone });
      input.value = valueOf(fields, key, half);
      let timer = 0;
      input.addEventListener('input', () => {
        clearTimeout(timer);
        // A name is saved only when finished: links follow it, and half a name may be another card's.
        if (key === 'name') return;
        // Saved while still typing too, in case the app is closed.
        timer = window.setTimeout(() => commit(key, input.value, half), TYPING_PAUSE);
        timers.push(timer);
      });
      input.addEventListener('change', () => {
        clearTimeout(timer);
        const reason = commit(key, input.value, half);
        complain(reason);
        if (reason !== null) input.value = valueOf(readFields(blockOf(entries[chosen]!), code()), key, half);
      });
      controls.push(input);
      if (key === 'text') textBoxes.push({ input, half });
      return { row: labelled(label, input, `.ws-${key}${className}`), input };
    };

    /** A token's name with a number beside it: the spaces at its end. */
    const nameRow = (): HTMLElement => {
      const name = text('name', 'Name');
      if (!fields.token) return name.row;
      const count = h('input.ws-input.ws-spaces', { type: 'number', min: '0', max: '30', readOnly: gone });
      count.value = String(spaceCount(fields.name));
      name.input.value = bareName(fields.name);
      // Both boxes write the whole name, so neither loses what the other holds.
      const write = (): void => {
        complain(change('name', name.input.value.trim() === '' ? '' : withSpaces(name.input.value, Number(count.value), spaceCount(readFields(blockOf(entries[chosen]!), code()).name))));
        const now = readFields(blockOf(entries[chosen]!), code()).name;
        name.input.value = bareName(now);
        count.value = String(spaceCount(now));
      };
      name.input.addEventListener('change', (e) => {
        e.stopImmediatePropagation();
        write();
      }, { capture: true });
      count.addEventListener('change', write);
      controls.push(count);
      return h('div.ws-name-row', null, name.row, labelled('Spaces at end', count, '.ws-spaces-field'));
    };

    const mana = (half?: 0 | 1): HTMLElement => {
      const box = manaBox(valueOf(fields, 'manaCost', half), gone, (cost) => complain(commit('manaCost', cost, half)));
      controls.push(...box.controls);
      return box.element;
    };

    const inserts = (rules: HTMLInputElement | HTMLTextAreaElement, half?: 0 | 1): HTMLElement => h(
      'div.ws-inserts',
      null,
      h('span.ws-hint', null, 'Insert'),
      ...INSERTS.map((symbol) => {
        const b = h('button.ws-mana-key', { type: 'button', disabled: gone, title: `Insert {${symbol}}`, 'aria-label': `Insert {${symbol}}` }, pip(symbol));
        // Keeps the cursor in the text box.
        b.addEventListener('mousedown', (e) => e.preventDefault());
        b.addEventListener('click', () => {
          const box = rules;
          box.setRangeText(`{${symbol}}`, box.selectionStart ?? box.value.length, box.selectionEnd ?? box.value.length, 'end');
          box.focus();
          complain(commit('text', box.value, half));
        });
        controls.push(b);
        return b;
      }),
    );

    const colorRow = h('div.ws-segments', { role: 'group', 'aria-label': 'Color' });
    const identityRow = h('div.ws-segments', { role: 'group', 'aria-label': 'Color identity' });
    const drawColors = (now: { colors: string; identity: string }): void => {
      pick(colorRow, 'colors', now.colors, 'Color', 'Colorless');
      pick(identityRow, 'identity', now.identity, 'Color identity', 'None');
    };
    const pick = (row: HTMLElement, field: 'colors' | 'identity', colors: string, words: string, none: string): void => {
      row.replaceChildren(
        ...COLORS.map((c) => {
          const on = colors.includes(c);
          const b = h(`button.ws-mana-key.ws-color${on ? '.current' : ''}`, { type: 'button', disabled: gone, ariaPressed: String(on), title: `${words} ${c}`, 'aria-label': `${words} ${c}` }, pip(c));
          b.addEventListener('click', () => complain(change(field, COLORS.filter((x) => (x === c ? !on : colors.includes(x))).join(''))));
          return b;
        }),
        h('span.ws-hint', null, colors === '' ? none : ''),
      );
    };
    drawColors(fields);

    /** Draws the whole card again, where a change alters which boxes there are. */
    const reshape = (): void => {
      const at = editor.scrollTop;
      measure();
      redrawAll();
      drawDetail();
      editor.scrollTop = at;
    };
    const layout = h('select.ws-input', { 'aria-label': 'Layout', disabled: gone }, ...Object.entries({ ...LAYOUTS, [fields.layout]: LAYOUTS[fields.layout] ?? fields.layout }).map(([value, label]) => h('option', { value }, label)));
    layout.value = fields.layout;
    layout.addEventListener('change', () => {
      const reason = change('layout', layout.value);
      if (reason !== null) return complain(reason);
      reshape();
    });
    if (!gone) controls.push(layout);

    const faces = h('div.ws-faces');
    if (!gone && otherNames.length > 0) {
      const unlink = h('button.ws-btn', { type: 'button' }, 'Unlink faces');
      unlink.addEventListener('click', () => askConfirm(`Make ${entry.name} and ${otherNames.join(', ')} separate one-sided cards?`, 'Unlink', () => {
        save({ ...doc!, xml: unlinkFaces(doc!.xml, entries[chosen]!.index!, code()) });
        reshape();
      }));
      const go = h('button.ws-btn', { type: 'button', disabled: otherAt < 0 }, 'Edit the other face');
      go.addEventListener('click', () => {
        const at = entries.findIndex((e) => e.index === otherAt);
        if (at < 0) return;
        filter = 'all';
        search.value = '';
        drawChips();
        choose(at);
      });
      const said = h('p.ws-hint');
      said.append(document.createTextNode(`This is the ${fields.side} face. The other is ${otherNames.join(', ')}${otherAt < 0 ? ', which is not in this set' : ''}.`));
      faces.append(said, h('div.ws-actions', null, go, unlink));
      controls.push(go, unlink);
    } else if (!gone) {
      const free = now.map((c, i) => ({ c, i })).filter(({ i }) => i !== entry.index && otherFaces(doc!.xml, i).length === 0);
      const pick = h('select.ws-input', { 'aria-label': 'Card to use as the back face' }, h('option', { value: '' }, 'Choose the card for the back face…'), ...free.map(({ c, i }) => h('option', { value: String(i) }, c.name)));
      const link = h('button.ws-btn', { type: 'button' }, 'Link as back face');
      link.addEventListener('click', () => {
        if (pick.value === '') return complain('Choose the card for the back face first.');
        save({ ...doc!, xml: linkFaces(doc!.xml, entries[chosen]!.index!, Number(pick.value), code()) });
        reshape();
      });
      faces.append(pick, h('div.ws-actions', null, link));
      controls.push(pick, link);
    }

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
    token.addEventListener('change', () => {
      // A card that is no token loses the spaces with the box that sets them.
      const name = readFields(blockOf(entries[chosen]!), code()).name;
      if (!token.checked && spaceCount(name) > 0) complain(change('name', bareName(name)));
      complain(change('token', token.checked));
      drawDetail();
    });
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
      [...controls, ...editor.querySelectorAll<HTMLButtonElement>('.ws-mana-picked, .ws-segment, .ws-color')].forEach((c) => (c.disabled = locked || (gone && c === remove)));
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

    const isBattle = /\bbattle\b/i.test(fields.typeLine);
    const loyalty = text('loyalty', isBattle ? 'Defense' : 'Loyalty');
    const loyaltyLabel = loyalty.row.querySelector<HTMLElement>('.ws-label')!;
    const colorPanel = section('Color', colorRow, h('span.ws-hint', null, 'Follows the mana cost until you change it here. Tokens and back faces have no cost, so set theirs here.'),
      h('span.ws-label', null, 'Color identity'), identityRow, h('span.ws-hint', null, 'Which commander decks may hold the card. Follows the color and the rules text.'));
    const oneHalf = (half: 0 | 1): HTMLElement => {
      const rules = text('text', 'Rules text', true, '', half);
      return section(half === 0 ? 'First half' : 'Second half', text('name', 'Name', false, '', half).row, mana(half), text('typeLine', 'Type', false, '', half).row, rules.row, inserts(rules.input, half));
    };
    let body: HTMLElement[];
    if (two) body = [oneHalf(0), oneHalf(1), section('Flavor', text('flavorText', 'Flavor text', true).row)];
    else {
      const name = nameRow();
      const cost = mana();
      const type = text('typeLine', 'Type').row;
      const rules = text('text', 'Rules text', true);
      body = [section('Name and cost', name, cost), section('Type and text', type, rules.row, inserts(rules.input), text('flavorText', 'Flavor text', true).row)];
    }

    const groupPick = h('select.ws-input.ws-group-pick', { 'aria-label': 'Group' });
    groupPick.addEventListener('change', () => move([entries[chosen]!.name], groupPick.value));
    stage.replaceChildren(swap, face, h('div.ws-actions', null, undo, remove), h('label.ws-field.ws-group-field', null, h('span.ws-label', null, 'Group'), groupPick));
    drawGroupPick();
    editor.classList.remove('locked');
    editor.replaceChildren(
      gone ? h('div.ws-warning', null, h('p', null, 'You deleted this card. Undo brings it back.')) : warning,
      problem,
      section('Layout and faces', layout, faces),
      ...body,
      section('How the game reads it', reads),
      colorPanel,
      section('Stats', h('div.ws-grid', null, text('power', 'Power').row, text('toughness', 'Toughness').row, loyalty.row)),
      section('Printing', rarity, h('div.ws-grid', null, text('number', 'Number').row, h('label.ws-switch', null, token, h('span', null, 'This is a token')))),
      raw,
    );
    drawFace();
    drawWarning();
    drawReads();
    void pictures.find(entry.name, stem(file)).then(
      (path) => {
        if (!face.isConnected) return;
        picture = path;
        drawFace();
      },
      () => undefined,
    );
  };
  let rawOpen = false;

  // --- moving about ---
  /** Goes on with `go`, asking first when XML was typed and not applied. */
  const leaving = (go: () => void, stay?: () => void): void => {
    const xml = editor.querySelector<HTMLTextAreaElement>('.ws-xml');
    if (!xml || xml.value === shownXml) return go();
    askConfirm('Discard the XML you typed and did not apply?', 'Discard', go, stay);
  };
  const choose = (at: number): void => {
    if (at === chosen) return;
    leaving(() => {
      chosen = at;
      flipped = false;
      say('');
      drawList();
      drawDetail();
      editor.scrollTop = 0;
      list.querySelector('.ws-row.chosen')?.scrollIntoView({ block: 'nearest' });
    });
  };

  const show = ({ doc: next, incoming, damaged }: Opened): void => {
    doc = next;
    // Another file: no card of the last one is being worked on.
    chosen = -1;
    selected.clear();
    measure();
    const first = shownEntries()[0];
    chosen = first ? entries.indexOf(first) : -1;
    conflict.hidden = incoming !== 'conflict';
    const wrong = [misread(next.xml), damaged ? 'The record the app keeps beside this set was damaged. Your edited cards are all here, but one you renamed may be listed as new, and its old name as deleted. Undo on a card you deleted brings back the shared version.' : null].filter((line) => line !== null);
    trouble.hidden = wrong.length === 0;
    setText(trouble, wrong.join(' '));
    workshop.shown(next.file);
    say(incoming === 'arrived' ? 'Your upload of this set has arrived.' : '');
    saved.className = 'ws-saved';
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
    trouble.hidden = true;
    pictures.forget();
    measure();
    redrawAll();
    drawDetail();
    selected.clear();
    folded.clear();
    heads.clear();
    groups = noGroups();
    linking = linking.then(() => finishRenames(workshop)).catch(failed('Other sets could not be updated.'));
    linking.then(() => Promise.all([workshop.open(wanted), workshop.groups(wanted).catch(noGroups)])).then(
      ([opened, kept]) => {
        if (file !== wanted) return;
        groups = kept;
        show(opened);
      },
      failed('This set could not be opened.'),
    );
  };
  const pickSet = (wanted: string): void => {
    if (wanted === file) return;
    leaving(() => settled(() => openSet(wanted)));
  };

  // --- Card Anvil ---
  const anvilFile = h('input', { type: 'file', accept: '.zip', hidden: true });
  const anvil = h('button.ws-btn', { type: 'button' }, 'Import from Card Anvil');
  anvil.addEventListener('click', () => anvilFile.click());
  const addCards = (cards: AnvilCard[], from: AnvilExport, pasted = false, into?: string): void => {
    if (!doc) return;
    const next = addFromAnvil(doc, cards, code(), from.cards);
    // Card Anvil's groups come along, for every card of the export that is now in the set.
    // By the set's own names: a token may go by another there.
    const held = matchHeld(next, from.cards, code());
    const blocks = cardBlocks(next.xml);
    const names = new Map(from.groups.map((g) => [g.id, g.name]));
    // Ticked cards go to the group chosen for them, if one was; the rest keep Card Anvil's.
    const chosenFor = (c: AnvilCard): boolean => into !== undefined && cards.includes(c);
    const theirs = importGroups(groups, from.cards.flatMap((c, i) => (held[i]! < 0 || chosenFor(c) ? [] : [{ name: blocks[held[i]!]!.name, group: names.get(c.group) ?? '' }])));
    const brought = from.cards.flatMap((c, i) => (held[i]! >= 0 && cards.includes(c) ? [blocks[held[i]!]!.name] : []));
    saveGroups(markAnvil(into === undefined ? theirs : putInGroup(theirs, brought, into), brought));
    selected.clear();
    const added = cardBlocks(next.xml).length - cardBlocks(doc.xml).length;
    filter = next.xml === doc.xml ? 'all' : 'changed';
    search.value = '';
    // Asked before saving, which makes `next` the open one.
    const unchanged = next === doc;
    if (!unchanged) save(next);
    else {
      measure();
      redrawAll();
    }
    // A pasted card is the one to look at; after a whole export, the first in the list.
    const first = (pasted ? matchHeld(next, cards, code())[0] : undefined) ?? -1;
    const top = shownEntries()[0];
    chosen = first >= 0 ? entries.findIndex((e) => e.index === first) : top ? entries.indexOf(top) : -1;
    drawList();
    drawDetail();
    if (!pasted) say(`${added} cards added to ${stem(file)}, ${into === undefined ? 'in their Card Anvil groups' : `with the ticked cards in the group ${into}`}. Pictures are not brought in yet.`);
    else {
      // No window came up to say what would happen, so this says what did.
      const names = cards.map((c) => c.fields.name).join(', ');
      const done = unchanged ? `already in ${stem(file)}, unchanged` : added === 0 ? `replaced in ${stem(file)}` : `added to ${stem(file)}`;
      say(`${names}: ${done}.${cards.some((c) => c.check) ? ' Check the text.' : ''}`);
    }
  };
  anvilFile.addEventListener('change', () => {
    const picked = anvilFile.files?.[0];
    anvilFile.value = '';
    if (!picked) return;
    if (!doc) return say('Choose a set first.');
    say('Reading the Card Anvil export…');
    zipText(picked, 'manifest.json').then((manifest) => {
      const found = readAnvil(manifest);
      say('');
      leaving(() => {
        const into = file;
        const dialog = anvilDialog({
          found,
          set: stem(into),
          has: matchHeld(doc!, found.cards, code()).map((at) => at >= 0),
          groups: groups.names,
          add: (cards, group) => {
            if (file !== into) throw new Error(`${stem(into)} is no longer the set on screen.`);
            addCards(cards, found, false, group);
          },
          closed: () => {
            release();
            anvil.focus();
          },
        });
        const release = putOver(dialog);
        dialog.querySelector('select')?.focus();
      });
    }).catch(failed('The export could not be read.'));
  });
  const paste = h('button.ws-btn', { type: 'button', title: 'Or press Ctrl+V' }, 'Paste a card');
  const putText = (text: string): void => {
    if (text.trim() === '') throw new Error('The clipboard holds no text. Copy a card in Card Anvil first.');
    const cards = readPasted(text);
    leaving(() => {
      try {
        addCards(cards, { groups: [], cards }, true);
      } catch (error) {
        notPasted(error);
      }
    });
  };
  const notPasted = (error: unknown): void => say(`Nothing was pasted. ${(error as Error).message}`);
  // Straight from the clipboard. Only the desktop app and localhost have the workshop, and both may read
  // it; anywhere else this says so.
  const pasteCards = async (): Promise<void> => {
    if (!navigator.clipboard?.readText) throw new Error('The clipboard cannot be read here.');
    const text = await navigator.clipboard.readText().catch(() => {
      throw new Error('The clipboard could not be read. Press Ctrl+V instead.');
    });
    putText(text);
  };
  paste.addEventListener('click', () => {
    if (!doc) return say('Choose a set first.');
    pasteCards().catch(notPasted);
  });
  const copy = h('button.ws-btn', { type: 'button', title: 'Copy the set files as they are now to a folder you choose, to edit by hand' }, 'Copy current XMLs');
  copy.addEventListener('click', () => {
    // One copy at a time, so that a double press does not make two folders.
    copy.disabled = true;
    void copyCurrent().then((words) => {
      // Cancelled.
      if (words === null) return;
      // Copied out, so they are listed here too until the workshop is closed.
      showAll = true;
      measure();
      redrawAll();
      // The card on screen is left as it is: XML may have been typed while the copy ran.
      if (chosen < 0) {
        chosen = shownEntries()[0] ? entries.indexOf(shownEntries()[0]!) : -1;
        drawList();
        drawDetail();
      }
      say(words);
    }, failed('Not copied.')).finally(() => (copy.disabled = false));
  });
  upload.before(anvil, anvilFile, paste, copy);
  // Ctrl+V does the same, and no browser asks about it first, as Firefox does for the button.
  const onPaste = (e: ClipboardEvent): void => {
    if (!layer.isConnected) return void document.removeEventListener('paste', onPaste);
    // Pasting into a box is that box's business.
    if (!doc || layer.querySelector('.ws-import') || (e.target instanceof HTMLElement && e.target.matches('input, textarea, select'))) return;
    e.preventDefault();
    try {
      putText(e.clipboardData?.getData('text/plain') ?? '');
    } catch (error) {
      notPasted(error);
    }
  };
  document.addEventListener('paste', onPaste);

  foldAll.addEventListener('click', () => {
    const headed = sections().flatMap((s) => (s.name === null ? [] : [s.name]));
    const open = headed.every((n) => folded.has(n));
    for (const n of headed) if (open) folded.delete(n); else folded.add(n);
    drawList();
  });
  newGroup.addEventListener('click', () => {
    newName.hidden = false;
    newName.focus();
  });
  const makeGroup = (): void => {
    const name = newName.value.trim();
    newName.value = '';
    newName.hidden = true;
    if (name === '' || !doc) return;
    // Cards picked at the time go straight into it.
    const picked = [...selected].flatMap((i) => (entries[i] ? [entries[i]!.name] : []));
    saveGroups(addGroup(groups, name));
    const made = groups.names.find((n) => n.toLowerCase() === name.toLowerCase())!;
    if (picked.length > 0) move(picked, made);
    else {
      drawList();
      drawGroupPick();
    }
  };
  newName.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') makeGroup();
    else if (e.key === 'Escape') {
      newName.value = '';
      newName.hidden = true;
    }
  });
  newName.addEventListener('blur', makeGroup);
  bulkPick.addEventListener('change', () => move([...selected].flatMap((i) => (entries[i] ? [entries[i]!.name] : [])), bulkPick.value));

  search.addEventListener('input', drawList);
  keepMine.addEventListener('click', () => leaving(() => void workshop.keep(doc!).then((next) => show({ doc: next, incoming: 'none' }), failed('Not saved.'))));
  takeNew.addEventListener('click', () => {
    // This question covers typed XML too.
    askConfirm('Your changes to this set that are not uploaded will be lost. Take the new one?', 'Take the new one', () => {
      workshop.discard(doc!.file).then((next) => show({ doc: next, incoming: 'none' }), failed('The new one could not be taken.'));
    });
  });
  upload.addEventListener('click', () => void linking.then(showUploads).then(say, (error: unknown) => say(describe(error))));
  words.addEventListener('click', () => {
    words.disabled = true;
    const look = async (): Promise<void> => {
      // An early click waits for the sets to be listed: the list is made once and does not grow.
      await setsRead;
      await linking;
      const { keywordDialog, keywordList } = await import('./keywordDialog.js');
      // The set on screen as it is now, the others as they were last saved.
      const unread: string[] = [];
      const files = await Promise.all(sets.filter((s) => s.editable).map(async (s) => {
        const xml = doc?.file === s.file ? doc.xml : await workshop.open(s.file).then((o) => o.doc.xml, () => null);
        if (xml === null) unread.push(stem(s.file));
        return xml === null ? [] : [{ set: stem(s.file), xml }];
      }));
      if (!layer.isConnected || layer.querySelector('.ws-import')) return;
      const dialog = keywordDialog({
        list: keywordList(files.flat()),
        unread,
        closed: () => {
          release();
          words.focus();
        },
      });
      const release = putOver(dialog);
      dialog.querySelector('input')?.focus();
    };
    look().catch(failed('The keywords could not be listed.')).finally(() => (words.disabled = false));
  });
  const onKey = (e: KeyboardEvent): void => {
    if (!layer.isConnected) return void document.removeEventListener('keydown', onKey);
    if (layer.querySelector('.ws-import')) return;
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
    leaving(() => settled(shut));
  });
  const shut = (): void => {
    closeConfirm();
    timers.forEach(clearTimeout);
    URL.revokeObjectURL(pictureUrl);
    document.removeEventListener('keydown', onKey);
    document.removeEventListener('paste', onPaste);
    layer.remove();
  };

  /** Puts a dialog over the workshop, and what is behind it out of the keyboard's reach. Answers with the way back. */
  function putOver(dialog: HTMLElement): () => void {
    // The lobby is outside the workshop and must not be reached either.
    const behind = [...layer.children, ...[...document.body.children].filter((el) => el !== layer)].filter((el) => !(el as HTMLElement).inert) as HTMLElement[];
    behind.forEach((el) => (el.inert = true));
    layer.append(dialog);
    return () => behind.forEach((el) => (el.inert = false));
  }

  drawDetail();
  const setsRead = workshop.sets().then(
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

  return async () => {
    (document.activeElement as HTMLElement | null)?.blur();
    // XML typed and not applied is asked about here as it is everywhere else.
    if (!(await new Promise<boolean>((answer) => leaving(() => answer(true), () => answer(false))))) return false;
    timers.forEach(clearTimeout);
    await lastSave.catch(() => {});
    shut();
    return true;
  };
}
