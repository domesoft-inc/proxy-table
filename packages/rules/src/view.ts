// The per-seat projection: the engine's only exit for information, and the hidden-information
// boundary (CR 400.2). Everything a client learns about a game comes from viewFor (and the public
// log lines of log.ts), so this file decides, for every object, whether a seat may know what it is:
//  - libraries are hidden from everyone, hands from everyone but their owner (CR 400.2, 401.2, 402.3);
//  - a face-down object is known only to its controller (CR 708.5, 406.3);
//  - an explicit reveal or look (GameObject.revealedTo, CR 701.20) shows an object to those seats;
//  - a spectator (seat null, or a seat number that is not at the table) sees only public things.
// A hidden object never appears at all, not even by id: counts stand in for it.
import { once, whileAsking } from './asking.js';
import { openPrompts } from './agenda.js';
import { hasBlessing, hasStory } from './blessing.js';
import { emblemText, emblemsOf } from './emblems.js';
import { DUNGEONS, initiativeOf } from './dungeons.js';
import { monarchOf } from './monarch.js';
import { namedWords, ownWords } from './ownWords.js';
import { loseStoppedBy } from './playerRules.js';
import { charsOnBoard } from './rules.js';
import { combatDamageOf } from './combat.js';
import { chosenOf, hasChoice } from './chosen.js';
import { isCopying } from './copyValues.js';
import { clone } from './clone.js';
import { tax } from './commander.js';
import type { ActionHint, ObjectRulesView, ObjectView, PlayerView, ReadingView, StackItemView, TokenPrint, ViewModule } from './contracts.js';
import { seenFaceDown, seenTopCards } from './castWays.js';
import { legalActions, waitingOn } from './engine.js';
import type { GameEvent } from './events.js';
import { visibleTo } from './events.js';
import type { Confidence } from './ir.js';
import { SEEN_MARKS, minConfidence } from './ir.js';
import type { CardLibrary, DefKey } from './library.js';
import { findDef, printedValues } from './library.js';
import { loopOffer } from './loops.js';
import type { CombatState, GameObject, GameState, MergedPart, ObjId, Seat, Target } from './state.js';
import { commanderKeys } from './merged.js';
import { partAlone } from './library.js';
import { HIDDEN_ZONES, findObject, hasKeyword, hasType, isSummoningSick, objectsIn, zoneList } from './state.js';
import { exiledWith, hiddenFor } from './linked.js';

/** A card cast from face-down exile, while the cast can still be taken back (CR 601.2, 734.1): the others learn it once it is cast. */
function stillHidden(state: GameState, obj: GameObject): boolean {
  const now = state.casting;
  if (!now || now.obj !== obj.id || obj.card === null || obj.stack?.complete) return false;
  return Object.values(now.checkpoint.objects).some((o) => o.card === obj.card && o.zone === 'exile' && o.status.faceDown);
}

/** What the players see said of a permanent besides its characteristics, and of a card that haunts one (CR 702.55b). All of it is public. */
function marked(state: GameState, lib: CardLibrary, obj: GameObject): { marks?: string[] } {
  const name = (id: ObjId): string => { const o = findObject(state, id); return !o || o.status.faceDown ? 'a face-down creature' : charsOnBoard(state, lib, id).name; };
  const haunted = obj.haunting !== undefined && findObject(state, obj.haunting)?.zone === 'battlefield' ? ['haunting ' + name(obj.haunting)] : [];
  const encoded = obj.zone !== 'exile' ? [] : state.zones.battlefield.filter((id) => state.objects[id]?.encoded?.includes(obj.id)).map((id) => 'encoded on ' + name(id));
  const marks = obj.zone === 'exile' ? [...haunted, ...encoded] : obj.zone !== 'battlefield' ? [] : [
    ...SEEN_MARKS.filter((m) => obj.designations?.includes(m)),
    ...(obj.encoded ?? []).filter((id) => findObject(state, id)?.zone === 'exile').map((id) => 'has ' + name(id) + ' encoded'),
    ...state.zones.exile.filter((id) => state.objects[id]?.haunting === obj.id).map((id) => 'haunted by ' + name(id)),
  ];
  return marks.length > 0 ? { marks } : {};
}

