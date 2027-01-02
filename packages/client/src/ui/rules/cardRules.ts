// Cards in a rules game: what the engine says about each one (P/T, damage, combat, attachments,
// summoning sickness) as badges, the glow for what can be played or picked, a click that does the
// card's action, and the right-click menu with its actions and fixes (for any card, anyone's).
import { bigNumber } from '../bigNumber.js';
import { fxMenace, fxRefused } from '../fx/live.js';
import type { CardView, Zone } from '@proxytable/shared';
import { chosenWords } from './basics.js';
import type { Action, ActionHint, ObjectView } from '@proxytable/rules';
import { counterLabel, pileOf } from '../cards.js';
import { badgeEl, type Badge } from '../badges.js';
import { counterRow, openMenu, type MenuEntry } from '../menus.js';
import type { Ui } from '../uiTypes.js';
import { drawnAsMade, faceOf, isCopy, ownName, shownName } from './adapter.js';
import { COLOR_WORD, type RulesController } from './controller.js';
import { openFixPanel } from './fixPanel.js';
import { comesAt } from './incoming.js';
import { reportEntry } from './reportDialog.js';
import { objName, seatName, targetName } from './words.js';

/** The number itself, where the badge shortens it (100K). */
const exactly = (shown: string, exact: string): string => (shown === exact ? '' : ': ' + exact);

/** A menu label for one legal action. */
export function hintLabel(hint: ActionHint): string {
  const a = hint.action;
  switch (a.t) {
    case 'playLand':
      return a.face === 'back' ? 'Play (back face)' : 'Play this land';
    case 'cast':
      // The two parts of a card are offered by their names ("Cast Stomp About").
      return hint.label.startsWith('Cast ') ? hint.label : a.face === 'back' ? 'Cast (back face)' : 'Cast';
    case 'activate':
      // Suspending a card is no activation (a special action, CR 702.62a): the engine's own words say it.
      return /^Suspend [\dX]/.test(hint.label) ? hint.label : 'Activate: ' + hint.label;
    case 'manaAbility':
      return 'Mana: ' + hint.label;
    default:
      return hint.label;
  }
}

const isCreature = (o: ObjectView): boolean => o.rules?.types.includes('creature') === true;

/** The P/T printed on the card, from the viewer's card database ("2/3"), or null. */
export function printedPt(rules: RulesController, obj: ObjectView): string | null {
  // For a copy, the card it copies: that is the card the table shows.
  const name = shownName(obj);
  const data = name ? rules.cardData(name) : undefined;
  if (data && !drawnAsMade(obj, data)) return data.pt?.replace(/\s+/g, '') || null;
  // A card the database lacks (a token made from text, or one it only has another of by that name) is drawn with the engine's base P/T.
  const base = obj.rules?.basePt;
  return base ? base[0] + '/' + base[1] : null;
}

/** What was chosen for a permanent as it entered ("choose a color"), in words for its badge; null when nothing was. */
export function chosenLabel(obj: Pick<ObjectView, 'chosen'>, who: (seat: number) => string): string | null {
  return obj.chosen && Object.keys(obj.chosen).length > 0 ? 'chose ' + chosenWords(obj.chosen, who) : null;
}

/** The engine's facts about a card as small labels, drawn. */
export const rulesBadges = (rules: RulesController, card: CardView, zone: Zone): HTMLElement[] => rulesLabels(rules, card, zone).map(badgeEl);

