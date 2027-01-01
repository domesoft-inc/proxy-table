// Instructions that are one sentence long each but ask several players in turn, so each is a step of
// its own: what was answered so far is kept in the step's memo between questions.
import { tuck } from './tuck.js';
import { leftAs } from './context.js';
import { keepsTheirHand, lifeLocked } from '../playerRules.js';
import { stamp } from '../state.js';
import { partnerOf } from '../filterMore.js';
import { emit } from '../events.js';
import { grantCast } from '../castWays.js';
import { findObject } from '../state.js';
import { bentAll } from '../bends.js';
import { makePrompt } from '../agenda.js';
import { chars } from '../characteristics.js';
import { searchedCards, searchForbidden } from '../playerRules.js';
import type { Answer } from '../prompts.js';
import type { StepIR, TokenSpec } from '../ir.js';
import { changeCounters } from './counters.js';
import { putCounters } from '../replaceTasks.js';
import type { ObjId, Seat } from '../state.js';
import { COLORS, hasType, zoneList } from '../state.js';
import * as zones from '../zones.js';
import { noteSearch } from './acted.js';
import type { Out, QStep, Run, StepOf } from './context.js';
import { MANUAL, addEffect, askFor, chosenOf, derivedOf, moveAll, movedTo, objectsOf, players, quantity, showTo, topOf } from './context.js';
import { pay } from '../costs.js';
import { getObject, opponentsOf, playerOf } from '../state.js';
import { cantBeMadeToSacrifice } from '../playerRules.js';

const memoOf = <T extends object>(run: Run, start: T): T => {
  const kept = run.memo.scr;
  if (typeof kept === 'object' && kept !== null && !Array.isArray(kept)) return kept as unknown as T;
  run.memo.scr = start as never;
  return start;
};

const pick = (run: Run, seat: Seat, from: ObjId[], min: number, max: number, text: string, answersDefault: ObjId[]): Out =>
  askFor(run, makePrompt(run.state, {
    seat, for: run.self ?? run.obj.id, title: 'choosing cards', private: true,
    body: { k: 'chooseObjects', from, min, max, text },
    default: { k: 'chooseObjects', objs: answersDefault },
  }));

const COLOR_WORD: Readonly<Record<string, string>> = { W: 'white', U: 'blue', B: 'black', R: 'red', G: 'green' };

export function vault(run: Run, _step: StepOf<'vault'>, answers: Answer[] | null): Out {
  const { state, lib } = run;
  const kept = memoOf<{ last: ObjId[] | null }>(run, { last: null });
  for (;;) {
    const top = kept.last ?? topOf(state, run.you, 5);
    if (top.length === 0) return 'next';
    if (!kept.last) {
      // CR 119.4: life can only be paid while there is that much.
      const again = playerOf(state, run.you).life >= 1 && !lifeLocked(state, lib, run.you, 'lose', 'payment');
      if (!answers) {
        showTo(state, top, [run.you]);
        return pick(run, run.you, top, 0, again ? top.length : 0, again ? 'To pay 1 life and look at the next cards, choose all of these in the order they go to the bottom. To keep these, choose none.' : 'These are the cards you keep.', []);
      }
      const chosen = [...new Set(chosenOf(answers, 0))].filter((id) => top.includes(id));
      answers = null;
      if (again && chosen.length === top.length) {
        pay(state, run.you, 1);
        tuck(run, chosen, 'bottom');
        continue;
      }
      kept.last = top;
    }
    if (!answers && top.length > 1) return pick(run, run.you, top, top.length, top.length, 'Choose the cards in the order they go on top of your library: the first chosen is the top card.', top);
    const order = answers ? [...new Set(chosenOf(answers, 0))].filter((id) => top.includes(id)) : top;
    const cards = [...order, ...top.filter((id) => !order.includes(id))].map((id) => getObject(state, id).card);
    zones.shuffleLibrary(state, lib, run.you);
    for (const card of cards.reverse()) {
      const now = zoneList(state, 'library', run.you).find((id) => getObject(state, id).card === card);
      if (now) moveAll(run, [now], 'library', 'effect', { pos: 'top' });
    }
    return 'next';
  }
}