/** A card in a hand whose own ability on the stack keeps it revealed (CR 702.49b): from when the ability is activated, not while the activation can still be taken back. */
function shownByAbility(state: GameState, obj: GameObject): boolean {
  return state.zones.stack.some((id) => {
    const st = state.objects[id]?.stack;
    return st?.source === obj.id && st.complete && st.ability?.kind === 'activated' && st.ability.shown === true;
  });
}

/**
 * Whether a seat (null: a spectator) may know which card an object is, where it is now. The one
 * rule every other module uses for "can this seat see it" (zones.ts event visibility, fix.ts
 * refusals), so the view and the events can never disagree.
 */
export function canSee(state: GameState, obj: GameObject, seat: Seat | null): boolean {
  if (obj.revealedTo === 'all') return true;
  if (seat !== null && obj.revealedTo.includes(seat)) return true;
  // CR 401.2: nobody may look at a library, its owner included.
  if (obj.zone === 'library') return false;
  // CR 402.3: a player may look at their own hand.
  if (obj.zone === 'hand') return (seat !== null && seat === obj.owner) || shownByAbility(state, obj);
  // CR 708.5: the controller of a face-down permanent or spell may look at it; a card exiled
  // face down is its owner's to look at (its controller off the battlefield, CR 406.3).
  // What a permanent hid away is for the player who controls that permanent (CR 702.75a).
  // At the end of the game every face-down permanent and spell is shown to all (CR 708.9).
  if (obj.status.faceDown && state.result !== null && (obj.zone === 'battlefield' || obj.zone === 'stack')) return true;
  if (stillHidden(state, obj)) return seat !== null && seat === state.casting?.seat;
  // A card a player looked at and exiled face down is that player's to look at, not its owner's (CR 406.3).
  if (obj.status.faceDown && obj.zone === 'exile' && obj.onlyFor) return seat !== null && (obj.onlyFor.includes(seat) || hiddenFor(state, obj.id, seat));
  if (obj.status.faceDown) return seat !== null && (seat === (obj.heldBy ?? obj.controller) || (obj.zone === 'exile' && hiddenFor(state, obj.id, seat)));
  return true;
}

/** canSee, and what a rule on the board lets this seat look at besides (CR 401.5, 708.5): what the view shows it. */
export function seesHere(state: GameState, lib: CardLibrary, seat: Seat | null): (obj: GameObject) => boolean {
  const also = new Set([...seenTopCards(state, lib, seat), ...seenFaceDown(state, lib, seat)]);
  return (obj) => canSee(state, obj, seat) || also.has(obj.id);
}

/** Whether a seat may know a card under a merged permanent: a face-down one is known to whoever controls it, and to all once the permanent is shown (CR 708.5). known: whether it may know the permanent. */
export function canSeePart(state: GameState, obj: GameObject, part: MergedPart, seat: Seat | null, known: boolean): boolean {
  return !part.faceDown || state.result !== null || (obj.status.faceDown ? known : seat !== null && seat === (obj.heldBy ?? obj.controller));
}

/**
 * The source of a stack ability as a viewer may know it (CR 113.7a: the source as it was). A source
 * that was face down or in a hidden zone stays unknown unless the viewer may see that very object now.
 */
export function knownSource(state: GameState, obj: GameObject, seat: Seat | null): { key: DefKey; name: string } | null {
  const lki = obj.stack?.sourceLki;
  if (!lki) return null;
  const source = obj.stack?.source;
  const now = source === null || source === undefined ? undefined : findObject(state, source);
  // An ability has no name of its own: one whose source is another ability names nothing
  // (its last known "name" would be that ability's source, which may be hidden).
  if (lki.kind === 'ability') return null;
  const wasPublic = !lki.faceDown && !HIDDEN_ZONES.includes(lki.zone);
  return wasPublic || (now !== undefined && canSee(state, now, seat)) ? { key: lki.def ?? '', name: lki.name } : null;
}

