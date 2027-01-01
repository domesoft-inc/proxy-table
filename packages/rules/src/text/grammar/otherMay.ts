// "Its controller may search their library for a basic land card, put that card onto the
// battlefield tapped, then shuffle" (CR 608.2d): one other player is offered the rest of the
// sentence, written as an order to them ("search", "put", "shuffle"). It is read as orders to
// "you" and then told to that player; only instructions that are about a player and nothing else
// are taken, so nothing changes hands in the telling.
import type { PlayerRef, StepIR } from '../../ir.js';
import { map, seq, word, type P } from './kit.js';
import { player } from './player.js';

/** One player: one the engine finds without a target of its own, or the one that was targeted. */
const OFFERED: readonly PlayerRef[] = ['controllerOfIt', 'ownerOfIt', 'thatPlayer', 'defendingPlayer', 'targetOpponent', 'targetPlayer', 'thatOrController'];

/** "its controller may", "that player may": who is offered what follows. */
export const otherMay: P<PlayerRef> = map(seq(player, word('may')), ([p]) => (OFFERED.includes(p) ? p : null));

/** The instructions as told to that player; null when one of them is not simply an order to a player. */
export function toldTo(steps: readonly StepIR[], who: PlayerRef): StepIR[] | null {
  if (steps.length === 0) return null;
  const out: (StepIR | null)[] = [];
  for (const s of steps) {
    if ((s.op === 'search' || s.op === 'shuffle' || s.op === 'draw' || s.op === 'gainLife' || s.op === 'loseLife' || s.op === 'mill') && s.who === 'you') {
      // A search of several zones, or one that puts cards in two places, is only ever your own (grammar/library.ts).
      if (s.op === 'search' && (s.zones !== undefined || s.split !== undefined || s.to === 'library')) return null;
      // Nothing in it may count what "you" have: that would now be the other player.
      if (JSON.stringify(s).includes('"you"', JSON.stringify(s).indexOf('"who":"you"') + 11)) return null;
      out.push({ ...s, who });
    } else if (s.op === 'discard' && s.who === 'you' && s.whoRef === undefined && JSON.stringify(s.n) === '{"cards":"hand","of":"you"}' && who === 'thatPlayer') {
      // "That player may discard their hand": all that player has.
      out.push({ ...s, who, n: { cards: 'hand', of: who } });
    } else if (s.op === 'revealUntil' && s.who === 'you' && s.whoRef === undefined && s.n === undefined && who === 'thatPlayer' && !/"(?:you|controller)"/.test(JSON.stringify({ ...s, who }))) {
      out.push({ ...s, who });
    } else if (s.op === 'chooses' && s.who === 'you' && who === 'thatPlayer' && s.n === 1 && s.any && s.filter.zone === 'graveyard' && s.filter.controller === 'you' && steps.length === 2 && steps[1]?.op === 'returnToHand' && steps[1].what.t === 'it') {
      // "That player may return a creature card from their graveyard to their hand".
      out.push({ ...s, who, filter: { ...s.filter, controller: 'thatPlayer' } }, steps[1]);
      return out.includes(null) ? null : out as StepIR[];
    } else if (s.op === 'damage' && typeof s.n === 'number' && s.to.t === 'player' && s.to.p === 'targetPlayer' && who === 'thatPlayer') {
      // "That player may have ~ deal 1 damage to the second player".
      out.push(s);
    } else if (s.op === 'token' && who === 'thatPlayer' && s.under === undefined && typeof s.n === 'number' && !JSON.stringify(s).includes('"you"')) {
      // "That player may create a tapped 2/2 black Zombie creature token" (CR 111.2).
      out.push({ ...s, under: 'thatPlayer' });
    } else if ((s.op === 'discard' || s.op === 'playerSacrifices') && s.who === 'you' && s.whoRef === undefined && typeof s.n === 'number' && !JSON.stringify(s).includes('"controller"')) {
      // "... may discard a card", "... may sacrifice a land of their choice" (CR 701.9a, 701.21a).
      out.push({ ...s, who });
    } else if ((s.op === 'tap' && s.what.t === 'it') || (s.op === 'sacrifice' && s.what.t === 'it' && who === 'controllerOfIt')) {
      // "Its controller may tap that permanent", "... may sacrifice it": of the one thing spoken of, whoever "you" are.
      out.push(s.op === 'sacrifice' ? { ...s, byController: true } : s);
    } else if (s.op === 'token' && s.under === undefined && typeof s.n === 'number' && !s.attacking && !s.also && !s.every && !/"t":"|"bound":|"who"/.test(JSON.stringify(s))) {
      // "Its controller may create a 1/1 ... token" (CR 111.2).
      out.push({ ...s, under: who });
    } else if (s.op === 'move' && who === 'thatPlayer' && s.to === 'battlefield' && s.what.t === 'it' && steps.length === 1 && Object.keys(s).length === 3) {
      // "That player may put it onto the battlefield", of a card just turned up.
      out.push({ ...s, under: 'thatPlayer' });
    } else if (s.op === 'counters' && typeof s.n === 'number' && (s.on.t === 'self' || (s.on.t === 'target' && s.on.req.chosenBy === 'thatPlayer'))) {
      // "That player may put a +1/+1 counter on ~", "... on target creature of their choice".
      out.push(s.on.t === 'target' && who !== 'thatPlayer' ? null : s);
    } else if (who === 'controllerOfIt' && ((s.op === 'damage' && s.to.t === 'target' && s.to.req.chosenBy === 'thatPlayer' && /^\{"op":"damage","n":\{"stat":"power","of":\{"t":"it"/.test(JSON.stringify(s))) || (s.op === 'pump' && s.what.t === 'target' && s.what.req.chosenBy === 'thatPlayer'))) {
      // "That creature's controller may have it deal damage equal to its power to any target of their choice", "... have target creature of their choice get -3/-3".
      out.push(JSON.parse(JSON.stringify(s).replace('"chosenBy":"thatPlayer"', '"chosenBy":"controllerOfIt"')) as StepIR);
    } else return null;
  }
  return out.includes(null) ? null : out as StepIR[];
}
