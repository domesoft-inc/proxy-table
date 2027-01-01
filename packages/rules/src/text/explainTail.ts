// The words for the events of grammar/eventsTail.ts (explainScarce.ts).
import type { TriggerIR } from '../ir.js';
import type { Words } from './explainTrigger.js';

/** One event in words, or null when it is none of this file's. */
export function tailEventText(w: TriggerIR, h: Words): string | null {
  const f = w.filter ?? {};
  const m = w.more ?? {};
  const [who, s] = w.whose === 'opponent' ? ['an opponent', 's'] : w.whose === 'each' ? ['a player', 's'] : ['you', ''];
  const thing = f.nameIsSelf ? '~' : Object.keys(f).length === 0 ? 'a permanent' : h.aFilter(f);
  const at = m.aims ? [...(m.aims.opponent ? ['an opponent'] : []), ...(m.aims.filter ? [h.aFilter(m.aims.filter)] : []), ...(m.aims.player ? [m.aims.filter ? 'player' : 'a player'] : [])].join(' or ') : '';
  switch (w.ev) {
    case 'turnedFaceUp': return m.byYou ? 'Whenever you turn ' + thing + ' face up' : null;
    case 'dealsDamage': return m.toOwner ? 'Whenever ' + thing + ' deals ' + (w.combat ? 'combat ' : '') + 'damage to its owner' : null;
    case 'spellCountered': return m.byYou ? 'Whenever a spell or ability you control counters a ' + h.filterText({ ...f, zone: 'stack' }) : "Whenever a spell you've cast is countered";
    case 'solvesCase': return 'Whenever you solve a Case';
    case 'forages': case 'investigates': case 'givesGift': return 'Whenever ' + who + ' ' + { forages: 'forage', investigates: 'investigate', givesGift: 'give' }[w.ev] + s + (w.ev === 'givesGift' ? ' a gift' : '');
    case 'echoPaid': return "When ~'s echo cost is paid";
    case 'upkeepPaid': return "Whenever ~'s cumulative upkeep is paid";
    case 'teamsUp': return 'Whenever ' + thing + ' becomes tapped to pay a teamwork cost';
    case 'mentors': return 'Whenever ' + (w.subject === 'attached' ? 'the creature this is attached to' : thing) + ' mentors a creature';
    case 'champions': return 'When ' + h.aFilter(m.exploited ?? {}) + ' is championed with ~';
    case 'saddled': return 'Whenever ' + thing + ' becomes saddled';
    case 'enters': return w.toBack ? 'Whenever ' + thing + ' enters transformed' : null;
    case 'exploits': return m.exploited ? 'Whenever ' + thing + ' exploits ' + h.aFilter(m.exploited) : null;
    case 'losesLife': return w.oneOrMore && m.amount ? 'Whenever one or more opponents each lose exactly ' + m.amount[1] + ' life' : null;
    case 'cast': return f.trait?.teamwork ? 'Whenever ' + who + ' cast' + s + ' a spell using teamwork' : m.aims ? 'Whenever ' + who + ' cast' + s + ' a ' + h.filterText({ ...f, zone: 'stack' }) + ' that targets ' + at
      : m.timeOf ? 'Whenever ' + who + ' cast' + s + ' ' + h.article(h.filterText({ ...f, zone: 'stack' })) + ' other than the first ' + h.filterText({ ...f, zone: 'stack' }) + ' that player casts each turn' : null;
    case 'activates': {
      const lead = 'Whenever ' + who + ' activate' + s + ' ';
      return m.aims ? lead + 'an ability that targets ' + at : m.targetsOnly ? lead + 'an ability that targets only ' + (m.targetsOnly.nameIsSelf ? '~' : h.aFilter(m.targetsOnly)) : m.noTap ? lead + (w.subject === 'attached' ? 'an ability of the permanent this is attached to' : thing + "'s ability") + ' without {T} in its activation cost'
        : f.zone === 'graveyard' ? lead + 'an ability of a card in your graveyard' : null;
    }
    case 'becomesTarget': return m.anyPlayer ? 'Whenever a player or permanent becomes the target of an ability ' + (w.whose === 'your' ? 'you control' : 'an opponent controls')
      : w.you === 'also' && w.oneOrMore ? 'Whenever you and/or at least one ' + h.filterText(f) + ' becomes the target of a spell or ability an opponent controls' : null;
    case 'countersPut': return m.timeOf ? 'Whenever one or more counters are put on ' + thing + ", if it's the first time counters have been put on that creature this turn" : null;
    default: return null;
  }
}