/** An ability not yet activated, of a card this viewer may not know. */
function hiddenSource(state: GameState, obj: GameObject, seat: Seat | null): boolean {
  const source = obj.stack?.source;
  const now = source === null || source === undefined ? undefined : findObject(state, source);
  return obj.stack?.complete === false && now !== undefined && !canSee(state, now, seat);
}

/** The ids of the objects this viewer may not know. A host asks for the events to send and for those to count: in one question (asking.ts) they are gathered once. */
const hiddenFrom = (state: GameState, lib: CardLibrary, viewer: Seat | null): ReadonlySet<string> => once(state, lib, 'hiddenFrom ' + viewer, () => {
  // What the view shows this seat, it may be told of: also the top card it may look at (CR 401.5).
  const sees = seesHere(state, lib, viewer);
  return new Set(Object.values(state.objects).filter((obj) => !sees(obj)).map((obj) => obj.id));
});

/**
 * The events a seat (null: a spectator) may be sent, safe to send: only the events visible to
 * it (events.visibleTo), and in them no id of an object that is hidden from it now. A public
 * event can name such an object: the new id of a card returned from a graveyard to a hand, a
 * fix that names a hand card. The card was public when the event happened, so the event stays,
 * but the id would let the seat follow the card inside the hidden zone, so it is blanked
 * ('' in place of an id, null where the field allows it, dropped from a list of ids).
 * state is the state after the action that made the events. Pure; the events are not changed.
 * keys: 'kept' leaves the key of the physical card in each move. Such events are for a host's own bookkeeping (which of a
 * seat's cards was cast, which is a token) and are never sent to anyone.
 */
export function eventsFor(state: GameState, lib: CardLibrary, seat: Seat | null, events: readonly GameEvent[], keys: 'sent' | 'kept' = 'sent'): GameEvent[] {
  const viewer = viewerSeat(state, seat);
  const hidden = hiddenFrom(state, lib, viewer);
  const out: GameEvent[] = [];
  for (const ev of events) {
    if (!visibleTo(ev, viewer)) continue;
    // `was` is the log's own note of the moment; clients are sent the lines made from it instead.
    let sent = ev;
    if (ev.was) {
      sent = { ...ev };
      delete sent.was;
    }
    if (keys === 'sent' && sent.e.k === 'zone') sent = keyless(state, sent, sent.e);
    out.push(hidden.size === 0 ? sent : (scrub(sent, hidden, null) as GameEvent));
  }
  return out;
}

/**
 * A move without the key of the physical card, which stays the same in every zone: with it a seat could tell that the card now
 * cast face down is the one that went back to that hand earlier (CR 400.7, 708.5). Only a commander on its way out of the
 * command zone, which everybody sees, keeps it: a client counts its casts by it (CR 903.8).
 */
function keyless(state: GameState, ev: GameEvent, e: Extract<GameEvent['e'], { k: 'zone' }>): GameEvent {
  if (e.card === null && e.lki.card === null) return ev;
  if (e.from === 'command' && e.card !== null && state.cards[e.card]?.commander === true) return ev;
  return { ...ev, e: { ...e, card: null, lki: { ...e.lki, card: null } } };
}

/** A copy of value without the hidden ids; the same value when it holds none. */
function scrub(value: unknown, hidden: ReadonlySet<string>, key: string | null): unknown {
  if (typeof value === 'string') return hidden.has(value) ? (key === 'new' ? null : '') : value;
  if (typeof value !== 'object' || value === null) return value;
  if (Array.isArray(value)) {
    let changed = false;
    const list: unknown[] = [];
    for (const item of value) {
      if (typeof item === 'string' && hidden.has(item)) { changed = true; continue; }
      const next = scrub(item, hidden, null);
      if (next !== item) changed = true;
      list.push(next);
    }
    return changed ? list : value;
  }
  let copy: Record<string, unknown> | null = null;
  for (const [k, v] of Object.entries(value)) {
    const next = scrub(v, hidden, k);
    if (next !== v) (copy ??= { ...(value as Record<string, unknown>) })[k] = next;
  }
  return copy ?? value;
}

