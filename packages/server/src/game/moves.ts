// Acting on one's own cards and counters: moving between zones, tapping, turning face down,
// transforming, counters, tokens and life.
import type { ClientMsg } from '@proxytable/shared';
import { LIMITS } from '@proxytable/shared';
import { restoreFace, transform } from '../transform.js';
import * as v from '../validate.js';
import { clearCounters, enterHidden, forget, hide, isPublic, label, newCard, ownCard, setFaceDown } from './cards.js';
import { log, name } from './seats.js';
import { player, Refused, type GameState, type Handler } from './state.js';

const VALUE_LIMIT = 1_000_000;
const TAX_STEP = 2;

/** Adds delta to rec[key] (own properties only), dropping the key at 0. */
function bump(rec: Record<string, number>, key: string, delta: number): void {
  const current = Object.hasOwn(rec, key) ? (rec[key] ?? 0) : 0;
  const next = Math.max(-VALUE_LIMIT, Math.min(VALUE_LIMIT, current + delta));
  if (next === 0) delete rec[key];
  else rec[key] = next;
}

/** Points every card that is on `from` at `to` instead, or takes them off (to undefined). */
function reattach(g: GameState, from: string, to: string | undefined): void {
  for (const p of g.table.players) {
    for (const c of p.zones.battlefield) {
      if (c.attachedTo !== from) continue;
      if (to === undefined) delete c.attachedTo;
      else c.attachedTo = to;
    }
  }
}

function move(g: GameState, seat: number, m: Record<string, unknown>): void {
  const to = v.zone(m.to);
  if (!to) throw new Refused('Unknown zone.');
  const pos = m.pos === undefined ? undefined : v.position(m.pos);
  if (pos === null) throw new Refused('Bad position.');
  if (m.index !== undefined && !v.intIn(m.index, -1000, 1000)) throw new Refused('Bad index.');
  if (m.faceDown !== undefined && typeof m.faceDown !== 'boolean') throw new Refused('Bad face-down flag.');
  const p = player(g, seat);
  const { card, zone: from } = ownCard(g, seat, m.iid);
  const before = label(g, card, from);

  const src = p.zones[from];
  src.splice(src.indexOf(card), 1);
  const staysHidden = !isPublic(from) && !isPublic(to);
  if (!staysHidden) forget(p, card.iid);

  if (card.token && to !== 'battlefield') {
    // A face-down token is not named. That it was a token shows anyway: it turns up nowhere.
    log(g, `${name(g, seat)}'s ${card.faceDown ? 'face-down' : before} token leaves the battlefield and ceases to exist`);
    // What was on it stays on the table, on nothing: its iid names no card any more.
    reattach(g, card.iid, undefined);
    return;
  }
  if (card.commander && from === 'command' && to !== 'command') bump(card.counters, 'tax', TAX_STEP);
  if (from === 'battlefield' && to !== 'battlefield') {
    card.tapped = false;
    clearCounters(card);
    delete card.pos;
    delete card.attachedTo;
    delete card.attacking;
    reattach(g, card.iid, undefined);
    restoreFace(card);
  }
  if (staysHidden) {
    hide(g, p, card);
  } else if (to === 'hand' || to === 'library') {
    enterHidden(g, card);
  } else {
    if (to === 'graveyard' || to === 'command') setFaceDown(g, card, false);
    if (typeof m.faceDown === 'boolean') setFaceDown(g, card, m.faceDown);
    if (to === 'battlefield' && pos) card.pos = pos;
  }

  const dest = p.zones[to];
  const index = typeof m.index === 'number' ? m.index : to === 'library' ? 0 : dest.length;
  const at = index < 0 ? Math.max(0, dest.length + 1 + index) : Math.min(index, dest.length);
  dest.splice(at, 0, card);

  // Only the bottom counts toward what a mulligan owes. (In an empty library it is also the top.)
  if (from === 'hand' && to === 'library' && at === dest.length - 1 && p.owedBottom > 0) p.owedBottom -= 1;
  const shown = isPublic(to) && !card.faceDown ? label(g, card, to) : before;
  const where = to === 'library' ? (at === 0 ? 'the top of their library' : at === dest.length - 1 ? 'the bottom of their library' : 'their library') : to;
  const tax = card.commander && from === 'command' && to !== 'command' ? ` (commander tax is now ${card.counters.tax ?? 0})` : '';
  if (from !== to) log(g, `${name(g, seat)} moves ${shown} from ${from} to ${where}${tax}`);
  // Said the same for every card and place: which one it was, or that it stayed where it was, is hidden.
  else if (to === 'library') log(g, `${name(g, seat)} rearranges their library`);
}