/** The engine's facts about a card as small labels. */
export function rulesLabels(rules: RulesController, card: CardView, zone: Zone): Badge[] {
  const obj = rules.object(card.iid);
  const r = obj?.rules;
  const names = rules.names;
  const out: Badge[] = [];
  // One token that stands for many (rules/src/swarm.ts): how many comes first, in short, with the exact number in its tooltip.
  if (obj?.many !== undefined) out.push({ cls: 'r-many', title: obj.many.toLocaleString('en-US') + ' of these tokens. They attack together; blocking, sacrificing or tapping takes one of them. Right-click to take some out.', text: '×' + bigNumber(obj.many), exact: true });
  // What the player has picked for the question being answered, before it is sent.
  const draft = rules.draft;
  const asked = draft?.prompt.body;
  if (draft && asked) {
    const id = card.iid;
    if (asked.k === 'pay' && zone === 'battlefield' && asked.plan?.taps.some((t) => t.source === id)) out.push({ cls: 'r-auto', title: 'Pay taps this for you', text: 'Auto' });
    if (asked.k === 'pay' && card.tapped && rules.lastManaTap === id && rules.undoable) out.push({ cls: 'r-refund', title: 'You tapped this for mana: click it to take that back', text: 'tapped ↶' });
    if (asked.k === 'bottom' && draft.objs.includes(id)) out.push({ cls: 'r-pick', title: 'Goes on the bottom of your library', text: 'bottom #' + (draft.objs.indexOf(id) + 1) });
    if (asked.k === 'chooseObjects' && draft.objs.includes(id)) {
      // Off the table the order of the picks can be the answer: cards put back, say.
      const nth = asked.max > 1 && zone !== 'battlefield' ? ' #' + (draft.objs.indexOf(id) + 1) : '';
      out.push({ cls: 'r-pick', title: 'Chosen', text: '✓ chosen' + nth });
    }
    const attacks = asked.k === 'attackers' ? draft.attacks.get(id) : undefined;
    if (attacks) out.push({ cls: 'r-attack planned', title: 'Will attack when you confirm', text: '⚔ ' + targetName(names, attacks) });
    const blocks = asked.k === 'blockers' ? (draft.blocks.get(id) ?? []) : [];
    if (blocks.length > 0) out.push({ cls: 'r-block planned', title: 'Will block when you confirm', text: '🛡 ' + blocks.map((a) => objName(names, a)).join(', ') });
  }
  // A card in exile that a permanent exiled and still speaks of ("until it leaves the battlefield", "exiled with it"), face down or not.
  if (obj?.exiledWith !== undefined) out.push({ cls: 'r-exiled-with', title: 'Exiled with ' + objName(names, obj.exiledWith), text: 'with ' + objName(names, obj.exiledWith) });
  // Said of a face-down one too, whose facts only its controller is sent.
  if (obj?.zone === 'phased' && zone === 'battlefield') out.push({ cls: 'r-phased', title: 'Phased out: it is treated as though it does not exist until it phases in', text: 'phased out' });
  // CR 702.140e: what lies under it gives it abilities that the card on top does not show; the enlarged card has them in full.
  if (obj?.under) {
    const under = rules.under(obj.id);
    const names = under.map((u) => u.name ?? 'a face-down card').join(', ');
    const giving = under.filter((u) => u.gives).map((u) => u.name);
    const has = giving.length === under.length ? 'It has the abilities of all of them.' : giving.length > 0 ? 'It has the abilities of ' + giving.join(' and ') + ' too.' : 'What is face down gives it no abilities.';
    out.push({ cls: 'r-merged', title: 'Merged: under it lies ' + names + '. ' + has, text: '+ ' + names });
  }
  if (!obj || !r) return out;
  if (zone === 'battlefield') {
    // A token's colors show over any picture: many tokens share a name, and some have no picture. As the game counts them now.
    if (obj.kind === 'token' && !obj.faceDown && r.colors.length > 0) {
      out.push({ cls: 'r-colors', title: 'Color: ' + r.colors.map((c) => COLOR_WORD[c]!.toLowerCase()).join(' and '), text: r.colors.join(''), symbols: true });
    }
    if (r.pt && isCreature(obj) && !obj.faceDown) {
      const changed = r.basePt !== null && (r.basePt[0] !== r.pt[0] || r.basePt[1] !== r.pt[1]);
      out.push({ cls: changed ? 'r-pt changed' : 'r-pt', title: 'Power/toughness as the game counts it' + exactly(bigNumber(r.pt[0]) + '/' + bigNumber(r.pt[1]), r.pt[0] + '/' + r.pt[1]) + ' (the card says ' + (printedPt(rules, obj) ?? 'none') + ')', text: bigNumber(r.pt[0]) + '/' + bigNumber(r.pt[1]), ...(bigNumber(r.pt[0]) + '/' + bigNumber(r.pt[1]) === r.pt[0] + '/' + r.pt[1] ? {} : { exact: true }) });
    }
    if (r.loyalty !== null && r.types.includes('planeswalker')) out.push({ cls: 'r-loyalty', title: 'Loyalty', text: '◆' + (obj.counters.loyalty ?? r.loyalty) });
    if (r.types.includes('battle')) {
      out.push({ cls: 'r-defense', title: 'Defense: each damage takes one away', text: '⛨' + (obj.counters.defense ?? 0) });
      if (obj.protector !== undefined) out.push({ cls: 'r-protector', title: 'This player protects it: they block for it and cannot attack it', text: 'protected by ' + seatName(names, obj.protector) });
    }
    for (const m of r.marks ?? []) out.push({ cls: 'r-mark', title: 'This permanent is ' + m + '.', text: m });
    if (r.damage > 0) out.push({ cls: 'r-damage', title: 'Damage marked this turn' + exactly(bigNumber(r.damage), String(r.damage)), text: bigNumber(r.damage) + ' dmg', ...(bigNumber(r.damage) === String(r.damage) ? {} : { exact: true }) });
    if (r.sick) out.push({ cls: 'r-sick', title: 'Summoning sick: it cannot attack or use {T} this turn', text: 'sick' });
    if (r.attacking) out.push({ cls: 'r-attack', title: 'Attacking', text: '⚔ ' + targetName(names, r.attacking) });
    if (r.blocking.length > 0) out.push({ cls: 'r-block', title: 'Blocking', text: '🛡 ' + r.blocking.map((id) => objName(names, id)).join(', ') });
    if (r.attachedTo) out.push({ cls: 'r-attached', title: 'Attached', text: 'on ' + targetName(names, r.attachedTo) });
    // CR 614.12: what was chosen for it as it entered is public.
    const chose = chosenLabel(obj, (s) => seatName(names, s));
    if (chose !== null) out.push({ cls: 'r-chosen', title: 'Chosen as it entered the battlefield (the fix tool can change it)', text: chose });
    // CR 707.2: the table shows the card it copies; the mark says it is a copy, and of what card.
    if (isCopy(obj)) {
      const own = ownName(obj, rules.view?.readings);
      out.push({ cls: 'r-copy', title: own ? 'A copy of ' + r.name + ' for now. The card itself is ' + own + '.' : 'A copy of another card for now.', text: 'copy' });
    }
    if (r.partial) out.push({ cls: 'r-check', title: 'Two effects may depend on each other: check this card', text: 'check' });
  }
  else if (zone === 'exile') for (const m of r.marks ?? []) out.push({ cls: 'r-mark', title: 'This card is ' + m + exiledMark(m), text: m });
  return out;
}

