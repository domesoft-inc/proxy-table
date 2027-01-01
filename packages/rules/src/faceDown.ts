// Morph, megamorph and disguise (CR 702.37, 702.168, 708): the card may be cast face down for {3}, one
// more way to cast it (castWays.ts, casting.ts). The spell and the permanent it becomes are the
// 2/2 creature of CR 708.2a without a name, types or a cost, and everything that asks whether, when
// and for how much it may be cast asks that 2/2 (CR 708.4). A disguised one has ward {2} too
// (layers.ts). Turning it face up for the cost its keyword names is a special action (CR 116.2b),
// offered in cloak.ts beside that of cloaked and manifested cards.
//
// Hidden information (CR 708.5): the card goes onto the stack face down whenever casting it so is one
// of its ways, and is turned up again only once its caster has chosen another way, so that nobody
// else sees which card it is while the question is open. What was face down is shown to everyone as
// it leaves the battlefield or the stack for a zone where it would stay unseen, and at the end of the
// game (CR 708.9).
import type { WayOption } from './castWays.js';
import { castWays } from './castWays.js';
import { clone } from './clone.js';
import type { AbilityIR, KeywordId } from './ir.js';
import { applyFaceDown } from './layers.js';
import type { CardLibrary } from './library.js';
import type { CastWay, Derived, GameObject, GameState, Seat } from './state.js';

export const FACE_DOWN_TAG = 'faceDown';
/** The marks (GameObject.designations) of a permanent that was cast face down. */
export const MORPHED = 'morphed';
export const DISGUISED = 'disguised';

type FaceDownKeyword = Extract<KeywordId, 'morph' | 'megamorph' | 'disguise'>;
const isFaceDownKeyword = (kw: KeywordId): kw is FaceDownKeyword => kw === 'morph' || kw === 'megamorph' || kw === 'disguise';

/** The keywords among these abilities that let their card be cast face down, each with the cost to turn it up. */
export function faceDownKeywords(abilities: readonly AbilityIR[]): { kw: FaceDownKeyword; ir: Extract<AbilityIR, { kind: 'keyword' }> }[] {
  return abilities.flatMap((a) => (a.kind === 'keyword' && isFaceDownKeyword(a.kw) && a.cost ? [{ kw: a.kw, ir: a }] : []));
}

/** The card as the face-down spell it would be (CR 708.2a, 708.4). */
export function asFaceDown(d: Derived): Derived {
  const down = clone(d);
  down.faceDown = true;
  applyFaceDown(down);
  return down;
}

/** The ways to cast it face down: every permission that would have its mana cost paid, for {3} instead (CR 702.37c, 118.9a). down is asFaceDown of the card. */
export function faceDownWays(state: GameState, lib: CardLibrary, seat: Seat, obj: GameObject, abilities: readonly AbilityIR[], down: Derived): WayOption[] {
  const kws = faceDownKeywords(abilities);
  if (kws.length === 0) return [];
  const ward = kws.some((k) => k.kw === 'disguise');
  return castWays(state, lib, seat, obj, down, [], [], false).flatMap((o): WayOption[] => {
    if (o.way !== null && o.way.cost !== 'normal') return [];
    const way: CastWay = { ...(o.way ?? {}), cost: 'alt', alt: { mana: [{ kind: 'generic', n: 3 }], parts: [] }, tag: FACE_DOWN_TAG, label: ward ? 'face down, with ward {2}' : 'face down' };
    return [{ way, text: 'Cast it face down as a 2/2 creature' + (ward ? ' with ward {2}' : '') + ' for {3}' }];
  });
}

/** The mark the permanent carries for how it was cast: which of the two its card has. */
export const faceDownMark = (abilities: readonly AbilityIR[]): string => (faceDownKeywords(abilities).some((k) => k.kw === 'disguise') ? DISGUISED : MORPHED);
