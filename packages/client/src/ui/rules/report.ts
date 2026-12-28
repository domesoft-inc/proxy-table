// What "Report this card" writes down, taken from the rules game as this player sees it. Nothing
// hidden goes in: every other card is named only when everyone can see it, and the log lines are the
// rules game's public ones, without chat (controller.ts publicLog). No DOM.
import type { CardView } from '@proxytable/shared';
import type { ObjectView, StackItemView, Target } from '@proxytable/rules';
import { APP_VERSION } from '../../appVersion.js';
import type { CardReport } from '../../data/cardReports.js';
import type { CardIndex } from '../../data/cardIndex.js';
import { engineCard, isCopy, shownName } from './adapter.js';
import type { RulesController } from './controller.js';
import { seatName } from './words.js';

const FACE_DOWN = 'a face-down card';
const HIDDEN = 'a hidden card';
/** Zones everyone sees: only a card in one of these is named beside the card being reported. */
const OPEN = new Set(['battlefield', 'graveyard', 'exile', 'command']);

const stackItem = (rules: RulesController, id: string): StackItemView | undefined => rules.view?.stack.find((s) => s.id === id);

/** The name of the card a report on this would be about; null when the player cannot tell what it is. */
function subjectName(rules: RulesController, id: string): string | null {
  const obj = rules.object(id);
  if (obj) return shownName(obj);
  return stackItem(rules, id)?.source?.name ?? null;
}

export const reportable = (rules: RulesController, id: string): boolean => subjectName(rules, id) !== null;

function publicName(rules: RulesController, t: Target): string {
  const names = rules.names;
  if ('player' in t) return seatName(names, t.player);
  const item = stackItem(rules, t.obj);
  if (item) return item.source?.name ?? 'a face-down spell';
  const obj = names.objects.get(t.obj);
  if (!obj || !OPEN.has(obj.zone)) return HIDDEN;
  return obj.faceDown ? FACE_DOWN : (shownName(obj) ?? FACE_DOWN);
}

/** The engine's reading of the card: its own lines when the view has them, else what the object or stack item says. */
function readingOf(rules: RulesController, name: string, obj: ObjectView | undefined, item: StackItemView | undefined): CardReport['reading'] {
  const readings = rules.view?.readings ?? {};
  // A copy's own key is the card it is by itself, not the one it shows.
  const key = item ? item.source?.key : obj && !isCopy(obj) ? obj.def?.key : undefined;
  const read = (key ? readings[key] : undefined) ?? Object.values(readings).find((r) => r.name === name);
  const confidence = item?.confidence ?? read?.conf ?? obj?.rules?.conf ?? null;
  if (read) return { confidence, lines: read.lines.map((l) => ({ text: l.text, conf: l.conf, reads: l.reads })) };
  if (obj?.rules) return { confidence, lines: obj.rules.abilities.map((a) => ({ text: a.text, conf: a.conf, reads: null })) };
  return { confidence, lines: item?.text ? [{ text: item.text, conf: item.confidence, reads: null }] : [] };
}

export interface ReportStamp {
  id: string;
  now: Date;
  version: string;
}

const stamp = (): ReportStamp => {
  const now = new Date();
  // Not crypto.randomUUID: that needs https.
  return { id: now.getTime().toString(36) + '-' + Math.random().toString(36).slice(2, 8), now, version: APP_VERSION };
};

/**
 * The report on a card or a thing on the stack, as things stand now, without the player's pick and
 * note. null when the player cannot tell what it is. card: the table's card, for its printing.
 */
export function buildReport(rules: RulesController, index: Pick<CardIndex, 'byName' | 'findCard'>, id: string, card?: CardView, at: ReportStamp = stamp()): CardReport | null {
  const view = rules.view;
  const name = subjectName(rules, id);
  if (!view || name === null) return null;
  const obj = rules.object(id);
  const item = obj ? undefined : stackItem(rules, id);
  const told = rules.printOf(id, name);
  const print = told.set ? told : (card?.ref ?? told);
  // The printing first: a custom card may share a real card's name.
  const own = print.set ? index.findCard({ name, set: print.set, num: print.num }) : index.byName.get(name);
  const data = own ?? (obj?.rules ? engineCard(obj.rules) : undefined);
  const r = obj?.rules;
  return {
    id: at.id,
    date: at.now.toISOString(),
    appVersion: at.version,
    pick: null,
    note: '',
    card: {
      name,
      set: print.set,
      num: print.num,
      text: data?.text ?? item?.text ?? '',
      typeLine: data?.typeLine ?? '',
      manaCost: data?.manaCost ?? '',
      pt: data?.pt ?? null,
      token: obj ? obj.kind === 'token' : (own?.isToken ?? false),
      ...(obj?.faceDown ? { faceDown: true as const } : {}),
    },
    reading: readingOf(rules, name, obj, item),
    game: {
      turn: view.turn.number,
      step: view.turn.step,
      activePlayer: seatName(rules.names, view.turn.active),
      zone: obj?.zone ?? 'stack',
      counters: { ...(obj?.counters ?? {}) },
      attachedTo: r?.attachedTo ? publicName(rules, r.attachedTo) : null,
      attachments: view.battlefield.filter((o) => o.rules?.attachedTo && 'obj' in o.rules.attachedTo && o.rules.attachedTo.obj === id).map((o) => publicName(rules, { obj: o.id })),
      stack: view.stack.map((s) => ({
        name: s.source?.name ?? (s.kind === 'spell' ? 'a face-down spell' : 'an ability'),
        kind: s.kind,
        controller: seatName(rules.names, s.controller),
        text: s.text,
        targets: s.targets.flat().map((t) => publicName(rules, t)),
      })),
      log: rules.publicLog,
    },
    refusal: rules.lastRefusal ? { ...rules.lastRefusal } : null,
    fixes: rules.fixesOn(id),
  };
}
