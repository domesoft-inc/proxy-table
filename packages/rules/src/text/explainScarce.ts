// The words for the events of grammar/eventsScarce.ts (explainTrigger.ts).
import type { TriggerIR } from '../ir.js';
import type { Words } from './explainTrigger.js';
import { tailEventText } from './explainTail.js';

/** One event in words, or null when it is none of this file's. */
export function scarceText(w: TriggerIR, h: Words): string | null {
  const f = w.filter ?? {};
  const m = w.more ?? {};
  const [who, s] = w.whose === 'opponent' ? ['an opponent', 's'] : w.whose === 'each' ? ['a player', 's'] : ['you', ''];
  const tail = tailEventText(w, h);
  if (tail !== null) return tail;
  const thing = w.subject === 'attached' ? 'the permanent this is attached to' : f.nameIsSelf ? '~' : h.aFilter(f);
  switch (w.ev) {
    case 'cast': {
      if (m.time?.[0] !== '=' || w.turn !== undefined || w.filter === undefined) return null;
      const kind = h.filterText({ ...f, zone: 'stack' });
      return w.whose === 'each' ? 'Whenever the first ' + kind + ' of a turn is cast' : w.from?.[0] === 'graveyard' ? 'Whenever you cast your first ' + kind + ' from your graveyard each turn' : null;
    }
    case 'activates': return w.activated === 'boast' ? 'Whenever ' + who + ' activate' + s + ' a boast ability' : w.activated === 'embalm' ? 'Whenever ' + who + ' activate' + s + ' an eternalize or embalm ability' : w.activated === 'outlast' ? "Whenever you activate ~'s outlast ability" : null;
    case 'blocks': return m.blocking ? 'Whenever ' + thing + ' blocks ' + m.blocking[1] + ' or more creatures' : null;
    case 'leaves': return m.givenUpOrDestroyed ? 'Whenever ' + thing + ' is sacrificed or destroyed' : null;
    case 'finishVoting': return 'Whenever players finish voting';
    case 'finalChapter': return 'Whenever the final chapter ability of a Saga you control triggers';
    case 'attacks': return m.totalPower && m.time ? 'Whenever you attack with creatures with total power ' + m.totalPower[1] + ' or greater for the first time each turn' : null;
    case 'countersPut': return m.together ? 'Whenever you put one or more ' + (w.counter ?? '') + ' counters on one or more ' + h.filterText(f, true) : null;
    case 'phasesOut': return w.oneOrMore ? 'Whenever one or more ' + h.filterText(f, true) + ' phase out' : null;
    case 'dealsDamage': return w.oneOrMore && w.victim && (f.nameIsSelf || w.subject) ? 'Whenever ' + thing + ' deals ' + (w.combat ? 'combat ' : '') + 'damage to one or more ' + h.filterText(w.victim, true)
      : w.or?.[0]?.ev === 'dealsDamage' && w.or[0].victim && w.whose === 'your' && f.controller === 'opponent' ? 'Whenever a source an opponent controls deals ' + (w.combat ? 'combat ' : '') + 'damage to you or ' + h.aFilter(w.or[0].victim) : null;
    case 'exiled': return w.oneOrMore && f.token === false ? 'Whenever one or more ' + (f.other ? 'other ' : '') + 'cards are put into exile from ' + (w.from ? 'graveyards and/or the battlefield' : 'anywhere') + (w.turn === 'your' ? ' during your turn' : '') : null;
    case 'enters': return w.notFromHand ? 'Whenever ' + thing + ' enters from anywhere other than your hand' : null;
    default: return null;
  }
}