/**
 * What the enlarged copy of a permanent says over its picture, which shows the card as printed: its
 * power and toughness now when they differ, the damage on it and its counters. Nothing at the manual table.
 */
export function standingLabels(ui: Partial<Pick<Ui, 'rules' | 'index'>>, card: CardView, zone: Zone): Badge[] {
  const obj = ui.rules?.object(card.iid);
  if (!ui.rules || !obj || zone !== 'battlefield') return [];
  // What the picture says: the face that is drawn, and for a token drawn as it was made also the database's other one of that name, whose picture may take its place (cardFace.ts cardArt).
  const entry = ui.index && card.ref ? ui.index.findCard(card.ref) : undefined;
  const faces = ui.index ? [faceOf({ index: ui.index, rules: ui.rules }, card), ...(entry ? [entry] : [])].map((f) => f?.pt?.replace(/\s+/g, '')) : [printedPt(ui.rules, obj)];
  const now = obj.rules?.pt?.join('/');
  const facts = rulesLabels(ui.rules, card, zone).filter((b) => (b.cls.startsWith('r-pt') && faces.some((f) => f !== now)) || b.cls === 'r-damage');
  const counters = Object.entries(card.counters).filter(([, n]) => n !== 0).map(([kind, n]) => ({ cls: 'counter', text: counterLabel(kind, n) }));
  return [...facts, ...counters];
}

/** What a mark on a card in exile means for the game (view.ts): haunting a creature (CR 702.55) or encoded on one (CR 702.99). */
function exiledMark(mark: string): string {
  if (mark.startsWith('haunting ')) return ': it triggers when that creature dies.';
  if (mark.startsWith('encoded on ')) return ': when that creature deals combat damage to a player, a copy of this card may be cast.';
  return '.';
}

