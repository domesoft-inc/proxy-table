// "Its owner draws that many cards and each other player loses that much life", "Whenever a player casts
// a spell, each other player draws a card" (CR 608.2c): "each other player" is everyone but the player
// just spoken of, who may well be an opponent of yours, so that you are one of the others. Where nobody
// but you was spoken of they are your opponents, which is how the grammar reads the words (CR 102.2).
import type { PlayerRef } from '../ir.js';
import type { AbilityBody } from './templates/table.js';

type Rec = Record<string, unknown>;
const BUT: Partial<Record<PlayerRef, PlayerRef>> = {
  controllerOfIt: 'eachButControllerOfIt', ownerOfIt: 'eachButOwnerOfIt', thatPlayer: 'eachButThatPlayer', targetPlayer: 'eachButThatPlayer', targetOpponent: 'eachButThatPlayer',
};
/** Groups, of whom nobody is "the other". */
const MANY: ReadonlySet<string> = new Set(['eachOpponent', 'eachPlayer', 'eachOtherOpponent', 'eachButControllerOfIt', 'eachButOwnerOfIt', 'eachButThatPlayer']);
/** The instructions that go by any players they are told (effects/context.ts players). */
const ANYONE: ReadonlySet<string> = new Set(['draw', 'loseLife', 'gainLife', 'discard', 'sacrifice', 'mill', 'token', 'damage', 'eachDoes']);

/** Whom the event of a trigger is about: one player, nobody but you, or somebody the words leave open. */
function ofEvent(text: string): PlayerRef | 'open' {
  const head = text.split(',')[0] as string;
  if (/\b(?:a|another) player\b(?! controls|'s)|\ban opponent\b(?! controls|'s)|\beach (?:other )?(?:player|opponent)'s\b/i.test(head)) return 'thatPlayer';
  return /\b(?:player|opponent)\b/i.test(head) ? 'open' : 'you';
}

/** null: the engine has no way to say who the others are, so the line is left to the players. */
export function settleOthers(body: AbilityBody, text: string): AbilityBody | null {
  if (!('effect' in body) || !/\beach other player\b/i.test(text)) return body;
  // Both words in one text: which group is which goes by their order, as each stands once for each time it is said.
  const said = [...text.matchAll(/\b(?:each other player|each opponent|your opponents)\b/gi)].map((m) => m[0].toLowerCase() === 'each other player');
  const mixed = said.includes(false);
  let nth = 0;
  let last: PlayerRef | 'open' = body.kind === 'triggered' ? ofEvent(text) : 'you';
  let lost = false;
  let changed = false;
  const other = (op: unknown): PlayerRef => {
    if (last === 'you') return 'eachOpponent';
    const now = last === 'open' ? undefined : BUT[last];
    // A player an ability targets is not the one its event was about.
    if (now === undefined || !ANYONE.has(String(op)) || ((last === 'targetPlayer' || last === 'targetOpponent') && body.kind === 'triggered')) lost = true;
    return now ?? 'eachOpponent';
  };
  const walk = (v: unknown, op?: unknown): unknown => {
    if (Array.isArray(v)) return v.map((x) => walk(x, op));
    if (typeof v !== 'object' || v === null) return v;
    const rec = v as Rec;
    const own = rec.op ?? op;
    const key = rec.t === 'player' ? 'p' : rec.op === 'token' ? 'under' : 'who' in rec && typeof rec.op === 'string' ? 'who' : null;
    const named = key === null ? undefined : rec[key] as PlayerRef | undefined;
    const now = named === 'eachOpponent' ? (mixed && said[nth++] === false ? named : other(own)) : named;
    if (now !== named) changed = true;
    if (typeof named === 'string' && !MANY.has(named)) last = named;
    return Object.fromEntries(Object.entries(rec).map(([k, x]) => [k, k === key && now !== undefined ? now : k === 'abilities' || k === 'spec' ? x : walk(x, own)]));
  };
  const effect = walk(body.effect);
  if (mixed && nth !== said.length && (changed || lost)) return null;
  return lost ? null : { ...body, effect } as AbilityBody;
}
