// The fix tool's forms, without the DOM: every kind of FixOp (packages/rules actions.ts), the
// fields it takes and how the values typed make the op. The panel (fixPanel.ts) draws these forms;
// the card and player menus open them filled in.
import { KEYWORD_IDS, STEPS } from './basics.js';
import type { FixKind, FixOp, ManaType, Target } from '@proxytable/rules';
import { tokenDefFor } from './translate.js';

export type FieldKind =
  | 'obj'
  | 'objs'
  | 'seat'
  | 'seatOrNone'
  | 'seats'
  | 'seatsOrAll'
  | 'zone'
  | 'pos'
  | 'bool'
  | 'int'
  | 'text'
  | 'keyword'
  | 'until'
  | 'ptMode'
  | 'target'
  | 'targetOrNone'
  | 'cardKey'
  | 'mana'
  | 'step'
  | 'dayNight'
  | 'mark'
  | 'dungeon'
  | 'dungeonOrNone'
  | 'colors';

export interface FieldSpec {
  key: string;
  label: string;
  kind: FieldKind;
  /** The value before the player changes it (fields of the kinds that have an obvious one). */
  initial?: unknown;
}

export interface FixForm {
  label: string;
  /** Which group of the menu it sits in. */
  group: 'Cards' | 'Combat and the stack' | 'Players' | 'The game';
  fields: FieldSpec[];
  /** Turns the typed values into the op; the default copies each field's value under its key. */
  build?: (v: Record<string, unknown>, me: number) => FixOp;
}

export const ZONES = ['hand', 'battlefield', 'graveyard', 'exile', 'library', 'command'] as const;

