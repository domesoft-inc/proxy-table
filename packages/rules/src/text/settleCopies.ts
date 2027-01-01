// "That player or that permanent's controller" (CR 608.2c): of the one target the damage before it was
// dealt to, a player or a permanent (CR 115.4). Said anywhere else the engine has no way to say who that is.
import type { AbilityBody } from './templates/table.js';

/** null: the line is left to the players. */
export function settleThatOrController(body: AbilityBody): AbilityBody | null {
  if (!('effect' in body) || !JSON.stringify(body.effect).includes('"thatOrController"')) return body;
  const [hit, ...rest] = body.effect.steps;
  const one = hit?.op === 'damage' && hit.to.t === 'target' && hit.to.req.what === 'any' && hit.to.req.max === 1 && !JSON.stringify(hit).includes('"thatOrController"');
  // The one target an aim names, and nothing else aimed at after it.
  const aimed = hit?.op === 'aim' && hit.what.t === 'target' && hit.what.req.what === 'any' && hit.what.req.max === 1 ? JSON.stringify(hit.what.req) : null;
  if (aimed !== null && !JSON.stringify(rest).split('"req":').slice(1).some((x) => !x.startsWith(aimed))) return body;
  return one && !JSON.stringify(rest).includes('"t":"target"') ? body : null;
}
