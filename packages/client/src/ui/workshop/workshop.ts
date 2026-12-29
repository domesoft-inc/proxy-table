// The card workshop: the sets on the left, the chosen card's fields and XML on the right. Every
// change goes into the workshop's own copy (workshop/store.ts); the synced cards are only read.
import { customImageCandidates } from '@proxytable/shared';
import type { Disk } from '../../desktop/disk.js';
import { applyChange } from '../../workshop/change.js';
import { cardList, deleteCard, editCard, undoCard, type Entry, type SetDoc } from '../../workshop/doc.js';
import { readFields, type CardFields } from '../../workshop/fields.js';
import { cardBlocks, checkBlock, setCode } from '../../workshop/setFile.js';
import type { Incoming, Workshop } from '../../workshop/store.js';
import { askConfirm, closeConfirm } from '../confirm.js';
import { h, setText } from '../dom.js';
import { filterEntries } from './model.js';

/** How long after the last key a field is saved without waiting to be left. */
const TYPING_PAUSE = 500;
import './workshop.css';

export interface WorkshopDeps {
  workshop: Workshop;
  library: Disk;
  /** Shows the player the files to upload; resolves with words to show beside that, or ''. */
  showUploads(): Promise<string>;
}

const describe = (error: unknown): string => (error instanceof Error ? error.message : String(error));
const MARKS: Record<Entry['state'], string> = { same: '', changed: 'edited', new: 'new', deleted: 'deleted' };
const FIELDS: [keyof Omit<CardFields, 'token'>, string, 'line' | 'area'][] = [
  ['name', 'Name', 'line'], ['manaCost', 'Mana cost', 'line'], ['typeLine', 'Type', 'line'], ['text', 'Rules text', 'area'],
  ['flavorText', 'Flavor text', 'area'], ['power', 'Power', 'line'], ['toughness', 'Toughness', 'line'], ['loyalty', 'Loyalty', 'line'],
  ['rarity', 'Rarity', 'line'], ['number', 'Number', 'line'],
];