/** A seat at the table, or null for anyone else. */
export function viewerSeat(state: GameState, seat: Seat | null): Seat | null {
  return seat !== null && Number.isInteger(seat) && seat >= 0 && seat < state.seats ? seat : null;
}

/** The least understood of a list of confidences; 'understood' when there is none. */
function leastOf(list: readonly Confidence[]): Confidence {
  return list.reduce<Confidence>((a, b) => minConfidence(a, b), 'understood');
}

/** The card definition an object shows, as the view names it: its card's, its token's, or none. */
function defKeyOf(state: GameState, obj: GameObject): DefKey | null {
  if (obj.card !== null) return state.cards[obj.card]?.def ?? null;
  // A copy of a spell shows the card it copies (CR 707.10).
  return obj.tokenDef?.def ?? obj.stack?.copy?.def ?? null;
}

function readingOf(lib: CardLibrary, key: DefKey): ReadingView | null {
  const def = findDef(lib, key);
  if (!def) return null;
  const lines = def.faces.flatMap((face) => face.abilities.map((ab) => ({ text: ab.span.text, conf: ab.conf, reads: null })));
  return { name: def.name, conf: leastOf(lines.map((l) => l.conf)), lines };
}

function attackerTarget(combat: CombatState | null, id: ObjId): Target | null {
  const a = combat?.attackers.find((x) => x.id === id);
  return a ? clone(a.target) : null;
}

/** Only asked at 0 life or less, where it matters (CR 704.5a). */
function keptAlive(state: GameState, lib: CardLibrary, p: GameState['players'][number]): { keptAliveBy?: string } {
  const by = p.life <= 0 && p.status === 'playing' ? loseStoppedBy(state, lib, p.seat) : null;
  return by === null ? {} : { keptAliveBy: by };
}

// A view only looks: what it asks about a permanent more than once is worked out once (asking.ts).
export const viewFor: ViewModule['viewFor'] = (state, lib, seat) => whileAsking(state, lib, () => viewNow(state, lib, seat));

function dungeonView(at: NonNullable<GameState['players'][number]['dungeon']>): { name: string; room: string; text: string; next: { name: string; text: string }[] } {
  const rooms = DUNGEONS[at.name];
  const says = (i: number): { name: string; text: string } => ({ name: rooms[i]?.name ?? '', text: rooms[i]?.text ?? '' });
  const { name: room, text } = says(at.room);
  return { name: at.name, room, text, next: (rooms[at.room]?.to ?? []).map(says) };
}