export function colorShield(run: Run, step: StepOf<'colorShield'>, answers: Answer[] | null): Out {
  if (objectsOf(run, step.what).length === 0) return 'next';
  if (!answers) {
    return askFor(run, makePrompt(run.state, {
      seat: run.you, for: run.self ?? run.obj.id, title: 'choosing a color',
      body: { k: 'chooseColor', options: [...COLORS], text: 'Choose a color.' }, default: { k: 'chooseColor', color: 'W' },
    }));
  }
  const color = answers[0]?.k === 'chooseColor' ? answers[0].color : 'W';
  return [
    ...(step.becomes ? [{ op: 'become' as const, what: step.what, mods: [{ layer: '5' as const, modify: { k: 'setColors' as const, colors: [color] } }], dur: 'untilEOT' as const }] : []),
    { op: 'grant', what: step.what, dur: 'untilEOT', abilities: [
      ...(step.plain ? [] : [{ kind: 'keyword' as const, kw: 'toxic' as const, n: 1, conf: 'understood' as const, span: { line: 0, from: 0, to: 0, text: '' } }]),
      { kind: 'static', conf: 'understood', span: { line: 0, from: 0, to: 0, text: '' }, mods: [{ rule: { k: 'objectCant', affected: { t: 'self' }, what: 'beTargeted', by: { who: 'opponents', colors: [color] } } }] },
    ] },
    ...(step.blocks === false ? [] : [{ op: 'combatRule' as const, what: step.what, rule: { k: 'cantBeBlockedBy' as const, by: { types: ['creature' as const], colors: [color] } }, dur: 'untilEOT' as const }]),
  ];
}

export function splitCopy(run: Run, _step: StepOf<'splitCopy'>): Out {
  // The creature the words are about, which need not be the source: "whenever another creature you control dies ...".
  const had = derivedOf(run, { t: 'it' })?.counters['+1/+1'] ?? 0;
  if (had < 2) return 'next';
  run.memo.them = objectsOf(run, { t: 'it' });
  return [{ op: 'delayed', when: { ev: 'step', step: 'end', whose: 'each' }, body: { steps: [
    { op: 'token', spec: { colors: [], supertypes: [], types: [], subtypes: [], abilities: [], copyOf: { t: 'it' } }, n: 1, enters: { kind: '+1/+1', n: Math.floor(had / 2) } },
  ] } }];
}

export function blightToll(run: Run, step: StepOf<'blightToll'>, answers: Answer[] | null): Out {
  const { state, lib } = run;
  const foes = opponentsOf(state, run.you);
  const at = step.at ?? 0;
  // Counted once, before anybody gives anything up.
  const counters = step.n ?? derivedOf(run, step.on)?.counters.blight ?? 0;
  const seat = foes[at % Math.max(1, foes.length)];
  if (seat === undefined || at >= counters * foes.length) return 'next';
  const permanents = state.zones.battlefield.filter((id) => chars(state, lib, id).controller === seat && !chars(state, lib, id).types.includes('land') && !cantBeMadeToSacrifice(state, lib, id));
  const from = [...permanents, ...zoneList(state, 'hand', seat)];
  const on: QStep = { op: 'blightToll', on: step.on, at: at + 1, n: counters };
  if (from.length > 0 && !answers) return pick(run, seat, from, 0, 1, 'Choose a permanent to sacrifice or a card to discard, or choose nothing to lose 4 life.', []);
  const chosen = answers ? chosenOf(answers, 0).find((id) => from.includes(id)) : undefined;
  if (chosen === undefined) return [{ op: '_setPlayer', seat }, { op: 'loseLife', who: 'thatPlayer', n: 4 }, on];
  moveAll(run, [chosen], 'graveyard', permanents.includes(chosen) ? 'sacrifice' : 'discard');
  return [on];
}

export function transformIfAllBent(run: Run, _step: StepOf<'transformIfAllBent'>): Out {
  return bentAll(run.state, run.you) ? [{ op: 'transform', what: { t: 'self' } }] : 'next';
}

