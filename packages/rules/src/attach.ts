// Whether a permanent may stay attached (CR 704.5m-p, 303.4, 301.5). Its own file so that zones.ts
// can ask what an entering Aura may enchant without importing the state-based actions.
import { compare } from './triggers.js';
import { isProtected, protectedByStatic } from './playerRules.js';
import * as characteristics from './characteristics.js';
import type { ObjectFilter } from './ir.js';
import type { CardLibrary } from './library.js';
import { protectedFrom } from './rules.js';
import type { SbaRule } from './sba.js';
import type { Derived, GameState, ObjId } from './state.js';
import { hasSubtype, hasSupertype, hasType, isPlaying } from './state.js';

export interface AttachVerdict { legal: boolean; rule: SbaRule; leaves: boolean }

/** Whether a permanent may stay attached to what it is attached to; null when no attachment rule concerns it. */
/** Each permanent the Aura id could enchant as it enters (CR 303.4f): hexproof and shroud do not matter, nothing is targeted. */
export function auraHosts(state: GameState, lib: CardLibrary, id: ObjId): ObjId[] {
  const all = characteristics.allChars(state, lib, 'battlefield');
  const byId = new Map(all.map((d) => [d.id, d]));
  const aura = byId.get(id);
  if (!aura) return [];
  return all.filter((h) => h.id !== id && attachmentLegal(state, { ...aura, attachedTo: { obj: h.id } }, byId)?.legal === true).map((h) => h.id);
}

export function attachmentLegal(state: GameState, d: Derived, byId: ReadonlyMap<ObjId, Derived>): AttachVerdict | null {
  const to = d.attachedTo;
  if (hasSubtype(d, 'Aura')) {
    const verdict = (legal: boolean): AttachVerdict => ({ legal, rule: '704.5m', leaves: true });
    // CR 704.5m, 303.4c-d: an Aura not attached, attached to itself or to something gone, a
    // creature Aura, or one whose enchant ability does not allow what it enchants.
    if (to === null || hasType(d, 'creature')) return verdict(false);
    const found = d.abilities.find((a) => a.ir.kind === 'keyword' && a.ir.kw === 'enchant')?.ir;
    const enchant = found && found.kind === 'keyword' ? found : null;
    const arg = (enchant?.arg ?? '').toLowerCase();
    if ('player' in to) {
      if (!isPlaying(state, to.player) || isProtected(state, to.player) || protectedByStatic([...byId.values()], to.player, d)) return verdict(false);
      if (!enchant) return verdict(true);
      if (arg.includes('opponent')) return verdict(to.player !== d.controller);
      return verdict(arg.includes('player'));
    }
    // An Aura on a card in a graveyard (CR 303.4a) stays while that card is there; the graveyard is not on the board.
    if (enchant?.filter?.zone === 'graveyard' && state.objects[d.id]?.enchantsPut === undefined && state.objects[to.obj]?.zone === 'graveyard') return verdict(true);
    const host = byId.get(to.obj);
    if (!host || host.id === d.id) return verdict(false);
    // An Aura whose enchant ability now speaks of the one permanent it put onto the battlefield.
    const put = state.objects[d.id]?.enchantsPut;
    if (put !== undefined) return verdict(put === to.obj && !protectedFrom(state, host, d));
    // "Enchant creature card in a graveyard": no permanent is one (CR 303.4c).
    if (enchant?.filter?.zone === 'graveyard') return verdict(false);
    // Without enchant data (Stage 1 does not read text) anything that exists is accepted:
    // the engine does not throw away what it cannot read.
    if (!enchant) return verdict(true);
    // CR 702.16c: a permanent with protection from the Aura's quality can't be enchanted by it.
    if (protectedFrom(state, host, d)) return verdict(false);
    if (enchant.filter) return verdict(matchesSimple(enchant.filter, host, d));
    return verdict(!(arg.includes('player') || arg.includes('opponent')));
  }
  if (to === null) return null;
  const equipment = hasSubtype(d, 'Equipment');
  const fortification = hasSubtype(d, 'Fortification');
  if (equipment || fortification) {
    const verdict = (legal: boolean): AttachVerdict => ({ legal, rule: '704.5n', leaves: false });
    // CR 704.5n, 301.5c, 301.6: attached to a player, to nothing that exists, to itself, an
    // Equipment that is a creature, or to the wrong kind of permanent.
    if ('player' in to) return verdict(false);
    const host = byId.get(to.obj);
    if (!host || host.id === d.id) return verdict(false);
    // CR 702.16d: nor equipped by an Equipment it has protection from.
    if (equipment) return verdict(!hasType(d, 'creature') && hasType(host, 'creature') && !protectedFrom(state, host, d));
    return verdict(hasType(host, 'land'));
  }
  // CR 704.5p: anything else attached becomes unattached.
  return { legal: false, rule: '704.5p', leaves: false };
}

/** The few filter fields an enchant ability uses ("Enchant creature", "Enchant land you control"). */
function matchesSimple(f: ObjectFilter, d: Derived, aura: Derived): boolean {
  if (f.types && !f.types.some((t) => hasType(d, t))) return false;
  if (f.subtypes && !f.subtypes.some((s) => hasSubtype(d, s))) return false;
  if (f.supertypes && !f.supertypes.some((s) => hasSupertype(d, s))) return false;
  if (f.controller === 'you' && d.controller !== aura.controller) return false;
  if (f.controller === 'opponent' && d.controller === aura.controller) return false;
  if (f.token !== undefined && (d.kind === 'token') !== f.token) return false;
  for (const k of ['power', 'toughness'] as const) {
    const want = f[k];
    const have = d[k];
    if (want && (have === undefined || have === null || !compare(have, want[0], want[1]))) return false;
  }
  if (f.not && matchesSimple(f.not, d, aura)) return false;
  return true;
}

