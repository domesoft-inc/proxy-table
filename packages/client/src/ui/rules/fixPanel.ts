// The fix tool: one window for every correction the engine has (fixOps.ts). Anything the engine got
// wrong, or cannot do yet, is put right here; each fix is logged for everyone and can be undone.
import type { DungeonName, FixKind, HandMark, Target } from '@proxytable/rules';
import { h, setChildren, symbolEl } from '../dom.js';
import { escapeLayer } from '../escape.js';
import type { RulesController } from './controller.js';
import { buildFixOp, FIX_FORMS, FIX_KINDS, initialValue, KEYWORDS, STEP_LIST, ZONES, type FieldSpec } from './fixOps.js';
import { withTokenReader } from './tokenText.js';
import { objName, seatName, STEP_LABEL, type Names } from './words.js';

const MARKS: readonly HandMark[] = ['solved', 'monstrous', 'renowned', 'saddled', 'harnessed'];
/** The dungeons of the rules (packages/rules dungeons.ts), which this screen knows by name alone. */
const DUNGEONS: readonly DungeonName[] = ['Lost Mine of Phandelver', 'Dungeon of the Mad Mage', 'Tomb of Annihilation', 'Undercity'];

export interface FixPreset {
  kind: FixKind;
  values?: Record<string, unknown>;
}

let open: { close(): void } | null = null;
const layer = escapeLayer(closeFixPanel);

export function closeFixPanel(): void {
  open?.close();
}

export function isFixPanelOpen(): boolean {
  return open !== null;
}

/** Every object a fix can name: what the view shows, and the stack. */
function objectChoices(names: Names): { id: string; label: string }[] {
  const zone: Record<string, string> = { hand: 'hand', battlefield: 'battlefield', graveyard: 'graveyard', exile: 'exile', command: 'command zone', library: 'library' };
  const list = [...names.objects.values()].map((o) => ({ id: o.id, label: objName(names, o.id) + ' (' + (zone[o.zone] ?? o.zone) + ', ' + seatName(names, o.owner) + ')' }));
  for (const s of names.stack) list.push({ id: s.id, label: objName(names, s.id) + ' (stack)' });
  return list.sort((a, b) => a.label.localeCompare(b.label));
}

function select(options: { value: string; label: string }[], value: string, change: (v: string) => void): HTMLSelectElement {
  const el = h('select', null, ...options.map((o) => h('option', { value: o.value }, o.label)));
  el.value = value;
  el.addEventListener('change', () => change(el.value));
  return el;
}

const enc = (t: Target | null): string => (t === null ? '' : 'player' in t ? 'p:' + t.player : 'o:' + t.obj);
const dec = (s: string): Target | null => (s === '' ? null : s.startsWith('p:') ? { player: Number(s.slice(2)) } : { obj: s.slice(2) });

