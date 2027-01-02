// What happens instead of a permanent entering the battlefield (CR 614.1a, 614.12), settled before it
// moves so that nothing ever sees it there:
//  - "If ~ would enter, sacrifice two untapped lands instead. If you do, put ~ onto the battlefield. If
//    you don't, put it into its owner's graveyard." and "you may discard a land card instead";
//  - "If a nontoken creature would enter and it wasn't cast, exile it instead."
import { allChars, chars } from './characteristics.js';
import type { AbilityIR, ReplacementOutcome } from './ir.js';
import { matchBody } from './layers.js';
import { mayReplace, type CardLibrary } from './library.js';
import { cantBeSacrificed } from './playerRules.js';
import { asEntering, effectsOn, excused } from './replace.js';
import type { GameObject, GameState, ObjId, Seat } from './state.js';
import type { Prompt } from './prompts.js';
import { makePrompt } from './agenda.js';

type Price = Extract<ReplacementOutcome, { k: 'payToEnter' }>;

/** What this object's own text asks for before it may enter under that player's control, or null: nothing too while the condition it is said under does not hold. */
export function enterPrice(state: GameState, lib: CardLibrary, obj: GameObject, seat: Seat): Price | null {
  if (obj.status.faceDown) return null;
  for (const { ir } of chars(state, lib, obj.id).abilities as readonly { ir: AbilityIR }[]) {
    if (ir.kind === 'replacement' && ir.conf === 'understood' && ir.rep.apply.k === 'payToEnter' && !excused(state, lib, ir.rep, seat, obj.id)) return ir.rep.apply;
  }
  return null;
}

/** What the seat could give for it now: its permanents, but for those that can't be sacrificed (CR 101.2, 701.21), or cards of its hand. */
export function enterPayers(state: GameState, lib: CardLibrary, seat: Seat, price: Price, self: ObjId): ObjId[] {
  if (price.act === 'discard') return (state.zones.hand[seat] ?? []).filter((id) => id !== self && matchBody(state, price.filter, chars(state, lib, id), seat, null));
  return allChars(state, lib, 'battlefield').filter((d) => d.controller === seat && matchBody(state, price.filter, d, seat, null) && !cantBeSacrificed(state, lib, d.id)).map((d) => d.id);
}

/** Part of the title of the question, by which the computer player knows it (bot/mind.ts): the engine proposes what to give. */
export const PRICE_TITLE = 'choosing what to give so that it enters';

export function pricePrompt(state: GameState, seat: Seat, name: string, id: ObjId, price: Price, from: ObjId[]): Prompt {
  const n = price.n;
  const what = price.act === 'discard' ? 'discard ' + (n === 1 ? 'a card' : n + ' cards') : 'sacrifice ' + (n === 1 ? 'a permanent' : n + ' permanents');
  return makePrompt(state, {
    seat, for: id, title: PRICE_TITLE, ...(price.act === 'discard' ? { private: true } : {}),
    body: { k: 'chooseObjects', from, min: price.may ? 0 : n, max: n, text: 'For ' + name + ' to enter, ' + (price.may ? 'you may ' : '') + what + '. Otherwise it goes to its owner\'s graveyard.' },
    default: { k: 'chooseObjects', objs: from.slice(0, n) },
  });
}

/** The name of the effect that exiles this object instead of letting it enter, or null. It is looked at as it would be on the battlefield (CR 614.12). faceDown: it enters so, as what the effect makes of it where that says. */
export function exiledInstead(state: GameState, lib: CardLibrary, obj: GameObject, controller: Seat, faceDown: boolean | NonNullable<GameObject['downAs']> = false): string | null {
  // (Of a permanent only one that says just this counts: the battlefield is not worked out for a land that enters tapped.)
  const on = effectsOn(state, lib, 'enter', mayReplace(state, lib, 'enters exiled') ? undefined : []).filter((c) => c.rep.apply.k === 'moveInstead' && c.rep.apply.to === 'exile');
  if (on.length === 0) return null;
  // Only a spell that resolves was cast (CR 601.2i); one put onto the battlefield from anywhere else was not.
  const cast = obj.zone === 'stack' && obj.stack?.kind === 'spell';
  // CR 708.2a, 614.12: what enters face down is a creature with nothing else about it, but what the effect says it is.
  const as = asEntering(state, lib, faceDown ? { ...obj, status: { ...obj.status, faceDown: true }, ...(faceDown === true ? {} : { downAs: faceDown }) } : obj, controller);
  const by = on.find((c) => !(c.rep.match.notCast && cast) && c.rep.match.what !== undefined && c.rep.match.what !== 'self' && matchBody(state, c.rep.match.what, as, c.controller, c.source));
  return by?.name ?? null;
}