export const moveHandlers = {
  move(g, seat, m) {
    move(g, seat, m);
    return true;
  },
  tap(g, seat, m) {
    if (typeof m.tapped !== 'boolean') throw new Refused('Malformed tap.');
    const { card } = ownCard(g, seat, m.iid);
    card.tapped = m.tapped;
    log(g, `${name(g, seat)} ${m.tapped ? 'taps' : 'untaps'} ${label(g, card)}`);
    return true;
  },
  faceDown(g, seat, m) {
    const p = player(g, seat);
    if (typeof m.down !== 'boolean') throw new Refused('Malformed face-down change.');
    const { card } = ownCard(g, seat, m.iid);
    const shown = label(g, card);
    const was = card.iid;
    setFaceDown(g, card, m.down);
    if (card.iid !== was) {
      reattach(g, was, card.iid);
      // The fresh iid stays in the owner's look; a card turned face down is no longer revealed.
      p.looking = p.looking.map((x) => (x === was ? card.iid : x));
      p.revealed = p.revealed.filter((x) => x !== was);
    }
    log(g, `${name(g, seat)} turns ${m.down ? shown : label(g, card)} face ${m.down ? 'down' : 'up'}`);
    return true;
  },
  attach(g, seat, m) {
    const { card, zone } = ownCard(g, seat, m.iid);
    if (zone !== 'battlefield') throw new Refused('That card is not on the battlefield.');
    if (m.to === null) {
      if (card.attachedTo === undefined) return false;
      delete card.attachedTo;
      log(g, `${name(g, seat)} takes ${label(g, card)} off`);
      return true;
    }
    const host = g.table.players.flatMap((p) => p.zones.battlefield).find((c) => c.iid === m.to);
    if (!host || host === card) throw new Refused('That is not another permanent.');
    card.attachedTo = host.iid;
    log(g, `${name(g, seat)} puts ${label(g, card)} on ${label(g, host, 'battlefield')}`);
    return true;
  },
  transform(g, seat, m) {
    const { card, zone } = ownCard(g, seat, m.iid);
    const was = label(g, card, zone);
    const result = transform(card, zone, m.ref);
    if ('refused' in result) throw new Refused(result.refused);
    // A face-down card gets no log line: even "transforms" would say what kind of card it is.
    if (result.changed && !card.faceDown) log(g, `${name(g, seat)} transforms ${was} into ${card.ref.name}`);
    return result.changed;
  },
  life(g, seat, m) {
    const p = player(g, seat);
    if (!v.intIn(m.delta, -LIMITS.maxDelta, LIMITS.maxDelta) || m.delta === 0) throw new Refused('Bad life change.');
    const was = p.life;
    p.life = Math.max(-VALUE_LIMIT, Math.min(VALUE_LIMIT, p.life + m.delta));
    log(g, `${name(g, seat)} ${m.delta > 0 ? 'gains' : 'loses'} ${Math.abs(m.delta)} life (${was} → ${p.life})`);
    return true;
  },
  counter(g, seat, m) {
    const p = player(g, seat);
    const kind = v.counterKind(m.kind);
    if (kind === null || !v.intIn(m.delta, -LIMITS.maxDelta, LIMITS.maxDelta) || m.delta === 0) {
      throw new Refused('Bad counter change.');
    }
    if (m.iid === null) {
      bump(p.counters, kind, m.delta);
      const total = p.counters[kind] ?? 0;
      const from = /^cmdr:(\d+)$/.exec(kind);
      const n = Math.abs(m.delta);
      log(
        g,
        from
          ? `${name(g, seat)} ${m.delta > 0 ? 'takes' : 'takes back'} ${n} commander damage from ${name(g, Number(from[1]))} (total ${total})`
          : `${name(g, seat)} ${m.delta > 0 ? 'gets' : 'loses'} ${n} ${kind} counter${n === 1 ? '' : 's'} (now ${total})`,
      );
    } else {
      const { card } = ownCard(g, seat, m.iid);
      bump(card.counters, kind, m.delta);
      const n = Math.abs(m.delta);
      log(g, `${name(g, seat)} ${m.delta > 0 ? 'puts' : 'removes'} ${n} ${kind} counter${n === 1 ? '' : 's'} ${m.delta > 0 ? 'on' : 'from'} ${label(g, card)} (now ${card.counters[kind] ?? 0})`);
    }
    return true;
  },
  token(g, seat, m) {
    const p = player(g, seat);
    const ref = v.cardRef(m.ref);
    if (!ref) throw new Refused('Malformed token.');
    if (p.zones.battlefield.length >= LIMITS.maxBattlefield) {
      throw new Refused(`Your battlefield is full (${LIMITS.maxBattlefield} cards); no more tokens.`);
    }
    p.zones.battlefield.push(newCard(g, ref, seat, { token: true }));
    log(g, `${name(g, seat)} creates a ${ref.name} token`);
    return true;
  },
} satisfies Partial<Record<ClientMsg['t'], Handler>>;