export function returnPaidWith(run: Run, step: StepOf<'returnPaidWith'>): Out {
  const bindings = run.st.bindings;
  if (step.now) {
    const ids = Object.entries(bindings).flatMap(([name, b]) => (name.startsWith('paidWith') && 'obj' in b ? [b.obj] : []));
    moveAll(run, ids.filter((id) => findObject(run.state, id)?.zone === 'exile'), 'battlefield', 'effect', { tapped: true });
    return 'next';
  }
  // The cards exiled to pay, by the ids they have in exile; the permanent the ability is on stays there.
  run.st.paid.exiled.filter((id) => id !== run.st.source).forEach((id, i) => {
    const now = movedTo(run, id);
    if (now && now.zone === 'exile') bindings['paidWith' + i] = { obj: now.id };
  });
  return [{ op: 'delayed', when: { ev: 'leaves' }, watch: 'object', on: { t: 'it' }, body: { steps: [{ op: 'returnPaidWith', now: true }] } }];
}

export function warpExile(run: Run, step: StepOf<'warpExile'>): Out {
  const here = objectsOf(run, step.what).filter((id) => findObject(run.state, id)?.zone === 'battlefield');
  for (const id of moveAll(run, here, 'exile', 'effect')) {
    const card = findObject(run.state, id);
    if (card?.kind === 'card') grantCast(run.state, [id], card.owner, 'permanent', { laterTurn: true, spellsOnly: true });
  }
  return 'next';
}

export function pair(run: Run, step: StepOf<'pair'>, answers: Answer[] | null): Out {
  const { state, lib } = run;
  const self = run.st.source;
  if (self === null) return 'next';
  const can = (id: ObjId): boolean => {
    if (findObject(state, id)?.zone !== 'battlefield' || partnerOf(state, id) !== null) return false;
    const d = chars(state, lib, id);
    return d.controller === run.you && d.types.includes('creature');
  };
  const from = (step.withIt ? objectsOf(run, { t: 'it' }) : state.zones.battlefield).filter((id) => id !== self && can(id));
  if (!can(self) || from.length === 0) return 'next';
  if (!answers) return pick(run, run.you, from, 0, 1, 'You may pair ' + chars(state, lib, self).name + ' with one of these.', []);
  const chosen = chosenOf(answers, 0).find((id) => from.includes(id));
  if (chosen !== undefined) {
    getObject(state, self).paired = { with: chosen, seat: run.you };
    getObject(state, chosen).paired = { with: self, seat: run.you };
    emit(state, 'public', { k: 'note', text: chars(state, lib, self).name + ' is paired with ' + chars(state, lib, chosen).name + '.' });
  }
  return 'next';
}

export function stationCharge(run: Run, _step: StepOf<'stationCharge'>): Out {
  const { state, lib } = run;
  // The creature as it is, or as it last was if it has left (CR 608.2h).
  const power = run.st.paid.tapped.filter((id) => id !== run.st.source).reduce((sum, id) => sum + ((findObject(state, id) ? chars(state, lib, id).power : leftAs(state, id)?.power) ?? 0), 0);
  return power > 0 ? [{ op: 'counters', kind: 'charge', n: power, on: { t: 'self' } }] : 'next';
}