/** Every fix the engine has (actions.ts FixOp), as a form. */
export const FIX_FORMS: { [K in FixKind]?: FixForm } = {
  move: {
    label: 'Move a card to a zone',
    group: 'Cards',
    fields: [
      { key: 'obj', label: 'Card', kind: 'obj' },
      { key: 'to', label: 'To', kind: 'zone', initial: 'graveyard' },
      { key: 'pos', label: 'Library: top or bottom', kind: 'pos', initial: 'top' },
      { key: 'controller', label: 'Battlefield: under whose control', kind: 'seatOrNone', initial: null },
      { key: 'tapped', label: 'Enters tapped', kind: 'bool', initial: false },
    ],
  },
  tap: { label: 'Tap or untap', group: 'Cards', fields: [{ key: 'obj', label: 'Permanent', kind: 'obj' }, { key: 'tapped', label: 'Tapped', kind: 'bool', initial: true }] },
  mark: { label: 'Say a permanent is solved, monstrous, renowned, saddled or harnessed', group: 'Cards', fields: [{ key: 'obj', label: 'Permanent', kind: 'obj' }, { key: 'as', label: 'It is', kind: 'mark', initial: 'solved' }, { key: 'on', label: 'It is so (untick: it is not)', kind: 'bool', initial: true }] },
  counters: {
    label: 'Add or remove counters',
    group: 'Cards',
    fields: [
      { key: 'on', label: 'On', kind: 'target' },
      { key: 'kind', label: 'Counter', kind: 'text', initial: '+1/+1' },
      { key: 'delta', label: 'How many (negative removes)', kind: 'int', initial: 1 },
    ],
  },
  choice: {
    label: 'Set what was chosen as it entered',
    group: 'Cards',
    fields: [
      { key: 'obj', label: 'Permanent', kind: 'obj' },
      { key: 'color', label: 'Color (one letter of W U B R G; blank: none)', kind: 'text', initial: '' },
      { key: 'types', label: 'Creature types (commas between; blank: none)', kind: 'text', initial: '' },
      { key: 'player', label: 'Player (none: no player)', kind: 'seatOrNone', initial: null },
      { key: 'word', label: 'Word the card offers (blank: none)', kind: 'text', initial: '' },
      { key: 'name', label: 'Card name (blank: none)', kind: 'text', initial: '' },
    ],
    // Only what was filled in is sent; a form left empty clears the choice.
    build: (v) => {
      const color = String(v.color ?? '').trim().toUpperCase();
      const types = String(v.types ?? '').split(',').map((t) => t.trim()).filter((t) => t !== '');
      const word = String(v.word ?? '').trim();
      const name = String(v.name ?? '').trim();
      return {
        op: 'choice',
        obj: String(v.obj ?? ''),
        chosen: {
          ...(color !== '' ? { color: color as 'W' } : {}),
          ...(types.length > 0 ? { types } : {}),
          ...(typeof v.player === 'number' ? { player: v.player } : {}),
          ...(word !== '' ? { word } : {}),
          ...(name !== '' ? { name } : {}),
        },
      };
    },
  },
  damage: { label: 'Set marked damage', group: 'Cards', fields: [{ key: 'obj', label: 'Permanent', kind: 'obj' }, { key: 'set', label: 'Damage', kind: 'int', initial: 0 }] },
  pt: {
    label: 'Change power and toughness',
    group: 'Cards',
    fields: [
      { key: 'obj', label: 'Creature', kind: 'obj' },
      { key: 'mode', label: 'Add or set', kind: 'ptMode', initial: 'add' },
      { key: 'power', label: 'Power', kind: 'int', initial: 1 },
      { key: 'toughness', label: 'Toughness', kind: 'int', initial: 1 },
      { key: 'until', label: 'Lasts', kind: 'until', initial: 'endOfTurn' },
    ],
  },
  keyword: {
    label: 'Give or take a keyword',
    group: 'Cards',
    fields: [
      { key: 'obj', label: 'Permanent', kind: 'obj' },
      { key: 'kw', label: 'Keyword', kind: 'keyword', initial: 'flying' },
      { key: 'grant', label: 'Give it (untick to take it away)', kind: 'bool', initial: true },
      { key: 'until', label: 'Lasts', kind: 'until', initial: 'endOfTurn' },
    ],
  },
  control: {
    label: 'Change control',
    group: 'Cards',
    fields: [
      { key: 'obj', label: 'Permanent', kind: 'obj' },
      { key: 'to', label: 'New controller', kind: 'seat' },
      { key: 'until', label: 'Lasts', kind: 'until', initial: 'permanent' },
    ],
  },
  encode: { label: 'Say what a card in exile is encoded on', group: 'Cards', fields: [{ key: 'obj', label: 'Card in exile', kind: 'obj' }, { key: 'on', label: 'Creature it is encoded on (none: on nothing)', kind: 'obj', initial: null }] },
  haunt: { label: 'Say what a card in exile haunts', group: 'Cards', fields: [{ key: 'obj', label: 'Card in exile', kind: 'obj' }, { key: 'on', label: 'Creature it haunts (none: it haunts nothing)', kind: 'obj', initial: null }] },
  attach: { label: 'Attach or detach', group: 'Cards', fields: [{ key: 'obj', label: 'Aura or Equipment', kind: 'obj' }, { key: 'to', label: 'Attach to (none: detach)', kind: 'targetOrNone', initial: null }] },
  duplicateToken: { label: 'Duplicate a token', group: 'Cards', fields: [{ key: 'obj', label: 'Token', kind: 'obj' }] },
  separate: { label: 'Take some out of a stack of tokens', group: 'Cards', fields: [{ key: 'obj', label: 'Stack of tokens', kind: 'obj' }, { key: 'n', label: 'How many to take out', kind: 'int', initial: 1 }] },
  merge: { label: 'Merge a card with a permanent (mutate)', group: 'Cards', fields: [{ key: 'obj', label: 'Card or token', kind: 'obj' }, { key: 'onto', label: 'Permanent it merges with', kind: 'obj' }, { key: 'over', label: 'On top (untick to put it underneath)', kind: 'bool', initial: true }] },
  split: { label: 'Take a merged permanent apart', group: 'Cards', fields: [{ key: 'obj', label: 'Permanent', kind: 'obj' }] },
  transform: { label: 'Turn a two-faced card over', group: 'Cards', fields: [{ key: 'obj', label: 'Permanent', kind: 'obj' }] },
  token: {
    label: 'Create tokens',
    group: 'Cards',
    fields: [
      { key: 'name', label: 'Token name', kind: 'text', initial: 'Soldier' },
      { key: 'typeLine', label: 'Type line', kind: 'text', initial: 'Token Creature — Soldier' },
      { key: 'ptText', label: 'Power/toughness (blank: none)', kind: 'text', initial: '1/1' },
      { key: 'colors', label: 'Colors (none ticked: colorless)', kind: 'colors', initial: [] },
      { key: 'text', label: 'Rules text (optional; a Treasure, Food or Clue needs none)', kind: 'text', initial: '' },
      { key: 'controller', label: 'Under whose control', kind: 'seat' },
      { key: 'n', label: 'How many', kind: 'int', initial: 1 },
      { key: 'tapped', label: 'Tapped', kind: 'bool', initial: false },
    ],
    // A token typed here is described by its values alone (def: null): the name typed need not be a
    // card the room knows, and a def key for one it does not know is refused as malformed.
    build: (v) => ({
      op: 'token',
      def: { ...tokenDefFor(String(v.name), Number(v.controller), {
        name: String(v.name || 'Token'),
        typeLine: String(v.typeLine || 'Token Creature'),
        mainType: '',
        manaCost: '',
        cmc: 0,
        text: String(v.text ?? ''),
        colors: (['W', 'U', 'B', 'R', 'G'] as const).filter((c) => Array.isArray(v.colors) && v.colors.includes(c)),
        colorIdentity: [],
        layout: 'normal',
        side: 'front',
        isToken: true,
        related: [],
        printings: [],
        ...(String(v.ptText ?? '').trim() ? { pt: String(v.ptText).trim() } : {}),
      }), def: null },
      controller: Number(v.controller),
      n: Number(v.n),
      tapped: v.tapped === true,
    }),
  },
  removeFromCombat: { label: 'Remove from combat', group: 'Combat and the stack', fields: [{ key: 'obj', label: 'Creature', kind: 'obj' }] },
  addAttacker: { label: 'Make a creature attack', group: 'Combat and the stack', fields: [{ key: 'obj', label: 'Creature', kind: 'obj' }, { key: 'target', label: 'Attacking', kind: 'target' }] },
  addBlocker: { label: 'Make a creature block', group: 'Combat and the stack', fields: [{ key: 'obj', label: 'Blocker', kind: 'obj' }, { key: 'blocking', label: 'Blocking (an attacker)', kind: 'obj' }] },
  removeStackItem: {
    label: 'Take a spell or ability off the stack',
    group: 'Combat and the stack',
    fields: [{ key: 'obj', label: 'Spell or ability', kind: 'obj' }, { key: 'to', label: 'A card goes to', kind: 'zone', initial: 'graveyard' }],
  },
  addStackItem: {
    label: 'Put an ability on the stack by hand',
    group: 'Combat and the stack',
    fields: [{ key: 'source', label: 'Its source (optional)', kind: 'obj', initial: null }, { key: 'text', label: 'What it does', kind: 'text', initial: '' }],
  },
  life: { label: 'Set a life total', group: 'Players', fields: [{ key: 'seat', label: 'Player', kind: 'seat' }, { key: 'set', label: 'Life', kind: 'int', initial: 40 }] },
  commanderDamage: {
    label: 'Set commander damage taken',
    group: 'Players',
    fields: [{ key: 'seat', label: 'Player who took it', kind: 'seat' }, { key: 'card', label: 'From commander', kind: 'cardKey' }, { key: 'set', label: 'Damage', kind: 'int', initial: 0 }],
  },
  commanderCasts: {
    label: 'Set commander casts (tax is 2 per cast)',
    group: 'Players',
    fields: [{ key: 'card', label: 'Commander', kind: 'cardKey' }, { key: 'set', label: 'Times cast from the command zone', kind: 'int', initial: 0 }],
  },
  addMana: {
    label: 'Add mana to a pool',
    group: 'Players',
    fields: [{ key: 'seat', label: 'Player', kind: 'seat' }, { key: 'mana', label: 'Mana (letters W U B R G C, e.g. GGC)', kind: 'mana', initial: [] }],
  },
  draw: { label: 'Draw cards', group: 'Players', fields: [{ key: 'seat', label: 'Player', kind: 'seat' }, { key: 'n', label: 'How many', kind: 'int', initial: 1 }] },
  mill: { label: 'Mill cards (library to graveyard)', group: 'Players', fields: [{ key: 'seat', label: 'Player', kind: 'seat' }, { key: 'n', label: 'How many', kind: 'int', initial: 1 }] },
  shuffle: { label: 'Shuffle a library', group: 'Players', fields: [{ key: 'seat', label: 'Player', kind: 'seat' }] },
  reveal: {
    label: 'Reveal cards',
    group: 'Players',
    fields: [{ key: 'objs', label: 'Cards', kind: 'objs', initial: [] }, { key: 'to', label: 'To', kind: 'seatsOrAll', initial: 'all' }],
  },
  look: { label: 'Look at the top of a library', group: 'Players', fields: [{ key: 'seat', label: 'Whose library', kind: 'seat' }, { key: 'n', label: 'How many cards', kind: 'int', initial: 1 }] },
  setStep: { label: 'Go to a step', group: 'The game', fields: [{ key: 'step', label: 'Step', kind: 'step', initial: 'main1' }, { key: 'active', label: "Whose turn (none: as it is)", kind: 'seatOrNone', initial: null }] },
  dayNight: { label: 'Make it day or night', group: 'The game', fields: [{ key: 'is', label: 'It is', kind: 'dayNight', initial: 'day' }] },
  setPriority: { label: 'Give priority to a player', group: 'The game', fields: [{ key: 'seat', label: 'Player (none: nobody)', kind: 'seatOrNone' }] },
  monarch: { label: 'Say who the monarch is', group: 'Players', fields: [{ key: 'seat', label: 'Player (none: nobody)', kind: 'seatOrNone' }] },
  initiative: { label: 'Say who has the initiative', group: 'Players', fields: [{ key: 'seat', label: 'Player (none: nobody)', kind: 'seatOrNone' }] },
  dungeon: { label: 'Put a player in a room of a dungeon', group: 'Players', fields: [{ key: 'seat', label: 'Player', kind: 'seat' }, { key: 'name', label: 'Dungeon', kind: 'dungeonOrNone', initial: 'Lost Mine of Phandelver' }, { key: 'room', label: 'Room (1: the first)', kind: 'int', initial: 1 }] },
  dungeonDone: { label: 'Say which dungeons a player has completed', group: 'Players', fields: [{ key: 'seat', label: 'Player', kind: 'seat' }, { key: 'name', label: 'Dungeon', kind: 'dungeon', initial: 'Lost Mine of Phandelver' }, { key: 'done', label: 'Completed', kind: 'bool', initial: true }] },
  speed: { label: "Set a player's speed", group: 'Players', fields: [{ key: 'seat', label: 'Player', kind: 'seat' }, { key: 'set', label: 'Speed (0: none, 4: max speed)', kind: 'int', initial: 1 }] },
  story: { label: 'Give or take an enduring story', group: 'Players', fields: [{ key: 'seat', label: 'Player', kind: 'seat' }, { key: 'has', label: 'Has it', kind: 'bool', initial: true }] },
  blessing: { label: "Give or take the city's blessing", group: 'Players', fields: [{ key: 'seat', label: 'Player', kind: 'seat' }, { key: 'has', label: 'Has it', kind: 'bool', initial: true }] },
  emblem: { label: 'Give an emblem', group: 'Players', fields: [{ key: 'seat', label: 'Player', kind: 'seat' }, { key: 'text', label: 'What the emblem says', kind: 'text', initial: '' }] },
  removeEmblem: { label: 'Remove an emblem', group: 'Players', fields: [{ key: 'obj', label: 'Emblem', kind: 'obj' }] },
  reaskPrompt: { label: 'Ask the waiting question again', group: 'The game', fields: [] },
  undoVerdict: { label: 'Take back a win or loss', group: 'The game', fields: [] },
  endGame: { label: 'End the game', group: 'The game', fields: [{ key: 'winners', label: 'Winners (none: a draw)', kind: 'seats', initial: [] }] },
};