const viewNow: ViewModule['viewFor'] = (state, lib, seat) => {
  const viewer = viewerSeat(state, seat);
  // CR 401.5: "you may look at the top card of your library any time" shows that card to that seat, and to nobody else (castWays.ts).
  const sees = seesHere(state, lib, viewer);
  const myActions: ActionHint[] = viewer === null ? [] : clone(legalActions(state, lib, viewer));
  const usable = new Set<string>();
  for (const hint of myActions) {
    const a = hint.action;
    if (a.t === 'activate' || a.t === 'manaAbility') usable.add(a.obj + '#' + a.ability);
  }
  const readings: Record<DefKey, ReadingView> = {};
  const combat = state.turn.combat;
  // Which permanent each exiled card was exiled with (linked.ts, CR 607.2a).
  const withWhat = exiledWith(state);

  const rulesOf = (obj: GameObject): ObjectRulesView | null => {
    if (obj.kind === 'ability' || obj.kind === 'emblem') return null;
    const d = charsOnBoard(state, lib, obj.id);
    const attacking = attackerTarget(combat, obj.id);
    // Said only where it is not its power: by its toughness, or none at all.
    const hits = attacking === null ? null : combatDamageOf(state, lib, d);
    const pair = (p: number | null, t: number | null): [number, number] | null => (p !== null && t !== null ? [p, t] : null);
    return {
      name: d.name,
      types: [...d.types],
      subtypes: [...d.subtypes],
      supertypes: [...d.supertypes],
      colors: [...d.colors],
      pt: pair(d.power, d.toughness),
      basePt: pair(d.basePower, d.baseToughness),
      loyalty: d.loyalty,
      damage: obj.damage,
      // CR 302.6, 702.10: a creature that came under control since its controller's turn began, without haste.
      sick: obj.zone === 'battlefield' && hasType(d, 'creature') && isSummoningSick(state, obj) && !hasKeyword(d, 'haste'),
      commander: d.commander,
      token: obj.kind === 'token',
      attacking,
      ...(hits === null || hits === Math.max(0, d.power ?? 0) ? {} : { assigns: hits }),
      blocking: [...(combat?.blockers.find((b) => b.id === obj.id)?.blocking ?? [])],
      attachedTo: obj.attachedTo ? clone(obj.attachedTo) : null,
      keywords: [...d.keywords],
      conf: leastOf(d.abilities.map((a) => a.ir.conf)),
      abilities: d.abilities.map((a, i) => ({ i, text: ownWords(a.ir.span.text, d), conf: a.ir.conf, usable: usable.has(obj.id + '#' + i) })),
      partial: d.partial,
      // CR 707.2: what a permanent is a copy of is as public as the permanent.
      ...(obj.zone === 'battlefield' && isCopying(state, obj) ? { copy: true as const } : {}),
      ...marked(state, lib, obj),
    };
  };

  /** Adds the reading of a card the viewer can see (CR 712.4: both faces of a card it may look at). */
  const noteReading = (key: DefKey | null): void => {
    if (key === null || Object.hasOwn(readings, key)) return;
    const reading = readingOf(lib, key);
    if (reading) readings[key] = reading;
  };

  /** A card written in two parts (split, adventurer, omen, preparation) is named to the client by its whole name: the one its owner's database has the picture under. */
  const wholeCard = (key: DefKey | null, name: string): { name: string; face: 'front' } | null => {
    const def = key === null || key === '' ? undefined : findDef(lib, key);
    return def?.two !== undefined && def.faces.some((f) => f.name === name) ? { name: def.name, face: 'front' } : null;
  };
  const sourceOf = (key: DefKey | null, name: string): NonNullable<StackItemView['source']> => {
    const whole = wholeCard(key, name);
    return whole ? { key: key ?? '', name: whole.name, part: name } : { key: key ?? '', name };
  };

  /** What lies under a merged permanent (canSeePart). */
  const partView = (obj: GameObject, part: MergedPart, known: boolean): NonNullable<ObjectView['under']>[number] => {
    const alone = partAlone(obj, part);
    if (!canSeePart(state, obj, part, viewer, known)) return null;
    const values = printedValues(state, lib, alone);
    const key = defKeyOf(state, alone);
    noteReading(key);
    return values ? { key: key ?? '', name: wholeCard(key, values.name)?.name ?? values.name, face: part.face, ...(part.faceDown ? { faceDown: true as const } : {}) } : null;
  };

  const objectView = (obj: GameObject): ObjectView => {
    const known = sees(obj);
    const values = known ? printedValues(state, lib, obj) : null;
    const key = known ? defKeyOf(state, obj) : null;
    noteReading(key);
    const card = known && obj.card !== null ? state.cards[obj.card] : undefined;
    // A token that is still what it was made as (not a copy of something else, CR 707): the
    // card-database entry it is, and its own values, so a client can find its picture.
    const token = known && obj.kind === 'token' && obj.tokenDef && !obj.copyOf ? obj.tokenDef : null;
    const entry = token?.def ? findDef(lib, token.def) : undefined;
    const stat = (s: { n: number; star: boolean } | null): string => (s === null ? '' : s.star ? '*' : String(s.n));
    const made: TokenPrint | null = token ? {
      supertypes: [...token.values.supertypes], types: [...token.values.types], subtypes: [...token.values.subtypes], colors: [...token.values.colors],
      pt: token.values.power !== null && token.values.toughness !== null ? stat(token.values.power) + '/' + stat(token.values.toughness) : null,
      text: token.values.abilities.map((a) => ownWords(a.span.text, { kind: 'token', types: token.values.types })),
    } : null;
    return {
      id: obj.id,
      kind: obj.kind,
      zone: obj.zone,
      owner: obj.owner,
      // Only the battlefield has control-changing effects (CR 108.4, 613.1b).
      controller: obj.zone === 'battlefield' ? charsOnBoard(state, lib, obj.id).controller : obj.controller,
      // A token without a definition of its own has no key: '' says so.
      def: values ? { key: key ?? '', ...(wholeCard(key, values.name) ?? { name: values.name, face: obj.status.flipped && values.lower ? 'back' : obj.face }), ...(entry && entry.isToken && entry.name !== values.name ? { entry: entry.name } : {}), ...(made ? { made } : {}) } : null,
      // Only commanders: a stable key on any other card would link it across hidden zones (CR 400.7).
      card: card?.commander ? card.key : known ? commanderKeys(state, obj.pile ? { ...obj, pile: obj.pile.filter((part) => partView(obj, part, known) !== null) } : obj)[0] ?? null : null,
      ...(obj.pile ? { under: obj.pile.map((part) => partView(obj, part, known)) } : {}),
      tapped: obj.status.tapped,
      faceDown: obj.status.faceDown,
      ...(obj.many === undefined ? {} : { many: obj.many }),
      counters: { ...obj.counters },
      ...(obj.protector !== undefined && obj.zone === 'battlefield' ? { protector: obj.protector } : {}),
      // CR 614.12: a choice made as it entered is public for a permanent the viewer may know.
      ...(values && obj.zone === 'battlefield' && hasChoice(chosenOf(obj)) ? { chosen: chosenOf(obj) } : {}),
      rules: values ? rulesOf(obj) : null,
      ...(obj.zone === 'exile' && withWhat[obj.id] !== undefined ? { exiledWith: withWhat[obj.id] as ObjId } : {}),
    };
  };

  const visibleTarget = (t: Target): boolean => {
    if ('player' in t) return true;
    const obj = findObject(state, t.obj);
    return obj !== undefined && sees(obj);
  };

  const stackView = (obj: GameObject): StackItemView | null => {
    const s = obj.stack;
    if (!s) return null;
    // That a face-down permanent can be turned up is its controller's to know until it is (CR 708.5; cloak.ts).
    // So is which card of a hand is foretold: the words of the ability would tell it (CR 702.143a).
    if (s.ability?.kind === 'activated' && (s.ability.special?.k === 'turnUp' || s.ability.special?.k === 'foretell') && obj.controller !== viewer) return null;
    let source: StackItemView['source'] = null;
    let text = s.text;
    let { confidence } = s;
    if (s.kind === 'spell') {
      // CR 601.2a: a spell is public once it is on the stack, unless it was cast face down (CR 708.4).
      if (sees(obj)) {
        const values = printedValues(state, lib, obj);
        const key = defKeyOf(state, obj);
        noteReading(key);
        if (values) source = sourceOf(key, values.name);
      } else text = '';
    } else {
      const from = knownSource(state, obj, viewer);
      source = from && sourceOf(from.key, from.name);
      text = namedWords(text, from?.name ?? 'this permanent');
      // An ability of a card in a hand whose cost is still being paid can be taken back (CR 602.2, 734.1): until it is activated its words would tell the card.
      if (hiddenSource(state, obj, viewer)) { text = ''; confidence = 'understood'; }
    }
    return {
      id: obj.id,
      ...(obj.many === undefined ? {} : { many: obj.many }),
      kind: s.kind,
      controller: obj.controller,
      source,
      text,
      targets: s.targets.map((list) => list.filter(visibleTarget).map((t) => clone(t))),
      x: s.x,
      modes: [...s.modes],
      confidence,
      inProgress: !s.complete,
      ...(obj.kind === 'spellCopy' && !s.left ? { copy: true as const } : {}),
    };
  };

  const players: PlayerView[] = state.players.map((p) => ({
    seat: p.seat,
    life: p.life,
    poison: p.poison,
    counters: { ...p.counters },
    status: p.status,
    lossReason: p.lossReason,
    handCount: zoneList(state, 'hand', p.seat).length,
    libraryCount: zoneList(state, 'library', p.seat).length,
    // CR 106.4: mana pools are public.
    pool: p.pool.map((u) => ({ type: u.type, snow: u.snow, restricted: u.restriction !== null })),
    landsPlayed: p.landsPlayed,
    landDrops: p.landDrops,
    commanderDamage: { ...p.commanderDamage },
    commanderTax: Object.fromEntries(Object.values(state.cards).filter((c) => c.commander && c.owner === p.seat).map((c) => [c.key, tax(state, c.key)])),
    mulligans: p.mulligans,
    kept: p.kept,
    ...keptAlive(state, lib, p),
    // Designations and emblems are public (CR 726.1, 702.131c, 114.1).
    ...(monarchOf(state) === p.seat ? { monarch: true as const } : {}),
    ...(initiativeOf(state) === p.seat ? { initiative: true as const } : {}),
    ...(p.dungeon ? { dungeon: dungeonView(p.dungeon) } : {}),
    ...(p.dungeons ? { dungeonsDone: [...p.dungeons] } : {}),
    ...(p.speed !== undefined ? { speed: p.speed } : {}),
    ...(hasBlessing(state, p.seat) ? { blessing: true as const } : {}),
    ...(hasStory(state, p.seat) ? { story: true as const } : {}),
    ...(emblemsOf(state, p.seat).length > 0 ? { emblems: emblemsOf(state, p.seat).map((o) => ({ id: o.id, text: emblemText(o) })) } : {}),
    stops: p.seat === viewer ? clone(p.stops) : null,
    ...(p.seat === viewer && p.passStop ? { passStop: clone(p.passStop) } : {}),
  }));

  const revealed: ObjectView[] = [];
  for (const zone of HIDDEN_ZONES) {
    for (let s = 0; s < state.seats; s++) {
      if (zone === 'hand' && s === viewer) continue;
      for (const obj of objectsIn(state, zone, s)) if (sees(obj)) revealed.push(objectView(obj));
    }
  }

  const myPrompt = viewer === null ? null : openPrompts(state, viewer)[0] ?? null;
  const loop = viewer === null ? null : loopOffer(state, viewer);

  return {
    v: state.v,
    viewer,
    stage: state.stage,
    result: state.result ? clone(state.result) : null,
    turn: {
      number: state.turn.number, active: state.turn.active, step: state.turn.step, priority: state.turn.priority,
      ...(state.turn.held !== undefined ? { held: state.turn.held } : {}),
      ...(state.turn.offset !== undefined ? { offset: state.turn.offset } : {}),
      ...(state.turn.extra || state.turn.extraPhase ? { extra: { ...(state.turn.extra ? { turn: true as const } : {}), ...(state.turn.extraPhase ? { phase: true as const } : {}) } } : {}),
    },
    ...(state.dayNight ? { dayNight: state.dayNight } : {}),
    players,
    battlefield: objectsIn(state, 'battlefield').map(objectView),
    ...(state.phased ? { phased: state.phased.flatMap((p) => { const o = findObject(state, p.id); return o ? [{ ...objectView(o), controller: p.seat }] : []; }) } : {}),
    exile: objectsIn(state, 'exile').map(objectView),
    command: objectsIn(state, 'command').map(objectView),
    graveyards: state.players.map((p) => objectsIn(state, 'graveyard', p.seat).map(objectView)),
    stack: [...objectsIn(state, 'stack')].reverse().map(stackView).filter((x): x is StackItemView => x !== null),
    hand: viewer === null ? [] : objectsIn(state, 'hand', viewer).map(objectView),
    revealed,
    combat: combat ? clone(combat) : null,
    myPrompt: myPrompt ? clone(myPrompt) : null,
    waiting: clone(waitingOn(state)),
    ...(loop ? { loop } : {}),
    myActions,
    readings,
  };
};