export function openWorkshop({ workshop, library, showUploads }: WorkshopDeps): void {
  let doc: SetDoc | null = null;
  let entries: Entry[] = [];
  /** The chosen card's place in `entries`. */
  let chosen = -1;
  let pictureUrl = '';
  /** The XML box as it was last filled, to know whether the player typed in it. */
  let shownXml = '';
  /** Fields typed in and not yet saved. */
  let timers: number[] = [];
  let unsaved = false;

  const status = h('p.ws-status', { role: 'status' });
  const say = (text: string): void => setText(status, text);
  const failed = (what: string) => (error: unknown): void => say(`${what} ${describe(error)}`);

  const picker = h('select.ws-input', { 'aria-label': 'Set' });
  const search = h('input.ws-input', { type: 'search', placeholder: 'Search cards', 'aria-label': 'Search cards' });
  const onlyChanged = h('input', { type: 'checkbox' });
  const list = h('div.ws-list');
  const keepMine = h('button.ptl-btn', { type: 'button' }, 'Keep mine');
  const takeNew = h('button.ptl-btn', { type: 'button' }, 'Take the new one');
  const conflict = h('div.ws-conflict', { hidden: true }, h('span', null, 'The shared copy of this set changed since you started editing.'), keepMine, takeNew);
  const detail = h('div.ws-detail');
  const upload = h('button.ptl-btn.primary', { type: 'button' }, 'Files to upload');
  const close = h('button.ptl-btn', { type: 'button' }, 'Close');
  const layer = h(
    'div.ptl.ws',
    null,
    h('header.ws-head', null, h('h2', null, 'Card workshop'), picker, h('span.ptl-spacer'), upload, close),
    conflict,
    status,
    h('div.ws-body', null, h('aside.ws-side', null, search, h('label.ws-only', null, onlyChanged, ' Changed only'), list), detail),
  );
  document.body.append(layer);

  const code = (): string => (doc ? setCode(doc.xml) ?? doc.file.replace(/\.xml$/i, '') : '');
  const blockOf = (entry: Entry): string =>
    !doc ? '' : entry.index !== null ? cardBlocks(doc.xml)[entry.index]!.xml : cardBlocks(doc.base)[entry.origin!]!.xml;

  /** Buttons are reused, so that a click which also ends an edit is not lost when the list redraws. */
  const drawList = (): void => {
    const shown = filterEntries(entries, search.value, onlyChanged.checked);
    while (list.children.length > shown.length) list.lastElementChild!.remove();
    shown.forEach((entry, i) => {
      let row = list.children[i] as HTMLButtonElement | undefined;
      if (!row) {
        row = h('button.ws-row', { type: 'button' }, h('span'), h('span.ws-mark'));
        row.addEventListener('click', (event) => choose(Number((event.currentTarget as HTMLElement).dataset.at)));
        list.append(row);
      }
      const at = entries.indexOf(entry);
      row.dataset.at = String(at);
      row.className = `ws-row ${entry.state}${at === chosen ? ' chosen' : ''}`;
      setText(row.children[0] as HTMLElement, entry.name);
      setText(row.children[1] as HTMLElement, MARKS[entry.state]);
    });
  };

  const save = (next: SetDoc): void => {
    doc = next;
    entries = cardList(next);
    drawList();
    workshop.save(next).then(
      () => {
        unsaved = false;
        say('');
      },
      (error: unknown) => {
        unsaved = true;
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

  const drawPicture = async (box: HTMLElement, name: string): Promise<void> => {
    const set = doc!.file.replace(/\.xml$/i, '');
    for (const candidate of customImageCandidates(name, set)) {
      const path = `pics/CUSTOM/${candidate}`;
      const at = path.lastIndexOf('/');
      if (!(await library.list(path.slice(0, at))).some((e) => e.name === path.slice(at + 1))) continue;
      const { bytes } = await library.read(path);
      if (!box.isConnected) return;
      URL.revokeObjectURL(pictureUrl);
      pictureUrl = URL.createObjectURL(new Blob([bytes as BlobPart]));
      return box.replaceChildren(h('img', { src: pictureUrl, alt: name }));
    }
    if (box.isConnected) setText(box, 'No picture');
  };

  const drawDetail = (): void => {
    timers.forEach(clearTimeout);
    timers = [];
    const entry = entries[chosen];
    if (!doc || !entry) return detail.replaceChildren(h('p.ptl-hint', null, 'Choose a card.'));
    const block = blockOf(entry);
    const gone = entry.index === null;
    const picture = h('div.ws-picture');
    const xml = h('textarea.ws-input.ws-xml', { spellcheck: false, readOnly: gone, 'aria-label': 'Card XML' });
    xml.value = block.replaceAll('\r\n', '\n');
    shownXml = xml.value;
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
    const undo = h('button.ptl-btn', { type: 'button', disabled: entry.state === 'same' }, 'Undo my changes to this card');
    undo.addEventListener('click', () => {
      const now = entries[chosen]!;
      const run = (): void => {
        save(undoCard(doc!, now));
        redraw();
      };
      if (now.state === 'deleted') run();
      else askConfirm(`Undo your changes to ${now.name}?`, 'Undo', run);
    });
    const remove = h('button.ptl-btn', { type: 'button', disabled: gone }, 'Delete card');
    remove.addEventListener('click', () => {
      save(deleteCard(doc!, entries[chosen]!.index!));
      redraw();
    });

    const fields = readFields(block, code());
    /** Writes one change into the block; the other inputs are left alone, so tabbing between them works. */
    const change = <K extends keyof CardFields>(key: K, value: CardFields[K]): string | null => {
      const now = entries[chosen]!;
      const result = applyChange(doc!, now.index!, key, value, code());
      if (result.problem !== null || result.doc === doc) return result.problem;
      save(result.doc);
      xml.value = blockOf(entries[chosen]!).replaceAll('\r\n', '\n');
      shownXml = xml.value;
      undo.disabled = entries[chosen]!.state === 'same';
      return null;
    };
    const controls: (HTMLInputElement | HTMLTextAreaElement | HTMLButtonElement)[] = [remove];
    const inputs = FIELDS.map(([key, label, kind]) => {
      const input = kind === 'area' ? h('textarea.ws-input', { rows: 4, readOnly: gone }) : h('input.ws-input', { type: 'text', readOnly: gone });
      input.value = fields[key];
      let timer = 0;
      input.addEventListener('input', () => {
        clearTimeout(timer);
        // Saved while still typing too, in case the app is closed; a half-typed name is not complained about.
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
      return h(`label.ws-field.ws-${key}`, null, h('span.ptl-label', null, label), input);
    });
    const token = h('input', { type: 'checkbox', checked: fields.token, disabled: gone });
    token.addEventListener('change', () => complain(change('token', token.checked)));
    if (!gone) controls.push(token);

    const apply = h('button.ptl-btn', { type: 'button', hidden: gone }, 'Apply');
    const discard = h('button.ptl-btn', { type: 'button' }, 'Discard what I typed');
    const pending = h('div.ws-pending', { hidden: true }, h('span.ptl-hint', null, 'Apply or discard the XML you typed before changing anything else.'), discard);
    /** While XML is typed and not applied, nothing else may rewrite the box. */
    const lock = (): void => {
      const locked = xml.value !== shownXml;
      pending.hidden = !locked;
      controls.forEach((c) => (c.disabled = locked || (c === remove && gone)));
      undo.disabled = locked || entries[chosen]!.state === 'same';
    };
    xml.addEventListener('input', lock);
    discard.addEventListener('click', () => {
      xml.value = shownXml;
      complain(null);
      lock();
    });
    apply.addEventListener('click', () => {
      const reason = checkBlock(xml.value);
      complain(reason);
      if (reason !== null) return;
      const eol = doc!.xml.includes('\r\n') ? '\r\n' : '\n';
      try {
        save(editCard(doc!, entries[chosen]!.index!, xml.value.trim().replace(/\r?\n/g, eol)));
      } catch (error) {
        return complain(describe(error));
      }
      drawDetail();
    });

    detail.replaceChildren(
      h('div.ws-actions', null, undo, remove),
      h('div.ws-card', null, picture, h('div.ws-fields', null, ...inputs, h('label.ws-only', null, token, ' Token'))),
      h('h4', null, 'Card XML'),
      xml,
      problem,
      pending,
      apply,
    );
    void drawPicture(picture, entry.name).catch(() => setText(picture, 'No picture'));
  };

  /** Goes on with `go`, asking first when XML was typed and not applied. */
  const leaving = (go: () => void): void => {
    const xml = detail.querySelector<HTMLTextAreaElement>('.ws-xml');
    if (!xml || xml.value === shownXml) return go();
    askConfirm('Discard the XML you typed and did not apply?', 'Discard', go);
  };
  const choose = (at: number): void => {
    if (at === chosen) return;
    leaving(() => {
      chosen = at;
      drawList();
      drawDetail();
    });
  };

  const show = (next: SetDoc, incoming: Incoming): void => {
    doc = next;
    entries = cardList(next);
    chosen = -1;
    conflict.hidden = incoming !== 'conflict';
    say(incoming === 'arrived' ? 'Your upload of this set has arrived.' : '');
    drawList();
    drawDetail();
  };
  const openSet = (file: string): void => {
    doc = null;
    entries = [];
    chosen = -1;
    conflict.hidden = true;
    drawList();
    drawDetail();
    workshop.open(file).then(
      ({ doc: next, incoming }) => {
        if (picker.value === file) show(next, incoming);
      },
      failed('This set could not be opened.'),
    );
  };

  let file = '';
  picker.addEventListener('change', () => {
    const wanted = picker.value;
    // The picker shows the set being edited until the change is agreed to.
    picker.value = file;
    leaving(() => settled(() => {
      file = wanted;
      picker.value = wanted;
      openSet(wanted);
    }));
  });
  search.addEventListener('input', drawList);
  onlyChanged.addEventListener('change', drawList);
  keepMine.addEventListener('click', () => leaving(() => void workshop.keep(doc!).then((next) => show(next, 'none'), failed('Not saved.'))));
  takeNew.addEventListener('click', () => {
    // This question covers typed XML too.
    askConfirm('Your changes to this set that are not uploaded will be lost. Take the new one?', 'Take the new one', () => {
      workshop.discard(doc!.file).then((next) => show(next, 'none'), failed('The new one could not be taken.'));
    });
  });
  upload.addEventListener('click', () => void showUploads().then(say, (error: unknown) => say(describe(error))));
  close.addEventListener('click', () => {
    // A field being typed in saves as it loses the focus.
    (document.activeElement as HTMLElement | null)?.blur();
    leaving(() => settled(() => {
      closeConfirm();
      timers.forEach(clearTimeout);
      URL.revokeObjectURL(pictureUrl);
      layer.remove();
    }));
  });

  drawDetail();
  workshop.sets().then(
    (sets) => {
      picker.replaceChildren(...sets.map((s) => h('option', { value: s.file, disabled: !s.editable }, `${s.file.replace(/\.xml$/i, '')}${s.editable ? '' : ' (cannot be edited)'}`)));
      file = sets.find((s) => s.editable)?.file ?? '';
      if (file === '') return say('There are no set files that can be edited.');
      picker.value = file;
      openSet(file);
    },
    failed('The sets could not be listed.'),
  );
}
