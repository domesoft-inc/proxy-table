// A search through another player's cards (CR 701.23): "Search target opponent's library for a creature
// card and put that card onto the battlefield under your control. Then that player shuffles.", "Search
// its controller's graveyard, hand, and library for any number of cards with the same name as that
// spell and exile them." You look and choose; the cards and the shuffle are that player's.
import { allChars, chars } from '../characteristics.js';
import { isNamed, namesIn, withinNames } from '../sameNames.js';
import { matchBody } from '../layers.js';
import { searchedCards, searchForbidden } from '../playerRules.js';
import type { Answer } from '../prompts.js';
import { makePrompt } from '../agenda.js';
import type { ObjId } from '../state.js';
import { zoneList } from '../state.js';
import * as zones from '../zones.js';
import type { Out, QStep, Run, StepOf } from './context.js';
import { MANUAL, askFor, chosenOf, derivedOf, filterEnv, moveAll, players, quantity, showTo, whole } from './context.js';
import { moveNoted } from './results.js';
import { ableToEnter } from './aside.js';

export function searchTheirs(run: Run, step: StepOf<'searchTheirs'>, answers: Answer[] | null): Out {
  const { state, lib, memo } = run;
  const seat = players(run, step.who, step.whoRef)[0];
  if (seat === undefined) return 'next';
  const n = step.all || step.anyNumber ? Number.MAX_SAFE_INTEGER : whole(quantity(run, step.n));
  if (n === null) return MANUAL('Search that library (the engine could not work out for how many cards).');
  // CR 101.2: who can't search libraries still searches the other zones; the shuffle still happens.
  const where = (step.zones ?? ['library']).filter((z) => z !== 'library' || !searchForbidden(state, lib, run.you));
  // "With the same name as that card": the name it has, or last had (CR 201.2, 608.2h). A thing with no name shares none.
  const named = step.sameName === undefined ? undefined : derivedOf(run, step.sameName)?.name.toLowerCase() ?? '';
  const limits = step.namesOf === undefined ? undefined : namesIn(run, step.namesOf);
  const seen = where.includes('library') ? searchedCards(state, lib, run.you, seat) : [];
  const fits = (zone: 'library' | 'hand' | 'graveyard'): ObjId[] => allChars(state, lib, zone)
    .filter((d) => d.owner === seat && (zone !== 'library' || seen.includes(d.id)) && (named === undefined || (named !== '' && d.name.toLowerCase() === named)) && (limits === undefined || isNamed(limits, d.name))
      && (memo.nameKind === undefined || !step.filter.chosenName || matchBody(state, memo.nameKind, d, seat, run.self, filterEnv(run)))
      && matchBody(state, { ...step.filter, controller: 'any' }, d, seat, run.self, filterEnv(run))).map((d) => d.id);
  const from = where.flatMap(fits);
  // A card with a stated quality in a hidden zone need not be found; "all" of a graveyard, and a card of no stated quality, must be (CR 701.23b, 701.23d).
  const open = step.all && where.includes('graveyard') ? fits('graveyard') : [];
  const must = !step.upTo && !step.anyNumber && !step.all && named === undefined && Object.keys(step.filter).length === 0 ? Math.min(n, from.length) : 0;
  const held = (ids: ObjId[]): ObjId[] => (limits && step.namesOf?.each ? withinNames(ids, limits, (id) => chars(state, lib, id).name) : ids);
  if (!answers) {
    showTo(state, where.filter((z) => z !== 'graveyard').flatMap((z) => (z === 'library' ? seen : [...zoneList(state, z, seat)])), [run.you]);
    const may = from.filter((id) => !open.includes(id));
    const max = Math.min(n, held(may).length);
    return askFor(run, makePrompt(state, {
      seat: run.you, for: run.obj.id, title: "searching another player's cards", private: true,
      body: { k: 'chooseObjects', from: may, min: must, max, text: 'Choose ' + (must === max && max > 0 ? String(max) : max === may.length ? 'any number' : 'up to ' + max) + ' of these to ' + (step.to === 'exile' ? 'exile' : step.to === 'graveyard' ? "put into that player's graveyard" : 'put onto the battlefield under your control') + '.' },
      default: { k: 'chooseObjects', objs: may.slice(0, max) },
    }));
  }
  const chosen = [...open, ...held([...new Set(chosenOf(answers, 0))].filter((id) => from.includes(id) && !open.includes(id))).slice(0, n)];
  const inHand = new Set(zoneList(state, 'hand', seat));
  const fromHand = chosen.filter((id) => inHand.has(id)).length;
  const moved = step.to === 'exile' ? moveNoted(run, 'exiled', chosen, 'exile', 'effect', step.faceDown ? { faceDown: true, onlyFor: [run.you] } : {})
    : step.to === 'battlefield' ? moveAll(run, ableToEnter(run, chosen, run.you), 'battlefield', 'effect', { controller: run.you, ...(step.tapped ? { tapped: true } : {}) })
      : moveAll(run, chosen, step.to, 'effect');
  // A card that waits for an answer (what is given for its entering, a commander's zone) is still there: the library is shuffled, which
  // makes every card of it a new object, once it has gone (CR 701.24a).
  const shuffles = (step.zones ?? ['library']).includes('library');
  const later: QStep[] = shuffles && state.pending ? [{ op: '_shuffleLibraries', seats: [seat] }] : [];
  if (shuffles && later.length === 0) zones.shuffleLibrary(state, lib, seat);
  memo.them = moved;
  if (!step.draws || fromHand === 0) return later.length > 0 ? later : 'next';
  // "That player" is now whose cards these were, for the draw and whatever follows.
  run.st.bindings.player = { player: seat };
  return step.draws === 'zombies' ? [...later, { op: 'token', n: fromHand, under: 'thatPlayer', spec: { colors: ['B'], supertypes: [], types: ['creature'], subtypes: ['Zombie'], power: 2, toughness: 2, abilities: [] } }] : [...later, { op: 'draw', who: 'thatPlayer', n: fromHand }];
}