/** The control for one field; it writes its value into values as the player changes it. */
export function fieldControl(field: FieldSpec, values: Record<string, unknown>, names: Names): HTMLElement {
  const set = (v: unknown): void => {
    values[field.key] = v;
  };
  const value = values[field.key];
  const seats = names.players.map((_, i) => ({ value: String(i), label: seatName(names, i) }));
  const objs = objectChoices(names).map((o) => ({ value: o.id, label: o.label }));
  const targets = [...seats.map((s) => ({ value: 'p:' + s.value, label: s.label })), ...objs.map((o) => ({ value: 'o:' + o.value, label: o.label }))];
  let control: HTMLElement;
  switch (field.kind) {
    case 'obj':
      control = select([{ value: '', label: '(choose)' }, ...objs], typeof value === 'string' ? value : '', (v) => set(v === '' ? null : v));
      break;
    case 'objs': {
      const chosen = new Set(Array.isArray(value) ? (value as string[]) : []);
      control = h(
        'div.fix-objs',
        null,
        ...objs.map((o) => {
          const box = h('input', { type: 'checkbox', checked: chosen.has(o.value) });
          box.addEventListener('change', () => {
            if (box.checked) chosen.add(o.value);
            else chosen.delete(o.value);
            set([...chosen]);
          });
          return h('label.check', null, box, o.label);
        }),
      );
      break;
    }
    case 'seat':
      control = select(seats, String(value ?? 0), (v) => set(Number(v)));
      break;
    case 'seatOrNone':
      control = select([{ value: '', label: '(none)' }, ...seats], value === null || value === undefined ? '' : String(value), (v) => set(v === '' ? null : Number(v)));
      break;
    case 'seats':
    case 'seatsOrAll': {
      const all = field.kind === 'seatsOrAll';
      const chosen = new Set(Array.isArray(value) ? (value as number[]) : []);
      const boxes = seats.map((s) => {
        const box = h('input', { type: 'checkbox', checked: chosen.has(Number(s.value)) });
        box.addEventListener('change', () => {
          if (box.checked) chosen.add(Number(s.value));
          else chosen.delete(Number(s.value));
          set(all && chosen.size === 0 ? 'all' : [...chosen]);
        });
        return h('label.check', null, box, s.label);
      });
      control = h('div.fix-seats', null, ...boxes, all ? h('span.muted', null, '(none ticked: everyone)') : null);
      break;
    }
    case 'zone':
      control = select(ZONES.map((z) => ({ value: z, label: z })), String(value ?? 'graveyard'), set);
      break;
    case 'pos':
      control = select([{ value: 'top', label: 'top' }, { value: 'bottom', label: 'bottom' }], String(value ?? 'top'), set);
      break;
    case 'ptMode':
      control = select([{ value: 'add', label: 'add to it' }, { value: 'set', label: 'set it to' }], String(value ?? 'add'), set);
      break;
    case 'until':
      control = select([{ value: 'endOfTurn', label: 'until end of turn' }, { value: 'permanent', label: 'for good' }], String(value ?? 'endOfTurn'), set);
      break;
    case 'keyword':
      control = select(KEYWORDS.map((k) => ({ value: k, label: k })), String(value ?? KEYWORDS[0]), set);
      break;
    case 'step':
      control = select(STEP_LIST.map((s) => ({ value: s, label: STEP_LABEL[s as keyof typeof STEP_LABEL] ?? s })), String(value ?? 'main1'), set);
      break;
    case 'dayNight':
      control = select([{ value: 'day', label: 'day' }, { value: 'night', label: 'night' }, { value: '', label: 'neither' }], String(value ?? ''), (v) => set(v === '' ? null : v));
      break;
    case 'mark':
      control = select(MARKS.map((m) => ({ value: m, label: m })), String(value ?? 'solved'), set);
      break;
    case 'dungeon':
    case 'dungeonOrNone':
      control = select([...(field.kind === 'dungeonOrNone' ? [{ value: '', label: '(none)' }] : []), ...DUNGEONS.map((n) => ({ value: n, label: n }))], String(value ?? ''), (v) => set(v === '' ? null : v));
      break;
    case 'target':
    case 'targetOrNone':
      control = select(
        [...(field.kind === 'targetOrNone' ? [{ value: '', label: '(none)' }] : []), ...targets],
        enc((value as Target | null) ?? null),
        (v) => set(dec(v)),
      );
      break;
    case 'cardKey': {
      const keys = [...names.objects.values()].filter((o) => o.card !== null).map((o) => ({ value: o.card!, label: objName(names, o.id) + ' (' + seatName(names, o.owner) + ')' }));
      const unique = [...new Map(keys.map((k) => [k.value, k])).values()];
      control = select([{ value: '', label: '(choose)' }, ...unique], typeof value === 'string' ? value : '', (v) => set(v === '' ? null : v));
      break;
    }
    case 'colors': {
      const chosen = new Set(Array.isArray(value) ? (value as string[]) : []);
      const names = [['W', 'White'], ['U', 'Blue'], ['B', 'Black'], ['R', 'Red'], ['G', 'Green']] as const;
      control = h('div.fix-seats', null, ...names.map(([c, label]) => {
        const box = h('input', { type: 'checkbox', checked: chosen.has(c) });
        box.addEventListener('change', () => {
          if (box.checked) chosen.add(c);
          else chosen.delete(c);
          set([...chosen]);
        });
        // The symbol the token will show.
        return h('label.check', null, box, symbolEl(c), label);
      }));
      break;
    }
    case 'bool': {
      const box = h('input', { type: 'checkbox', checked: value === true });
      box.addEventListener('change', () => set(box.checked));
      control = box;
      break;
    }
    case 'int': {
      const input = h('input', { type: 'number', value: String(value ?? 0) });
      input.addEventListener('input', () => set(Math.trunc(Number(input.value) || 0)));
      control = input;
      break;
    }
    case 'mana':
    case 'text': {
      const input = h('input', { type: 'text', value: Array.isArray(value) ? value.join('') : String(value ?? '') });
      input.addEventListener('input', () => set(input.value));
      control = input;
      break;
    }
  }
  return h('label.fix-field', { dataset: { field: field.key } }, h('span.fix-label', null, field.label), control);
}