/** The classes a card gets in a rules game. */
export function rulesClasses(rules: RulesController, card: CardView): Record<string, boolean> {
  const obj = rules.object(card.iid);
  const draft = rules.draft;
  const cand = draft?.candidates();
  const sel = draft?.selected();
  const asked = draft?.prompt.body;
  const aim = asked?.k === 'attackers' ? draft!.attackTarget : null;
  return {
    'r-auto': asked?.k === 'pay' && asked.plan?.taps.some((t) => t.source === card.iid) === true,
    'r-aimable': asked?.k === 'attackers' && asked.options.some((o) => o.targets.some((t) => 'obj' in t && t.obj === card.iid)),
    'r-aimed': aim !== null && 'obj' in aim && aim.obj === card.iid,
    'r-playable': rules.hintsFor(card.iid).length > 0,
    'r-candidate': cand?.objs.has(card.iid) === true,
    'r-selected': sel?.objs.has(card.iid) === true,
    'r-flash': rules.flashing(card.iid),
    'r-incoming': asked?.k === 'blockers' && rules.view !== null && comesAt(rules.view, obj, draft!.prompt.seat),
    'r-attacking': obj?.rules?.attacking != null,
    'r-blocking': (obj?.rules?.blocking.length ?? 0) > 0,
    'r-attached': obj?.rules?.attachedTo != null,
    'r-sick': obj?.rules?.sick === true,
    'r-phased': obj?.zone === 'phased',
  };
}

/** An engine keyword id in words: "firstStrike" is "first strike". */
export function keywordWords(id: string): string {
  return id.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
}

/** A tooltip with what the engine reads on the card. */
export function rulesTitle(rules: RulesController, card: CardView): string | null {
  const obj = rules.object(card.iid);
  if (!obj?.rules) return null;
  const r = obj.rules;
  const lines = [r.name];
  if ((r.keywords ?? []).length > 0) lines.push(r.keywords.map(keywordWords).join(', '));
  for (const a of r.abilities ?? []) {
    const line = (a.conf === 'understood' ? '' : a.conf === 'partial' ? '[partly read] ' : '[by hand] ') + a.text;
    // A line with several keywords is one ability each, all with the same words: show it once.
    if (lines.at(-1) !== line) lines.push(line);
  }
  const hints = rules.hintsFor(card.iid);
  if (hints.length > 0) lines.push('Click: ' + hints.map(hintLabel).join(' / '));
  return lines.join('\n');
}

/**
 * A click on a card in a rules game: picks it for the question being answered, or does its one
 * action, or offers its actions. True when the click did something.
 */
export function rulesClick(ui: Ui, card: CardView, e: { clientX: number; clientY: number; shiftKey?: boolean }, el: Element): boolean {
  const rules = ui.rules;
  if (!rules) return false;
  fxRefused(rules, card, el as HTMLElement);
  if (rules.pickObject(card.iid)) {
    fxMenace(rules);
    ui.rerender();
    return true;
  }
  // The pay window: the land tapped last is taken back by clicking it again (the Undo button's undo).
  if (rules.draft?.prompt.body.k === 'pay' && card.tapped && rules.lastManaTap === card.iid && rules.undoable) return rules.undo();
  if (e.shiftKey) {
    // Shift-click on a pile: every member makes its mana, as a click on each would.
    const all = pileManaActions(rules, pileOf(el as HTMLElement)?.cards);
    if (all) return rules.actEach(all, { el });
  }
  const hints = rules.hintsFor(card.iid);
  if (hints.length === 1) return rules.act(hints[0]!.action, { el });
  if (hints.length > 1) {
    const at = menuPoint(el, e);
    openMenu(at.x, at.y, [
      { header: objName(rules.names, card.iid) },
      ...hints.map((hint) => ({ label: hintLabel(hint), action: () => void rules.act(hint.action, { el }) })),
    ], hints.some((hint) => hint.action.t === 'cast' || hint.action.t === 'playLand'));
    return true;
  }
  return false;
}

/**
 * The mana actions of a whole pile, one per member, when every member has exactly one action and it
 * is a mana ability; null otherwise (then a Shift-click is an ordinary click).
 */
export function pileManaActions(rules: RulesController, cards: readonly CardView[] | undefined): Action[] | null {
  if (!cards || cards.length < 2) return null;
  const out: Action[] = [];
  for (const card of cards) {
    const hints = rules.hintsFor(card.iid);
    if (hints.length !== 1 || hints[0]!.action.t !== 'manaAbility') return null;
    out.push(hints[0]!.action);
  }
  return out;
}

/** Where a card's menu of actions opens: at the card (under it, or beside it near the bottom of the window). */
function menuPoint(el: Element, e: { clientX: number; clientY: number }): { x: number; y: number } {
  const r = el.getBoundingClientRect() as Partial<DOMRect>;
  if (!r.width || r.left === undefined || r.top === undefined) return { x: e.clientX, y: e.clientY };
  const bottom = r.top + (r.height ?? 0);
  const low = bottom + 150 > (window.innerHeight || 800);
  return low ? { x: r.left + r.width + 4, y: r.top } : { x: r.left, y: bottom + 4 };
}