export function animate(run: Run, step: StepOf<'animate'>): Out {
  const { state } = run;
  const self = run.st.source === null ? undefined : findObject(state, run.st.source);
  const entry = step.tapped ? { controller: run.you, tapped: true } : { controller: run.you };
  if (step.what) {
    // An enchantment that becomes an Aura on the creature it puts onto the battlefield; with nothing to attach to it goes (CR 303.4c, 704.5m).
    const [target] = objectsOf(run, step.what);
    if (!self || self.zone !== 'battlefield' || target === undefined) return 'next';
    addEffect(run, '4', [self.id], { k: 'addTypes', supertypes: [], types: [], subtypes: ['Aura'] }, 'permanent');
    const got = moveAll(run, [target], 'battlefield', 'effect', entry)[0];
    if (got === undefined) return 'next';
    self.enchantsPut = got;
    self.attachedTo = { obj: got };
    self.timestamp = stamp(state);
    emit(state, 'public', { k: 'attach', obj: self.id, to: { obj: got } });
    run.memo.them = [got];
    return 'next';
  }
  // "If it's on the battlefield": the Aura, still on a card in a graveyard.
  if (!self || self.zone !== 'battlefield' || !self.attachedTo || !('obj' in self.attachedTo)) return 'next';
  const card = findObject(state, self.attachedTo.obj);
  if (!card || card.zone !== 'graveyard') return 'next';
  const put = moveAll(run, [card.id], 'battlefield', 'effect', entry)[0];
  if (put === undefined) return 'next';
  self.enchantsPut = put;
  delete self.onGraveyard;
  self.attachedTo = { obj: put };
  self.timestamp = stamp(state);
  emit(state, 'public', { k: 'attach', obj: self.id, to: { obj: put } });
  run.memo.them = [put];
  return 'next';
}

/** The X of the cost was fixed as the ability was activated (casting.ts): nothing left to do. */
export function xOfExiled(_run: Run, _step: StepOf<'xOfExiled'>): Out {
  return 'next';
}

/** "Exile the top card of each player's library with a collection counter on it." */
export function collectTops(run: Run, step: StepOf<'collectTops'>): Out {
  const { state } = run;
  const tops = players(run, 'eachPlayer').flatMap((s) => zoneList(state, 'library', s).slice(-1));
  const made = moveAll(run, tops, 'exile', 'effect');
  for (const id of made) {
    const card = state.objects[id];
    if (!card || card.zone !== 'exile') continue;
    changeCounters(state, { obj: id }, step.counter, 1, run.you, run.self ?? undefined);
    card.exiledBy = run.you;
  }
  run.memo.them = made;
  return 'next';
}

/**
 * "Otherwise, you may put a face-up exiled card they own into their graveyard": only when nothing
 * was discarded just before. "They" is the player the spell targets.
 */
export function exiledToGrave(run: Run, _step: StepOf<'exiledToGrave'>, answers: Answer[] | null): Out {
  const { state } = run;
  if (run.memo.them.length > 0 && !answers) return 'next';
  const whom = run.st.targets.flat().find((t) => 'player' in t);
  if (!whom || !('player' in whom)) return 'next';
  if (!answers) {
    // Exile is one zone for everybody: only the cards that player owns.
    const from = zoneList(state, 'exile', whom.player).filter((id) => state.objects[id]?.owner === whom.player && !state.objects[id]?.status.faceDown);
    return from.length === 0 ? 'next' : pick(run, run.you, from, 0, 1, 'You may put one of these exiled cards into their graveyard.', []);
  }
  run.memo.them = moveAll(run, chosenOf(answers, 0).slice(0, 1), 'graveyard', 'effect');
  return 'next';
}

/** "Each player reveals their hand, chooses one card of each color from it, then discards all other nonland cards." */
export function keepOnePerColor(run: Run, _step: StepOf<'keepOnePerColor'>, answers: Answer[] | null): Out {
  const { state, lib } = run;
  const order = players(run, 'eachPlayer');
  const memo = memoOf(run, { at: 0, color: 0, kept: [] as ObjId[] });
  if (memo.at === 0 && memo.color === 0 && !answers) showTo(state, order.flatMap((s) => zoneList(state, 'hand', s)), 'all');
  if (answers) {
    memo.kept.push(...chosenOf(answers, 0).slice(0, 1));
    memo.color += 1;
  }
  for (; memo.at < order.length; memo.at += 1, memo.color = 0) {
    const seat = order[memo.at] as Seat;
    for (; memo.color < COLORS.length; memo.color += 1) {
      const color = COLORS[memo.color] as string;
      const of = zoneList(state, 'hand', seat).filter((id) => (chars(state, lib, id).colors as readonly string[]).includes(color));
      if (of.length === 0) continue;
      if (of.length === 1) { memo.kept.push(of[0] as ObjId); continue; }
      return pick(run, seat, of, 1, 1, 'Choose a ' + COLOR_WORD[color] + ' card to keep.', of.slice(0, 1));
    }
  }
  const gone = order.flatMap((s) => (keepsTheirHand(state, lib, s, run.you) ? [] : zoneList(state, 'hand', s)).filter((id) => !memo.kept.includes(id) && !hasType(chars(state, lib, id), 'land')));
  run.memo.them = moveAll(run, gone, 'graveyard', 'discard');
  return 'next';
}