/** Opens the fix window, at a kind of fix and with values filled in when a menu asked for one. */
export function openFixPanel(rules: RulesController, preset?: FixPreset): HTMLElement {
  closeFixPanel();
  const names = rules.names;
  const me = rules.seat ?? 0;
  let kind: FixKind = preset?.kind ?? 'move';
  let values: Record<string, unknown> = {};
  const fields = h('div.fix-fields');
  const describe = h('p.muted.fix-hint');
  const fill = (): void => {
    const form = FIX_FORMS[kind];
    values = {};
    for (const f of form?.fields ?? []) values[f.key] = initialValue(f, me);
    Object.assign(values, preset?.kind === kind ? (preset.values ?? {}) : {});
    setChildren(fields, (form?.fields ?? []).map((f) => fieldControl(f, values, names)));
    describe.textContent = (form?.fields.length ?? 0) === 0 ? 'Nothing to fill in.' : '';
  };
  const groups = new Map<string, FixKind[]>();
  for (const k of FIX_KINDS) groups.set(FIX_FORMS[k]!.group, [...(groups.get(FIX_FORMS[k]!.group) ?? []), k]);
  const kinds = h(
    'select.fix-kind',
    null,
    ...[...groups].map(([group, list]) => h('optgroup', { label: group }, ...list.map((k) => h('option', { value: k }, FIX_FORMS[k]!.label)))),
  );
  kinds.value = kind;
  kinds.addEventListener('change', () => {
    kind = kinds.value as FixKind;
    fill();
  });
  const apply = h('button.btn.accent', { type: 'button' }, 'Apply fix');
  apply.addEventListener('click', () => {
    const fix = (): void => void rules.fix(buildFixOp(kind, values, me), { el: apply });
    if (kind === 'token') withTokenReader(fix);
    else fix();
    closeFixPanel();
  });
  const shut = h('button.btn.small', { type: 'button', onclick: () => closeFixPanel() }, 'Close');
  const panel = h(
    'div.fix-panel.float-panel',
    { role: 'dialog' },
    h('div.float-head', null, h('span', null, 'Fix the table'), h('span.spacer'), shut),
    h('div.fix-body', null, h('p.muted', null, 'Puts anything right by hand. Everyone sees it in the log. Undo takes it back, unless it drew, shuffled or showed cards.'), kinds, fields, describe),
    h('div.float-actions', null, apply),
  );
  fill();
  document.body.append(panel);
  layer.set(true);
  open = {
    close: () => {
      open = null;
      layer.set(false);
      panel.remove();
    },
  };
  return panel;
}
