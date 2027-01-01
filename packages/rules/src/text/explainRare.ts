// The words for the events of grammar/eventsRare.ts (explainTrigger.ts asks here first of all).
import type { TriggerIR } from '../ir.js';
import type { Words } from './explainTrigger.js';
import { ordinalWord } from './explainTurn.js';

/** One event in words, or null when it is none of this file's. */
export function rareText(w: TriggerIR, h: Words): string | null {
  const f = w.filter;
  const m = w.more ?? {};
  const [who, s, their] = w.whose === 'opponent' ? ['an opponent', 's', 'their'] : w.whose === 'each' ? ['a player', 's', 'their'] : ['you', '', 'your'];
  const [self, rest] = f?.anyOf ?? [];
  // "~ and/or one or more other ...", "~ or a commander you control".
  const withSelf = self?.nameIsSelf === true && rest !== undefined && Object.keys(f ?? {}).length === 1 && f?.anyOf?.length === 2;
  const many = w.oneOrMore === true;
  const thing = w.subject === 'attached' ? 'the permanent this is attached to' : f?.nameIsSelf ? '~' : withSelf ? (many ? '~ and/or one or more ' + h.filterText(rest, true) : '~ or ' + h.aFilter(rest))
    : f ? (many ? 'one or more ' + h.filterText(f, true) : h.aFilter(f)) : 'a permanent';
  if (w.ev === 'enters' && m.allAre) return 'Whenever ' + thing + (many ? ' enter' : ' enters') + ', if none of them were cast or no mana was spent to cast them';
  switch (w.ev) {
    case 'searches': return 'Whenever ' + who + ' search' + (s && 'es') + ' ' + their + ' library';
    case 'shuffles': return 'Whenever ' + who + ' shuffle' + s + ' ' + their + ' library';
    case 'facesDilemma': return 'Whenever ' + who + ' face' + s + ' a dilemma';
    case 'paysLife': return 'Whenever ' + who + ' pay' + s + ' life';
    case 'fights': return 'Whenever ' + thing + (many ? ' fight' : ' fights');
    case 'evolves': return 'Whenever ' + thing + ' evolves';
    case 'trains': return 'Whenever ' + thing + ' trains';
    case 'becomesRenowned': return 'When' + (f?.nameIsSelf ? ' ' : 'ever ') + thing + ' becomes renowned';
    case 'ringTempts': return m.chosen ? 'Whenever you choose a creature as your Ring-bearer' : null;
    case 'draws': case 'cast': return m.spellOfTurn !== undefined ? 'Whenever the ' + ordinalWord(m.spellOfTurn) + ' spell of a turn is cast' : w.nth !== undefined && w.turn === 'theirs' && !f ? 'Whenever ' + who + ' ' + (w.ev === 'cast' ? 'cast' : 'draw') + s + ' ' + their + ' ' + ordinalWord(w.nth) + (w.ev === 'cast' ? ' spell' : ' card') + ' during ' + their + ' turn' : null;
    case 'attacks':
      if (m.onlyThere) return 'Whenever ' + thing + ' attacks a player, if no other creatures are attacking that player';
      if (many && w.defender === 'player' && !w.whose && !w.attackers && !m.players && f?.controller === 'you') { const { controller: _c, ...kind } = f; return 'Whenever you attack a player with one or more ' + h.filterText(kind, true); }
      return withSelf && !w.defender ? 'Whenever ' + thing + (many ? ' attack' : ' attacks') + (w.alone ? ' alone' : '') : null;
    case 'enters': return withSelf && many && !w.from ? 'Whenever ' + thing + ' enter' : null;
    case 'dies': return withSelf && many ? 'Whenever ' + thing + ' die' : null;
    case 'blocks': case 'becomesBlocked': return many && w.opposing ? 'Whenever ' + thing + (w.ev === 'blocks' ? ' blocks' : ' becomes blocked by') + ' one or more ' + h.filterText(w.opposing, true) : null;
    case 'sacrificed': return many && w.whose === 'each' ? 'Whenever ' + (m.asOne ? 'one or more players sacrifice' : 'a player sacrifices') + ' one or more ' + h.filterText(f ?? {}, true).replace(/\bcards$/, 'permanents') : null;
    case 'discards': return many && w.whose === 'each' && !f ? 'Whenever ' + (m.asOne ? 'one or more players discard' : 'a player discards') + ' one or more cards' : null;
    case 'mills': return many && m.asOne ? 'Whenever one or more ' + h.filterText({ ...(f ?? {}), zone: 'library' }, true) + ' are milled' : null;
    case 'putIntoGraveyard': return f?.nameIsSelf && w.from?.length === 1 && w.from[0] === 'library' ? 'When ~ is put into your graveyard from your library' : null;
    default: return null;
  }
}