const landsIn = (run: Run, seat: Seat): ObjId[] =>
  searchedCards(run.state, run.lib, seat, seat).filter((id) => hasType(chars(run.state, run.lib, id), 'land'));

/** Cards with different names, the first of each name kept. */
function distinctNames(run: Run, ids: readonly ObjId[]): ObjId[] {
  const seen = new Set<string>();
  return ids.filter((id) => {
    const name = chars(run.state, run.lib, id).name.toLowerCase();
    if (seen.has(name)) return false;
    seen.add(name);
    return true;
  });
}

/**
 * "Search your library for up to four land cards with different names and reveal them. An opponent
 * chooses two of those cards. Put the chosen cards into your graveyard and the rest onto the
 * battlefield tapped, then shuffle."
 */
export function opponentSplits(run: Run, _step: StepOf<'opponentSplits'>, answers: Answer[] | null): Out {
  const { state, lib } = run;
  const you = run.you;
  const memo = memoOf(run, { stage: 0, found: [] as ObjId[], foe: null as Seat | null });
  const finish = (graveyard: ObjId[]): Out => {
    moveAll(run, graveyard, 'graveyard', 'effect');
    run.memo.them = moveAll(run, memo.found.filter((id) => !graveyard.includes(id)), 'battlefield', 'effect', { controller: you, tapped: true });
    zones.shuffleLibrary(state, lib, you);
    return 'next';
  };
  if (searchForbidden(state, lib, you, you)) return finish([]);
  if (memo.stage === 0) {
    const lands = landsIn(run, you);
    if (!answers) {
      const library = searchedCards(state, lib, you, you);
      if (library.length === 0) return finish([]);
      // The whole library is looked at, and the question comes whatever is in it: that there is no land is the searcher's to know (CR 701.23a-b, 400.2).
      noteSearch(state, you);
      showTo(state, library, [you]);
      const most = Math.min(4, distinctNames(run, lands).length);
      return pick(run, you, lands, 0, most, most === 0 ? 'No card in your library can be chosen.' : 'Choose up to four land cards with different names.', distinctNames(run, lands).slice(0, 4));
    }
    memo.found = distinctNames(run, chosenOf(answers, 0).filter((id) => lands.includes(id))).slice(0, 4);
    showTo(state, memo.found, 'all');
    memo.stage = 1;
    answers = null;
  }
  const foes = players(run, 'eachOpponent');
  if (memo.found.length === 0 || foes.length === 0) return finish([]);
  if (memo.stage === 1) {
    if (foes.length === 1) memo.foe = foes[0] as Seat;
    else if (!answers) return askFor(run, makePrompt(state, { seat: you, for: run.self ?? run.obj.id, title: 'choosing an opponent', body: { k: 'choosePlayer', options: foes, text: 'Which opponent chooses two of the cards?' }, default: { k: 'choosePlayer', seat: foes[0] as Seat } }));
    else memo.foe = answers[0]?.k === 'choosePlayer' && foes.includes(answers[0].seat) ? answers[0].seat : (foes[0] as Seat);
    memo.stage = 2;
    answers = null;
  }
  const n = Math.min(2, memo.found.length);
  if (!answers) return pick(run, memo.foe as Seat, memo.found, n, n, 'Choose ' + n + ' cards to put into the graveyard.', memo.found.slice(0, n));
  return finish(chosenOf(answers, 0).filter((id) => memo.found.includes(id)).slice(0, n));
}

/**
 * "Search your library for a land card and put it onto the battlefield. Each opponent may search
 * their library for a land card and put it onto the battlefield. For each opponent who searches a
 * library this way, search your library for a land card and put it onto the battlefield. Then each
 * player who searched a library this way shuffles."
 */