/** What the viewer may activate on the emblems of this player. */
export function emblemUses(rules: RulesController, p: { emblems?: readonly { id: string }[] } | undefined): { label: string; action: Action }[] {
  return (p?.emblems ?? []).flatMap((e) => rules.hintsFor(e.id).map((hint) => ({ label: hintLabel(hint), action: hint.action })));
}

/** The right-click menu of any card in a rules game: its actions, then the fixes. */
export function rulesCardMenu(ui: Ui, card: CardView, zone: Zone): MenuEntry[] {
  const rules = ui.rules!;
  const names = rules.names;
  const id = card.iid;
  const obj = rules.object(id);
  const fix = rules.fix.bind(rules);
  const entries: MenuEntry[] = [{ header: objName(names, id) + (obj ? ' · ' + seatName(names, obj.controller) : '') }];
  for (const hint of rules.hintsFor(id)) entries.push({ label: hintLabel(hint), action: () => void rules.act(hint.action) });
  const report = reportEntry(ui, id, card);
  if (rules.spectator) return [...entries, ...report, { header: 'Spectators can only watch.' }];
  if (zone === 'battlefield') entries.push({ label: 'Ping this card', action: () => void ui.send({ t: 'pingCard', iid: id }) });
  entries.push(...report, { separator: true }, { header: 'Fix (everyone sees it in the log)' });
  if (zone === 'battlefield') entries.push({ label: card.tapped ? 'Untap' : 'Tap', action: () => void fix({ op: 'tap', obj: id, tapped: !card.tapped }) });
  const move = (to: 'hand' | 'battlefield' | 'graveyard' | 'exile' | 'command' | 'library', pos: 'top' | 'bottom' = 'top') =>
    void fix({ op: 'move', obj: id, to, pos, controller: null, tapped: false });
  const zones: [Zone, string][] = [
    ['hand', 'Move to hand'],
    ['battlefield', 'Move to the battlefield'],
    ['graveyard', 'Move to the graveyard'],
    ['exile', 'Move to exile'],
    ['command', 'Move to the command zone'],
  ];
  for (const [to, label] of zones) if (to !== zone) entries.push({ label, action: () => move(to) });
  entries.push({ label: 'Put on top of the library', action: () => move('library', 'top') });
  entries.push({ label: 'Put on the bottom of the library', action: () => move('library', 'bottom') });
  if (zone === 'battlefield') {
    entries.push({ separator: true }, { header: 'Counters' });
    const kinds = new Set(['+1/+1', ...Object.keys(card.counters).filter((k) => k !== 'tax')]);
    for (const kind of kinds) entries.push({ element: counterRow(kind, card.counters[kind] ?? 0, (delta) => void fix({ op: 'counters', on: { obj: id }, kind, delta })) });
    entries.push({ separator: true });
    entries.push({ label: 'Damage…', action: () => void openFixPanel(rules, { kind: 'damage', values: { obj: id, set: obj?.rules?.damage ?? 0 } }) });
    entries.push({ label: 'Power/toughness…', action: () => void openFixPanel(rules, { kind: 'pt', values: { obj: id } }) });
    entries.push({ label: 'Give or take a keyword…', action: () => void openFixPanel(rules, { kind: 'keyword', values: { obj: id } }) });
    entries.push({ label: 'Change control…', action: () => void openFixPanel(rules, { kind: 'control', values: { obj: id, to: rules.seat ?? 0 } }) });
    entries.push({ label: 'Attach to…', action: () => void openFixPanel(rules, { kind: 'attach', values: { obj: id } }) });
    if (obj?.kind === 'token') entries.push({ label: 'Duplicate token', action: () => void fix({ op: 'duplicateToken', obj: id }) });
    if (obj?.many !== undefined) entries.push({ label: 'Take some out of the stack…', action: () => void openFixPanel(rules, { kind: 'separate', values: { obj: id, n: 1 } }) });
    entries.push({ label: 'Merge with… (mutate)', action: () => void openFixPanel(rules, { kind: 'merge', values: { obj: id } }) });
    if (obj?.under) entries.push({ label: 'Take the merged cards apart', action: () => void fix({ op: 'split', obj: id }) });
    entries.push({ label: 'Turn over (transform)', action: () => void fix({ op: 'transform', obj: id }) });
    if (obj?.rules?.attacking || (obj?.rules?.blocking.length ?? 0) > 0) entries.push({ label: 'Remove from combat', action: () => void fix({ op: 'removeFromCombat', obj: id }) });
    else if (obj && isCreature(obj)) entries.push({ label: 'Make it attack…', action: () => void openFixPanel(rules, { kind: 'addAttacker', values: { obj: id } }) });
  }
  if (zone === 'hand' || zone === 'library') entries.push({ label: 'Reveal to everyone', action: () => void fix({ op: 'reveal', objs: [id], to: 'all' }) });
  entries.push({ separator: true }, { label: 'More fixes…', action: () => void openFixPanel(rules, { kind: 'move', values: { obj: id } }) });
  return entries;
}