export const FIX_KINDS = Object.keys(FIX_FORMS) as FixKind[];

export const KEYWORDS: readonly string[] = KEYWORD_IDS;
export const STEP_LIST: readonly string[] = STEPS;

/** "GGC" or "G G C" or "{G}{G}{C}" as mana units; anything else is dropped. */
export function parseMana(text: string): ManaType[] {
  return [...text.toUpperCase()].filter((c): c is ManaType => 'WUBRGC'.includes(c));
}

/** The value a field starts with when the form is opened. */
export function initialValue(field: FieldSpec, me: number): unknown {
  if (field.initial !== undefined) return field.initial;
  switch (field.kind) {
    case 'seat':
      return me;
    case 'seatOrNone':
      return me;
    case 'target':
      return { player: me } satisfies Target;
    case 'int':
      return 0;
    case 'bool':
      return false;
    default:
      return null;
  }
}

/** The op a filled-in form makes. Missing values are left for the engine to refuse. */
export function buildFixOp(kind: FixKind, values: Record<string, unknown>, me: number): FixOp {
  const form = FIX_FORMS[kind];
  if (form?.build) return form.build(values, me);
  const op: Record<string, unknown> = { op: kind };
  for (const field of form?.fields ?? []) {
    // null is an answer ("none"); only what was never filled in gets the value the form opens with.
    const given = values[field.key];
    const v = given === undefined ? initialValue(field, me) : given;
    op[field.key] = field.kind === 'int' ? Math.trunc(Number(v) || 0) : field.kind === 'mana' && typeof v === 'string' ? parseMana(v) : v;
  }
  return op as unknown as FixOp;
}