export function temptingLands(run: Run, _step: StepOf<'temptingLands'>, answers: Answer[] | null): Out {
  const { state, lib } = run;
  const you = run.you;
  const foes = players(run, 'eachOpponent');
  // at: -1 is your first search, 0..n-1 the opponents, n your searches for those who did.
  const memo = memoOf(run, { at: -1, asked: false, searched: [] as Seat[] });
  const put = (seat: Seat, ids: ObjId[]): void => { moveAll(run, ids, 'battlefield', 'effect', { controller: seat }); };
  const hasLibrary = (seat: Seat): boolean => zoneList(state, 'library', seat).length > 0;
  const search = (seat: Seat, max: number): Out => {
    const lands = landsIn(run, seat);
    // Asked whatever is there: a library without a land is its owner's to know (CR 701.23b, 400.2).
    noteSearch(state, seat);
    showTo(state, searchedCards(state, lib, seat, seat), [seat]);
    return pick(run, seat, lands, 0, Math.min(max, lands.length), lands.length === 0 ? 'No card in your library can be chosen.' : max === 1 ? 'Choose a land card to put onto the battlefield.' : 'Choose up to ' + max + ' land cards to put onto the battlefield.', lands.slice(0, max));
  };
  if (memo.at === -1) {
    if (!searchForbidden(state, lib, you, you) && hasLibrary(you)) {
      if (!answers) return search(you, 1);
      put(you, chosenOf(answers, 0).slice(0, 1));
      answers = null;
    }
    memo.at = 0;
  }
  for (; memo.at < foes.length; memo.at += 1, memo.asked = false) {
    const seat = foes[memo.at] as Seat;
    if (searchForbidden(state, lib, seat)) continue;
    if (!memo.asked) {
      if (!answers) return askFor(run, makePrompt(state, { seat, for: run.self ?? run.obj.id, title: 'a tempting offer', body: { k: 'yesNo', text: 'Search your library for a land card and put it onto the battlefield?' }, default: { k: 'yesNo', yes: false } }));
      const said = answers[0];
      answers = null;
      if (said?.k !== 'yesNo' || !said.yes) continue;
      memo.searched.push(seat);
      memo.asked = true;
    }
    if (hasLibrary(seat)) {
      if (!answers) return search(seat, 1);
      put(seat, chosenOf(answers, 0).slice(0, 1));
      answers = null;
    }
  }
  const more = memo.searched.length;
  if (more > 0 && !searchForbidden(state, lib, you, you) && hasLibrary(you)) {
    if (!answers) return search(you, more);
    put(you, chosenOf(answers, 0).slice(0, more));
  }
  // Only a player who searched shuffles.
  for (const seat of [...(searchForbidden(state, lib, you, you) ? [] : [you]), ...memo.searched]) zones.shuffleLibrary(state, lib, seat);
  return 'next';
}

/** Says who "that player" is for the steps that follow. */
export function setPlayer(run: Run, step: StepOf<'_setPlayer'>): Out {
  run.st.bindings.player = { player: step.seat };
  return 'next';
}

const TREASURE: TokenSpec = { colors: [], supertypes: [], types: ['artifact'], subtypes: ['Treasure'], abilities: [], predefined: 'Treasure' };
const CITIZEN: TokenSpec = { colors: ['G', 'W'], supertypes: [], types: ['creature'], subtypes: ['Citizen'], power: 1, toughness: 1, abilities: [] };
const OFFERS = ['money', 'friends', 'secrets'] as const;

/**
 * "Each opponent chooses money, friends, or secrets", and what you and that player then each get:
 * a Treasure, a Citizen or a card.
 */