/** The right-click menu of a player in a rules game. */
export function playerMenu(ui: Ui, seat: number): MenuEntry[] {
  const rules = ui.rules!;
  const view = rules.view;
  const names = rules.names;
  const p = view?.players[seat];
  const entries: MenuEntry[] = [{ header: seatName(names, seat) }];
  if (!view || !p || rules.spectator) return [...entries, { header: 'Spectators can only watch.' }];
  const fix = rules.fix.bind(rules);
  const life = (d: number) => () => void fix({ op: 'life', seat, set: p.life + d });
  entries.push(
    { label: 'Life −1', action: life(-1), keepOpen: false },
    { label: 'Life +1', action: life(1) },
    { label: 'Set life…', action: () => void openFixPanel(rules, { kind: 'life', values: { seat, set: p.life } }) },
    { element: counterRow('poison', p.poison, (delta) => void fix({ op: 'counters', on: { player: seat }, kind: 'poison', delta })) },
    { label: 'Add mana…', action: () => void openFixPanel(rules, { kind: 'addMana', values: { seat } }) },
    { label: 'Commander damage…', action: () => void openFixPanel(rules, { kind: 'commanderDamage', values: { seat } }) },
    { separator: true },
    { label: 'Draw a card', action: () => void fix({ op: 'draw', seat, n: 1 }) },
    { label: 'Mill a card', action: () => void fix({ op: 'mill', seat, n: 1 }) },
    { label: 'Shuffle the library', action: () => void fix({ op: 'shuffle', seat }) },
    { label: 'Look at the top cards…', action: () => void openFixPanel(rules, { kind: 'look', values: { seat, n: 1 } }) },
    { separator: true },
    { label: 'Give them priority', action: () => void fix({ op: 'setPriority', seat }) },
    { label: 'Make it their turn…', action: () => void openFixPanel(rules, { kind: 'setStep', values: { active: seat, step: 'main1' } }) },
  );
  // The monarch, the city's blessing and emblems (CR 726, 702.131, 114): given and taken by hand.
  entries.push(
    { separator: true },
    p.monarch ? { label: 'No longer the monarch', action: () => void fix({ op: 'monarch', seat: null }) } : { label: 'Make them the monarch', action: () => void fix({ op: 'monarch', seat }) },
    p.initiative ? { label: 'No longer has the initiative', action: () => void fix({ op: 'initiative', seat: null }) } : { label: 'Give them the initiative', action: () => void fix({ op: 'initiative', seat }) },
    { label: 'Their dungeon…', action: () => void openFixPanel(rules, { kind: 'dungeon', values: { seat } }) },
    { label: p.blessing ? "Take the city's blessing away" : "Give the city's blessing", action: () => void fix({ op: 'blessing', seat, has: !p.blessing }) },
    { label: p.story ? 'Take the enduring story away' : 'Give an enduring story', action: () => void fix({ op: 'story', seat, has: !p.story }) },
    { label: 'Give an emblem…', action: () => void openFixPanel(rules, { kind: 'emblem', values: { seat } }) },
    ...(p.emblems ?? []).map((e) => ({ label: 'Remove emblem: ' + e.text.join(' ').slice(0, 60), action: () => void fix({ op: 'removeEmblem', obj: e.id }) })),
  );
  const away = ui.view.players.find((x) => x.seat === seat)?.connected === false;
  if (away && view.waiting.some((w) => w.seat === seat)) entries.push({ label: 'Answer for them (they are away)', action: () => void rules.actFor(seat) });
  entries.push({ separator: true }, { label: 'More fixes…', action: () => void openFixPanel(rules, { kind: 'life', values: { seat, set: p.life } }) });
  return entries;
}