export function threeOffers(run: Run, _step: StepOf<'threeOffers'>, answers: Answer[] | null): Out {
  const { state } = run;
  const foes = players(run, 'eachOpponent');
  const memo = memoOf(run, { said: [] as number[] });
  if (answers) memo.said.push(answers[0]?.k === 'modes' ? answers[0].modes[0] ?? 0 : 0);
  const seat = foes[memo.said.length];
  if (seat !== undefined) {
    return askFor(run, makePrompt(state, {
      seat, for: run.self ?? run.obj.id, title: 'making a choice',
      body: { k: 'modes', min: 1, max: 1, texts: ['Money: you both create a Treasure', 'Friends: you both create a Citizen', 'Secrets: you both draw a card'] },
      default: { k: 'modes', modes: [0] },
    }));
  }
  const steps: StepIR[] = [];
  // All that chose money first, then friends, then secrets, as the instructions follow each other (CR 608.2c).
  OFFERS.forEach((offer, k) => {
    memo.said.forEach((pickOf, i) => {
      if ((OFFERS[pickOf] ? pickOf : 0) !== k) return;
      steps.push({ op: '_setPlayer', seat: foes[i] as Seat });
      for (const who of ['you', 'thatPlayer'] as const) {
        steps.push(offer === 'secrets' ? { op: 'draw', who, n: 1 } : { op: 'token', spec: offer === 'money' ? TREASURE : CITIZEN, n: 1, under: who });
      }
    });
  });
  return steps.length > 0 ? steps : 'next';
}

/** "Distribute three stun counters among any number of ...": the split is asked as the effect resolves. */
export function shareCounters(run: Run, step: StepOf<'shareCounters'>, answers: Answer[] | null): Out {
  const { state, lib } = run;
  const among = objectsOf(run, { t: 'each', filter: step.filter });
  const total = quantity(run, step.n);
  if (total === null) return MANUAL('Distribute the ' + step.kind + ' counters (the engine could not work out how many).');
  if (among.length === 0 || total <= 0) return 'next';
  if (!answers && among.length > 1) {
    return askFor(run, makePrompt(state, {
      seat: run.you, for: run.self ?? run.obj.id, title: 'sharing out counters',
      body: { k: 'divide', total, among: among.map((obj) => ({ obj })), min: 0 },
      default: { k: 'divide', amounts: among.map((_id, k) => (k === 0 ? total : 0)) },
    }));
  }
  const amounts = answers?.[0]?.k === 'divide' ? answers[0].amounts : [total];
  among.forEach((id, k) => { const n = amounts[k] ?? 0; if (n > 0) putCounters(state, lib, id, step.kind, n, run.you, 0, run.self ?? undefined); });
  return 'next';
}

/**
 * "Choose a player. They put two +1/+1 counters on a creature they control. Choose a second player
 * to draw a card. Then choose a third player to create two Treasure tokens." A different player each
 * time; with no one left to choose, that part does nothing. Each has what is theirs before the next
 * is chosen (CR 608.2c).
 */
export function threeGifts(run: Run, step: StepOf<'threeGifts'>, answers: Answer[] | null): Out {
  const { state } = run;
  const chosen = step.chosen ?? [];
  const options = players(run, 'eachPlayer').filter((s) => !chosen.includes(s));
  if (chosen.length > 2 || options.length === 0) return 'next';
  const text = ['Choose a player to put two +1/+1 counters on a creature of theirs.', 'Choose a second player to draw a card.', 'Choose a third player to create two Treasure tokens.'];
  if (!answers && options.length > 1) {
    return askFor(run, makePrompt(state, {
      seat: run.you, for: run.self ?? run.obj.id, title: 'choosing a player',
      body: { k: 'choosePlayer', options, text: text[chosen.length] as string },
      default: { k: 'choosePlayer', seat: options[0] as Seat },
    }));
  }
  const a = answers?.[0];
  const seat = a?.k === 'choosePlayer' && options.includes(a.seat) ? a.seat : (options[0] as Seat);
  const gift: StepIR[] = chosen.length === 0 ? [{ op: 'chooses', who: 'thatPlayer', filter: { types: ['creature'] }, n: 1 }, { op: 'counters', kind: '+1/+1', n: 2, on: { t: 'it' } }]
    : chosen.length === 1 ? [{ op: 'draw', who: 'thatPlayer', n: 1 }] : [{ op: 'token', spec: TREASURE, n: 2, under: 'thatPlayer' }];
  return [{ op: '_setPlayer', seat }, ...gift, { op: 'threeGifts', chosen: [...chosen, seat] }];
}
